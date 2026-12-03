# Polaris `/syllabus` v2 — Engineering & Implementation Specification

> **Instructions for Implementing Agent / Coding Model:**
> 1. Implement phases strictly in order: **Phase 1 → Phase 8**. Do NOT skip phases.
> 2. Follow exact file paths, class names, function signatures, and JSON keys listed below.
> 3. Do NOT invent extra dependencies unless listed in **Dependencies**.
> 4. Do NOT remove existing API routes or existing `data-agent-target` HTML attributes.
> 5. Target runtime is **Hugging Face Docker Space (Free Tier)**: 2 vCPUs, 16 GB RAM, 50 GB ephemeral disk, $0/month API quotas. Never load local PyTorch vision models or keep unbounded in-memory dicts.

---

## 0. System Invariants & Constraints

- **No Synthetic UI Data:** `frontend/app/syllabus/page.tsx` MUST NOT generate fake scores (`70 + ((idx * 7) % 25)`), cyclic statuses, or hardcoded `numericValue={82}` once a real syllabus is loaded. (`DEFAULT_SYLLABUS_MODULES` is ONLY rendered when `syllabi.length === 0`.)
- **Groq Free-Tier Protection:** Coverage grading MUST make **at most 1 Groq LLM call per top-level module**, NEVER 1 call per leaf subtopic.
- **Upload Memory Guard:** `POST /api/syllabus/upload` MUST enforce a `20 MB` (`20 * 1024 * 1024` bytes) limit while streaming chunks—NEVER call `await file.read()` unbounded.
- **Bounded RAM Cache:** Replace plain Python dicts `_mem_syllabi` and `_mem_coverages` with `cachetools.TTLCache(maxsize=256, ttl=1800)`.
- **PolarAssist Compatibility:** Keep all existing `data-agent-target` attributes (`upload-syllabus-btn`, `syllabus-gaps-btn`, `syllabus-select`, `syllabus-search-input`) and add `run-coverage-btn` and `course-docs-select`.

### Dependencies to Verify / Add
- `backend/requirements.txt`: ensure `cachetools>=5.3.0` and `httpx>=0.27.0` are present.
- `frontend/package.json`: no new npm packages required (use existing React 19, Tailwind, Lucide, Sonner).

---

## 1. File Manifest

| Action | File Path | Responsibility |
|---|---|---|
| MODIFY | `backend/app/models/syllabus.py` | V2 Pydantic schemas (metadata, explainable chunks, batch LLM grades, tree patches) |
| MODIFY | `backend/app/services/image_transcriber.py` | Active NVIDIA NIM Vision/Parse adapter + Gemini fallback + per-page hybrid PDF extractor |
| CREATE | `backend/app/prompts/topic_coverage_v2.txt` | Batched module-level JSON grading rubric prompt |
| MODIFY | `backend/app/repositories/syllabus_repo.py` | Bounded `TTLCache`, tree patch persistence, manual status persistence |
| MODIFY | `backend/app/services/syllabus_service.py` | Metadata extraction, dense subtopic splitting, quality-weighted scoring, batched grading, fingerprinting, SSE generator |
| MODIFY | `backend/app/api/syllabus.py` | 20 MB streaming upload guard, SSE coverage stream route, tree/status `PATCH` routes |
| MODIFY | `frontend/lib/api/syllabus.ts` | V2 TypeScript interfaces, SSE `fetch` reader, `PATCH` wrappers, status normalizer |
| CREATE | `frontend/components/syllabus/course-docs-selector.tsx` | Multi-select dropdown to scope coverage to specific uploaded course PDFs |
| CREATE | `frontend/components/syllabus/coverage-inspector-drawer.tsx` | Slide-over drawer explaining subtopic score, missing concepts, matched citations, manual override |
| CREATE | `frontend/components/syllabus/inline-topic-editor.tsx` | Lightweight rename / add / delete subtopic control |
| MODIFY | `frontend/app/syllabus/page.tsx` | Real coverage wiring, SSE progress bars, recursive tree rendering, YouTube "Mark Watched" twin signal |
| CREATE | `backend/tests/test_syllabus_v2.py` | Automated pytest verification suite |

---

## Phase 1: Backend Pydantic Models (`backend/app/models/syllabus.py`)

Keep all existing exported model names so imports across Polaris do not break. Add/extend the following Pydantic v2 models with exact field names and defaults:

