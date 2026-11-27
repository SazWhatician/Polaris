from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.core.deps import AdminUser
from app.repositories.user_repo import UserRecord, UserRepository

router = APIRouter(prefix="/api/admin", tags=["admin"])


class AdminUserItem(BaseModel):
    uid: str
    email: str | None = None
    display_name: str | None = None
    username: str | None = None
    photo_url: str | None = None
    role: str = "student"
    is_banned: bool = False
    banned_reason: str | None = None
    banned_at: str | None = None
    created_at: str = ""
    last_login_at: str = ""


class AdminUsersResponse(BaseModel):
    items: list[AdminUserItem]
    total: int
    active_count: int
    banned_count: int


class BanUserRequest(BaseModel):
    reason: str | None = Field(default=None, max_length=300)


def _to_item(rec: UserRecord) -> AdminUserItem:
    return AdminUserItem(
        uid=rec.uid,
        email=rec.email,
        display_name=rec.display_name,
        username=rec.username,
        photo_url=rec.photo_url,
        role=rec.role,
        is_banned=rec.is_banned,
        banned_reason=rec.banned_reason,
        banned_at=rec.banned_at,
        created_at=rec.created_at,
        last_login_at=rec.last_login_at,
    )


@router.get("/users", response_model=AdminUsersResponse)
async def list_users(
    _admin: AdminUser,
    q: str = Query(default="", max_length=120),
    status_filter: str = Query(default="all", alias="status"),
) -> AdminUsersResponse:
    repo = UserRepository()
    all_users = await repo.list_users()
    filtered = await repo.list_users(query=q, status_filter=status_filter)
    banned_count = sum(1 for u in all_users if u.is_banned)
    return AdminUsersResponse(
        items=[_to_item(u) for u in filtered],
        total=len(all_users),
        active_count=len(all_users) - banned_count,
        banned_count=banned_count,
    )


@router.post("/users/{uid}/ban", response_model=AdminUserItem)
async def ban_user(uid: str, body: BanUserRequest, admin: AdminUser) -> AdminUserItem:
    if uid == admin.uid:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Cannot ban your own admin account")
    repo = UserRepository()
    updated = await repo.set_ban(uid, is_banned=True, reason=body.reason)
    if updated is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found")
    return _to_item(updated)


@router.post("/users/{uid}/unban", response_model=AdminUserItem)
async def unban_user(uid: str, _admin: AdminUser) -> AdminUserItem:
    repo = UserRepository()
    updated = await repo.set_ban(uid, is_banned=False)
    if updated is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="User not found")
    return _to_item(updated)
