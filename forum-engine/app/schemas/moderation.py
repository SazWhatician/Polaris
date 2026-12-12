from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field

ReportTargetType = Literal["post", "comment"]
ModActionType = Literal[
    "remove_post",
    "restore_post",
    "lock_post",
    "unlock_post",
    "pin_post",
    "unpin_post",
    "remove_comment",
    "ban_user",
    "unban_user",
]


class ReportCreateRequest(BaseModel):
    community_slug: str = Field(min_length=3, max_length=32)
    target_type: ReportTargetType
    target_id: UUID
    reason: str = Field(min_length=3, max_length=500)


class ModActionRequest(BaseModel):
    action: ModActionType
    target_id: UUID
    reason: str | None = Field(default=None, max_length=500)
    ban_expires_at: datetime | None = None
    report_id: UUID | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)
