from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from unittest.mock import patch

import pytest
from app.agents.planner_agent import PlannerAgent
from app.models.planner import DaySchedule, RevisionPlan, StudyBlock, TopicGapInput
from app.repositories.plan_repo import PlanRepository, _mem_plans
from app.services.plan_diff_service import compute_plan_diff
from app.services.scheduling_engine import (
    allocate_study_blocks,
    build_day_slots,
    build_rebalance_payload,
    topological_sort_gaps,
)
from cachetools import TTLCache


def test_multi_block_fills_full_daily_hours() -> None:
    today = date(2026, 12, 10)
    exam_date = today + timedelta(days=2)
    slots = build_day_slots(today=today, exam_date=exam_date, daily_hours=4.0)
    gaps = [
        TopicGapInput(
            topic_id=f"t{i}", topic_title=f"Topic {i}", priority="high", estimated_hours=1.5
        )
        for i in range(1, 5)
    ]

    ordered = topological_sort_gaps(gaps)
    filled_slots, unscheduled = allocate_study_blocks(
        slots=slots,
        ordered_gaps=ordered,
        max_block_minutes=90,
        include_spaced_reviews=False,
    )

    day1_minutes = sum(b.allocated_minutes for b in filled_slots[0].blocks)
    assert len(filled_slots[0].blocks) > 1
    assert day1_minutes == 240
    assert unscheduled == []


def test_topological_order_schedules_prereqs_first() -> None:
    today = date(2026, 12, 10)
    exam_date = today + timedelta(days=4)
    slots = build_day_slots(today=today, exam_date=exam_date, daily_hours=2.0)

    gap_b = TopicGapInput(
        topic_id="B",
        topic_title="Dynamic Programming",
        priority="high",
        estimated_hours=2.0,
        prerequisite_ids=["A"],
    )
    gap_a = TopicGapInput(
        topic_id="A",
        topic_title="Recursion Basics",
        priority="medium",
        estimated_hours=2.0,
    )

    ordered = topological_sort_gaps([gap_b, gap_a])
    assert [g.topic_id for g in ordered] == ["A", "B"]

    filled_slots, _ = allocate_study_blocks(
        slots=slots,
        ordered_gaps=ordered,
        max_block_minutes=90,
        include_spaced_reviews=False,
    )

    learn_order = [
        (day_idx, blk_idx, b.topic_id)
        for day_idx, d in enumerate(filled_slots)
        for blk_idx, b in enumerate(d.blocks)
        if b.block_type == "learn"
    ]
    first_a = next((day_idx, blk_idx) for day_idx, blk_idx, tid in learn_order if tid == "A")
    first_b = next((day_idx, blk_idx) for day_idx, blk_idx, tid in learn_order if tid == "B")
    assert first_a <= first_b


def test_cyclic_prerequisites_do_not_crash() -> None:
    gap_a = TopicGapInput(
        topic_id="A",
        topic_title="Topic A",
        priority="high",
        prerequisite_ids=["B"],
    )
    gap_b = TopicGapInput(
        topic_id="B",
        topic_title="Topic B",
        priority="medium",
        prerequisite_ids=["A"],
    )

    ordered = topological_sort_gaps([gap_a, gap_b])
    assert [g.topic_id for g in ordered] == ["A", "B"]


def test_spaced_repetition_injects_review_blocks() -> None:
    today = date(2026, 12, 10)
    exam_date = today + timedelta(days=10)
    slots = build_day_slots(today=today, exam_date=exam_date, daily_hours=3.0)
    gaps = [
        TopicGapInput(
            topic_id="trees",
            topic_title="Balanced Trees",
            priority="high",
            estimated_hours=2.0,
        )
    ]

    ordered = topological_sort_gaps(gaps)
    filled_slots, _ = allocate_study_blocks(
        slots=slots,
        ordered_gaps=ordered,
        max_block_minutes=90,
        include_spaced_reviews=True,
    )

    learn_days = [
        idx
        for idx, d in enumerate(filled_slots)
        if any(b.topic_id == "trees" and b.block_type == "learn" for b in d.blocks)
    ]
    review_days = [
        idx
        for idx, d in enumerate(filled_slots)
        if any(b.topic_id == "trees" and b.block_type == "review" for b in d.blocks)
    ]

    assert learn_days
    last_learn_day = max(learn_days)
    assert any(r_day >= last_learn_day + 2 for r_day in review_days)
    assert any(b.block_type == "mock" for b in filled_slots[-1].blocks)


