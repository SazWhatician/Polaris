"""Transcribes text from syllabus photos and scanned PDFs via vision LLMs."""

from __future__ import annotations

import base64
import io
import os
from typing import Any

import httpx
from PIL import Image, ImageOps

from app.core.config import get_settings
from app.core.logging import get_logger

log = get_logger(__name__)

MIN_PAGE_TEXT_CHARS = 40
MAX_PDF_OCR_PAGES = 15
MAX_IMAGE_LONG_EDGE_PX = 1600

DEFAULT_NIM_VISION_URL = "https://integrate.api.nvidia.com/v1/chat/completions"
DEFAULT_NIM_VISION_MODEL = "nvidia/nemotron-3.5-super-vl-120b-a12b"
DEFAULT_GEMINI_VISION_MODEL = "gemini-2.5-flash"

VISION_SYSTEM_PROMPT = (
    "Transcribe all syllabus text, unit numbers, module headings, subtopics, lecture hours, "
    "and tables accurately in clean Markdown. Preserve reading order. Do not summarize or omit items."
)


def _downscale_image_bytes(
    image_bytes: bytes, max_edge: int = MAX_IMAGE_LONG_EDGE_PX
) -> tuple[bytes, str]:
    """Compress and optionally downscale an image so payloads stay safe for HF Spaces."""
    with Image.open(io.BytesIO(image_bytes)) as img:
        normalized = ImageOps.exif_transpose(img)
        if normalized.mode != "RGB":
            normalized = normalized.convert("RGB")
        width, height = normalized.size
        longest = max(width, height)
        if longest > max_edge:
            scale = max_edge / float(longest)
            new_size = (max(1, int(round(width * scale))), max(1, int(round(height * scale))))
            normalized = normalized.resize(new_size, Image.Resampling.LANCZOS)
        out_buf = io.BytesIO()
        normalized.save(out_buf, format="JPEG", quality=85)
        return out_buf.getvalue(), "image/jpeg"


def _resolve_nvidia_api_key() -> str:
    env_key = os.environ.get("NVIDIA_API_KEY", "").strip()
    if env_key:
        return env_key
    settings = get_settings()
    keys = settings.parsed_nvidia_nim_api_keys
    return keys[0] if keys else ""


def _resolve_gemini_api_keys() -> list[str]:
    env_key = os.environ.get("GEMINI_API_KEY", "").strip()
    settings = get_settings()
    keys: list[str] = []
    if env_key:
        keys.append(env_key)
    for k in settings.parsed_gemini_api_keys:
        if k and k not in keys:
            keys.append(k)
    return keys


def _extract_parse_text(data: Any) -> str:
    if isinstance(data, str):
        return data.strip()
    if isinstance(data, dict):
        for key in ("markdown", "text", "content"):
            val = data.get(key)
            if isinstance(val, str) and val.strip():
                return val.strip()
        if isinstance(data.get("data"), list):
            parts = [_extract_parse_text(item) for item in data["data"]]
            joined = "\n\n".join(p for p in parts if p)
            if joined:
                return joined
        if isinstance(data.get("pages"), list):
            parts = [_extract_parse_text(item) for item in data["pages"]]
            joined = "\n\n".join(p for p in parts if p)
            if joined:
                return joined
        if isinstance(data.get("choices"), list) and data["choices"]:
            msg = data["choices"][0].get("message", {})
            content = msg.get("content")
            if isinstance(content, str) and content.strip():
                return content.strip()
    return ""


async def _call_nim_parse_multipart(image_bytes: bytes, mime_type: str = "image/jpeg") -> str:
    """Call optional NVIDIA Nemotron Parse multipart /v1/parse endpoint."""
    parse_url = os.environ.get("NIM_PARSE_URL", "").strip()
    if not parse_url:
        return ""
    api_key = _resolve_nvidia_api_key()
    headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
    ext = "jpg" if "jpeg" in mime_type else "png"
    async with httpx.AsyncClient(timeout=45.0) as client:
        res = await client.post(
            parse_url,
            files={"file": (f"page.{ext}", image_bytes, mime_type)},
            headers=headers,
        )
        if res.status_code != 200:
            raise httpx.HTTPStatusError(
                f"NIM parse HTTP {res.status_code}",
                request=res.request,
                response=res,
            )
        content_type = (res.headers.get("content-type") or "").lower()
        if "application/json" in content_type:
            return _extract_parse_text(res.json())
        return res.text.strip()


async def _call_nim_vlm_chat(image_bytes: bytes, mime_type: str = "image/jpeg") -> str:
    """Call NVIDIA NIM Vision chat completions endpoint."""
    api_key = _resolve_nvidia_api_key()
    if not api_key:
        return ""
    vision_url = os.environ.get("NIM_VISION_URL", DEFAULT_NIM_VISION_URL).strip()
    vision_model = os.environ.get("NIM_VISION_MODEL", DEFAULT_NIM_VISION_MODEL).strip()
    b64 = base64.b64encode(image_bytes).decode("utf-8")
    payload: dict[str, Any] = {
        "model": vision_model,
        "messages": [
            {"role": "system", "content": VISION_SYSTEM_PROMPT},
            {
                "role": "user",
                "content": [
                    {
                        "type": "text",
                        "text": "Transcribe the attached syllabus page cleanly in Markdown.",
                    },
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:{mime_type};base64,{b64}"},
                    },
                ],
            },
        ],
        "temperature": 0.1,
        "max_tokens": 2048,
    }
    async with httpx.AsyncClient(timeout=45.0) as client:
        res = await client.post(
            vision_url,
            json=payload,
            headers={"Authorization": f"Bearer {api_key}"},
        )
        if res.status_code != 200:
            raise httpx.HTTPStatusError(
                f"NIM vision HTTP {res.status_code}",
                request=res.request,
                response=res,
            )
        data = res.json()
        choices = data.get("choices") or []
        if not choices:
            return ""
        content = choices[0].get("message", {}).get("content", "")
        return content.strip() if isinstance(content, str) else ""


