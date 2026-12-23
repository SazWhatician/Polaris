"""Per-user durable AI chat history repository (Postgres + Storage snapshot + disk)."""

from __future__ import annotations

import asyncio
import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field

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

MAX_SESSIONS_PER_USER = 50
MAX_MESSAGES_PER_SESSION = 200
_SAFE_ID_RE = re.compile(r"[^a-zA-Z0-9_.-]")


class ChatSessionRecord(BaseModel):
    id: str = Field(min_length=1, max_length=100)
    user_id: str
    title: str = Field(default="Untitled Chat", max_length=160)
    model: str | None = Field(default=None, max_length=100)
    document_ids: list[str] = Field(default_factory=list, max_length=50)
    messages: list[dict[str, Any]] = Field(
        default_factory=list, max_length=MAX_MESSAGES_PER_SESSION
    )
    citation_count: int = Field(default=0, ge=0)
    created_at: str = Field(default_factory=lambda: datetime.now(UTC).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(UTC).isoformat())


_store_sessions: dict[str, dict[str, dict[str, Any]]] = {}
_loaded_uids: set[str] = set()
_disk_loaded_uids: set[str] = set()
_dirty_uids: set[str] = set()


def _safe_key(raw: str) -> str:
    return _SAFE_ID_RE.sub("_", raw)[:100] or "user"


def _is_persistence_enabled() -> bool:
    return _store_persistence_enabled()


def _disk_path(uid: str) -> Path | None:
    if not _is_persistence_enabled():
        return None
    return _store_disk_path(f"_chats_{_safe_key(uid)}.json")


def _supabase_bucket() -> Any:
    if not _is_persistence_enabled():
        return None
    return _store_supabase_bucket()


def _remote_path(uid: str) -> str:
    return f"_chats/{_safe_key(uid)}.json"


def clear_chat_history_caches() -> None:
    _store_sessions.clear()
    _loaded_uids.clear()
    _disk_loaded_uids.clear()
    _dirty_uids.clear()


def _merge_sessions(uid: str, raw: Any, *, merge_dirty: bool = False) -> None:
    if not isinstance(raw, dict):
        return
    bucket = _store_sessions.setdefault(uid, {})
    for sid, payload in raw.items():
        if isinstance(payload, dict) and (not merge_dirty or str(sid) not in bucket):
            bucket[str(sid)] = payload


def _ensure_loaded_sync(uid: str) -> None:
    if not _is_persistence_enabled() or uid in _loaded_uids:
        return
    with _get_lock(f"chats:{uid}"):
        if uid in _loaded_uids:
            return
        raw, remote_ok = read_snapshot_sync(
            remote_path=_remote_path(uid),
            local_path=_disk_path(uid),
            bucket=_supabase_bucket(),
            log_key="chat_history_repo",
        )
        if remote_ok:
            was_dirty = uid in _dirty_uids
            if raw is not None:
                _merge_sessions(uid, raw, merge_dirty=was_dirty)
            _loaded_uids.add(uid)
            _disk_loaded_uids.add(uid)
            if was_dirty:
                if write_snapshot_sync(
                    remote_path=_remote_path(uid),
                    local_path=_disk_path(uid),
                    payload=dict(_store_sessions.get(uid, {})),
                    bucket=_supabase_bucket(),
                    allow_remote=True,
                    log_key="chat_history_repo",
                ):
                    _dirty_uids.discard(uid)
        elif uid not in _disk_loaded_uids:
            if raw is not None:
                _merge_sessions(uid, raw)
            _disk_loaded_uids.add(uid)


async def _ensure_loaded(uid: str) -> None:
    if not _is_persistence_enabled() or uid in _loaded_uids:
        return
    await asyncio.to_thread(_ensure_loaded_sync, uid)