```python
from datetime import datetime, timezone
from typing import Literal, Optional
from pydantic import BaseModel, Field

CoverageStatus = Literal["good", "partial", "none"]
ManualStatus = Literal["mastered", "pinned", "none"]


class SyllabusMetadata(BaseModel):
    estimated_total_hours: Optional[float] = None
    exam_dates: list[str] = Field(default_factory=list)
    recommended_textbooks: list[str] = Field(default_factory=list)
    grading_notes: Optional[str] = None


class Topic(BaseModel):
    id: str
    title: str
    description: Optional[str] = None
    estimated_hours: Optional[float] = None
    manual_status: ManualStatus = "none"
    children: list["Topic"] = Field(default_factory=list)


Topic.model_rebuild()


class Syllabus(BaseModel):
    id: str
    user_id: str
    name: str
    raw_text: str = ""
    tree: list[Topic] = Field(default_factory=list)
    metadata: SyllabusMetadata = Field(default_factory=SyllabusMetadata)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class MatchedChunkRef(BaseModel):
    document_id: str
    document_name: str = "Untitled Document"
    page_number: int = 1
    score: float = Field(ge=0.0, le=1.0)
    snippet: str = Field(max_length=400)


class TopicCoverage(BaseModel):
    topic_id: str
    score: float = Field(ge=0.0, le=100.0)
    retrieval_score: float = Field(default=0.0, ge=0.0, le=100.0)
    llm_score: float = Field(default=0.0, ge=0.0, le=100.0)
    status: CoverageStatus = "none"
    reason: str = ""
    missing_concepts: list[str] = Field(default_factory=list)
    matched_chunks: list[MatchedChunkRef] = Field(default_factory=list)


class SyllabusCoverage(BaseModel):
    syllabus_id: str
    user_id: str
    overall_score: float = Field(ge=0.0, le=100.0)
    previous_overall_score: Optional[float] = None
    score_delta: Optional[float] = None
    corpus_fingerprint: str = ""
    scoped_document_ids: list[str] = Field(default_factory=list)
    is_stale: bool = False
    topics: dict[str, TopicCoverage] = Field(default_factory=dict)
    computed_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class CoverageComputeRequest(BaseModel):
    document_ids: Optional[list[str]] = None
    similarity_threshold: float = Field(default=0.4, ge=0.0, le=1.0)
    retrieval_weight: float = Field(default=0.3, ge=0.0, le=1.0)
    llm_weight: float = Field(default=0.7, ge=0.0, le=1.0)
    force_recompute: bool = False


class ModuleBatchGradeItem(BaseModel):
    topic_id: str
    score: float = Field(ge=0.0, le=100.0)
    reason: str = Field(default="", max_length=300)
    missing_concepts: list[str] = Field(default_factory=list)


class ModuleBatchGradeResponse(BaseModel):
    grades: list[ModuleBatchGradeItem] = Field(default_factory=list)


class TreePatchRequest(BaseModel):
    tree: list[Topic]


class TopicStatusOverrideRequest(BaseModel):
    manual_status: ManualStatus
```

> **Backward Compatibility Check:** Ensure `SyllabusResponse` includes `metadata: SyllabusMetadata` with a default factory so older Firestore documents lacking `metadata` deserialize cleanly without raising `ValidationError`.

---

## Phase 2: Resilient OCR & Per-Page Hybrid PDF Extraction (`backend/app/services/image_transcriber.py`)

### Configuration Environment Variables
- `NVIDIA_API_KEY`: API key for NVIDIA NIM.
- `NIM_VISION_URL`: Default `"https://integrate.api.nvidia.com/v1/chat/completions"`.
- `NIM_VISION_MODEL`: Default `"nvidia/nemotron-3.5-super-vl-120b-a12b"` (replaces deprecated `meta/llama-3.2-11b-vision-instruct`).
- `NIM_PARSE_URL`: Optional URL if using `nvidia/nemotron-3.5-parse` multipart `/v1/parse` endpoint.
- `GEMINI_API_KEY`: Optional fallback vision provider (`gemini-2.5-flash` or configured `GEMINI_VISION_MODEL`).

### Required Constants & Functions

1. **Constants:**
   ```python
   MIN_PAGE_TEXT_CHARS = 40
   MAX_PDF_OCR_PAGES = 15
   MAX_IMAGE_LONG_EDGE_PX = 1600
   ```

