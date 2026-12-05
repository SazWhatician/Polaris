from __future__ import annotations

from datetime import UTC, datetime, timedelta

import jwt
from app.core.config import get_settings
from app.core.deps import _demo_usage, enforce_demo_quota, mint_polaris_token
from app.models.user import AuthenticatedUser
from app.repositories.user_repo import _mem_users
from fastapi import HTTPException
from httpx import AsyncClient


async def test_prod_rejects_spoof_tokens_and_unverified_jwt(
    client: AsyncClient, monkeypatch
) -> None:
    monkeypatch.setenv("APP_ENV", "prod")
    monkeypatch.setenv("AUTH_SECRET", "test-secret-00000000000000000000")  # gitleaks:allow
    get_settings.cache_clear()

    r1 = await client.get("/api/me", headers={"Authorization": "Bearer demo-token-123"})
    assert r1.status_code == 401

    r2 = await client.get("/api/me", headers={"Authorization": "Bearer user-attacker"})
    assert r2.status_code == 401

    forged = jwt.encode(
        {
            "sub": "attacker",
            "email": "attacker@example.com",
            "exp": datetime.now(UTC) + timedelta(hours=1),
        },
        "wrong-secret",
        algorithm="HS256",
    )
    r3 = await client.get("/api/me", headers={"Authorization": f"Bearer {forged}"})
    assert r3.status_code == 401


async def test_demo_session_expires_and_enforces_quota(client: AsyncClient, monkeypatch) -> None:
    _demo_usage.clear()
    monkeypatch.setenv("APP_ENV", "prod")
    monkeypatch.setenv("AUTH_SECRET", "test-secret-00000000000000000000")  # gitleaks:allow
    monkeypatch.setenv("DEMO_DURATION_SECONDS", "900")
    monkeypatch.setenv("DEMO_MAX_UPLOADS", "1")
    get_settings.cache_clear()

    res = await client.post("/api/auth/demo")
    assert res.status_code == 200
    body = res.json()
    assert body["duration_seconds"] == 900
    assert body["user"]["is_demo"] is True
    token = body["access_token"]

    me_res = await client.get("/api/me", headers={"Authorization": f"Bearer {token}"})
    assert me_res.status_code == 200
    assert me_res.json()["is_demo"] is True

    demo_user = AuthenticatedUser(uid=body["user"]["uid"], is_demo=True, role="demo")
    enforce_demo_quota(demo_user, "upload")
    try:
        enforce_demo_quota(demo_user, "upload")
        raise AssertionError("Expected 403 when demo quota exceeded")
    except HTTPException as exc:
        assert exc.status_code == 403

    expired_token, _ = mint_polaris_token(demo_user, settings=get_settings(), ttl_seconds=-5)
    exp_res = await client.get("/api/me", headers={"Authorization": f"Bearer {expired_token}"})
    assert exp_res.status_code == 401
    assert "expired" in exp_res.json()["detail"].lower()


