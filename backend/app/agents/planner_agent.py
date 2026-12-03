from __future__ import annotations

import asyncio
import json
import uuid
from datetime import UTC, datetime
from typing import Any, TypedDict

from langgraph.graph import END, START, StateGraph

from app.core.logging import get_logger
from app.models.planner import DaySchedule, RevisionPlan, TopicGapInput
from app.models.syllabus import Topic
from app.repositories.graph_repo import GraphRepository
from app.repositories.plan_repo import PlanRepository
from app.repositories.syllabus_repo import SyllabusRepository
from app.services.scheduling_engine import (
    allocate_study_blocks,
    build_day_slots,
    topological_sort_gaps,
)

log = get_logger(__name__)


class PlannerAgentState(TypedDict, total=False):
    user_id: str
    exam_date: str
    daily_hours: float
    weekend_hours: float | None
    rest_weekdays: list[int]
    max_block_minutes: int
    include_spaced_reviews: bool
    syllabus_id: str | None
    parent_plan_id: str | None
    enrich_with_llm: bool
    topic_gaps: list[dict[str, Any]]
    preserved_completed_days: list[dict[str, Any]]

    slots: list[dict[str, Any]]
    schedules: list[dict[str, Any]]
    plan: dict[str, Any] | None
    generated_plan: dict[str, Any] | None
    error: str | None


def _collect_leaf_topics(topics: list[Topic]) -> list[Topic]:
    leaves: list[Topic] = []
    for node in topics:
        if not node.children:
            leaves.append(node)
        else:
            leaves.extend(_collect_leaf_topics(node.children))
    return leaves


def _normalize_label(text: str) -> str:
    return " ".join(text.lower().strip().split())


