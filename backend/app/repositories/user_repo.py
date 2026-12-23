"""User directory, community handle, password auth, and ban repository."""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import os
import re
import secrets
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from pydantic import BaseModel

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
from app.core.supabase import get_supabase_client

log = get_logger(__name__)

_USERNAME_RE = re.compile(r"^[a-z0-9_]{3,24}$")
_USERS_REMOTE_PATH = "_system/users.json"


class UserRecord(BaseModel):
    uid: str
    email: str | None = None
    display_name: str | None = None
    username: str | None = None
    photo_url: str | None = None
    password_hash: str | None = None
    role: str = "student"
    is_banned: bool = False
    banned_reason: str | None = None
    banned_at: str | None = None
    created_at: str = ""
    last_login_at: str = ""


_mem_users: dict[str, UserRecord] = {}
_disk_loaded: bool = False
_remote_loaded: bool = False
_dirty: bool = False


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
    return f"pbkdf2_sha256${salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str | None) -> bool:
    if not stored_hash or not stored_hash.startswith("pbkdf2_sha256$"):
        return False
    try:
        _, salt, expected_hex = stored_hash.split("$", 2)
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120_000)
        return hmac.compare_digest(dk.hex(), expected_hex)
    except Exception:
        return False


def normalize_username(raw: str) -> str:
    cleaned = raw.strip().lstrip("@").lower()
    if not _USERNAME_RE.match(cleaned):
        raise ValueError(
            "Username must be 3-24 characters using lowercase letters, numbers, or underscores."
        )
    return cleaned


def _is_persistence_enabled() -> bool:
    return _store_persistence_enabled()


def _disk_registry_path() -> Path | None:
    """Return a durable local JSON path outside unit tests."""
    if not _is_persistence_enabled():
        return None
    return _store_disk_path("_polaris_users.json")


def _supabase_bucket() -> Any:
    if not _is_persistence_enabled():
        return None
    return _store_supabase_bucket()


def clear_user_caches() -> None:
    global _disk_loaded, _remote_loaded, _dirty
    _mem_users.clear()
    _disk_loaded = False
    _remote_loaded = False
    _dirty = False


def _apply_users_snapshot(raw: Any, *, merge_dirty: bool = False) -> None:
    if not isinstance(raw, dict):
        return
    for uid, payload in raw.items():
        if not isinstance(payload, dict):
            continue
        try:
            loaded = UserRecord.model_validate(payload)
        except Exception:
            continue
        existing = _mem_users.get(uid)
        if existing is None:
            _mem_users[uid] = loaded
        elif merge_dirty:
            _mem_users[uid] = _merge_record(existing, loaded)
        else:
            _mem_users[uid] = _merge_record(loaded, existing)


def _ensure_users_loaded_sync() -> None:
    global _disk_loaded, _remote_loaded, _dirty
    if not _is_persistence_enabled() or _remote_loaded:
        return
    with _get_lock("users"):
        if _remote_loaded:
            return
        raw, remote_ok = read_snapshot_sync(
            remote_path=_USERS_REMOTE_PATH,
            local_path=_disk_registry_path(),
            bucket=_supabase_bucket(),
            log_key="user_repo",
        )
        if remote_ok:
            was_dirty = _dirty
            if raw is not None:
                _apply_users_snapshot(raw, merge_dirty=was_dirty)
            _remote_loaded = True
            _disk_loaded = True
            if was_dirty:
                snapshot = {uid: rec.model_dump(mode="json") for uid, rec in _mem_users.items()}
                if write_snapshot_sync(
                    remote_path=_USERS_REMOTE_PATH,
                    local_path=_disk_registry_path(),
                    payload=snapshot,
                    bucket=_supabase_bucket(),
                    allow_remote=True,
                    log_key="user_repo",
                ):
                    _dirty = False
        elif not _disk_loaded:
            if raw is not None:
                _apply_users_snapshot(raw)
            _disk_loaded = True


async def _ensure_users_loaded() -> None:
    if not _is_persistence_enabled() or _remote_loaded:
        return
    await asyncio.to_thread(_ensure_users_loaded_sync)


