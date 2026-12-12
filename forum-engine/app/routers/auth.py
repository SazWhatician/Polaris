from __future__ import annotations

import asyncpg
from fastapi import APIRouter, Depends, Request, Response, status

from app.config import Settings, get_settings
from app.core.rate_limit import rate_limit
from app.db import get_db_conn
from app.schemas.auth import AuthTokenResponse, LoginRequest, RegisterRequest
from app.services.auth_service import (
    login_user,
    register_user,
    revoke_refresh_token,
    rotate_refresh_token,
)

router = APIRouter(prefix="/api/v1/auth", tags=["Auth"])


def _set_refresh_cookie(response: Response, raw_token: str, settings: Settings) -> None:
    response.set_cookie(
        key=settings.refresh_cookie_name,
        value=raw_token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        max_age=settings.refresh_token_expire_days * 86400,
        path="/api/v1/auth",
    )


@router.post(
    "/register",
    response_model=AuthTokenResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("auth_register", 5, 600))],
)
async def register(
    body: RegisterRequest,
    response: Response,
    conn: asyncpg.Connection = Depends(get_db_conn),
    settings: Settings = Depends(get_settings),
) -> AuthTokenResponse:
    payload, raw_refresh = await register_user(
        conn,
        username=body.username,
        email=str(body.email),
        password=body.password,
        settings=settings,
    )
    _set_refresh_cookie(response, raw_refresh, settings)
    return AuthTokenResponse(**payload)


@router.post(
    "/login",
    response_model=AuthTokenResponse,
    dependencies=[Depends(rate_limit("auth_login", 10, 300))],
)
async def login(
    body: LoginRequest,
    response: Response,
    conn: asyncpg.Connection = Depends(get_db_conn),
    settings: Settings = Depends(get_settings),
) -> AuthTokenResponse:
    payload, raw_refresh = await login_user(
        conn,
        email=str(body.email),
        password=body.password,
        settings=settings,
    )
    _set_refresh_cookie(response, raw_refresh, settings)
    return AuthTokenResponse(**payload)


@router.post(
    "/refresh",
    response_model=AuthTokenResponse,
    dependencies=[Depends(rate_limit("auth_refresh", 20, 300))],
)
async def refresh(
    request: Request,
    response: Response,
    conn: asyncpg.Connection = Depends(get_db_conn),
    settings: Settings = Depends(get_settings),
) -> AuthTokenResponse:
    raw_cookie = request.cookies.get(settings.refresh_cookie_name)
    payload, new_refresh = await rotate_refresh_token(
        conn,
        raw_refresh_token=raw_cookie,
        settings=settings,
    )
    _set_refresh_cookie(response, new_refresh, settings)
    return AuthTokenResponse(**payload)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    request: Request,
    response: Response,
    conn: asyncpg.Connection = Depends(get_db_conn),
    settings: Settings = Depends(get_settings),
) -> Response:
    raw_cookie = request.cookies.get(settings.refresh_cookie_name)
    await revoke_refresh_token(conn, raw_cookie)
    response.delete_cookie(key=settings.refresh_cookie_name, path="/api/v1/auth")
    response.status_code = status.HTTP_204_NO_CONTENT
    return response
