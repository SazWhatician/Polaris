from __future__ import annotations

import pytest
from app.api import chat as chat_api
from app.api import community as community_api
from app.core import supabase as sb_module
from app.core.config import get_settings
from app.core.deps import mint_polaris_token, verify_id_token
from app.models.user import AuthenticatedUser
from app.repositories import chat_history_repo as chat_repo_mod
from app.repositories import community_repo as comm_repo_mod
from app.repositories import user_repo as user_repo_mod
from app.repositories.document_repo import DocumentRepository
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient


class _FakeBucket:
    def __init__(self) -> None:
        self.blobs: dict[str, bytes] = {}
        self.fail_download = False

    def upload(self, path: str, data: bytes, file_options: dict | None = None) -> None:
        self.blobs[path] = bytes(data)

    def download(self, path: str) -> bytes:
        if self.fail_download:
            raise RuntimeError("502 Bad Gateway from storage")
        if path not in self.blobs:
            raise FileNotFoundError(path)
        return self.blobs[path]


@pytest.fixture(autouse=True)
def _clean_state() -> None:
    comm_repo_mod.clear_community_caches()
    user_repo_mod.clear_user_caches()
    chat_repo_mod.clear_chat_history_caches()


async def test_document_list_error_does_not_disable_supabase_globally(monkeypatch) -> None:
    class BrokenTable:
        def select(self, *_args, **_kwargs):
            return self

        def eq(self, *_args, **_kwargs):
            return self

        def order(self, *_args, **_kwargs):
            return self

        def limit(self, *_args, **_kwargs):
            return self

        def execute(self):
            raise RuntimeError("temporary postgres blip")

    class FakeSupabase:
        def table(self, _name: str):
            return BrokenTable()

    sentinel = FakeSupabase()
    monkeypatch.setattr(sb_module, "_supabase_client", sentinel)

    repo = DocumentRepository()
    items = await repo.list("u1", limit=10)
    assert items == []
    assert sb_module._supabase_client is sentinel


async def test_transient_storage_error_does_not_wipe_remote_community_snapshot(
    monkeypatch: pytest.MonkeyPatch, tmp_path
) -> None:
    bucket = _FakeBucket()
    monkeypatch.setattr(comm_repo_mod, "_is_persistence_enabled", lambda: True)
    monkeypatch.setattr(comm_repo_mod, "_supabase_bucket", lambda: bucket)
    monkeypatch.setattr(
        comm_repo_mod, "_disk_path", lambda domain: tmp_path / f"_community_{domain}.json"
    )

    repo = comm_repo_mod.CommunityRepository()
    app = FastAPI()
    app.include_router(community_api.router)
    alice = AuthenticatedUser(uid="u_a", username="alice", name="Alice", role="student")
    app.dependency_overrides[verify_id_token] = lambda: alice

    # First create a persisted circle & chat message while storage is healthy
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as ac:
        c_res = await ac.post(
            "/api/community/circles",
            json={"name": "Resilience Lab", "description": "Testing durability"},
        )
        assert c_res.status_code == 201
        m_res = await ac.post(
            "/api/community/chat",
            json={"channel_id": "commons", "body": "First persistent message"},
        )
        assert m_res.status_code == 201

    # Simulate cold start with transient 502 from Supabase Storage and empty local disk
    comm_repo_mod.clear_community_caches()
    for p in tmp_path.glob("_community_*.json"):
        p.unlink()
    bucket.fail_download = True

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as ac:
        m2 = await ac.post(
            "/api/community/chat",
            json={"channel_id": "commons", "body": "Message sent during outage"},
        )
        assert m2.status_code == 201

    # Remote snapshot recovers -> must keep BOTH messages after merge on recovery
    bucket.fail_download = False
    msgs = await repo.list_chat_messages("commons", limit=50)
    assert [m.body for m in msgs] == [
        "First persistent message",
        "Message sent during outage",
    ]

    # Simulate another clean cold restart from remote only
    comm_repo_mod.clear_community_caches()
    for p in tmp_path.glob("_community_*.json"):
        p.unlink()
    reloaded = await repo.list_chat_messages("commons", limit=50)
    assert [m.body for m in reloaded] == [
        "First persistent message",
        "Message sent during outage",
    ]


async def test_user_registry_survives_cold_restart_via_snapshot(
    monkeypatch: pytest.MonkeyPatch, tmp_path
) -> None:
    bucket = _FakeBucket()
    monkeypatch.setattr(user_repo_mod, "_is_persistence_enabled", lambda: True)
    monkeypatch.setattr(user_repo_mod, "_supabase_bucket", lambda: bucket)
    monkeypatch.setattr(user_repo_mod, "_disk_registry_path", lambda: tmp_path / "users.json")

    repo = user_repo_mod.UserRepository()
    await repo.upsert_user(
        uid="user-perm-1",
        email="perm@polaris.edu",
        display_name="Perm Scholar",
        username="perm_scholar",
        password_hash=user_repo_mod.hash_password("LongPass123!"),
        role="student",
    )

    user_repo_mod.clear_user_caches()
    for p in tmp_path.glob("*.json"):
        p.unlink()

    restored = await repo.get_by_email("perm@polaris.edu")
    assert restored is not None
    assert restored.uid == "user-perm-1"
    assert restored.username == "perm_scholar"
    assert user_repo_mod.verify_password("LongPass123!", restored.password_hash)