2. **`_downscale_image_bytes(image_bytes: bytes, max_edge: int = MAX_IMAGE_LONG_EDGE_PX) -> tuple[bytes, str]`**
   - Opens image using Pillow (`PIL.Image`), converts to `RGB` if needed, downscales proportionally only if `max(w, h) > max_edge`, exports as JPEG (`quality=85`), and returns `(compressed_bytes, "image/jpeg")`.
   - Reason: Keeps base64 payloads small and prevents timeout/413 errors on HF Spaces.

3. **`async def transcribe_image_bytes(image_bytes: bytes, mime_type: str = "image/png") -> str`**
   - Step 1: Compress image via `_downscale_image_bytes`.
   - Step 2: If `NIM_PARSE_URL` is configured, call `_call_nim_parse_multipart(compressed_bytes)`.
   - Step 3: Otherwise call `_call_nim_vlm_chat(compressed_bytes, out_mime)` using `httpx.AsyncClient(timeout=45.0)` against `NIM_VISION_URL` with `model=NIM_VISION_MODEL`, `temperature=0.1`, `max_tokens=2048`, and system prompt:
     > `"Transcribe all syllabus text, unit numbers, module headings, subtopics, lecture hours, and tables accurately in clean Markdown. Preserve reading order. Do not summarize or omit items."`
   - Step 4: On any `httpx.HTTPError`, non-200 status, or empty text, fall back to `_call_gemini_vision(compressed_bytes, out_mime)` if `GEMINI_API_KEY` is set.
   - Step 5: Return stripped text (or raise `RuntimeError("Vision transcription failed across all providers")`).

4. **`async def extract_pdf_hybrid_text(pdf_bytes: bytes) -> str`**
   - Open PDF with `pypdfium2.PdfDocument(pdf_bytes)`.
   - Iterate page index `idx` from `0` to `len(doc) - 1`:
     - Extract digital text with `page.get_textpage().get_text_range()`.
     - If `len(page_text.strip()) >= MIN_PAGE_TEXT_CHARS`: append `page_text` directly.
     - Else (scanned/image-only page):
       - Increment `ocr_pages_used`. If `ocr_pages_used > MAX_PDF_OCR_PAGES`, break and append `"\n[Note: Remaining scanned pages skipped due to free-tier page limit]"` to avoid blocking 2 vCPUs.
       - Render page at `scale=2.0` (`~144 DPI`) to PIL image, save to PNG bytes in `io.BytesIO`, call `await transcribe_image_bytes(png_bytes, "image/png")`, and append the transcribed text.
   - Close `PdfDocument` in a `finally:` block to avoid C-memory leaks on HF Spaces.
   - Return `"\n\n".join(page_texts)`.

---

## Phase 3: Batched Module Coverage Prompt (`backend/app/prompts/topic_coverage_v2.txt`)

Create this exact prompt template so `prompts.load("topic_coverage", "v2")` loads it:

```text
You are an academic curriculum evaluator. Grade how thoroughly a student's retrieved study notes cover EACH subtopic listed under a single course module.

MODULE: {module_title}

SUBTOPICS AND RETRIEVED NOTE EXCERPTS (JSON):
{subtopics_payload_json}

SCORING RUBRIC (0 to 100 per subtopic):
- 85-100: Core definitions, mechanisms/proofs, and key examples are clearly covered in the excerpts.
- 70-84: Main concept is well covered, with only minor sub-details missing.
- 40-69: Mentioned or partially explained, but misses major steps, formulas, or edge cases.
- 1-39: Only peripheral or passing mention; not sufficient to study from.
- 0: Excerpts are unrelated to the subtopic.

RULES:
1. Return ONLY valid JSON matching the exact schema below. No markdown fences, no commentary.
2. You MUST include an entry for EVERY topic_id provided in the input.
3. "reason" MUST be 1 concise sentence (max 25 words) citing what is covered vs missing.
4. "missing_concepts" MUST list 0 to 4 specific missing concepts/terms (empty array [] if score >= 85).

REQUIRED JSON SCHEMA:
{
  "grades": [
    {
      "topic_id": "sub-1-1",
      "score": 78,
      "reason": "Notes explain AVL rotations clearly but omit deletion rebalancing cases.",
      "missing_concepts": ["AVL deletion rebalancing"]
    }
  ]
}
```

