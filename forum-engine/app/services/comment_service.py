from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

import asyncpg

from app.core.deps import AuthUser
from app.core.errors import AppError
from app.core.pagination import decode_cursor, encode_cursor
from app.core.ranking import build_comment_path, calculate_wilson_score


def assemble_comment_tree(
    rows: list[dict], viewer_votes: dict[str, int]
) -> list[dict]:
    """
    Expects `rows` ordered by (depth ASC, sort_metric DESC, id DESC).
    Masks soft-deleted comments while preserving children.
    """
    nodes: dict[str, dict] = {}
    roots: list[dict] = []

    for r in rows:
        cid = str(r["id"])
        is_deleted = r["deleted_at"] is not None
        if is_deleted:
            body = "[removed by moderator]" if r["removed_by_mod"] else "[deleted]"
            author = None
        else:
            body = r["body_markdown"]
            author = {"id": str(r["author_id"]), "username": r["author_username"]}

        node = {
            "id": cid,
            "post_id": str(r["post_id"]),
            "parent_id": str(r["parent_id"]) if r["parent_id"] else None,
            "depth": r["depth"],
            "author": author,
            "body_markdown": body,
            "score": r["score"],
            "viewer_vote": viewer_votes.get(cid, 0),
            "reply_count": r["reply_count"],
            "created_at": r["created_at"].isoformat(),
            "is_deleted": is_deleted,
            "replies": [],
            "has_more_replies": False,
        }
        nodes[cid] = node

        parent_id = node["parent_id"]
        if parent_id and parent_id in nodes:
            nodes[parent_id]["replies"].append(node)
        else:
            roots.append(node)

    # Mark collapsed branches (nodes whose loaded direct replies < reply_count)
    for node in nodes.values():
        if node["reply_count"] > len(node["replies"]):
            node["has_more_replies"] = True

    return roots


async def _hydrate_comment_votes(
    conn: asyncpg.Connection, viewer_id: UUID | None, comment_ids: list[UUID]
) -> dict[str, int]:
    if viewer_id is None or not comment_ids:
        return {}
    rows = await conn.fetch(
        "SELECT comment_id, value FROM comment_votes WHERE user_id = $1 AND comment_id = ANY($2::uuid[])",
        viewer_id,
        comment_ids,
    )
    return {str(r["comment_id"]): int(r["value"]) for r in rows}


async def get_post_comments(
    conn: asyncpg.Connection,
    *,
    post_id: UUID,
    viewer_id: UUID | None,
    sort: str,
    max_depth: int,
    limit: int,
    cursor: str | None,
) -> dict[str, Any]:
    post_exists = await conn.fetchval("SELECT 1 FROM posts WHERE id = $1", post_id)
    if not post_exists:
        raise AppError("POST_NOT_FOUND", "Post not found", 404)

    decoded = decode_cursor(cursor) if cursor else None

    if sort == "new":
        order_col = "created_at"
        if decoded:
            roots = await conn.fetch(
                """
                SELECT id, path::text AS path, created_at
                FROM comments
                WHERE post_id = $1 AND parent_id IS NULL
                  AND (created_at, id) < ($2::timestamptz, $3::uuid)
                ORDER BY created_at DESC, id DESC
                LIMIT $4
                """,
                post_id,
                datetime.fromisoformat(decoded["val"]),
                UUID(decoded["id"]),
                limit + 1,
            )
        else:
            roots = await conn.fetch(
                """
                SELECT id, path::text AS path, created_at
                FROM comments
                WHERE post_id = $1 AND parent_id IS NULL
                ORDER BY created_at DESC, id DESC
                LIMIT $2
                """,
                post_id,
                limit + 1,
            )
        sort_expr = "c.created_at DESC, c.id DESC"
    elif sort == "top":
        order_col = "score"
        if decoded:
            roots = await conn.fetch(
                """
                SELECT id, path::text AS path, score
                FROM comments
                WHERE post_id = $1 AND parent_id IS NULL
                  AND (score, id) < ($2::int, $3::uuid)
                ORDER BY score DESC, id DESC
                LIMIT $4
                """,
                post_id,
                int(decoded["val"]),
                UUID(decoded["id"]),
                limit + 1,
            )
        else:
            roots = await conn.fetch(
                """
                SELECT id, path::text AS path, score
                FROM comments
                WHERE post_id = $1 AND parent_id IS NULL
                ORDER BY score DESC, id DESC
                LIMIT $2
                """,
                post_id,
                limit + 1,
            )
        sort_expr = "c.score DESC, c.id DESC"
    else:
        order_col = "wilson_score"
        if decoded:
            roots = await conn.fetch(
                """
                SELECT id, path::text AS path, wilson_score
                FROM comments
                WHERE post_id = $1 AND parent_id IS NULL
                  AND (wilson_score, id) < ($2::double precision, $3::uuid)
                ORDER BY wilson_score DESC, id DESC
                LIMIT $4
                """,
                post_id,
                float(decoded["val"]),
                UUID(decoded["id"]),
                limit + 1,
            )
        else:
            roots = await conn.fetch(
                """
                SELECT id, path::text AS path, wilson_score
                FROM comments
                WHERE post_id = $1 AND parent_id IS NULL
                ORDER BY wilson_score DESC, id DESC
                LIMIT $2
                """,
                post_id,
                limit + 1,
            )
        sort_expr = "c.wilson_score DESC, c.id DESC"

    has_more = len(roots) > limit
    root_slice = list(roots[:limit])
    if not root_slice:
        return {"items": [], "next_cursor": None, "has_more": False}

    root_paths = [r["path"] for r in root_slice]
    all_rows = await conn.fetch(
        f"""
        SELECT c.id, c.post_id, c.author_id, u.username::text AS author_username,
               c.parent_id, c.depth, c.reply_count, c.body_markdown,
               c.score, c.wilson_score, c.removed_by_mod, c.created_at, c.deleted_at
        FROM comments c
        JOIN users u ON u.id = c.author_id
        WHERE c.post_id = $1
          AND c.path <@ ANY($2::ltree[])
          AND c.depth <= $3
        ORDER BY c.depth ASC, {sort_expr}
        """,
        post_id,
        root_paths,
        max_depth,
    )

    comment_ids = [r["id"] for r in all_rows]
    viewer_votes = await _hydrate_comment_votes(conn, viewer_id, comment_ids)
    tree = assemble_comment_tree([dict(r) for r in all_rows], viewer_votes)

    next_cursor = None
    if has_more and root_slice:
        last_root = root_slice[-1]
        val = last_root[order_col]
        next_cursor = encode_cursor(
            {
                "val": val.isoformat() if hasattr(val, "isoformat") else val,
                "id": str(last_root["id"]),
            }
        )

    return {"items": tree, "next_cursor": next_cursor, "has_more": has_more}


