from __future__ import annotations

import asyncio
import hashlib
import json
import re
import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any

from opentelemetry import trace
from pydantic import BaseModel, Field, ValidationError, model_validator

from app.core.logging import get_logger
from app.models.syllabus import (
    CoverageComputeRequest,
    CoverageStatus,
    ManualStatus,
    MatchedChunkRef,
    ModuleBatchGradeItem,
    ModuleBatchGradeResponse,
    Syllabus,
    SyllabusCoverage,
    SyllabusMetadata,
    Topic,
    TopicCoverage,
)
from app.services import prompts

if TYPE_CHECKING:
    from app.repositories.document_repo import DocumentRepository
    from app.repositories.page_repo import PageRepository
    from app.repositories.qdrant_repo import QdrantRepository
    from app.repositories.syllabus_repo import SyllabusRepository
    from app.services.embedding_service import EmbeddingService
    from app.services.groq_client import GroqClient

log = get_logger(__name__)
tracer = trace.get_tracer(__name__)


# Helper models to validate LLM JSON structure directly
class LLMTopic(BaseModel):
    id: str
    title: str
    description: str | None = None
    estimated_hours: float | None = None
    children: list[LLMTopic] = Field(default_factory=list)

    @model_validator(mode="before")
    @classmethod
    def _coerce_subtopics(cls, data: Any) -> Any:
        if isinstance(data, dict) and "subtopics" in data and "children" not in data:
            copied = dict(data)
            copied["children"] = copied.pop("subtopics") or []
            return copied
        return data


LLMTopic.model_rebuild()


class LLMTopicTree(BaseModel):
    topics: list[LLMTopic]


class LLMCoverageGrade(BaseModel):
    score: float
    status: str
    explanation: str


class SyllabusServiceError(Exception):
    """Base error for SyllabusService operations."""


class SyllabusNotFoundError(SyllabusServiceError):
    """Raised when syllabus is not found."""


class SyllabusValidationError(SyllabusServiceError):
    """Raised when input validation fails."""


ADMIN_TOPIC_KEYWORDS = (
    "semester",
    "academic year",
    "academic calendar",
    "term",
    "course code",
    "subject code",
    "course credit",
    "credits",
    "credit hours",
    "instructor",
    "professor",
    "faculty",
    "office hours",
    "contact hours",
    "lecture hours",
    "grading",
    "evaluation",
    "assessment",
    "exam schedule",
    "examination",
    "marks distribution",
    "scheme of examination",
    "prerequisite",
    "pre-requisite",
    "co-requisite",
    "textbook",
    "reference book",
    "references",
    "bibliography",
    "attendance",
    "course objective",
    "course outcome",
    "program outcome",
    "department of",
    "college of",
    "university",
    "essential reading",
    "suggested reading",
    "recommended reading",
    "reading list",
)

ADMIN_SECTION_REGEX = re.compile(
    r"(?i)(?:^|\n)\s*(?:essential\s+reading|text\s*books?|reference\s*books?|suggested\s*readings?|recommended\s*reading|reading\s*list|references?|bibliography|evaluation|grading\s*scheme|marks\s*distribution|academic\s*calendar)\b.*$",
    re.DOTALL,
)

MODULE_SPLIT_REGEX = re.compile(
    r"(?i)(?:^|\s+)((?:module|unit|chapter|part)\s+(?:[0-9ivxlcdm]+|[a-z]))[:\-\s]*"
)

HOURS_CLEAN_REGEX = re.compile(r"(?i)\b\d+(?:\.\d+)?\s*(?:hours?|hrs?|periods?|lectures?)\b")

_TOTAL_HOURS_REGEX = re.compile(
    r"(?i)(?:[\(\[]?\s*(\d+(?:\.\d+)?)\s*(?:hrs?|hours?|lectures?|periods?)\s*[\)\]]?)"
)
_MODULE_HOURS_REGEX = re.compile(r"(?i)(\d+(?:\.\d+)?)\s*(?:hrs?|hours?|lectures?)")
_EXAM_KEYWORD_REGEX = re.compile(r"(?i)\b(?:midterm|mid-sem|end-sem|final|exam|quiz)\b")
_DATE_REGEX = re.compile(
    r"\b\d{4}-\d{2}-\d{2}\b"
    r"|\b\d{1,2}/\d{1,2}/\d{2,4}\b"
    r"|\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|"
    r"Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)"
    r"\s+\d{1,2}(?:,\s*\d{4})?\b"
)
_TEXTBOOK_HEADER_REGEX = re.compile(
    r"(?i)^\s*(?:text\s*books?|reference\s*books?|recommended\s*reading|essential\s*reading)\s*:?\s*(.*)$"
)
_GRADING_HEADER_REGEX = re.compile(r"(?i)^\s*(?:grading|evaluation|assessment)\b.*?:?\s*(.*)$")
_NEXT_MAJOR_HEADER_REGEX = re.compile(
    r"(?i)^\s*(?:module|unit|chapter|part|grading|evaluation|assessment|"
    r"text\s*books?|reference\s*books?|recommended\s*reading|exam|midterm|end-sem|final)\b"
)


