from __future__ import annotations

from typing import Literal

import asyncpg
import redis.asyncio as redis
from fastapi import APIRouter, Depends, Query

from app.core.deps import AuthUser, get_optional_user
from app.core.errors import AppError
from app.core.rate_limit import rate_limit
from app.db import get_db_conn
from app.redis_client import get_redis_client
from app.services.feed_service import get_community_posts, get_feed, search_entities

router = APIRouter(prefix="/api/v1", tags=["Feeds & Search"])

FeedSort = Literal["hot", "new", "top"]
FeedWindow = Literal["day", "week", "month", "year", "all"]
SearchType = Literal["posts", "communities"]


@router.get(
    "/feed",
    dependencies=[Depends(rate_limit("feed_global", 60, 60))],
)
async def global_feed_route(
    sort: FeedSort = Query(default="hot"),
    window: FeedWindow = Query(default="all"),
    limit: int = Query(default=20, ge=1, le=50),
    cursor: str | None = Query(default=None),
    viewer: AuthUser | None = Depends(get_optional_user),
    conn: asyncpg.Connection = Depends(get_db_conn),
    redis_client: redis.Redis = Depends(get_redis_client),
) -> dict:
    try:
        return await get_feed(
            conn,
            redis_client,
            viewer_id=viewer.id if viewer else None,
            sort=sort,
            window=window,
            limit=limit,
            cursor=cursor,
        )
    except ValueError as exc:
        raise AppError("INVALID_CURSOR", str(exc), 400) from exc


@router.get(
    "/communities/{slug}/posts",
    dependencies=[Depends(rate_limit("feed_community", 60, 60))],
)
async def community_feed_route(
    slug: str,
    sort: FeedSort = Query(default="hot"),
    window: FeedWindow = Query(default="all"),
    limit: int = Query(default=20, ge=1, le=50),
    cursor: str | None = Query(default=None),
    viewer: AuthUser | None = Depends(get_optional_user),
    conn: asyncpg.Connection = Depends(get_db_conn),
) -> dict:
    try:
        return await get_community_posts(
            conn,
            slug=slug,
            viewer_id=viewer.id if viewer else None,
            sort=sort,
            window=window,
            limit=limit,
            cursor=cursor,
        )
    except ValueError as exc:
        raise AppError("INVALID_CURSOR", str(exc), 400) from exc


@router.get(
    "/search",
    dependencies=[Depends(rate_limit("search", 30, 60))],
)
async def search_route(
    q: str = Query(min_length=1, max_length=200),
    type: SearchType = Query(default="posts"),
    community: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=50),
    cursor: str | None = Query(default=None),
    viewer: AuthUser | None = Depends(get_optional_user),
    conn: asyncpg.Connection = Depends(get_db_conn),
) -> dict:
    try:
        return await search_entities(
            conn,
            q=q.strip(),
            search_type=type,
            community_slug=community,
            viewer_id=viewer.id if viewer else None,
            limit=limit,
            cursor=cursor,
        )
    except ValueError as exc:
        raise AppError("INVALID_CURSOR", str(exc), 400) from exc