async def test_chat_sessions_persist_per_user_and_block_demo_writes(
    monkeypatch: pytest.MonkeyPatch, tmp_path
) -> None:
    bucket = _FakeBucket()
    monkeypatch.setattr(chat_repo_mod, "_is_persistence_enabled", lambda: True)
    monkeypatch.setattr(chat_repo_mod, "_supabase_bucket", lambda: bucket)
    monkeypatch.setattr(chat_repo_mod, "_disk_path", lambda uid: tmp_path / f"_chats_{uid}.json")

    app = FastAPI()
    app.include_router(chat_api.router)
    caller = {"user": AuthenticatedUser(uid="u1", username="alice", name="Alice", role="student")}
    app.dependency_overrides[verify_id_token] = lambda: caller["user"]

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as ac:
        put_res = await ac.put(
            "/api/chat/sessions/sess_1",
            json={
                "title": "Graph Algorithms",
                "model": "Groq Llama-3.1 70B",
                "messages": [{"id": "m1", "role": "user", "content": "Explain Dijkstra"}],
                "citation_count": 2,
            },
        )
        assert put_res.status_code == 200

        # Another user cannot see Alice's sessions
        caller["user"] = AuthenticatedUser(uid="u2", username="bob", name="Bob", role="student")
        bob_res = await ac.get("/api/chat/sessions")
        assert bob_res.status_code == 200
        assert bob_res.json() == []

        # Demo users cannot write sessions
        caller["user"] = AuthenticatedUser(uid="demo-1", is_demo=True, role="demo")
        assert (await ac.get("/api/chat/sessions")).json() == []
        assert (
            await ac.put("/api/chat/sessions/sess_d", json={"title": "Blocked"})
        ).status_code == 403

    # Cold restart: Alice's session returns from remote snapshot
    chat_repo_mod.clear_chat_history_caches()
    for p in tmp_path.glob("_chats_*.json"):
        p.unlink()
    caller["user"] = AuthenticatedUser(uid="u1", username="alice", name="Alice", role="student")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as ac:
        alice_res = await ac.get("/api/chat/sessions")
        assert alice_res.status_code == 200
        assert len(alice_res.json()) == 1
        assert alice_res.json()[0]["title"] == "Graph Algorithms"

        del_res = await ac.delete("/api/chat/sessions/sess_1")
        assert del_res.status_code == 204
        assert (await ac.get("/api/chat/sessions")).json() == []


def test_default_session_ttl_is_30_days(monkeypatch) -> None:
    import jwt

    monkeypatch.setenv("AUTH_SECRET", "test-secret-00000000000000000000")  # gitleaks:allow
    get_settings.cache_clear()
    settings = get_settings()
    user = AuthenticatedUser(uid="u_ttl", role="student")
    token, _ = mint_polaris_token(user, settings=settings)
    decoded = jwt.decode(token, settings.effective_auth_secret, algorithms=["HS256"])
    assert decoded["exp"] - decoded["iat"] == 30 * 86_400


async def test_community_chat_permissions_and_circle_delete() -> None:
    app = FastAPI()
    app.include_router(community_api.router)
    maker = AuthenticatedUser(uid="u_m", username="maker", name="Maker", role="student")
    peer = AuthenticatedUser(uid="u_p", username="peer", name="Peer", role="student")
    demo = AuthenticatedUser(uid="demo-1", is_demo=True, role="demo")
    current = {"user": maker}
    app.dependency_overrides[verify_id_token] = lambda: current["user"]

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as ac:
        c_res = await ac.post(
            "/api/community/circles",
            json={"name": "Algorithms Lounge", "description": "Study room chat"},
        )
        assert c_res.status_code == 201
        cid = c_res.json()["id"]

        current["user"] = demo
        assert (
            await ac.post("/api/community/chat", json={"channel_id": cid, "body": "Hi"})
        ).status_code == 403

        current["user"] = peer
        m_res = await ac.post("/api/community/chat", json={"channel_id": cid, "body": "Hello room"})
        assert m_res.status_code == 201
        mid = m_res.json()["id"]

        # Non-author non-admin cannot delete another user's message in commons
        current["user"] = maker
        commons_msg = (
            await ac.post("/api/community/chat", json={"channel_id": "commons", "body": "Maker"})
        ).json()["id"]
        current["user"] = peer
        assert (
            await ac.delete(f"/api/community/chat/{commons_msg}", params={"channel_id": "commons"})
        ).status_code == 403

        # Circle admin CAN moderate peer's message inside their circle
        current["user"] = maker
        assert (
            await ac.delete(f"/api/community/chat/{mid}", params={"channel_id": cid})
        ).status_code == 204
