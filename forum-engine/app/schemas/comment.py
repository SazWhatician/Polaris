from __future__ import annotations

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator

CommentSort = Literal["best", "new", "top"]


class CommentCreateRequest(BaseModel):
    body_markdown: str = Field(min_length=1, max_length=10000)
    parent_id: UUID | None = None

    @field_validator("body_markdown")
    @classmethod
    def strip_null_bytes(cls, v: str) -> str:
        cleaned = v.replace("\x00", "")
        if not cleaned.strip():
            raise ValueError("Comment body cannot be blank")
        return cleaned


class CommentUpdateRequest(BaseModel):
    body_markdown: str = Field(min_length=1, max_length=10000)

    @field_validator("body_markdown")
    @classmethod
    def strip_null_bytes(cls, v: str) -> str:
        cleaned = v.replace("\x00", "")
        if not cleaned.strip():
            raise ValueError("Comment body cannot be blank")
        return cleaned
