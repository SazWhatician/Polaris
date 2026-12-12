from __future__ import annotations

import os
from collections.abc import AsyncIterator

import asyncpg
import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from app.config import Settings
from app.db import close_db_pool, create_db_pool
from app.main import create_app


@pytest.fixture(scope="session")
def test_settings() -> Settings:
    return Settings(
        app_env="test",
        database_url=os.getenv(
            "FORUM_TEST_DATABASE_URL",
            "postgresql://forum:forum_dev_password@localhost:5432/forum_engine",
        ),
        redis_url=os.getenv("FORUM_TEST_REDIS_URL", "redis://localhost:6379/1"),
        jwt_secret_key="test-secret-00000000000000000000000000000000",  # gitleaks:allow
    )


@pytest_asyncio.fixture
async def db_pool(test_settings: Settings) -> AsyncIterator[asyncpg.Pool]:
    try:
        pool = await create_db_pool(test_settings)
    except Exception as exc:
        pytest.skip(f"PostgreSQL test instance unavailable: {exc}")
        return
    try:
        yield pool
    finally:
        await close_db_pool(pool)


@pytest_asyncio.fixture
async def api_client() -> AsyncIterator[AsyncClient]:
    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as client:
        yield client