---

## Phase 4: Bounded Repository Layer (`backend/app/repositories/syllabus_repo.py`)

### Required Changes
1. **Replace unbounded dicts:**
   ```python
   from cachetools import TTLCache

   _mem_syllabi: TTLCache[str, dict] = TTLCache(maxsize=256, ttl=1800)
   _mem_coverages: TTLCache[str, dict] = TTLCache(maxsize=256, ttl=1800)
   ```
   - Cache key format MUST include user isolation: `f"{user_id}:{syllabus_id}"`.
   - For `list_syllabi(user_id)`: query Firestore first (`limit=50`, `order_by("created_at", DESCENDING)`). Only fall back to scanning `_mem_syllabi` values matching `user_id` if Firestore raises an exception.

2. **Add 2 persistence methods to `SyllabusRepository`:**
   - `async def update_tree(self, user_id: str, syllabus_id: str, tree: list[Topic]) -> Optional[Syllabus]`
     - Updates `tree` and `updated_at` in Firestore (`users/{user_id}/syllabi/{syllabus_id}`) and refreshes `_mem_syllabi[key]`. Returns updated `Syllabus` or `None` if not found.
   - `async def update_topic_manual_status(self, user_id: str, syllabus_id: str, topic_id: str, manual_status: ManualStatus) -> Optional[Syllabus]`
     - Loads syllabus, recursively finds `Topic` with `t.id == topic_id`, sets `t.manual_status = manual_status`, persists via `update_tree`, and returns updated `Syllabus` (returns `None` if syllabus or `topic_id` not found).

---

## Phase 5: Upgraded Syllabus Service (`backend/app/services/syllabus_service.py`)

### 5.1 Metadata Extraction & Dense Subtopic Splitting

Add these pure helper functions (easy to unit test):

1. **`extract_syllabus_metadata(raw_text: str) -> SyllabusMetadata`**
   - Run **BEFORE** `ADMIN_SECTION_REGEX` and `HOURS_CLEAN_REGEX` strip text.
   - Extract:
     - `hours_matches`: regex `r"(?:[\(\[]?\s*(\d+(?:\.\d+)?)\s*(?:hrs?|hours?|lectures?|periods?)\s*[\)\]]?)"` (case-insensitive) → sum into `estimated_total_hours` if matches exist.
     - `exam_dates`: regex matching dates near keywords `midterm|mid-sem|end-sem|final|exam|quiz` (e.g., `YYYY-MM-DD`, `DD/MM/YYYY`, or `Month DD, YYYY`). Deduplicate, cap at 6 items.
     - `recommended_textbooks`: capture lines under `Textbooks|Reference Books|Recommended Reading` headers (split by newline/bullets, cap at 8 non-empty lines, each max 180 chars).
     - `grading_notes`: first 250 chars under `Grading|Evaluation|Assessment` header if present.

2. **`extract_module_hours(header_line: str) -> Optional[float]`**
   - Extract first numeric match from `r"(\d+(?:\.\d+)?)\s*(?:hrs?|hours?|lectures?)"` on a module heading before cleaning it with `HOURS_CLEAN_REGEX`. Attach to `Topic.estimated_hours`.

3. **`split_dense_subtopics(body: str, max_len: int = 160) -> list[str]`**
   - Split `body` first on newlines/bullets (`\n`, `•`, `- `).
   - For any resulting segment longer than `80` chars that contains semicolons (`;`) or `>= 2` commas (`,`), split on `;` first, then on `,` (ignoring commas inside parentheses `(...)` using regex `r",(?![^(]*\))"`).
   - Strip whitespace, drop fragments `< 3` chars, and cap each cleaned subtopic at `max_len` chars on a word boundary (never mid-word).

### 5.2 Quality-Weighted Retrieval Scoring & Fingerprinting

Add these pure functions:

