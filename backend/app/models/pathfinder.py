from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

SkillStatus = Literal["ready", "weak", "missing"]
SkillPriority = Literal["core", "recommended"]
GoalSource = Literal["preset", "custom", "jd"]
EvidenceType = Literal["notes", "syllabus", "graph", "twin", "semantic"]
ProjectDifficulty = Literal["starter", "intermediate", "capstone"]


class EvidenceSource(BaseModel):
    source_type: EvidenceType
    label: str
    detail: str = ""
    score: float = Field(default=0.0, ge=0.0, le=1.0)


class RecommendedProject(BaseModel):
    title: str
    description: str
    target_skills: list[str] = Field(default_factory=list)
    difficulty: ProjectDifficulty = "intermediate"
    estimated_hours: int = Field(default=12, ge=1, le=200)
    completed: bool = False


class RoadmapPhase(BaseModel):
    phase: int = Field(ge=1)
    title: str
    goal: str = ""
    skills: list[str] = Field(default_factory=list)
    estimated_weeks: int = Field(default=1, ge=1, le=52)


class AgentTraceStep(BaseModel):
    step: str
    tool: str
    thought: str
    observation: str


class CareerGoal(BaseModel):
    id: str
    title: str
    description: str = ""
    source: GoalSource = "preset"
    required_skills: list[str] = Field(default_factory=list)
    recommended_projects: list[RecommendedProject] = Field(default_factory=list)
    milestones: list[str] = Field(default_factory=list)


class SkillGap(BaseModel):
    skill: str
    status: SkillStatus = "missing"
    match_score: float = Field(default=0.0, ge=0.0, le=1.0)
    priority: SkillPriority = "core"
    evidence: list[EvidenceSource] = Field(default_factory=list)
    action_hint: str = ""
    completed: bool = False


class CareerPlan(BaseModel):
    plan_id: str = ""
    career_goal: CareerGoal
    skill_gaps: list[SkillGap] = Field(default_factory=list)
    ready_skills: list[str] = Field(default_factory=list)
    weak_skills: list[str] = Field(default_factory=list)
    missing_skills: list[str] = Field(default_factory=list)
    readiness_score: float = Field(default=0.0, ge=0.0, le=1.0)
    recommended_projects: list[RecommendedProject] = Field(default_factory=list)
    learning_path: list[str] = Field(
        default_factory=list, description="Ordered list of skills to learn"
    )
    roadmap_phases: list[RoadmapPhase] = Field(default_factory=list)
    agent_trace: list[AgentTraceStep] = Field(default_factory=list)
    strengths_summary: str = ""
    next_action: str = ""
    summary: str = ""
    used_llm: bool = False
    updated_at: str = ""


class PathfinderStateResponse(BaseModel):
    latest_plan: CareerPlan | None = None
    history: list[CareerPlan] = Field(default_factory=list)


class PathfinderProgressPatch(BaseModel):
    plan_id: str | None = None
    skill: str | None = None
    project_title: str | None = None
    completed: bool = True


class PathfinderAskRequest(BaseModel):
    question: str = Field(min_length=2, max_length=1000)
    plan_id: str | None = None


class PathfinderAskResponse(BaseModel):
    answer: str
    referenced_skills: list[str] = Field(default_factory=list)
    used_notes: bool = False
    used_llm: bool = False