def test_diff_detects_second_occurrence_reschedule() -> None:
    old_plan = RevisionPlan(
        plan_id="plan_old",
        user_id="user_1",
        exam_date="2026-12-20",
        daily_hours=2.0,
        schedules=[
            DaySchedule(
                date="2026-12-10",
                available_hours=2.0,
                blocks=[
                    StudyBlock(
                        topic_id="topic_1",
                        topic_title="Graphs",
                        allocated_minutes=60,
                        priority="high",
                    )
                ],
            ),
            DaySchedule(
                date="2026-12-12",
                available_hours=2.0,
                blocks=[
                    StudyBlock(
                        topic_id="topic_1",
                        topic_title="Graphs",
                        allocated_minutes=60,
                        priority="high",
                    )
                ],
            ),
        ],
        total_hours_allocated=2.0,
        created_at="2026-12-01T00:00:00Z",
    )

    new_plan = RevisionPlan(
        plan_id="plan_new",
        user_id="user_1",
        exam_date="2026-12-20",
        daily_hours=2.0,
        schedules=[
            DaySchedule(
                date="2026-12-10",
                available_hours=2.0,
                blocks=[
                    StudyBlock(
                        topic_id="topic_1",
                        topic_title="Graphs",
                        allocated_minutes=60,
                        priority="high",
                    )
                ],
            ),
            DaySchedule(
                date="2026-12-14",
                available_hours=2.0,
                blocks=[
                    StudyBlock(
                        topic_id="topic_1",
                        topic_title="Graphs",
                        allocated_minutes=60,
                        priority="high",
                    )
                ],
            ),
        ],
        total_hours_allocated=2.0,
        created_at="2026-12-02T00:00:00Z",
    )

    diff = compute_plan_diff(old_plan, new_plan)
    assert len(diff.diffs) == 1
    item = diff.diffs[0]
    assert item.change_type == "rescheduled"
    assert item.old_dates == ["2026-12-10", "2026-12-12"]
    assert item.new_dates == ["2026-12-10", "2026-12-14"]


@pytest.mark.asyncio
async def test_block_completion_updates_percentage() -> None:
    _mem_plans.clear()
    repo = PlanRepository(db=None)
    plan = RevisionPlan(
        plan_id="plan_comp",
        user_id="user_comp",
        exam_date="2026-12-25",
        daily_hours=2.0,
        schedules=[
            DaySchedule(
                date="2026-12-10",
                available_hours=2.0,
                blocks=[
                    StudyBlock(
                        block_id="blk_1",
                        topic_id="t1",
                        topic_title="Trees",
                        allocated_minutes=60,
                        priority="high",
                    ),
                    StudyBlock(
                        block_id="blk_2",
                        topic_id="t2",
                        topic_title="Heaps",
                        allocated_minutes=60,
                        priority="medium",
                    ),
                ],
            )
        ],
        total_hours_allocated=2.0,
        created_at="2026-12-01T00:00:00Z",
    )

    with (
        patch.object(repo, "_save_plan_sync"),
        patch.object(repo, "_get_by_id_sync", return_value=None),
    ):
        await repo.save_plan(plan)
        updated = await repo.update_block_completion("user_comp", "plan_comp", "blk_1", True)

    assert updated is not None
    updated_plan, updated_block = updated
    assert updated_plan.completion_percent == 50.0
    assert updated_block.completed is True
    assert updated_block.completed_at is not None