async def test_register_login_username_and_admin_ban_flow(client: AsyncClient, monkeypatch) -> None:
    _mem_users.clear()
    monkeypatch.setenv("APP_ENV", "prod")
    monkeypatch.setenv("AUTH_SECRET", "test-secret-00000000000000000000")  # gitleaks:allow
    monkeypatch.setenv("ADMIN_EMAILS", "admin@polaris.edu")
    get_settings.cache_clear()

    # Register student without username -> needs_username True
    reg = await client.post(
        "/api/auth/register",
        json={"email": "alice@univ.edu", "password": "StrongPassword123!", "display_name": "Alice"},
    )
    assert reg.status_code == 201
    alice_data = reg.json()
    assert alice_data["needs_username"] is True
    alice_token = alice_data["access_token"]
    alice_uid = alice_data["user"]["uid"]

    # Claim unique community username
    u_res = await client.post(
        "/api/auth/username",
        json={"username": "@Alice_Scholar"},
        headers={"Authorization": f"Bearer {alice_token}"},
    )
    assert u_res.status_code == 200
    assert u_res.json()["username"] == "alice_scholar"

    # Student cannot access admin endpoint
    forbidden = await client.get(
        "/api/admin/users", headers={"Authorization": f"Bearer {alice_token}"}
    )
    assert forbidden.status_code == 403

    # Register admin account (email matches ADMIN_EMAILS)
    admin_reg = await client.post(
        "/api/auth/register",
        json={
            "email": "admin@polaris.edu",
            "password": "AdminPassword123!",
            "display_name": "Admin",
            "username": "polaris_admin",
        },
    )
    assert admin_reg.status_code == 201
    admin_token = admin_reg.json()["access_token"]
    assert admin_reg.json()["user"]["role"] == "admin"

    # Admin lists users
    users_res = await client.get(
        "/api/admin/users", headers={"Authorization": f"Bearer {admin_token}"}
    )
    assert users_res.status_code == 200
    assert users_res.json()["total"] == 2

    # Admin bans Alice
    ban_res = await client.post(
        f"/api/admin/users/{alice_uid}/ban",
        json={"reason": "Spamming community feed"},
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert ban_res.status_code == 200
    assert ban_res.json()["is_banned"] is True

    # Banned user is blocked from /api/me and /api/auth/login
    blocked_me = await client.get("/api/me", headers={"Authorization": f"Bearer {alice_token}"})
    assert blocked_me.status_code == 403

    blocked_login = await client.post(
        "/api/auth/login",
        json={"email": "alice@univ.edu", "password": "StrongPassword123!"},
    )
    assert blocked_login.status_code == 403

    # Admin unbans Alice -> access restored
    unban_res = await client.post(
        f"/api/admin/users/{alice_uid}/unban",
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert unban_res.status_code == 200
    assert unban_res.json()["is_banned"] is False

    restored = await client.get("/api/me", headers={"Authorization": f"Bearer {alice_token}"})
    assert restored.status_code == 200
    assert restored.json()["username"] == "alice_scholar"


async def test_quoted_admin_emails_and_existing_user_promotion(
    client: AsyncClient, monkeypatch
) -> None:
    _mem_users.clear()
    monkeypatch.setenv("APP_ENV", "prod")
    monkeypatch.setenv("AUTH_SECRET", "test-secret-00000000000000000000")  # gitleaks:allow
    monkeypatch.setenv("ADMIN_EMAILS", "")
    get_settings.cache_clear()

    # Register before ADMIN_EMAILS includes this account -> initially student
    reg = await client.post(
        "/api/auth/register",
        json={"email": "Saswat@Example.com", "password": "StrongPassword123!"},
    )
    assert reg.status_code == 201
    token = reg.json()["access_token"]
    assert reg.json()["user"]["role"] == "student"

    # Configure quoted/whitespace ADMIN_EMAILS -> existing token gains admin role
    monkeypatch.setenv("ADMIN_EMAILS", ' "saswat@example.com" ; other@example.com ')
    get_settings.cache_clear()

    me_res = await client.get("/api/me", headers={"Authorization": f"Bearer {token}"})
    assert me_res.status_code == 200
    assert me_res.json()["role"] == "admin"

    users_res = await client.get("/api/admin/users", headers={"Authorization": f"Bearer {token}"})
    assert users_res.status_code == 200
    assert users_res.json()["items"][0]["role"] == "admin"


async def test_signup_username_availability_and_login_persistence(
    client: AsyncClient, monkeypatch
) -> None:
    _mem_users.clear()
    monkeypatch.setenv("APP_ENV", "prod")
    monkeypatch.setenv("AUTH_SECRET", "test-secret-00000000000000000000")  # gitleaks:allow
    get_settings.cache_clear()

    avail = await client.get("/api/auth/username-available", params={"username": "New_Scholar"})
    assert avail.status_code == 200
    assert avail.json()["available"] is True
    assert avail.json()["username"] == "new_scholar"

    invalid = await client.get("/api/auth/username-available", params={"username": "a!"})
    assert invalid.status_code == 200
    assert invalid.json()["available"] is False

    # Assign username directly during sign-up
    reg = await client.post(
        "/api/auth/register",
        json={
            "email": "scholar@univ.edu",
            "password": "StrongPassword123!",
            "display_name": "Scholar",
            "username": "@New_Scholar",
        },
    )
    assert reg.status_code == 201
    assert reg.json()["needs_username"] is False
    assert reg.json()["user"]["username"] == "new_scholar"

    taken = await client.get("/api/auth/username-available", params={"username": "new_scholar"})
    assert taken.status_code == 200
    assert taken.json()["available"] is False

    # Subsequent login must retain username and set needs_username=False
    login = await client.post(
        "/api/auth/login",
        json={"email": "scholar@univ.edu", "password": "StrongPassword123!"},
    )
    assert login.status_code == 200
    assert login.json()["needs_username"] is False
    assert login.json()["user"]["username"] == "new_scholar"

    me = await client.get(
        "/api/me", headers={"Authorization": f"Bearer {login.json()['access_token']}"}
    )
    assert me.status_code == 200
    assert me.json()["username"] == "new_scholar"
