from __future__ import annotations

from uuid import UUID

import asyncpg
import redis.asyncio as redis
from fastapi import APIRouter, Depends, Response, status

from app.core.deps import AuthUser, get_current_user, get_optional_user, require_mod
from app.core.rate_limit import rate_limit
from app.db import get_db_conn
from app.redis_client import get_redis_client
from app.schemas.community import (
    CommunityCreateRequest,
    CommunityResponse,
    CommunityUpdateRequest,
    ViewerMembership,
)
from app.services.community_service import (
    create_community,
    get_community,
    join_community,
    leave_community,
    update_community,
)

router = APIRouter(prefix="/api/v1/communities", tags=["Communities"])


@router.post(
    "",
    response_model=CommunityResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("comm_create", 5, 3600))],
)
async def create_community_route(
    body: CommunityCreateRequest,
    user: AuthUser = Depends(get_current_user),
    conn: asyncpg.Connection = Depends(get_db_conn),
) -> CommunityResponse:
    data = await create_community(
        conn,
        user_id=user.id,
        slug=body.slug,
        title=body.title,
        description=body.description,
        rules=[r.model_dump() for r in body.rules],
        visibility=body.visibility,
    )
    return CommunityResponse(**data)


@router.get(
    "/{slug}",
    response_model=CommunityResponse,
    dependencies=[Depends(rate_limit("comm_read", 120, 60))],
)
async def read_community_route(
    slug: str,
    viewer: AuthUser | None = Depends(get_optional_user),
    conn: asyncpg.Connection = Depends(get_db_conn),
    redis_client: redis.Redis = Depends(get_redis_client),
) -> CommunityResponse:
    data = await get_community(
        conn,
        redis_client,
        slug=slug,
        viewer_id=viewer.id if viewer else None,
    )
    return CommunityResponse(**data)


@router.patch(
    "/{slug}",
    response_model=CommunityResponse,
    dependencies=[Depends(rate_limit("comm_update", 20, 60))],
)
async def update_community_route(
    slug: str,
    body: CommunityUpdateRequest,
    mod_ctx: tuple[AuthUser, UUID] = Depends(require_mod),
    conn: asyncpg.Connection = Depends(get_db_conn),
    redis_client: redis.Redis = Depends(get_redis_client),
) -> CommunityResponse:
    _, community_id = mod_ctx
    data = await update_community(
        conn,
        redis_client,
        community_id=community_id,
        slug=slug,
        title=body.title,
        description=body.description,
        rules=[r.model_dump() for r in body.rules] if body.rules is not None else None,
        visibility=body.visibility,
    )
    return CommunityResponse(**data)


@router.post(
    "/{slug}/membership",
    response_model=ViewerMembership,
    dependencies=[Depends(rate_limit("comm_membership", 30, 60))],
)
async def join_community_route(
    slug: str,
    user: AuthUser = Depends(get_current_user),
    conn: asyncpg.Connection = Depends(get_db_conn),
    redis_client: redis.Redis = Depends(get_redis_client),
) -> ViewerMembership:
    data = await join_community(conn, redis_client, user_id=user.id, slug=slug)
    return ViewerMembership(**data)


@router.delete(
    "/{slug}/membership",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(rate_limit("comm_membership", 30, 60))],
)
async def leave_community_route(
    slug: str,
    user: AuthUser = Depends(get_current_user),
    conn: asyncpg.Connection = Depends(get_db_conn),
    redis_client: redis.Redis = Depends(get_redis_client),
) -> Response:
    await leave_community(conn, redis_client, user_id=user.id, slug=slug)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