async def _call_gemini_vision(image_bytes: bytes, mime_type: str = "image/jpeg") -> str:
    """Fallback transcription via Google Gemini Vision API."""
    keys = _resolve_gemini_api_keys()
    if not keys:
        return ""
    model = os.environ.get("GEMINI_VISION_MODEL", DEFAULT_GEMINI_VISION_MODEL).strip()
    b64 = base64.b64encode(image_bytes).decode("utf-8")
    payload: dict[str, Any] = {
        "contents": [
            {
                "parts": [
                    {"text": VISION_SYSTEM_PROMPT},
                    {"inline_data": {"mime_type": mime_type, "data": b64}},
                ]
            }
        ],
        "generationConfig": {"temperature": 0.1, "maxOutputTokens": 2048},
    }
    for key in keys:
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
            f"?key={key}"
        )
        try:
            async with httpx.AsyncClient(timeout=45.0) as client:
                res = await client.post(url, json=payload)
                if res.status_code != 200:
                    log.warning("gemini_image_transcribe.non_200", status_code=res.status_code)
                    continue
                data = res.json()
                candidates = data.get("candidates", [])
                if candidates:
                    parts = candidates[0].get("content", {}).get("parts", [])
                    if parts:
                        text = str(parts[0].get("text", "")).strip()
                        if text:
                            return text
        except httpx.HTTPError as exc:
            log.warning("gemini_image_transcribe.http_error", error=str(exc))
    return ""


async def transcribe_image_bytes(
    image_bytes: bytes,
    mime_type: str = "image/png",
) -> str:
    """Transcribe all text from an image using NIM Parse/VLM with Gemini fallback."""
    compressed_bytes, out_mime = _downscale_image_bytes(image_bytes)

    parse_url = os.environ.get("NIM_PARSE_URL", "").strip()
    if parse_url:
        try:
            parsed = await _call_nim_parse_multipart(compressed_bytes, out_mime)
            if parsed.strip():
                return parsed.strip()
        except Exception as exc:
            log.warning("nim_parse_multipart.failed", error=str(exc))

    try:
        vlm_text = await _call_nim_vlm_chat(compressed_bytes, out_mime)
        if vlm_text.strip():
            return vlm_text.strip()
    except (httpx.HTTPError, KeyError, ValueError) as exc:
        log.warning("nvidia_image_transcribe.failed", error=str(exc))

    if _resolve_gemini_api_keys():
        try:
            gemini_text = await _call_gemini_vision(compressed_bytes, out_mime)
            if gemini_text.strip():
                return gemini_text.strip()
        except Exception as exc:
            log.warning("gemini_image_transcribe.failed", error=str(exc))

    log.warning("image_transcribe.all_providers_exhausted")
    raise RuntimeError("Vision transcription failed across all providers")


async def extract_pdf_hybrid_text(pdf_bytes: bytes) -> str:
    """Extract PDF text page-by-page, running OCR only on scanned/image-only pages."""
    import pypdfium2 as pdfium

    doc = pdfium.PdfDocument(pdf_bytes)
    page_texts: list[str] = []
    ocr_pages_used = 0
    try:
        for idx in range(len(doc)):
            page = doc[idx]
            try:
                textpage = page.get_textpage()
                raw_text = (textpage.get_text_range() or "").strip() if textpage else ""
                if len(raw_text) >= MIN_PAGE_TEXT_CHARS:
                    page_texts.append(raw_text)
                else:
                    ocr_pages_used += 1
                    if ocr_pages_used > MAX_PDF_OCR_PAGES:
                        page_texts.append(
                            "\n[Note: Remaining scanned pages skipped due to free-tier page limit]"
                        )
                        break
                    pil_image = page.render(scale=2.0).to_pil()
                    buf = io.BytesIO()
                    pil_image.save(buf, format="PNG")
                    try:
                        ocr_text = await transcribe_image_bytes(buf.getvalue(), "image/png")
                    except Exception as exc:
                        log.warning(
                            "pdf_hybrid_ocr.page_failed",
                            page_index=idx,
                            error=str(exc),
                        )
                        ocr_text = raw_text
                    if ocr_text.strip():
                        page_texts.append(ocr_text.strip())
                    elif raw_text:
                        page_texts.append(raw_text)
            finally:
                page.close()
    finally:
        doc.close()

    return "\n\n".join(page_texts)


async def transcribe_scanned_pdf_bytes(pdf_bytes: bytes, max_pages: int = MAX_PDF_OCR_PAGES) -> str:
    """Backward-compatible wrapper around per-page hybrid PDF extraction."""
    _ = max_pages
    return await extract_pdf_hybrid_text(pdf_bytes)
