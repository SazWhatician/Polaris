from __future__ import annotations

import heapq
from datetime import date, timedelta

from app.models.planner import DaySchedule, RevisionPlan, StudyBlock, TopicGapInput

PRIORITY_RANK: dict[str, int] = {"high": 0, "medium": 1, "low": 2}
DEFAULT_TOPIC_MINUTES: dict[str, int] = {"high": 120, "medium": 90, "low": 60}
MIN_BLOCK_MINUTES = 30
REVIEW_BLOCK_MINUTES = 30


def _gap_sort_key(gap: TopicGapInput, idx: int) -> tuple[int, float, int]:
    cov = gap.current_coverage if gap.current_coverage is not None else 50.0
    return (PRIORITY_RANK.get(gap.priority, 1), cov, idx)


def topological_sort_gaps(gaps: list[TopicGapInput]) -> list[TopicGapInput]:
    """Order topic gaps so prerequisites come first, breaking ties by priority and coverage."""
    if not gaps:
        return []

    gap_map: dict[str, TopicGapInput] = {}
    index_map: dict[str, int] = {}
    unique_gaps: list[TopicGapInput] = []
    for gap in gaps:
        if gap.topic_id in gap_map:
            continue
        idx = len(unique_gaps)
        gap_map[gap.topic_id] = gap
        index_map[gap.topic_id] = idx
        unique_gaps.append(gap)

    in_degree: dict[str, int] = {g.topic_id: 0 for g in unique_gaps}
    dependents: dict[str, list[str]] = {g.topic_id: [] for g in unique_gaps}

    for gap in unique_gaps:
        seen_prereqs: set[str] = set()
        for prereq_id in gap.prerequisite_ids:
            if prereq_id in gap_map and prereq_id != gap.topic_id and prereq_id not in seen_prereqs:
                seen_prereqs.add(prereq_id)
                in_degree[gap.topic_id] += 1
                dependents[prereq_id].append(gap.topic_id)

    heap: list[tuple[int, float, int, str]] = []
    for gap in unique_gaps:
        if in_degree[gap.topic_id] == 0:
            p_rank, cov, idx = _gap_sort_key(gap, index_map[gap.topic_id])
            heapq.heappush(heap, (p_rank, cov, idx, gap.topic_id))

    ordered: list[TopicGapInput] = []
    visited: set[str] = set()

    while heap:
        _, _, _, tid = heapq.heappop(heap)
        if tid in visited:
            continue
        visited.add(tid)
        ordered.append(gap_map[tid])

        for dep_id in dependents[tid]:
            in_degree[dep_id] -= 1
            if in_degree[dep_id] == 0 and dep_id not in visited:
                dep_gap = gap_map[dep_id]
                p_rank, cov, idx = _gap_sort_key(dep_gap, index_map[dep_id])
                heapq.heappush(heap, (p_rank, cov, idx, dep_id))

    # Cycle guard: deterministically append any remaining cyclic nodes without deadlocking.
    if len(ordered) < len(unique_gaps):
        remaining = [g for g in unique_gaps if g.topic_id not in visited]
        remaining.sort(key=lambda g: _gap_sort_key(g, index_map[g.topic_id]))
        ordered.extend(remaining)

    return ordered


def build_day_slots(
    today: date,
    exam_date: date,
    daily_hours: float,
    weekend_hours: float | None = None,
    rest_weekdays: list[int] | None = None,
) -> list[DaySchedule]:
    """Generate deterministic daily availability slots between today and exam_date."""
    days_count = max(1, (exam_date - today).days)
    rest_set = set(rest_weekdays or [])
    slots: list[DaySchedule] = []

    for offset in range(days_count):
        d = today + timedelta(days=offset)
        wd = d.weekday()
        if wd in rest_set and days_count > 1:
            slots.append(
                DaySchedule(
                    date=d.isoformat(),
                    available_hours=0.0,
                    is_rest_day=True,
                    blocks=[],
                )
            )
        else:
            hrs = weekend_hours if (weekend_hours is not None and wd in (5, 6)) else daily_hours
            slots.append(
                DaySchedule(
                    date=d.isoformat(),
                    available_hours=hrs,
                    is_rest_day=False,
                    blocks=[],
                )
            )

    if slots and all(s.is_rest_day for s in slots):
        slots[-1].is_rest_day = False
        slots[-1].available_hours = daily_hours

    return slots


