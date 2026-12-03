from __future__ import annotations

from typing import Literal
from uuid import uuid4

from pydantic import BaseModel, Field

PriorityLevel = Literal["high", "medium", "low"]
BlockType = Literal["learn", "review", "mock"]
DiffChangeType = Literal["added", "removed", "rescheduled", "duration_changed"]


def _new_block_id() -> str:
    return f"blk_{uuid4().hex[:10]}"


class TopicGapInput(BaseModel):
    topic_id: str = Field(description="Unique topic ID from syllabus or custom input")
    topic_title: str = Field(description="Display title of the topic")
    priority: PriorityLevel = Field(default="medium", description="Priority level of the topic")
    estimated_hours: float | None = Field(
        default=None, gt=0.0, le=100.0, description="Estimated remaining study hours"
    )
    current_coverage: float | None = Field(
        default=None, ge=0.0, le=100.0, description="Existing coverage percentage (0-100)"
    )
    prerequisite_ids: list[str] = Field(
        default_factory=list, description="Prerequisite topic IDs that should be studied first"
    )
    notes: str = Field(default="", description="Optional study notes or guidance")


class StudyBlock(BaseModel):
    block_id: str = Field(default_factory=_new_block_id, description="Unique study block ID")
    topic_id: str = Field(description="Unique topic ID from syllabus")
    topic_title: str = Field(description="Title of the topic to study")
    allocated_minutes: int = Field(
        ge=15, description="Duration in minutes allocated to this topic block"
    )
    priority: PriorityLevel = Field(
        default="medium", description="Priority level of the topic"
    )
    block_type: BlockType = Field(
        default="learn", description="Session type: learn, review, or mock"
    )
    notes: str = Field(
        default="", description="Study recommendation or instructions for this block"
    )
    completed: bool = Field(default=False, description="Whether the block is marked completed")
    completed_at: str | None = Field(
        default=None, description="ISO timestamp when the block was completed"
    )


class DaySchedule(BaseModel):
    date: str = Field(description="ISO date string YYYY-MM-DD")
    available_hours: float = Field(description="Available study hours for this day")
    is_rest_day: bool = Field(default=False, description="Whether this date is a rest day")
    blocks: list[StudyBlock] = Field(
        default_factory=list, description="List of scheduled study blocks for the day"
    )


class RevisionPlan(BaseModel):
    plan_id: str = Field(description="Unique plan identifier")
    user_id: str = Field(description="User ID owner of the plan")
    exam_date: str = Field(description="Target exam date YYYY-MM-DD")
    daily_hours: float = Field(description="Daily available study hours constraint")
    weekend_hours: float | None = Field(
        default=None, description="Optional override for Saturday/Sunday study hours"
    )
    rest_weekdays: list[int] = Field(
        default_factory=list, description="Weekday indices (0=Mon .. 6=Sun) marked as rest days"
    )
    syllabus_id: str | None = Field(
        default=None, description="Optional linked syllabus ID"
    )
    parent_plan_id: str | None = Field(
        default=None, description="Parent plan ID if created via rebalance"
    )
    schedules: list[DaySchedule] = Field(
        default_factory=list, description="Day-by-day revision schedule"
    )
    total_hours_allocated: float = Field(
        default=0.0, description="Total hours allocated across all days"
    )
    completion_percent: float = Field(
        default=0.0, description="Percentage of allocated minutes completed"
    )
    unscheduled_topic_ids: list[str] = Field(
        default_factory=list, description="Topic IDs that could not fit before exam date"
    )
    created_at: str = Field(description="ISO timestamp when plan was generated")


class PlanSummary(BaseModel):
    plan_id: str = Field(description="Unique plan identifier")
    exam_date: str = Field(description="Target exam date YYYY-MM-DD")
    daily_hours: float = Field(description="Daily available study hours")
    total_hours_allocated: float = Field(default=0.0, description="Total allocated hours")
    completion_percent: float = Field(default=0.0, description="Completion percentage")
    parent_plan_id: str | None = Field(default=None, description="Parent plan ID if rebalanced")
    created_at: str = Field(description="ISO timestamp when plan was generated")


class PlanDiffItem(BaseModel):
    change_type: DiffChangeType = Field(description="Type of change detected")
    topic_id: str = Field(description="Topic ID")
    topic_title: str = Field(description="Title of the topic")
    old_date: str | None = Field(default=None, description="Previous scheduled date if applicable")
    new_date: str | None = Field(default=None, description="New scheduled date if applicable")
    old_dates: list[str] = Field(
        default_factory=list, description="All scheduled dates in old plan"
    )
    new_dates: list[str] = Field(
        default_factory=list, description="All scheduled dates in new plan"
    )
    old_minutes: int | None = Field(default=None, description="Previous allocated minutes")
    new_minutes: int | None = Field(default=None, description="New allocated minutes")
    details: str = Field(default="", description="Human-readable explanation of the change")


class PlanDiffResponse(BaseModel):
    old_plan_id: str = Field(description="Old plan ID compared")
    new_plan_id: str = Field(description="New plan ID compared")
    diffs: list[PlanDiffItem] = Field(
        default_factory=list, description="List of semantic diff items"
    )


class PlannerRunRequest(BaseModel):
    exam_date: str = Field(description="Target exam date in YYYY-MM-DD format")
    daily_hours: float = Field(
        default=2.0, gt=0.0, le=16.0, description="Available study hours per weekday"
    )
    weekend_hours: float | None = Field(
        default=None, gt=0.0, le=16.0, description="Optional weekend hours override"
    )
    rest_weekdays: list[int] = Field(
        default_factory=list, description="Weekday indices (0=Mon .. 6=Sun) marked as rest days"
    )
    max_block_minutes: int = Field(
        default=90, ge=30, le=120, description="Maximum minutes per single study block"
    )
    include_spaced_reviews: bool = Field(
        default=True, description="Whether to inject spaced repetition review & mock blocks"
    )
    syllabus_id: str | None = Field(
        default=None, description="Optional syllabus ID to hydrate gaps from"
    )
    topic_gaps: list[TopicGapInput] = Field(
        default_factory=list, description="List of topic gaps to schedule"
    )
    enrich_with_llm: bool = Field(
        default=False, description="Optionally enrich block notes via a single Groq call"
    )


class BlockStatusPatchRequest(BaseModel):
    completed: bool = Field(description="Target completion state for the study block")


class RebalanceRequest(BaseModel):
    daily_hours: float | None = Field(
        default=None, gt=0.0, le=16.0, description="Optional updated daily study hours"
    )
    weekend_hours: float | None = Field(
        default=None, gt=0.0, le=16.0, description="Optional updated weekend study hours"
    )
