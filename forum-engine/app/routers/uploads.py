from __future__ import annotations

from fastapi import APIRouter, Depends

from app.config import Settings, get_settings
from app.core.deps import AuthUser, get_current_user
from app.core.rate_limit import rate_limit
from app.schemas.community import PresignUploadRequest, PresignUploadResponse
from app.services.media_service import create_presigned_upload

router = APIRouter(prefix="/api/v1/uploads", tags=["Uploads"])


@router.post(
    "/presign",
    response_model=PresignUploadResponse,
    dependencies=[Depends(rate_limit("uploads_presign", 15, 600))],
)
async def presign_upload_route(
    body: PresignUploadRequest,
    user: AuthUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
) -> PresignUploadResponse:
    data = create_presigned_upload(
        user_id=user.id,
        filename=body.filename,
        mime=body.mime,
        size_bytes=body.size_bytes,
        settings=settings,
    )
    return PresignUploadResponse(**data)