async def get_comment_replies(
    conn: asyncpg.Connection,
    *,
    comment_id: UUID,
    viewer_id: UUID | None,
    depth: int,
) -> list[dict]:
    parent = await conn.fetchrow(
        "SELECT id, post_id, path::text AS path, depth FROM comments WHERE id = $1",
        comment_id,
    )
    if not parent:
        raise AppError("COMMENT_NOT_FOUND", "Comment not found", 404)

    rows = await conn.fetch(
        """
        SELECT c.id, c.post_id, c.author_id, u.username::text AS author_username,
               c.parent_id, c.depth, c.reply_count, c.body_markdown,
               c.score, c.wilson_score, c.removed_by_mod, c.created_at, c.deleted_at
        FROM comments c
        JOIN users u ON u.id = c.author_id
        WHERE c.post_id = $1
          AND c.path <@ $2::ltree
          AND c.depth > $3
          AND c.depth <= $4
        ORDER BY c.depth ASC, c.wilson_score DESC, c.id DESC
        """,
        parent["post_id"],
        parent["path"],
        parent["depth"],
        parent["depth"] + depth,
    )
    viewer_votes = await _hydrate_comment_votes(conn, viewer_id, [r["id"] for r in rows])
    return assemble_comment_tree([dict(r) for r in rows], viewer_votes)


