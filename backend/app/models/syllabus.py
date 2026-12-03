from __future__ import annotations

from datetime import UTC, datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator

CoverageStatus = Literal["good", "partial", "none"]
ManualStatus = Literal["mastered", "pinned", "none"]


class SyllabusMetadata(BaseModel):
    estimated_total_hours: float | None = None
    exam_dates: list[str] = Field(default_factory=list)
    recommended_textbooks: list[str] = Field(default_factory=list)
    grading_notes: str | None = None


class Topic(BaseModel):
    id: str = Field(description="Unique identifier for the topic (e.g. slug or code)")
    title: str = Field(description="Short title of the topic")
    description: str | None = Field(
        default=None, description="Detailed description of what is covered in this topic"
    )
    estimated_hours: float | None = None
    manual_status: ManualStatus = "none"
    children: list[Topic] = Field(
        default_factory=list, description="Subtopics nested under this topic"
    )

    @model_validator(mode="before")
    @classmethod
    def _coerce_legacy_subtopics(cls, data: Any) -> Any:
        if isinstance(data, dict) and "subtopics" in data and "children" not in data:
            copied = dict(data)
            copied["children"] = copied.pop("subtopics") or []
            return copied
        return data

    @property
    def subtopics(self) -> list[Topic]:
        return self.children

    @subtopics.setter
    def subtopics(self, value: list[Topic]) -> None:
        self.children = value


# Rebuild the self-referential Pydantic model for nested children
Topic.model_rebuild()


class Syllabus(BaseModel):
    id: str = Field(description="Unique ID of the syllabus")
    user_id: str = Field(description="User ID who owns this syllabus")
    name: str = Field(description="Display name of the course or syllabus")
    raw_text: str = ""
    tree: list[Topic] = Field(default_factory=list, description="List of top-level topics")
    metadata: SyllabusMetadata = Field(default_factory=SyllabusMetadata)
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class MatchedChunkRef(BaseModel):
    document_id: str
    document_name: str = "Untitled Document"
    page_number: int = 1
    score: float = Field(ge=0.0, le=1.0)
    snippet: str = Field(default="", max_length=400)

    @model_validator(mode="before")
    @classmethod
    def _coerce_legacy_chunk_dict(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        copied = dict(data)
        if "document_name" not in copied and "document_filename" in copied:
            copied["document_name"] = copied.get("document_filename") or "Untitled Document"
        if "snippet" not in copied and "text" in copied:
            copied["snippet"] = str(copied.get("text") or "")[:350].strip()
        if "score" in copied and copied["score"] is not None:
            copied["score"] = max(0.0, min(1.0, float(copied["score"])))
        if "page_number" not in copied or copied["page_number"] is None:
            copied["page_number"] = 1
        return copied


class TopicCoverage(BaseModel):
    topic_id: str = Field(description="The ID of the topic")
    score: float = Field(ge=0.0, le=100.0)
    retrieval_score: float = Field(default=0.0, ge=0.0, le=100.0)
    llm_score: float = Field(default=0.0, ge=0.0, le=100.0)
    status: CoverageStatus = "none"
    reason: str = ""
    missing_concepts: list[str] = Field(default_factory=list)
    matched_chunks: list[MatchedChunkRef] = Field(
        default_factory=list, description="List of matched notes chunk citations"
    )

    @model_validator(mode="before")
    @classmethod
    def _coerce_legacy_explanation(cls, data: Any) -> Any:
        if isinstance(data, dict) and "explanation" in data and "reason" not in data:
            copied = dict(data)
            copied["reason"] = copied.pop("explanation") or ""
            return copied
        return data

    @property
    def explanation(self) -> str:
        return self.reason


class SyllabusCoverage(BaseModel):
    syllabus_id: str = Field(description="The ID of the syllabus")
    user_id: str = ""
    overall_score: float = Field(ge=0.0, le=100.0)
    previous_overall_score: float | None = None
    score_delta: float | None = None
    corpus_fingerprint: str = ""
    scoped_document_ids: list[str] = Field(default_factory=list)
    is_stale: bool = False
    topics: dict[str, TopicCoverage] = Field(
        default_factory=dict, description="Map of topic_id to its TopicCoverage details"
    )
    computed_at: datetime = Field(default_factory=lambda: datetime.now(UTC))

    @model_validator(mode="before")
    @classmethod
    def _coerce_legacy_updated_at(cls, data: Any) -> Any:
        if isinstance(data, dict) and "updated_at" in data and "computed_at" not in data:
            copied = dict(data)
            copied["computed_at"] = copied.pop("updated_at")
            return copied
        return data

    @property
    def updated_at(self) -> datetime:
        return self.computed_at


class CoverageComputeRequest(BaseModel):
    document_ids: list[str] | None = None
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


class SyllabusCreateRequest(BaseModel):
    name: str = Field(description="Display name of the course or syllabus")
    syllabus_text: str | None = Field(None, description="Raw pasted text of the syllabus")
    document_id: str | None = Field(
        None, description="Reference to a previously uploaded and OCR'd notes/syllabus document"
    )


class SyllabusResponse(BaseModel):
    id: str
    name: str
    created_at: datetime
    updated_at: datetime
    tree: list[Topic]
    metadata: SyllabusMetadata = Field(default_factory=SyllabusMetadata)


class SyllabusListResponse(BaseModel):
    items: list[SyllabusResponse]
