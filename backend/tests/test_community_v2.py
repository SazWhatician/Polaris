from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from app.api import community as community_api
from app.core.deps import verify_id_token
from app.models.community import (
    CommunityPost,
    PresenceHeartbeatRequest,
    SharedArtifactRef,
)
from app.models.syllabus import Syllabus, Topic
from app.models.user import AuthenticatedUser
from app.repositories.community_repo import CommunityRepository, clear_community_caches
from app.repositories.syllabus_repo import SyllabusRepository
from app.services.community_service import (
    CommunityService,
    build_friendship_pair_id,
    check_rate_limit,
    clear_service_caches,
    enforce_write_access,
    get_active_presence,
    record_presence,
    sort_posts,
)
from fastapi import FastAPI, HTTPException
from httpx import ASGITransport, AsyncClient


@pytest.fixture(autouse=True)
def _reset_community_state() -> None:
    clear_community_caches()
    clear_service_caches()


def _make_post(
    post_id: str,
    *,
    created_at: datetime,
    net_score: int = 0,
    comments_count: int = 0,
) -> CommunityPost:
    up = max(0, net_score)
    down = max(0, -net_score)
    return CommunityPost(
        id=post_id,
        circle_id="comm-global-cs",
        circle_name="Global Algorithms & Systems Nexus",
        author_id="u1",
        author_username="elena_ml",
        author_display_name="Elena",
        title=f"Post {post_id}",
        body="Body text for testing ranking.",
        flair="Discussions",
        upvotes=up,
        downvotes=down,
        net_score=net_score,
        comments_count=comments_count,
        created_at=created_at,
    )


def test_hot_ranking_time_decay() -> None:
    now = datetime(2026, 12, 4, 12, 0, tzinfo=UTC)
    stale_post = _make_post("old", created_at=now - timedelta(hours=48), net_score=10)
    fresh_post = _make_post("new", created_at=now - timedelta(hours=1), net_score=5)

    ranked = sort_posts([stale_post, fresh_post], "hot", now=now)
    assert [p.id for p in ranked] == ["new", "old"]


def test_new_sort_uses_created_at_not_id() -> None:
    now = datetime(2026, 12, 4, 12, 0, tzinfo=UTC)
    post_z = _make_post("post_z", created_at=now - timedelta(minutes=5))
    post_a = _make_post("post_a", created_at=now - timedelta(hours=2))

    ranked = sort_posts([post_a, post_z], "new", now=now)
    assert [p.id for p in ranked] == ["post_z", "post_a"]


async def test_vote_transitions_preserve_exact_counts() -> None:
    repo = CommunityRepository()
    post = _make_post("post_vote_1", created_at=datetime.now(UTC), net_score=0)
    await repo.create_post(post)

    r1 = await repo.set_vote("post_vote_1", "user_1", 1)
    assert r1 is not None
    assert (r1.upvotes, r1.downvotes, r1.net_score, r1.user_vote) == (1, 0, 1, 1)

    r2 = await repo.set_vote("post_vote_1", "user_1", -1)
    assert r2 is not None
    assert (r2.upvotes, r2.downvotes, r2.net_score, r2.user_vote) == (0, 1, -1, -1)

    r3 = await repo.set_vote("post_vote_1", "user_1", -1)
    assert r3 is not None
    assert (r3.upvotes, r3.downvotes, r3.net_score, r3.user_vote) == (0, 1, -1, -1)

    r4 = await repo.set_vote("post_vote_1", "user_1", 0)
    assert r4 is not None
    assert (r4.upvotes, r4.downvotes, r4.net_score, r4.user_vote) == (0, 0, 0, 0)


