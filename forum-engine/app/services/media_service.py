from __future__ import annotations

import re
from uuid import UUID, uuid4

import boto3
from botocore.config import Config as BotoConfig

from app.config import Settings
from app.core.errors import AppError

ALLOWED_IMAGE_MIMES: dict[str, str] = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
}
_PRESIGN_TTL_SECONDS = 300


def create_presigned_upload(
    *,
    user_id: UUID,
    filename: str,
    mime: str,
    size_bytes: int,
    settings: Settings,
) -> dict[str, object]:
    clean_mime = mime.strip().lower()
    if clean_mime not in ALLOWED_IMAGE_MIMES:
        raise AppError(
            "UNSUPPORTED_MEDIA_TYPE",
            "Only JPEG, PNG, WebP, and GIF images are allowed",
            415,
        )

    if size_bytes <= 0 or size_bytes > settings.max_upload_bytes:
        raise AppError(
            "FILE_TOO_LARGE",
            f"Upload size must be between 1 byte and {settings.max_upload_bytes} bytes",
            413,
        )

    safe_stem = re.sub(r"[^a-zA-Z0-9_-]", "_", filename.rsplit(".", 1)[0])[:48] or "image"
    ext = ALLOWED_IMAGE_MIMES[clean_mime]
    object_key = f"uploads/{user_id}/{uuid4().hex}_{safe_stem}.{ext}"

    s3_client = boto3.client(
        "s3",
        endpoint_url=settings.s3_public_endpoint_url or settings.s3_endpoint_url,
        aws_access_key_id=settings.s3_access_key_id,
        aws_secret_access_key=settings.s3_secret_access_key,
        region_name=settings.s3_region,
        config=BotoConfig(signature_version="s3v4"),
    )

    upload_url = s3_client.generate_presigned_url(
        ClientMethod="put_object",
        Params={
            "Bucket": settings.s3_bucket_name,
            "Key": object_key,
            "ContentType": clean_mime,
        },
        ExpiresIn=_PRESIGN_TTL_SECONDS,
    )

    return {
        "upload_url": upload_url,
        "object_key": object_key,
        "expires_in": _PRESIGN_TTL_SECONDS,
        "content_type": clean_mime,
    }