class PlannerAgent:
    def __init__(
        self,
        plan_repo: PlanRepository | None = None,
        syllabus_repo: SyllabusRepository | None = None,
        graph_repo: GraphRepository | None = None,
        groq_client: Any | None = None,
    ) -> None:
        self.plan_repo = plan_repo or PlanRepository()
        self.syllabus_repo = syllabus_repo
        self.graph_repo = graph_repo
        self.groq_client = groq_client

    async def validate_inputs(self, state: PlannerAgentState) -> dict[str, Any]:
        """Validates exam date format, daily hours, weekend hours, and rest weekdays."""
        if state.get("error"):
            return {}

        daily_hours = state.get("daily_hours", 0.0)
        if daily_hours <= 0:
            return {"error": "Daily hours must be greater than 0"}

        weekend_hours = state.get("weekend_hours")
        if weekend_hours is not None and weekend_hours <= 0:
            return {"error": "Weekend hours must be greater than 0"}

        rest_weekdays = state.get("rest_weekdays") or []
        for wd in rest_weekdays:
            if not isinstance(wd, int) or isinstance(wd, bool) or wd < 0 or wd > 6:
                return {"error": "Rest weekdays must be integers between 0 and 6"}

        try:
            target_dt = datetime.strptime(state.get("exam_date", ""), "%Y-%m-%d").date()
            if target_dt < datetime.now(UTC).date():
                return {"error": "Exam date cannot be in the past"}
        except ValueError:
            return {"error": "Invalid exam date format. Expected YYYY-MM-DD"}

        return {"error": None}

    async def hydrate_context(self, state: PlannerAgentState) -> dict[str, Any]:
        """Hydrates topic gaps from syllabus coverage & knowledge graph prerequisites when omitted."""
        if state.get("error"):
            return {}

        user_id = state["user_id"]
        raw_gaps = state.get("topic_gaps") or []
        gaps: list[TopicGapInput] = [
            g if isinstance(g, TopicGapInput) else TopicGapInput.model_validate(g)
            for g in raw_gaps
        ]

        if not gaps and not state.get("parent_plan_id") and self.syllabus_repo is not None:
            try:
                syllabus_id = state.get("syllabus_id")
                syllabus = (
                    await self.syllabus_repo.get(user_id, syllabus_id)
                    if syllabus_id
                    else None
                )
                if syllabus is None and not syllabus_id:
                    syllabi = await self.syllabus_repo.list(user_id, limit=1)
                    syllabus = syllabi[0] if syllabi else None

                if syllabus is not None:
                    coverage = await self.syllabus_repo.get_coverage(user_id, syllabus.id)
                    for leaf in _collect_leaf_topics(syllabus.tree):
                        if leaf.manual_status == "mastered":
                            continue
                        if coverage is not None:
                            tc = coverage.topics.get(leaf.id)
                            if tc is not None and tc.status == "good" and leaf.manual_status != "pinned":
                                continue
                            if tc is None:
                                priority = "high" if leaf.manual_status == "pinned" else "medium"
                                cov_score = None
                            else:
                                priority = (
                                    "high"
                                    if (tc.status == "none" or leaf.manual_status == "pinned")
                                    else "medium"
                                )
                                cov_score = tc.score
                        else:
                            priority = "high" if leaf.manual_status == "pinned" else "medium"
                            cov_score = None

                        gaps.append(
                            TopicGapInput(
                                topic_id=leaf.id,
                                topic_title=leaf.title,
                                priority=priority,  # type: ignore[arg-type]
                                estimated_hours=leaf.estimated_hours,
                                current_coverage=cov_score,
                            )
                        )
            except Exception as exc:
                log.warning("planner.hydrate_syllabus_failed", user_id=user_id, error=str(exc))

        if gaps and self.graph_repo is not None:
            try:
                graph = await asyncio.to_thread(self.graph_repo.get_latest_graph, user_id)
                if graph and graph.nodes and graph.edges:
                    gap_by_key: dict[str, TopicGapInput] = {}
                    for gap in gaps:
                        gap_by_key[_normalize_label(gap.topic_id)] = gap
                        gap_by_key[_normalize_label(gap.topic_title)] = gap

                    node_to_gap_id: dict[str, str] = {}
                    for node in graph.nodes:
                        matched = gap_by_key.get(_normalize_label(node.id)) or gap_by_key.get(
                            _normalize_label(node.name)
                        )
                        if matched is not None:
                            node_to_gap_id[node.id] = matched.topic_id

                    gaps_by_id = {g.topic_id: g for g in gaps}
                    for edge in graph.edges:
                        if edge.relation_type != "prerequisite_of":
                            continue
                        src_tid = node_to_gap_id.get(edge.source_concept_id)
                        tgt_tid = node_to_gap_id.get(edge.target_concept_id)
                        if src_tid and tgt_tid and src_tid != tgt_tid:
                            tgt_gap = gaps_by_id[tgt_tid]
                            if src_tid not in tgt_gap.prerequisite_ids:
                                tgt_gap.prerequisite_ids.append(src_tid)
            except Exception as exc:
                log.warning("planner.hydrate_graph_failed", user_id=user_id, error=str(exc))

        if not gaps:
            gaps = [
                TopicGapInput(
                    topic_id="general_revision",
                    topic_title="General Syllabus Revision",
                    priority="high",
                    estimated_hours=2.0,
                )
            ]

        return {"topic_gaps": [g.model_dump() for g in gaps]}

    async def allocate_schedule(self, state: PlannerAgentState) -> dict[str, Any]:
        """Generates deterministic daily availability slots from today up to the exam date."""
        if state.get("error"):
            return {}

        today = datetime.now(UTC).date()
        target_dt = datetime.strptime(state["exam_date"], "%Y-%m-%d").date()
        slots = build_day_slots(
            today=today,
            exam_date=target_dt,
            daily_hours=float(state["daily_hours"]),
            weekend_hours=state.get("weekend_hours"),
            rest_weekdays=state.get("rest_weekdays"),
        )
        slot_dicts = [s.model_dump() for s in slots]
        return {"slots": slot_dicts, "schedules": slot_dicts}

    async def _enrich_notes_with_groq(self, days: list[DaySchedule]) -> None:
        """Optionally adds 1-sentence study tactics via a single bounded Groq JSON call."""
        if self.groq_client is None:
            return
        unique_topics: dict[str, dict[str, str]] = {}
        for day in days:
            for block in day.blocks:
                if block.block_type != "learn" or block.topic_id in unique_topics:
                    continue
                unique_topics[block.topic_id] = {
                    "topic_id": block.topic_id,
                    "topic_title": block.topic_title,
                    "priority": block.priority,
                }
                if len(unique_topics) >= 15:
                    break
            if len(unique_topics) >= 15:
                break

        if not unique_topics:
            return

        prompt = (
            "Return ONLY a JSON object mapping each topic_id to a single concise 1-sentence "
            "study tactic (max 20 words) for active exam preparation.\n"
            f"Topics: {json.dumps(list(unique_topics.values()), ensure_ascii=False)}"
        )
        try:
            raw = await self.groq_client.complete(prompt, json_mode=True, temperature=0.2)
            parsed = json.loads(raw)
            if isinstance(parsed, dict):
                notes_map = (
                    parsed["notes"]
                    if isinstance(parsed.get("notes"), dict)
                    else parsed
                )
                for day in days:
                    for block in day.blocks:
                        if block.block_type == "learn":
                            tactic = notes_map.get(block.topic_id)
                            if isinstance(tactic, str) and tactic.strip():
                                block.notes = tactic.strip()
        except Exception as exc:
            log.warning("planner.llm_enrichment_failed", error=str(exc))

    async def generate_plan(self, state: PlannerAgentState) -> dict[str, Any]:
        """Runs topological sorting, multi-block packing, spaced review injection, and plan assembly."""
        if state.get("error"):
            return {}

        raw_slots = state.get("slots") or state.get("schedules") or []
        if not raw_slots:
            return {"error": "No available schedules to allocate topics"}

        slots = [DaySchedule.model_validate(s) for s in raw_slots]
        gaps = [TopicGapInput.model_validate(g) for g in (state.get("topic_gaps") or [])]

        ordered_gaps = topological_sort_gaps(gaps)
        max_block = int(state.get("max_block_minutes") or 90)
        include_reviews = bool(state.get("include_spaced_reviews", True))

        filled_slots, unscheduled_ids = allocate_study_blocks(
            slots=slots,
            ordered_gaps=ordered_gaps,
            max_block_minutes=max_block,
            include_spaced_reviews=include_reviews,
        )

        preserved = [
            DaySchedule.model_validate(d) for d in (state.get("preserved_completed_days") or [])
        ]
        all_days = [*preserved, *filled_slots]

        if state.get("enrich_with_llm"):
            await self._enrich_notes_with_groq(all_days)

        total_mins = sum(b.allocated_minutes for d in all_days for b in d.blocks)
        done_mins = sum(b.allocated_minutes for d in all_days for b in d.blocks if b.completed)
        total_hours_allocated = round(total_mins / 60.0, 2)
        completion_percent = (
            round((done_mins / total_mins) * 100.0, 1) if total_mins > 0 else 0.0
        )

        plan_obj = RevisionPlan(
            plan_id=f"plan_{uuid.uuid4().hex[:12]}",
            user_id=state["user_id"],
            exam_date=state["exam_date"],
            daily_hours=float(state["daily_hours"]),
            weekend_hours=state.get("weekend_hours"),
            rest_weekdays=list(state.get("rest_weekdays") or []),
            syllabus_id=state.get("syllabus_id"),
            parent_plan_id=state.get("parent_plan_id"),
            schedules=all_days,
            total_hours_allocated=total_hours_allocated,
            completion_percent=completion_percent,
            unscheduled_topic_ids=unscheduled_ids,
            created_at=datetime.now(UTC).isoformat(),
        )

        plan_dict = plan_obj.model_dump()
        return {
            "generated_plan": plan_dict,
            "plan": plan_dict,
            "schedules": [d.model_dump() for d in all_days],
        }

    async def save_plan(self, state: PlannerAgentState) -> dict[str, Any]:
        """Saves generated plan to repository."""
        plan_dict = state.get("generated_plan") or state.get("plan")
        if not state.get("error") and plan_dict:
            await self.plan_repo.save_plan(RevisionPlan.model_validate(plan_dict))
        return {}

    def compile(self, checkpointer: Any = None) -> Any:
        workflow = StateGraph(PlannerAgentState)
        workflow.add_node("validate_inputs", self.validate_inputs)
        workflow.add_node("hydrate_context", self.hydrate_context)
        workflow.add_node("allocate_schedule", self.allocate_schedule)
        workflow.add_node("generate_plan", self.generate_plan)
        workflow.add_node("save_plan", self.save_plan)

        workflow.add_edge(START, "validate_inputs")
        workflow.add_edge("validate_inputs", "hydrate_context")
        workflow.add_edge("hydrate_context", "allocate_schedule")
        workflow.add_edge("allocate_schedule", "generate_plan")
        workflow.add_edge("generate_plan", "save_plan")
        workflow.add_edge("save_plan", END)

        return workflow.compile(checkpointer=checkpointer)
