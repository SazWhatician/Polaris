from __future__ import annotations

import json
import sys
import types
from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from app.api.syllabus import read_upload_with_limit
from app.models.rag import RetrievedChunk
from app.models.syllabus import (
    CoverageComputeRequest,
    ModuleBatchGradeItem,
    ModuleBatchGradeResponse,
    Syllabus,
    Topic,
)
from app.repositories.syllabus_repo import SyllabusRepository, _mem_coverages, _mem_syllabi
from app.services import image_transcriber
from app.services.syllabus_service import SyllabusService, compute_retrieval_score
from fastapi import HTTPException
from PIL import Image


class _ChunkedUpload:
    def __init__(self, chunks: list[bytes]) -> None:
        self._chunks = list(chunks)

    async def read(self, size: int = -1) -> bytes:
        _ = size
        if not self._chunks:
            return b""
        return self._chunks.pop(0)


class _DummyRepo:
    def __init__(self, docs: list[dict] | None = None) -> None:
        self._docs = docs or []

    async def list(self, user_id: str, limit: int = 200) -> list[dict]:
        _ = user_id, limit
        return list(self._docs)


class _DummyEmbedder:
    async def embed_one(self, text: str) -> list[float]:
        _ = text
        return [0.1] * 8


class _DummyQdrant:
    def __init__(self, chunks: list[RetrievedChunk]) -> None:
        self._chunks = chunks

    async def search(self, **kwargs: object) -> list[RetrievedChunk]:
        _ = kwargs
        return list(self._chunks)


@pytest.mark.asyncio
async def test_upload_limit_rejects_over_20mb() -> None:
    one_mib = b"a" * (1024 * 1024)
    upload = _ChunkedUpload([one_mib] * 21)

    with pytest.raises(HTTPException) as exc_info:
        await read_upload_with_limit(upload)  # type: ignore[arg-type]

    assert exc_info.value.status_code == 413


@pytest.mark.asyncio
async def test_hybrid_pdf_ocr_triggers_per_page() -> None:
    page1_text = "Digital syllabus text covering red-black trees and B-trees in detail. " * 2
    assert len(page1_text.strip()) >= 40
    page2_short_text = "Page 2"
    assert len(page2_short_text.strip()) < 40

    def make_page(text: str) -> MagicMock:
        page = MagicMock()
        textpage = MagicMock()
        textpage.get_text_range.return_value = text
        page.get_textpage.return_value = textpage
        render_res = MagicMock()
        render_res.to_pil.return_value = Image.new("RGB", (64, 64), color="white")
        page.render.return_value = render_res
        return page

    pages = [make_page(page1_text), make_page(page2_short_text)]
    fake_doc = MagicMock()
    fake_doc.__len__.return_value = len(pages)
    fake_doc.__getitem__.side_effect = lambda idx: pages[idx]

    fake_pdfium = types.ModuleType("pypdfium2")
    fake_pdfium.PdfDocument = MagicMock(return_value=fake_doc)  # type: ignore[attr-defined]

    with (
        patch.dict(sys.modules, {"pypdfium2": fake_pdfium}),
        patch.object(
            image_transcriber,
            "transcribe_image_bytes",
            new=AsyncMock(return_value="Scanned Page 2: Dijkstra and Bellman-Ford"),
        ) as mock_ocr,
    ):
        output = await image_transcriber.extract_pdf_hybrid_text(b"%PDF-mock")

    assert mock_ocr.await_count == 1
    assert "Digital syllabus text covering red-black trees" in output
    assert "Scanned Page 2: Dijkstra and Bellman-Ford" in output
    fake_doc.close.assert_called_once()


@pytest.mark.asyncio
async def test_metadata_extracted_before_stripping() -> None:
    _mem_syllabi.clear()
    _mem_coverages.clear()
    repo = SyllabusRepository(client=None)
    groq = MagicMock()
    groq.complete = AsyncMock(return_value="{}")

    svc = SyllabusService(
        syllabus_repo=repo,
        doc_repo=_DummyRepo(),  # type: ignore[arg-type]
        qdrant_repo=_DummyQdrant([]),  # type: ignore[arg-type]
        embedder=_DummyEmbedder(),  # type: ignore[arg-type]
        groq=groq,
    )

    raw_syllabus = (
        "Module 1: Trees (6 hrs)\n"
        "Binary Search Trees, AVL Rotations\n"
        "End-Sem Exam: 2026-12-18\n"
        "Textbooks:\n"
        "1. CLRS\n"
    )
    syllabus = await svc.create_syllabus(
        user_id="user-meta",
        name="Algorithms",
        syllabus_text=raw_syllabus,
    )

    assert syllabus.metadata.estimated_total_hours == 6.0
    assert "2026-12-18" in syllabus.metadata.exam_dates
    assert "CLRS" in syllabus.metadata.recommended_textbooks
    assert syllabus.tree[0].estimated_hours == 6.0


def test_retrieval_score_quality_over_quantity() -> None:
    assert compute_retrieval_score([0.88, 0.85]) > compute_retrieval_score(
        [0.41, 0.41, 0.41, 0.41, 0.41]
    )
    assert compute_retrieval_score([]) == 0.0


