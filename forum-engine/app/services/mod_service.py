from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

import asyncpg

from app.core.errors import AppError
from app.core.pagination import decode_cursor, encode_cursor


async def create_report(
    conn: asyncpg.Connection,
    *,
    reporter_id: UUID,
    community_slug: str,
    target_type: str,
    target_id: UUID,
    reason: str,
) -> dict[str, Any]:
    comm = await conn.fetchrow("SELECT id FROM communities WHERE slug = $1", community_slug)
    if not comm:
        raise AppError("COMMUNITY_NOT_FOUND", f"Community '{community_slug}' not found", 404)

    if target_type == "post":
        belongs = await conn.fetchval(
            "SELECT 1 FROM posts WHERE id = $1 AND community_id = $2",
            target_id,
            comm["id"],
        )
    else:
        belongs = await conn.fetchval(
            """
            SELECT 1
            FROM comments c
            JOIN posts p ON p.id = c.post_id
            WHERE c.id = $1 AND p.community_id = $2
            """,
            target_id,
            comm["id"],
        )
    if not belongs:
        raise AppError("TARGET_NOT_FOUND", "Reported target does not belong to this community", 404)

    row = await conn.fetchrow(
        """
        INSERT INTO reports (community_id, reporter_id, target_type, target_id, reason)
        VALUES ($1, $2, $3::target_type_enum, $4, $5)
        RETURNING id, community_id, reporter_id, target_type::text AS target_type,
                  target_id, reason, status::text AS status, created_at
        """,
        comm["id"],
        reporter_id,
        target_type,
        target_id,
        reason.strip(),
    )
    return dict(row)


async def list_modqueue(
    conn: asyncpg.Connection,
    *,
    community_id: UUID,
    limit: int,
    cursor: str | None,
) -> dict[str, Any]:
    decoded = decode_cursor(cursor) if cursor else None
    if decoded:
        rows = await conn.fetch(
            """
            SELECT r.id, r.target_type::text AS target_type, r.target_id,
                   r.reason, r.status::text AS status, r.created_at,
                   u.username::text AS reporter_username,
                   CASE
                       WHEN r.target_type = 'post' THEN (
                           SELECT LEFT(COALESCE(p.title, ''), 160)
                           FROM posts p WHERE p.id = r.target_id
                       )
                       ELSE (
                           SELECT LEFT(COALESCE(c.body_markdown, ''), 160)
                           FROM comments c WHERE c.id = r.target_id
                       )
                   END AS target_preview
            FROM reports r
            JOIN users u ON u.id = r.reporter_id
            WHERE r.community_id = $1
              AND r.status = 'open'
              AND (r.created_at, r.id) > ($2::timestamptz, $3::uuid)
            ORDER BY r.created_at ASC, r.id ASC
            LIMIT $4
            """,
            community_id,
            datetime.fromisoformat(decoded["created_at"]),
            UUID(decoded["id"]),
            limit + 1,
        )
    else:
        rows = await conn.fetch(
            """
            SELECT r.id, r.target_type::text AS target_type, r.target_id,
                   r.reason, r.status::text AS status, r.created_at,
                   u.username::text AS reporter_username,
                   CASE
                       WHEN r.target_type = 'post' THEN (
                           SELECT LEFT(COALESCE(p.title, ''), 160)
                           FROM posts p WHERE p.id = r.target_id
                       )
                       ELSE (
                           SELECT LEFT(COALESCE(c.body_markdown, ''), 160)
                           FROM comments c WHERE c.id = r.target_id
                       )
                   END AS target_preview
            FROM reports r
            JOIN users u ON u.id = r.reporter_id
            WHERE r.community_id = $1 AND r.status = 'open'
            ORDER BY r.created_at ASC, r.id ASC
            LIMIT $2
            """,
            community_id,
            limit + 1,
        )

    has_more = len(rows) > limit
    sliced = list(rows[:limit])
    next_cursor = None
    if has_more and sliced:
        last = sliced[-1]
        next_cursor = encode_cursor(
            {"created_at": last["created_at"].isoformat(), "id": str(last["id"])}
        )
    return {"items": [dict(r) for r in sliced], "next_cursor": next_cursor, "has_more": has_more}