```python
import hashlib

def compute_retrieval_score(
    scores: list[float],
    threshold: float = 0.4,
    ceiling: float = 0.85,
) -> float:
    """
    Replaces count-only saturation with similarity quality + top-3 breadth.
    Returns float in [0.0, 100.0].
    """
    valid = sorted([s for s in scores if s >= threshold], reverse=True)
    if not valid:
        return 0.0
    max_sim = valid[0]
    top3 = valid[:3]
    mean_top3 = sum(top3) / len(top3)
    blended = (0.6 * max_sim) + (0.4 * mean_top3)
    span = max(ceiling - threshold, 0.05)
    normalized = ((blended - threshold) / span) * 100.0
    return round(max(0.0, min(100.0, normalized)), 2)


def classify_status(score: float) -> CoverageStatus:
    if score >= 70.0:
        return "good"
    if score >= 30.0:
        return "partial"
    return "none"


def compute_corpus_fingerprint(
    document_records: list[dict],
    scoped_document_ids: Optional[list[str]] = None,
) -> str:
    """
    Deterministic SHA-256 fingerprint of ready documents in scope.
    document_records items should have keys: id, updated_at (or created_at), status.
    """
    scope_set = set(scoped_document_ids) if scoped_document_ids else None
    ready_tokens = sorted(
        f"{d['id']}:{d.get('updated_at') or d.get('created_at') or ''}"
        for d in document_records
        if d.get("status") == "ready"
        and (scope_set is None or d["id"] in scope_set)
    )
    raw = "|".join(ready_tokens)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]
```

### 5.3 Batched Module Coverage Engine & SSE Streamer

Implement inside `SyllabusService`:

1. **Internal Dataclass `_LeafContext`:**
   ```python
   @dataclass
   class _LeafContext:
       topic: Topic
       module_id: str
       module_title: str
       retrieval_score: float
       matched_chunks: list[MatchedChunkRef]
       chunk_texts: list[str]
   ```

2. **`async def _retrieve_leaf_context(self, user_id: str, leaf: Topic, module_id: str, module_title: str, req: CoverageComputeRequest, sem: asyncio.Semaphore) -> _LeafContext`**
   - Under `async with sem:` (`asyncio.Semaphore(5)`):
     - Embed `f"{leaf.title}: {leaf.description or ''}"` with `EmbeddingService.embed_one`.
     - Query Qdrant (`top_k=5`, filtered by `user_id` and optional `req.document_ids`).
     - Keep hits with `hit.score >= req.similarity_threshold`.
     - Build `matched_chunks: list[MatchedChunkRef]` (snippet = first 350 chars of chunk text, stripped).
     - Compute `retrieval_score = compute_retrieval_score([h.score for h in hits], req.similarity_threshold)`.
     - Return `_LeafContext(...)`.

3. **`async def _grade_module_batch(self, module_title: str, matched_leaves: list[_LeafContext], groq_sem: asyncio.Semaphore) -> dict[str, ModuleBatchGradeItem]`**
   - If `matched_leaves` is empty, return `{}`.
   - Build compact JSON payload (cap each chunk excerpt to 450 chars, max 3 chunks per leaf so prompt stays well under Groq token limits):
     ```python
     payload = [
         {
             "topic_id": ctx.topic.id,
             "title": ctx.topic.title,
             "excerpts": [txt[:450] for txt in ctx.chunk_texts[:3]],
         }
         for ctx in matched_leaves
     ]
     ```
   - Load `prompts.load("topic_coverage", "v2")`, format `module_title` and `subtopics_payload_json`.
   - Under `async with groq_sem:` (`asyncio.Semaphore(2)`):
     - Call `self._groq.complete(prompt, json_mode=True, temperature=0.0)`.
     - Retry up to 2 times with exponential backoff (`1.5s`, `3.5s`) ONLY on HTTP `429` / rate-limit errors.
     - Validate JSON into `ModuleBatchGradeResponse`. If parsing fails, run 1 corrective JSON retry.
     - If still failing, return fallback `ModuleBatchGradeItem(topic_id=ctx.topic.id, score=50.0, reason="Automated rubric unavailable; scored via retrieval fallback.", missing_concepts=[])` for each leaf in `matched_leaves`.
   - Return `{item.topic_id: item for item in parsed.grades}` (fill any missing `topic_id` with the 50.0 fallback).

