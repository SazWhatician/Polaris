from __future__ import annotations

from dataclasses import dataclass, field

from app.models.planner import PlanDiffItem, PlanDiffResponse, RevisionPlan


@dataclass
class _TopicAggregate:
    topic_id: str
    topic_title: str
    dates: list[str] = field(default_factory=list)
    total_minutes: int = 0


def _extract_topics(plan: RevisionPlan) -> dict[str, _TopicAggregate]:
    agg: dict[str, _TopicAggregate] = {}
    for day in sorted(plan.schedules, key=lambda d: d.date):
        for block in day.blocks:
            entry = agg.get(block.topic_id)
            if entry is None:
                entry = _TopicAggregate(
                    topic_id=block.topic_id,
                    topic_title=block.topic_title,
                )
                agg[block.topic_id] = entry
            if day.date not in entry.dates:
                entry.dates.append(day.date)
            entry.total_minutes += block.allocated_minutes
    return agg


def compute_plan_diff(old_plan: RevisionPlan, new_plan: RevisionPlan) -> PlanDiffResponse:
    """Computes deterministic semantic diff across multi-session RevisionPlan instances."""
    old_map = _extract_topics(old_plan)
    new_map = _extract_topics(new_plan)
    diffs: list[PlanDiffItem] = []

    all_ids = list(dict.fromkeys([*old_map.keys(), *new_map.keys()]))
    for tid in all_ids:
        old_t = old_map.get(tid)
        new_t = new_map.get(tid)

        if old_t and not new_t:
            diffs.append(
                PlanDiffItem(
                    change_type="removed",
                    topic_id=tid,
                    topic_title=old_t.topic_title,
                    old_date=old_t.dates[0] if old_t.dates else None,
                    old_dates=old_t.dates,
                    old_minutes=old_t.total_minutes,
                    details=f"Removed {old_t.topic_title} ({old_t.total_minutes}m).",
                )
            )
        elif new_t and not old_t:
            diffs.append(
                PlanDiffItem(
                    change_type="added",
                    topic_id=tid,
                    topic_title=new_t.topic_title,
                    new_date=new_t.dates[0] if new_t.dates else None,
                    new_dates=new_t.dates,
                    new_minutes=new_t.total_minutes,
                    details=(
                        f"Added {new_t.topic_title} ({new_t.total_minutes}m across "
                        f"{len(new_t.dates)} day(s))."
                    ),
                )
            )
        elif old_t and new_t:
            dates_changed = old_t.dates != new_t.dates
            mins_changed = old_t.total_minutes != new_t.total_minutes
            if dates_changed:
                delta_str = ""
                if mins_changed:
                    delta = new_t.total_minutes - old_t.total_minutes
                    sign = "+" if delta > 0 else ""
                    delta_str = f" and duration {sign}{delta}m"
                diffs.append(
                    PlanDiffItem(
                        change_type="rescheduled",
                        topic_id=tid,
                        topic_title=new_t.topic_title,
                        old_date=old_t.dates[0] if old_t.dates else None,
                        new_date=new_t.dates[0] if new_t.dates else None,
                        old_dates=old_t.dates,
                        new_dates=new_t.dates,
                        old_minutes=old_t.total_minutes,
                        new_minutes=new_t.total_minutes,
                        details=(
                            f"Moved schedule from {', '.join(old_t.dates)} to "
                            f"{', '.join(new_t.dates)}{delta_str}."
                        ),
                    )
                )
            elif mins_changed:
                delta = new_t.total_minutes - old_t.total_minutes
                sign = "+" if delta > 0 else ""
                diffs.append(
                    PlanDiffItem(
                        change_type="duration_changed",
                        topic_id=tid,
                        topic_title=new_t.topic_title,
                        old_date=old_t.dates[0] if old_t.dates else None,
                        new_date=new_t.dates[0] if new_t.dates else None,
                        old_dates=old_t.dates,
                        new_dates=new_t.dates,
                        old_minutes=old_t.total_minutes,
                        new_minutes=new_t.total_minutes,
                        details=(
                            f"Adjusted total time from {old_t.total_minutes}m to "
                            f"{new_t.total_minutes}m ({sign}{delta}m)."
                        ),
                    )
                )

    return PlanDiffResponse(
        old_plan_id=old_plan.plan_id,
        new_plan_id=new_plan.plan_id,
        diffs=diffs,
    )
