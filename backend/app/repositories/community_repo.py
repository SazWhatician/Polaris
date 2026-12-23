from __future__ import annotations

import asyncio
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal
from uuid import uuid4

from cachetools import TTLCache
from google.cloud.firestore import Client as FirestoreClient
from google.cloud.firestore import Increment, Query, transactional

from app.core.firebase import get_firestore
from app.core.logging import get_logger
from app.core.snapshot_store import (
    disk_path as _store_disk_path,
)
from app.core.snapshot_store import (
    get_lock as _get_lock,
)
from app.core.snapshot_store import (
    is_persistence_enabled as _store_persistence_enabled,
)
from app.core.snapshot_store import (
    read_snapshot_sync,
    write_snapshot_sync,
)
from app.core.snapshot_store import (
    supabase_bucket as _store_supabase_bucket,
)
from app.models.community import (
    BookmarkResponse,
    Circle,
    Comment,
    CommunityChatMessage,
    CommunityPost,
    CommunityProfile,
    FriendshipStatus,
    VoteResponse,
)

log = get_logger(__name__)

# Short count cache (non-authoritative telemetry only)
_stats_cache: TTLCache[str, dict[str, Any]] = TTLCache(maxsize=2, ttl=120)

MAX_CHAT_MESSAGES_PER_CHANNEL = 200

# Authoritative in-memory stores (never expire mid-process; persisted to disk & Supabase Storage)
_store_circles: list[dict[str, Any]] = []
_store_profiles: dict[str, dict[str, Any]] = {}
_store_posts: dict[str, dict[str, Any]] = {}
_store_comments: dict[str, list[dict[str, Any]]] = {}
_store_votes: dict[str, int] = {}
_store_bookmarks: dict[str, list[str]] = {}
_store_friendships: dict[str, dict[str, Any]] = {}
_store_reports: dict[str, dict[str, Any]] = {}
_store_chat: dict[str, list[dict[str, Any]]] = {}

_loaded_domains: set[str] = set()
_disk_loaded_domains: set[str] = set()
_dirty_domains: set[str] = set()

_LEGACY_CIRCLE_IDS: set[str] = {
    "comm-global-cs",
    "comm-stanford-ai",
    "comm-mit-eecs",
    "comm-berkeley-os",
    "comm-iit-algorithms",
}

DEFAULT_CIRCLES: list[Circle] = []


def _is_persistence_enabled() -> bool:
    return _store_persistence_enabled()


def _disk_path(domain: str) -> Path | None:
    if not _is_persistence_enabled():
        return None
    return _store_disk_path(f"_community_{domain}.json")


def _supabase_bucket() -> Any:
    if not _is_persistence_enabled():
        return None
    return _store_supabase_bucket()


def _read_domain_snapshot_sync(domain: str) -> tuple[Any | None, bool]:
    return read_snapshot_sync(
        remote_path=f"_community/{domain}.json",
        local_path=_disk_path(domain),
        bucket=_supabase_bucket(),
        log_key=f"community_repo.{domain}",
    )


def _write_domain_snapshot_sync(domain: str, payload: Any, *, allow_remote: bool = True) -> bool:
    if not _is_persistence_enabled():
        return True
    return write_snapshot_sync(
        remote_path=f"_community/{domain}.json",
        local_path=_disk_path(domain),
        payload=payload,
        bucket=_supabase_bucket(),
        allow_remote=allow_remote,
        log_key=f"community_repo.{domain}",
    )


def _merge_message_lists(
    remote_items: list[dict[str, Any]], local_items: list[dict[str, Any]], *, cap: int | None = None
) -> list[dict[str, Any]]:
    by_id: dict[str, dict[str, Any]] = {}
    for item in [*remote_items, *local_items]:
        if isinstance(item, dict) and item.get("id"):
            by_id[str(item["id"])] = item
    merged = list(by_id.values())
    merged.sort(key=lambda m: str(m.get("created_at") or ""))
    return merged[-cap:] if cap is not None else merged


