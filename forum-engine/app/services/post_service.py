from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import UUID

import asyncpg

from app.core.deps import AuthUser
from app.core.errors import AppError
from app.core.ranking import calculate_hot_score


def serialize_post_row(row: asyncpg.Record, viewer_vote: int = 0) -> dict[str, Any]:
    is_deleted = row["deleted_at"] is not None
    if is_deleted:
        body = "[removed by moderator]" if row["removed_by_mod"] else "[deleted]"
        author = None
        link_url = None
        media_metadata = None
    else:
        body = row["body_markdown"]
        author = {"id": row["author_id"], "username": row["author_username"]}
        link_url = row["link_url"]
        media_metadata = row["media_metadata"]

    return {
        "id": row["id"],
        "community_id": row["community_id"],
        "community_slug": row["community_slug"],
        "author": author,
        "title": "[deleted]" if is_deleted and not row["removed_by_mod"] else row["title"],
        "post_type": row["post_type"],
        "body_markdown": body,
        "link_url": link_url,
        "media_metadata": media_metadata,
        "upvotes": row["upvotes"],
        "downvotes": row["downvotes"],
        "score": row["score"],
        "viewer_vote": viewer_vote,
        "comment_count": row["comment_count"],
        "hot_score": row["hot_score"],
        "is_pinned": row["is_pinned"],
        "is_locked": row["is_locked"],
        "is_nsfw": row["is_nsfw"],
        "is_deleted": is_deleted,
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


async def create_post(
    conn: asyncpg.Connection,
    *,
    user: AuthUser,
    community_slug: str,
    title: str,
    post_type: str,
    body_markdown: str | None,
    link_url: str | None,
    media_metadata: dict[str, Any] | None,
    is_nsfw: bool,
) -> dict[str, Any]:
    comm = await conn.fetchrow(
        "SELECT id, slug::text AS slug, visibility::text AS visibility FROM communities WHERE slug = $1",
        community_slug,
    )
    if not comm:
        raise AppError("COMMUNITY_NOT_FOUND", f"Community '{community_slug}' not found", 404)

    membership = await conn.fetchrow(
        """
        SELECT role::text AS role, is_banned, ban_expires_at
        FROM community_memberships
        WHERE user_id = $1 AND community_id = $2
        """,
        user.id,
        comm["id"],
    )
    if membership:
        is_actively_banned = await conn.fetchval(
            "SELECT $1::bool AND ($2::timestamptz IS NULL OR $2::timestamptz > NOW())",
            membership["is_banned"],
            membership["ban_expires_at"],
        )
        if is_actively_banned:
            raise AppError("COMMUNITY_BANNED", "You are banned from this community", 403)

    if comm["visibility"] == "private" and not membership and user.global_role != "admin":
        raise AppError("FORBIDDEN", "Membership required for private community", 403)
    if (
        comm["visibility"] == "restricted"
        and (not membership or membership["role"] not in ("moderator", "owner"))
        and user.global_role != "admin"
    ):
        raise AppError("FORBIDDEN", "Only moderators may post in restricted communities", 403)

    now = datetime.now(UTC)
    initial_hot = calculate_hot_score(1, now.timestamp())

    async with conn.transaction():
        row = await conn.fetchrow(
            """
            INSERT INTO posts (
                community_id, author_id, title, post_type,
                body_markdown, link_url, media_metadata,
                upvotes, downvotes, score, hot_score, is_nsfw,
                created_at, updated_at
            )
            VALUES ($1, $2, $3, $4::post_type_enum, $5, $6, $7::jsonb, 1, 0, 1, $8, $9, $10, $10)
            RETURNING id, community_id, author_id, title, post_type::text AS post_type,
                      body_markdown, link_url, media_metadata,
                      upvotes, downvotes, score, comment_count,
                      hot_score, is_pinned, is_locked, is_nsfw,
                      removed_by_mod, created_at, updated_at, deleted_at
            """,
            comm["id"],
            user.id,
            title.strip(),
            post_type,
            body_markdown,
            link_url,
            media_metadata,
            initial_hot,
            is_nsfw,
            now,
        )
        await conn.execute(
            "INSERT INTO post_votes (user_id, post_id, value) VALUES ($1, $2, 1)",
            user.id,
            row["id"],
        )

    full = dict(row)
    full["community_slug"] = comm["slug"]
    full["author_username"] = user.username
    return serialize_post_row(full, viewer_vote=1)  # type: ignore[arg-type]


async def get_post(
    conn: asyncpg.Connection,
    *,
    post_id: UUID,
    viewer_id: UUID | None,
) -> dict[str, Any]:
    row = await conn.fetchrow(
        """
        SELECT p.id, p.community_id, c.slug::text AS community_slug,
               p.author_id, u.username::text AS author_username,
               p.title, p.post_type::text AS post_type,
               p.body_markdown, p.link_url, p.media_metadata,
               p.upvotes, p.downvotes, p.score, p.comment_count,
               p.hot_score, p.is_pinned, p.is_locked, p.is_nsfw,
               p.removed_by_mod, p.created_at, p.updated_at, p.deleted_at
        FROM posts p
        JOIN communities c ON c.id = p.community_id
        JOIN users u ON u.id = p.author_id
        WHERE p.id = $1
        """,
        post_id,
    )
    if not row:
        raise AppError("POST_NOT_FOUND", "Post not found", 404)

    viewer_vote = 0
    if viewer_id is not None and row["deleted_at"] is None:
        v = await conn.fetchval(
            "SELECT value FROM post_votes WHERE user_id = $1 AND post_id = $2",
            viewer_id,
            post_id,
        )
        viewer_vote = v or 0

    return serialize_post_row(row, viewer_vote=viewer_vote)


async def update_post(
    conn: asyncpg.Connection,
    *,
    post_id: UUID,
    user: AuthUser,
    body_markdown: str,
) -> dict[str, Any]:
    row = await conn.fetchrow(
        """
        SELECT id, author_id, post_type::text AS post_type, deleted_at
        FROM posts
        WHERE id = $1
        """,
        post_id,
    )
    if not row or row["deleted_at"] is not None:
        raise AppError("POST_NOT_FOUND", "Post not found", 404)
    if row["author_id"] != user.id:
        raise AppError("FORBIDDEN", "Only the post author can edit this post", 403)
    if row["post_type"] != "text":
        raise AppError("INVALID_POST_TYPE", "Only text posts can be edited", 400)

    await conn.execute(
        """
        UPDATE posts
        SET body_markdown = $2, updated_at = NOW()
        WHERE id = $1
        """,
        post_id,
        body_markdown,
    )
    return await get_post(conn, post_id=post_id, viewer_id=user.id)


async def soft_delete_post(
    conn: asyncpg.Connection,
    *,
    post_id: UUID,
    actor: AuthUser,
) -> None:
    async with conn.transaction():
        row = await conn.fetchrow(
            """
            SELECT id, community_id, author_id, deleted_at
            FROM posts
            WHERE id = $1
            FOR UPDATE
            """,
            post_id,
        )
        if not row or row["deleted_at"] is not None:
            raise AppError("POST_NOT_FOUND", "Post not found", 404)

        is_author = row["author_id"] == actor.id
        is_mod = False
        if not is_author:
            if actor.global_role == "admin":
                is_mod = True
            else:
                mem = await conn.fetchrow(
                    """
                    SELECT role::text AS role, is_banned, ban_expires_at
                    FROM community_memberships
                    WHERE user_id = $1 AND community_id = $2
                    """,
                    actor.id,
                    row["community_id"],
                )
                if mem and mem["role"] in ("moderator", "owner"):
                    is_actively_banned = await conn.fetchval(
                        "SELECT $1::bool AND ($2::timestamptz IS NULL OR $2::timestamptz > NOW())",
                        mem["is_banned"],
                        mem["ban_expires_at"],
                    )
                    if not is_actively_banned:
                        is_mod = True

        if not is_author and not is_mod:
            raise AppError("FORBIDDEN", "Not authorized to delete this post", 403)

        removed_by_mod = bool(is_mod and not is_author)
        await conn.execute(
            """
            UPDATE posts
            SET deleted_at = NOW(), removed_by_mod = $2, updated_at = NOW()
            WHERE id = $1
            """,
            post_id,
            removed_by_mod,
        )

        if removed_by_mod:
            await conn.execute(
                """
                INSERT INTO moderation_logs (community_id, moderator_id, action, target_id, reason)
                VALUES ($1, $2, 'remove_post', $3, 'Removed via DELETE /posts/{id}')
                """,
                row["community_id"],
                actor.id,
                post_id,
            )
