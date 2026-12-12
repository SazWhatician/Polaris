from __future__ import annotations

import asyncio
from datetime import UTC, datetime
from uuid import uuid4

import asyncpg
import pytest

from app.core.errors import AppError
from app.core.ranking import calculate_hot_score, calculate_wilson_score
from app.services.vote_service import cast_post_vote


def test_ranking_math_hot_and_wilson() -> None:
    now_epoch = datetime(2026, 1, 1, 12, 0, tzinfo=UTC).timestamp()
    older_epoch = datetime(2025, 12, 30, 12, 0, tzinfo=UTC).timestamp()

    assert calculate_hot_score(5, now_epoch) > calculate_hot_score(5, older_epoch)
    assert calculate_wilson_score(10, 0) > calculate_wilson_score(2, 0)
    assert calculate_wilson_score(0, 0) == 0.0


@pytest.mark.asyncio
async def test_cast_post_vote_rejects_invalid_value() -> None:
    with pytest.raises(AppError) as exc_info:
        await cast_post_vote(None, uuid4(), uuid4(), 2)  # type: ignore[arg-type]
    assert exc_info.value.status_code == 422
    assert exc_info.value.code == "INVALID_VOTE"


@pytest.mark.asyncio
async def test_concurrent_10_votes_on_same_post(db_pool: asyncpg.Pool) -> None:
    author_id = uuid4()
    voter_id = uuid4()
    comm_id = uuid4()
    post_id = uuid4()

    async with db_pool.acquire() as conn:
        await conn.execute(
            """
            INSERT INTO users (id, username, email, password_hash)
            VALUES ($1, $2, $3, 'hash'), ($4, $5, $6, 'hash')
            """,
            author_id,
            f"auth_{author_id.hex[:8]}",
            f"auth_{author_id.hex[:8]}@example.com",
            voter_id,
            f"vote_{voter_id.hex[:8]}",
            f"vote_{voter_id.hex[:8]}@example.com",
        )
        await conn.execute(
            """
            INSERT INTO communities (id, slug, title, created_by)
            VALUES ($1, $2, 'Concurrency Test', $3)
            """,
            comm_id,
            f"conc_{comm_id.hex[:8]}",
            author_id,
        )
        await conn.execute(
            """
            INSERT INTO posts (id, community_id, author_id, title, post_type, body_markdown, hot_score)
            VALUES ($1, $2, $3, 'Race Test', 'text', 'body', 1.0)
            """,
            post_id,
            comm_id,
            author_id,
        )

    async def vote_once() -> dict:
        async with db_pool.acquire() as c:
            return await cast_post_vote(c, voter_id, post_id, 1)

    results = await asyncio.gather(*(vote_once() for _ in range(10)))
    assert all(r["viewer_vote"] == 1 for r in results)

    async with db_pool.acquire() as conn:
        post_row = await conn.fetchrow("SELECT upvotes, downvotes, score FROM posts WHERE id = $1", post_id)
        author_karma = await conn.fetchval("SELECT post_karma FROM users WHERE id = $1", author_id)
        assert post_row["upvotes"] == 2  # initial 1 + voter 1
        assert post_row["downvotes"] == 0
        assert post_row["score"] == 2
        assert author_karma == 1