def estimate_required_minutes(gap: TopicGapInput) -> int:
    """Estimate study duration in minutes, scaled by existing coverage and rounded to 15m."""
    if gap.estimated_hours is not None:
        base = int(round(gap.estimated_hours * 60))
    else:
        base = DEFAULT_TOPIC_MINUTES.get(gap.priority, 90)

    if gap.current_coverage is not None:
        factor = max(0.35, 1.0 - (gap.current_coverage / 100.0) * 0.7)
        base = int(round(base * factor))

    rounded = int(round(base / 15.0)) * 15
    return max(MIN_BLOCK_MINUTES, min(600, rounded))


def allocate_study_blocks(
    slots: list[DaySchedule],
    ordered_gaps: list[TopicGapInput],
    max_block_minutes: int = 90,
    include_spaced_reviews: bool = True,
) -> tuple[list[DaySchedule], list[str]]:
    """Fill daily slots with interleaved learn blocks, spaced review checkpoints, and exam mock."""
    if not slots or not ordered_gaps:
        return slots, [g.topic_id for g in ordered_gaps]

    in_scope_ids = {g.topic_id for g in ordered_gaps}
    remaining_mins: dict[str, int] = {
        g.topic_id: estimate_required_minutes(g) for g in ordered_gaps
    }
    first_scheduled_day_idx: dict[str, int] = {}
    first_completed_day_idx: dict[str, int] = {}
    day_remaining: list[int] = [int(round(s.available_hours * 60)) for s in slots]

    reserved_mock_mins = 0
    if len(slots) >= 3 and not slots[-1].is_rest_day and day_remaining[-1] >= MIN_BLOCK_MINUTES:
        reserved_mock_mins = min(60, day_remaining[-1])
        day_remaining[-1] -= reserved_mock_mins

    def prereqs_ready(gap: TopicGapInput, current_day: int) -> bool:
        for pid in gap.prerequisite_ids:
            if pid not in in_scope_ids or pid == gap.topic_id:
                continue
            if remaining_mins.get(pid, 0) == 0:
                continue
            prev_day = first_scheduled_day_idx.get(pid)
            if prev_day is not None and prev_day < current_day:
                continue
            return False
        return True

    def pick_next_topic(current_day: int, scheduled_today: set[str]) -> TopicGapInput | None:
        candidates = [g for g in ordered_gaps if remaining_mins[g.topic_id] > 0]
        if not candidates:
            return None

        ready = [g for g in candidates if prereqs_ready(g, current_day)]
        pool = ready if ready else candidates

        fresh_today = [g for g in pool if g.topic_id not in scheduled_today]
        return fresh_today[0] if fresh_today else pool[0]

    # Pass 1: Primary Learning Blocks (multi-block bin packing + cognitive interleaving)
    for day_idx, slot in enumerate(slots):
        if slot.is_rest_day:
            continue
        scheduled_today: set[str] = set()
        while day_remaining[day_idx] >= MIN_BLOCK_MINUTES:
            chosen = pick_next_topic(day_idx, scheduled_today)
            if chosen is None:
                break
            chunk = min(remaining_mins[chosen.topic_id], max_block_minutes, day_remaining[day_idx])
            if chunk < MIN_BLOCK_MINUTES:
                break

            slot.blocks.append(
                StudyBlock(
                    topic_id=chosen.topic_id,
                    topic_title=chosen.topic_title,
                    allocated_minutes=chunk,
                    priority=chosen.priority,
                    block_type="learn",
                    notes=chosen.notes
                    or (
                        f"Core study session: master definitions & practice problems for "
                        f"{chosen.topic_title}."
                    ),
                )
            )
            scheduled_today.add(chosen.topic_id)
            if chosen.topic_id not in first_scheduled_day_idx:
                first_scheduled_day_idx[chosen.topic_id] = day_idx
            remaining_mins[chosen.topic_id] -= chunk
            day_remaining[day_idx] -= chunk
            if (
                remaining_mins[chosen.topic_id] == 0
                and chosen.topic_id not in first_completed_day_idx
            ):
                first_completed_day_idx[chosen.topic_id] = day_idx

    # Pass 2: Spaced Repetition Review Injection + Exam-Eve Mock Synthesis
    if reserved_mock_mins > 0:
        day_remaining[-1] += reserved_mock_mins

    if include_spaced_reviews:
        for gap in ordered_gaps:
            done_idx = first_completed_day_idx.get(gap.topic_id)
            if done_idx is None:
                continue
            for offset in (2, 6):
                target_idx = done_idx + offset
                for cand in (target_idx, target_idx + 1, target_idx - 1):
                    if cand <= done_idx or cand >= len(slots):
                        continue
                    cand_slot = slots[cand]
                    if cand_slot.is_rest_day or day_remaining[cand] < REVIEW_BLOCK_MINUTES:
                        continue
                    already_reviewed = any(
                        b.topic_id == gap.topic_id and b.block_type == "review"
                        for b in cand_slot.blocks
                    )
                    if already_reviewed:
                        continue
                    cand_slot.blocks.append(
                        StudyBlock(
                            topic_id=gap.topic_id,
                            topic_title=gap.topic_title,
                            allocated_minutes=REVIEW_BLOCK_MINUTES,
                            priority=gap.priority,
                            block_type="review",
                            notes=(
                                f"Active recall checkpoint (+{offset}d): solve 2–3 unseen "
                                f"problems on {gap.topic_title} without notes."
                            ),
                        )
                    )
                    day_remaining[cand] -= REVIEW_BLOCK_MINUTES
                    break

    if len(slots) >= 2 and not slots[-1].is_rest_day and day_remaining[-1] >= MIN_BLOCK_MINUTES:
        mock_mins = min(60, day_remaining[-1])
        slots[-1].blocks.append(
            StudyBlock(
                topic_id="exam_mock_synthesis",
                topic_title="Timed Mock Exam & High-Priority Recap",
                allocated_minutes=mock_mins,
                priority="high",
                block_type="mock",
                notes="Timed mixed-topic drill covering your highest-priority gaps before exam day.",
            )
        )
        day_remaining[-1] -= mock_mins

    # Pass 3: Unscheduled Overflow Report
    unscheduled_topic_ids = [
        g.topic_id for g in ordered_gaps if remaining_mins[g.topic_id] >= MIN_BLOCK_MINUTES
    ]
    return slots, unscheduled_topic_ids


