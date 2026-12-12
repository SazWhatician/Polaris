from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

import asyncpg

from app.config import Settings
from app.core.errors import AppError
from app.core.pagination import decode_cursor, encode_cursor
from app.core.security import (
    create_access_token,
    generate_refresh_token,
    hash_password,
    hash_token,
    verify_password,
)


def _user_summary_from_row(row: asyncpg.Record) -> dict[str, Any]:
    return {
        "id": row["id"],
        "username": row["username"],
        "avatar_url": row["avatar_url"],
        "bio": row["bio"] or "",
        "post_karma": row["post_karma"],
        "comment_karma": row["comment_karma"],
        "global_role": row["global_role"],
        "created_at": row["created_at"],
    }


async def register_user(
    conn: asyncpg.Connection,
    *,
    username: str,
    email: str,
    password: str,
    settings: Settings,
) -> tuple[dict[str, Any], str]:
    pw_hash = hash_password(password)
    raw_refresh = generate_refresh_token()
    refresh_hash = hash_token(raw_refresh)
    expires_at = datetime.now(UTC) + timedelta(days=settings.refresh_token_expire_days)

    async with conn.transaction():
        try:
            user_row = await conn.fetchrow(
                """
                INSERT INTO users (username, email, password_hash)
                VALUES ($1, $2, $3)
                RETURNING id, username::text AS username, avatar_url, bio,
                          post_karma, comment_karma, global_role::text AS global_role,
                          created_at
                """,
                username.strip(),
                email.strip(),
                pw_hash,
            )
        except asyncpg.UniqueViolationError as exc:
            detail = str(exc).lower()
            if "username" in detail:
                raise AppError("USERNAME_TAKEN", "Username is already taken", 409) from exc
            raise AppError("EMAIL_TAKEN", "Email is already registered", 409) from exc

        await conn.execute(
            """
            INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
            VALUES ($1, $2, $3)
            """,
            user_row["id"],
            refresh_hash,
            expires_at,
        )

    access_token = create_access_token(
        user_id=user_row["id"],
        username=user_row["username"],
        global_role=user_row["global_role"],
        settings=settings,
    )
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "expires_in": settings.access_token_expire_minutes * 60,
        "user": _user_summary_from_row(user_row),
    }, raw_refresh


async def login_user(
    conn: asyncpg.Connection,
    *,
    email: str,
    password: str,
    settings: Settings,
) -> tuple[dict[str, Any], str]:
    user_row = await conn.fetchrow(
        """
        SELECT id, username::text AS username, password_hash, avatar_url, bio,
               post_karma, comment_karma, global_role::text AS global_role,
               is_suspended, deleted_at, created_at
        FROM users
        WHERE email = $1
        """,
        email.strip(),
    )
    if not user_row or user_row["deleted_at"] is not None:
        raise AppError("INVALID_CREDENTIALS", "Invalid email or password", 401)
    if not verify_password(password, user_row["password_hash"]):
        raise AppError("INVALID_CREDENTIALS", "Invalid email or password", 401)
    if user_row["is_suspended"]:
        raise AppError("ACCOUNT_SUSPENDED", "Account is suspended", 403)

    raw_refresh = generate_refresh_token()
    refresh_hash = hash_token(raw_refresh)
    expires_at = datetime.now(UTC) + timedelta(days=settings.refresh_token_expire_days)

    await conn.execute(
        """
        INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
        VALUES ($1, $2, $3)
        """,
        user_row["id"],
        refresh_hash,
        expires_at,
    )

    access_token = create_access_token(
        user_id=user_row["id"],
        username=user_row["username"],
        global_role=user_row["global_role"],
        settings=settings,
    )
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "expires_in": settings.access_token_expire_minutes * 60,
        "user": _user_summary_from_row(user_row),
    }, raw_refresh


