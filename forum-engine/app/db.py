from __future__ import annotations

import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import asyncpg
from fastapi import Request

from app.config import Settings


async def _init_connection(conn: asyncpg.Connection) -> None:
    """Register JSON/JSONB codecs and ensure ltree is cleanly decoded as text."""
    await conn.set_type_codec(
        "json",
        encoder=json.dumps,
        decoder=json.loads,
        schema="pg_catalog",
    )
    await conn.set_type_codec(
        "jsonb",
        encoder=json.dumps,
        decoder=json.loads,
        schema="pg_catalog",
    )


async def create_db_pool(settings: Settings) -> asyncpg.Pool:
    """Create the shared asyncpg connection pool."""
    return await asyncpg.create_pool(
        dsn=settings.database_url,
        min_size=settings.db_pool_min_size,
        max_size=settings.db_pool_max_size,
        init=_init_connection,
    )


async def close_db_pool(pool: asyncpg.Pool | None) -> None:
    """Gracefully close the asyncpg connection pool."""
    if pool is not None:
        await pool.close()


def get_db_pool(request: Request) -> asyncpg.Pool:
    """Retrieve the active asyncpg pool from FastAPI application state."""
    return request.app.state.db_pool


@asynccontextmanager
async def acquire_connection(pool: asyncpg.Pool) -> AsyncIterator[asyncpg.Connection]:
    """Acquire a pooled connection without an explicit transaction."""
    async with pool.acquire() as conn:
        yield conn


@asynccontextmanager
async def acquire_transaction(pool: asyncpg.Pool) -> AsyncIterator[asyncpg.Connection]:
    """Acquire a pooled connection wrapped in an atomic database transaction."""
    async with pool.acquire() as conn:
        async with conn.transaction():
            yield conn


async def get_db_conn(request: Request) -> AsyncIterator[asyncpg.Connection]:
    """FastAPI dependency yielding a single pooled asyncpg connection."""
    pool = get_db_pool(request)
    async with pool.acquire() as conn:
        yield conn