def _apply_loaded_domain(domain: str, raw: Any, *, merge_dirty: bool = False) -> None:
    if domain == "circles" and isinstance(raw, list):
        cleaned = [
            item
            for item in raw
            if isinstance(item, dict)
            and (
                str(item.get("id") or "") not in _LEGACY_CIRCLE_IDS or bool(item.get("created_by"))
            )
        ]
        if merge_dirty:
            by_id = {str(c.get("id")): c for c in cleaned if c.get("id")}
            for item in _store_circles:
                if item.get("id"):
                    by_id[str(item["id"])] = item
            _store_circles[:] = list(by_id.values())
        else:
            _store_circles[:] = cleaned
    elif domain == "profiles" and isinstance(raw, dict):
        for uid, payload in raw.items():
            if isinstance(payload, dict) and (not merge_dirty or str(uid) not in _store_profiles):
                _store_profiles[str(uid)] = payload
    elif domain == "posts" and isinstance(raw, dict):
        for pid, payload in raw.items():
            if isinstance(payload, dict) and (not merge_dirty or str(pid) not in _store_posts):
                _store_posts[str(pid)] = payload
    elif domain == "comments" and isinstance(raw, dict):
        for pid, items in raw.items():
            if isinstance(items, list):
                remote_clean = [c for c in items if isinstance(c, dict)]
                if merge_dirty and str(pid) in _store_comments:
                    _store_comments[str(pid)] = _merge_message_lists(
                        remote_clean, _store_comments[str(pid)]
                    )
                else:
                    _store_comments[str(pid)] = remote_clean
    elif domain == "votes" and isinstance(raw, dict):
        for key, val in raw.items():
            if isinstance(val, int) and val in (-1, 1):
                if not merge_dirty or str(key) not in _store_votes:
                    _store_votes[str(key)] = val
    elif domain == "bookmarks" and isinstance(raw, dict):
        for uid, pids in raw.items():
            if isinstance(pids, list):
                remote_list = [str(p) for p in pids]
                if merge_dirty and str(uid) in _store_bookmarks:
                    _store_bookmarks[str(uid)] = list(
                        dict.fromkeys([*remote_list, *_store_bookmarks[str(uid)]])
                    )
                else:
                    _store_bookmarks[str(uid)] = remote_list
    elif domain == "friendships" and isinstance(raw, dict):
        for pair_id, payload in raw.items():
            if isinstance(payload, dict) and (
                not merge_dirty or str(pair_id) not in _store_friendships
            ):
                _store_friendships[str(pair_id)] = payload
    elif domain == "reports" and isinstance(raw, dict):
        for rep_id, payload in raw.items():
            if isinstance(payload, dict) and (not merge_dirty or str(rep_id) not in _store_reports):
                _store_reports[str(rep_id)] = payload
    elif domain == "chat" and isinstance(raw, dict):
        for ch_id, items in raw.items():
            if isinstance(items, list):
                remote_clean = [m for m in items if isinstance(m, dict)]
                if merge_dirty and str(ch_id) in _store_chat:
                    _store_chat[str(ch_id)] = _merge_message_lists(
                        remote_clean, _store_chat[str(ch_id)], cap=MAX_CHAT_MESSAGES_PER_CHANNEL
                    )
                else:
                    _store_chat[str(ch_id)] = remote_clean[-MAX_CHAT_MESSAGES_PER_CHANNEL:]


def _ensure_loaded_sync(domain: str) -> None:
    if not _is_persistence_enabled() or domain in _loaded_domains:
        return
    with _get_lock(f"community:{domain}"):
        if domain in _loaded_domains:
            return
        raw, remote_ok = _read_domain_snapshot_sync(domain)
        if remote_ok:
            was_dirty = domain in _dirty_domains
            if raw is not None:
                _apply_loaded_domain(domain, raw, merge_dirty=was_dirty)
            _loaded_domains.add(domain)
            _disk_loaded_domains.add(domain)
            if was_dirty:
                if _write_domain_snapshot_sync(
                    domain, _snapshot_for_domain(domain), allow_remote=True
                ):
                    _dirty_domains.discard(domain)
        elif domain not in _disk_loaded_domains:
            if raw is not None:
                _apply_loaded_domain(domain, raw)
            _disk_loaded_domains.add(domain)