async def rotate_refresh_token(
    conn: asyncpg.Connection,
    *,
    raw_refresh_token: str | None,
    settings: Settings,
) -> tuple[dict[str, Any], str]:
    if not raw_refresh_token:
        raise AppError("MISSING_REFRESH_TOKEN", "Refresh token cookie missing", 401)

    token_hash = hash_token(raw_refresh_token)
    new_raw = generate_refresh_token()
    new_hash = hash_token(new_raw)
    new_exp = datetime.now(UTC) + timedelta(days=settings.refresh_token_expire_days)

    async with conn.transaction():
        token_row = await conn.fetchrow(
            """
            SELECT id, user_id, expires_at, revoked_at
            FROM refresh_tokens
            WHERE token_hash = $1
            FOR UPDATE
            """,
            token_hash,
        )
        if not token_row:
            raise AppError("INVALID_REFRESH_TOKEN", "Invalid refresh token", 401)

        if token_row["revoked_at"] is not None:
            # Reuse detected: revoke all active refresh tokens for this user
            await conn.execute(
                """
                UPDATE refresh_tokens
                SET revoked_at = NOW()
                WHERE user_id = $1 AND revoked_at IS NULL
                """,
                token_row["user_id"],
            )
            raise AppError("TOKEN_REUSE_DETECTED", "Refresh token reuse detected", 401)

        if token_row["expires_at"] <= datetime.now(UTC):
            raise AppError("REFRESH_TOKEN_EXPIRED", "Refresh token has expired", 401)

        user_row = await conn.fetchrow(
            """
            SELECT id, username::text AS username, avatar_url, bio,
                   post_karma, comment_karma, global_role::text AS global_role,
                   is_suspended, deleted_at, created_at
            FROM users
            WHERE id = $1
            """,
            token_row["user_id"],
        )
        if not user_row or user_row["deleted_at"] is not None:
            raise AppError("UNAUTHORIZED", "User account not found", 401)
        if user_row["is_suspended"]:
            raise AppError("ACCOUNT_SUSPENDED", "Account is suspended", 403)

        await conn.execute(
            "UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1",
            token_row["id"],
        )
        await conn.execute(
            """
            INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
            VALUES ($1, $2, $3)
            """,
            user_row["id"],
            new_hash,
            new_exp,
        )

    access_token = create_access_token(
        user_id=user_row["id"],
        username=user_row["username"],
        global_role=user_row["global_role"],
        settings=settings,
    )
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "expires_in": settings.access_token_expire_minutes * 60,
        "user": _user_summary_from_row(user_row),
    }, new_raw


async def revoke_refresh_token(conn: asyncpg.Connection, raw_refresh_token: str | None) -> None:
    if not raw_refresh_token:
        return
    token_hash = hash_token(raw_refresh_token)
    await conn.execute(
        """
        UPDATE refresh_tokens
        SET revoked_at = NOW()
        WHERE token_hash = $1 AND revoked_at IS NULL
        """,
        token_hash,
    )


async def get_public_user(conn: asyncpg.Connection, username: str) -> dict[str, Any]:
    row = await conn.fetchrow(
        """
        SELECT id, username::text AS username, avatar_url, bio,
               post_karma, comment_karma, created_at
        FROM users
        WHERE username = $1 AND deleted_at IS NULL
        """,
        username,
    )
    if not row:
        raise AppError("USER_NOT_FOUND", f"User '{username}' not found", 404)
    return dict(row)


async def list_user_posts(
    conn: asyncpg.Connection,
    *,
    username: str,
    viewer_id: UUID | None,
    limit: int,
    cursor: str | None,
) -> dict[str, Any]:
    user_row = await conn.fetchrow(
        "SELECT id FROM users WHERE username = $1 AND deleted_at IS NULL",
        username,
    )
    if not user_row:
        raise AppError("USER_NOT_FOUND", f"User '{username}' not found", 404)

    decoded = decode_cursor(cursor) if cursor else None
    if decoded:
        rows = await conn.fetch(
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
            WHERE p.author_id = $1
              AND p.deleted_at IS NULL
              AND (p.created_at, p.id) < ($2::timestamptz, $3::uuid)
            ORDER BY p.created_at DESC, p.id DESC
            LIMIT $4
            """,
            user_row["id"],
            datetime.fromisoformat(decoded["created_at"]),
            UUID(decoded["id"]),
            limit + 1,
        )
    else:
        rows = await conn.fetch(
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
            WHERE p.author_id = $1 AND p.deleted_at IS NULL
            ORDER BY p.created_at DESC, p.id DESC
            LIMIT $2
            """,
            user_row["id"],
            limit + 1,
        )

    has_more = len(rows) > limit
    items_raw = list(rows[:limit])

    viewer_votes: dict[UUID, int] = {}
    if viewer_id and items_raw:
        post_ids = [r["id"] for r in items_raw]
        vote_rows = await conn.fetch(
            "SELECT post_id, value FROM post_votes WHERE user_id = $1 AND post_id = ANY($2::uuid[])",
            viewer_id,
            post_ids,
        )
        viewer_votes = {vr["post_id"]: vr["value"] for vr in vote_rows}

    items = [
        {
            "id": r["id"],
            "community_id": r["community_id"],
            "community_slug": r["community_slug"],
            "author": {"id": r["author_id"], "username": r["author_username"]},
            "title": r["title"],
            "post_type": r["post_type"],
            "body_markdown": r["body_markdown"],
            "link_url": r["link_url"],
            "media_metadata": r["media_metadata"],
            "upvotes": r["upvotes"],
            "downvotes": r["downvotes"],
            "score": r["score"],
            "viewer_vote": viewer_votes.get(r["id"], 0),
            "comment_count": r["comment_count"],
            "hot_score": r["hot_score"],
            "is_pinned": r["is_pinned"],
            "is_locked": r["is_locked"],
            "is_nsfw": r["is_nsfw"],
            "is_deleted": False,
            "created_at": r["created_at"],
            "updated_at": r["updated_at"],
        }
        for r in items_raw
    ]

    next_cursor = None
    if has_more and items_raw:
        last = items_raw[-1]
        next_cursor = encode_cursor(
            {"created_at": last["created_at"].isoformat(), "id": str(last["id"])}
        )

    return {"items": items, "next_cursor": next_cursor, "has_more": has_more}
