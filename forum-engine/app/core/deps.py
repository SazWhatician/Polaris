from __future__ import annotations

from dataclasses import dataclass
from uuid import UUID

import asyncpg
from fastapi import Depends, Request

from app.config import Settings, get_settings
from app.core.errors import AppError
from app.core.security import decode_access_token
from app.db import get_db_conn


@dataclass(frozen=True, slots=True)
class AuthUser:
    id: UUID
    username: str
    global_role: str


async def _resolve_user_from_header(
    request: Request,
    conn: asyncpg.Connection,
    settings: Settings,
    *,
    required: bool,
) -> AuthUser | None:
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        if required:
            raise AppError("UNAUTHORIZED", "Missing bearer token", 401)
        return None

    token = auth_header[7:].strip()
    if not token:
        if required:
            raise AppError("UNAUTHORIZED", "Missing bearer token", 401)
        return None

    payload = decode_access_token(token, settings)
    try:
        user_id = UUID(str(payload["sub"]))
    except ValueError as exc:
        raise AppError("INVALID_TOKEN", "Invalid user identifier in token", 401) from exc

    row = await conn.fetchrow(
        """
        SELECT id, username::text AS username, global_role::text AS global_role,
               is_suspended, deleted_at
        FROM users
        WHERE id = $1
        """,
        user_id,
    )
    if not row or row["deleted_at"] is not None:
        raise AppError("UNAUTHORIZED", "User account not found", 401)
    if row["is_suspended"]:
        raise AppError("ACCOUNT_SUSPENDED", "Account is suspended", 403)

    request.state.user_id = str(row["id"])
    return AuthUser(
        id=row["id"],
        username=row["username"],
        global_role=row["global_role"],
    )


async def get_current_user(
    request: Request,
    conn: asyncpg.Connection = Depends(get_db_conn),
    settings: Settings = Depends(get_settings),
) -> AuthUser:
    user = await _resolve_user_from_header(request, conn, settings, required=True)
    assert user is not None
    return user


async def get_optional_user(
    request: Request,
    conn: asyncpg.Connection = Depends(get_db_conn),
    settings: Settings = Depends(get_settings),
) -> AuthUser | None:
    return await _resolve_user_from_header(request, conn, settings, required=False)


async def require_mod(
    slug: str,
    user: AuthUser = Depends(get_current_user),
    conn: asyncpg.Connection = Depends(get_db_conn),
) -> tuple[AuthUser, UUID]:
    """Ensure the authenticated user is a non-banned moderator/owner of `slug` (or global admin)."""
    comm = await conn.fetchrow(
        "SELECT id FROM communities WHERE slug = $1",
        slug,
    )
    if not comm:
        raise AppError("COMMUNITY_NOT_FOUND", f"Community '{slug}' not found", 404)

    community_id: UUID = comm["id"]
    if user.global_role == "admin":
        return user, community_id

    membership = await conn.fetchrow(
        """
        SELECT role::text AS role, is_banned, ban_expires_at
        FROM community_memberships
        WHERE user_id = $1 AND community_id = $2
        """,
        user.id,
        community_id,
    )
    if not membership:
        raise AppError("FORBIDDEN", "Moderator privileges required", 403)

    is_actively_banned = await conn.fetchval(
        "SELECT $1::bool AND ($2::timestamptz IS NULL OR $2::timestamptz > NOW())",
        membership["is_banned"],
        membership["ban_expires_at"],
    )
    if is_actively_banned:
        raise AppError("COMMUNITY_BANNED", "You are banned from this community", 403)

    if membership["role"] not in ("moderator", "owner"):
        raise AppError("FORBIDDEN", "Moderator privileges required", 403)

    return user, community_id
