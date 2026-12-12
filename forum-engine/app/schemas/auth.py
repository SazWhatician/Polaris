from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field


class RegisterRequest(BaseModel):
    username: str = Field(pattern=r"^[a-zA-Z0-9_]{3,24}$")
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class UserSummary(BaseModel):
    id: UUID
    username: str
    avatar_url: str | None = None
    bio: str = ""
    post_karma: int = 0
    comment_karma: int = 0
    global_role: str = "user"
    created_at: datetime


class AuthTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserSummary


class PublicUserProfile(BaseModel):
    id: UUID
    username: str
    avatar_url: str | None = None
    bio: str = ""
    post_karma: int = 0
    comment_karma: int = 0
    created_at: datetime
