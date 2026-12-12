from __future__ import annotations

from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, Response, status

from app.core.deps import AuthUser, get_current_user, get_optional_user
from app.core.rate_limit import rate_limit
from app.db import get_db_conn
from app.schemas.post import (
    PostCreateRequest,
    PostResponse,
    PostUpdateRequest,
    VoteRequest,
    VoteResponse,
)
from app.services.post_service import (
    create_post,
    get_post,
    soft_delete_post,
    update_post,
)
from app.services.vote_service import cast_post_vote

router = APIRouter(prefix="/api/v1", tags=["Posts & Voting"])


@router.post(
    "/communities/{slug}/posts",
    response_model=PostResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("posts_create", 10, 600))],
)
async def create_post_route(
    slug: str,
    body: PostCreateRequest,
    user: AuthUser = Depends(get_current_user),
    conn: asyncpg.Connection = Depends(get_db_conn),
) -> PostResponse:
    data = await create_post(
        conn,
        user=user,
        community_slug=slug,
        title=body.title,
        post_type=body.post_type,
        body_markdown=body.body_markdown,
        link_url=body.link_url,
        media_metadata=body.media_metadata,
        is_nsfw=body.is_nsfw,
    )
    return PostResponse(**data)


@router.get(
    "/posts/{post_id}",
    response_model=PostResponse,
    dependencies=[Depends(rate_limit("posts_read", 120, 60))],
)
async def get_post_route(
    post_id: UUID,
    viewer: AuthUser | None = Depends(get_optional_user),
    conn: asyncpg.Connection = Depends(get_db_conn),
) -> PostResponse:
    data = await get_post(conn, post_id=post_id, viewer_id=viewer.id if viewer else None)
    return PostResponse(**data)


@router.patch(
    "/posts/{post_id}",
    response_model=PostResponse,
    dependencies=[Depends(rate_limit("posts_update", 20, 60))],
)
async def update_post_route(
    post_id: UUID,
    body: PostUpdateRequest,
    user: AuthUser = Depends(get_current_user),
    conn: asyncpg.Connection = Depends(get_db_conn),
) -> PostResponse:
    data = await update_post(
        conn,
        post_id=post_id,
        user=user,
        body_markdown=body.body_markdown,
    )
    return PostResponse(**data)


@router.delete(
    "/posts/{post_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(rate_limit("posts_delete", 20, 60))],
)
async def delete_post_route(
    post_id: UUID,
    user: AuthUser = Depends(get_current_user),
    conn: asyncpg.Connection = Depends(get_db_conn),
) -> Response:
    await soft_delete_post(conn, post_id=post_id, actor=user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put(
    "/posts/{post_id}/vote",
    response_model=VoteResponse,
    dependencies=[Depends(rate_limit("posts_vote", 60, 60))],
)
async def vote_post_route(
    post_id: UUID,
    body: VoteRequest,
    user: AuthUser = Depends(get_current_user),
    conn: asyncpg.Connection = Depends(get_db_conn),
) -> VoteResponse:
    data = await cast_post_vote(conn, user.id, post_id, body.value)
    return VoteResponse(**data)
