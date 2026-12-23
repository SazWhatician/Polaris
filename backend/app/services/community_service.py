from __future__ import annotations

import re
import time
from collections import Counter
from datetime import UTC, datetime
from typing import Any, Literal
from uuid import uuid4

from cachetools import TTLCache
from fastapi import HTTPException, status

from app.models.community import (
    ActivePresenceSummary,
    BookmarkResponse,
    Circle,
    CircleCreateRequest,
    Comment,
    CommunityChatCreateRequest,
    CommunityChatMessage,
    CommunityPost,
    CommunityProfile,
    CommunityProfileUpsertRequest,
    CommunityStatsResponse,
    FriendConnection,
    PostCreateRequest,
    PostListResponse,
    PresenceHeartbeatRequest,
    ScholarListItem,
    SharedArtifactRef,
    SortMode,
    TrendingResponse,
    VoteResponse,
)
from app.models.document import DocumentStatus
from app.models.syllabus import Syllabus, SyllabusMetadata, Topic
from app.models.user import AuthenticatedUser
from app.repositories.community_repo import CommunityRepository
from app.repositories.document_repo import DocumentRepository
from app.repositories.syllabus_repo import SyllabusRepository
from app.repositories.user_repo import UserRepository
from app.services.storage_service import StorageService

# Zero-Firestore-cost ephemeral presence (4-minute TTL) & rate limiters (1-hour window)
_presence_cache: TTLCache[str, dict[str, Any]] = TTLCache(maxsize=2000, ttl=240)
_post_rate_cache: TTLCache[str, list[float]] = TTLCache(maxsize=1024, ttl=3600)
_comment_rate_cache: TTLCache[str, list[float]] = TTLCache(maxsize=1024, ttl=3600)

MAX_POSTS_PER_HOUR = 5
MAX_COMMENTS_PER_HOUR = 30
_EDU_SUFFIXES = (".edu", ".ac.in", ".edu.in")


def compute_hot_score(post: CommunityPost, now: datetime | None = None) -> float:
    """Time-decayed engagement ranking (Hacker News / Reddit gravity hybrid)."""
    ref = now or datetime.now(UTC)
    created = post.created_at
    if created.tzinfo is None:
        created = created.replace(tzinfo=UTC)
    age_hours = max(0.0, (ref - created).total_seconds() / 3600.0)
    engagement = post.net_score + (post.comments_count * 1.5)
    numerator = engagement + 1.0
    return round(numerator / ((age_hours + 2.0) ** 1.5), 6)


def sort_posts(
    posts: list[CommunityPost], mode: SortMode, now: datetime | None = None
) -> list[CommunityPost]:
    if mode == "new":
        return sorted(posts, key=lambda p: p.created_at, reverse=True)
    if mode == "top":
        return sorted(
            posts, key=lambda p: (p.net_score, p.comments_count, p.created_at), reverse=True
        )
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


def extract_trending_tags(posts: list[CommunityPost], limit: int = 10) -> list[dict[str, Any]]:
    counter: Counter[str] = Counter()
    for p in posts:
        for tag in p.tags:
            counter[tag] += 1
    return [{"tag": tag, "count": count} for tag, count in counter.most_common(limit)]


def compute_current_academic_term(now: datetime | None = None) -> str:
    dt = now or datetime.now(UTC)
    m = dt.month
    if m in (1, 2, 3, 4):
        return f"Spring {dt.year}"
    if m in (5, 6, 7):
        return f"Summer {dt.year}"
    if m in (8, 9, 10, 11):
        return f"Fall {dt.year}"
    return f"Winter {dt.year}"


def enforce_write_access(user: AuthenticatedUser) -> None:
    if getattr(user, "is_demo", False):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Sign in with a full Polaris account to post, vote, or add friends.",
        )
    if getattr(user, "is_banned", False):
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Account suspended.")