def extract_syllabus_metadata(raw_text: str) -> SyllabusMetadata:
    """Extract total hours, exam dates, textbooks, and grading notes before stripping."""
    if not raw_text or not raw_text.strip():
        return SyllabusMetadata()

    hour_vals: list[float] = []
    for match in _TOTAL_HOURS_REGEX.findall(raw_text):
        try:
            hour_vals.append(float(match))
        except ValueError:
            continue
    estimated_total_hours = round(sum(hour_vals), 2) if hour_vals else None

    exam_dates: list[str] = []
    seen_dates: set[str] = set()
    for line in raw_text.splitlines():
        if not _EXAM_KEYWORD_REGEX.search(line):
            continue
        for date_match in _DATE_REGEX.findall(line):
            cleaned = date_match.strip()
            if cleaned and cleaned not in seen_dates:
                seen_dates.add(cleaned)
                exam_dates.append(cleaned)
                if len(exam_dates) >= 6:
                    break
        if len(exam_dates) >= 6:
            break

    recommended_textbooks: list[str] = []
    lines = raw_text.splitlines()
    idx = 0
    while idx < len(lines) and len(recommended_textbooks) < 8:
        tb_match = _TEXTBOOK_HEADER_REGEX.match(lines[idx])
        if not tb_match:
            idx += 1
            continue
        inline_rest = tb_match.group(1).strip()
        if inline_rest:
            cleaned_item = re.sub(r"^\s*(?:\d+[\.\)]\s*|[-*•]\s*)", "", inline_rest).strip()
            if cleaned_item and cleaned_item not in recommended_textbooks:
                recommended_textbooks.append(cleaned_item[:180])
        j = idx + 1
        while j < len(lines) and len(recommended_textbooks) < 8:
            nxt = lines[j].strip()
            if not nxt:
                if recommended_textbooks:
                    break
                j += 1
                continue
            if _NEXT_MAJOR_HEADER_REGEX.match(nxt) and not re.match(r"^\d+[\.\)]\s+", nxt):
                break
            cleaned_item = re.sub(r"^\s*(?:\d+[\.\)]\s*|[-*•]\s*)", "", nxt).strip()
            if cleaned_item and cleaned_item not in recommended_textbooks:
                recommended_textbooks.append(cleaned_item[:180])
            j += 1
        idx = j

    grading_notes: str | None = None
    for i, line in enumerate(lines):
        g_match = _GRADING_HEADER_REGEX.match(line)
        if not g_match:
            continue
        parts: list[str] = []
        if g_match.group(1).strip():
            parts.append(g_match.group(1).strip())
        for nxt in lines[i + 1 : i + 6]:
            stripped = nxt.strip()
            if not stripped or _NEXT_MAJOR_HEADER_REGEX.match(stripped):
                break
            parts.append(stripped)
        if parts:
            grading_notes = " ".join(parts).strip()[:250]
            break

    return SyllabusMetadata(
        estimated_total_hours=estimated_total_hours,
        exam_dates=exam_dates[:6],
        recommended_textbooks=recommended_textbooks[:8],
        grading_notes=grading_notes,
    )


def extract_module_hours(header_line: str) -> float | None:
    """Extract first numeric hour/lecture count from a module header line."""
    match = _MODULE_HOURS_REGEX.search(header_line or "")
    if not match:
        return None
    try:
        return float(match.group(1))
    except ValueError:
        return None


def _cap_word_boundary(text: str, max_len: int) -> str:
    if len(text) <= max_len:
        return text
    truncated = text[:max_len].rstrip()
    last_space = truncated.rfind(" ")
    if last_space > max_len // 2:
        return truncated[:last_space].rstrip(" ,;:-")
    return truncated