def build_rebalance_payload(
    old_plan: RevisionPlan,
    today_iso: str,
) -> tuple[list[DaySchedule], list[TopicGapInput]]:
    """Split an existing plan at today_iso into preserved completed past days and remaining gaps."""
    preserved_days: list[DaySchedule] = []
    remaining_by_topic: dict[str, dict[str, object]] = {}

    for day in sorted(old_plan.schedules, key=lambda d: d.date):
        if day.date < today_iso:
            done_blocks = [b.model_copy(deep=True) for b in day.blocks if b.completed]
            if done_blocks:
                preserved_days.append(day.model_copy(update={"blocks": done_blocks}))

        for block in day.blocks:
            if not block.completed and block.block_type == "learn":
                entry = remaining_by_topic.get(block.topic_id)
                if entry is None:
                    remaining_by_topic[block.topic_id] = {
                        "topic_id": block.topic_id,
                        "topic_title": block.topic_title,
                        "priority": block.priority,
                        "minutes": block.allocated_minutes,
                        "notes": block.notes,
                    }
                else:
                    entry["minutes"] = int(entry["minutes"]) + block.allocated_minutes
                    if PRIORITY_RANK.get(block.priority, 1) < PRIORITY_RANK.get(
                        str(entry["priority"]), 1
                    ):
                        entry["priority"] = block.priority

    carried_gaps = [
        TopicGapInput(
            topic_id=str(item["topic_id"]),
            topic_title=str(item["topic_title"]),
            priority=item["priority"],  # type: ignore[arg-type]
            estimated_hours=min(100.0, max(0.25, round(int(item["minutes"]) / 60.0, 2))),
            notes=str(item["notes"] or ""),
        )
        for item in remaining_by_topic.values()
    ]
    return preserved_days, carried_gaps
