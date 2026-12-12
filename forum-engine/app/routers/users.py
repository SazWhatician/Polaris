from __future__ import annotations

import asyncpg
from fastapi import APIRouter, Depends, Query

from app.core.deps import AuthUser, get_optional_user
from app.core.errors import AppError
from app.core.rate_limit import rate_limit
from app.db import get_db_conn
from app.schemas.auth import PublicUserProfile
from app.services.auth_service import get_public_user, list_user_posts

router = APIRouter(prefix="/api/v1/users", tags=["Users"])


@router.get(
    "/{username}",
    response_model=PublicUserProfile,
    dependencies=[Depends(rate_limit("users_read", 60, 60))],
)
async def read_user_profile(
    username: str,
    conn: asyncpg.Connection = Depends(get_db_conn),
) -> PublicUserProfile:
    profile = await get_public_user(conn, username)
    return PublicUserProfile(**profile)


@router.get(
    "/{username}/posts",
    dependencies=[Depends(rate_limit("users_posts", 60, 60))],
)
async def read_user_posts(
    username: str,
    limit: int = Query(default=20, ge=1, le=50),
    cursor: str | None = Query(default=None),
    viewer: AuthUser | None = Depends(get_optional_user),
    conn: asyncpg.Connection = Depends(get_db_conn),
) -> dict:
    try:
        return await list_user_posts(
            conn,
            username=username,
            viewer_id=viewer.id if viewer else None,
            limit=limit,
            cursor=cursor,
        )
    except ValueError as exc:
        raise AppError("INVALID_CURSOR", str(exc), 400) from exc