def check_rate_limit(user_id: str, kind: Literal["post", "comment"]) -> None:
    cache = _post_rate_cache if kind == "post" else _comment_rate_cache
    limit = MAX_POSTS_PER_HOUR if kind == "post" else MAX_COMMENTS_PER_HOUR
    now_ts = time.time()
    recent = [ts for ts in cache.get(user_id, []) if (now_ts - ts) < 3600.0]
    if len(recent) >= limit:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Posting too fast. Please wait before submitting again.",
        )
    recent.append(now_ts)
    cache[user_id] = recent


def record_presence(
    user_id: str,
    username: str,
    display_name: str,
    req: PresenceHeartbeatRequest,
) -> ActivePresenceSummary:
    _presence_cache[user_id] = {
        "username": username.lstrip("@"),
        "display_name": display_name,
        "circle_id": req.circle_id,
        "activity": req.activity,
        "topic_label": req.topic_label,
    }
    return get_active_presence(req.circle_id)


def get_active_presence(circle_id: str | None = None) -> ActivePresenceSummary:
    entries = list(_presence_cache.values())
    by_circle: dict[str, int] = {}
    for entry in entries:
        cid = str(entry.get("circle_id") or "")
        if cid:
            by_circle[cid] = by_circle.get(cid, 0) + 1

    filtered = [e for e in entries if not circle_id or e.get("circle_id") == circle_id]
    return ActivePresenceSummary(
        total_active=len(entries),
        by_circle=by_circle,
        active_peers=filtered[:25],
    )


def _reset_topic_manual_status(topics: list[Topic]) -> list[Topic]:
    return [
        t.model_copy(
            update={
                "manual_status": "none",
                "children": _reset_topic_manual_status(t.children),
            }
        )
        for t in topics
    ]


def clear_service_caches() -> None:
    _presence_cache.clear()
    _post_rate_cache.clear()
    _comment_rate_cache.clear()


