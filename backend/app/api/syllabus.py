from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from fastapi.responses import StreamingResponse

from app.core.deps import CurrentUser, enforce_demo_quota
from app.core.firebase import get_firestore, is_initialized
from app.models.syllabus import (
    CoverageComputeRequest,
    SyllabusCoverage,
    SyllabusCreateRequest,
    SyllabusListResponse,
    SyllabusResponse,
    TopicStatusOverrideRequest,
    TreePatchRequest,
)
from app.repositories.document_repo import DocumentRepository
from app.repositories.page_repo import PageRepository
from app.repositories.syllabus_repo import SyllabusRepository
from app.services.syllabus_service import (
    SyllabusNotFoundError,
    SyllabusService,
    SyllabusValidationError,
)

MAX_SYLLABUS_BYTES = 20 * 1024 * 1024  # 20 MB

router = APIRouter(prefix="/api/syllabus", tags=["syllabus"])


async def read_upload_with_limit(file: UploadFile, max_bytes: int = MAX_SYLLABUS_BYTES) -> bytes:
    chunks: list[bytes] = []
    total = 0
    while chunk := await file.read(1024 * 1024):  # 1 MiB chunks
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(
                status_code=413,
                detail=f"File exceeds maximum allowed size of {max_bytes // (1024 * 1024)} MB.",
            )
        chunks.append(chunk)
    return b"".join(chunks)


def get_syllabus_service(request: Request) -> SyllabusService:
    if not is_initialized():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, detail="Firestore backend unavailable"
        )

    from app.main import get_rag_service_singleton

    rag_service = getattr(request.app.state, "rag_service", None) or get_rag_service_singleton()
    if not rag_service:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail="RAG system unavailable")

    return SyllabusService(
        syllabus_repo=SyllabusRepository(get_firestore()),
        doc_repo=DocumentRepository(get_firestore()),
        page_repo=PageRepository(get_firestore()),
        qdrant_repo=rag_service._qdrant_repo,
        embedder=rag_service._embedder,
        groq=rag_service._groq,
    )


SyllabusServiceDep = Annotated[SyllabusService, Depends(get_syllabus_service)]


@router.post("", response_model=SyllabusResponse, status_code=status.HTTP_201_CREATED)
async def create_syllabus(
    body: SyllabusCreateRequest,
    user: CurrentUser,
    service: SyllabusServiceDep,
) -> SyllabusResponse:
    try:
        syllabus = await service.create_syllabus(
            user_id=user.uid,
            name=body.name,
            syllabus_text=body.syllabus_text,
            document_id=body.document_id,
        )
        return SyllabusResponse.model_validate(syllabus, from_attributes=True)
    except SyllabusValidationError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/upload", response_model=SyllabusResponse, status_code=status.HTTP_201_CREATED)
async def upload_syllabus(
    user: CurrentUser,
    service: SyllabusServiceDep,
    name: str = Form(...),
    file: UploadFile = File(...),
) -> SyllabusResponse:
    """Uploads a syllabus file (PDF, TXT, MD, or image) and extracts structured module blocks."""
    enforce_demo_quota(user, "upload")
    raw_bytes = await read_upload_with_limit(file)
    if not raw_bytes:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Uploaded file is empty")

    extracted_text = ""
    filename = (file.filename or "").lower()
    content_type = (file.content_type or "").lower()

    IMAGE_EXTENSIONS = (".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tiff", ".gif")
    is_image = filename.endswith(IMAGE_EXTENSIONS) or content_type.startswith("image/")

    if is_image:
        from app.services.image_transcriber import transcribe_image_bytes

        mime = content_type if content_type.startswith("image/") else "image/jpeg"
        try:
            extracted_text = await transcribe_image_bytes(raw_bytes, mime_type=mime)
        except RuntimeError:
            extracted_text = ""
    elif filename.endswith(".pdf"):
        from app.services.image_transcriber import extract_pdf_hybrid_text

        extracted_text = await extract_pdf_hybrid_text(raw_bytes)
    else:
        extracted_text = raw_bytes.decode("utf-8", errors="replace").strip()

    if not extracted_text or len(extracted_text.strip()) < 10:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail=(
                "Could not extract readable text from the uploaded photo or document. "
                "Please make sure the syllabus image is clear and legible, or paste the syllabus text directly."
            ),
        )

    try:
        syllabus = await service.create_syllabus(
            user_id=user.uid,
            name=name.strip() or (file.filename or "Uploaded Syllabus"),
            syllabus_text=extracted_text,
        )
        return SyllabusResponse.model_validate(syllabus, from_attributes=True)
    except SyllabusValidationError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("", response_model=SyllabusListResponse)
