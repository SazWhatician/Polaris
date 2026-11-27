from pydantic import BaseModel, ConfigDict, Field


class AuthenticatedUser(BaseModel):
    model_config = ConfigDict(frozen=True)

    uid: str = Field(description="Primary user identifier")
    email: str | None = None
    email_verified: bool = False
    name: str | None = None
    picture: str | None = None
    username: str | None = None
    role: str = "student"
    is_banned: bool = False
    is_demo: bool = False
    demo_expires_at: str | None = None