def test_demo_and_banned_users_blocked_from_writes() -> None:
    demo_user = AuthenticatedUser(uid="demo-1", is_demo=True, role="demo")
    with pytest.raises(HTTPException) as demo_exc:
        enforce_write_access(demo_user)
    assert demo_exc.value.status_code == 403

    banned_user = AuthenticatedUser(uid="u-ban", is_banned=True, role="student")
    with pytest.raises(HTTPException) as ban_exc:
        enforce_write_access(banned_user)
    assert ban_exc.value.status_code == 403


def test_rate_limiter_blocks_post_spam() -> None:
    for _ in range(5):
        check_rate_limit("u1", "post")

    with pytest.raises(HTTPException) as exc_info:
        check_rate_limit("u1", "post")
    assert exc_info.value.status_code == 429


async def test_fork_syllabus_creates_independent_copy() -> None:
    repo = CommunityRepository()
    syllabus_repo = SyllabusRepository()
    service = CommunityService(repo=repo, syllabus_repo=syllabus_repo)

    user_a = AuthenticatedUser(uid="user_a", username="alice", name="Alice", role="student")
    user_b = AuthenticatedUser(uid="user_b", username="bob", name="Bob", role="student")

    source_tree = [
        Topic(
            id="mod-1",
            title="Graph Algorithms",
            manual_status="mastered",
            children=[Topic(id="sub-1", title="Dijkstra", manual_status="pinned")],
        )
    ]
    syl = Syllabus(id="syl_orig", user_id="user_a", name="CS301 Algorithms", tree=source_tree)
    await syllabus_repo.create(syl)

    post = CommunityPost(
        id="post_fork_1",
        circle_id="comm-global-cs",
        circle_name="Global Algorithms & Systems Nexus",
        author_id=user_a.uid,
        author_username="alice",
        author_display_name="Alice",
        title="CS301 Syllabus Tree",
        body="Full syllabus structure for CS301.",
        flair="Notes & Cheatsheets",
        artifact=SharedArtifactRef(
            kind="syllabus",
            source_id=syl.id,
            title=syl.name,
            subtitle="1 modules",
            snapshot_payload={
                "name": syl.name,
                "tree": [t.model_dump(mode="json") for t in syl.tree],
                "metadata": syl.metadata.model_dump(mode="json"),
            },
            fork_count=0,
        ),
    )
    await repo.create_post(post)

    result = await service.fork_post_artifact(user_b, post.id)
    assert result["kind"] == "syllabus"
    assert result["redirect_url"] == "/syllabus"

    forked = await syllabus_repo.get(user_b.uid, result["created_id"])
    assert forked is not None
    assert forked.user_id == user_b.uid
    assert "via @alice" in forked.name
    assert forked.tree[0].manual_status == "none"
    assert forked.tree[0].children[0].manual_status == "none"

    updated_post = await repo.get_post(post.id)
    assert updated_post is not None
    assert updated_post.artifact is not None
    assert updated_post.artifact.fork_count == 1


async def test_friendship_pair_id_symmetric_and_self_blocked() -> None:
    assert build_friendship_pair_id("u1", "u2") == build_friendship_pair_id("u2", "u1")

    app = FastAPI()
    app.include_router(community_api.router)
    caller = AuthenticatedUser(uid="u1", username="alice", name="Alice", role="student")
    app.dependency_overrides[verify_id_token] = lambda: caller

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as ac:
        res = await ac.post("/api/community/friends/request", json={"target_username": "alice"})
        assert res.status_code == 400

        circle_res = await ac.post(
            "/api/community/circles",
            json={
                "name": "Systems Seminar",
                "description": "Distributed consensus and operating systems discussions.",
            },
        )
        assert circle_res.status_code == 201
        circle_id = circle_res.json()["id"]

        # Also confirm end-to-end post -> vote -> comment router round-trip
        post_res = await ac.post(
            "/api/community/posts",
            json={
                "circle_id": circle_id,
                "title": "Router Integration Check",
                "body": "Verifying community router persistence.",
                "flair": "Discussions",
                "tags": ["#Systems"],
            },
        )
        assert post_res.status_code == 201
        created = post_res.json()
        assert created["tags"] == ["systems"]
        vote_res = await ac.post(f"/api/community/posts/{created['id']}/vote", json={"value": 1})
        assert vote_res.status_code == 200
        assert vote_res.json()["net_score"] == 1
        cmt_res = await ac.post(
            f"/api/community/posts/{created['id']}/comments",
            json={"body": "Looks good!"},
        )
        assert cmt_res.status_code == 201
        list_res = await ac.get("/api/community/posts")
        assert list_res.status_code == 200
        assert len(list_res.json()["items"]) == 1


