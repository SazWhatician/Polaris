from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field

VisibilityType = Literal["public", "restricted", "private"]


class CommunityRule(BaseModel):
    title: str = Field(min_length=1, max_length=100)
    description: str = Field(default="", max_length=500)


class CommunityCreateRequest(BaseModel):
    slug: str = Field(pattern=r"^[a-zA-Z0-9_]{3,32}$")
    title: str = Field(min_length=2, max_length=100)
    description: str = Field(default="", max_length=2000)
    rules: list[CommunityRule] = Field(default_factory=list, max_length=20)
    visibility: VisibilityType = "public"


class CommunityUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=100)
    description: str | None = Field(default=None, max_length=2000)
    rules: list[CommunityRule] | None = Field(default=None, max_length=20)
    visibility: VisibilityType | None = None


class ViewerMembership(BaseModel):
    role: str
    is_banned: bool
    ban_expires_at: datetime | None = None
    joined_at: datetime


class CommunityResponse(BaseModel):
    id: UUID
    slug: str
    title: str
    description: str
    rules: list[dict[str, Any]]
    visibility: str
    member_count: int
    created_by: UUID
    created_at: datetime
    updated_at: datetime
    viewer_membership: ViewerMembership | None = None


class PresignUploadRequest(BaseModel):
    filename: str = Field(min_length=1, max_length=255)
    mime: str = Field(min_length=3, max_length=100)
    size_bytes: int = Field(gt=0)


class PresignUploadResponse(BaseModel):
    upload_url: str
    object_key: str
    expires_in: int
    content_type: str
