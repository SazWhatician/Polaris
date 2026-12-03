from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field

from app.agents.planner_agent import PlannerAgent
from app.core.deps import CurrentUser
from app.core.firebase import get_firestore, is_initialized
from app.core.logging import get_logger
from app.models.planner import (
    BlockStatusPatchRequest,
    PlanDiffResponse,
    PlannerRunRequest,
    PlanSummary,
    RebalanceRequest,
    RevisionPlan,
    StudyBlock,
)
from app.models.twin import TwinSignal
from app.repositories.checkpoint_repo import FirestoreCheckpointSaver
from app.repositories.graph_repo import GraphRepository
from app.repositories.plan_repo import PlanRepository
from app.repositories.syllabus_repo import SyllabusRepository
from app.services.plan_diff_service import compute_plan_diff
from app.services.scheduling_engine import build_rebalance_payload
from app.services.twin_service import TwinService

log = get_logger(__name__)

router = APIRouter(prefix="/api/agents/planner", tags=["planner_agent"])


class PlannerRunResponse(BaseModel):
    thread_id: str = Field(description="Unique thread ID of the planner run")
    status: str = Field(description="Current run status: 'running' | 'completed' | 'failed'")


def get_planner_agent_graph(request: Request) -> Any:
    if not is_initialized():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, detail="Firestore backend unavailable"
        )

    db = get_firestore()
    plan_repo = PlanRepository(db)
    syllabus_repo = SyllabusRepository(db)
    graph_repo = GraphRepository(db)
    groq_client = getattr(request.app.state, "groq_client", None)

    agent = PlannerAgent(
        plan_repo=plan_repo,
        syllabus_repo=syllabus_repo,
        graph_repo=graph_repo,
        groq_client=groq_client,
    )
    checkpointer = FirestoreCheckpointSaver(db)
    return agent.compile(checkpointer=checkpointer)


PlannerAgentGraphDep = Annotated[Any, Depends(get_planner_agent_graph)]


async def run_planner_agent_task(
    graph: Any,
    thread_id: str,
    initial_state: dict[str, Any],
) -> None:
    if hasattr(graph, "checkpointer") and graph.checkpointer:
        await graph.checkpointer.adelete_thread(thread_id)

    config = {"configurable": {"thread_id": thread_id}}
    try:
        await graph.ainvoke(initial_state, config)
    except Exception as exc:
        log.warning("planner.background_task_failed", thread_id=thread_id, error=str(exc))


async def _log_block_completed_signal(user_id: str, block: StudyBlock) -> None:
    try:
        twin_service = TwinService(db=get_firestore() if is_initialized() else None)
        await twin_service.ingest_signal(
            user_id,
            TwinSignal(
                source="syllabus",
                topic_id=block.topic_id,
                concept_id=block.topic_title,
                engagement={
                    "signal_type": "plan_block_completed",
                    "allocated_minutes": block.allocated_minutes,
                },
            ),
        )
    except Exception as exc:
        log.warning(
            "planner.twin_signal_failed",
            user_id=user_id,
            topic_id=block.topic_id,
            error=str(exc),
        )


def _build_initial_state(
    *,
    user_id: str,
    exam_date: str,
    daily_hours: float,
    weekend_hours: float | None = None,
    rest_weekdays: list[int] | None = None,
    max_block_minutes: int = 90,
    include_spaced_reviews: bool = True,
    syllabus_id: str | None = None,
    parent_plan_id: str | None = None,
    enrich_with_llm: bool = False,
    topic_gaps: list[dict[str, Any]] | None = None,
    preserved_completed_days: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    return {
        "user_id": user_id,
        "exam_date": exam_date,
        "daily_hours": daily_hours,
        "weekend_hours": weekend_hours,
        "rest_weekdays": list(rest_weekdays or []),
        "max_block_minutes": max_block_minutes,
        "include_spaced_reviews": include_spaced_reviews,
        "syllabus_id": syllabus_id,
        "parent_plan_id": parent_plan_id,
        "enrich_with_llm": enrich_with_llm,
        "topic_gaps": list(topic_gaps or []),
        "preserved_completed_days": list(preserved_completed_days or []),
        "slots": [],
        "schedules": [],
        "plan": None,
        "generated_plan": None,
        "error": None,
    }


@router.post("/run", response_model=PlannerRunResponse, status_code=status.HTTP_202_ACCEPTED)
async def trigger_revision_plan(
    body: PlannerRunRequest,
    user: CurrentUser,
    graph: PlannerAgentGraphDep,
    background_tasks: BackgroundTasks,
) -> PlannerRunResponse:
    thread_id = f"{user.uid}:plan:{body.exam_date}:{uuid.uuid4().hex[:8]}"
    initial_state = _build_initial_state(
        user_id=user.uid,
        exam_date=body.exam_date,
        daily_hours=body.daily_hours,
        weekend_hours=body.weekend_hours,
        rest_weekdays=body.rest_weekdays,
        max_block_minutes=body.max_block_minutes,
        include_spaced_reviews=body.include_spaced_reviews,
        syllabus_id=body.syllabus_id,
        enrich_with_llm=body.enrich_with_llm,
        topic_gaps=[g.model_dump() for g in body.topic_gaps],
    )

    background_tasks.add_task(run_planner_agent_task, graph, thread_id, initial_state)
    return PlannerRunResponse(thread_id=thread_id, status="running")


@router.get("/runs/{thread_id}", response_model=RevisionPlan)
async def get_planner_run_status(
    thread_id: str,
    user: CurrentUser,
    graph: PlannerAgentGraphDep,
) -> RevisionPlan:
    if not thread_id.startswith(f"{user.uid}:"):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, detail="Access denied to this planner thread"
        )

    config = {"configurable": {"thread_id": thread_id}}
    snapshot = await graph.aget_state(config)

    if not snapshot or not snapshot.values:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Revision planner thread not found")

    values = snapshot.values
    next_nodes = snapshot.next

    if next_nodes:
        raise HTTPException(status.HTTP_202_ACCEPTED, detail="Revision plan generation in progress")

    if values.get("error"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=values["error"])

    plan_dict = values.get("generated_plan") or values.get("plan")
    if not plan_dict:
        raise HTTPException(
            status.HTTP_500_INTERNAL_SERVER_ERROR, detail="No revision plan generated"
        )

    return RevisionPlan(**plan_dict)


