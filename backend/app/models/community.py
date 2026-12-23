from __future__ import annotations

from datetime import UTC, datetime
from typing import Any, Literal

from pydantic import BaseModel, Field

PostFlair = Literal[
    "Notes & Cheatsheets",
    "Study Groups",
    "Exam Prep",
    "Discussions",
    "Q&A",
]
SortMode = Literal["hot", "new", "top"]
ArtifactKind = Literal["syllabus", "document", "none"]
FriendshipStatus = Literal["pending", "accepted", "declined"]


class CommunityProfile(BaseModel):
    user_id: str
    username: str  # synced from UserRepository (without leading @)
    display_name: str
    avatar_url: str | None = None
    college: str = "Independent Scholar"
    course: str = "Computer Science"
    year: str = "Undergraduate"
    bio: str = Field(default="", max_length=280)
    is_edu_verified: bool = False
    joined_circle_ids: list[str] = Field(default_factory=list)
    updated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class CommunityProfileUpsertRequest(BaseModel):
    display_name: str = Field(min_length=2, max_length=60)
    college: str = Field(min_length=2, max_length=120)
    course: str = Field(min_length=2, max_length=100)
    year: str = Field(min_length=2, max_length=40)
    bio: str = Field(default="", max_length=280)


class ScholarListItem(CommunityProfile):
    connection_status: Literal["none", "friends", "pending_sent", "pending_received"] = "none"
    pair_id: str | None = None


class Circle(BaseModel):
    id: str
    slug: str
    name: str
    description: str
    campus: str | None = None
    created_by: str = ""
    created_by_username: str = ""
    admin_ids: list[str] = Field(default_factory=list)
    members_count: int = 0
    posts_count: int = 0
    is_joined: bool = False
    is_admin: bool = False


class CircleCreateRequest(BaseModel):
    name: str = Field(min_length=3, max_length=80)
    description: str = Field(min_length=4, max_length=500)
    campus: str | None = Field(default=None, max_length=100)
    slug: str | None = Field(default=None, max_length=40)


class SharedArtifactRef(BaseModel):
    kind: ArtifactKind = "none"
    source_id: str | None = None  # syllabus_id or document_id
    title: str = Field(default="", max_length=160)
    subtitle: str = Field(default="", max_length=200)
    snapshot_payload: dict[str, Any] | None = None
    fork_count: int = 0


class PostCreateRequest(BaseModel):
    circle_id: str
    title: str = Field(min_length=4, max_length=180)
    body: str = Field(min_length=4, max_length=4000)
    flair: PostFlair = "Discussions"
    tags: list[str] = Field(default_factory=list, max_length=6)
    artifact_kind: ArtifactKind = "none"
    artifact_source_id: str | None = None


class CommunityPost(BaseModel):
    id: str
    circle_id: str
    circle_name: str = ""
    author_id: str
    author_username: str
    author_display_name: str
    author_avatar_url: str | None = None
    author_college: str = ""
    title: str
    body: str
    flair: PostFlair
    tags: list[str] = Field(default_factory=list)
    artifact: SharedArtifactRef | None = None
    upvotes: int = 0
    downvotes: int = 0
    net_score: int = 0
    comments_count: int = 0
    user_vote: Literal[-1, 0, 1] = 0
    is_bookmarked: bool = False
    is_deleted: bool = False
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class PostListResponse(BaseModel):
    items: list[CommunityPost] = Field(default_factory=list)
    next_cursor: str | None = None
    has_more: bool = False


class CommentCreateRequest(BaseModel):
    body: str = Field(min_length=1, max_length=1500)


class Comment(BaseModel):
    id: str
    post_id: str
    author_id: str
    author_username: str
    author_display_name: str
    author_avatar_url: str | None = None
    body: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class VoteRequest(BaseModel):
    value: Literal[-1, 0, 1]


class VoteResponse(BaseModel):
    post_id: str
    upvotes: int
    downvotes: int
    net_score: int
    user_vote: Literal[-1, 0, 1]


class BookmarkResponse(BaseModel):
    post_id: str
    is_bookmarked: bool


class FriendRequestCreate(BaseModel):
    target_username: str = Field(min_length=3, max_length=24)


class FriendRespondRequest(BaseModel):
    action: Literal["accept", "decline"]


class FriendConnection(BaseModel):
    pair_id: str
    peer_user_id: str
    peer_username: str
    peer_display_name: str
    peer_avatar_url: str | None = None
    peer_college: str = ""
    peer_course: str = ""
    status: Literal["friends", "pending_sent", "pending_received"]
    updated_at: datetime


class PresenceHeartbeatRequest(BaseModel):
    circle_id: str = "comm-global-cs"
    activity: Literal["studying", "pomodoro_focus", "pomodoro_break", "browsing"] = "studying"
    topic_label: str = Field(default="", max_length=80)


class ActivePresenceSummary(BaseModel):
    total_active: int
    by_circle: dict[str, int] = Field(default_factory=dict)
    active_peers: list[dict[str, Any]] = Field(default_factory=list)


class CommunityStatsResponse(BaseModel):
    total_scholars: int
    active_now: int
    total_posts: int
    current_term: str


class TrendingResponse(BaseModel):
    tags: list[dict[str, Any]] = Field(default_factory=list)
    top_circles: list[Circle] = Field(default_factory=list)
    ranked_posts: list[CommunityPost] = Field(default_factory=list)


class ReportCreateRequest(BaseModel):
    reason: str = Field(min_length=4, max_length=300)


class CommunityChatCreateRequest(BaseModel):
    channel_id: str = Field(default="commons", min_length=1, max_length=80)
    body: str = Field(min_length=1, max_length=1500)


class CommunityChatMessage(BaseModel):
    id: str
    channel_id: str = "commons"
    author_id: str
    author_username: str
    author_display_name: str
    author_avatar_url: str | None = None
    body: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
