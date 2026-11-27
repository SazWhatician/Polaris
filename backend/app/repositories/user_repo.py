"""User directory, community handle, password auth, and ban repository."""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import re
import secrets
from datetime import UTC, datetime
from typing import Any

from pydantic import BaseModel

from app.core.logging import get_logger
from app.core.supabase import get_supabase_client

log = get_logger(__name__)

_USERNAME_RE = re.compile(r"^[a-z0-9_]{3,24}$")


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


class UserRepository:
    def _table(self) -> Any:
        sb = get_supabase_client()
        if sb is None:
            return None
        try:
            return sb.table("user_profiles")
        except Exception:
            return None

    async def get(self, uid: str) -> UserRecord | None:
        if uid in _mem_users:
            return _mem_users[uid]
        tbl = self._table()
        if tbl is not None:
            try:
                res = await asyncio.to_thread(lambda: tbl.select("*").eq("id", uid).execute())
                if res.data:
                    rec = _from_row(res.data[0])
                    _mem_users[rec.uid] = rec
                    return rec
            except Exception as exc:
                log.warning("user_repo.get_fallback", error=str(exc))
        return None

    async def get_by_email(self, email: str) -> UserRecord | None:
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
                    _mem_users[rec.uid] = rec
                    return rec
            except Exception:
                pass
        return None

    async def get_by_username(self, username: str) -> UserRecord | None:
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
                    _mem_users[rec.uid] = rec
                    return rec
            except Exception:
                pass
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
        rec = UserRecord(
            uid=uid,
            email=(email.strip().lower() if email else (existing.email if existing else None)),
            display_name=display_name or (existing.display_name if existing else None),
            username=username or (existing.username if existing else None),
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
        tbl = self._table()
        if tbl is not None:
            try:
                res = await asyncio.to_thread(
                    lambda: tbl.select("*").order("last_login_at", desc=True).limit(limit).execute()
                )
                for row in res.data or []:
                    rec = _from_row(row)
                    _mem_users[rec.uid] = rec
            except Exception as exc:
                log.warning("user_repo.list_fallback", error=str(exc))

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
        tbl = self._table()
        if tbl is None:
            return
        full_row = {
            "id": rec.uid,
            "email": rec.email,
            "display_name": rec.display_name,
            "username": rec.username,
            "photo_url": rec.photo_url,
            "role": rec.role,
            "is_banned": rec.is_banned,
            "banned_reason": rec.banned_reason,
            "banned_at": rec.banned_at,
            "created_at": rec.created_at,
            "last_login_at": rec.last_login_at,
        }
        try:
            await asyncio.to_thread(lambda: tbl.upsert(full_row, on_conflict="id").execute())
        except Exception:
            # Older schemas without username/ban columns still keep core identity synced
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
        role=row.get("role") or "student",
        is_banned=bool(row.get("is_banned", False)),
        banned_reason=row.get("banned_reason"),
        banned_at=row.get("banned_at"),
        created_at=str(row.get("created_at") or ""),
        last_login_at=str(row.get("last_login_at") or ""),
    )
