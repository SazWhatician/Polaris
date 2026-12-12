from __future__ import annotations

import asyncio
import json
import os
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal
from uuid import uuid4

from cachetools import TTLCache
from google.cloud.firestore import Client as FirestoreClient
from google.cloud.firestore import Increment, Query, transactional

from app.core.config import get_settings
from app.core.firebase import get_firestore
from app.core.logging import get_logger
from app.models.community import (
    BookmarkResponse,
    Circle,
    Comment,
    CommunityPost,
    CommunityProfile,
    FriendshipStatus,
    VoteResponse,
)

log = get_logger(__name__)

# Bounded in-memory caches to keep Firestore free-tier reads low
_profile_cache: TTLCache[str, dict[str, Any]] = TTLCache(maxsize=512, ttl=600)
_circles_cache: TTLCache[str, list[dict[str, Any]]] = TTLCache(maxsize=4, ttl=300)
_stats_cache: TTLCache[str, dict[str, Any]] = TTLCache(maxsize=2, ttl=120)
_mem_fallback_posts: TTLCache[str, dict[str, Any]] = TTLCache(maxsize=256, ttl=1800)

# Auxiliary bounded fallback stores for local/dev mode when Firestore credentials are absent
_mem_fallback_comments: TTLCache[str, list[dict[str, Any]]] = TTLCache(maxsize=256, ttl=1800)
_mem_fallback_votes: TTLCache[str, int] = TTLCache(maxsize=2048, ttl=1800)
_mem_fallback_bookmarks: TTLCache[str, set[str]] = TTLCache(maxsize=512, ttl=1800)
_mem_fallback_friendships: TTLCache[str, dict[str, Any]] = TTLCache(maxsize=512, ttl=1800)
_mem_fallback_reports: TTLCache[str, dict[str, Any]] = TTLCache(maxsize=256, ttl=1800)
_profiles_disk_loaded: bool = False
_circles_disk_loaded: bool = False
_LEGACY_CIRCLE_IDS: set[str] = {
    "comm-global-cs",
    "comm-stanford-ai",
    "comm-mit-eecs",
    "comm-berkeley-os",
    "comm-iit-algorithms",
}


def _storage_file_path(filename: str) -> Path | None:
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return None
    settings = get_settings()
    if settings.app_env == "test":
        return None
    base = (
        Path(settings.storage_dir)
        if settings.storage_dir
        else Path(__file__).resolve().parents[2] / "storage"
    )
    try:
        base.mkdir(parents=True, exist_ok=True)
        return base / filename
    except OSError:
        return None


def _profiles_disk_path() -> Path | None:
    return _storage_file_path("_community_profiles.json")


def _circles_disk_path() -> Path | None:
    return _storage_file_path("_community_circles.json")


def _ensure_circles_disk_loaded() -> None:
    global _circles_disk_loaded
    if _circles_disk_loaded:
        return
    _circles_disk_loaded = True
    path = _circles_disk_path()
    if path is None or not path.is_file():
        return
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(raw, list):
            cleaned = [
                item
                for item in raw
                if isinstance(item, dict) and str(item.get("id") or "") not in _LEGACY_CIRCLE_IDS
            ]
            if "all" not in _circles_cache:
                _circles_cache["all"] = cleaned
    except Exception as exc:
        log.warning("community_repo.circles_disk_load_failed", error=str(exc))


def _persist_circles_to_disk(circles_list: list[dict[str, Any]]) -> None:
    path = _circles_disk_path()
    if path is None:
        return
    try:
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(circles_list), encoding="utf-8")
        tmp.replace(path)
    except Exception as exc:
        log.warning("community_repo.circles_disk_save_failed", error=str(exc))


def _ensure_profiles_disk_loaded() -> None:
    global _profiles_disk_loaded
    if _profiles_disk_loaded:
        return
    _profiles_disk_loaded = True
    path = _profiles_disk_path()
    if path is None or not path.is_file():
        return
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            for uid, payload in raw.items():
                if uid not in _profile_cache and isinstance(payload, dict):
                    _profile_cache[uid] = payload
    except Exception as exc:
        log.warning("community_repo.profiles_disk_load_failed", error=str(exc))


def _persist_profile_to_disk(user_id: str, payload: dict[str, Any]) -> None:
    path = _profiles_disk_path()
    if path is None:
        return
    try:
        existing: dict[str, Any] = {}
        if path.is_file():
            loaded = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                existing = loaded
        existing[user_id] = payload
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(existing), encoding="utf-8")
        tmp.replace(path)
    except Exception as exc:
        log.warning("community_repo.profiles_disk_save_failed", error=str(exc))


