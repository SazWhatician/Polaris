from __future__ import annotations

import asyncio
import secrets
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.core.config import get_settings
from app.core.deps import CurrentUser, mint_polaris_token
from app.models.user import AuthenticatedUser
from app.repositories.user_repo import (
    UserRepository,
    hash_password,
    normalize_username,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


class AuthTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"  # noqa: S105
    expires_at: str
    needs_username: bool = False
    user: AuthenticatedUser


class RegisterRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=8, max_length=128)
    display_name: str | None = Field(default=None, max_length=80)
    username: str | None = Field(default=None, max_length=32)


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)


class GoogleOAuthExchangeRequest(BaseModel):
    code: str | None = None
    redirect_uri: str | None = None
    id_token: str | None = None
    username: str | None = Field(default=None, max_length=32)


class UsernameAvailabilityResponse(BaseModel):
    username: str
    available: bool
    reason: str | None = None


class UsernameUpdateRequest(BaseModel):
    username: str = Field(min_length=3, max_length=32)


class ProfileUpdateRequest(BaseModel):
    display_name: str | None = Field(default=None, max_length=80)
    picture: str | None = Field(default=None, max_length=500)


class DemoSessionResponse(AuthTokenResponse):
    duration_seconds: int
    max_uploads: int
    max_chats: int


def _to_auth_user(rec: Any, *, is_admin_email: bool) -> AuthenticatedUser:
    role = "admin" if (is_admin_email or rec.role == "admin") else rec.role
    return AuthenticatedUser(
        uid=rec.uid,
        email=rec.email,
        email_verified=True,
        name=rec.display_name,
        picture=rec.photo_url,
        username=rec.username,
        role=role,
        is_banned=rec.is_banned,
        is_demo=False,
    )


@router.post("/demo", response_model=DemoSessionResponse)
async def create_demo_session() -> DemoSessionResponse:
    settings = get_settings()
    demo_uid = f"demo-{secrets.token_hex(6)}"
    base_user = AuthenticatedUser(
        uid=demo_uid,
        email="demo@polaris.edu",
        email_verified=True,
        name="Demo Scholar",
        role="demo",
        is_demo=True,
    )
    token, expires_at = mint_polaris_token(
        base_user, settings=settings, ttl_seconds=settings.demo_duration_seconds
    )
    demo_user = base_user.model_copy(update={"demo_expires_at": expires_at})
    return DemoSessionResponse(
        access_token=token,
        expires_at=expires_at,
        needs_username=False,
        user=demo_user,
        duration_seconds=settings.demo_duration_seconds,
        max_uploads=settings.demo_max_uploads,
        max_chats=settings.demo_max_chats,
    )


@router.post("/register", response_model=AuthTokenResponse, status_code=status.HTTP_201_CREATED)
async def register(body: RegisterRequest) -> AuthTokenResponse:
    settings = get_settings()
    repo = UserRepository()
    email = body.email.strip().lower()
    if "@" not in email:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Valid email is required")

    if await repo.get_by_email(email):
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Email is already registered")

    clean_username: str | None = None
    if body.username and body.username.strip():
        try:
            clean_username = normalize_username(body.username)
        except ValueError as exc:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
        if await repo.get_by_username(clean_username):
            raise HTTPException(
                status.HTTP_409_CONFLICT, detail=f"Username @{clean_username} is already taken"
            )

    uid = f"user-{secrets.token_hex(8)}"
    is_admin = email in settings.parsed_admin_emails
    rec = await repo.upsert_user(
        uid=uid,
        email=email,
        display_name=(body.display_name or email.split("@")[0]).strip(),
        username=clean_username,
        password_hash=hash_password(body.password),
        role="admin" if is_admin else "student",
    )
    auth_user = _to_auth_user(rec, is_admin_email=is_admin)
    token, expires_at = mint_polaris_token(auth_user, settings=settings)
    return AuthTokenResponse(
        access_token=token,
        expires_at=expires_at,
        needs_username=auth_user.username is None,
        user=auth_user,
    )


