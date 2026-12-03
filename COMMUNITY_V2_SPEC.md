# Polaris `/community` (Scholar Community) v2 — Engineering & Implementation Specification

> **Instructions for Implementing Agent / Coding Model:**
> 1. Implement phases strictly in order: **Phase 1 -> Phase 7**. Do NOT skip phases.
> 2. Follow exact file paths, class names, function signatures, Firestore paths, and JSON keys listed below.
> 3. Do NOT remove existing navigation links (`nav-btn-community`, `dock-tool-scholar-community`) or PolarAssist route mappings.
> 4. Target runtime is **Hugging Face Docker Space (Free Tier, single container)** + **Firebase Firestore Spark (Free Tier: 50k reads/day, 20k writes/day)**.
>    - NEVER run unbounded Firestore `.stream()` queries (always apply `.limit(...)`).
>    - NEVER call synchronous Firestore SDK methods directly inside `async def` (always wrap with `await asyncio.to_thread(...)`).
>    - Store ephemeral live presence heartbeats in process-local `TTLCache` (0 Firestore writes/reads).

---

## 0. System Invariants & Constraints

- **Backend as Single Source of Truth:** Posts, comments, votes (`+1 / -1 / 0`), bookmarks, circles, friend requests, and campus profiles (`college`, `course`, `year`, `bio`) MUST persist in Firestore via `/api/community/*`. Remove all `INITIAL_POSTS`, `INITIAL_DISCOVERABLE_SCHOLARS`, `TRENDING_TOPICS`, and `polaris_comm_*` mock `localStorage` persistence from `community-store.ts`.
- **No Fake Telemetry or Misleading Branding:**
  - DELETE hardcoded `"1.4k Verified Scholars"`, `"84 Active Now"`, `"Fall 2024"`, `"Cloudflare Verified"`, and `"Cloudflare Zero Trust"` strings everywhere in `frontend/components/community/` and `frontend/app/community/`.
  - Replace with live values from `GET /api/community/stats` and dynamic semester calculation (e.g., `"Winter 2026"`).
- **Real Time-Decayed Ranking:**
  - `new`: sort strictly by `created_at` descending (NEVER `id.localeCompare`).
  - `hot`: sort by time-decayed gravity score `(net_score + comments_count * 1.5) / ((age_hours + 2.0) ** 1.5)`.
  - `top`: sort by `net_score` (`upvotes - downvotes`) descending.
- **Anti-Spam & Auth Guardrails:**
  - Demo accounts (`user.is_demo == True`) MAY browse feeds, circles, and scholars, and use the local Pomodoro timer, but MUST receive `403 Forbidden` with `"Sign in with a full Polaris account to post, vote, or add friends."` on write endpoints.
  - Banned accounts (`user.is_banned == True`) MUST receive `403 Forbidden` on all write endpoints.
  - Apply an in-memory per-user rate limit (`TTLCache`) of max `5` posts/hour and `30` comments/hour.
- **Dead Code Cleanup:** Remove unused legacy DM code (`messages-tab.tsx`, `INITIAL_CONVERSATIONS`, `sendDirectMessage`, `polaris_comm_dms_v2`).
- **PolarAssist Compatibility:** Expose `data-agent-target` attributes: `community-create-post-btn`, `community-search-input`, `community-tab-posts`, `community-tab-scholars`, `community-tab-trending`, `community-costudy-toggle`.

### Dependencies to Verify / Add
- `backend/requirements.txt`: ensure `cachetools>=5.3.0` is present.
- `frontend/package.json`: no new npm packages required.

---

## 1. File Manifest