4. **`async def stream_coverage(self, user_id: str, syllabus_id: str, req: CoverageComputeRequest) -> AsyncIterator[dict]`**
   - Step 1: Fetch `syllabus` (raise 404 if missing) and existing stored `prev_coverage` (if any).
   - Step 2: Fetch user's document metadata list to compute `fingerprint = compute_corpus_fingerprint(...)`.
   - Step 3: **Cache short-circuit:** If `prev_coverage` exists, `not req.force_recompute`, `prev_coverage.corpus_fingerprint == fingerprint`, and `prev_coverage.scoped_document_ids == (req.document_ids or [])`:
     - Yield `{"event": "done", "data": prev_coverage.model_dump(mode="json")}` and return immediately ($0 LLM cost).
   - Step 4: Yield `{"event": "start", "data": {"total_modules": len(syllabus.tree), "syllabus_id": syllabus_id}}`.
   - Step 5: Process each top-level module `mod` in `syllabus.tree`:
     - Collect all descendant leaf nodes of `mod` (if `mod` itself has no children, treat `[mod]` as its own leaf list).
     - Retrieve all leaf contexts concurrently (`asyncio.gather` with `retrieval_sem = asyncio.Semaphore(5)`).
     - Partition leaves into `zero_match` (`not ctx.matched_chunks`) and `matched`.
     - For `zero_match`: create `TopicCoverage(topic_id=..., score=0.0, retrieval_score=0.0, llm_score=0.0, status="none", reason="No matching study notes found in indexed documents.", missing_concepts=[ctx.topic.title], matched_chunks=[])`.
     - For `matched`: call `await self._grade_module_batch(mod.title, matched, groq_sem)`.
     - For each matched leaf:
       - `combined = round(max(0.0, min(100.0, req.retrieval_weight * ctx.retrieval_score + req.llm_weight * grade.score)), 2)`
       - Create `TopicCoverage(..., score=combined, retrieval_score=ctx.retrieval_score, llm_score=grade.score, status=classify_status(combined), reason=grade.reason, missing_concepts=grade.missing_concepts, matched_chunks=ctx.matched_chunks)`.
     - Roll up non-leaf nodes recursively inside `mod`:
       - Weighted mean by `child.estimated_hours` if ALL direct children have `estimated_hours > 0`; otherwise unweighted arithmetic mean of direct children's scores.
     - Yield `{"event": "module_scored", "data": {"module_id": mod.id, "module_score": mod_cov.score, "completed_modules": idx + 1, "total_modules": len(syllabus.tree), "topics": {k: v.model_dump(mode="json") for k, v in mod_topics_map.items()}}}`.
   - Step 6: Compute `overall_score` across top-level modules (weighted by `mod.estimated_hours` if all top-level modules have `estimated_hours > 0`, else mean of all leaf scores).
   - Step 7: Compute `previous_overall_score = prev_coverage.overall_score if prev_coverage else None` and `score_delta = round(overall_score - previous_overall_score, 2) if previous_overall_score is not None else None`.
   - Step 8: Persist `SyllabusCoverage` via `self._repo.save_coverage(...)`.
   - Step 9: Yield `{"event": "done", "data": final_coverage.model_dump(mode="json")}`.

5. **`async def compute_coverage(...) -> SyllabusCoverage`** (keeps existing JSON POST endpoint working):
   - Simply iterates `async for evt in self.stream_coverage(...):` and returns `SyllabusCoverage.model_validate(evt["data"])` on `evt["event"] == "done"`.

6. **`async def get_coverage_with_staleness(self, user_id: str, syllabus_id: str) -> Optional[SyllabusCoverage]`**
   - Loads stored coverage; computes current `corpus_fingerprint` using `coverage.scoped_document_ids`; sets `coverage.is_stale = (current_fp != coverage.corpus_fingerprint)` before returning.

---

## Phase 6: API Router Updates (`backend/app/api/syllabus.py`)

### 6.1 Streaming 20 MB Upload Guard

Add helper before route handlers:
```python
MAX_SYLLABUS_BYTES = 20 * 1024 * 1024  # 20 MB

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
```

Update `POST /api/syllabus/upload`:
- Replace `await file.read()` with `raw_bytes = await read_upload_with_limit(file)`.
- For `.pdf`: replace whole-file `< 40` char check with `text = await extract_pdf_hybrid_text(raw_bytes)`.

### 6.2 New & Updated Endpoints (under `prefix="/api/syllabus"`)