@router.post("/login", response_model=AuthTokenResponse)
async def login(body: LoginRequest) -> AuthTokenResponse:
    settings = get_settings()
    repo = UserRepository()
    email = body.email.strip().lower()
    rec = await repo.get_by_email(email)
    if rec is None or not verify_password(body.password, rec.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")

    if rec.is_banned:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Account suspended")

    is_admin = email in settings.parsed_admin_emails
    rec = await repo.upsert_user(uid=rec.uid, role="admin" if is_admin else rec.role)
    auth_user = _to_auth_user(rec, is_admin_email=is_admin)
    token, expires_at = mint_polaris_token(auth_user, settings=settings)
    return AuthTokenResponse(
        access_token=token,
        expires_at=expires_at,
        needs_username=auth_user.username is None,
        user=auth_user,
    )


@router.post("/google", response_model=AuthTokenResponse)
async def exchange_google_oauth(body: GoogleOAuthExchangeRequest) -> AuthTokenResponse:
    settings = get_settings()
    raw_id_token = body.id_token

    if not raw_id_token and body.code:
        if not settings.google_client_id or not settings.google_client_secret:
            raise HTTPException(
                status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Server Google OAuth credentials not configured",
            )
        async with httpx.AsyncClient(timeout=10.0) as client:
            token_res = await client.post(
                "https://oauth2.googleapis.com/token",
                data={
                    "code": body.code,
                    "client_id": settings.google_client_id,
                    "client_secret": settings.google_client_secret,
                    "redirect_uri": body.redirect_uri or "",
                    "grant_type": "authorization_code",
                },
            )
        if token_res.status_code != 200:
            raise HTTPException(
                status.HTTP_401_UNAUTHORIZED, detail="Google OAuth code exchange failed"
            )
        raw_id_token = token_res.json().get("id_token")

    if not raw_id_token:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Google ID token or code required")

    try:
        from google.auth.transport import requests as google_requests
        from google.oauth2 import id_token as google_id_token

        id_info = await asyncio.to_thread(
            google_id_token.verify_oauth2_token,
            raw_id_token,
            google_requests.Request(),
            settings.google_client_id or None,
        )
    except Exception as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Invalid Google token") from exc

    sub = str(id_info.get("sub") or "")
    email = str(id_info.get("email") or "").strip().lower()
    if not sub or not email:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Google profile incomplete")

    repo = UserRepository()
    existing = await repo.get_by_email(email)
    uid = existing.uid if existing else f"google-{sub}"
    if existing and existing.is_banned:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Account suspended")

    is_admin = email in settings.parsed_admin_emails
    clean_google_username: str | None = None
    if body.username and body.username.strip() and (existing is None or not existing.username):
        try:
            clean_google_username = normalize_username(body.username)
        except ValueError as exc:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
        owner = await repo.get_by_username(clean_google_username)
        if owner is not None and owner.uid != uid:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                detail=f"Username @{clean_google_username} is already taken",
            )

    rec = await repo.upsert_user(
        uid=uid,
        email=email,
        display_name=id_info.get("name") or email.split("@")[0],
        photo_url=id_info.get("picture"),
        username=clean_google_username,
        role="admin" if is_admin else (existing.role if existing else "student"),
    )
    auth_user = _to_auth_user(rec, is_admin_email=is_admin)
    token, expires_at = mint_polaris_token(auth_user, settings=settings)
    return AuthTokenResponse(
        access_token=token,
        expires_at=expires_at,
        needs_username=auth_user.username is None,
        user=auth_user,
    )


@router.get("/username-available", response_model=UsernameAvailabilityResponse)
async def check_username_available(
    username: str = Query(min_length=1, max_length=32),
) -> UsernameAvailabilityResponse:
    raw = username.strip().lstrip("@").lower()
    try:
        clean = normalize_username(raw)
    except ValueError as exc:
        return UsernameAvailabilityResponse(username=raw, available=False, reason=str(exc))
    owner = await UserRepository().get_by_username(clean)
    if owner is not None:
        return UsernameAvailabilityResponse(
            username=clean,
            available=False,
            reason=f"@{clean} is already taken.",
        )
    return UsernameAvailabilityResponse(username=clean, available=True, reason=None)


@router.post("/username", response_model=AuthenticatedUser)
async def set_username(body: UsernameUpdateRequest, user: CurrentUser) -> AuthenticatedUser:
    if user.is_demo:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, detail="Demo users cannot claim a permanent username"
        )
    repo = UserRepository()
    try:
        updated = await repo.set_username(user.uid, body.username)
    except ValueError as exc:
        msg = str(exc)
        code = status.HTTP_409_CONFLICT if "taken" in msg.lower() else status.HTTP_400_BAD_REQUEST
        raise HTTPException(code, detail=msg) from exc

    if updated is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User record not found")

    settings = get_settings()
    is_admin = bool(updated.email and updated.email.strip().lower() in settings.parsed_admin_emails)
    return _to_auth_user(updated, is_admin_email=is_admin)


@router.patch("/profile", response_model=AuthenticatedUser)
async def update_profile(body: ProfileUpdateRequest, user: CurrentUser) -> AuthenticatedUser:
    if user.is_demo:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Sign in to customize your profile")
    repo = UserRepository()
    updated = await repo.upsert_user(
        uid=user.uid,
        display_name=body.display_name,
        photo_url=body.picture,
    )
    settings = get_settings()
    is_admin = bool(updated.email and updated.email.strip().lower() in settings.parsed_admin_emails)
    return _to_auth_user(updated, is_admin_email=is_admin)