async def _persist_user(uid: str) -> None:
    if not _is_persistence_enabled():
        return

    def _save() -> None:
        with _get_lock(f"chats:{uid}"):
            allow_remote = uid in _loaded_uids
            ok = write_snapshot_sync(
                remote_path=_remote_path(uid),
                local_path=_disk_path(uid),
                payload=dict(_store_sessions.get(uid, {})),
                bucket=_supabase_bucket(),
                allow_remote=allow_remote,
                log_key="chat_history_repo",
            )
            if ok and allow_remote:
                _dirty_uids.discard(uid)
            else:
                _dirty_uids.add(uid)

    await asyncio.to_thread(_save)


def _trim_user_sessions(user_map: dict[str, dict[str, Any]]) -> dict[str, dict[str, Any]]:
    if len(user_map) <= MAX_SESSIONS_PER_USER:
        return user_map
    ordered = sorted(
        user_map.items(),
        key=lambda kv: str(kv[1].get("updated_at") or ""),
        reverse=True,
    )
    return dict(ordered[:MAX_SESSIONS_PER_USER])


class ChatHistoryRepository:
    def _table(self) -> Any:
        sb = get_supabase_client()
        if sb is None:
            return None
        try:
            return sb.table("chat_sessions")
        except Exception:
            return None

    async def list_sessions(self, user_id: str) -> list[ChatSessionRecord]:
        await _ensure_loaded(user_id)
        user_map = _store_sessions.setdefault(user_id, {})

        tbl = self._table()
        if tbl is not None:
            try:
                res = await asyncio.to_thread(
                    lambda: (
                        tbl.select("*")
                        .eq("user_id", user_id)
                        .order("updated_at", desc=True)
                        .limit(MAX_SESSIONS_PER_USER)
                        .execute()
                    )
                )
                for row in res.data or []:
                    sid = str(row.get("id") or "")
                    if sid and sid not in user_map:
                        user_map[sid] = row
                if res.data:
                    await _persist_user(user_id)
            except Exception as exc:
                log.warning("chat_history_repo.list_fallback", error=str(exc))

        items: list[ChatSessionRecord] = []
        for payload in user_map.values():
            try:
                items.append(ChatSessionRecord.model_validate(payload))
            except Exception:
                continue
        items.sort(key=lambda s: s.updated_at or "", reverse=True)
        return items[:MAX_SESSIONS_PER_USER]

    async def upsert_session(self, record: ChatSessionRecord) -> ChatSessionRecord:
        await _ensure_loaded(record.user_id)
        payload = record.model_dump(mode="json")
        with _get_lock(f"chats:{record.user_id}"):
            user_map = _store_sessions.setdefault(record.user_id, {})
            user_map[record.id] = payload
            _store_sessions[record.user_id] = _trim_user_sessions(user_map)

        await _persist_user(record.user_id)

        tbl = self._table()
        if tbl is not None:
            try:
                await asyncio.to_thread(
                    lambda: tbl.upsert(payload, on_conflict="user_id,id").execute()
                )
            except Exception as exc:
                log.warning("chat_history_repo.upsert_fallback", error=str(exc))
        return record

    async def delete_session(self, user_id: str, session_id: str) -> bool:
        await _ensure_loaded(user_id)
        with _get_lock(f"chats:{user_id}"):
            user_map = _store_sessions.setdefault(user_id, {})
            removed = user_map.pop(session_id, None) is not None
        if removed:
            await _persist_user(user_id)

        tbl = self._table()
        if tbl is not None:
            try:
                await asyncio.to_thread(
                    lambda: tbl.delete().eq("user_id", user_id).eq("id", session_id).execute()
                )
                removed = True
            except Exception as exc:
                log.warning("chat_history_repo.delete_fallback", error=str(exc))
        return removed

    async def clear_sessions(self, user_id: str) -> None:
        await _ensure_loaded(user_id)
        with _get_lock(f"chats:{user_id}"):
            _store_sessions[user_id] = {}
        await _persist_user(user_id)

        tbl = self._table()
        if tbl is not None:
            try:
                await asyncio.to_thread(lambda: tbl.delete().eq("user_id", user_id).execute())
            except Exception as exc:
                log.warning("chat_history_repo.clear_fallback", error=str(exc))