| Method & Path | Request | Response | Behavior |
|---|---|---|---|
| `GET /{syllabus_id}/coverage` | — | `SyllabusCoverage` (or 404) | Calls `service.get_coverage_with_staleness(user.id, syllabus_id)`. |
| `POST /{syllabus_id}/coverage` | `CoverageComputeRequest` | `SyllabusCoverage` | Calls `service.compute_coverage(...)` (batched per module). |
| `POST /{syllabus_id}/coverage/stream` | `CoverageComputeRequest` | `text/event-stream` | Streams SSE frames (`event: <name>\ndata: <json>\n\n`). Must set headers `{"Cache-Control": "no-cache", "Connection": "keep-alive", "X-Accel-Buffering": "no"}`. |
| `PATCH /{syllabus_id}/tree` | `TreePatchRequest` | `SyllabusResponse` | Validates non-empty tree, calls `repo.update_tree(...)`, returns 404 if missing. |
| `PATCH /{syllabus_id}/topics/{topic_id}/status` | `TopicStatusOverrideRequest` | `SyllabusResponse` | Calls `repo.update_topic_manual_status(...)`, returns 404 if missing. |

---

## Phase 7: Frontend Client & UI (`frontend/lib/api/syllabus.ts` & `frontend/app/syllabus/page.tsx`)

### 7.1 Typed API Client (`frontend/lib/api/syllabus.ts`)

1. **Exact Types:** Mirror `SyllabusMetadata`, `Topic`, `MatchedChunkRef`, `TopicCoverage`, `SyllabusCoverage`, `CoverageComputeRequest`.
2. **Single Status Normalizer:**
   ```ts
   export type UiMasteryStatus = "mastered" | "learning" | "gap" | "unscanned";

   export function mapCoverageStatusToUi(
     backendStatus?: "good" | "partial" | "none",
     manualStatus?: "mastered" | "pinned" | "none"
   ): UiMasteryStatus {
     if (manualStatus === "mastered") return "mastered";
     if (!backendStatus) return "unscanned";
     if (backendStatus === "good") return "mastered";
     if (backendStatus === "partial") return "learning";
     return "gap";
   }
   ```
3. **SSE Consumer (`streamSyllabusCoverage`):**
   - Do NOT use `new EventSource()` (cannot pass `Authorization: Bearer` header).
   - Use `fetch(\`${API_BASE}/api/syllabus/${syllabusId}/coverage/stream\`, { method: "POST", headers: { "Content-Type": "application/json", ...authHeaders }, body: JSON.stringify(req), signal })`.
   - Read `response.body.getReader()` with `TextDecoder`, split on `"\n\n"`, parse `event:` and `data:` lines, and invoke callbacks:
     - `onStart(data)`
     - `onModuleScored(data)`
     - `onDone(coverage: SyllabusCoverage)`
     - `onError(message: string)`
4. **Add `patchSyllabusTree(syllabusId, tree)` and `patchTopicManualStatus(syllabusId, topicId, manualStatus)`.**

### 7.2 New Modular Frontend Components

1. **`frontend/components/syllabus/course-docs-selector.tsx`**
   - Props: `{ documents: DocumentSummary[]; selectedIds: string[]; onChange: (ids: string[]) => void }`
   - Renders a compact multi-select popover (`data-agent-target="course-docs-select"`) showing `"All Ready Docs"` when `selectedIds.length === 0`, or `"${selectedIds.length} Course Docs"` when filtered.

2. **`frontend/components/syllabus/coverage-inspector-drawer.tsx`**
   - Props: `{ topic: Topic | null; coverage: TopicCoverage | null; onClose: () => void; onToggleManualStatus: (topicId: string, next: ManualStatus) => Promise<void> }`
   - Displays:
     - Score breakdown (`Combined`, `Retrieval`, `Rubric LLM`).
     - 1-sentence `coverage.reason`.
     - `coverage.missing_concepts` as clickable red/amber pills.
     - `coverage.matched_chunks` cards showing `document_name`, `p. {page_number}`, similarity %, and snippet.
     - Manual override buttons: **"Mark Mastered (Offline/Textbook)"** and **"Pin for Exam"**.
     - Deep links: **"Study in /chat"** (`/chat?q=${encodeURIComponent(topic.title)}`), **"Analyze in /gaps"** (`/gaps?topic=${encodeURIComponent(topic.id)}`), **"Upload Missing Notes"** (`/ingest`).

3. **`frontend/components/syllabus/inline-topic-editor.tsx`**
   - Allows inline rename (`Enter` to save, `Esc` to cancel), `+ Add Subtopic`, and delete button on any `Topic` node; calls `patchSyllabusTree` optimistically with rollback + Sonner toast on error.

### 7.3 Page Refactor (`frontend/app/syllabus/page.tsx`)