def split_dense_subtopics(body: str, max_len: int = 160) -> list[str]:
    """Split newline/bullet lists and long comma/semicolon clauses into crisp leaf subtopics."""
    if not body or not body.strip():
        return []

    raw_segments = re.split(r"\r?\n+|\s*•\s*|(?:^|\s)[-*]\s+", body)
    expanded: list[str] = []
    for seg in raw_segments:
        cleaned_seg = seg.strip()
        if not cleaned_seg:
            continue
        if len(cleaned_seg) > 80 and (";" in cleaned_seg or cleaned_seg.count(",") >= 2):
            semi_parts = [p.strip() for p in cleaned_seg.split(";") if p.strip()]
            for sp in semi_parts:
                comma_parts = re.split(r",(?![^(]*\))", sp)
                expanded.extend(cp.strip() for cp in comma_parts if cp.strip())
        else:
            expanded.append(cleaned_seg)

    subtopics: list[str] = []
    for frag in expanded:
        cleaned = frag.strip(" -–—\t.,:;")
        if len(cleaned) < 3:
            continue
        subtopics.append(_cap_word_boundary(cleaned, max_len))
    return subtopics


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
    document_records: list[Any],
    scoped_document_ids: list[str] | None = None,
) -> str:
    """
    Deterministic SHA-256 fingerprint of ready/indexed documents in scope.
    Supports both dict records ({id, updated_at/created_at, status}) and Document models.
    """
    scope_set = set(scoped_document_ids) if scoped_document_ids else None
    ready_tokens: list[str] = []
    for d in document_records:
        if isinstance(d, dict):
            doc_id = str(d.get("id") or "")
            raw_status = d.get("status")
            ts = d.get("updated_at") or d.get("created_at") or ""
        else:
            doc_id = str(getattr(d, "id", "") or "")
            raw_status = getattr(d, "status", None)
            ts = getattr(d, "updated_at", None) or getattr(d, "created_at", None) or ""
        status_val = str(getattr(raw_status, "value", raw_status) or "").lower()
        ts_val = ts.isoformat() if isinstance(ts, datetime) else str(ts)
        if (
            status_val in ("ready", "indexed")
            and doc_id
            and (scope_set is None or doc_id in scope_set)
        ):
            ready_tokens.append(f"{doc_id}:{ts_val}")
    ready_tokens.sort()
    raw = "|".join(ready_tokens)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]


def _is_administrative_topic(title: str) -> bool:
    t = title.strip().lower()
    if not t:
        return True
    for kw in ADMIN_TOPIC_KEYWORDS:
        if kw in t and len(t) < len(kw) + 35:
            return True
        if t.startswith(f"{kw}:") or t.startswith(f"{kw} -") or t.startswith(f"{kw} "):
            return True
    return False


def _clean_hours_and_empty_parens(text: str) -> str:
    cleaned = HOURS_CLEAN_REGEX.sub("", text)
    cleaned = re.sub(r"\(\s*\)|\[\s*\]", "", cleaned)
    return re.sub(r"[ \t]{2,}", " ", cleaned).strip()


