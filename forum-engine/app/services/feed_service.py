from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

import asyncpg
import redis.asyncio as redis

from app.core.errors import AppError
from app.core.pagination import decode_cursor, encode_cursor
from app.services.post_service import serialize_post_row

_ANON_HOT_CACHE_TTL = 30


def _window_cutoff(window: str) -> datetime | None:
    now = datetime.now(UTC)
    if window == "day":
        return now - timedelta(days=1)
    if window == "week":
        return now - timedelta(days=7)
    if window == "month":
        return now - timedelta(days=30)
    if window == "year":
        return now - timedelta(days=365)
    return None


async def _hydrate_post_votes(
    conn: asyncpg.Connection, viewer_id: UUID | None, post_ids: list[UUID]
) -> dict[UUID, int]:
    if viewer_id is None or not post_ids:
        return {}
    rows = await conn.fetch(
        "SELECT post_id, value FROM post_votes WHERE user_id = $1 AND post_id = ANY($2::uuid[])",
        viewer_id,
        post_ids,
    )
    return {r["post_id"]: int(r["value"]) for r in rows}


async def _query_feed_rows(
    conn: asyncpg.Connection,
    *,
    community_ids: list[UUID] | None,
    sort: str,
    window: str,
    limit: int,
    cursor: str | None,
    use_pinned: bool,
) -> tuple[list[asyncpg.Record], str | None, bool]:
    decoded = decode_cursor(cursor) if cursor else None
    cutoff = _window_cutoff(window) if sort == "top" else None

    clauses = ["p.deleted_at IS NULL"]
    params: list[Any] = []

    if community_ids is not None:
        params.append(community_ids)
        clauses.append(f"p.community_id = ANY(${len(params)}::uuid[])")
    else:
        clauses.append("c.visibility = 'public'")

    if cutoff is not None:
        params.append(cutoff)
        clauses.append(f"p.created_at >= ${len(params)}::timestamptz")

    if sort == "new":
        if decoded:
            params.append(datetime.fromisoformat(decoded["created_at"]))
            p_ts = len(params)
            params.append(UUID(decoded["id"]))
            p_id = len(params)
            clauses.append(f"(p.created_at, p.id) < (${p_ts}::timestamptz, ${p_id}::uuid)")
        order_by = "p.created_at DESC, p.id DESC"
    elif sort == "top":
        if decoded:
            params.append(int(decoded["score"]))
            p_sc = len(params)
            params.append(UUID(decoded["id"]))
            p_id = len(params)
            clauses.append(f"(p.score, p.id) < (${p_sc}::int, ${p_id}::uuid)")
        order_by = "p.score DESC, p.id DESC"
    else:
        if use_pinned:
            if decoded:
                params.append(bool(decoded["pinned"]))
                p_pin = len(params)
                params.append(float(decoded["score"]))
                p_hs = len(params)
                params.append(UUID(decoded["id"]))
                p_id = len(params)
                clauses.append(
                    f"(p.is_pinned, p.hot_score, p.id) < (${p_pin}::bool, ${p_hs}::double precision, ${p_id}::uuid)"
                )
            order_by = "p.is_pinned DESC, p.hot_score DESC, p.id DESC"
        else:
            if decoded:
                params.append(float(decoded["score"]))
                p_hs = len(params)
                params.append(UUID(decoded["id"]))
                p_id = len(params)
                clauses.append(
                    f"(p.hot_score, p.id) < (${p_hs}::double precision, ${p_id}::uuid)"
                )
            order_by = "p.hot_score DESC, p.id DESC"

    params.append(limit + 1)
    lim_idx = len(params)

    sql = f"""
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
        WHERE {" AND ".join(clauses)}
        ORDER BY {order_by}
        LIMIT ${lim_idx}
    """
    rows = await conn.fetch(sql, *params)
    has_more = len(rows) > limit
    sliced = list(rows[:limit])

    next_cursor = None
    if has_more and sliced:
        last = sliced[-1]
        if sort == "new":
            next_cursor = encode_cursor(
                {"created_at": last["created_at"].isoformat(), "id": str(last["id"])}
            )
        elif sort == "top":
            next_cursor = encode_cursor({"score": last["score"], "id": str(last["id"])})
        elif use_pinned:
            next_cursor = encode_cursor(
                {"pinned": last["is_pinned"], "score": last["hot_score"], "id": str(last["id"])}
            )
        else:
            next_cursor = encode_cursor({"score": last["hot_score"], "id": str(last["id"])})

    return sliced, next_cursor, has_more