| Action | File Path | Responsibility |
|---|---|---|
| CREATE | `backend/app/models/community.py` | V2 Pydantic schemas (profiles, circles, posts, shared Polaris artifacts, comments, votes, friendships, reports, presence, stats) |
| CREATE | `backend/app/repositories/community_repo.py` | Non-blocking `asyncio.to_thread` Firestore persistence, atomic counters, idempotent default circle seeding, bounded `TTLCache` |
| CREATE | `backend/app/services/community_service.py` | Gravity `hot` ranking, trending tag extraction, rate limiting, live presence `TTLCache`, 1-click syllabus/note forking into user workspace |
| CREATE | `backend/app/api/community.py` | Complete `/api/community/*` FastAPI router with auth, demo/ban guards, pagination |
| MODIFY | `backend/app/main.py` | Register `community.router` under FastAPI app |
| CREATE | `frontend/lib/api/community.ts` | Typed API client for all `/api/community/*` endpoints |
| MODIFY | `frontend/lib/community-store.ts` | Rewrite hook/store to wrap real backend API with optimistic UI + rollback (zero `localStorage` mock data) |
| MODIFY | `frontend/components/community/cloudflare-community-login.tsx` | Convert into clean `CommunityProfileSetupModal` (removing fake Cloudflare copy; keep named re-export alias if imported elsewhere) |
| CREATE | `frontend/components/community/co-study-bar.tsx` | Silent Co-Study Room bar with shared 25/5 Pomodoro timer + live peer dot count (120s visibility-gated heartbeat) |
| CREATE | `frontend/components/community/artifact-attachment-card.tsx` | Renders attached Syllabus or Document preview with 1-click **"Fork to My Polaris"** action |
| MODIFY | `frontend/components/community/posts-tab.tsx` | Backend-sorted Hot/New/Top, persistent Upvote/Downvote/Bookmark, Polaris artifact picker in composer, Report/Delete actions |
| MODIFY | `frontend/components/community/friends-tab.tsx` | Backend scholar search, campus filter, Accept/Decline/Remove/Invite by `@username` |
| MODIFY | `frontend/components/community/trending-tab.tsx` | Live computed `#tags` + real Circle join/leave + ranked discussions |
| MODIFY | `frontend/components/community/community-feed.tsx` | Sync `/user` embedded Community Hub to the same backend store |
| MODIFY | `frontend/components/community/friends-drawer.tsx` | Sync `/user` friends drawer to real backend connections |
| MODIFY | `frontend/app/community/page.tsx` | Live stats sidebar, Co-Study bar, clean onboarding modal, pagination `"Load More"` |
| DELETE | `frontend/components/community/messages-tab.tsx` | Remove dead legacy DM UI |
| CREATE | `backend/tests/test_community_v2.py` | Automated pytest verification suite |

---

## Phase 1: Backend Pydantic Models (`backend/app/models/community.py`)

Create `backend/app/models/community.py` with these exact models:

```python
from datetime import datetime, timezone
from typing import Literal, Optional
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
    avatar_url: Optional[str] = None
    college: str = "Independent Scholar"
    course: str = "Computer Science"
    year: str = "Undergraduate"
    bio: str = Field(default="", max_length=280)
    is_edu_verified: bool = False
    joined_circle_ids: list[str] = Field(default_factory=list)
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class CommunityProfileUpsertRequest(BaseModel):
    display_name: str = Field(min_length=2, max_length=60)
    college: str = Field(min_length=2, max_length=120)
    course: str = Field(min_length=2, max_length=100)
    year: str = Field(min_length=2, max_length=40)
    bio: str = Field(default="", max_length=280)


class Circle(BaseModel):
    id: str
    slug: str
    name: str
    description: str
    campus: Optional[str] = None
    members_count: int = 0
    posts_count: int = 0
    is_joined: bool = False


class SharedArtifactRef(BaseModel):
    kind: ArtifactKind = "none"
    source_id: Optional[str] = None  # syllabus_id or document_id
    title: str = Field(default="", max_length=160)
    subtitle: str = Field(default="", max_length=200)
    snapshot_payload: Optional[dict] = None  # frozen syllabus tree or doc metadata for zero-cost forking
    fork_count: int = 0


class PostCreateRequest(BaseModel):
    circle_id: str
    title: str = Field(min_length=4, max_length=180)
    body: str = Field(min_length=4, max_length=4000)
    flair: PostFlair = "Discussions"
    tags: list[str] = Field(default_factory=list, max_length=6)
    artifact_kind: ArtifactKind = "none"
    artifact_source_id: Optional[str] = None


class CommunityPost(BaseModel):
    id: str
    circle_id: str
    circle_name: str = ""
    author_id: str
    author_username: str
    author_display_name: str
    author_avatar_url: Optional[str] = None
    author_college: str = ""
    title: str
    body: str
    flair: PostFlair
    tags: list[str] = Field(default_factory=list)
    artifact: Optional[SharedArtifactRef] = None
    upvotes: int = 0
    downvotes: int = 0
    net_score: int = 0
    comments_count: int = 0
    user_vote: Literal[-1, 0, 1] = 0
    is_bookmarked: bool = False
    is_deleted: bool = False
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class PostListResponse(BaseModel):
    items: list[CommunityPost] = Field(default_factory=list)
    next_cursor: Optional[str] = None
    has_more: bool = False


class CommentCreateRequest(BaseModel):
    body: str = Field(min_length=1, max_length=1500)


class Comment(BaseModel):
    id: str
    post_id: str
    author_id: str
    author_username: str
    author_display_name: str
    author_avatar_url: Optional[str] = None
    body: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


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
    peer_avatar_url: Optional[str] = None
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
    active_peers: list[dict] = Field(default_factory=list)  # [{username, display_name, circle_id, activity, topic_label}]


class CommunityStatsResponse(BaseModel):
    total_scholars: int
    active_now: int
    total_posts: int
    current_term: str  # computed dynamically, e.g. "Winter 2026"


class TrendingResponse(BaseModel):
    tags: list[dict] = Field(default_factory=list)  # [{tag: str, count: int}]
    top_circles: list[Circle] = Field(default_factory=list)
    ranked_posts: list[CommunityPost] = Field(default_factory=list)


class ReportCreateRequest(BaseModel):
    reason: str = Field(min_length=4, max_length=300)
```

