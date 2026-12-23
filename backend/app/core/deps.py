from __future__ import annotations

import asyncio
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any

import jwt
from fastapi import Depends, HTTPException, Request, status

from app.core.config import Settings, get_settings
from app.core.firebase import is_initialized as is_firebase_initialized
from app.core.logging import get_logger
from app.core.supabase import get_supabase_client
from app.models.user import AuthenticatedUser
from app.repositories.user_repo import UserRepository

log = get_logger(__name__)

_BEARER = "Bearer "
_ISSUER = "polaris"

# In-memory demo quota counters keyed by "{demo_uid}:upload" or "{demo_uid}:chat"
_demo_usage: dict[str, int] = {}


def mint_polaris_token(
    user: AuthenticatedUser,
    *,
    settings: Settings | None = None,
    ttl_seconds: int | None = None,
) -> tuple[str, str]:
    """Mint a signed HS256 Polaris session or demo JWT. Returns (token, expires_at_iso)."""
    s = settings or get_settings()
    effective_ttl = s.session_ttl_seconds if ttl_seconds is None else ttl_seconds
    now = datetime.now(UTC)
    exp = now + timedelta(seconds=effective_ttl)
    payload: dict[str, Any] = {
        "iss": _ISSUER,
        "sub": user.uid,
        "email": user.email,
        "email_verified": user.email_verified,
        "name": user.name,
        "picture": user.picture,
        "username": user.username,
        "role": user.role,
        "is_demo": user.is_demo,
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
    }
    token = jwt.encode(payload, s.effective_auth_secret, algorithm="HS256")
    return token, exp.isoformat()