async def list_syllabi(
    user: CurrentUser,
    service: SyllabusServiceDep,
) -> SyllabusListResponse:
    items = await service.list_syllabi(user.uid)
    return SyllabusListResponse(
        items=[SyllabusResponse.model_validate(item, from_attributes=True) for item in items]
    )


@router.get("/{syllabus_id}", response_model=SyllabusResponse)
async def get_syllabus(
    syllabus_id: str,
    user: CurrentUser,
    service: SyllabusServiceDep,
) -> SyllabusResponse:
    syllabus = await service.get_syllabus(user.uid, syllabus_id)
    if not syllabus:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Syllabus not found")
    return SyllabusResponse.model_validate(syllabus, from_attributes=True)


@router.delete("/{syllabus_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_syllabus(
    syllabus_id: str,
    user: CurrentUser,
    service: SyllabusServiceDep,
) -> None:
    syllabus = await service.get_syllabus(user.uid, syllabus_id)
    if not syllabus:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Syllabus not found")
    await service.delete_syllabus(user.uid, syllabus_id)


@router.patch("/{syllabus_id}/tree", response_model=SyllabusResponse)
async def patch_syllabus_tree(
    syllabus_id: str,
    body: TreePatchRequest,
    user: CurrentUser,
    service: SyllabusServiceDep,
) -> SyllabusResponse:
    if not body.tree:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Syllabus tree cannot be empty")
    updated = await service.update_tree(user.uid, syllabus_id, body.tree)
    if not updated:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Syllabus not found")
    return SyllabusResponse.model_validate(updated, from_attributes=True)


@router.patch("/{syllabus_id}/topics/{topic_id}/status", response_model=SyllabusResponse)
async def patch_topic_status(
    syllabus_id: str,
    topic_id: str,
    body: TopicStatusOverrideRequest,
    user: CurrentUser,
    service: SyllabusServiceDep,
) -> SyllabusResponse:
    updated = await service.update_topic_manual_status(
        user.uid, syllabus_id, topic_id, body.manual_status
    )
    if not updated:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Syllabus or topic not found")
    return SyllabusResponse.model_validate(updated, from_attributes=True)


@router.post("/{syllabus_id}/coverage", response_model=SyllabusCoverage)
async def compute_coverage(
    syllabus_id: str,
    user: CurrentUser,
    service: SyllabusServiceDep,
    body: CoverageComputeRequest | None = None,
    document_ids: list[str] | None = None,
    similarity_threshold: float | None = None,
    retrieval_weight: float | None = None,
    llm_weight: float | None = None,
    force_recompute: bool = False,
) -> SyllabusCoverage:
    req = body.model_copy() if body is not None else CoverageComputeRequest()
    if document_ids is not None:
        req.document_ids = document_ids
    if similarity_threshold is not None:
        req.similarity_threshold = similarity_threshold
    if retrieval_weight is not None:
        req.retrieval_weight = retrieval_weight
    if llm_weight is not None:
        req.llm_weight = llm_weight
    if force_recompute:
        req.force_recompute = True

    try:
        return await service.compute_coverage(
            user_id=user.uid,
            syllabus_id=syllabus_id,
            request=req,
        )
    except SyllabusNotFoundError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except SyllabusValidationError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/{syllabus_id}/coverage/stream")
async def stream_coverage_route(
    syllabus_id: str,
    user: CurrentUser,
    service: SyllabusServiceDep,
    body: CoverageComputeRequest | None = None,
) -> StreamingResponse:
    req = body or CoverageComputeRequest()
    syllabus = await service.get_syllabus(user.uid, syllabus_id)
    if not syllabus:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=f"Syllabus {syllabus_id} not found")

    async def event_generator() -> AsyncIterator[str]:
        try:
            async for evt in service.stream_coverage(user.uid, syllabus_id, req):
                event_name = evt["event"]
                payload_json = json.dumps(evt["data"])
                yield f"event: {event_name}\ndata: {payload_json}\n\n"
        except Exception as exc:
            err_payload = json.dumps({"detail": str(exc)})
            yield f"event: error\ndata: {err_payload}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/{syllabus_id}/coverage", response_model=SyllabusCoverage)
async def get_coverage(
    syllabus_id: str,
    user: CurrentUser,
    service: SyllabusServiceDep,
) -> SyllabusCoverage:
    coverage = await service.get_coverage_with_staleness(user.uid, syllabus_id)
    if not coverage:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND, detail="Syllabus coverage not calculated yet"
        )
    return coverage
