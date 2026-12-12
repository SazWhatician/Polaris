from __future__ import annotations

from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, Query, Response, status

from app.core.deps import AuthUser, get_current_user, get_optional_user
from app.core.errors import AppError
from app.core.rate_limit import rate_limit
from app.db import get_db_conn
from app.schemas.comment import CommentCreateRequest, CommentSort, CommentUpdateRequest
from app.schemas.post import VoteRequest, VoteResponse
from app.services.comment_service import (
    create_comment,
    get_comment_replies,
    get_post_comments,
    soft_delete_comment,
    update_comment,
)
from app.services.vote_service import cast_comment_vote

router = APIRouter(prefix="/api/v1", tags=["Comments"])


@router.get(
    "/posts/{post_id}/comments",
    dependencies=[Depends(rate_limit("comments_list", 60, 60))],
)
async def list_comments_route(
    post_id: UUID,
    sort: CommentSort = Query(default="best"),
    depth: int = Query(default=5, ge=1, le=10),
    limit: int = Query(default=20, ge=1, le=50),
    cursor: str | None = Query(default=None),
    viewer: AuthUser | None = Depends(get_optional_user),
    conn: asyncpg.Connection = Depends(get_db_conn),
) -> dict:
    try:
        return await get_post_comments(
            conn,
            post_id=post_id,
            viewer_id=viewer.id if viewer else None,
            sort=sort,
            max_depth=depth,
            limit=limit,
            cursor=cursor,
        )
    except ValueError as exc:
        raise AppError("INVALID_CURSOR", str(exc), 400) from exc


@router.get(
    "/comments/{comment_id}/replies",
    dependencies=[Depends(rate_limit("comments_replies", 60, 60))],
)
async def list_comment_replies_route(
    comment_id: UUID,
    depth: int = Query(default=5, ge=1, le=10),
    viewer: AuthUser | None = Depends(get_optional_user),
    conn: asyncpg.Connection = Depends(get_db_conn),
) -> list[dict]:
    return await get_comment_replies(
        conn,
        comment_id=comment_id,
        viewer_id=viewer.id if viewer else None,
        depth=depth,
    )


@router.post(
    "/posts/{post_id}/comments",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("comments_create", 20, 300))],
)
async def create_comment_route(
    post_id: UUID,
    body: CommentCreateRequest,
    user: AuthUser = Depends(get_current_user),
    conn: asyncpg.Connection = Depends(get_db_conn),
) -> dict:
    return await create_comment(
        conn,
        post_id=post_id,
        user=user,
        body_markdown=body.body_markdown,
        parent_id=body.parent_id,
    )


@router.patch(
    "/comments/{comment_id}",
    dependencies=[Depends(rate_limit("comments_update", 20, 60))],
)
async def update_comment_route(
    comment_id: UUID,
    body: CommentUpdateRequest,
    user: AuthUser = Depends(get_current_user),
    conn: asyncpg.Connection = Depends(get_db_conn),
) -> dict:
    return await update_comment(
        conn,
        comment_id=comment_id,
        user=user,
        body_markdown=body.body_markdown,
    )


@router.delete(
    "/comments/{comment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(rate_limit("comments_delete", 20, 60))],
)
async def delete_comment_route(
    comment_id: UUID,
    user: AuthUser = Depends(get_current_user),
    conn: asyncpg.Connection = Depends(get_db_conn),
) -> Response:
    await soft_delete_comment(conn, comment_id=comment_id, actor=user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put(
    "/comments/{comment_id}/vote",
    response_model=VoteResponse,
    dependencies=[Depends(rate_limit("comments_vote", 60, 60))],
)
async def vote_comment_route(
    comment_id: UUID,
    body: VoteRequest,
    user: AuthUser = Depends(get_current_user),
    conn: asyncpg.Connection = Depends(get_db_conn),
) -> VoteResponse:
    data = await cast_comment_vote(conn, user.id, comment_id, body.value)
    return VoteResponse(**data)