---

## Phase 2: Non-Blocking Firestore Repository (`backend/app/repositories/community_repo.py`)

### Firestore Collection Layout
- `community_profiles/{user_id}` -> `CommunityProfile`
- `community_circles/{circle_id}` -> `Circle` (seeded idempotently with the 5 starter circles: `comm-global-cs`, `comm-stanford-ai`, `comm-mit-eecs`, `comm-berkeley-os`, `comm-iit-algorithms` if collection is empty)
- `community_posts/{post_id}` -> `CommunityPost` (minus per-user `user_vote` / `is_bookmarked`)
- `community_posts/{post_id}/comments/{comment_id}` -> `Comment`
- `community_votes/{post_id}__{user_id}` -> `{ post_id, user_id, value: 1 | -1 }`
- `community_bookmarks/{user_id}/posts/{post_id}` -> `{ post_id, created_at }`
- `community_friendships/{pair_id}` -> `{ pair_id, users: [uid_a, uid_b], requester_id, addressee_id, status, updated_at }` where `pair_id = "__".join(sorted([uid_a, uid_b]))`
- `community_reports/{report_id}` -> `{ id, post_id, reporter_id, reason, status: "open", created_at }`

### Caching & Free-Tier Rules
```python
from cachetools import TTLCache

# Bounded in-memory caches to keep Firestore free-tier reads low
_profile_cache: TTLCache[str, dict] = TTLCache(maxsize=512, ttl=600)
_circles_cache: TTLCache[str, list[dict]] = TTLCache(maxsize=4, ttl=300)
_stats_cache: TTLCache[str, dict] = TTLCache(maxsize=2, ttl=120)
_mem_fallback_posts: TTLCache[str, dict] = TTLCache(maxsize=256, ttl=1800)
```