@pytest.mark.asyncio
async def test_batched_module_llm_call_count() -> None:
    _mem_syllabi.clear()
    _mem_coverages.clear()
    repo = SyllabusRepository(client=None)

    modules = [
        Topic(
            id=f"mod-{m}",
            title=f"Module {m}",
            children=[
                Topic(id=f"sub-{m}-{i}", title=f"Topic {m}.{i}", children=[]) for i in range(1, 6)
            ],
        )
        for m in range(1, 3)
    ]
    syllabus = Syllabus(
        id="syl-batch",
        user_id="user-batch",
        name="Data Structures",
        tree=modules,
        created_at=datetime.now(UTC),
        updated_at=datetime.now(UTC),
    )
    await repo.create(syllabus)

    qdrant = _DummyQdrant(
        [
            RetrievedChunk(
                document_id="doc-1",
                document_filename="ds-notes.pdf",
                page_number=4,
                chunk_index=0,
                text="Detailed explanation of trees, heaps, graphs, and traversal algorithms.",
                score=0.86,
            )
        ]
    )

    async def fake_complete(prompt: str, **_kwargs: object) -> str:
        # Return grades for whichever module subtopics are in the prompt
        if "sub-1-1" in prompt:
            ids = [f"sub-1-{i}" for i in range(1, 6)]
        else:
            ids = [f"sub-2-{i}" for i in range(1, 6)]
        resp = ModuleBatchGradeResponse(
            grades=[
                ModuleBatchGradeItem(
                    topic_id=tid,
                    score=82.0,
                    reason="Covered clearly in lecture notes.",
                    missing_concepts=[],
                )
                for tid in ids
            ]
        )
        return resp.model_dump_json()

    mock_groq = SimpleNamespace(complete=AsyncMock(side_effect=fake_complete))

    svc = SyllabusService(
        syllabus_repo=repo,
        doc_repo=_DummyRepo([{"id": "doc-1", "status": "ready", "updated_at": "2026-12-01"}]),  # type: ignore[arg-type]
        qdrant_repo=qdrant,  # type: ignore[arg-type]
        embedder=_DummyEmbedder(),  # type: ignore[arg-type]
        groq=mock_groq,  # type: ignore[arg-type]
    )

    cov = await svc.compute_coverage("user-batch", "syl-batch")
    assert mock_groq.complete.call_count == 2
    assert len([k for k in cov.topics if k.startswith("sub-")]) == 10


@pytest.mark.asyncio
async def test_fingerprint_short_circuit_skips_llm() -> None:
    _mem_syllabi.clear()
    _mem_coverages.clear()
    repo = SyllabusRepository(client=None)

    syllabus = Syllabus(
        id="syl-fp",
        user_id="user-fp",
        name="OS",
        tree=[
            Topic(
                id="mod-1",
                title="Module 1: Processes",
                children=[Topic(id="sub-1-1", title="Scheduling", children=[])],
            )
        ],
        created_at=datetime.now(UTC),
        updated_at=datetime.now(UTC),
    )
    await repo.create(syllabus)

    docs = [{"id": "doc-1", "status": "ready", "updated_at": "2026-12-01T10:00:00Z"}]
    qdrant = _DummyQdrant(
        [
            RetrievedChunk(
                document_id="doc-1",
                document_filename="os.pdf",
                page_number=2,
                chunk_index=0,
                text="Round-robin and priority CPU scheduling overview.",
                score=0.81,
            )
        ]
    )
    batch_json = json.dumps(
        {
            "grades": [
                {
                    "topic_id": "sub-1-1",
                    "score": 80.0,
                    "reason": "Covers round-robin and priority scheduling.",
                    "missing_concepts": [],
                }
            ]
        }
    )
    mock_groq = SimpleNamespace(complete=AsyncMock(return_value=batch_json))

    svc = SyllabusService(
        syllabus_repo=repo,
        doc_repo=_DummyRepo(docs),  # type: ignore[arg-type]
        qdrant_repo=qdrant,  # type: ignore[arg-type]
        embedder=_DummyEmbedder(),  # type: ignore[arg-type]
        groq=mock_groq,  # type: ignore[arg-type]
    )

    first = await svc.compute_coverage(
        "user-fp", "syl-fp", request=CoverageComputeRequest(force_recompute=False)
    )
    assert mock_groq.complete.call_count == 1

    second = await svc.compute_coverage(
        "user-fp", "syl-fp", request=CoverageComputeRequest(force_recompute=False)
    )
    assert mock_groq.complete.call_count == 1
    assert second.corpus_fingerprint == first.corpus_fingerprint


@pytest.mark.asyncio
async def test_ttl_cache_user_isolation() -> None:
    _mem_syllabi.clear()
    _mem_coverages.clear()
    repo = SyllabusRepository(client=None)

    now = datetime.now(UTC)
    syl_a = Syllabus(
        id="shared-id",
        user_id="user_a",
        name="User A Course",
        tree=[Topic(id="t1", title="Topic A", children=[])],
        created_at=now,
        updated_at=now,
    )
    syl_b = Syllabus(
        id="shared-id",
        user_id="user_b",
        name="User B Course",
        tree=[Topic(id="t1", title="Topic B", children=[])],
        created_at=now,
        updated_at=now,
    )

    await repo.create(syl_a)
    await repo.create(syl_b)

    assert "user_a:shared-id" in _mem_syllabi
    assert "user_b:shared-id" in _mem_syllabi
    got_a = await repo.get("user_a", "shared-id")
    got_b = await repo.get("user_b", "shared-id")
    assert got_a is not None and got_a.name == "User A Course"
    assert got_b is not None and got_b.name == "User B Course"