def _verify_polaris_jwt(token: str, settings: Settings) -> AuthenticatedUser | None:
    try:
        decoded = jwt.decode(
            token,
            settings.effective_auth_secret,
            algorithms=["HS256"],
            issuer=_ISSUER,
            options={"require": ["exp", "sub"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            detail="Session or demo expired. Please sign in again.",
        ) from exc
    except jwt.PyJWTError:
        return None

    exp_ts = decoded.get("exp")
    exp_iso = datetime.fromtimestamp(exp_ts, tz=UTC).isoformat() if exp_ts else None
    is_demo = bool(decoded.get("is_demo"))
    return AuthenticatedUser(
        uid=str(decoded["sub"]),
        email=decoded.get("email"),
        email_verified=bool(decoded.get("email_verified", False)),
        name=decoded.get("name"),
        picture=decoded.get("picture"),
        username=decoded.get("username"),
        role="demo" if is_demo else (decoded.get("role") or "student"),
        is_demo=is_demo,
        demo_expires_at=exp_iso if is_demo else None,
    )


async def _verify_firebase_jwt(token: str) -> AuthenticatedUser | None:
    if not is_firebase_initialized():
        return None
    try:
        from firebase_admin import auth as fb_auth

        decoded = await asyncio.to_thread(fb_auth.verify_id_token, token)
        return AuthenticatedUser(
            uid=str(decoded["uid"]),
            email=decoded.get("email"),
            email_verified=bool(decoded.get("email_verified", False)),
            name=decoded.get("name")
            or (decoded.get("email", "").split("@")[0] if decoded.get("email") else "Scholar"),
            picture=decoded.get("picture"),
        )
    except Exception:
        return None


def _verify_supabase_token(token: str, settings: Settings) -> AuthenticatedUser | None:
    supabase = get_supabase_client()
    if supabase is not None:
        try:
            user_response = supabase.auth.get_user(token)
            if user_response and user_response.user:
                sb_user = user_response.user
                metadata = sb_user.user_metadata or {}
                return AuthenticatedUser(
                    uid=str(sb_user.id),
                    email=sb_user.email,
                    email_verified=sb_user.email_confirmed_at is not None,
                    name=metadata.get("full_name")
                    or metadata.get("name")
                    or (sb_user.email.split("@")[0] if sb_user.email else "User"),
                    picture=metadata.get("avatar_url") or metadata.get("picture"),
                )
        except Exception as exc:
            log.warning("supabase.get_user_failed", error=str(exc))

    if settings.supabase_jwt_secret:
        try:
            decoded = jwt.decode(
                token,
                settings.supabase_jwt_secret,
                algorithms=["HS256"],
                options={"verify_aud": False, "require": ["sub"]},
            )
            uid = str(decoded.get("sub") or "")
            if not uid:
                return None
            meta = decoded.get("user_metadata", {}) or {}
            email = decoded.get("email")
            return AuthenticatedUser(
                uid=uid,
                email=email,
                email_verified=bool(decoded.get("email_verified", False)),
                name=meta.get("full_name")
                or decoded.get("name")
                or (email.split("@")[0] if email else "User"),
                picture=meta.get("avatar_url") or decoded.get("picture"),
            )
        except jwt.PyJWTError:
            return None

    return None


async def verify_id_token(request: Request) -> AuthenticatedUser:
    """Validate Polaris session/demo JWT, Firebase ID token, or Supabase JWT and check ban state."""
    header = request.headers.get("Authorization", "")
    if not header.startswith(_BEARER):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Missing bearer token")

    token = header[len(_BEARER) :].strip()
    settings = get_settings()

    # Legacy static tokens are restricted to pytest only (never dev or prod)
    if settings.app_env == "test":
        if token.startswith(("demo-", "test-", "mock-", "dev-")):
            return AuthenticatedUser(
                uid="demo-student-123",
                email="student@polaris.edu",
                email_verified=True,
                name="Demo Student",
                role="demo",
                is_demo=True,
            )
        if token.startswith("user-"):
            return AuthenticatedUser(
                uid=token,
                email=f"{token}@polaris.edu",
                email_verified=True,
                name=token.replace("-", " ").title(),
            )

    resolved = _verify_polaris_jwt(token, settings)
    if resolved is None:
        resolved = await _verify_firebase_jwt(token)
    if resolved is None:
        resolved = _verify_supabase_token(token, settings)
    if resolved is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token")

    # Enrich with persisted role, username, and enforce ban status
    repo = UserRepository()

    if not resolved.is_demo:
        existing = await repo.get(resolved.uid)
        email_lower = (
            (resolved.email or (existing.email if existing else None) or "").strip().lower()
        )
        is_admin_email = bool(email_lower and email_lower in settings.parsed_admin_emails)
        if existing is None:
            existing = await repo.upsert_user(
                uid=resolved.uid,
                email=resolved.email,
                display_name=resolved.name,
                photo_url=resolved.picture,
                username=resolved.username,
                role="admin" if is_admin_email else "student",
            )
        elif existing.is_banned:
            reason_msg = f" Reason: {existing.banned_reason}" if existing.banned_reason else ""
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                detail=f"Account suspended.{reason_msg}",
            )
        elif (is_admin_email and existing.role != "admin") or (
            not existing.username and resolved.username
        ):
            existing = await repo.upsert_user(
                uid=resolved.uid,
                username=resolved.username,
                role="admin" if is_admin_email else existing.role,
            )

        effective_role = "admin" if (is_admin_email or existing.role == "admin") else existing.role
        return AuthenticatedUser(
            uid=resolved.uid,
            email=resolved.email or existing.email,
            email_verified=resolved.email_verified,
            name=existing.display_name or resolved.name,
            picture=existing.photo_url if existing.photo_url is not None else resolved.picture,
            username=existing.username or resolved.username,
            role=effective_role,
            is_banned=existing.is_banned,
            is_demo=False,
        )

    return resolved


CurrentUser = Annotated[AuthenticatedUser, Depends(verify_id_token)]


async def get_current_user_id(user: CurrentUser) -> str:
    return user.uid


def enforce_demo_quota(user: AuthenticatedUser, kind: str) -> None:
    """Enforce upload and chat turn caps for time-limited demo sessions."""
    if not user.is_demo:
        return
    settings = get_settings()
    if settings.app_env == "test":
        return
    limit = settings.demo_max_uploads if kind == "upload" else settings.demo_max_chats
    key = f"{user.uid}:{kind}"
    used = _demo_usage.get(key, 0)
    if used >= limit:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail=f"Demo limit reached ({limit} {kind}s max). Sign in for full access.",
        )
    _demo_usage[key] = used + 1


def require_admin(user: CurrentUser) -> AuthenticatedUser:
    if user.is_demo or user.role != "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Administrator access required")
    return user


AdminUser = Annotated[AuthenticatedUser, Depends(require_admin)]