### Required `CommunityRepository` Methods (ALL Firestore I/O inside `await asyncio.to_thread(...)`)
1. `ensure_default_circles() -> list[Circle]` — checks `_circles_cache`; if miss, reads `community_circles` (limit 50). If empty, seeds the 5 starter circles once.
2. `upsert_profile(profile: CommunityProfile) -> CommunityProfile` — writes to `community_profiles/{user_id}` and updates `_profile_cache`.
3. `get_profile(user_id: str) -> Optional[CommunityProfile]` and `get_profile_by_username(username: str) -> Optional[CommunityProfile]` (query `where("username", "==", username.lower()).limit(1)`).
4. `list_profiles(query: Optional[str], college: Optional[str], limit: int = 30) -> list[CommunityProfile]` — fetches up to `limit=60` profiles ordered by `updated_at` desc, then applies case-insensitive substring filtering in Python (avoids Firestore composite-index explosions).
5. `toggle_join_circle(user_id: str, circle_id: str) -> tuple[bool, int]` — updates `joined_circle_ids` on `community_profiles/{user_id}` and atomically updates `members_count` using `firestore.Increment(1)` or `firestore.Increment(-1)`; invalidates `_circles_cache` and `_profile_cache[user_id]`.
6. `create_post(post: CommunityPost) -> CommunityPost` — writes post doc and increments `community_circles/{post.circle_id}.posts_count` by 1.
7. `list_posts(circle_id: Optional[str], flair: Optional[str], tag: Optional[str], bookmarked_only_for_uid: Optional[str], limit: int = 50) -> list[CommunityPost]` — fetches non-deleted posts (capped at `limit=60`, ordered by `created_at` desc), filters `circle_id`/`flair`/`tag` cleanly, and hydrates `user_vote` and `is_bookmarked` in batched reads for the requesting `user_id` (if authenticated).
8. `get_post(post_id: str) -> Optional[CommunityPost]` and `soft_delete_post(post_id: str) -> bool` (sets `is_deleted=True`).
9. `set_vote(post_id: str, user_id: str, new_value: Literal[-1, 0, 1]) -> Optional[VoteResponse]` — reads existing `community_votes/{post_id}__{user_id}` (`old_value` in `{-1, 0, 1}`), computes exact deltas (`delta_up`, `delta_down`), updates/deletes vote doc, and atomically increments `upvotes`, `downvotes`, and `net_score` on `community_posts/{post_id}` inside a Firestore transaction (or `asyncio.to_thread` atomic batch).
10. `toggle_bookmark(post_id: str, user_id: str) -> BookmarkResponse`.
11. `increment_artifact_fork_count(post_id: str) -> None` — increments `artifact.fork_count` by 1.
12. `list_comments(post_id: str, limit: int = 50) -> list[Comment]` and `add_comment(comment: Comment) -> Comment` (also increments `comments_count` on parent post).
13. `upsert_friendship(...)`, `list_friendships(user_id: str)`, `delete_friendship(pair_id: str)` — queries `where("users", "array_contains", user_id).limit(100)`.
14. `create_report(post_id: str, reporter_id: str, reason: str) -> str`.
15. `get_counts_snapshot() -> tuple[int, int]` — cached in `_stats_cache` for 120s; uses Firestore aggregation `count()` query (costs 1 read per 1,000 docs instead of reading every doc!) to return `(total_scholars, total_posts)`.

---

## Phase 3: Ranking, Presence, Guardrails & Forking Service (`backend/app/services/community_service.py`)

### 3.1 Pure Helper Functions (Unit-Testable)

```python
from collections import Counter
from datetime import datetime, timezone
import re
from app.models.community import CommunityPost, SortMode


def compute_hot_score(post: CommunityPost, now: datetime | None = None) -> float:
    """
    Time-decayed engagement ranking (Hacker News / Reddit gravity hybrid).
    Prevents old posts from permanently locking the top of the Hot feed.
    """
    ref = now or datetime.now(timezone.utc)
    created = post.created_at
    if created.tzinfo is None:
        created = created.replace(tzinfo=timezone.utc)
    age_hours = max(0.0, (ref - created).total_seconds() / 3600.0)
    engagement = post.net_score + (post.comments_count * 1.5)
    # Keep positive floor so fresh zero-vote posts rank above stale negative posts
    numerator = engagement + 1.0
    return round(numerator / ((age_hours + 2.0) ** 1.5), 6)


def sort_posts(posts: list[CommunityPost], mode: SortMode, now: datetime | None = None) -> list[CommunityPost]:
    if mode == "new":
        return sorted(posts, key=lambda p: p.created_at, reverse=True)
    if mode == "top":
        return sorted(posts, key=lambda p: (p.net_score, p.comments_count, p.created_at), reverse=True)
    return sorted(posts, key=lambda p: compute_hot_score(p, now), reverse=True)


def build_friendship_pair_id(uid_a: str, uid_b: str) -> str:
    return "__".join(sorted([uid_a, uid_b]))


def sanitize_tags(raw_tags: list[str]) -> list[str]:
    cleaned: list[str] = []
    seen: set[str] = set()
    for t in raw_tags:
        norm = re.sub(r"[^a-z0-9_-]", "", t.strip().lstrip("#").lower())[:28]
        if len(norm) >= 2 and norm not in seen:
            seen.add(norm)
            cleaned.append(norm)
        if len(cleaned) >= 6:
            break
    return cleaned


def extract_trending_tags(posts: list[CommunityPost], limit: int = 10) -> list[dict]:
    counter: Counter[str] = Counter()
    for p in posts:
        for tag in p.tags:
            counter[tag] += 1
    return [{"tag": tag, "count": count} for tag, count in counter.most_common(limit)]


def compute_current_academic_term(now: datetime | None = None) -> str:
    dt = now or datetime.now(timezone.utc)
    m = dt.month
    if m in (1, 2, 3, 4):
        return f"Spring {dt.year}"
    if m in (5, 6, 7):
        return f"Summer {dt.year}"
    if m in (8, 9, 10, 11):
        return f"Fall {dt.year}"
    return f"Winter {dt.year}"
```

