from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field

from app.agents.pathfinder_agent import PathfinderAgent, load_career_roadmaps
from app.core.deps import get_current_user_id
from app.models.pathfinder import (
    CareerGoal,
    CareerPlan,
    PathfinderAskRequest,
    PathfinderAskResponse,
    PathfinderProgressPatch,
    PathfinderStateResponse,
)
from app.repositories.pathfinder_repo import PathfinderRepository

router = APIRouter(prefix="/api/pathfinder", tags=["Pathfinder Career Agent"])

_repo = PathfinderRepository()


class PathfinderRequest(BaseModel):
    career_goal_id: str | None = Field(
        default=None, description="ID of a preset career goal to analyze against"
    )
    custom_role: str | None = Field(
        default=None, max_length=120, description="Custom target role title"
    )
    job_description: str | None = Field(
        default=None, max_length=8000, description="Optional pasted job description"
    )
    use_rag: bool = Field(
        default=True, description="Search uploaded course notes in Qdrant for skill evidence"
    )


def _build_agent(request: Request) -> PathfinderAgent:
    rag_service = getattr(request.app.state, "rag_service", None)
    llm_client = getattr(request.app.state, "groq_client", None) or getattr(
        request.app.state, "gemini", None
    )
    embedder = getattr(rag_service, "_embedder", None) if rag_service else None
    qdrant_repo = getattr(request.app.state, "qdrant_repo", None) or (
        getattr(rag_service, "_qdrant_repo", None) if rag_service else None
    )
    if not llm_client and rag_service:
        llm_client = getattr(rag_service, "_groq", None)

    return PathfinderAgent(
        embedder=embedder,
        qdrant_repo=qdrant_repo,
        llm_client=llm_client,
    )


@router.get("/goals", response_model=list[CareerGoal])
async def list_career_goals() -> list[CareerGoal]:
    """List all preset career goals from seed roadmap data."""
    roadmaps = load_career_roadmaps()
    return [CareerGoal(**r) for r in roadmaps]


@router.get("/state", response_model=PathfinderStateResponse)
async def get_pathfinder_state(
    user_id: str = Depends(get_current_user_id),
) -> PathfinderStateResponse:
    """Return the user's persisted latest Pathfinder plan and recent run history."""
    return await _repo.get_state(user_id)


@router.post("/analyze", response_model=CareerPlan)
async def analyze_career_path(
    req: PathfinderRequest,
    request: Request,
    user_id: str = Depends(get_current_user_id),
) -> CareerPlan:
    """Run the autonomous Pathfinder agent against a preset role, custom role, or pasted JD."""
    if not (
        (req.career_goal_id or "").strip()
        or (req.custom_role or "").strip()
        or (req.job_description or "").strip()
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Provide career_goal_id, custom_role, or job_description.",
        )

    agent = _build_agent(request)
    graph = agent.compile()

    result = await graph.ainvoke(
        {
            "user_id": user_id,
            "career_goal_id": req.career_goal_id,
            "custom_role": req.custom_role,
            "job_description": req.job_description,
            "use_rag": req.use_rag,
            "career_goal": None,
            "twin_data": None,
            "evidence_bundle": None,
            "skill_analysis": None,
            "career_plan": None,
            "agent_trace": [],
            "retry_count": 0,
            "used_llm": False,
            "error": None,
        }
    )

    if result.get("error"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=result["error"],
        )

    plan_data = result.get("career_plan")
    if not plan_data:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to generate career plan.",
        )

    plan = CareerPlan(**plan_data)
    return await _repo.save_plan(user_id, plan)


@router.patch("/progress", response_model=CareerPlan)
async def update_pathfinder_progress(
    patch: PathfinderProgressPatch,
    user_id: str = Depends(get_current_user_id),
) -> CareerPlan:
    """Persist skill or project completion toggles on a saved Pathfinder plan."""
    if not patch.skill and not patch.project_title:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Provide skill or project_title to update.",
        )
    updated = await _repo.toggle_completion(
        user_id,
        plan_id=patch.plan_id,
        skill=patch.skill,
        project_title=patch.project_title,
        completed=patch.completed,
    )
    if updated is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No saved Pathfinder plan found for user.",
        )
    return updated


@router.post("/ask", response_model=PathfinderAskResponse)
async def ask_pathfinder_agent(
    body: PathfinderAskRequest,
    request: Request,
    user_id: str = Depends(get_current_user_id),
) -> PathfinderAskResponse:
    """Ask a follow-up question grounded in the user's active Pathfinder plan and notes."""
    state = await _repo.get_state(user_id)
    plan = None
    if body.plan_id:
        plan = next((p for p in state.history if p.plan_id == body.plan_id), None)
    if plan is None:
        plan = state.latest_plan
    if plan is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Analyze a career role first before asking Pathfinder.",
        )

    agent = _build_agent(request)
    return await agent.answer_followup(user_id=user_id, plan=plan, question=body.question)