@pytest.mark.asyncio
async def test_rebalance_carries_over_unfinished_blocks() -> None:
    _mem_plans.clear()
    today = datetime.now(UTC).date()
    past_date = (today - timedelta(days=2)).isoformat()
    exam_date = (today + timedelta(days=5)).isoformat()

    old_plan = RevisionPlan(
        plan_id="plan_old_reb",
        user_id="user_reb",
        exam_date=exam_date,
        daily_hours=3.0,
        schedules=[
            DaySchedule(
                date=past_date,
                available_hours=3.0,
                blocks=[
                    StudyBlock(
                        block_id="blk_done",
                        topic_id="done_topic",
                        topic_title="Completed Topic",
                        allocated_minutes=60,
                        priority="high",
                        block_type="learn",
                        completed=True,
                        completed_at=datetime.now(UTC).isoformat(),
                    ),
                    StudyBlock(
                        block_id="blk_miss",
                        topic_id="missed_topic",
                        topic_title="Unfinished Topic",
                        allocated_minutes=90,
                        priority="high",
                        block_type="learn",
                        completed=False,
                    ),
                ],
            )
        ],
        total_hours_allocated=2.5,
        created_at=(datetime.now(UTC) - timedelta(days=2)).isoformat(),
    )

    preserved_days, carried_gaps = build_rebalance_payload(old_plan, today.isoformat())
    assert len(preserved_days) == 1
    assert [b.block_id for b in preserved_days[0].blocks] == ["blk_done"]
    assert len(carried_gaps) == 1
    assert carried_gaps[0].topic_id == "missed_topic"
    assert carried_gaps[0].estimated_hours == 1.5

    repo = PlanRepository(db=None)
    with patch.object(repo, "_save_plan_sync"):
        agent = PlannerAgent(plan_repo=repo)
        graph = agent.compile()
        res = await graph.ainvoke(
            {
                "user_id": "user_reb",
                "exam_date": exam_date,
                "daily_hours": 3.0,
                "parent_plan_id": old_plan.plan_id,
                "topic_gaps": [g.model_dump() for g in carried_gaps],
                "preserved_completed_days": [d.model_dump() for d in preserved_days],
                "slots": [],
                "schedules": [],
                "plan": None,
                "generated_plan": None,
                "error": None,
            }
        )

    assert res["error"] is None
    new_plan = RevisionPlan.model_validate(res["generated_plan"])
    assert new_plan.parent_plan_id == "plan_old_reb"

    past_blocks = [b for d in new_plan.schedules if d.date == past_date for b in d.blocks]
    assert len(past_blocks) == 1
    assert past_blocks[0].block_id == "blk_done"
    assert past_blocks[0].completed is True

    future_missed = [
        (d.date, b.allocated_minutes)
        for d in new_plan.schedules
        if d.date >= today.isoformat()
        for b in d.blocks
        if b.topic_id == "missed_topic" and b.block_type == "learn"
    ]
    assert future_missed
    assert sum(mins for _, mins in future_missed) == 90


@pytest.mark.asyncio
async def test_ttl_cache_bounds_and_user_isolation() -> None:
    _mem_plans.clear()
    assert isinstance(_mem_plans, TTLCache)

    repo = PlanRepository(db=None)
    plan_a = RevisionPlan(
        plan_id="plan_a1",
        user_id="user_a",
        exam_date="2026-12-20",
        daily_hours=2.0,
        created_at="2026-12-01T10:00:00Z",
    )
    plan_b = RevisionPlan(
        plan_id="plan_b1",
        user_id="user_b",
        exam_date="2026-12-21",
        daily_hours=3.0,
        created_at="2026-12-02T10:00:00Z",
    )

    with (
        patch.object(repo, "_save_plan_sync"),
        patch.object(repo, "_get_latest_sync", return_value=None),
    ):
        await repo.save_plan(plan_a)
        await repo.save_plan(plan_b)

        latest_a = await repo.get_latest_plan("user_a")
        latest_b = await repo.get_latest_plan("user_b")

    assert latest_a is not None and latest_a.user_id == "user_a" and latest_a.plan_id == "plan_a1"
    assert latest_b is not None and latest_b.user_id == "user_b" and latest_b.plan_id == "plan_b1"