### 3.2 Zero-Firestore-Cost Ephemeral Presence & Rate Limiter
Inside `CommunityService`:
- **Presence Store:** `_presence_cache: TTLCache[str, dict] = TTLCache(maxsize=2000, ttl=240)` (4-minute TTL).
  - `record_presence(user_id, username, display_name, req: PresenceHeartbeatRequest) -> ActivePresenceSummary`: writes `{username, display_name, circle_id, activity, topic_label}` into `_presence_cache[user_id]` (0 Firestore writes!).
  - `get_active_presence(circle_id: Optional[str] = None) -> ActivePresenceSummary`: aggregates `by_circle` counts and returns up to 25 active peers for the Silent Co-Study Bar.
- **Rate Limiter:** `_post_rate_cache: TTLCache[str, list[float]] = TTLCache(maxsize=1024, ttl=3600)` and `_comment_rate_cache: TTLCache[str, list[float]] = TTLCache(maxsize=1024, ttl=3600)`.
  - `check_rate_limit(user_id: str, kind: Literal["post", "comment"]) -> None`: raises `HTTPException(429, "Posting too fast. Please wait before submitting again.")` if user exceeds `5` posts/hour or `30` comments/hour.
- **Account Guard:** `enforce_write_access(user: CurrentUser) -> None`:
  - Raises `403` if `getattr(user, "is_demo", False)` is True.
  - Raises `403` if `getattr(user, "is_banned", False)` is True.

