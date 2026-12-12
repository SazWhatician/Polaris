from __future__ import annotations

from uuid import uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.core.errors import AppError, app_error_handler
from app.core.security import create_access_token, decode_access_token, hash_password, verify_password
from app.config import Settings


def test_argon2_and_jwt_roundtrip() -> None:
    settings = Settings(jwt_secret_key="test-secret-00000000000000000000000000000000")  # gitleaks:allow
    hashed = hash_password("StrongPass123!")
    assert verify_password("StrongPass123!", hashed) is True
    assert verify_password("WrongPass", hashed) is False

    uid = uuid4()
    token = create_access_token(
        user_id=uid,
        username="mod_user",
        global_role="user",
        settings=settings,
    )
    decoded = decode_access_token(token, settings)
    assert decoded["sub"] == str(uid)
    assert decoded["username"] == "mod_user"


@pytest.mark.asyncio
async def test_standardized_app_error_contract() -> None:
    app = FastAPI()
    app.add_exception_handler(AppError, app_error_handler)

    @app.get("/boom")
    async def boom() -> None:
        raise AppError("FORBIDDEN", "Moderator privileges required", 403)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as client:
        res = await client.get("/boom")
        assert res.status_code == 403
        assert res.json() == {
            "error": {
                "code": "FORBIDDEN",
                "message": "Moderator privileges required",
                "details": None,
            }
        }