def _save_snapshot_sync() -> None:
    global _dirty
    if not _is_persistence_enabled():
        return
    with _get_lock("users"):
        snapshot = {uid: rec.model_dump(mode="json") for uid, rec in _mem_users.items()}
        ok = write_snapshot_sync(
            remote_path=_USERS_REMOTE_PATH,
            local_path=_disk_registry_path(),
            payload=snapshot,
            bucket=_supabase_bucket(),
            allow_remote=_remote_loaded,
            log_key="user_repo",
        )
        _dirty = not (ok and _remote_loaded)


def _merge_record(primary: UserRecord, secondary: UserRecord | None) -> UserRecord:
    """Preserve username/password_hash/ban fields if Supabase omitted unmigrated columns."""
    if secondary is None:
        return primary
    return primary.model_copy(
        update={
            "username": primary.username or secondary.username,
            "password_hash": primary.password_hash or secondary.password_hash,
            "display_name": primary.display_name or secondary.display_name,
            "photo_url": primary.photo_url
            if primary.photo_url is not None
            else secondary.photo_url,
            "is_banned": primary.is_banned or secondary.is_banned,
            "banned_reason": primary.banned_reason or secondary.banned_reason,
            "banned_at": primary.banned_at or secondary.banned_at,
        }
    )


class UserRepository:
    def _table(self) -> Any:
        sb = get_supabase_client()
        if sb is None:
            return None
        try:
            return sb.table("user_profiles")
        except Exception:
            return None

    def _firestore(self) -> Any:
        if os.environ.get("PYTEST_CURRENT_TEST"):
            return None
        return get_firestore()

    async def get(self, uid: str) -> UserRecord | None:
        await _ensure_users_loaded()
        cached = _mem_users.get(uid)
        if cached is not None:
            return cached

        tbl = self._table()
        if tbl is not None:
            try:
                res = await asyncio.to_thread(lambda: tbl.select("*").eq("id", uid).execute())
                if res.data:
                    rec = _from_row(res.data[0])
                    if not rec.username or not rec.password_hash:
                        fs_rec = await self._get_firestore_user(uid)
                        rec = _merge_record(rec, fs_rec)
                    _mem_users[rec.uid] = _merge_record(rec, _mem_users.get(rec.uid))
                    await asyncio.to_thread(_save_snapshot_sync)
                    return _mem_users[rec.uid]
            except Exception as exc:
                log.warning("user_repo.get_fallback", error=str(exc))

        fs_rec = await self._get_firestore_user(uid)
        if fs_rec is not None:
            _mem_users[fs_rec.uid] = _merge_record(fs_rec, _mem_users.get(fs_rec.uid))
            await asyncio.to_thread(_save_snapshot_sync)
            return _mem_users[fs_rec.uid]
        return None

    async def get_by_email(self, email: str) -> UserRecord | None:
        await _ensure_users_loaded()
        target = email.strip().lower()
        for rec in _mem_users.values():
            if rec.email and rec.email.lower() == target:
                return rec

        tbl = self._table()
        if tbl is not None:
            try:
                res = await asyncio.to_thread(lambda: tbl.select("*").eq("email", target).execute())
                if res.data:
                    rec = _from_row(res.data[0])
                    if not rec.username or not rec.password_hash:
                        fs_rec = await self._get_firestore_user(rec.uid)
                        rec = _merge_record(rec, fs_rec)
                    _mem_users[rec.uid] = _merge_record(rec, _mem_users.get(rec.uid))
                    await asyncio.to_thread(_save_snapshot_sync)
                    return _mem_users[rec.uid]
            except Exception as exc:
                log.warning("user_repo.get_by_email_fallback", error=str(exc))

        db = self._firestore()
        if db is not None:
            try:
                docs = await asyncio.to_thread(
                    lambda: list(
                        db.collection("polaris_users")
                        .where("email", "==", target)
                        .limit(1)
                        .stream()
                    )
                )
                if docs and docs[0].exists:
                    rec = UserRecord.model_validate(docs[0].to_dict())
                    _mem_users[rec.uid] = _merge_record(rec, _mem_users.get(rec.uid))
                    await asyncio.to_thread(_save_snapshot_sync)
                    return _mem_users[rec.uid]
            except Exception as exc:
                log.warning("user_repo.firestore_email_fallback", error=str(exc))
        return None

    async def get_by_username(self, username: str) -> UserRecord | None:
        await _ensure_users_loaded()
        clean = username.strip().lstrip("@").lower()
        for rec in _mem_users.values():
            if rec.username and rec.username.lstrip("@").lower() == clean:
                return rec

        tbl = self._table()
        if tbl is not None:
            try:
                res = await asyncio.to_thread(
                    lambda: tbl.select("*").eq("username", clean).execute()
                )
                if res.data:
                    rec = _from_row(res.data[0])
                    _mem_users[rec.uid] = _merge_record(rec, _mem_users.get(rec.uid))
                    await asyncio.to_thread(_save_snapshot_sync)
                    return _mem_users[rec.uid]
            except Exception as exc:
                log.warning("user_repo.get_by_username_fallback", error=str(exc))

        db = self._firestore()
        if db is not None:
            try:
                docs = await asyncio.to_thread(
                    lambda: list(
                        db.collection("polaris_users")
                        .where("username", "==", clean)
                        .limit(1)
                        .stream()
                    )
                )
                if docs and docs[0].exists:
                    rec = UserRecord.model_validate(docs[0].to_dict())
                    _mem_users[rec.uid] = _merge_record(rec, _mem_users.get(rec.uid))
                    await asyncio.to_thread(_save_snapshot_sync)
                    return _mem_users[rec.uid]
            except Exception as exc:
                log.warning("user_repo.firestore_username_fallback", error=str(exc))
        return None

    async def _get_firestore_user(self, uid: str) -> UserRecord | None:
        db = self._firestore()
        if db is None:
            return None
        try:
            snap = await asyncio.to_thread(
                lambda: db.collection("polaris_users").document(uid).get()
            )
            if snap.exists:
                return UserRecord.model_validate(snap.to_dict())
            # Also recover username if user previously saved a CommunityProfile
            comm_snap = await asyncio.to_thread(
                lambda: db.collection("community_profiles").document(uid).get()
            )
            if comm_snap.exists:
                data = comm_snap.to_dict() or {}
                if data.get("username"):
                    return UserRecord(
                        uid=uid,
                        display_name=data.get("display_name"),
                        username=str(data["username"]).lstrip("@").lower(),
                        photo_url=data.get("avatar_url"),
                    )
        except Exception as exc:
            log.warning("user_repo.firestore_get_fallback", error=str(exc))
        return None

    async def upsert_user(
        self,
        *,
        uid: str,
        email: str | None = None,
        display_name: str | None = None,
        photo_url: str | None = None,
        role: str | None = None,
        username: str | None = None,
        password_hash: str | None = None,
    ) -> UserRecord:
        existing = await self.get(uid)
        now_iso = datetime.now(UTC).isoformat()
        clean_username = (
            username.strip().lstrip("@").lower()
            if username and username.strip()
            else (existing.username if existing else None)
        )
        rec = UserRecord(
            uid=uid,
            email=(email.strip().lower() if email else (existing.email if existing else None)),
            display_name=display_name or (existing.display_name if existing else None),
            username=clean_username,
            photo_url=photo_url
            if photo_url is not None
            else (existing.photo_url if existing else None),
            password_hash=password_hash or (existing.password_hash if existing else None),
            role=role or (existing.role if existing else "student"),
            is_banned=existing.is_banned if existing else False,
            banned_reason=existing.banned_reason if existing else None,
            banned_at=existing.banned_at if existing else None,
            created_at=(existing.created_at if existing and existing.created_at else now_iso),
            last_login_at=now_iso,
        )
        _mem_users[uid] = rec
        await self._sync_row(rec)
        return rec

    async def set_username(self, uid: str, raw_username: str) -> UserRecord | None:
        clean = normalize_username(raw_username)
        owner = await self.get_by_username(clean)
        if owner is not None and owner.uid != uid:
            raise ValueError(f"Username @{clean} is already taken.")
        rec = await self.get(uid)
        if rec is None:
            return None
        updated = rec.model_copy(
            update={"username": clean, "last_login_at": datetime.now(UTC).isoformat()}
        )
        _mem_users[uid] = updated
        await self._sync_row(updated)
        return updated

    async def list_users(
        self, *, query: str = "", status_filter: str = "all", limit: int = 200
    ) -> list[UserRecord]:
        await _ensure_users_loaded()
        tbl = self._table()
        if tbl is not None:
            try:
                res = await asyncio.to_thread(
                    lambda: tbl.select("*").order("last_login_at", desc=True).limit(limit).execute()
                )
                for row in res.data or []:
                    rec = _from_row(row)
                    _mem_users[rec.uid] = _merge_record(rec, _mem_users.get(rec.uid))
            except Exception as exc:
                log.warning("user_repo.list_fallback", error=str(exc))

        db = self._firestore()
        if db is not None:
            try:
                docs = await asyncio.to_thread(
                    lambda: list(db.collection("polaris_users").limit(limit).stream())
                )
                for doc in docs:
                    if doc.exists:
                        rec = UserRecord.model_validate(doc.to_dict() or {})
                        _mem_users[rec.uid] = _merge_record(rec, _mem_users.get(rec.uid))
            except Exception as exc:
                log.warning("user_repo.firestore_list_fallback", error=str(exc))

        items = list(_mem_users.values())
        q = query.strip().lower()
        if q:
            items = [
                u
                for u in items
                if q in (u.email or "").lower()
                or q in (u.display_name or "").lower()
                or q in (u.username or "").lower()
                or q in u.uid.lower()
            ]
        if status_filter == "banned":
            items = [u for u in items if u.is_banned]
        elif status_filter == "active":
            items = [u for u in items if not u.is_banned]
        items.sort(key=lambda u: u.last_login_at or "", reverse=True)
        return items[:limit]

    async def set_ban(
        self, uid: str, *, is_banned: bool, reason: str | None = None
    ) -> UserRecord | None:
        rec = await self.get(uid)
        if rec is None:
            return None
        updated = rec.model_copy(
            update={
                "is_banned": is_banned,
                "banned_reason": (reason.strip() if reason else None) if is_banned else None,
                "banned_at": datetime.now(UTC).isoformat() if is_banned else None,
            }
        )
        _mem_users[uid] = updated
        await self._sync_row(updated)
        return updated

    async def _sync_row(self, rec: UserRecord) -> None:
        await asyncio.to_thread(_save_snapshot_sync)

        db = self._firestore()
        if db is not None:
            try:
                await asyncio.to_thread(
                    lambda: (
                        db.collection("polaris_users")
                        .document(rec.uid)
                        .set(rec.model_dump(mode="json"), merge=True)
                    )
                )
            except Exception as exc:
                log.warning("user_repo.firestore_sync_fallback", error=str(exc))

        tbl = self._table()
        if tbl is None:
            return

        full_row = {
            "id": rec.uid,
            "email": rec.email,
            "display_name": rec.display_name,
            "username": rec.username,
            "photo_url": rec.photo_url,
            "password_hash": rec.password_hash,
            "role": rec.role,
            "is_banned": rec.is_banned,
            "banned_reason": rec.banned_reason,
            "banned_at": rec.banned_at,
            "created_at": rec.created_at,
            "last_login_at": rec.last_login_at,
        }
        try:
            await asyncio.to_thread(lambda: tbl.upsert(full_row, on_conflict="id").execute())
            return
        except Exception as exc:
            log.warning("user_repo.sync_full_row_failed", error=str(exc))

        # Preserve username & ban columns even if Postgres table lacks password_hash
        without_password_row = {k: v for k, v in full_row.items() if k != "password_hash"}
        try:
            await asyncio.to_thread(
                lambda: tbl.upsert(without_password_row, on_conflict="id").execute()
            )
            return
        except Exception as exc:
            log.warning("user_repo.sync_no_password_failed", error=str(exc))

        # Minimal fallback for unmigrated schemas
        base_row = {
            "id": rec.uid,
            "email": rec.email,
            "display_name": rec.display_name,
            "photo_url": rec.photo_url,
            "role": rec.role,
            "created_at": rec.created_at,
            "last_login_at": rec.last_login_at,
        }
        try:
            await asyncio.to_thread(lambda: tbl.upsert(base_row, on_conflict="id").execute())
        except Exception as exc:
            log.warning("user_repo.sync_fallback", error=str(exc))


def _from_row(row: dict[str, Any]) -> UserRecord:
    return UserRecord(
        uid=str(row["id"]),
        email=row.get("email"),
        display_name=row.get("display_name"),
        username=row.get("username"),
        photo_url=row.get("photo_url"),
        password_hash=row.get("password_hash"),
        role=row.get("role") or "student",
        is_banned=bool(row.get("is_banned", False)),
        banned_reason=row.get("banned_reason"),
        banned_at=row.get("banned_at"),
        created_at=str(row.get("created_at") or ""),
        last_login_at=str(row.get("last_login_at") or ""),
    )