### 3.3 1-Click Artifact Sharing & Forking (Cross-Module Polaris Integration)
1. **On `create_post` when `artifact_kind == "syllabus"` and `artifact_source_id` is set:**
   - Fetch the author's syllabus from `SyllabusRepository.get_syllabus(user.uid, artifact_source_id)`.
   - Verify it exists; embed a sanitized `SharedArtifactRef(kind="syllabus", source_id=syl.id, title=syl.name, subtitle=f"{len(syl.tree)} modules", snapshot_payload={"name": syl.name, "tree": [t.model_dump(mode="json") for t in syl.tree], "metadata": syl.metadata.model_dump(mode="json")})` directly on the post.
   - *(Note: Storing the compact JSON tree snapshot inside the post lets classmates fork it in 1 click without ever granting read permissions to the author's private Firestore subcollection!)*
2. **On `create_post` when `artifact_kind == "document"` and `artifact_source_id` is set:**
   - Fetch document metadata from `DocumentRepository` (verify `doc.user_id == user.uid` and `doc.status == "ready"`).
   - Embed `SharedArtifactRef(kind="document", source_id=doc.id, title=doc.filename, subtitle=f"{doc.page_count} pages indexed", snapshot_payload={"filename": doc.filename, "page_count": doc.page_count, "mime_type": doc.mime_type})`.
3. **`async def fork_post_artifact(self, user: CurrentUser, post_id: str) -> dict`:**
   - Loads `post = await self.repo.get_post(post_id)` (404 if missing or `artifact is None`).
   - If `post.artifact.kind == "syllabus"` and `post.artifact.snapshot_payload`:
     - Creates a new `Syllabus` record owned by `user.uid` (`id=f"syl_{uuid4().hex[:12]}"`, `name=f"{snapshot['name']} (via @{post.author_username})"`, copying `tree` with reset `manual_status="none"`), persists it via `SyllabusRepository.save_syllabus(...)`, calls `increment_artifact_fork_count(post_id)`, and returns `{"kind": "syllabus", "created_id": new_syl.id, "redirect_url": "/syllabus"}`.
   - If `post.artifact.kind == "document"`:
     - Returns signed download URL (if storage supports it) or clean `400` if document binary is private/unavailable; increments `fork_count`.

---

## Phase 4: FastAPI Router (`backend/app/api/community.py`) & App Wiring

Register router with `prefix="/api/community"`, `tags=["community"]` in `backend/app/main.py`.

| Method & Path | Auth | Behavior |
|---|---|---|
| `GET /stats` | Optional/Auth | Returns `CommunityStatsResponse` (`total_scholars`, `active_now` from presence cache, `total_posts`, dynamic `current_term`). |
| `GET /profile/me` | Required | Returns `CommunityProfile` (or `404` if not yet onboarded). |
| `PUT /profile/me` | Required (non-demo) | Upserts `CommunityProfile`, automatically syncing `username`, `avatar_url`, and `is_edu_verified` (`email.endswith((".edu", ".ac.in", ".edu.in"))`) from authenticated user record. |
| `GET /circles` | Auth | Returns `list[Circle]` with `is_joined` hydrated for current user. |
| `POST /circles/{circle_id}/join` | Required (non-demo) | Toggles membership, returns `{ circle_id, is_joined, members_count }`. |
| `GET /posts` | Auth | Query params: `circle_id`, `flair`, `tag`, `search`, `bookmarked: bool = False`, `sort: SortMode = "hot"`, `limit: int = 20`, `cursor: Optional[str] = None`. Returns `PostListResponse`. |
| `POST /posts` | Required (non-demo, not banned) | Checks rate limit, validates circle, resolves optional Polaris artifact snapshot, creates post (`201 Created`). |
| `DELETE /posts/{post_id}` | Required | Author or `admin` role only (`403` otherwise); soft-deletes post (`204 No Content`). |
| `POST /posts/{post_id}/vote` | Required (non-demo) | Body `VoteRequest(value: -1|0|1)`. Returns `VoteResponse`. |
| `POST /posts/{post_id}/bookmark` | Required (non-demo) | Toggles saved bookmark. Returns `BookmarkResponse`. |
| `POST /posts/{post_id}/fork` | Required (non-demo) | Forks attached syllabus/artifact into caller's Polaris workspace. |
| `POST /posts/{post_id}/report` | Required (non-demo) | Logs moderation report in `community_reports` (`201 Created`). |
| `GET /posts/{post_id}/comments` | Auth | Returns `list[Comment]` ordered chronologically ascending (`limit=50`). |
| `POST /posts/{post_id}/comments` | Required (non-demo, not banned) | Checks rate limit, appends comment (`201 Created`). |
| `GET /scholars` | Auth | Query params: `search`, `college`, `my_campus: bool = False`, `limit: int = 30`. Returns scholar profiles annotated with current `connection_status` (`none | friends | pending_sent | pending_received`). |
| `GET /friends` | Required | Returns `list[FriendConnection]` for caller. |
| `POST /friends/request` | Required (non-demo) | Sends friend request by `target_username` (blocks self-request `400`, duplicate `409`, missing user `404`). |
| `POST /friends/{pair_id}/respond` | Required (non-demo) | Accepts or declines incoming pending request (only addressee may accept; `403` otherwise). |
| `DELETE /friends/{pair_id}` | Required (non-demo) | Removes friendship or cancels outgoing pending request (`204 No Content`). |
| `GET /trending` | Auth | Returns `TrendingResponse` (`tags` computed from recent 100 posts, `top_circles`, top 10 hot `ranked_posts`). |
| `POST /presence/heartbeat` | Auth | Updates in-memory presence cache; returns `ActivePresenceSummary`. |
| `GET /presence/active` | Auth | Query `circle_id` optional; returns `ActivePresenceSummary`. |

---

## Phase 5: Frontend API Client & Store Migration

### 5.1 Create `frontend/lib/api/community.ts`
Export strict TypeScript interfaces mirroring Phase 1 plus typed fetch wrappers using Polaris's auth header helper:
- `getCommunityStats()`, `getMyCommunityProfile()`, `upsertMyCommunityProfile(payload)`
- `listCircles()`, `toggleJoinCircle(circleId)`
- `listPosts(params)`, `createPost(payload)`, `deletePost(postId)`
- `votePost(postId, value)`, `toggleBookmarkPost(postId)`, `forkPostArtifact(postId)`, `reportPost(postId, reason)`
- `listComments(postId)`, `addComment(postId, body)`
- `listScholars(params)`, `listFriends()`, `sendFriendRequest(targetUsername)`, `respondFriendRequest(pairId, action)`, `removeFriend(pairId)`
- `getTrending()`, `sendPresenceHeartbeat(payload)`, `getActivePresence(circleId?)`

### 5.2 Refactor `frontend/lib/community-store.ts`
- **DELETE** all `localStorage` persistence keys (`polaris_cf_community_auth_v2`, `polaris_comm_profile_v2`, `polaris_comm_communities_v2`, `polaris_comm_posts_v2`, `polaris_comm_friends_v2`, `polaris_comm_dms_v2`) and all `INITIAL_*` mock arrays.
- Replace with a React Context / hook backed by `frontend/lib/api/community.ts`:
  - Hydrates `profile`, `circles`, `stats`, and `friends` on authenticated mount.
  - Exposes optimistic mutations with error rollback + Sonner toast feedback (`votePost`, `toggleBookmark`, `toggleJoinCircle`, `createPost`, `deletePost`, `addComment`, `forkArtifact`, `sendFriendRequest`, `respondFriendRequest`, `removeFriend`).
  - When a `403` demo-user error is returned, display a clear Sonner toast with a `"Sign In"` action routing to `/login`.
- Update `frontend/lib/auth-context.tsx`: remove `syncCommunityHandle` writes to deprecated `polaris_cf_community_auth_v2` / `polaris_comm_profile_v2` `localStorage` keys (identity now comes directly from backend auth + `GET /api/community/profile/me`).

### 5.3 Delete Dead Legacy Code
- Delete `frontend/components/community/messages-tab.tsx` and remove any unused imports referencing it.

---

## Phase 6: Frontend UI & Cross-Module Features

1. **Rename/Clean Onboarding Modal (`frontend/components/community/cloudflare-community-login.tsx`):**
   - Remove ALL `"Cloudflare Verified"` / `"Cloudflare Zero Trust"` text and badges.
   - Replace header with **"Polaris Scholar Profile"** (displaying a real `Verified .edu` badge only when `profile.is_edu_verified === true`).
   - If the user has not yet claimed a global `@username`, keep the `POST /api/auth/username` step first, then call `PUT /api/community/profile/me` to persist `display_name`, `college`, `course`, `year`, and `bio`.
   - Export `CommunityProfileSetupModal` (and keep `export const CloudflareCommunityLogin = CommunityProfileSetupModal` temporarily so no external import breaks).

2. **Create `frontend/components/community/artifact-attachment-card.tsx`:**
   - Displays attached `SharedArtifactRef` inside a post card with distinct styling for `syllabus` (shows module count + fork counter) vs `document` (shows page count).
   - **"Fork to My Polaris"** button calls `forkPostArtifact(post.id)`, increments local `fork_count`, and shows a Sonner toast `"Syllabus added to your workspace!"` with an `"Open /syllabus"` button.

3. **Create `frontend/components/community/co-study-bar.tsx`:**
   - Compact bar placed at the top of `/community` (`data-agent-target="community-costudy-toggle"`).
   - Shows glowing status indicator + real count (`"{activeNow} studying now"` + up to 5 peer avatar/handle chips in the selected circle).
   - Built-in client-side **25:00 / 05:00 Pomodoro Timer** (Start / Pause / Reset).
   - Sends `POST /api/community/presence/heartbeat` once on mount and every `120_000ms` **ONLY while `document.visibilityState === "visible"`** (immediately clears interval on unmount). When a 25-minute focus sprint finishes, logs a `focus_sprint_completed` signal to `POST /api/twin/signals`.

4. **Upgrade `frontend/components/community/posts-tab.tsx`:**
   - Wire **Hot / New / Top** tabs and **Saved** filter directly to `GET /api/community/posts?sort=...&bookmarked=...`.
   - Wire persistent **Upvote / Downvote** (`votePost`) and **Bookmark** (`toggleBookmark`) buttons directly to backend state (remove local `downvotedPosts` / `savedPosts` React states).
   - In the **Create Post Modal**:
     - Replace plain `attachmentName` text box with an **"Attach from My Polaris"** selector loading the user's real syllabi (`GET /api/syllabus`) or ready documents (`GET /api/documents`), passing `artifact_kind` and `artifact_source_id`.
   - Add a `...` menu on each post with **Report Post** (opens short reason prompt -> `POST /api/community/posts/{id}/report`) and **Delete Post** (visible only to author or admin).
   - Add a **"Load More"** button using `next_cursor` when `has_more === true`.

5. **Upgrade `frontend/components/community/friends-tab.tsx` & `trending-tab.tsx`:**
   - `friends-tab.tsx`: Fetch scholars via `GET /api/community/scholars` (debounced 300ms search), wire **Accept / Decline / Add Friend / Remove** and **Invite u/** directly to backend `/friends/*` routes.
   - `trending-tab.tsx`: Fetch `GET /api/community/trending` to render live `#tag` chips with counts, real circles with live `members_count`, and ranked hot posts.

6. **Update `frontend/app/community/page.tsx` & `frontend/components/community/community-feed.tsx`:**
   - Replace static sidebar metrics with `stats.total_scholars`, `stats.active_now`, `stats.total_posts`, and `stats.current_term`.
   - Render `<CoStudyBar />` above the tab bar.
   - Keep `/user` → **Community Hub** (`community-feed.tsx` + `friends-drawer.tsx`) consuming the same backend-synced `useCommunityStore` so posts and friends match 1:1 across `/community` and `/user`.

---

## Phase 7: Verification & Automated Tests (`backend/tests/test_community_v2.py`)

Write and execute `pytest backend/tests/test_community_v2.py`. All 8 tests MUST pass before finishing:

1. `test_hot_ranking_time_decay`: Create an older post (48h old, `net_score=10`) and a fresh post (1h old, `net_score=5`) -> assert `sort_posts(..., "hot")` ranks the fresh post higher than the stale post.
2. `test_new_sort_uses_created_at_not_id`: Create `post_z` (newer timestamp) and `post_a` (older timestamp) -> assert `sort_posts(..., "new")` puts `post_z` first.
3. `test_vote_transitions_preserve_exact_counts`: Run vote sequence `0 -> +1 -> -1 -> -1 -> 0` for the same user on one post -> assert final `(upvotes, downvotes, net_score) == (0, 0, 0)` with no double-counting.
4. `test_demo_and_banned_users_blocked_from_writes`: Call `enforce_write_access` with `is_demo=True` and separately with `is_banned=True` -> assert `HTTPException(403)` in both cases.
5. `test_rate_limiter_blocks_post_spam`: Call `check_rate_limit("u1", "post")` 5 times (succeeds) and a 6th time -> assert `HTTPException(429)`.
6. `test_fork_syllabus_creates_independent_copy`: Create a post with a `SharedArtifactRef(kind="syllabus", snapshot_payload=...)` authored by `user_a`; call `fork_post_artifact` as `user_b` -> assert a new `Syllabus` is saved under `user_b` with `fork_count` incremented to `1`.
7. `test_friendship_pair_id_symmetric_and_self_blocked`: Assert `build_friendship_pair_id("u1", "u2") == build_friendship_pair_id("u2", "u1")` and requesting oneself returns `400`.
8. `test_presence_cache_tracks_active_without_firestore`: Record 2 heartbeats in `comm-global-cs` and 1 in `comm-mit-eecs` -> assert `get_active_presence()` returns `total_active == 3` and `by_circle["comm-global-cs"] == 2` with zero Firestore calls.

### Final Static Grep Checks (Must Return 0 Matches)
```bash
grep -rn "Cloudflare Zero Trust" frontend/
grep -rn "Cloudflare Verified" frontend/
grep -rn "Fall 2024" frontend/app/community/ frontend/components/community/
grep -rn "1.4k Verified" frontend/
grep -rn "polaris_comm_posts_v2" frontend/
grep -rn "messages-tab" frontend/
```