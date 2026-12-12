from __future__ import annotations

import json
from typing import Any
from uuid import UUID

import asyncpg
import redis.asyncio as redis

from app.core.errors import AppError

_COMM_CACHE_TTL_SECONDS = 60


def _cache_key(slug: str) -> str:
    return f"comm:{slug.lower()}"


async def create_community(
    conn: asyncpg.Connection,
    *,
    user_id: UUID,
    slug: str,
    title: str,
    description: str,
    rules: list[dict[str, Any]],
    visibility: str,
) -> dict[str, Any]:
    async with conn.transaction():
        try:
            row = await conn.fetchrow(
                """
                INSERT INTO communities (slug, title, description, rules, visibility, member_count, created_by)
                VALUES ($1, $2, $3, $4::jsonb, $5::visibility_enum, 1, $6)
                RETURNING id, slug::text AS slug, title, description, rules,
                          visibility::text AS visibility, member_count, created_by,
                          created_at, updated_at
                """,
                slug.strip(),
                title.strip(),
                description.strip(),
                rules,
                visibility,
                user_id,
            )
        except asyncpg.UniqueViolationError as exc:
            raise AppError("COMMUNITY_EXISTS", f"Community '{slug}' already exists", 409) from exc

        mem_row = await conn.fetchrow(
            """
            INSERT INTO community_memberships (user_id, community_id, role)
            VALUES ($1, $2, 'owner')
            RETURNING role::text AS role, is_banned, ban_expires_at, joined_at
            """,
            user_id,
            row["id"],
        )

    data = dict(row)
    data["viewer_membership"] = dict(mem_row)
    return data


async def get_community(
    conn: asyncpg.Connection,
    redis_client: redis.Redis,
    *,
    slug: str,
    viewer_id: UUID | None,
) -> dict[str, Any]:
    key = _cache_key(slug)
    cached_raw = await redis_client.get(key)
    data: dict[str, Any] | None = None

    if cached_raw:
        data = json.loads(cached_raw)
    else:
        row = await conn.fetchrow(
            """
            SELECT id, slug::text AS slug, title, description, rules,
                   visibility::text AS visibility, member_count, created_by,
                   created_at, updated_at
            FROM communities
            WHERE slug = $1
            """,
            slug,
        )
        if not row:
            raise AppError("COMMUNITY_NOT_FOUND", f"Community '{slug}' not found", 404)
        data = {
            "id": str(row["id"]),
            "slug": row["slug"],
            "title": row["title"],
            "description": row["description"],
            "rules": row["rules"],
            "visibility": row["visibility"],
            "member_count": row["member_count"],
            "created_by": str(row["created_by"]),
            "created_at": row["created_at"].isoformat(),
            "updated_at": row["updated_at"].isoformat(),
        }
        await redis_client.set(key, json.dumps(data), ex=_COMM_CACHE_TTL_SECONDS)

    viewer_membership = None
    if viewer_id is not None:
        mem = await conn.fetchrow(
            """
            SELECT role::text AS role, is_banned, ban_expires_at, joined_at
            FROM community_memberships
            WHERE user_id = $1 AND community_id = $2
            """,
            viewer_id,
            UUID(str(data["id"])),
        )
        if mem:
            viewer_membership = dict(mem)

    data["viewer_membership"] = viewer_membership
    return data


async def update_community(
    conn: asyncpg.Connection,
    redis_client: redis.Redis,
    *,
    community_id: UUID,
    slug: str,
    title: str | None,
    description: str | None,
    rules: list[dict[str, Any]] | None,
    visibility: str | None,
) -> dict[str, Any]:
    row = await conn.fetchrow(
        """
        UPDATE communities
        SET title = COALESCE($2, title),
            description = COALESCE($3, description),
            rules = COALESCE($4::jsonb, rules),
            visibility = COALESCE($5::visibility_enum, visibility),
            updated_at = NOW()
        WHERE id = $1
        RETURNING id, slug::text AS slug, title, description, rules,
                  visibility::text AS visibility, member_count, created_by,
                  created_at, updated_at
        """,
        community_id,
        title.strip() if title is not None else None,
        description.strip() if description is not None else None,
        rules,
        visibility,
    )
    if not row:
        raise AppError("COMMUNITY_NOT_FOUND", f"Community '{slug}' not found", 404)
    await redis_client.delete(_cache_key(slug))
    data = dict(row)
    data["viewer_membership"] = None
    return data


async def join_community(
    conn: asyncpg.Connection,
    redis_client: redis.Redis,
    *,
    user_id: UUID,
    slug: str,
) -> dict[str, Any]:
    async with conn.transaction():
        comm = await conn.fetchrow(
            "SELECT id, slug::text AS slug FROM communities WHERE slug = $1 FOR UPDATE",
            slug,
        )
        if not comm:
            raise AppError("COMMUNITY_NOT_FOUND", f"Community '{slug}' not found", 404)

        existing = await conn.fetchrow(
            """
            SELECT role::text AS role, is_banned, ban_expires_at, joined_at
            FROM community_memberships
            WHERE user_id = $1 AND community_id = $2
            """,
            user_id,
            comm["id"],
        )
        if existing:
            is_actively_banned = await conn.fetchval(
                "SELECT $1::bool AND ($2::timestamptz IS NULL OR $2::timestamptz > NOW())",
                existing["is_banned"],
                existing["ban_expires_at"],
            )
            if is_actively_banned:
                raise AppError("COMMUNITY_BANNED", "You are banned from this community", 403)
            return dict(existing)

        inserted = await conn.fetchrow(
            """
            INSERT INTO community_memberships (user_id, community_id, role)
            VALUES ($1, $2, 'member')
            RETURNING role::text AS role, is_banned, ban_expires_at, joined_at
            """,
            user_id,
            comm["id"],
        )
        await conn.execute(
            "UPDATE communities SET member_count = member_count + 1 WHERE id = $1",
            comm["id"],
        )

    await redis_client.delete(_cache_key(comm["slug"]))
    return dict(inserted)


async def leave_community(
    conn: asyncpg.Connection,
    redis_client: redis.Redis,
    *,
    user_id: UUID,
    slug: str,
) -> None:
    async with conn.transaction():
        comm = await conn.fetchrow(
            "SELECT id, slug::text AS slug FROM communities WHERE slug = $1 FOR UPDATE",
            slug,
        )
        if not comm:
            raise AppError("COMMUNITY_NOT_FOUND", f"Community '{slug}' not found", 404)

        existing = await conn.fetchrow(
            """
            SELECT role::text AS role
            FROM community_memberships
            WHERE user_id = $1 AND community_id = $2
            """,
            user_id,
            comm["id"],
        )
        if not existing:
            raise AppError("NOT_A_MEMBER", "You are not a member of this community", 404)

        if existing["role"] == "owner":
            other_owners = await conn.fetchval(
                """
                SELECT COUNT(*)
                FROM community_memberships
                WHERE community_id = $1 AND role = 'owner' AND user_id <> $2
                """,
                comm["id"],
                user_id,
            )
            if other_owners == 0:
                raise AppError(
                    "SOLE_OWNER_CANNOT_LEAVE",
                    "Sole community owner cannot leave without transferring ownership",
                    409,
                )

        await conn.execute(
            "DELETE FROM community_memberships WHERE user_id = $1 AND community_id = $2",
            user_id,
            comm["id"],
        )
        await conn.execute(
            "UPDATE communities SET member_count = GREATEST(0, member_count - 1) WHERE id = $1",
            comm["id"],
        )

    await redis_client.delete(_cache_key(comm["slug"]))