def test_presence_cache_tracks_active_without_firestore() -> None:
    record_presence(
        "u1",
        "alice",
        "Alice",
        PresenceHeartbeatRequest(circle_id="comm-global-cs", activity="pomodoro_focus"),
    )
    record_presence(
        "u2",
        "bob",
        "Bob",
        PresenceHeartbeatRequest(circle_id="comm-global-cs", activity="studying"),
    )
    record_presence(
        "u3",
        "carol",
        "Carol",
        PresenceHeartbeatRequest(circle_id="comm-mit-eecs", activity="browsing"),
    )

    summary = get_active_presence()
    assert summary.total_active == 3
    assert summary.by_circle["comm-global-cs"] == 2
    assert summary.by_circle["comm-mit-eecs"] == 1


async def test_profile_me_auto_provisions_when_username_already_set() -> None:
    app = FastAPI()
    app.include_router(community_api.router)
    caller = AuthenticatedUser(
        uid="u_auto_1",
        email="alex@stanford.edu",
        username="alex_cs",
        name="Alex Vance",
        role="student",
    )
    app.dependency_overrides[verify_id_token] = lambda: caller

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as ac:
        res = await ac.get("/api/community/profile/me")
        assert res.status_code == 200
        body = res.json()
        assert body["username"] == "alex_cs"
        assert body["is_edu_verified"] is True
        assert body["joined_circle_ids"] == []


async def test_create_circle_assigns_maker_as_admin_and_allows_others_to_join() -> None:
    app = FastAPI()
    app.include_router(community_api.router)
    maker = AuthenticatedUser(uid="u_maker", username="maker", name="Maker", role="student")
    joiner = AuthenticatedUser(uid="u_joiner", username="joiner", name="Joiner", role="student")

    current_caller = {"user": maker}
    app.dependency_overrides[verify_id_token] = lambda: current_caller["user"]

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as ac:
        # Initially no default starter circles exist
        empty_res = await ac.get("/api/community/circles")
        assert empty_res.status_code == 200
        assert empty_res.json() == []

        # Maker creates a circle -> maker is automatically admin and joined
        create_res = await ac.post(
            "/api/community/circles",
            json={
                "name": "ML Research Group",
                "description": "Paper reading group for diffusion and transformers.",
                "campus": "MIT",
            },
        )
        assert create_res.status_code == 201
        created = create_res.json()
        assert created["created_by"] == "u_maker"
        assert created["admin_ids"] == ["u_maker"]
        assert created["is_admin"] is True
        assert created["is_joined"] is True
        assert created["members_count"] == 1

        # Another user lists and joins the circle (is_admin=False for joiner)
        current_caller["user"] = joiner
        list_res = await ac.get("/api/community/circles")
        assert list_res.status_code == 200
        assert len(list_res.json()) == 1
        assert list_res.json()[0]["is_admin"] is False
        assert list_res.json()[0]["is_joined"] is False

        join_res = await ac.post(f"/api/community/circles/{created['id']}/join")
        assert join_res.status_code == 200
        assert join_res.json()["is_joined"] is True
        assert join_res.json()["members_count"] == 2

        # Joiner cannot delete maker's circle
        forbid_del = await ac.delete(f"/api/community/circles/{created['id']}")
        assert forbid_del.status_code == 403

        # Maker can delete their circle
        current_caller["user"] = maker
        del_res = await ac.delete(f"/api/community/circles/{created['id']}")
        assert del_res.status_code == 204