async def execute_mod_action(
    conn: asyncpg.Connection,
    *,
    community_id: UUID,
    moderator_id: UUID,
    action: str,
    target_id: UUID,
    reason: str | None,
    ban_expires_at: datetime | None,
    report_id: UUID | None,
    metadata: dict[str, Any],
) -> dict[str, Any]:
    async with conn.transaction():
        if action in ("remove_post", "restore_post", "lock_post", "unlock_post", "pin_post", "unpin_post"):
            post = await conn.fetchrow(
                "SELECT id, is_pinned FROM posts WHERE id = $1 AND community_id = $2 FOR UPDATE",
                target_id,
                community_id,
            )
            if not post:
                raise AppError("POST_NOT_FOUND", "Post not found in this community", 404)

            if action == "remove_post":
                await conn.execute(
                    "UPDATE posts SET deleted_at = NOW(), removed_by_mod = TRUE, updated_at = NOW() WHERE id = $1",
                    target_id,
                )
            elif action == "restore_post":
                await conn.execute(
                    "UPDATE posts SET deleted_at = NULL, removed_by_mod = FALSE, updated_at = NOW() WHERE id = $1",
                    target_id,
                )
            elif action == "lock_post":
                await conn.execute("UPDATE posts SET is_locked = TRUE WHERE id = $1", target_id)
            elif action == "unlock_post":
                await conn.execute("UPDATE posts SET is_locked = FALSE WHERE id = $1", target_id)
            elif action == "pin_post":
                if not post["is_pinned"]:
                    pinned_count = await conn.fetchval(
                        "SELECT COUNT(*) FROM posts WHERE community_id = $1 AND is_pinned = TRUE AND deleted_at IS NULL",
                        community_id,
                    )
                    if pinned_count >= 2:
                        raise AppError("MAX_PINNED_REACHED", "Maximum 2 pinned posts per community", 409)
                    await conn.execute("UPDATE posts SET is_pinned = TRUE WHERE id = $1", target_id)
            elif action == "unpin_post":
                await conn.execute("UPDATE posts SET is_pinned = FALSE WHERE id = $1", target_id)

        elif action == "remove_comment":
            comment_exists = await conn.fetchval(
                """
                SELECT 1 FROM comments c
                JOIN posts p ON p.id = c.post_id
                WHERE c.id = $1 AND p.community_id = $2
                FOR UPDATE OF c
                """,
                target_id,
                community_id,
            )
            if not comment_exists:
                raise AppError("COMMENT_NOT_FOUND", "Comment not found in this community", 404)
            await conn.execute(
                "UPDATE comments SET deleted_at = NOW(), removed_by_mod = TRUE, updated_at = NOW() WHERE id = $1",
                target_id,
            )

        elif action == "ban_user":
            await conn.execute(
                """
                INSERT INTO community_memberships (user_id, community_id, role, is_banned, ban_reason, ban_expires_at)
                VALUES ($1, $2, 'member', TRUE, $3, $4)
                ON CONFLICT (user_id, community_id)
                DO UPDATE SET is_banned = TRUE, ban_reason = EXCLUDED.ban_reason, ban_expires_at = EXCLUDED.ban_expires_at
                """,
                target_id,
                community_id,
                reason,
                ban_expires_at,
            )
        elif action == "unban_user":
            await conn.execute(
                """
                UPDATE community_memberships
                SET is_banned = FALSE, ban_reason = NULL, ban_expires_at = NULL
                WHERE user_id = $1 AND community_id = $2
                """,
                target_id,
                community_id,
            )

        if report_id is not None:
            await conn.execute(
                """
                UPDATE reports
                SET status = 'resolved', resolved_by = $2, resolved_at = NOW()
                WHERE id = $1 AND community_id = $3
                """,
                report_id,
                moderator_id,
                community_id,
            )

        log_row = await conn.fetchrow(
            """
            INSERT INTO moderation_logs (community_id, moderator_id, action, target_id, reason, metadata)
            VALUES ($1, $2, $3::mod_action_enum, $4, $5, $6::jsonb)
            RETURNING id, community_id, moderator_id, action::text AS action, target_id, reason, metadata, created_at
            """,
            community_id,
            moderator_id,
            action,
            target_id,
            reason,
            metadata,
        )
    return dict(log_row)