DEFAULT_CIRCLES: list[Circle] = []


def _extract_agg_count(agg_res: Any) -> int:
    if not agg_res:
        return 0
    first = agg_res[0]
    if isinstance(first, list) and first:
        return int(getattr(first[0], "value", 0) or 0)
    return int(getattr(first, "value", 0) or 0)


def _serialize_post_doc(post: CommunityPost) -> dict[str, Any]:
    data = post.model_dump(mode="json")
    data.pop("user_vote", None)
    data.pop("is_bookmarked", None)
    return data


def _vote_doc_id(post_id: str, user_id: str) -> str:
    return f"{post_id}__{user_id}"


def clear_community_caches() -> None:
    _profile_cache.clear()
    _circles_cache.clear()
    _stats_cache.clear()
    _mem_fallback_posts.clear()
    _mem_fallback_comments.clear()
    _mem_fallback_votes.clear()
    _mem_fallback_bookmarks.clear()
    _mem_fallback_friendships.clear()
    _mem_fallback_reports.clear()


class CommunityRepository:
    def __init__(self, db: FirestoreClient | None = None) -> None:
        self._db = db

    def _client(self) -> FirestoreClient | None:
        if self._db is not None:
            return self._db
        return get_firestore()

    # ------- Circles -------

    def _ensure_circles_sync(self, db: FirestoreClient) -> list[dict[str, Any]]:
        col = db.collection("community_circles")
        docs: list[dict[str, Any]] = []
        for snap in col.limit(100).stream():
            if not snap.exists:
                continue
            data = snap.to_dict() or {}
            cid = str(data.get("id") or snap.id)
            if cid in _LEGACY_CIRCLE_IDS and not data.get("created_by"):
                try:
                    col.document(snap.id).delete()
                except Exception:
                    pass
                continue
            docs.append(data)
        return docs

    async def ensure_default_circles(self) -> list[Circle]:
        _ensure_circles_disk_loaded()
        cached = _circles_cache.get("all")
        if cached is not None:
            return [Circle.model_validate(d) for d in cached]

        db = self._client()
        if db is not None:
            try:
                raw_list = await asyncio.to_thread(self._ensure_circles_sync, db)
                _circles_cache["all"] = raw_list
                await asyncio.to_thread(_persist_circles_to_disk, raw_list)
                return [Circle.model_validate(d) for d in raw_list]
            except Exception as exc:
                log.warning("community_repo.ensure_circles_fallback", error=str(exc))

        _circles_cache["all"] = []
        return []

    def _create_circle_sync(
        self, db: FirestoreClient, payload: dict[str, Any], creator_id: str, circle_id: str
    ) -> None:
        db.collection("community_circles").document(circle_id).set(payload)
        prof_ref = db.collection("community_profiles").document(creator_id)
        prof_snap = prof_ref.get()
        if prof_snap.exists:
            joined = list((prof_snap.to_dict() or {}).get("joined_circle_ids") or [])
            if circle_id not in joined:
                joined.append(circle_id)
                prof_ref.set({"joined_circle_ids": joined}, merge=True)

    async def create_circle(self, circle: Circle) -> Circle:
        existing = await self.ensure_default_circles()
        payload = circle.model_dump(mode="json")
        payload.pop("is_joined", None)
        payload.pop("is_admin", None)

        db = self._client()
        if db is not None:
            try:
                await asyncio.to_thread(
                    self._create_circle_sync, db, payload, circle.created_by, circle.id
                )
            except Exception as exc:
                log.warning("community_repo.create_circle_fallback", error=str(exc))

        updated_list = [payload] + [
            {
                k: v
                for k, v in c.model_dump(mode="json").items()
                if k not in ("is_joined", "is_admin")
            }
            for c in existing
        ]
        _circles_cache["all"] = updated_list
        await asyncio.to_thread(_persist_circles_to_disk, updated_list)

        profile = await self.get_profile(circle.created_by)
        if profile is not None and circle.id not in profile.joined_circle_ids:
            updated_prof = profile.model_copy(
                update={"joined_circle_ids": [*profile.joined_circle_ids, circle.id]}
            )
            await self.upsert_profile(updated_prof)

        return circle

    async def delete_circle(self, circle_id: str) -> bool:
        existing = await self.ensure_default_circles()
        if not any(c.id == circle_id for c in existing):
            return False

        db = self._client()
        if db is not None:
            try:
                await asyncio.to_thread(
                    lambda: db.collection("community_circles").document(circle_id).delete()
                )
            except Exception as exc:
                log.warning("community_repo.delete_circle_fallback", error=str(exc))

        remaining = [
            {
                k: v
                for k, v in c.model_dump(mode="json").items()
                if k not in ("is_joined", "is_admin")
            }
            for c in existing
            if c.id != circle_id
        ]
        _circles_cache["all"] = remaining
        await asyncio.to_thread(_persist_circles_to_disk, remaining)
        return True

    def _toggle_join_circle_sync(
        self, db: FirestoreClient, user_id: str, circle_id: str, join: bool
    ) -> int:
        prof_ref = db.collection("community_profiles").document(user_id)
        circle_ref = db.collection("community_circles").document(circle_id)
        prof_snap = prof_ref.get()
        if prof_snap.exists:
            joined = list((prof_snap.to_dict() or {}).get("joined_circle_ids") or [])
            if join and circle_id not in joined:
                joined.append(circle_id)
            elif not join and circle_id in joined:
                joined.remove(circle_id)
            prof_ref.set({"joined_circle_ids": joined}, merge=True)

        delta = 1 if join else -1
        circle_ref.update({"members_count": Increment(delta)})
        updated_snap = circle_ref.get()
        if updated_snap.exists:
            count = int((updated_snap.to_dict() or {}).get("members_count") or 0)
            if count < 0:
                circle_ref.update({"members_count": 0})
                return 0
            return count
        return 0

    async def toggle_join_circle(self, user_id: str, circle_id: str) -> tuple[bool, int]:
        circles = await self.ensure_default_circles()
        target = next((c for c in circles if c.id == circle_id), None)
        if target is None:
            raise ValueError(f"Circle not found: {circle_id}")

        profile = await self.get_profile(user_id)
        joined_ids = list(profile.joined_circle_ids) if profile else []
        join = circle_id not in joined_ids

        if profile is not None:
            if join and circle_id not in joined_ids:
                joined_ids.append(circle_id)
            elif not join and circle_id in joined_ids:
                joined_ids.remove(circle_id)
            updated_profile = profile.model_copy(update={"joined_circle_ids": joined_ids})
            _profile_cache[user_id] = updated_profile.model_dump(mode="json")

        new_count = max(0, target.members_count + (1 if join else -1))
        db = self._client()
        if db is not None:
            try:
                new_count = await asyncio.to_thread(
                    self._toggle_join_circle_sync, db, user_id, circle_id, join
                )
            except Exception as exc:
                log.warning("community_repo.toggle_join_fallback", error=str(exc))

        updated_circles = []
        for c in circles:
            if c.id == circle_id:
                c = c.model_copy(update={"members_count": new_count})
            updated_circles.append(c.model_dump(mode="json"))
        _circles_cache["all"] = updated_circles
        return join, new_count

    # ------- Profiles -------

    def _upsert_profile_sync(self, db: FirestoreClient, data: dict[str, Any]) -> None:
        db.collection("community_profiles").document(data["user_id"]).set(data, merge=True)

    async def upsert_profile(self, profile: CommunityProfile) -> CommunityProfile:
        payload = profile.model_dump(mode="json")
        _profile_cache[profile.user_id] = payload
        await asyncio.to_thread(_persist_profile_to_disk, profile.user_id, payload)
        db = self._client()
        if db is not None:
            try:
                await asyncio.to_thread(self._upsert_profile_sync, db, payload)
            except Exception as exc:
                log.warning("community_repo.upsert_profile_fallback", error=str(exc))
        _stats_cache.clear()
        return profile

    def _get_profile_sync(self, db: FirestoreClient, user_id: str) -> dict[str, Any] | None:
        snap = db.collection("community_profiles").document(user_id).get()
        return snap.to_dict() if snap.exists else None

    async def get_profile(self, user_id: str) -> CommunityProfile | None:
        _ensure_profiles_disk_loaded()
        cached = _profile_cache.get(user_id)
        if cached is not None:
            return CommunityProfile.model_validate(cached)
        db = self._client()
        if db is not None:
            try:
                data = await asyncio.to_thread(self._get_profile_sync, db, user_id)
                if data is not None:
                    _profile_cache[user_id] = data
                    await asyncio.to_thread(_persist_profile_to_disk, user_id, data)
                    return CommunityProfile.model_validate(data)
            except Exception as exc:
                log.warning("community_repo.get_profile_fallback", error=str(exc))
        return None

    def _get_profile_by_username_sync(
        self, db: FirestoreClient, username: str
    ) -> dict[str, Any] | None:
        docs = list(
            db.collection("community_profiles").where("username", "==", username).limit(1).stream()
        )
        return docs[0].to_dict() if docs and docs[0].exists else None

    async def get_profile_by_username(self, username: str) -> CommunityProfile | None:
        _ensure_profiles_disk_loaded()
        clean = username.strip().lstrip("@").lower()
        for cached in list(_profile_cache.values()):
            if str(cached.get("username") or "").lower() == clean:
                return CommunityProfile.model_validate(cached)
        db = self._client()
        if db is not None:
            try:
                data = await asyncio.to_thread(self._get_profile_by_username_sync, db, clean)
                if data is not None:
                    _profile_cache[str(data["user_id"])] = data
                    return CommunityProfile.model_validate(data)
            except Exception as exc:
                log.warning("community_repo.get_by_username_fallback", error=str(exc))
        return None

    def _list_profiles_sync(self, db: FirestoreClient) -> list[dict[str, Any]]:
        query = (
            db.collection("community_profiles")
            .order_by("updated_at", direction=Query.DESCENDING)
            .limit(60)
        )
        return [d.to_dict() or {} for d in query.stream() if d.exists]

    async def list_profiles(
        self,
        query: str | None = None,
        college: str | None = None,
        limit: int = 30,
    ) -> list[CommunityProfile]:
        _ensure_profiles_disk_loaded()
        raw_items: list[dict[str, Any]] = []
        db = self._client()
        if db is not None:
            try:
                raw_items = await asyncio.to_thread(self._list_profiles_sync, db)
                for item in raw_items:
                    if item.get("user_id"):
                        _profile_cache[str(item["user_id"])] = item
            except Exception as exc:
                log.warning("community_repo.list_profiles_fallback", error=str(exc))
                raw_items = list(_profile_cache.values())
        else:
            raw_items = list(_profile_cache.values())

        profiles = [CommunityProfile.model_validate(item) for item in raw_items]
        q = (query or "").strip().lower()
        col = (college or "").strip().lower()

        filtered: list[CommunityProfile] = []
        for p in profiles:
            if q and not (
                q in p.username.lower()
                or q in p.display_name.lower()
                or q in p.college.lower()
                or q in p.course.lower()
            ):
                continue
            if col and col not in p.college.lower():
                continue
            filtered.append(p)
        filtered.sort(key=lambda p: p.updated_at, reverse=True)
        return filtered[:limit]

    # ------- Posts, Votes & Bookmarks -------

    def _create_post_sync(self, db: FirestoreClient, data: dict[str, Any]) -> None:
        db.collection("community_posts").document(data["id"]).set(data)
        try:
            db.collection("community_circles").document(data["circle_id"]).update(
                {"posts_count": Increment(1)}
            )
        except Exception:
            pass

    async def create_post(self, post: CommunityPost) -> CommunityPost:
        data = _serialize_post_doc(post)
        _mem_fallback_posts[post.id] = data
        db = self._client()
        if db is not None:
            try:
                await asyncio.to_thread(self._create_post_sync, db, data)
            except Exception as exc:
                log.warning("community_repo.create_post_fallback", error=str(exc))
        _circles_cache.clear()
        _stats_cache.clear()
        return post

    def _list_posts_sync(self, db: FirestoreClient) -> list[dict[str, Any]]:
        query = (
            db.collection("community_posts")
            .order_by("created_at", direction=Query.DESCENDING)
            .limit(60)
        )
        return [d.to_dict() or {} for d in query.stream() if d.exists]

    def _hydrate_user_post_flags_sync(
        self, db: FirestoreClient, post_ids: list[str], user_id: str
    ) -> tuple[dict[str, int], set[str]]:
        votes: dict[str, int] = {}
        bookmarks: set[str] = set()
        if not post_ids:
            return votes, bookmarks

        vote_refs = [
            db.collection("community_votes").document(_vote_doc_id(pid, user_id))
            for pid in post_ids
        ]
        for snap in db.get_all(vote_refs):
            if snap.exists:
                d = snap.to_dict() or {}
                if d.get("post_id") and d.get("value") in (-1, 1):
                    votes[str(d["post_id"])] = int(d["value"])

        bm_refs = [
            db.collection("community_bookmarks").document(user_id).collection("posts").document(pid)
            for pid in post_ids
        ]
        for snap in db.get_all(bm_refs):
            if snap.exists:
                bookmarks.add(snap.id)
        return votes, bookmarks

    async def list_posts(
        self,
        circle_id: str | None = None,
        flair: str | None = None,
        tag: str | None = None,
        bookmarked_only_for_uid: str | None = None,
        user_id: str | None = None,
        limit: int = 50,
    ) -> list[CommunityPost]:
        raw_docs: list[dict[str, Any]] = []
        db = self._client()
        if db is not None:
            try:
                raw_docs = await asyncio.to_thread(self._list_posts_sync, db)
                for d in raw_docs:
                    if d.get("id"):
                        _mem_fallback_posts[str(d["id"])] = d
            except Exception as exc:
                log.warning("community_repo.list_posts_fallback", error=str(exc))
                raw_docs = list(_mem_fallback_posts.values())
        else:
            raw_docs = list(_mem_fallback_posts.values())

        posts = [CommunityPost.model_validate(d) for d in raw_docs if not d.get("is_deleted")]
        if circle_id:
            posts = [p for p in posts if p.circle_id == circle_id]
        if flair and flair != "All":
            posts = [p for p in posts if p.flair == flair]
        if tag:
            norm_tag = tag.strip().lstrip("#").lower()
            posts = [p for p in posts if any(t.lower() == norm_tag for t in p.tags)]

        active_uid = bookmarked_only_for_uid or user_id
        votes_map: dict[str, int] = {}
        bookmarks_set: set[str] = set()
        if active_uid and posts:
            post_ids = [p.id for p in posts]
            if db is not None:
                try:
                    votes_map, bookmarks_set = await asyncio.to_thread(
                        self._hydrate_user_post_flags_sync, db, post_ids, active_uid
                    )
                except Exception:
                    votes_map = {
                        pid: _mem_fallback_votes[_vote_doc_id(pid, active_uid)]
                        for pid in post_ids
                        if _vote_doc_id(pid, active_uid) in _mem_fallback_votes
                    }
                    bookmarks_set = set(_mem_fallback_bookmarks.get(active_uid, set()))
            else:
                votes_map = {
                    pid: _mem_fallback_votes[_vote_doc_id(pid, active_uid)]
                    for pid in post_ids
                    if _vote_doc_id(pid, active_uid) in _mem_fallback_votes
                }
                bookmarks_set = set(_mem_fallback_bookmarks.get(active_uid, set()))

        hydrated: list[CommunityPost] = []
        for p in posts:
            uv = votes_map.get(p.id, 0)
            bm = p.id in bookmarks_set
            if bookmarked_only_for_uid and not bm:
                continue
            hydrated.append(
                p.model_copy(
                    update={
                        "user_vote": uv if uv in (-1, 0, 1) else 0,
                        "is_bookmarked": bm,
                    }
                )
            )
        return hydrated[:limit]

    def _get_post_sync(self, db: FirestoreClient, post_id: str) -> dict[str, Any] | None:
        snap = db.collection("community_posts").document(post_id).get()
        return snap.to_dict() if snap.exists else None

    async def get_post(self, post_id: str, user_id: str | None = None) -> CommunityPost | None:
        data: dict[str, Any] | None = None
        db = self._client()
        if db is not None:
            try:
                data = await asyncio.to_thread(self._get_post_sync, db, post_id)
                if data is not None:
                    _mem_fallback_posts[post_id] = data
            except Exception as exc:
                log.warning("community_repo.get_post_fallback", error=str(exc))
        if data is None:
            data = _mem_fallback_posts.get(post_id)
        if data is None or data.get("is_deleted"):
            return None
        post = CommunityPost.model_validate(data)
        if user_id:
            if db is not None:
                try:
                    votes_map, bm_set = await asyncio.to_thread(
                        self._hydrate_user_post_flags_sync, db, [post_id], user_id
                    )
                    uv = votes_map.get(post_id, 0)
                    post = post.model_copy(
                        update={
                            "user_vote": uv if uv in (-1, 0, 1) else 0,
                            "is_bookmarked": post_id in bm_set,
                        }
                    )
                except Exception:
                    pass
            else:
                uv = _mem_fallback_votes.get(_vote_doc_id(post_id, user_id), 0)
                bm = post_id in _mem_fallback_bookmarks.get(user_id, set())
                post = post.model_copy(
                    update={
                        "user_vote": uv if uv in (-1, 0, 1) else 0,
                        "is_bookmarked": bm,
                    }
                )
        return post

    def _soft_delete_post_sync(self, db: FirestoreClient, post_id: str) -> bool:
        ref = db.collection("community_posts").document(post_id)
        snap = ref.get()
        if not snap.exists or (snap.to_dict() or {}).get("is_deleted"):
            return False
        ref.update({"is_deleted": True})
        return True

    async def soft_delete_post(self, post_id: str) -> bool:
        deleted = False
        cached = _mem_fallback_posts.get(post_id)
        if cached is not None and not cached.get("is_deleted"):
            updated = dict(cached)
            updated["is_deleted"] = True
            _mem_fallback_posts[post_id] = updated
            deleted = True

        db = self._client()
        if db is not None:
            try:
                deleted = (
                    await asyncio.to_thread(self._soft_delete_post_sync, db, post_id) or deleted
                )
            except Exception as exc:
                log.warning("community_repo.soft_delete_fallback", error=str(exc))
        _stats_cache.clear()
        return deleted

    def _set_vote_sync(
        self, db: FirestoreClient, post_id: str, user_id: str, new_value: Literal[-1, 0, 1]
    ) -> VoteResponse | None:
        post_ref = db.collection("community_posts").document(post_id)
        vote_ref = db.collection("community_votes").document(_vote_doc_id(post_id, user_id))

        @transactional
        def _txn(transaction: Any) -> VoteResponse | None:
            post_snap = post_ref.get(transaction=transaction)
            if not post_snap.exists:
                return None
            post_data = post_snap.to_dict() or {}
            if post_data.get("is_deleted"):
                return None

            vote_snap = vote_ref.get(transaction=transaction)
            old_value = (
                int((vote_snap.to_dict() or {}).get("value") or 0) if vote_snap.exists else 0
            )
            if old_value not in (-1, 0, 1):
                old_value = 0

            delta_up = (1 if new_value == 1 else 0) - (1 if old_value == 1 else 0)
            delta_down = (1 if new_value == -1 else 0) - (1 if old_value == -1 else 0)

            upvotes = max(0, int(post_data.get("upvotes") or 0) + delta_up)
            downvotes = max(0, int(post_data.get("downvotes") or 0) + delta_down)
            net_score = upvotes - downvotes

            if new_value == 0:
                transaction.delete(vote_ref)
            else:
                transaction.set(
                    vote_ref,
                    {"post_id": post_id, "user_id": user_id, "value": new_value},
                )
            transaction.update(
                post_ref,
                {"upvotes": upvotes, "downvotes": downvotes, "net_score": net_score},
            )
            return VoteResponse(
                post_id=post_id,
                upvotes=upvotes,
                downvotes=downvotes,
                net_score=net_score,
                user_vote=new_value,
            )

        return _txn(db.transaction())

    async def set_vote(
        self, post_id: str, user_id: str, new_value: Literal[-1, 0, 1]
    ) -> VoteResponse | None:
        db = self._client()
        if db is not None:
            try:
                res = await asyncio.to_thread(self._set_vote_sync, db, post_id, user_id, new_value)
                if res is not None and post_id in _mem_fallback_posts:
                    updated = dict(_mem_fallback_posts[post_id])
                    updated.update(
                        {
                            "upvotes": res.upvotes,
                            "downvotes": res.downvotes,
                            "net_score": res.net_score,
                        }
                    )
                    _mem_fallback_posts[post_id] = updated
                return res
            except Exception as exc:
                log.warning("community_repo.set_vote_fallback", error=str(exc))

        post_data = _mem_fallback_posts.get(post_id)
        if post_data is None or post_data.get("is_deleted"):
            return None

        key = _vote_doc_id(post_id, user_id)
        old_value = _mem_fallback_votes.get(key, 0)
        delta_up = (1 if new_value == 1 else 0) - (1 if old_value == 1 else 0)
        delta_down = (1 if new_value == -1 else 0) - (1 if old_value == -1 else 0)

        upvotes = max(0, int(post_data.get("upvotes") or 0) + delta_up)
        downvotes = max(0, int(post_data.get("downvotes") or 0) + delta_down)
        net_score = upvotes - downvotes

        if new_value == 0:
            _mem_fallback_votes.pop(key, None)
        else:
            _mem_fallback_votes[key] = new_value

        updated = dict(post_data)
        updated.update({"upvotes": upvotes, "downvotes": downvotes, "net_score": net_score})
        _mem_fallback_posts[post_id] = updated
        return VoteResponse(
            post_id=post_id,
            upvotes=upvotes,
            downvotes=downvotes,
            net_score=net_score,
            user_vote=new_value,
        )

    def _toggle_bookmark_sync(self, db: FirestoreClient, post_id: str, user_id: str) -> bool:
        ref = (
            db.collection("community_bookmarks")
            .document(user_id)
            .collection("posts")
            .document(post_id)
        )
        snap = ref.get()
        if snap.exists:
            ref.delete()
            return False
        ref.set({"post_id": post_id, "created_at": datetime.now(UTC).isoformat()})
        return True

    async def toggle_bookmark(self, post_id: str, user_id: str) -> BookmarkResponse:
        bm_set = set(_mem_fallback_bookmarks.get(user_id, set()))
        if post_id in bm_set:
            bm_set.remove(post_id)
            is_bm = False
        else:
            bm_set.add(post_id)
            is_bm = True
        _mem_fallback_bookmarks[user_id] = bm_set

        db = self._client()
        if db is not None:
            try:
                is_bm = await asyncio.to_thread(self._toggle_bookmark_sync, db, post_id, user_id)
            except Exception as exc:
                log.warning("community_repo.toggle_bookmark_fallback", error=str(exc))

        return BookmarkResponse(post_id=post_id, is_bookmarked=is_bm)

    def _increment_fork_sync(self, db: FirestoreClient, post_id: str) -> None:
        db.collection("community_posts").document(post_id).update(
            {"artifact.fork_count": Increment(1)}
        )

    async def increment_artifact_fork_count(self, post_id: str) -> None:
        cached = _mem_fallback_posts.get(post_id)
        if cached and isinstance(cached.get("artifact"), dict):
            updated = dict(cached)
            art = dict(updated["artifact"])
            art["fork_count"] = int(art.get("fork_count") or 0) + 1
            updated["artifact"] = art
            _mem_fallback_posts[post_id] = updated

        db = self._client()
        if db is not None:
            try:
                await asyncio.to_thread(self._increment_fork_sync, db, post_id)
            except Exception as exc:
                log.warning("community_repo.increment_fork_fallback", error=str(exc))

    # ------- Comments -------

    def _list_comments_sync(
        self, db: FirestoreClient, post_id: str, limit: int
    ) -> list[dict[str, Any]]:
        query = (
            db.collection("community_posts")
            .document(post_id)
            .collection("comments")
            .order_by("created_at", direction=Query.ASCENDING)
            .limit(limit)
        )
        return [d.to_dict() or {} for d in query.stream() if d.exists]

    async def list_comments(self, post_id: str, limit: int = 50) -> list[Comment]:
        db = self._client()
        if db is not None:
            try:
                raw = await asyncio.to_thread(self._list_comments_sync, db, post_id, limit)
                _mem_fallback_comments[post_id] = raw
                return [Comment.model_validate(d) for d in raw]
            except Exception as exc:
                log.warning("community_repo.list_comments_fallback", error=str(exc))
        raw = _mem_fallback_comments.get(post_id, [])
        items = [Comment.model_validate(d) for d in raw]
        items.sort(key=lambda c: c.created_at)
        return items[:limit]

    def _add_comment_sync(self, db: FirestoreClient, comment_data: dict[str, Any]) -> None:
        post_ref = db.collection("community_posts").document(comment_data["post_id"])
        post_ref.collection("comments").document(comment_data["id"]).set(comment_data)
        post_ref.update({"comments_count": Increment(1)})

    async def add_comment(self, comment: Comment) -> Comment:
        payload = comment.model_dump(mode="json")
        existing_comments = list(_mem_fallback_comments.get(comment.post_id, []))
        existing_comments.append(payload)
        _mem_fallback_comments[comment.post_id] = existing_comments

        cached_post = _mem_fallback_posts.get(comment.post_id)
        if cached_post is not None:
            updated_post = dict(cached_post)
            updated_post["comments_count"] = int(updated_post.get("comments_count") or 0) + 1
            _mem_fallback_posts[comment.post_id] = updated_post

        db = self._client()
        if db is not None:
            try:
                await asyncio.to_thread(self._add_comment_sync, db, payload)
            except Exception as exc:
                log.warning("community_repo.add_comment_fallback", error=str(exc))
        return comment

    # ------- Friendships -------

    def _upsert_friendship_sync(self, db: FirestoreClient, data: dict[str, Any]) -> None:
        db.collection("community_friendships").document(data["pair_id"]).set(data)

    async def upsert_friendship(
        self,
        *,
        pair_id: str,
        users: list[str],
        requester_id: str,
        addressee_id: str,
        status: FriendshipStatus,
    ) -> dict[str, Any]:
        payload = {
            "pair_id": pair_id,
            "users": sorted(users),
            "requester_id": requester_id,
            "addressee_id": addressee_id,
            "status": status,
            "updated_at": datetime.now(UTC).isoformat(),
        }
        _mem_fallback_friendships[pair_id] = payload
        db = self._client()
        if db is not None:
            try:
                await asyncio.to_thread(self._upsert_friendship_sync, db, payload)
            except Exception as exc:
                log.warning("community_repo.upsert_friendship_fallback", error=str(exc))
        return payload

    def _get_friendship_sync(self, db: FirestoreClient, pair_id: str) -> dict[str, Any] | None:
        snap = db.collection("community_friendships").document(pair_id).get()
        return snap.to_dict() if snap.exists else None

    async def get_friendship(self, pair_id: str) -> dict[str, Any] | None:
        cached = _mem_fallback_friendships.get(pair_id)
        if cached is not None:
            return dict(cached)
        db = self._client()
        if db is not None:
            try:
                data = await asyncio.to_thread(self._get_friendship_sync, db, pair_id)
                if data is not None:
                    _mem_fallback_friendships[pair_id] = data
                    return data
            except Exception as exc:
                log.warning("community_repo.get_friendship_fallback", error=str(exc))
        return None

    def _list_friendships_sync(self, db: FirestoreClient, user_id: str) -> list[dict[str, Any]]:
        query = (
            db.collection("community_friendships")
            .where("users", "array_contains", user_id)
            .limit(100)
        )
        return [d.to_dict() or {} for d in query.stream() if d.exists]

    async def list_friendships(self, user_id: str) -> list[dict[str, Any]]:
        db = self._client()
        if db is not None:
            try:
                items = await asyncio.to_thread(self._list_friendships_sync, db, user_id)
                for item in items:
                    if item.get("pair_id"):
                        _mem_fallback_friendships[str(item["pair_id"])] = item
                return items
            except Exception as exc:
                log.warning("community_repo.list_friendships_fallback", error=str(exc))
        return [
            dict(d) for d in _mem_fallback_friendships.values() if user_id in (d.get("users") or [])
        ]

    def _delete_friendship_sync(self, db: FirestoreClient, pair_id: str) -> bool:
        ref = db.collection("community_friendships").document(pair_id)
        snap = ref.get()
        if not snap.exists:
            return False
        ref.delete()
        return True

    async def delete_friendship(self, pair_id: str) -> bool:
        existed = _mem_fallback_friendships.pop(pair_id, None) is not None
        db = self._client()
        if db is not None:
            try:
                return await asyncio.to_thread(self._delete_friendship_sync, db, pair_id) or existed
            except Exception as exc:
                log.warning("community_repo.delete_friendship_fallback", error=str(exc))
        return existed

    # ------- Reports & Stats -------

    def _create_report_sync(self, db: FirestoreClient, data: dict[str, Any]) -> None:
        db.collection("community_reports").document(data["id"]).set(data)

    async def create_report(self, post_id: str, reporter_id: str, reason: str) -> str:
        report_id = f"rep_{uuid4().hex[:12]}"
        payload = {
            "id": report_id,
            "post_id": post_id,
            "reporter_id": reporter_id,
            "reason": reason.strip(),
            "status": "open",
            "created_at": datetime.now(UTC).isoformat(),
        }
        _mem_fallback_reports[report_id] = payload
        db = self._client()
        if db is not None:
            try:
                await asyncio.to_thread(self._create_report_sync, db, payload)
            except Exception as exc:
                log.warning("community_repo.create_report_fallback", error=str(exc))
        return report_id

    def _get_counts_snapshot_sync(self, db: FirestoreClient) -> tuple[int, int]:
        scholars_query: Any = db.collection("community_profiles").count()
        scholars_agg: Any = scholars_query.get()
        posts_query: Any = db.collection("community_posts").where("is_deleted", "==", False).count()
        posts_agg: Any = posts_query.get()
        return _extract_agg_count(scholars_agg), _extract_agg_count(posts_agg)

    async def get_counts_snapshot(self) -> tuple[int, int]:
        cached = _stats_cache.get("counts")
        if cached is not None:
            return int(cached["total_scholars"]), int(cached["total_posts"])

        db = self._client()
        if db is not None:
            try:
                scholars_count, posts_count = await asyncio.to_thread(
                    self._get_counts_snapshot_sync, db
                )
                _stats_cache["counts"] = {
                    "total_scholars": scholars_count,
                    "total_posts": posts_count,
                }
                return scholars_count, posts_count
            except Exception as exc:
                log.warning("community_repo.counts_fallback", error=str(exc))

        scholars_count = len(_profile_cache)
        posts_count = sum(1 for p in _mem_fallback_posts.values() if not p.get("is_deleted"))
        _stats_cache["counts"] = {"total_scholars": scholars_count, "total_posts": posts_count}
        return scholars_count, posts_count