def _parse_syllabus_deterministic(text: str) -> list[Topic]:
    """Deterministically extracts Module blocks, module hours, and distinct Subtopics."""
    cleaned_full = ADMIN_SECTION_REGEX.sub("", text).strip()
    matches = list(MODULE_SPLIT_REGEX.finditer(cleaned_full))
    module_chunks: list[tuple[str, str, float | None]] = []

    if matches:
        first_m = matches[0]
        if first_m.start() > 0:
            pre_raw = cleaned_full[: first_m.start()].strip()
            pre_first_line = pre_raw.splitlines()[0] if pre_raw else ""
            pre_hours = extract_module_hours(pre_first_line)
            pre_text = _clean_hours_and_empty_parens(pre_raw)
            if len(pre_text) > 10:
                first_tag = first_m.group(1).strip()
                if re.search(r"(?i)\b(?:ii|2)\b", first_tag):
                    mod1_tag = re.sub(r"(?i)\b(?:ii|2)\b", "I", first_tag)
                else:
                    mod1_tag = "Module I"
                module_chunks.append((mod1_tag, pre_text, pre_hours))

        for i, m in enumerate(matches):
            tag = m.group(1).strip()
            start = m.end()
            end = matches[i + 1].start() if i + 1 < len(matches) else len(cleaned_full)
            raw_body = cleaned_full[start:end].strip()
            raw_header_segment = cleaned_full[m.start() : end]
            header_line = raw_header_segment.splitlines()[0] if raw_header_segment else tag
            mod_hours = extract_module_hours(header_line)
            body = _clean_hours_and_empty_parens(raw_body)
            module_chunks.append((tag, body, mod_hours))
    else:
        lines = [
            line.strip("- *#\t")
            for line in cleaned_full.splitlines()
            if len(line.strip("- *#\t")) > 3 and not _is_administrative_topic(line.strip("- *#\t"))
        ]
        if len(lines) > 1:
            for idx, line in enumerate(lines[:10], start=1):
                mod_hours = extract_module_hours(line)
                module_chunks.append(
                    (f"Module {idx}", _clean_hours_and_empty_parens(line), mod_hours)
                )
        else:
            module_chunks.append(
                (
                    "Module I",
                    _clean_hours_and_empty_parens(cleaned_full),
                    extract_module_hours(cleaned_full),
                )
            )

    result_modules: list[Topic] = []
    for mod_idx, (tag, body, mod_hours) in enumerate(module_chunks, start=1):
        dense_items = split_dense_subtopics(body, max_len=160)
        # Fallback sentence splitter for compact single-line summaries without bullets/long lists
        if len(dense_items) <= 1 and body:
            sentence_items = re.split(r"(?<=[.?!;])\s+|(?:,\s+(?=[A-Z][a-z]))", body)
            if len(sentence_items) > len(dense_items):
                dense_items = sentence_items

        children: list[Topic] = []
        for raw in dense_items:
            s = raw.strip(" -–—\t.,:;")
            if not s or len(s) < 3 or _is_administrative_topic(s):
                continue
            if HOURS_CLEAN_REGEX.fullmatch(s):
                continue
            children.append(
                Topic(
                    id=f"sub-{mod_idx}-{len(children) + 1}",
                    title=_cap_word_boundary(s, 160),
                    description="Curriculum sub-topic",
                    children=[],
                )
            )

        first_concept = children[0].title if children else ""
        if first_concept:
            concept_head = re.split(r":|\s+[-–—]\s+", first_concept)[0].strip()
            if len(concept_head) > 65:
                concept_head = concept_head[:65].strip() + "..."
            mod_title = (
                f"{tag}: {concept_head}" if not tag.lower().endswith(concept_head.lower()) else tag
            )
        else:
            mod_title = tag

        result_modules.append(
            Topic(
                id=f"mod-{mod_idx}",
                title=mod_title[:120],
                description=f"Course module covering {len(children)} core concepts.",
                estimated_hours=mod_hours,
                children=children,
            )
        )

    return result_modules


def _strip_json_fences(raw: str) -> str:
    cleaned = raw.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    return cleaned.strip()


def _is_rate_limit_error(exc: Exception) -> bool:
    status_code = getattr(exc, "status_code", None)
    if status_code == 429:
        return True
    response = getattr(exc, "response", None)
    if getattr(response, "status_code", None) == 429:
        return True
    msg = str(exc).lower()
    return "429" in msg or "rate limit" in msg or "rate_limit" in msg


def _collect_leaf_topics(topic: Topic) -> list[Topic]:
    if not topic.children:
        return [topic]
    leaves: list[Topic] = []
    for child in topic.children:
        leaves.extend(_collect_leaf_topics(child))
    return leaves


def _roll_up_node_coverage(node: Topic, topics_map: dict[str, TopicCoverage]) -> TopicCoverage:
    if not node.children:
        return topics_map[node.id]
    child_covs = [_roll_up_node_coverage(ch, topics_map) for ch in node.children]
    all_have_hours = bool(node.children) and all(
        ch.estimated_hours is not None and ch.estimated_hours > 0 for ch in node.children
    )
    if all_have_hours:
        total_hrs = sum(float(ch.estimated_hours or 0.0) for ch in node.children)
        avg_score = round(
            sum(float(ch.estimated_hours or 0.0) * topics_map[ch.id].score for ch in node.children)
            / total_hrs,
            2,
        )
    else:
        avg_score = (
            round(sum(c.score for c in child_covs) / len(child_covs), 2) if child_covs else 0.0
        )
    node_cov = TopicCoverage(
        topic_id=node.id,
        score=avg_score,
        retrieval_score=(
            round(sum(c.retrieval_score for c in child_covs) / len(child_covs), 2)
            if child_covs
            else 0.0
        ),
        llm_score=(
            round(sum(c.llm_score for c in child_covs) / len(child_covs), 2) if child_covs else 0.0
        ),
        status=classify_status(avg_score),
        reason=f"Roll-up across {len(node.children)} subtopics.",
        missing_concepts=[],
        matched_chunks=[],
    )
    topics_map[node.id] = node_cov
    return node_cov


@dataclass
class _LeafContext:
    topic: Topic
    module_id: str
    module_title: str
    retrieval_score: float
    matched_chunks: list[MatchedChunkRef]
    chunk_texts: list[str]


