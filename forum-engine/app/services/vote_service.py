from __future__ import annotations

from uuid import UUID

import asyncpg

from app.core.errors import AppError
from app.core.ranking import calculate_hot_score, calculate_wilson_score


async def cast_post_vote(
    conn: asyncpg.Connection, user_id: UUID, post_id: UUID, new_value: int
) -> dict:
    if new_value not in (-1, 0, 1):
        raise AppError("INVALID_VOTE", "Vote value must be -1, 0, or 1", 422)

    async with conn.transaction():
        # 1. Serialize concurrent vote requests by the same user on the same post
        await conn.execute(
            "SELECT pg_advisory_xact_lock(hashtext($1))",
            f"pv:{user_id}:{post_id}",
        )

        # 2. Read previous vote (0 if none)
        prev_row = await conn.fetchrow(
            "SELECT value FROM post_votes WHERE user_id = $1 AND post_id = $2",
            user_id,
            post_id,
        )
        old_value = prev_row["value"] if prev_row else 0

        # 3. Lock target post row
        post = await conn.fetchrow(
            """
            SELECT id, author_id, upvotes, downvotes, score,
                   EXTRACT(EPOCH FROM created_at) AS created_epoch,
                   deleted_at
            FROM posts
            WHERE id = $1
            FOR UPDATE
            """,
            post_id,
        )
        if not post or post["deleted_at"] is not None:
            raise AppError("POST_NOT_FOUND", "Post not found", 404)

        # Idempotent short-circuit
        if old_value == new_value:
            return {
                "post_id": str(post_id),
                "score": post["score"],
                "upvotes": post["upvotes"],
                "downvotes": post["downvotes"],
                "viewer_vote": new_value,
            }

        # 4. Compute exact deltas
        score_delta = new_value - old_value
        up_delta = (1 if new_value == 1 else 0) - (1 if old_value == 1 else 0)
        down_delta = (1 if new_value == -1 else 0) - (1 if old_value == -1 else 0)

        # 5. Upsert or remove vote row
        if new_value == 0:
            await conn.execute(
                "DELETE FROM post_votes WHERE user_id = $1 AND post_id = $2",
                user_id,
                post_id,
            )
        else:
            await conn.execute(
                """
                INSERT INTO post_votes (user_id, post_id, value, updated_at)
                VALUES ($1, $2, $3, NOW())
                ON CONFLICT (user_id, post_id)
                DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
                """,
                user_id,
                post_id,
                new_value,
            )

        # 6. Update post counters and recompute hot_score
        new_up = post["upvotes"] + up_delta
        new_down = post["downvotes"] + down_delta
        new_score = post["score"] + score_delta
        new_hot = calculate_hot_score(new_score, float(post["created_epoch"]))

        await conn.execute(
            """
            UPDATE posts
            SET upvotes = $2, downvotes = $3, score = $4, hot_score = $5
            WHERE id = $1
            """,
            post_id,
            new_up,
            new_down,
            new_score,
            new_hot,
        )

        # 7. Update author karma (ignore self-votes to prevent farming)
        if post["author_id"] != user_id and score_delta != 0:
            await conn.execute(
                "UPDATE users SET post_karma = post_karma + $2 WHERE id = $1",
                post["author_id"],
                score_delta,
            )

        return {
            "post_id": str(post_id),
            "score": new_score,
            "upvotes": new_up,
            "downvotes": new_down,
            "viewer_vote": new_value,
        }


async def cast_comment_vote(
    conn: asyncpg.Connection, user_id: UUID, comment_id: UUID, new_value: int
) -> dict:
    if new_value not in (-1, 0, 1):
        raise AppError("INVALID_VOTE", "Vote value must be -1, 0, or 1", 422)

    async with conn.transaction():
        await conn.execute(
            "SELECT pg_advisory_xact_lock(hashtext($1))",
            f"cv:{user_id}:{comment_id}",
        )

        prev_row = await conn.fetchrow(
            "SELECT value FROM comment_votes WHERE user_id = $1 AND comment_id = $2",
            user_id,
            comment_id,
        )
        old_value = prev_row["value"] if prev_row else 0

        comment = await conn.fetchrow(
            """
            SELECT id, author_id, upvotes, downvotes, score, deleted_at
            FROM comments
            WHERE id = $1
            FOR UPDATE
            """,
            comment_id,
        )
        if not comment or comment["deleted_at"] is not None:
            raise AppError("COMMENT_NOT_FOUND", "Comment not found", 404)

        if old_value == new_value:
            return {
                "comment_id": str(comment_id),
                "score": comment["score"],
                "upvotes": comment["upvotes"],
                "downvotes": comment["downvotes"],
                "viewer_vote": new_value,
            }

        score_delta = new_value - old_value
        up_delta = (1 if new_value == 1 else 0) - (1 if old_value == 1 else 0)
        down_delta = (1 if new_value == -1 else 0) - (1 if old_value == -1 else 0)

        if new_value == 0:
            await conn.execute(
                "DELETE FROM comment_votes WHERE user_id = $1 AND comment_id = $2",
                user_id,
                comment_id,
            )
        else:
            await conn.execute(
                """
                INSERT INTO comment_votes (user_id, comment_id, value, updated_at)
                VALUES ($1, $2, $3, NOW())
                ON CONFLICT (user_id, comment_id)
                DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
                """,
                user_id,
                comment_id,
                new_value,
            )

        new_up = comment["upvotes"] + up_delta
        new_down = comment["downvotes"] + down_delta
        new_score = comment["score"] + score_delta
        new_wilson = calculate_wilson_score(new_up, new_down)

        await conn.execute(
            """
            UPDATE comments
            SET upvotes = $2, downvotes = $3, score = $4, wilson_score = $5
            WHERE id = $1
            """,
            comment_id,
            new_up,
            new_down,
            new_score,
            new_wilson,
        )

        if comment["author_id"] != user_id and score_delta != 0:
            await conn.execute(
                "UPDATE users SET comment_karma = comment_karma + $2 WHERE id = $1",
                comment["author_id"],
                score_delta,
            )

        return {
            "comment_id": str(comment_id),
            "score": new_score,
            "upvotes": new_up,
            "downvotes": new_down,
            "viewer_vote": new_value,
        }