Follow these exact edits in `page.tsx`:

1. **DELETE** `ADMIN_PATTERNS` client-side filtering and synthetic score assignment (`coverage: 70 + ((idx * 7) % 25)` and cyclic statuses).
2. **DELETE** `${child.title}: ${grandChild.title}` flattening; render a recursive `<TopicNode />` component keyed by `topic.id` so deep children keep exact 1:1 backend IDs for coverage lookup and inline editing.
3. **Real Coverage Lifecycle:**
   - When `selectedSyllabusId` changes, call `getSyllabusCoverage(selectedSyllabusId)`.
   - If `404`: set `coverage = null` and render a clear **"Run Coverage Scan"** button (`data-agent-target="run-coverage-btn"`). Do NOT auto-trigger LLM scans on page load.
   - If `200`: hydrate `coverage`. If `coverage.is_stale === true`, render an amber banner: *"New course materials detected — re-scan to update scores."*
   - Clicking **"Run Coverage Scan"** (or **"Re-scan"**) invokes `streamSyllabusCoverage(...)`, progressively updating `coverage.topics` as each `module_scored` event arrives so each module's progress bar animates live.
4. **Telemetry Strip (`StatCard`):**
   - Card 1: `numericValue={coverage ? Math.round(coverage.overall_score) : 0}` (show `"—"` if unscanned), plus delta pill when `coverage?.score_delta != null` (e.g., `+12%`).
   - Card 2: Count of mastered leaves vs total leaves (`mapCoverageStatusToUi(...) === "mastered"`).
   - Card 3: Detected gaps count + `syllabus.metadata.estimated_total_hours` if available.
5. **YouTube Modal Twin Signal:**
   - Inside the existing YouTube `<iframe>` modal, add a **"Mark Watched"** button that sends:
     ```ts
     POST /api/twin/signals
     {
       signal_type: "video_watched",
       topic_id: activeVideoTopic.id,
       topic_title: activeVideoTopic.title,
       metadata: { video_id: activeVideo.video_id, video_title: activeVideo.title }
     }
     ```
     Show a Sonner success toast `"Logged to Academic Digital Twin"` and disable the button for that video session.

---

## Phase 8: Verification & Automated Tests (`backend/tests/test_syllabus_v2.py`)

Write and execute `pytest backend/tests/test_syllabus_v2.py`. All 7 tests MUST pass before finishing:

1. `test_upload_limit_rejects_over_20mb`: Stream 21 MB dummy payload into `read_upload_with_limit` → asserts `HTTPException` with `status_code == 413`.
2. `test_hybrid_pdf_ocr_triggers_per_page`: Mock a 2-page PDF where Page 1 has 120 chars and Page 2 has 12 chars (`"Page 2"`) → asserts `transcribe_image_bytes` is called **once** (only for Page 2) and both pages appear in output.
3. `test_metadata_extracted_before_stripping`: Pass syllabus containing `"Module 1: Trees (6 hrs)"`, `"End-Sem Exam: 2026-12-18"`, and `"Textbooks:\n1. CLRS"` → asserts `metadata.estimated_total_hours == 6.0`, `"CLRS"` in `recommended_textbooks`, and `tree[0].estimated_hours == 6.0`.
4. `test_retrieval_score_quality_over_quantity`: Assert `compute_retrieval_score([0.88, 0.85]) > compute_retrieval_score([0.41, 0.41, 0.41, 0.41, 0.41])` and `compute_retrieval_score([]) == 0.0`.
5. `test_batched_module_llm_call_count`: Create 2 modules with 5 matched leaves each (10 leaves total) → mock Qdrant and Groq → run `compute_coverage` → assert `mock_groq.complete.call_count == 2` (NOT 10).
6. `test_fingerprint_short_circuit_skips_llm`: Run `compute_coverage` twice with identical ready documents and `force_recompute=False` → assert second run makes `0` Groq calls.
7. `test_ttl_cache_user_isolation`: Save syllabi under `user_a` and `user_b` with same `syllabus_id` → assert no cross-user overwrite in `_mem_syllabi`.

### Final Static Grep Check (Must Return 0 Matches)
```bash
grep -rn "llama-3.2-11b-vision-instruct" backend/
grep -rn "idx \* 7" frontend/app/syllabus/
grep -rn "numericValue={82}" frontend/app/syllabus/
```