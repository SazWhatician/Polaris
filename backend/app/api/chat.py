import json
import re
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, HTTPException, Request, Response, status
from pydantic import BaseModel, Field
from sse_starlette.sse import EventSourceResponse

from app.core.deps import CurrentUser, enforce_demo_quota
from app.models.rag import ChatRequest
from app.repositories.chat_history_repo import (
    MAX_MESSAGES_PER_SESSION,
    ChatHistoryRepository,
    ChatSessionRecord,
)
from app.services.rag_service import RagService

router = APIRouter(prefix="/api/chat", tags=["chat"])
_SESSION_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,100}$")


class ChatSessionUpsertRequest(BaseModel):
    title: str = Field(default="Untitled Chat", max_length=160)
    model: str | None = Field(default=None, max_length=100)
    document_ids: list[str] = Field(default_factory=list, max_length=50)
    messages: list[dict[str, Any]] = Field(
        default_factory=list, max_length=MAX_MESSAGES_PER_SESSION
    )
    citation_count: int = Field(default=0, ge=0)
    created_at: str | None = None
    updated_at: str | None = None


def _get_rag_service(request: Request) -> RagService:
    svc = getattr(request.app.state, "rag_service", None)
    if svc is None:
        from app.main import get_rag_service_singleton

        svc = get_rag_service_singleton()
        if svc is not None:
            request.app.state.rag_service = svc
    if svc is None:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="RAG backend unavailable — check Qdrant / Groq config",
        )
    return svc


def _validate_session_id(session_id: str) -> str:
    if not _SESSION_ID_RE.match(session_id):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Invalid session id")
    return session_id


@router.get("/sessions", response_model=list[ChatSessionRecord])
async def list_chat_sessions(user: CurrentUser) -> list[ChatSessionRecord]:
    if user.is_demo:
        return []
    return await ChatHistoryRepository().list_sessions(user.uid)


@router.put("/sessions/{session_id}", response_model=ChatSessionRecord)
async def upsert_chat_session(
    session_id: str,
    body: ChatSessionUpsertRequest,
    user: CurrentUser,
) -> ChatSessionRecord:
    if user.is_demo:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Sign in to save chat history on the server.",
        )
    clean_id = _validate_session_id(session_id)
    now_iso = datetime.now(UTC).isoformat()
    record = ChatSessionRecord(
        id=clean_id,
        user_id=user.uid,
        title=body.title.strip() or "Untitled Chat",
        model=body.model,
        document_ids=body.document_ids,
        messages=body.messages,
        citation_count=body.citation_count,
        created_at=body.created_at or now_iso,
        updated_at=body.updated_at or now_iso,
    )
    return await ChatHistoryRepository().upsert_session(record)


@router.delete("/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_chat_session(session_id: str, user: CurrentUser) -> Response:
    if user.is_demo:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Sign in to manage saved chat history.",
        )
    clean_id = _validate_session_id(session_id)
    await ChatHistoryRepository().delete_session(user.uid, clean_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/sessions", status_code=status.HTTP_204_NO_CONTENT)
async def clear_chat_sessions(user: CurrentUser) -> Response:
    if user.is_demo:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Sign in to manage saved chat history.",
        )
    await ChatHistoryRepository().clear_sessions(user.uid)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/stream")
async def chat_stream(body: ChatRequest, user: CurrentUser, request: Request):
    """Stream a grounded answer as Server-Sent Events.

    Event types:
      * ``citations`` — one event, payload `{citations: [...]}` with retrieved chunks.
      * ``token`` — many events, payload `{content: "..."}` with one token chunk.
      * ``done`` — one event, payload `{}`. Marks end of stream.

    If the client disconnects mid-stream, the generator detects it and exits;
    Groq's stream is not explicitly cancelled here (best-effort).
    """
    enforce_demo_quota(user, "chat")
    rag = _get_rag_service(request)

    async def event_gen():
        async for event in rag.stream_answer(
            user_id=user.uid,
            question=body.question,
            document_ids=body.document_ids,
            top_k=body.top_k,
        ):
            if await request.is_disconnected():
                break
            yield {
                "event": str(event["type"]),
                "data": json.dumps(event),
            }

    return EventSourceResponse(event_gen())