async def get_feed(
    conn: asyncpg.Connection,
    redis_client: redis.Redis,
    *,
    viewer_id: UUID | None,
    sort: str,
    window: str,
    limit: int,
    cursor: str | None,
) -> dict[str, Any]:
    if viewer_id is None and sort == "hot" and cursor is None and limit == 20:
        cached = await redis_client.get("feed:anon:hot:p1")
        if cached:
            return json.loads(cached)

    community_ids: list[UUID] | None = None
    if viewer_id is not None:
        mem_rows = await conn.fetch(
            """
            SELECT community_id
            FROM community_memberships
            WHERE user_id = $1
              AND NOT (is_banned AND (ban_expires_at IS NULL OR ban_expires_at > NOW()))
            """,
            viewer_id,
        )
        if mem_rows:
            community_ids = [r["community_id"] for r in mem_rows]

    rows, next_cursor, has_more = await _query_feed_rows(
        conn,
        community_ids=community_ids,
        sort=sort,
        window=window,
        limit=limit,
        cursor=cursor,
        use_pinned=False,
    )
    votes = await _hydrate_post_votes(conn, viewer_id, [r["id"] for r in rows])
    items = [serialize_post_row(r, viewer_vote=votes.get(r["id"], 0)) for r in rows]
    result = {"items": items, "next_cursor": next_cursor, "has_more": has_more}

    if viewer_id is None and sort == "hot" and cursor is None and limit == 20:
        await redis_client.set("feed:anon:hot:p1", json.dumps(result, default=str), ex=_ANON_HOT_CACHE_TTL)

    return result


async def get_community_posts(
    conn: asyncpg.Connection,
    *,
    slug: str,
    viewer_id: UUID | None,
    sort: str,
    window: str,
    limit: int,
    cursor: str | None,
) -> dict[str, Any]:
    comm = await conn.fetchrow("SELECT id FROM communities WHERE slug = $1", slug)
    if not comm:
        raise AppError("COMMUNITY_NOT_FOUND", f"Community '{slug}' not found", 404)

    rows, next_cursor, has_more = await _query_feed_rows(
        conn,
        community_ids=[comm["id"]],
        sort=sort,
        window=window,
        limit=limit,
        cursor=cursor,
        use_pinned=True,
    )
    votes = await _hydrate_post_votes(conn, viewer_id, [r["id"] for r in rows])
    items = [serialize_post_row(r, viewer_vote=votes.get(r["id"], 0)) for r in rows]
    return {"items": items, "next_cursor": next_cursor, "has_more": has_more}


async def search_entities(
    conn: asyncpg.Connection,
    *,
    q: str,
    search_type: str,
    community_slug: str | None,
    viewer_id: UUID | None,
    limit: int,
    cursor: str | None,
) -> dict[str, Any]:
    decoded = decode_cursor(cursor) if cursor else None

    if search_type == "communities":
        params: list[Any] = [q]
        where = "(slug % $1 OR title ILIKE '%' || $1 || '%')"
        if decoded:
            params.append(float(decoded["sim"]))
            params.append(UUID(decoded["id"]))
            where += f" AND (similarity(slug, $1), id) < (${len(params)-1}::real, ${len(params)}::uuid)"
        params.append(limit + 1)
        rows = await conn.fetch(
            f"""
            SELECT id, slug::text AS slug, title, description, visibility::text AS visibility,
                   member_count, similarity(slug, $1) AS sim
            FROM communities
            WHERE {where}
            ORDER BY sim DESC, id DESC
            LIMIT ${len(params)}
            """,
            *params,
        )
        has_more = len(rows) > limit
        sliced = list(rows[:limit])
        next_cursor = None
        if has_more and sliced:
            last = sliced[-1]
            next_cursor = encode_cursor({"sim": float(last["sim"]), "id": str(last["id"])})
        return {"items": [dict(r) for r in sliced], "next_cursor": next_cursor, "has_more": has_more}

    # Posts full-text search
    params = [q]
    clauses = [
        "p.deleted_at IS NULL",
        "p.search_vector @@ websearch_to_tsquery('english', $1)",
    ]
    if community_slug:
        params.append(community_slug)
        clauses.append(f"c.slug = ${len(params)}")
    if decoded:
        params.append(float(decoded["rank"]))
        p_rk = len(params)
        params.append(UUID(decoded["id"]))
        p_id = len(params)
        clauses.append(
            f"(ts_rank_cd(p.search_vector, websearch_to_tsquery('english', $1)), p.id) < (${p_rk}::real, ${p_id}::uuid)"
        )
    params.append(limit + 1)

    rows = await conn.fetch(
        f"""
        SELECT p.id, p.community_id, c.slug::text AS community_slug,
               p.author_id, u.username::text AS author_username,
               p.title, p.post_type::text AS post_type,
               p.body_markdown, p.link_url, p.media_metadata,
               p.upvotes, p.downvotes, p.score, p.comment_count,
               p.hot_score, p.is_pinned, p.is_locked, p.is_nsfw,
               p.removed_by_mod, p.created_at, p.updated_at, p.deleted_at,
               ts_rank_cd(p.search_vector, websearch_to_tsquery('english', $1)) AS rank
        FROM posts p
        JOIN communities c ON c.id = p.community_id
        JOIN users u ON u.id = p.author_id
        WHERE {" AND ".join(clauses)}
        ORDER BY rank DESC, p.id DESC
        LIMIT ${len(params)}
        """,
        *params,
    )
    has_more = len(rows) > limit
    sliced = list(rows[:limit])
    votes = await _hydrate_post_votes(conn, viewer_id, [r["id"] for r in sliced])
    items = [serialize_post_row(r, viewer_vote=votes.get(r["id"], 0)) for r in sliced]
    next_cursor = None
    if has_more and sliced:
        last = sliced[-1]
        next_cursor = encode_cursor({"rank": float(last["rank"]), "id": str(last["id"])})
    return {"items": items, "next_cursor": next_cursor, "has_more": has_more}
