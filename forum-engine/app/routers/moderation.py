from __future__ import annotations

from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, Query, status

from app.core.deps import AuthUser, get_current_user, require_mod
from app.core.errors import AppError
from app.core.rate_limit import rate_limit
from app.db import get_db_conn
from app.schemas.moderation import ModActionRequest, ReportCreateRequest
from app.services.mod_service import create_report, execute_mod_action, list_modqueue

router = APIRouter(prefix="/api/v1", tags=["Moderation"])


@router.post(
    "/reports",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("reports_create", 15, 600))],
)
async def create_report_route(
    body: ReportCreateRequest,
    user: AuthUser = Depends(get_current_user),
    conn: asyncpg.Connection = Depends(get_db_conn),
) -> dict:
    return await create_report(
        conn,
        reporter_id=user.id,
        community_slug=body.community_slug,
        target_type=body.target_type,
        target_id=body.target_id,
        reason=body.reason,
    )


@router.get(
    "/communities/{slug}/modqueue",
    dependencies=[Depends(rate_limit("modqueue_read", 60, 60))],
)
async def read_modqueue_route(
    slug: str,
    limit: int = Query(default=20, ge=1, le=50),
    cursor: str | None = Query(default=None),
    mod_ctx: tuple[AuthUser, UUID] = Depends(require_mod),
    conn: asyncpg.Connection = Depends(get_db_conn),
) -> dict:
    _, community_id = mod_ctx
    try:
        return await list_modqueue(conn, community_id=community_id, limit=limit, cursor=cursor)
    except ValueError as exc:
        raise AppError("INVALID_CURSOR", str(exc), 400) from exc


@router.post(
    "/communities/{slug}/mod/actions",
    dependencies=[Depends(rate_limit("mod_actions", 30, 60))],
)
async def execute_mod_action_route(
    slug: str,
    body: ModActionRequest,
    mod_ctx: tuple[AuthUser, UUID] = Depends(require_mod),
    conn: asyncpg.Connection = Depends(get_db_conn),
) -> dict:
    moderator, community_id = mod_ctx
    return await execute_mod_action(
        conn,
        community_id=community_id,
        moderator_id=moderator.id,
        action=body.action,
        target_id=body.target_id,
        reason=body.reason,
        ban_expires_at=body.ban_expires_at,
        report_id=body.report_id,
        metadata=body.metadata,
    )