@router.get("/latest", response_model=RevisionPlan | None)
async def get_latest_revision_plan(
    user: CurrentUser,
) -> RevisionPlan | None:
    if not is_initialized():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, detail="Firestore backend unavailable"
        )

    plan_repo = PlanRepository(get_firestore())
    return await plan_repo.get_latest_plan(user.uid)


@router.get("/history", response_model=list[PlanSummary])
async def list_revision_plan_history(
    user: CurrentUser,
    limit: int = Query(default=20, ge=1, le=50),
) -> list[PlanSummary]:
    if not is_initialized():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, detail="Firestore backend unavailable"
        )

    plan_repo = PlanRepository(get_firestore())
    return await plan_repo.list_plans(user.uid, limit=limit)


@router.get("/diff", response_model=PlanDiffResponse)
async def get_revision_plan_diff(
    user: CurrentUser,
    compare_plan_id: str = Query(..., description="Plan ID to compare against the latest plan"),
) -> PlanDiffResponse:
    if not is_initialized():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, detail="Firestore backend unavailable"
        )

    plan_repo = PlanRepository(get_firestore())
    latest_plan = await plan_repo.get_latest_plan(user.uid)
    if not latest_plan:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Latest revision plan not found")

    compare_plan = await plan_repo.get_plan_by_id(user.uid, compare_plan_id)
    if not compare_plan:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Comparison plan not found")

    return compute_plan_diff(old_plan=compare_plan, new_plan=latest_plan)


@router.patch("/{plan_id}/blocks/{block_id}", response_model=RevisionPlan)
async def patch_plan_block_status(
    plan_id: str,
    block_id: str,
    body: BlockStatusPatchRequest,
    user: CurrentUser,
    background_tasks: BackgroundTasks,
) -> RevisionPlan:
    if not is_initialized():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, detail="Firestore backend unavailable"
        )

    plan_repo = PlanRepository(get_firestore())
    updated = await plan_repo.update_block_completion(user.uid, plan_id, block_id, body.completed)
    if updated is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Plan or study block not found")

    updated_plan, updated_block = updated
    if body.completed:
        background_tasks.add_task(_log_block_completed_signal, user.uid, updated_block)

    return updated_plan


@router.post(
    "/{plan_id}/rebalance",
    response_model=PlannerRunResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def rebalance_revision_plan(
    plan_id: str,
    user: CurrentUser,
    graph: PlannerAgentGraphDep,
    background_tasks: BackgroundTasks,
    body: RebalanceRequest | None = None,
) -> PlannerRunResponse:
    if not is_initialized():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, detail="Firestore backend unavailable"
        )

    plan_repo = PlanRepository(get_firestore())
    old_plan = await plan_repo.get_plan_by_id(user.uid, plan_id)
    if old_plan is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Revision plan not found")

    today_iso = datetime.now(UTC).date().isoformat()
    if old_plan.exam_date < today_iso:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Cannot rebalance a plan whose exam date is in the past",
        )

    req = body or RebalanceRequest()
    preserved_days, carried_gaps = build_rebalance_payload(old_plan, today_iso)

    thread_id = f"{user.uid}:plan:{old_plan.exam_date}:{uuid.uuid4().hex[:8]}"
    initial_state = _build_initial_state(
        user_id=user.uid,
        exam_date=old_plan.exam_date,
        daily_hours=req.daily_hours if req.daily_hours is not None else old_plan.daily_hours,
        weekend_hours=(
            req.weekend_hours if req.weekend_hours is not None else old_plan.weekend_hours
        ),
        rest_weekdays=old_plan.rest_weekdays,
        syllabus_id=old_plan.syllabus_id,
        parent_plan_id=old_plan.plan_id,
        topic_gaps=[g.model_dump() for g in carried_gaps],
        preserved_completed_days=[d.model_dump() for d in preserved_days],
    )

    background_tasks.add_task(run_planner_agent_task, graph, thread_id, initial_state)
    return PlannerRunResponse(thread_id=thread_id, status="running")