class SyllabusService:
    def __init__(
        self,
        *,
        syllabus_repo: SyllabusRepository,
        doc_repo: DocumentRepository | None = None,
        page_repo: PageRepository | None = None,
        qdrant_repo: QdrantRepository | None = None,
        embedder: EmbeddingService | None = None,
        groq: GroqClient | None = None,
    ) -> None:
        self._syllabus_repo = syllabus_repo
        self._doc_repo = doc_repo
        self._page_repo = page_repo
        self._qdrant_repo = qdrant_repo
        self._embedder = embedder
        self._groq = groq

    async def create_syllabus(
        self,
        user_id: str,
        name: str,
        syllabus_text: str | None = None,
        document_id: str | None = None,
    ) -> Syllabus:
        """Create a syllabus, extracting metadata BEFORE noise stripping and parsing topic tree."""
        if not syllabus_text and not document_id:
            raise SyllabusValidationError("Either syllabus_text or document_id must be provided")
        if syllabus_text and document_id:
            raise SyllabusValidationError("Provide either syllabus_text or document_id, not both")

        text_to_parse = ""
        if syllabus_text:
            text_to_parse = syllabus_text.strip()
        else:
            assert document_id is not None
            if self._doc_repo is None or self._page_repo is None:
                raise SyllabusValidationError("Document lookup is unavailable")
            doc = await self._doc_repo.get(user_id, document_id)
            if not doc:
                raise SyllabusValidationError("Document not found or access denied")
            pages = await self._page_repo.list_pages(user_id, document_id)
            if not pages:
                raise SyllabusValidationError("Document pages not found. Wait for OCR to complete.")
            text_to_parse = "\n\n".join(p.text for p in pages if p.text)

        if not text_to_parse:
            raise SyllabusValidationError("No text content available in syllabus")

        metadata = extract_syllabus_metadata(text_to_parse)
        tree = await self._extract_topic_tree(text_to_parse)

        now = datetime.now(UTC)
        syllabus = Syllabus(
            id=str(uuid.uuid4()),
            user_id=user_id,
            name=name,
            raw_text=text_to_parse,
            tree=tree,
            metadata=metadata,
            created_at=now,
            updated_at=now,
        )

        await self._syllabus_repo.create(syllabus)
        log.info("syllabus.created", user_id=user_id, syllabus_id=syllabus.id, name=name)
        return syllabus

    async def get_syllabus(self, user_id: str, syllabus_id: str) -> Syllabus | None:
        return await self._syllabus_repo.get(user_id, syllabus_id)

    async def list_syllabi(self, user_id: str, limit: int = 50) -> list[Syllabus]:
        return await self._syllabus_repo.list(user_id, limit=limit)

    async def delete_syllabus(self, user_id: str, syllabus_id: str) -> None:
        await self._syllabus_repo.delete(user_id, syllabus_id)
        await self._syllabus_repo.delete_coverage(user_id, syllabus_id)
        log.info("syllabus.deleted", user_id=user_id, syllabus_id=syllabus_id)

    async def update_tree(
        self,
        user_id: str,
        syllabus_id: str,
        tree: list[Topic],
    ) -> Syllabus | None:
        return await self._syllabus_repo.update_tree(user_id, syllabus_id, tree)

    async def update_topic_manual_status(
        self,
        user_id: str,
        syllabus_id: str,
        topic_id: str,
        manual_status: ManualStatus,
    ) -> Syllabus | None:
        return await self._syllabus_repo.update_topic_manual_status(
            user_id, syllabus_id, topic_id, manual_status
        )

    async def _list_user_documents(self, user_id: str) -> list[Any]:
        if self._doc_repo is None:
            return []
        if hasattr(self._doc_repo, "list"):
            try:
                return await self._doc_repo.list(user_id, limit=200)
            except TypeError:
                return await self._doc_repo.list(user_id)  # type: ignore[call-arg]
            except Exception as exc:
                log.warning("syllabus.doc_list_failed", user_id=user_id, error=str(exc))
                return []
        return []

    async def _retrieve_leaf_context(
        self,
        user_id: str,
        leaf: Topic,
        module_id: str,
        module_title: str,
        req: CoverageComputeRequest,
        sem: asyncio.Semaphore,
    ) -> _LeafContext:
        async with sem:
            topic_query = f"{leaf.title}: {leaf.description or ''}"
            qvec = await self._embedder.embed_one(topic_query)  # type: ignore[union-attr]
            hits = await self._qdrant_repo.search(  # type: ignore[union-attr]
                user_id=user_id,
                query_vector=qvec,
                top_k=5,
                document_ids=req.document_ids,
            )
            valid_hits = [h for h in hits if h.score >= req.similarity_threshold]
            matched_chunks = [
                MatchedChunkRef(
                    document_id=str(h.document_id),
                    document_name=(
                        getattr(h, "document_filename", None)
                        or getattr(h, "document_name", None)
                        or "Untitled Document"
                    ),
                    page_number=int(getattr(h, "page_number", 1) or 1),
                    score=max(0.0, min(1.0, float(h.score))),
                    snippet=str(h.text or "").strip()[:350],
                )
                for h in valid_hits
            ]
            retrieval_score = compute_retrieval_score(
                [float(h.score) for h in hits],
                threshold=req.similarity_threshold,
            )
            chunk_texts = [
                str(h.text or "").strip() for h in valid_hits if str(h.text or "").strip()
            ]
            return _LeafContext(
                topic=leaf,
                module_id=module_id,
                module_title=module_title,
                retrieval_score=retrieval_score,
                matched_chunks=matched_chunks,
                chunk_texts=chunk_texts,
            )

    async def _call_groq_with_rate_limit_retry(self, prompt: str) -> str:
        delays = (1.5, 3.5)
        attempt = 0
        while True:
            try:
                return await self._groq.complete(  # type: ignore[union-attr]
                    prompt, json_mode=True, temperature=0.0
                )
            except Exception as exc:
                if _is_rate_limit_error(exc) and attempt < len(delays):
                    wait_s = delays[attempt]
                    attempt += 1
                    log.warning("syllabus.groq_rate_limited", retry=attempt, wait_seconds=wait_s)
                    await asyncio.sleep(wait_s)
                    continue
                raise

    async def _grade_module_batch(
        self,
        module_title: str,
        matched_leaves: list[_LeafContext],
        groq_sem: asyncio.Semaphore,
    ) -> dict[str, ModuleBatchGradeItem]:
        if not matched_leaves:
            return {}

        payload = [
            {
                "topic_id": ctx.topic.id,
                "title": ctx.topic.title,
                "excerpts": [txt[:450] for txt in ctx.chunk_texts[:3]],
            }
            for ctx in matched_leaves
        ]
        template = prompts.load("topic_coverage", "v2")
        prompt = template.format(
            module_title=module_title,
            subtopics_payload_json=json.dumps(payload, ensure_ascii=False),
        )

        def fallback_item(topic_id: str) -> ModuleBatchGradeItem:
            return ModuleBatchGradeItem(
                topic_id=topic_id,
                score=50.0,
                reason="Automated rubric unavailable; scored via retrieval fallback.",
                missing_concepts=[],
            )

        grades_by_id: dict[str, ModuleBatchGradeItem] = {}
        raw_out = ""
        async with groq_sem:
            with tracer.start_as_current_span("syllabus.grade_module_batch"):
                try:
                    raw_out = await self._call_groq_with_rate_limit_retry(prompt)
                    parsed = ModuleBatchGradeResponse.model_validate_json(
                        _strip_json_fences(raw_out)
                    )
                    grades_by_id = {item.topic_id: item for item in parsed.grades}
                except (json.JSONDecodeError, ValidationError) as exc:
                    log.warning("syllabus.grade_module_batch.validation_failed", error=str(exc))
                    corrected_prompt = (
                        f"The previous output failed JSON schema validation with error:\n{exc}\n\n"
                        f"Invalid output:\n{raw_out or 'empty'}\n\n"
                        'Return ONLY valid JSON matching {"grades": [{"topic_id": "...", "score": 0-100, "reason": "...", "missing_concepts": []}]}.'
                    )
                    try:
                        raw_retry = await self._call_groq_with_rate_limit_retry(corrected_prompt)
                        parsed_retry = ModuleBatchGradeResponse.model_validate_json(
                            _strip_json_fences(raw_retry)
                        )
                        grades_by_id = {item.topic_id: item for item in parsed_retry.grades}
                    except Exception as retry_exc:
                        log.error("syllabus.grade_module_batch.retry_failed", error=str(retry_exc))
                        grades_by_id = {}
                except Exception as exc:
                    log.error("syllabus.grade_module_batch.failed", error=str(exc))
                    grades_by_id = {}

        for ctx in matched_leaves:
            if ctx.topic.id not in grades_by_id:
                grades_by_id[ctx.topic.id] = fallback_item(ctx.topic.id)
        return grades_by_id

    async def stream_coverage(
        self,
        user_id: str,
        syllabus_id: str,
        req: CoverageComputeRequest,
    ) -> AsyncIterator[dict[str, Any]]:
        """Compute module-batched coverage and stream SSE lifecycle events."""
        syllabus = await self.get_syllabus(user_id, syllabus_id)
        if not syllabus:
            raise SyllabusNotFoundError(f"Syllabus {syllabus_id} not found")

        prev_coverage = await self._syllabus_repo.get_coverage(user_id, syllabus_id)
        doc_records = await self._list_user_documents(user_id)
        scoped_ids = list(req.document_ids or [])
        fingerprint = compute_corpus_fingerprint(
            doc_records, scoped_document_ids=scoped_ids if scoped_ids else None
        )

        if (
            prev_coverage is not None
            and not req.force_recompute
            and prev_coverage.corpus_fingerprint == fingerprint
            and prev_coverage.scoped_document_ids == scoped_ids
        ):
            yield {"event": "done", "data": prev_coverage.model_dump(mode="json")}
            return

        total_modules = len(syllabus.tree)
        yield {
            "event": "start",
            "data": {"total_modules": total_modules, "syllabus_id": syllabus_id},
        }

        retrieval_sem = asyncio.Semaphore(5)
        groq_sem = asyncio.Semaphore(2)
        all_topics_map: dict[str, TopicCoverage] = {}
        all_leaf_scores: list[float] = []

        for idx, mod in enumerate(syllabus.tree):
            mod_leaves = _collect_leaf_topics(mod)
            contexts = await asyncio.gather(
                *(
                    self._retrieve_leaf_context(
                        user_id, leaf, mod.id, mod.title, req, retrieval_sem
                    )
                    for leaf in mod_leaves
                )
            )
            zero_match = [ctx for ctx in contexts if not ctx.matched_chunks]
            matched = [ctx for ctx in contexts if ctx.matched_chunks]

            mod_topics_map: dict[str, TopicCoverage] = {}
            for ctx in zero_match:
                cov = TopicCoverage(
                    topic_id=ctx.topic.id,
                    score=0.0,
                    retrieval_score=0.0,
                    llm_score=0.0,
                    status="none",
                    reason="No matching study notes found in indexed documents.",
                    missing_concepts=[ctx.topic.title],
                    matched_chunks=[],
                )
                mod_topics_map[ctx.topic.id] = cov
                all_leaf_scores.append(0.0)

            grades = await self._grade_module_batch(mod.title, matched, groq_sem)
            for ctx in matched:
                grade = grades[ctx.topic.id]
                combined = round(
                    max(
                        0.0,
                        min(
                            100.0,
                            (req.retrieval_weight * ctx.retrieval_score)
                            + (req.llm_weight * grade.score),
                        ),
                    ),
                    2,
                )
                cov = TopicCoverage(
                    topic_id=ctx.topic.id,
                    score=combined,
                    retrieval_score=ctx.retrieval_score,
                    llm_score=grade.score,
                    status=classify_status(combined),
                    reason=grade.reason,
                    missing_concepts=grade.missing_concepts,
                    matched_chunks=ctx.matched_chunks,
                )
                mod_topics_map[ctx.topic.id] = cov
                all_leaf_scores.append(combined)

            mod_cov = _roll_up_node_coverage(mod, mod_topics_map)
            all_topics_map.update(mod_topics_map)
            yield {
                "event": "module_scored",
                "data": {
                    "module_id": mod.id,
                    "module_score": mod_cov.score,
                    "completed_modules": idx + 1,
                    "total_modules": total_modules,
                    "topics": {k: v.model_dump(mode="json") for k, v in mod_topics_map.items()},
                },
            }

        all_modules_have_hours = bool(syllabus.tree) and all(
            mod.estimated_hours is not None and mod.estimated_hours > 0 for mod in syllabus.tree
        )
        if all_modules_have_hours:
            total_mod_hours = sum(float(m.estimated_hours or 0.0) for m in syllabus.tree)
            overall_score = round(
                sum(
                    float(m.estimated_hours or 0.0) * all_topics_map[m.id].score
                    for m in syllabus.tree
                )
                / total_mod_hours,
                2,
            )
        else:
            overall_score = (
                round(sum(all_leaf_scores) / len(all_leaf_scores), 2) if all_leaf_scores else 0.0
            )

        previous_overall_score = prev_coverage.overall_score if prev_coverage is not None else None
        score_delta = (
            round(overall_score - previous_overall_score, 2)
            if previous_overall_score is not None
            else None
        )

        final_coverage = SyllabusCoverage(
            syllabus_id=syllabus.id,
            user_id=user_id,
            overall_score=overall_score,
            previous_overall_score=previous_overall_score,
            score_delta=score_delta,
            corpus_fingerprint=fingerprint,
            scoped_document_ids=scoped_ids,
            is_stale=False,
            topics=all_topics_map,
            computed_at=datetime.now(UTC),
        )
        await self._syllabus_repo.save_coverage(user_id, final_coverage)
        log.info(
            "syllabus.coverage_computed",
            user_id=user_id,
            syllabus_id=syllabus.id,
            overall_score=overall_score,
        )
        yield {"event": "done", "data": final_coverage.model_dump(mode="json")}

    async def compute_coverage(
        self,
        user_id: str,
        syllabus_id: str,
        document_ids: list[str] | CoverageComputeRequest | None = None,
        similarity_threshold: float = 0.4,
        retrieval_weight: float = 0.3,
        llm_weight: float = 0.7,
        force_recompute: bool = False,
        request: CoverageComputeRequest | None = None,
    ) -> SyllabusCoverage:
        """Compute coverage score for all topics in the syllabus."""
        if request is not None:
            req = request
        elif isinstance(document_ids, CoverageComputeRequest):
            req = document_ids
        else:
            req = CoverageComputeRequest(
                document_ids=document_ids,
                similarity_threshold=similarity_threshold,
                retrieval_weight=retrieval_weight,
                llm_weight=llm_weight,
                force_recompute=force_recompute,
            )

        final_data: dict[str, Any] | None = None
        async for evt in self.stream_coverage(user_id, syllabus_id, req):
            if evt.get("event") == "done":
                final_data = evt["data"]
        if final_data is None:
            raise SyllabusServiceError("Coverage stream ended without final payload")
        return SyllabusCoverage.model_validate(final_data)

    async def get_coverage(self, user_id: str, syllabus_id: str) -> SyllabusCoverage | None:
        return await self._syllabus_repo.get_coverage(user_id, syllabus_id)

    async def get_coverage_with_staleness(
        self, user_id: str, syllabus_id: str
    ) -> SyllabusCoverage | None:
        coverage = await self._syllabus_repo.get_coverage(user_id, syllabus_id)
        if coverage is None:
            return None
        doc_records = await self._list_user_documents(user_id)
        current_fp = compute_corpus_fingerprint(
            doc_records,
            scoped_document_ids=coverage.scoped_document_ids or None,
        )
        is_stale = current_fp != coverage.corpus_fingerprint
        return coverage.model_copy(update={"is_stale": is_stale})

    # ------- Internal Helpers / LLM JSON validation retries -------

    async def _extract_topic_tree(self, text: str) -> list[Topic]:
        """Extract Module and Subtopic tree from syllabus text."""
        if MODULE_SPLIT_REGEX.search(text):
            parsed_modules = _parse_syllabus_deterministic(text)
            if parsed_modules:
                return parsed_modules

        template = prompts.load("syllabus_extraction", "v1")
        prompt = template.format(syllabus_text=text)

        with tracer.start_as_current_span("syllabus.extract_tree"):
            raw_out = ""
            try:
                raw_out = await self._groq.complete(  # type: ignore[union-attr]
                    prompt, json_mode=True, temperature=0.0
                )
                parsed = LLMTopicTree.model_validate_json(_strip_json_fences(raw_out))
                mapped = self._map_llm_topics(parsed.topics)
                if mapped:
                    return mapped
            except Exception as exc:
                log.warning("syllabus.extract_tree.validation_failed", error=str(exc))
                corrected_prompt = (
                    f"The previous output failed validation with the following error:\n{exc}\n\n"
                    f"Here was the invalid output:\n"
                    f"{raw_out or 'empty'}\n\n"
                    "Correct the output and return a valid JSON object matching "
                    "the requested schema structure strictly. "
                    "Return ONLY raw parseable JSON."
                )
                try:
                    raw_out_retry = await self._groq.complete(  # type: ignore[union-attr]
                        corrected_prompt, json_mode=True, temperature=0.0
                    )
                    parsed_retry = LLMTopicTree.model_validate_json(
                        _strip_json_fences(raw_out_retry)
                    )
                    mapped_retry = self._map_llm_topics(parsed_retry.topics)
                    if mapped_retry:
                        return mapped_retry
                except Exception as final_exc:
                    log.error("syllabus.extract_tree.retry_failed", error=str(final_exc))

            return _parse_syllabus_deterministic(text)

    def _map_llm_topics(self, llm_topics: list[LLMTopic]) -> list[Topic]:
        """Recursively map LLMTopic models to Topic models while filtering administrative noise."""
        result: list[Topic] = []
        for t in llm_topics:
            if _is_administrative_topic(t.title):
                continue

            cleaned_children = [
                c for c in self._map_llm_topics(t.children) if not _is_administrative_topic(c.title)
            ]

            result.append(
                Topic(
                    id=t.id,
                    title=t.title,
                    description=t.description,
                    estimated_hours=t.estimated_hours or extract_module_hours(t.title),
                    children=cleaned_children,
                )
            )
        return result
