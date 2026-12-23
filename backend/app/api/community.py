from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status

from app.core.config import get_settings
from app.core.deps import CurrentUser
from app.core.firebase import get_firestore
from app.models.community import (
    ActivePresenceSummary,
    BookmarkResponse,
    Circle,
    CircleCreateRequest,
    Comment,
    CommentCreateRequest,
    CommunityChatCreateRequest,
    CommunityChatMessage,
    CommunityPost,
    CommunityProfile,
    CommunityProfileUpsertRequest,
    CommunityStatsResponse,
    FriendConnection,
    FriendRequestCreate,
    FriendRespondRequest,
    PostCreateRequest,
    PostListResponse,
    PresenceHeartbeatRequest,
    ReportCreateRequest,
    ScholarListItem,
    SortMode,
    TrendingResponse,
    VoteRequest,
    VoteResponse,
)
from app.repositories.community_repo import CommunityRepository
from app.repositories.document_repo import DocumentRepository
from app.repositories.syllabus_repo import SyllabusRepository
from app.repositories.user_repo import UserRepository
from app.services.community_service import (
    CommunityService,
    get_active_presence,
    record_presence,
)
from app.services.storage_service import StorageService

router = APIRouter(prefix="/api/community", tags=["community"])


def get_community_service() -> CommunityService:
    settings = get_settings()
    db = get_firestore()
    return CommunityService(
        repo=CommunityRepository(db),
        syllabus_repo=SyllabusRepository(db),
        doc_repo=DocumentRepository(db),
        user_repo=UserRepository(),
        storage=StorageService(
            bucket_name=settings.supabase_storage_bucket,
            storage_dir=settings.storage_dir,
        ),
    )


CommService = Annotated[CommunityService, Depends(get_community_service)]


@router.get("/stats", response_model=CommunityStatsResponse)
async def get_community_stats(_request: Request, service: CommService) -> CommunityStatsResponse:
    return await service.get_stats()


@router.get("/profile/me", response_model=CommunityProfile)
async def get_my_profile(user: CurrentUser, service: CommService) -> CommunityProfile:
    return await service.get_or_create_profile(user)


@router.put("/profile/me", response_model=CommunityProfile)
async def upsert_my_profile(
    body: CommunityProfileUpsertRequest,
    user: CurrentUser,
    service: CommService,
) -> CommunityProfile:
    return await service.upsert_profile(user, body)


@router.get("/circles", response_model=list[Circle])
async def list_circles(user: CurrentUser, service: CommService) -> list[Circle]:
    return await service.list_circles(None if user.is_demo else user.uid)


@router.post("/circles", response_model=Circle, status_code=status.HTTP_201_CREATED)
async def create_circle(
    body: CircleCreateRequest,
    user: CurrentUser,
    service: CommService,
) -> Circle:
    return await service.create_circle(user, body)


@router.delete("/circles/{circle_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_circle(
    circle_id: str,
    user: CurrentUser,
    service: CommService,
) -> None:
    await service.delete_circle(user, circle_id)


@router.post("/circles/{circle_id}/join")
async def toggle_join_circle(
    circle_id: str,
    user: CurrentUser,
    service: CommService,
) -> dict[str, Any]:
    return await service.toggle_join_circle(user, circle_id)


@router.get("/posts", response_model=PostListResponse)
async def list_posts(
    user: CurrentUser,
    service: CommService,
    circle_id: str | None = Query(default=None),
    flair: str | None = Query(default=None),
    tag: str | None = Query(default=None),
    search: str | None = Query(default=None, max_length=120),
    bookmarked: bool = Query(default=False),
    sort: SortMode = Query(default="hot"),
    limit: int = Query(default=20, ge=1, le=50),
    cursor: str | None = Query(default=None),
) -> PostListResponse:
    return await service.list_posts(
        user=user,
        circle_id=circle_id,
        flair=flair,
        tag=tag,
        search=search,
        bookmarked=bookmarked,
        sort=sort,
        limit=limit,
        cursor=cursor,
    )


@router.post("/posts", response_model=CommunityPost, status_code=status.HTTP_201_CREATED)
async def create_post(
    body: PostCreateRequest,
    user: CurrentUser,
    service: CommService,
) -> CommunityPost:
    return await service.create_post(user, body)