async def _ensure_loaded(domain: str) -> None:
    if not _is_persistence_enabled() or domain in _loaded_domains:
        return
    await asyncio.to_thread(_ensure_loaded_sync, domain)


def _snapshot_for_domain(domain: str) -> Any:
    if domain == "circles":
        return list(_store_circles)
    if domain == "profiles":
        return dict(_store_profiles)
    if domain == "posts":
        return dict(_store_posts)
    if domain == "comments":
        return {k: list(v) for k, v in _store_comments.items()}
    if domain == "votes":
        return dict(_store_votes)
    if domain == "bookmarks":
        return {k: list(v) for k, v in _store_bookmarks.items()}
    if domain == "friendships":
        return dict(_store_friendships)
    if domain == "reports":
        return dict(_store_reports)
    if domain == "chat":
        return {k: list(v) for k, v in _store_chat.items()}
    return {}


async def _persist_domain(domain: str) -> None:
    if not _is_persistence_enabled():
        return

    def _save() -> None:
        with _get_lock(f"community:{domain}"):
            allow_remote = domain in _loaded_domains
            ok = _write_domain_snapshot_sync(
                domain, _snapshot_for_domain(domain), allow_remote=allow_remote
            )
            if ok and allow_remote:
                _dirty_domains.discard(domain)
            else:
                _dirty_domains.add(domain)

    await asyncio.to_thread(_save)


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
    _stats_cache.clear()
    _store_circles.clear()
    _store_profiles.clear()
    _store_posts.clear()
    _store_comments.clear()
    _store_votes.clear()
    _store_bookmarks.clear()
    _store_friendships.clear()
    _store_reports.clear()
    _store_chat.clear()
    _loaded_domains.clear()
    _disk_loaded_domains.clear()
    _dirty_domains.clear()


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
        await _ensure_loaded("circles")

        db = self._client()
        if db is not None:
            try:
                raw_list = await asyncio.to_thread(self._ensure_circles_sync, db)
                _store_circles[:] = raw_list
                await _persist_domain("circles")
                return [Circle.model_validate(d) for d in raw_list]
            except Exception as exc:
                log.warning("community_repo.ensure_circles_fallback", error=str(exc))

        return [Circle.model_validate(d) for d in _store_circles]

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
        _store_circles[:] = updated_list
        await _persist_domain("circles")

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
        _store_circles[:] = remaining
        await _persist_domain("circles")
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
            _store_profiles[user_id] = updated_profile.model_dump(mode="json")
            await _persist_domain("profiles")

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
            raw_c = c.model_dump(mode="json")
            raw_c.pop("is_joined", None)
            raw_c.pop("is_admin", None)
            updated_circles.append(raw_c)
        _store_circles[:] = updated_circles
        await _persist_domain("circles")
        return join, new_count

    # ------- Profiles -------

    def _upsert_profile_sync(self, db: FirestoreClient, data: dict[str, Any]) -> None:
        db.collection("community_profiles").document(data["user_id"]).set(data, merge=True)

    async def upsert_profile(self, profile: CommunityProfile) -> CommunityProfile:
        await _ensure_loaded("profiles")
        payload = profile.model_dump(mode="json")
        _store_profiles[profile.user_id] = payload
        await _persist_domain("profiles")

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
        await _ensure_loaded("profiles")
        cached = _store_profiles.get(user_id)
        if cached is not None:
            return CommunityProfile.model_validate(cached)
        db = self._client()
        if db is not None:
            try:
                data = await asyncio.to_thread(self._get_profile_sync, db, user_id)
                if data is not None:
                    _store_profiles[user_id] = data
                    await _persist_domain("profiles")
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
        await _ensure_loaded("profiles")
        clean = username.strip().lstrip("@").lower()
        for cached in list(_store_profiles.values()):
            if str(cached.get("username") or "").lower() == clean:
                return CommunityProfile.model_validate(cached)
        db = self._client()
        if db is not None:
            try:
                data = await asyncio.to_thread(self._get_profile_by_username_sync, db, clean)
                if data is not None:
                    _store_profiles[str(data["user_id"])] = data
                    await _persist_domain("profiles")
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
        await _ensure_loaded("profiles")
        raw_items: list[dict[str, Any]] = []
        db = self._client()
        if db is not None:
            try:
                raw_items = await asyncio.to_thread(self._list_profiles_sync, db)
                for item in raw_items:
                    if item.get("user_id"):
                        _store_profiles[str(item["user_id"])] = item
                await _persist_domain("profiles")
            except Exception as exc:
                log.warning("community_repo.list_profiles_fallback", error=str(exc))
                raw_items = list(_store_profiles.values())
        else:
            raw_items = list(_store_profiles.values())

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
        await _ensure_loaded("posts")
        await _ensure_loaded("circles")
        data = _serialize_post_doc(post)
        _store_posts[post.id] = data

        # Update matching circle posts_count in durable circle store
        circle_updated = False
        for c in _store_circles:
            if c.get("id") == post.circle_id:
                c["posts_count"] = int(c.get("posts_count") or 0) + 1
                circle_updated = True
                break

        await _persist_domain("posts")
        if circle_updated:
            await _persist_domain("circles")

        db = self._client()
        if db is not None:
            try:
                await asyncio.to_thread(self._create_post_sync, db, data)
            except Exception as exc:
                log.warning("community_repo.create_post_fallback", error=str(exc))
        _stats_cache.clear()
        return post

    def _list_posts_sync(self, db: FirestoreClient) -> list[dict[str, Any]]:
        query = (
            db.collection("community_posts")
            .order_by("created_at", direction=Query.DESCENDING)
            .limit(100)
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
        await _ensure_loaded("posts")
        await _ensure_loaded("votes")
        await _ensure_loaded("bookmarks")

        raw_docs: list[dict[str, Any]] = []
        db = self._client()
        if db is not None:
            try:
                raw_docs = await asyncio.to_thread(self._list_posts_sync, db)
                for d in raw_docs:
                    if d.get("id"):
                        _store_posts[str(d["id"])] = d
                await _persist_domain("posts")
            except Exception as exc:
                log.warning("community_repo.list_posts_fallback", error=str(exc))
                raw_docs = list(_store_posts.values())
        else:
            raw_docs = list(_store_posts.values())

        posts = [CommunityPost.model_validate(d) for d in raw_docs if not d.get("is_deleted")]
        posts.sort(key=lambda p: p.created_at, reverse=True)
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
                        pid: _store_votes[_vote_doc_id(pid, active_uid)]
                        for pid in post_ids
                        if _vote_doc_id(pid, active_uid) in _store_votes
                    }
                    bookmarks_set = set(_store_bookmarks.get(active_uid, []))
            else:
                votes_map = {
                    pid: _store_votes[_vote_doc_id(pid, active_uid)]
                    for pid in post_ids
                    if _vote_doc_id(pid, active_uid) in _store_votes
                }
                bookmarks_set = set(_store_bookmarks.get(active_uid, []))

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
        await _ensure_loaded("posts")
        await _ensure_loaded("votes")
        await _ensure_loaded("bookmarks")

        data: dict[str, Any] | None = None
        db = self._client()
        if db is not None:
            try:
                data = await asyncio.to_thread(self._get_post_sync, db, post_id)
                if data is not None:
                    _store_posts[post_id] = data
            except Exception as exc:
                log.warning("community_repo.get_post_fallback", error=str(exc))
        if data is None:
            data = _store_posts.get(post_id)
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
                uv = _store_votes.get(_vote_doc_id(post_id, user_id), 0)
                bm = post_id in set(_store_bookmarks.get(user_id, []))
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
        await _ensure_loaded("posts")
        deleted = False
        cached = _store_posts.get(post_id)
        if cached is not None and not cached.get("is_deleted"):
            updated = dict(cached)
            updated["is_deleted"] = True
            _store_posts[post_id] = updated
            deleted = True

        db = self._client()
        if db is not None:
            try:
                deleted = (
                    await asyncio.to_thread(self._soft_delete_post_sync, db, post_id) or deleted
                )
            except Exception as exc:
                log.warning("community_repo.soft_delete_fallback", error=str(exc))

        if deleted:
            await _persist_domain("posts")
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
        await _ensure_loaded("posts")
        await _ensure_loaded("votes")

        db = self._client()
        if db is not None:
            try:
                res = await asyncio.to_thread(self._set_vote_sync, db, post_id, user_id, new_value)
                if res is not None:
                    key = _vote_doc_id(post_id, user_id)
                    if new_value == 0:
                        _store_votes.pop(key, None)
                    else:
                        _store_votes[key] = new_value
                    if post_id in _store_posts:
                        updated = dict(_store_posts[post_id])
                        updated.update(
                            {
                                "upvotes": res.upvotes,
                                "downvotes": res.downvotes,
                                "net_score": res.net_score,
                            }
                        )
                        _store_posts[post_id] = updated
                    await _persist_domain("votes")
                    await _persist_domain("posts")
                return res
            except Exception as exc:
                log.warning("community_repo.set_vote_fallback", error=str(exc))

        with _get_lock("votes"):
            post_data = _store_posts.get(post_id)
            if post_data is None or post_data.get("is_deleted"):
                return None

            key = _vote_doc_id(post_id, user_id)
            old_value = _store_votes.get(key, 0)
            delta_up = (1 if new_value == 1 else 0) - (1 if old_value == 1 else 0)
            delta_down = (1 if new_value == -1 else 0) - (1 if old_value == -1 else 0)

            upvotes = max(0, int(post_data.get("upvotes") or 0) + delta_up)
            downvotes = max(0, int(post_data.get("downvotes") or 0) + delta_down)
            net_score = upvotes - downvotes

            if new_value == 0:
                _store_votes.pop(key, None)
            else:
                _store_votes[key] = new_value

            updated = dict(post_data)
            updated.update({"upvotes": upvotes, "downvotes": downvotes, "net_score": net_score})
            _store_posts[post_id] = updated

        await _persist_domain("votes")
        await _persist_domain("posts")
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
        await _ensure_loaded("bookmarks")
        bm_list = list(_store_bookmarks.get(user_id, []))
        if post_id in bm_list:
            bm_list = [p for p in bm_list if p != post_id]
            is_bm = False
        else:
            bm_list.append(post_id)
            is_bm = True
        _store_bookmarks[user_id] = bm_list

        db = self._client()
        if db is not None:
            try:
                is_bm = await asyncio.to_thread(self._toggle_bookmark_sync, db, post_id, user_id)
                cur = list(_store_bookmarks.get(user_id, []))
                if is_bm and post_id not in cur:
                    cur.append(post_id)
                elif not is_bm and post_id in cur:
                    cur = [p for p in cur if p != post_id]
                _store_bookmarks[user_id] = cur
            except Exception as exc:
                log.warning("community_repo.toggle_bookmark_fallback", error=str(exc))

        await _persist_domain("bookmarks")
        return BookmarkResponse(post_id=post_id, is_bookmarked=is_bm)

    def _increment_fork_sync(self, db: FirestoreClient, post_id: str) -> None:
        db.collection("community_posts").document(post_id).update(
            {"artifact.fork_count": Increment(1)}
        )

    async def increment_artifact_fork_count(self, post_id: str) -> None:
        await _ensure_loaded("posts")
        cached = _store_posts.get(post_id)
        if cached and isinstance(cached.get("artifact"), dict):
            updated = dict(cached)
            art = dict(updated["artifact"])
            art["fork_count"] = int(art.get("fork_count") or 0) + 1
            updated["artifact"] = art
            _store_posts[post_id] = updated
            await _persist_domain("posts")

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
        await _ensure_loaded("comments")
        db = self._client()
        if db is not None:
            try:
                raw = await asyncio.to_thread(self._list_comments_sync, db, post_id, limit)
                _store_comments[post_id] = raw
                await _persist_domain("comments")
                return [Comment.model_validate(d) for d in raw]
            except Exception as exc:
                log.warning("community_repo.list_comments_fallback", error=str(exc))
        raw = _store_comments.get(post_id, [])
        items = [Comment.model_validate(d) for d in raw]
        items.sort(key=lambda c: c.created_at)
        return items[:limit]

    def _add_comment_sync(self, db: FirestoreClient, comment_data: dict[str, Any]) -> None:
        post_ref = db.collection("community_posts").document(comment_data["post_id"])
        post_ref.collection("comments").document(comment_data["id"]).set(comment_data)
        post_ref.update({"comments_count": Increment(1)})

    async def add_comment(self, comment: Comment) -> Comment:
        await _ensure_loaded("comments")
        await _ensure_loaded("posts")

        payload = comment.model_dump(mode="json")
        existing_comments = list(_store_comments.get(comment.post_id, []))
        existing_comments.append(payload)
        _store_comments[comment.post_id] = existing_comments

        cached_post = _store_posts.get(comment.post_id)
        if cached_post is not None:
            updated_post = dict(cached_post)
            updated_post["comments_count"] = int(updated_post.get("comments_count") or 0) + 1
            _store_posts[comment.post_id] = updated_post

        await _persist_domain("comments")
        if cached_post is not None:
            await _persist_domain("posts")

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
        await _ensure_loaded("friendships")
        payload = {
            "pair_id": pair_id,
            "users": sorted(users),
            "requester_id": requester_id,
            "addressee_id": addressee_id,
            "status": status,
            "updated_at": datetime.now(UTC).isoformat(),
        }
        _store_friendships[pair_id] = payload
        await _persist_domain("friendships")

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
        await _ensure_loaded("friendships")
        cached = _store_friendships.get(pair_id)
        if cached is not None:
            return dict(cached)
        db = self._client()
        if db is not None:
            try:
                data = await asyncio.to_thread(self._get_friendship_sync, db, pair_id)
                if data is not None:
                    _store_friendships[pair_id] = data
                    await _persist_domain("friendships")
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
        await _ensure_loaded("friendships")
        db = self._client()
        if db is not None:
            try:
                items = await asyncio.to_thread(self._list_friendships_sync, db, user_id)
                for item in items:
                    if item.get("pair_id"):
                        _store_friendships[str(item["pair_id"])] = item
                await _persist_domain("friendships")
                return items
            except Exception as exc:
                log.warning("community_repo.list_friendships_fallback", error=str(exc))
        return [dict(d) for d in _store_friendships.values() if user_id in (d.get("users") or [])]

    def _delete_friendship_sync(self, db: FirestoreClient, pair_id: str) -> bool:
        ref = db.collection("community_friendships").document(pair_id)
        snap = ref.get()
        if not snap.exists:
            return False
        ref.delete()
        return True

    async def delete_friendship(self, pair_id: str) -> bool:
        await _ensure_loaded("friendships")
        existed = _store_friendships.pop(pair_id, None) is not None
        db = self._client()
        if db is not None:
            try:
                existed = (
                    await asyncio.to_thread(self._delete_friendship_sync, db, pair_id) or existed
                )
            except Exception as exc:
                log.warning("community_repo.delete_friendship_fallback", error=str(exc))
        if existed:
            await _persist_domain("friendships")
        return existed

    # ------- Reports & Stats -------

    def _create_report_sync(self, db: FirestoreClient, data: dict[str, Any]) -> None:
        db.collection("community_reports").document(data["id"]).set(data)

    async def create_report(self, post_id: str, reporter_id: str, reason: str) -> str:
        await _ensure_loaded("reports")
        report_id = f"rep_{uuid4().hex[:12]}"
        payload = {
            "id": report_id,
            "post_id": post_id,
            "reporter_id": reporter_id,
            "reason": reason.strip(),
            "status": "open",
            "created_at": datetime.now(UTC).isoformat(),
        }
        _store_reports[report_id] = payload
        await _persist_domain("reports")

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

        await _ensure_loaded("profiles")
        await _ensure_loaded("posts")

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

        scholars_count = len(_store_profiles)
        posts_count = sum(1 for p in _store_posts.values() if not p.get("is_deleted"))
        _stats_cache["counts"] = {"total_scholars": scholars_count, "total_posts": posts_count}
        return scholars_count, posts_count

    # ------- Community Chat -------

    def _list_chat_sync(
        self, db: FirestoreClient, channel_id: str, limit: int
    ) -> list[dict[str, Any]]:
        query = (
            db.collection("community_chat")
            .document(channel_id)
            .collection("messages")
            .order_by("created_at", direction=Query.DESCENDING)
            .limit(limit)
        )
        rows = [d.to_dict() or {} for d in query.stream() if d.exists]
        rows.reverse()
        return rows

    async def list_chat_messages(
        self, channel_id: str, limit: int = 50
    ) -> list[CommunityChatMessage]:
        await _ensure_loaded("chat")
        db = self._client()
        if db is not None:
            try:
                raw = await asyncio.to_thread(self._list_chat_sync, db, channel_id, limit)
                _store_chat[channel_id] = raw[-MAX_CHAT_MESSAGES_PER_CHANNEL:]
                await _persist_domain("chat")
                return [CommunityChatMessage.model_validate(d) for d in raw]
            except Exception as exc:
                log.warning("community_repo.list_chat_fallback", error=str(exc))
        raw = _store_chat.get(channel_id, [])
        items = [CommunityChatMessage.model_validate(d) for d in raw]
        items.sort(key=lambda m: m.created_at)
        return items[-limit:]

    async def get_chat_message(
        self, channel_id: str, message_id: str
    ) -> CommunityChatMessage | None:
        await _ensure_loaded("chat")
        for item in _store_chat.get(channel_id, []):
            if str(item.get("id")) == message_id:
                return CommunityChatMessage.model_validate(item)
        db = self._client()
        if db is not None:
            try:
                snap = await asyncio.to_thread(
                    lambda: (
                        db.collection("community_chat")
                        .document(channel_id)
                        .collection("messages")
                        .document(message_id)
                        .get()
                    )
                )
                if snap.exists:
                    return CommunityChatMessage.model_validate(snap.to_dict() or {})
            except Exception as exc:
                log.warning("community_repo.get_chat_fallback", error=str(exc))
        return None

    async def add_chat_message(self, message: CommunityChatMessage) -> CommunityChatMessage:
        await _ensure_loaded("chat")
        payload = message.model_dump(mode="json")
        with _get_lock("community:chat"):
            existing = list(_store_chat.get(message.channel_id, []))
            existing.append(payload)
            _store_chat[message.channel_id] = existing[-MAX_CHAT_MESSAGES_PER_CHANNEL:]
        await _persist_domain("chat")

        db = self._client()
        if db is not None:
            try:
                await asyncio.to_thread(
                    lambda: (
                        db.collection("community_chat")
                        .document(message.channel_id)
                        .collection("messages")
                        .document(message.id)
                        .set(payload)
                    )
                )
            except Exception as exc:
                log.warning("community_repo.add_chat_fallback", error=str(exc))
        return message

    async def delete_chat_message(self, channel_id: str, message_id: str) -> bool:
        await _ensure_loaded("chat")
        removed = False
        with _get_lock("community:chat"):
            existing = _store_chat.get(channel_id, [])
            filtered = [m for m in existing if str(m.get("id")) != message_id]
            if len(filtered) != len(existing):
                _store_chat[channel_id] = filtered
                removed = True
        if removed:
            await _persist_domain("chat")

        db = self._client()
        if db is not None:
            try:
                await asyncio.to_thread(
                    lambda: (
                        db.collection("community_chat")
                        .document(channel_id)
                        .collection("messages")
                        .document(message_id)
                        .delete()
                    )
                )
                removed = True
            except Exception as exc:
                log.warning("community_repo.delete_chat_fallback", error=str(exc))
        return removed
