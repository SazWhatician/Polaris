from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.core.errors import (
    AppError,
    app_error_handler,
    http_exception_handler,
    unhandled_exception_handler,
    validation_exception_handler,
)
from app.db import close_db_pool, create_db_pool
from app.redis_client import check_redis_health, close_redis_client, create_redis_client
from app.routers import auth, comments, communities, feeds, moderation, posts, uploads, users

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger("forum_engine")


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    app.state.settings = settings
    app.state.db_pool = await create_db_pool(settings)
    app.state.redis = await create_redis_client(settings)
    logger.info("ForumEngine pools initialized (env=%s)", settings.app_env)
    try:
        yield
    finally:
        await close_redis_client(getattr(app.state, "redis", None))
        await close_db_pool(getattr(app.state, "db_pool", None))
        logger.info("ForumEngine pools closed")


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def correlation_id_middleware(request: Request, call_next):
        request_id = request.headers.get("X-Request-ID") or uuid4().hex
        request.state.request_id = request_id
        response = await call_next(request)
        response.headers["X-Request-ID"] = request_id
        return response

    app.add_exception_handler(AppError, app_error_handler)
    app.add_exception_handler(HTTPException, http_exception_handler)
    app.add_exception_handler(RequestValidationError, validation_exception_handler)
    app.add_exception_handler(Exception, unhandled_exception_handler)

    @app.get("/healthz", tags=["Health"])
    async def healthz() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/readyz", tags=["Health"])
    async def readyz(request: Request) -> JSONResponse:
        try:
            async with request.app.state.db_pool.acquire() as conn:
                await conn.fetchval("SELECT 1")
            redis_ok = await check_redis_health(request.app.state.redis)
            if not redis_ok:
                raise RuntimeError("Redis ping returned false")
            return JSONResponse(status_code=200, content={"status": "ready"})
        except Exception as exc:
            logger.warning("Readiness check failed: %s", exc)
            return JSONResponse(
                status_code=503,
                content={"status": "unavailable", "detail": str(exc)},
            )

    app.include_router(auth.router)
    app.include_router(users.router)
    app.include_router(communities.router)
    app.include_router(posts.router)
    app.include_router(comments.router)
    app.include_router(feeds.router)
    app.include_router(uploads.router)
    app.include_router(moderation.router)

    return app


app = create_app()
