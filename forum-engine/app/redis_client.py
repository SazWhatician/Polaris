from __future__ import annotations

import redis.asyncio as redis
from fastapi import Request

from app.config import Settings


async def create_redis_client(settings: Settings) -> redis.Redis:
    """Initialize the shared async Redis client with connection pooling."""
    client = redis.from_url(
        settings.redis_url,
        encoding="utf-8",
        decode_responses=True,
    )
    return client


async def close_redis_client(client: redis.Redis | None) -> None:
    """Close the shared async Redis connection pool."""
    if client is not None:
        await client.aclose()


async def check_redis_health(client: redis.Redis) -> bool:
    """Return True if Redis responds to PING."""
    return bool(await client.ping())


def get_redis_client(request: Request) -> redis.Redis:
    """FastAPI dependency returning the active Redis client."""
    return request.app.state.redis