class CommunityService:
    def __init__(
        self,
        repo: CommunityRepository | None = None,
        syllabus_repo: SyllabusRepository | None = None,
        doc_repo: DocumentRepository | None = None,
        user_repo: UserRepository | None = None,
        storage: StorageService | None = None,
    ) -> None:
        self.repo = repo or CommunityRepository()
        self.syllabus_repo = syllabus_repo
        self.doc_repo = doc_repo
        self.user_repo = user_repo or UserRepository()
        self.storage = storage

    async def get_stats(self) -> CommunityStatsResponse:
        await self.repo.ensure_default_circles()
        total_scholars, total_posts = await self.repo.get_counts_snapshot()
        presence = get_active_presence()
        return CommunityStatsResponse(
            total_scholars=total_scholars,
            active_now=presence.total_active,
            total_posts=total_posts,
            current_term=compute_current_academic_term(),
        )

    async def get_profile(self, user_id: str) -> CommunityProfile:
        profile = await self.repo.get_profile(user_id)
        if profile is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Community profile not found")
        return profile

    async def get_or_create_profile(self, user: AuthenticatedUser) -> CommunityProfile:
        """Return existing CommunityProfile, or auto-provision one when username is already set."""
        profile = await self.repo.get_profile(user.uid)
        if profile is not None:
            return profile
        if user.is_demo or not user.username:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Community profile not found")

        email_lower = (user.email or "").strip().lower()
        is_edu = bool(email_lower and email_lower.endswith(_EDU_SUFFIXES))
        clean_username = user.username.lstrip("@").lower()
        seeded = CommunityProfile(
            user_id=user.uid,
            username=clean_username,
            display_name=(user.name or clean_username).strip(),
            avatar_url=user.picture,
            college="Other / Global Academy",
            course="B.S. Computer Science & AI",
            year="Scholar",
            bio="",
            is_edu_verified=is_edu,
            joined_circle_ids=[],
            updated_at=datetime.now(UTC),
        )
        return await self.repo.upsert_profile(seeded)

    async def upsert_profile(
        self, user: AuthenticatedUser, body: CommunityProfileUpsertRequest
    ) -> CommunityProfile:
        enforce_write_access(user)
        existing = await self.repo.get_profile(user.uid)
        raw_username = user.username or (existing.username if existing else None)
        if not raw_username:
            fallback_handle = (user.email.split("@")[0] if user.email else user.uid)[:24]
            raw_username = (
                re.sub(r"[^a-z0-9_]", "_", fallback_handle.lower()).strip("_") or "scholar"
            )

        email_lower = (user.email or "").strip().lower()
        is_edu = bool(email_lower and email_lower.endswith(_EDU_SUFFIXES))
        joined = existing.joined_circle_ids if existing else []

        profile = CommunityProfile(
            user_id=user.uid,
            username=raw_username.lstrip("@").lower(),
            display_name=body.display_name.strip(),
            avatar_url=user.picture,
            college=body.college.strip(),
            course=body.course.strip(),
            year=body.year.strip(),
            bio=body.bio.strip(),
            is_edu_verified=is_edu,
            joined_circle_ids=joined,
            updated_at=datetime.now(UTC),
        )
        return await self.repo.upsert_profile(profile)

    async def list_circles(self, user_id: str | None) -> list[Circle]:
        circles = await self.repo.ensure_default_circles()
        profile = await self.repo.get_profile(user_id) if user_id else None
        joined = set(profile.joined_circle_ids) if profile else set()
        return [
            c.model_copy(
                update={
                    "is_joined": c.id in joined,
                    "is_admin": bool(
                        user_id and (user_id in c.admin_ids or c.created_by == user_id)
                    ),
                }
            )
            for c in circles
        ]

    async def create_circle(self, user: AuthenticatedUser, req: CircleCreateRequest) -> Circle:
        enforce_write_access(user)
        existing = await self.repo.ensure_default_circles()

        name_clean = req.name.strip()
        raw_slug = (req.slug or name_clean).strip().lower()
        slug = re.sub(r"[^a-z0-9]+", "-", raw_slug).strip("-")[:40]
        if len(slug) < 2:
            slug = f"circle-{uuid4().hex[:6]}"

        if any(c.slug.lower() == slug or c.name.lower() == name_clean.lower() for c in existing):
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                detail="A circle with this name or slug already exists.",
            )

        profile = await self.repo.get_profile(user.uid)
        creator_username = (
            (profile.username if profile else None)
            or user.username
            or (user.email.split("@")[0] if user.email else "scholar")
        ).lstrip("@")

        circle = Circle(
            id=f"circle-{uuid4().hex[:10]}",
            slug=slug,
            name=name_clean,
            description=req.description.strip(),
            campus=req.campus.strip() if req.campus and req.campus.strip() else None,
            created_by=user.uid,
            created_by_username=creator_username,
            admin_ids=[user.uid],
            members_count=1,
            posts_count=0,
            is_joined=True,
            is_admin=True,
        )
        return await self.repo.create_circle(circle)

    async def delete_circle(self, user: AuthenticatedUser, circle_id: str) -> None:
        enforce_write_access(user)
        circles = await self.repo.ensure_default_circles()
        target = next((c for c in circles if c.id == circle_id), None)
        if target is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Circle not found")
        is_circle_admin = user.uid in target.admin_ids or target.created_by == user.uid
        if not is_circle_admin and user.role != "admin":
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                detail="Only the circle admin can delete this circle",
            )
        await self.repo.delete_circle(circle_id)

    async def toggle_join_circle(self, user: AuthenticatedUser, circle_id: str) -> dict[str, Any]:
        enforce_write_access(user)
        try:
            is_joined, members_count = await self.repo.toggle_join_circle(user.uid, circle_id)
        except ValueError as exc:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
        return {"circle_id": circle_id, "is_joined": is_joined, "members_count": members_count}

    async def list_posts(
        self,
        *,
        user: AuthenticatedUser,
        circle_id: str | None = None,
        flair: str | None = None,
        tag: str | None = None,
        search: str | None = None,
        bookmarked: bool = False,
        sort: SortMode = "hot",
        limit: int = 20,
        cursor: str | None = None,
    ) -> PostListResponse:
        viewer_uid = None if user.is_demo else user.uid
        posts = await self.repo.list_posts(
            circle_id=circle_id,
            flair=flair,
            tag=tag,
            bookmarked_only_for_uid=viewer_uid if bookmarked else None,
            user_id=viewer_uid,
            limit=60,
        )
        q = (search or "").strip().lower()
        if q:
            posts = [
                p
                for p in posts
                if q in p.title.lower()
                or q in p.body.lower()
                or q in p.author_username.lower()
                or q in p.author_display_name.lower()
                or any(q in t for t in p.tags)
            ]

        ranked = sort_posts(posts, sort)
        offset = 0
        if cursor:
            try:
                offset = max(0, int(cursor))
            except ValueError:
                offset = 0

        page_size = min(max(1, limit), 50)
        page_items = ranked[offset : offset + page_size]
        has_more = (offset + page_size) < len(ranked)
        next_cursor = str(offset + page_size) if has_more else None
        return PostListResponse(items=page_items, next_cursor=next_cursor, has_more=has_more)

    async def _resolve_artifact(
        self, user: AuthenticatedUser, req: PostCreateRequest
    ) -> SharedArtifactRef | None:
        if req.artifact_kind == "none" or not req.artifact_source_id:
            return None

        if req.artifact_kind == "syllabus" and self.syllabus_repo is not None:
            getter = getattr(self.syllabus_repo, "get", None) or getattr(
                self.syllabus_repo, "get_syllabus", None
            )
            syl: Syllabus | None = (
                await getter(user.uid, req.artifact_source_id) if getter else None
            )
            if syl is None:
                raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Syllabus not found")
            return SharedArtifactRef(
                kind="syllabus",
                source_id=syl.id,
                title=syl.name[:160],
                subtitle=f"{len(syl.tree)} modules",
                snapshot_payload={
                    "name": syl.name,
                    "tree": [t.model_dump(mode="json") for t in syl.tree],
                    "metadata": syl.metadata.model_dump(mode="json"),
                },
                fork_count=0,
            )

        if req.artifact_kind == "document" and self.doc_repo is not None:
            doc = await self.doc_repo.get(user.uid, req.artifact_source_id)
            if doc is None:
                raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Document not found")
            ready_statuses = {
                DocumentStatus.INDEXED,
                DocumentStatus.OCR_COMPLETE,
                DocumentStatus.UPLOADED,
                "ready",
            }
            if str(doc.status) not in {str(s) for s in ready_statuses}:
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST, detail="Document is still processing"
                )
            pages_label = f"{doc.page_count} pages indexed" if doc.page_count else "Ready document"
            return SharedArtifactRef(
                kind="document",
                source_id=doc.id,
                title=doc.filename[:160],
                subtitle=pages_label,
                snapshot_payload={
                    "filename": doc.filename,
                    "page_count": doc.page_count,
                    "mime_type": doc.mime_type,
                    "storage_path": doc.storage_path,
                },
                fork_count=0,
            )

        return None

    async def create_post(self, user: AuthenticatedUser, req: PostCreateRequest) -> CommunityPost:
        enforce_write_access(user)
        check_rate_limit(user.uid, "post")

        circles = await self.repo.ensure_default_circles()
        circle = next((c for c in circles if c.id == req.circle_id), None)
        if circle is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Circle not found")

        profile = await self.repo.get_profile(user.uid)
        username = (
            (profile.username if profile else None)
            or user.username
            or (user.email.split("@")[0] if user.email else "scholar")
        ).lstrip("@")
        display_name = (profile.display_name if profile else None) or user.name or username
        college = (profile.college if profile else None) or "Independent Scholar"
        avatar_url = (profile.avatar_url if profile else None) or user.picture

        artifact = await self._resolve_artifact(user, req)
        post = CommunityPost(
            id=f"post_{uuid4().hex[:12]}",
            circle_id=circle.id,
            circle_name=circle.name,
            author_id=user.uid,
            author_username=username,
            author_display_name=display_name,
            author_avatar_url=avatar_url,
            author_college=college,
            title=req.title.strip(),
            body=req.body.strip(),
            flair=req.flair,
            tags=sanitize_tags(req.tags),
            artifact=artifact,
            created_at=datetime.now(UTC),
        )
        return await self.repo.create_post(post)

    async def delete_post(self, user: AuthenticatedUser, post_id: str) -> None:
        enforce_write_access(user)
        post = await self.repo.get_post(post_id)
        if post is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Post not found")
        circles = await self.repo.ensure_default_circles()
        circle = next((c for c in circles if c.id == post.circle_id), None)
        is_circle_admin = bool(
            circle and (user.uid in circle.admin_ids or circle.created_by == user.uid)
        )
        if post.author_id != user.uid and user.role != "admin" and not is_circle_admin:
            raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Not authorized to delete post")
        await self.repo.soft_delete_post(post_id)

    async def vote_post(
        self, user: AuthenticatedUser, post_id: str, value: Literal[-1, 0, 1]
    ) -> VoteResponse:
        enforce_write_access(user)
        res = await self.repo.set_vote(post_id, user.uid, value)
        if res is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Post not found")
        return res

    async def toggle_bookmark(self, user: AuthenticatedUser, post_id: str) -> BookmarkResponse:
        enforce_write_access(user)
        post = await self.repo.get_post(post_id)
        if post is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Post not found")
        return await self.repo.toggle_bookmark(post_id, user.uid)

    async def fork_post_artifact(self, user: AuthenticatedUser, post_id: str) -> dict[str, Any]:
        enforce_write_access(user)
        post = await self.repo.get_post(post_id)
        if post is None or post.artifact is None or post.artifact.kind == "none":
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Shared artifact not found")

        if post.artifact.kind == "syllabus" and post.artifact.snapshot_payload:
            if self.syllabus_repo is None:
                raise HTTPException(
                    status.HTTP_503_SERVICE_UNAVAILABLE, detail="Syllabus storage unavailable"
                )
            snap = post.artifact.snapshot_payload
            raw_tree = [Topic.model_validate(t) for t in snap.get("tree") or []]
            clean_tree = _reset_topic_manual_status(raw_tree)
            meta = SyllabusMetadata.model_validate(snap.get("metadata") or {})
            now = datetime.now(UTC)
            new_syl = Syllabus(
                id=f"syl_{uuid4().hex[:12]}",
                user_id=user.uid,
                name=f"{snap.get('name') or post.artifact.title} (via @{post.author_username})",
                raw_text="",
                tree=clean_tree,
                metadata=meta,
                created_at=now,
                updated_at=now,
            )
            saver = getattr(self.syllabus_repo, "create", None) or getattr(
                self.syllabus_repo, "save_syllabus", None
            )
            if saver is None:
                raise HTTPException(
                    status.HTTP_503_SERVICE_UNAVAILABLE, detail="Syllabus save unavailable"
                )
            await saver(new_syl)
            await self.repo.increment_artifact_fork_count(post_id)
            return {
                "kind": "syllabus",
                "created_id": new_syl.id,
                "redirect_url": "/syllabus",
            }

        if post.artifact.kind == "document":
            snap = post.artifact.snapshot_payload or {}
            storage_path = snap.get("storage_path")
            mime_type = str(snap.get("mime_type") or "application/pdf")
            if not storage_path or self.storage is None:
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST,
                    detail="Document binary is private or unavailable for download.",
                )
            if not await self.storage.blob_exists(str(storage_path)):
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST,
                    detail="Document binary is private or unavailable for download.",
                )
            auth = await self.storage.authorize_upload(
                storage_path=str(storage_path),
                mime_type=mime_type,
                ttl_seconds=300,
            )
            await self.repo.increment_artifact_fork_count(post_id)
            return {
                "kind": "document",
                "download_url": auth.upload_url,
                "filename": snap.get("filename") or post.artifact.title,
            }

        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Unsupported artifact kind")

    async def report_post(
        self, user: AuthenticatedUser, post_id: str, reason: str
    ) -> dict[str, str]:
        enforce_write_access(user)
        post = await self.repo.get_post(post_id)
        if post is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Post not found")
        report_id = await self.repo.create_report(post_id, user.uid, reason)
        return {"report_id": report_id, "status": "open"}

    async def list_comments(self, post_id: str) -> list[Comment]:
        post = await self.repo.get_post(post_id)
        if post is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Post not found")
        return await self.repo.list_comments(post_id)

    async def add_comment(self, user: AuthenticatedUser, post_id: str, body: str) -> Comment:
        enforce_write_access(user)
        check_rate_limit(user.uid, "comment")
        post = await self.repo.get_post(post_id)
        if post is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Post not found")

        profile = await self.repo.get_profile(user.uid)
        username = (
            (profile.username if profile else None)
            or user.username
            or (user.email.split("@")[0] if user.email else "scholar")
        ).lstrip("@")
        display_name = (profile.display_name if profile else None) or user.name or username
        avatar_url = (profile.avatar_url if profile else None) or user.picture

        comment = Comment(
            id=f"cmt_{uuid4().hex[:12]}",
            post_id=post_id,
            author_id=user.uid,
            author_username=username,
            author_display_name=display_name,
            author_avatar_url=avatar_url,
            body=body.strip(),
            created_at=datetime.now(UTC),
        )
        return await self.repo.add_comment(comment)

    # ------- Scholars & Friendships -------

    async def list_scholars(
        self,
        *,
        user: AuthenticatedUser,
        search: str | None = None,
        college: str | None = None,
        my_campus: bool = False,
        limit: int = 30,
    ) -> list[ScholarListItem]:
        caller_profile = await self.repo.get_profile(user.uid)
        target_college = caller_profile.college if (my_campus and caller_profile) else college
        profiles = await self.repo.list_profiles(
            query=search, college=target_college, limit=limit + 5
        )
        # Include registered Polaris users with usernames who haven't completed campus profile yet
        known_uids = {p.user_id for p in profiles}
        for rec in await self.user_repo.list_users(limit=100):
            if rec.is_banned or not rec.username or rec.uid in known_uids:
                continue
            p = CommunityProfile(
                user_id=rec.uid,
                username=rec.username.lstrip("@").lower(),
                display_name=rec.display_name or rec.username,
                avatar_url=rec.photo_url,
            )
            q = (search or "").strip().lower()
            if q and not (q in p.username.lower() or q in p.display_name.lower()):
                continue
            if target_college and target_college.strip().lower() not in p.college.lower():
                continue
            profiles.append(p)
            known_uids.add(rec.uid)

        friendships = await self.repo.list_friendships(user.uid)
        status_by_peer: dict[str, tuple[str, str]] = {}
        for f in friendships:
            users = f.get("users") or []
            peer_id = next((u for u in users if u != user.uid), None)
            if not peer_id:
                continue
            st = str(f.get("status") or "")
            pair_id = str(f.get("pair_id") or "")
            if st == "accepted":
                status_by_peer[peer_id] = ("friends", pair_id)
            elif st == "pending":
                conn_status = (
                    "pending_sent" if f.get("requester_id") == user.uid else "pending_received"
                )
                status_by_peer[peer_id] = (conn_status, pair_id)

        items: list[ScholarListItem] = []
        for p in profiles:
            if p.user_id == user.uid:
                continue
            conn_st, pair_id = status_by_peer.get(p.user_id, ("none", ""))
            items.append(
                ScholarListItem(
                    **p.model_dump(),
                    connection_status=conn_st,  # type: ignore[arg-type]
                    pair_id=pair_id or None,
                )
            )
        return items[:limit]

    async def list_friends(self, user: AuthenticatedUser) -> list[FriendConnection]:
        friendships = await self.repo.list_friendships(user.uid)
        results: list[FriendConnection] = []
        for f in friendships:
            st = str(f.get("status") or "")
            if st == "declined":
                continue
            users = f.get("users") or []
            peer_id = next((u for u in users if u != user.uid), None)
            if not peer_id:
                continue

            peer_prof = await self.repo.get_profile(peer_id)
            if peer_prof is None:
                user_rec = await self.user_repo.get(peer_id)
                if user_rec is None:
                    continue
                peer_username = (user_rec.username or peer_id).lstrip("@")
                peer_display = user_rec.display_name or peer_username
                peer_avatar = user_rec.photo_url
                peer_college = "Independent Scholar"
                peer_course = "Computer Science"
            else:
                peer_username = peer_prof.username
                peer_display = peer_prof.display_name
                peer_avatar = peer_prof.avatar_url
                peer_college = peer_prof.college
                peer_course = peer_prof.course

            conn_status: Literal["friends", "pending_sent", "pending_received"]
            if st == "accepted":
                conn_status = "friends"
            elif f.get("requester_id") == user.uid:
                conn_status = "pending_sent"
            else:
                conn_status = "pending_received"

            updated_raw = f.get("updated_at")
            updated_dt = (
                datetime.fromisoformat(str(updated_raw)) if updated_raw else datetime.now(UTC)
            )
            results.append(
                FriendConnection(
                    pair_id=str(f["pair_id"]),
                    peer_user_id=peer_id,
                    peer_username=peer_username,
                    peer_display_name=peer_display,
                    peer_avatar_url=peer_avatar,
                    peer_college=peer_college,
                    peer_course=peer_course,
                    status=conn_status,
                    updated_at=updated_dt,
                )
            )
        results.sort(key=lambda c: c.updated_at, reverse=True)
        return results

    async def send_friend_request(
        self, user: AuthenticatedUser, target_username: str
    ) -> FriendConnection:
        enforce_write_access(user)
        clean_target = target_username.strip().lstrip("@").lower()
        caller_handle = (user.username or "").strip().lstrip("@").lower()
        if caller_handle and clean_target == caller_handle:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, detail="Cannot send a friend request to yourself"
            )
        target_prof = await self.repo.get_profile_by_username(clean_target)
        target_uid: str | None = target_prof.user_id if target_prof else None
        target_display = target_prof.display_name if target_prof else clean_target
        target_avatar = target_prof.avatar_url if target_prof else None
        target_college = target_prof.college if target_prof else "Independent Scholar"
        target_course = target_prof.course if target_prof else "Computer Science"

        if target_uid is None:
            rec = await self.user_repo.get_by_username(clean_target)
            if rec is None:
                raise HTTPException(
                    status.HTTP_404_NOT_FOUND, detail=f"Scholar @{clean_target} not found"
                )
            target_uid = rec.uid
            target_display = rec.display_name or clean_target
            target_avatar = rec.photo_url

        if target_uid == user.uid:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST, detail="Cannot send a friend request to yourself"
            )

        pair_id = build_friendship_pair_id(user.uid, target_uid)
        existing = await self.repo.get_friendship(pair_id)
        if existing and existing.get("status") in ("accepted", "pending"):
            raise HTTPException(
                status.HTTP_409_CONFLICT, detail="Friend request or connection already exists"
            )

        saved = await self.repo.upsert_friendship(
            pair_id=pair_id,
            users=[user.uid, target_uid],
            requester_id=user.uid,
            addressee_id=target_uid,
            status="pending",
        )
        return FriendConnection(
            pair_id=pair_id,
            peer_user_id=target_uid,
            peer_username=clean_target,
            peer_display_name=target_display,
            peer_avatar_url=target_avatar,
            peer_college=target_college,
            peer_course=target_course,
            status="pending_sent",
            updated_at=datetime.fromisoformat(str(saved["updated_at"])),
        )

    async def respond_friend_request(
        self,
        user: AuthenticatedUser,
        pair_id: str,
        action: Literal["accept", "decline"],
    ) -> dict[str, str]:
        enforce_write_access(user)
        existing = await self.repo.get_friendship(pair_id)
        if existing is None or user.uid not in (existing.get("users") or []):
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Friend request not found")
        if existing.get("addressee_id") != user.uid:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN, detail="Only the recipient can respond to this request"
            )

        if action == "decline":
            await self.repo.delete_friendship(pair_id)
            return {"pair_id": pair_id, "status": "declined"}

        await self.repo.upsert_friendship(
            pair_id=pair_id,
            users=list(existing["users"]),
            requester_id=str(existing["requester_id"]),
            addressee_id=str(existing["addressee_id"]),
            status="accepted",
        )
        return {"pair_id": pair_id, "status": "friends"}

    async def remove_friend(self, user: AuthenticatedUser, pair_id: str) -> None:
        enforce_write_access(user)
        existing = await self.repo.get_friendship(pair_id)
        if existing is None or user.uid not in (existing.get("users") or []):
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Connection not found")
        await self.repo.delete_friendship(pair_id)

    async def get_trending(self, user: AuthenticatedUser) -> TrendingResponse:
        viewer_uid = None if user.is_demo else user.uid
        posts = await self.repo.list_posts(user_id=viewer_uid, limit=100)
        circles = await self.list_circles(viewer_uid)
        top_circles = sorted(circles, key=lambda c: c.members_count, reverse=True)
        ranked_posts = sort_posts(posts, "hot")[:10]
        return TrendingResponse(
            tags=extract_trending_tags(posts, limit=10),
            top_circles=top_circles,
            ranked_posts=ranked_posts,
        )

    # ------- Persistent Community Chat -------

    async def _resolve_channel_id(self, raw_channel_id: str) -> tuple[str, Circle | None]:
        channel_id = (raw_channel_id or "commons").strip() or "commons"
        if channel_id == "commons":
            return "commons", None
        circles = await self.repo.ensure_default_circles()
        circle = next((c for c in circles if c.id == channel_id), None)
        if circle is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Circle not found")
        return circle.id, circle

    async def list_chat_messages(
        self, channel_id: str = "commons", limit: int = 50
    ) -> list[CommunityChatMessage]:
        resolved_id, _ = await self._resolve_channel_id(channel_id)
        return await self.repo.list_chat_messages(resolved_id, limit=min(max(1, limit), 200))

    async def send_chat_message(
        self, user: AuthenticatedUser, req: CommunityChatCreateRequest
    ) -> CommunityChatMessage:
        enforce_write_access(user)
        check_rate_limit(user.uid, "comment")
        resolved_id, _ = await self._resolve_channel_id(req.channel_id)

        body = req.body.strip()
        if not body:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Message cannot be empty")

        profile = await self.repo.get_profile(user.uid)
        username = (
            (profile.username if profile else None)
            or user.username
            or (user.email.split("@")[0] if user.email else "scholar")
        ).lstrip("@")
        display_name = (profile.display_name if profile else None) or user.name or username
        avatar_url = (profile.avatar_url if profile else None) or user.picture

        msg = CommunityChatMessage(
            id=f"chat_{uuid4().hex[:12]}",
            channel_id=resolved_id,
            author_id=user.uid,
            author_username=username,
            author_display_name=display_name,
            author_avatar_url=avatar_url,
            body=body,
            created_at=datetime.now(UTC),
        )
        return await self.repo.add_chat_message(msg)

    async def delete_chat_message(
        self, user: AuthenticatedUser, channel_id: str, message_id: str
    ) -> None:
        enforce_write_access(user)
        resolved_id, circle = await self._resolve_channel_id(channel_id)
        msg = await self.repo.get_chat_message(resolved_id, message_id)
        if msg is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Message not found")
        is_circle_admin = bool(
            circle and (user.uid in circle.admin_ids or circle.created_by == user.uid)
        )
        if msg.author_id != user.uid and user.role != "admin" and not is_circle_admin:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN, detail="Not authorized to delete message"
            )
        await self.repo.delete_chat_message(resolved_id, message_id)