async def test_community_memory_survives_restart_via_durable_storage(
    monkeypatch: pytest.MonkeyPatch, tmp_path
) -> None:
    from app.repositories import community_repo as repo_mod

    remote_blobs: dict[str, bytes] = {}

    class FakeBucket:
        def upload(self, path: str, data: bytes, file_options: dict | None = None) -> None:
            remote_blobs[path] = bytes(data)

        def download(self, path: str) -> bytes:
            if path not in remote_blobs:
                raise FileNotFoundError(path)
            return remote_blobs[path]

    monkeypatch.setattr(repo_mod, "_is_persistence_enabled", lambda: True)
    monkeypatch.setattr(repo_mod, "_supabase_bucket", lambda: FakeBucket())
    monkeypatch.setattr(
        repo_mod,
        "_disk_path",
        lambda domain: tmp_path / f"_community_{domain}.json",
    )

    repo = CommunityRepository()
    app = FastAPI()
    app.include_router(community_api.router)
    alice = AuthenticatedUser(uid="u_persist_1", username="alice_p", name="Alice P", role="student")
    app.dependency_overrides[verify_id_token] = lambda: alice

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as ac:
        prof_res = await ac.get("/api/community/profile/me")
        assert prof_res.status_code == 200

        circle_res = await ac.post(
            "/api/community/circles",
            json={"name": "Durable Systems", "description": "Survives restarts"},
        )
        assert circle_res.status_code == 201
        circle_id = circle_res.json()["id"]

        post_res = await ac.post(
            "/api/community/posts",
            json={
                "circle_id": circle_id,
                "title": "Persistent Discussion",
                "body": "Checking restart durability.",
                "flair": "Discussions",
                "tags": ["memory"],
            },
        )
        assert post_res.status_code == 201
        post_id = post_res.json()["id"]

        assert (
            await ac.post(f"/api/community/posts/{post_id}/vote", json={"value": 1})
        ).status_code == 200
        assert (await ac.post(f"/api/community/posts/{post_id}/bookmark")).status_code == 200
        assert (
            await ac.post(
                f"/api/community/posts/{post_id}/comments",
                json={"body": "Still here after restart."},
            )
        ).status_code == 201

    await repo.upsert_friendship(
        pair_id="u_persist_1__u_persist_2",
        users=["u_persist_1", "u_persist_2"],
        requester_id="u_persist_1",
        addressee_id="u_persist_2",
        status="accepted",
    )

    # Simulate cold container rebuild: wipe both in-memory caches and ephemeral local disk files
    clear_community_caches()
    for p in tmp_path.glob("_community_*.json"):
        p.unlink()

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as ac:
        circles_after = await ac.get("/api/community/circles")
        assert circles_after.status_code == 200
        assert len(circles_after.json()) == 1
        assert circles_after.json()[0]["id"] == circle_id
        assert circles_after.json()[0]["is_joined"] is True

        posts_after = await ac.get("/api/community/posts")
        assert posts_after.status_code == 200
        items = posts_after.json()["items"]
        assert len(items) == 1
        assert items[0]["id"] == post_id
        assert items[0]["user_vote"] == 1
        assert items[0]["is_bookmarked"] is True
        assert items[0]["comments_count"] == 1

        comments_after = await ac.get(f"/api/community/posts/{post_id}/comments")
        assert comments_after.status_code == 200
        assert len(comments_after.json()) == 1
        assert comments_after.json()[0]["body"] == "Still here after restart."

        stats_after = await ac.get("/api/community/stats")
        assert stats_after.status_code == 200
        assert stats_after.json()["total_posts"] == 1
        assert stats_after.json()["total_scholars"] == 1

    friendships = await repo.list_friendships("u_persist_1")
    assert len(friendships) == 1
    assert friendships[0]["status"] == "accepted"