async def create_comment(
    conn: asyncpg.Connection,
    *,
    post_id: UUID,
    user: AuthUser,
    body_markdown: str,
    parent_id: UUID | None,
) -> dict[str, Any]:
    async with conn.transaction():
        post = await conn.fetchrow(
            """
            SELECT id, community_id, is_locked, deleted_at
            FROM posts
            WHERE id = $1
            FOR UPDATE
            """,
            post_id,
        )
        if not post or post["deleted_at"] is not None:
            raise AppError("POST_NOT_FOUND", "Post not found", 404)
        if post["is_locked"]:
            raise AppError("POST_LOCKED", "Comments are locked on this post", 403)

        membership = await conn.fetchrow(
            """
            SELECT is_banned, ban_expires_at
            FROM community_memberships
            WHERE user_id = $1 AND community_id = $2
            """,
            user.id,
            post["community_id"],
        )
        if membership:
            is_actively_banned = await conn.fetchval(
                "SELECT $1::bool AND ($2::timestamptz IS NULL OR $2::timestamptz > NOW())",
                membership["is_banned"],
                membership["ban_expires_at"],
            )
            if is_actively_banned:
                raise AppError("COMMUNITY_BANNED", "You are banned from this community", 403)

        parent_path: str | None = None
        depth = 0
        if parent_id is not None:
            parent_row = await conn.fetchrow(
                """
                SELECT id, post_id, path::text AS path, depth
                FROM comments
                WHERE id = $1
                FOR UPDATE
                """,
                parent_id,
            )
            if not parent_row or parent_row["post_id"] != post_id:
                raise AppError("PARENT_COMMENT_NOT_FOUND", "Parent comment not found on this post", 404)
            if parent_row["depth"] >= 50:
                raise AppError("MAX_DEPTH_EXCEEDED", "Maximum comment nesting depth reached", 400)
            parent_path = parent_row["path"]
            depth = parent_row["depth"] + 1

        comment_id = uuid4()
        path = build_comment_path(parent_path, comment_id)
        initial_wilson = calculate_wilson_score(1, 0)

        inserted = await conn.fetchrow(
            """
            INSERT INTO comments (
                id, post_id, author_id, parent_id, path, depth,
                body_markdown, upvotes, downvotes, score, wilson_score
            )
            VALUES ($1, $2, $3, $4, $5::ltree, $6, $7, 1, 0, 1, $8)
            RETURNING id, post_id, author_id, parent_id, depth, reply_count,
                      body_markdown, score, removed_by_mod, created_at, deleted_at
            """,
            comment_id,
            post_id,
            user.id,
            parent_id,
            path,
            depth,
            body_markdown,
            initial_wilson,
        )

        await conn.execute(
            "INSERT INTO comment_votes (user_id, comment_id, value) VALUES ($1, $2, 1)",
            user.id,
            comment_id,
        )
        await conn.execute(
            "UPDATE posts SET comment_count = comment_count + 1 WHERE id = $1",
            post_id,
        )
        if parent_id is not None:
            await conn.execute(
                "UPDATE comments SET reply_count = reply_count + 1 WHERE id = $1",
                parent_id,
            )

    row_dict = dict(inserted)
    row_dict["author_username"] = user.username
    return assemble_comment_tree([row_dict], {str(comment_id): 1})[0]


async def update_comment(
    conn: asyncpg.Connection,
    *,
    comment_id: UUID,
    user: AuthUser,
    body_markdown: str,
) -> dict[str, Any]:
    row = await conn.fetchrow(
        "SELECT id, author_id, deleted_at FROM comments WHERE id = $1",
        comment_id,
    )
    if not row or row["deleted_at"] is not None:
        raise AppError("COMMENT_NOT_FOUND", "Comment not found", 404)
    if row["author_id"] != user.id:
        raise AppError("FORBIDDEN", "Only the comment author can edit this comment", 403)

    updated = await conn.fetchrow(
        """
        UPDATE comments
        SET body_markdown = $2, updated_at = NOW()
        WHERE id = $1
        RETURNING id, post_id, author_id, parent_id, depth, reply_count,
                  body_markdown, score, removed_by_mod, created_at, deleted_at
        """,
        comment_id,
        body_markdown,
    )
    row_dict = dict(updated)
    row_dict["author_username"] = user.username
    v = await conn.fetchval(
        "SELECT value FROM comment_votes WHERE user_id = $1 AND comment_id = $2",
        user.id,
        comment_id,
    )
    return assemble_comment_tree([row_dict], {str(comment_id): v or 0})[0]


async def soft_delete_comment(
    conn: asyncpg.Connection,
    *,
    comment_id: UUID,
    actor: AuthUser,
) -> None:
    async with conn.transaction():
        row = await conn.fetchrow(
            """
            SELECT c.id, c.author_id, c.deleted_at, p.community_id
            FROM comments c
            JOIN posts p ON p.id = c.post_id
            WHERE c.id = $1
            FOR UPDATE
            """,
            comment_id,
        )
        if not row or row["deleted_at"] is not None:
            raise AppError("COMMENT_NOT_FOUND", "Comment not found", 404)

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
            raise AppError("FORBIDDEN", "Not authorized to delete this comment", 403)

        removed_by_mod = bool(is_mod and not is_author)
        await conn.execute(
            """
            UPDATE comments
            SET deleted_at = NOW(), removed_by_mod = $2, updated_at = NOW()
            WHERE id = $1
            """,
            comment_id,
            removed_by_mod,
        )

        if removed_by_mod:
            await conn.execute(
                """
                INSERT INTO moderation_logs (community_id, moderator_id, action, target_id, reason)
                VALUES ($1, $2, 'remove_comment', $3, 'Removed via DELETE /comments/{id}')
                """,
                row["community_id"],
                actor.id,
                comment_id,
            )