@router.delete("/posts/{post_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_post(post_id: str, user: CurrentUser, service: CommService) -> None:
    await service.delete_post(user, post_id)


@router.post("/posts/{post_id}/vote", response_model=VoteResponse)
async def vote_post(
    post_id: str,
    body: VoteRequest,
    user: CurrentUser,
    service: CommService,
) -> VoteResponse:
    return await service.vote_post(user, post_id, body.value)


@router.post("/posts/{post_id}/bookmark", response_model=BookmarkResponse)
async def toggle_bookmark(
    post_id: str,
    user: CurrentUser,
    service: CommService,
) -> BookmarkResponse:
    return await service.toggle_bookmark(user, post_id)


@router.post("/posts/{post_id}/fork")
async def fork_post_artifact(
    post_id: str,
    user: CurrentUser,
    service: CommService,
) -> dict[str, Any]:
    return await service.fork_post_artifact(user, post_id)


@router.post("/posts/{post_id}/report", status_code=status.HTTP_201_CREATED)
async def report_post(
    post_id: str,
    body: ReportCreateRequest,
    user: CurrentUser,
    service: CommService,
) -> dict[str, str]:
    return await service.report_post(user, post_id, body.reason)


@router.get("/posts/{post_id}/comments", response_model=list[Comment])
async def list_comments(
    post_id: str,
    _user: CurrentUser,
    service: CommService,
) -> list[Comment]:
    return await service.list_comments(post_id)


@router.post(
    "/posts/{post_id}/comments",
    response_model=Comment,
    status_code=status.HTTP_201_CREATED,
)
async def add_comment(
    post_id: str,
    body: CommentCreateRequest,
    user: CurrentUser,
    service: CommService,
) -> Comment:
    return await service.add_comment(user, post_id, body.body)


@router.get("/scholars", response_model=list[ScholarListItem])
async def list_scholars(
    user: CurrentUser,
    service: CommService,
    search: str | None = Query(default=None, max_length=120),
    college: str | None = Query(default=None, max_length=120),
    my_campus: bool = Query(default=False),
    limit: int = Query(default=30, ge=1, le=60),
) -> list[ScholarListItem]:
    return await service.list_scholars(
        user=user,
        search=search,
        college=college,
        my_campus=my_campus,
        limit=limit,
    )


@router.get("/friends", response_model=list[FriendConnection])
async def list_friends(user: CurrentUser, service: CommService) -> list[FriendConnection]:
    if user.is_demo:
        return []
    return await service.list_friends(user)


@router.post(
    "/friends/request",
    response_model=FriendConnection,
    status_code=status.HTTP_201_CREATED,
)
async def send_friend_request(
    body: FriendRequestCreate,
    user: CurrentUser,
    service: CommService,
) -> FriendConnection:
    return await service.send_friend_request(user, body.target_username)


@router.post("/friends/{pair_id}/respond")
async def respond_friend_request(
    pair_id: str,
    body: FriendRespondRequest,
    user: CurrentUser,
    service: CommService,
) -> dict[str, str]:
    return await service.respond_friend_request(user, pair_id, body.action)


@router.delete("/friends/{pair_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_friend(pair_id: str, user: CurrentUser, service: CommService) -> None:
    await service.remove_friend(user, pair_id)


@router.get("/trending", response_model=TrendingResponse)
async def get_trending(user: CurrentUser, service: CommService) -> TrendingResponse:
    return await service.get_trending(user)


@router.post("/presence/heartbeat", response_model=ActivePresenceSummary)
async def presence_heartbeat(
    body: PresenceHeartbeatRequest,
    user: CurrentUser,
    service: CommService,
) -> ActivePresenceSummary:
    if user.is_banned:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Account suspended.")
    profile = await service.repo.get_profile(user.uid) if not user.is_demo else None
    username = (
        (profile.username if profile else None)
        or user.username
        or (user.email.split("@")[0] if user.email else user.uid)
    )
    display_name = (profile.display_name if profile else None) or user.name or username
    return record_presence(user.uid, username, display_name, body)


@router.get("/presence/active", response_model=ActivePresenceSummary)
async def active_presence(
    _user: CurrentUser,
    circle_id: str | None = Query(default=None),
) -> ActivePresenceSummary:
    return get_active_presence(circle_id)


@router.get("/chat", response_model=list[CommunityChatMessage])
async def list_chat_messages(
    _user: CurrentUser,
    service: CommService,
    channel_id: str = Query(default="commons", max_length=80),
    limit: int = Query(default=50, ge=1, le=200),
) -> list[CommunityChatMessage]:
    return await service.list_chat_messages(channel_id=channel_id, limit=limit)


@router.post("/chat", response_model=CommunityChatMessage, status_code=status.HTTP_201_CREATED)
async def send_chat_message(
    body: CommunityChatCreateRequest,
    user: CurrentUser,
    service: CommService,
) -> CommunityChatMessage:
    return await service.send_chat_message(user, body)


@router.delete("/chat/{message_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_chat_message(
    message_id: str,
    user: CurrentUser,
    service: CommService,
    channel_id: str = Query(default="commons", max_length=80),
) -> None:
    await service.delete_chat_message(user, channel_id, message_id)
