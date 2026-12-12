from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

PostType = Literal["text", "link", "media"]


class PostAuthor(BaseModel):
    id: UUID
    username: str


class PostCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    post_type: PostType = "text"
    body_markdown: str | None = Field(default=None, max_length=40000)
    link_url: str | None = Field(default=None, max_length=2048)
    media_metadata: dict[str, Any] | None = None
    is_nsfw: bool = False

    @field_validator("body_markdown")
    @classmethod
    def strip_null_bytes(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return v.replace("\x00", "")

    @field_validator("link_url")
    @classmethod
    def validate_link_url(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned.startswith(("http://", "https://")):
            raise ValueError("link_url must start with http:// or https://")
        return cleaned

    @model_validator(mode="after")
    def check_payload(self) -> PostCreateRequest:
        if self.post_type == "link" and not self.link_url:
            raise ValueError("link_url is required when post_type is 'link'")
        if self.post_type == "media" and not self.media_metadata:
            raise ValueError("media_metadata is required when post_type is 'media'")
        return self


class PostUpdateRequest(BaseModel):
    body_markdown: str = Field(max_length=40000)

    @field_validator("body_markdown")
    @classmethod
    def strip_null_bytes(cls, v: str) -> str:
        return v.replace("\x00", "")


class VoteRequest(BaseModel):
    value: Literal[-1, 0, 1]


class VoteResponse(BaseModel):
    post_id: str | None = None
    comment_id: str | None = None
    score: int
    upvotes: int
    downvotes: int
    viewer_vote: int


class PostResponse(BaseModel):
    id: UUID
    community_id: UUID
    community_slug: str
    author: PostAuthor | None = None
    title: str
    post_type: str
    body_markdown: str | None = None
    link_url: str | None = None
    media_metadata: dict[str, Any] | None = None
    upvotes: int
    downvotes: int
    score: int
    viewer_vote: int = 0
    comment_count: int
    hot_score: float
    is_pinned: bool
    is_locked: bool
    is_nsfw: bool
    is_deleted: bool = False
    created_at: datetime
    updated_at: datetime
