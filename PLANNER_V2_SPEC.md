# Polaris `/plan` (Autonomous Revision Planner) v2 — Engineering & Implementation Specification

> **Instructions for Implementing Agent / Coding Model:**
> 1. Implement phases strictly in order: **Phase 1 -> Phase 8**. Do NOT skip phases.
> 2. Follow exact file paths, class names, function signatures, and JSON keys listed below.
> 3. Keep ALL existing unit tests (`test_planner_agent.py`, `test_plan_diff_service.py`) passing without breaking backward compatibility on existing Pydantic field defaults or error strings (`"Daily hours must be greater than 0"`).
> 4. Target runtime is **Hugging Face Docker Space (Free Tier)**: 2 vCPUs, 16 GB RAM, 50 GB ephemeral disk, $0/month budget. Core scheduling MUST run deterministically in Python (under 50 ms, zero LLM calls). Never make synchronous Firestore SDK calls directly on the FastAPI async event loop.

---

## 0. System Invariants & Constraints

- **Fix Route Mismatch:** Frontend MUST call `POST /api/agents/planner/run` (singular), never `/runs`.
- **No Stale Dates or Hardcoded Topics:** `frontend/app/plan/page.tsx` MUST compute default `examDate` dynamically as `today + 14 days` (local `YYYY-MM-DD`). Topic gaps MUST auto-hydrate from real backend syllabus coverage / gap agent runs (never a hardcoded 3-item DSA array).
- **Full Daily Capacity Utilization:** If `daily_hours` is `6.0`, the scheduler MUST fill up to `360` minutes across multiple focused `StudyBlock`s (30–90 min each, interleaved across topics), NOT cap a day at one 120-minute block.
- **Non-Blocking Bounded Persistence:** `PlanRepository` MUST wrap every Firestore SDK call in `asyncio.to_thread(...)` and replace `_mem_plans` with `cachetools.TTLCache(maxsize=256, ttl=1800)`.
- **Backward-Compatible Defaults:** Every new field added to `StudyBlock`, `DaySchedule`, `RevisionPlan`, `PlanDiffItem`, and `PlannerRunRequest` MUST have a safe default value so older Firestore documents and existing unit tests deserialize cleanly.
- **PolarAssist Compatibility:** Expose deterministic `data-agent-target` attributes: `exam-date-input`, `daily-hours-input`, `generate-plan-btn`, `rebalance-plan-btn`, `plan-diff-toggle`, `export-ics-btn`.

### Dependencies to Verify / Add
- `backend/requirements.txt`: ensure `cachetools>=5.3.0` is present.
- `frontend/package.json`: no new npm packages required (`.ics` export is pure TypeScript).

---

## 1. File Manifest

| Action | File Path | Responsibility |
|---|---|---|
| MODIFY | `backend/app/models/planner.py` | V2 Pydantic schemas (block IDs/types/completion, prerequisite inputs, multi-date diffs, rebalance & summary models) |
| MODIFY | `backend/app/repositories/plan_repo.py` | Non-blocking `asyncio.to_thread` Firestore calls, bounded `TTLCache`, plan history listing, block completion update |
| MODIFY | `backend/app/services/plan_diff_service.py` | Multi-session date-set tracking (`old_dates` / `new_dates`) without breaking existing diff semantics |
| CREATE | `backend/app/services/scheduling_engine.py` | Pure deterministic scheduler: Kahn's topological sort, multi-block bin packing, cognitive interleaving, spaced-review injection, rebalance carryover |
| MODIFY | `backend/app/agents/planner_agent.py` | Upgraded LangGraph `StateGraph` with automatic syllabus/gap/graph hydration + scheduling engine + optional 1-call Groq note enrichment |
| MODIFY | `backend/app/api/planner_agent.py` | Collision-free `thread_id`, `/history`, `PATCH /{plan_id}/blocks/{block_id}`, `POST /{plan_id}/rebalance`, twin signal hook |
| CREATE | `frontend/lib/api/planner.ts` | Typed planner API client (fixing `/run`), dynamic date helper, client-side `.ics` calendar generator |
| CREATE | `frontend/components/planner/gap-source-picker.tsx` | Auto-loads real syllabus/gap topics with priority & hour overrides |
| CREATE | `frontend/components/planner/plan-diff-drawer.tsx` | Revision history selector + visual diff table powered by `/history` and `/diff` |
| MODIFY | `frontend/app/plan/page.tsx` | Full `/plan` workspace: real gaps, multi-block daily cards, checkable blocks, progress bar, rebalance, diff drawer, `.ics` export |
| CREATE | `backend/tests/test_planner_v2.py` | Automated pytest verification suite covering all v2 invariants |

---

## Phase 1: Backend Data Models (`backend/app/models/planner.py`)

Preserve all existing exported class names (`StudyBlock`, `DaySchedule`, `RevisionPlan`, `PlanDiffItem`, `PlanDiffResponse`). Extend them with safe defaults:

```python
from typing import Literal, Optional
from uuid import uuid4
from pydantic import BaseModel, Field

PriorityLevel = Literal["high", "medium", "low"]
BlockType = Literal["learn", "review", "mock"]
DiffChangeType = Literal["added", "removed", "rescheduled", "duration_changed"]


def _new_block_id() -> str:
    return f"blk_{uuid4().hex[:10]}"


class TopicGapInput(BaseModel):
    topic_id: str
    topic_title: str
    priority: PriorityLevel = "medium"
    estimated_hours: Optional[float] = Field(default=None, gt=0.0, le=100.0)
    current_coverage: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    prerequisite_ids: list[str] = Field(default_factory=list)
    notes: str = ""


class StudyBlock(BaseModel):
    block_id: str = Field(default_factory=_new_block_id)
    topic_id: str
    topic_title: str
    allocated_minutes: int = Field(ge=15)
    priority: PriorityLevel = "medium"
    block_type: BlockType = "learn"
    notes: str = ""
    completed: bool = False
    completed_at: Optional[str] = None


class DaySchedule(BaseModel):
    date: str  # YYYY-MM-DD
    available_hours: float
    is_rest_day: bool = False
    blocks: list[StudyBlock] = Field(default_factory=list)


class RevisionPlan(BaseModel):
    plan_id: str
    user_id: str
    exam_date: str  # YYYY-MM-DD
    daily_hours: float
    weekend_hours: Optional[float] = None
    rest_weekdays: list[int] = Field(default_factory=list)  # 0=Mon .. 6=Sun
    syllabus_id: Optional[str] = None
    parent_plan_id: Optional[str] = None
    schedules: list[DaySchedule] = Field(default_factory=list)
    total_hours_allocated: float = 0.0
    completion_percent: float = 0.0
    unscheduled_topic_ids: list[str] = Field(default_factory=list)
    created_at: str  # ISO-8601 UTC


class PlanSummary(BaseModel):
    plan_id: str
    exam_date: str
    daily_hours: float
    total_hours_allocated: float
    completion_percent: float
    parent_plan_id: Optional[str] = None
    created_at: str


class PlanDiffItem(BaseModel):
    change_type: DiffChangeType
    topic_id: str
    topic_title: str
    old_date: Optional[str] = None
    new_date: Optional[str] = None
    old_dates: list[str] = Field(default_factory=list)
    new_dates: list[str] = Field(default_factory=list)
    old_minutes: Optional[int] = None
    new_minutes: Optional[int] = None
    details: str = ""


class PlanDiffResponse(BaseModel):
    old_plan_id: str
    new_plan_id: str
    diffs: list[PlanDiffItem] = Field(default_factory=list)


class PlannerRunRequest(BaseModel):
    exam_date: str
    daily_hours: float = Field(default=2.0, gt=0.0, le=16.0)
    weekend_hours: Optional[float] = Field(default=None, gt=0.0, le=16.0)
    rest_weekdays: list[int] = Field(default_factory=list)
    max_block_minutes: int = Field(default=90, ge=30, le=120)
    include_spaced_reviews: bool = True
    syllabus_id: Optional[str] = None
    topic_gaps: list[TopicGapInput] = Field(default_factory=list)
    enrich_with_llm: bool = False


class BlockStatusPatchRequest(BaseModel):
    completed: bool


class RebalanceRequest(BaseModel):
    daily_hours: Optional[float] = Field(default=None, gt=0.0, le=16.0)
    weekend_hours: Optional[float] = Field(default=None, gt=0.0, le=16.0)
```

---

## Phase 2: Non-Blocking Bounded Repository (`backend/app/repositories/plan_repo.py`)

### Required Rules
1. Replace unbounded `_mem_plans: dict[str, list[RevisionPlan]]` with:
   ```python
   import asyncio
   from datetime import datetime, timezone
   from cachetools import TTLCache

   MAX_CACHED_PLANS_PER_USER = 20
   _mem_plans: TTLCache[str, list[dict]] = TTLCache(maxsize=256, ttl=1800)
   ```
   Store serialized `plan.model_dump(mode="json")` dicts inside `_mem_plans[user_id]` (truncated to the newest `MAX_CACHED_PLANS_PER_USER` entries) so cache mutations never leak shared object references.

2. **Never call Firestore synchronously inside `async def`.** Every `.set()`, `.get()`, `.stream()`, and `.update()` call MUST be wrapped in `await asyncio.to_thread(_sync_fn)`.

3. **Required Methods on `PlanRepository`:**
   - `async def save_plan(self, plan: RevisionPlan) -> RevisionPlan`
     - Writes to `users/{plan.user_id}/plans/{plan.plan_id}` via `asyncio.to_thread`.
     - Upserts into `_mem_plans[plan.user_id]`, sorted by `created_at` descending, capped to `MAX_CACHED_PLANS_PER_USER`.
     - Catches Firestore exceptions gracefully (logs warning with `structlog`, keeps `_mem_plans` updated).
   - `async def get_latest_plan(self, user_id: str) -> Optional[RevisionPlan]`
     - Queries Firestore ordered by `created_at` descending with `limit(1)` via `asyncio.to_thread`.
     - Falls back to `_mem_plans.get(user_id)` newest item if Firestore returns empty or raises.
   - `async def get_plan_by_id(self, user_id: str, plan_id: str) -> Optional[RevisionPlan]`
     - Checks Firestore `users/{user_id}/plans/{plan_id}` via `asyncio.to_thread`; falls back to scanning `_mem_plans.get(user_id, [])`.
   - `async def list_plans(self, user_id: str, limit: int = 20) -> list[PlanSummary]`
     - Queries Firestore ordered by `created_at` descending (`limit=min(limit, 50)`) via `asyncio.to_thread`.
     - Falls back to `_mem_plans.get(user_id, [])[:limit]`.
     - Maps each record to `PlanSummary`.
   - `async def update_block_completion(self, user_id: str, plan_id: str, block_id: str, completed: bool) -> Optional[tuple[RevisionPlan, StudyBlock]]`
     - Loads `plan = await self.get_plan_by_id(user_id, plan_id)`. Returns `None` if missing.
     - Finds `StudyBlock` matching `block_id`. Returns `None` if not found.
     - Sets `block.completed = completed` and `block.completed_at = datetime.now(timezone.utc).isoformat() if completed else None`.
     - Recomputes `plan.completion_percent`:
       - `total_mins = sum(b.allocated_minutes for d in plan.schedules for b in d.blocks)`
       - `done_mins = sum(b.allocated_minutes for d in plan.schedules for b in d.blocks if b.completed)`
       - `plan.completion_percent = round((done_mins / total_mins) * 100.0, 1) if total_mins > 0 else 0.0`
     - Persists via `await self.save_plan(plan)` and returns `(plan, block)`.

---

## Phase 3: Multi-Session Semantic Diff Engine (`backend/app/services/plan_diff_service.py`)

Upgrade `_extract_topics` and `compute_plan_diff` so repeated topic occurrences across multiple days are tracked accurately while keeping existing `test_plan_diff_service.py` assertions 100% green:

```python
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
                    details=f"Added {new_t.topic_title} ({new_t.total_minutes}m across {len(new_t.dates)} day(s)).",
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
                        details=f"Moved schedule from {', '.join(old_t.dates)} to {', '.join(new_t.dates)}{delta_str}.",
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
                        details=f"Adjusted total time from {old_t.total_minutes}m to {new_t.total_minutes}m ({sign}{delta}m).",
                    )
                )

    return PlanDiffResponse(
        old_plan_id=old_plan.plan_id,
        new_plan_id=new_plan.plan_id,
        diffs=diffs,
    )
```

---

## Phase 4: Deterministic Scheduling Engine (`backend/app/services/scheduling_engine.py`)

Create a pure-Python module (zero DB, zero LLM, zero external dependencies) containing four functions:

### 4.1 Priority & Default Effort Constants
```python
PRIORITY_RANK: dict[str, int] = {"high": 0, "medium": 1, "low": 2}
DEFAULT_TOPIC_MINUTES: dict[str, int] = {"high": 120, "medium": 90, "low": 60}
MIN_BLOCK_MINUTES = 30
REVIEW_BLOCK_MINUTES = 30
```

### 4.2 `topological_sort_gaps(gaps: list[TopicGapInput]) -> list[TopicGapInput]`
- Purpose: Ensure prerequisites are studied BEFORE dependent topics, breaking ties by priority (`high` -> `medium` -> `low`) and then lowest `current_coverage` first.
- Algorithm (Kahn's Algorithm with `heapq` min-heap):
  1. Build `gap_map = {g.topic_id: g for g in gaps}`.
  2. Ignore any `prereq_id` not present in `gap_map` (external/already-mastered prerequisites).
  3. Compute `in_degree[tid]` and `dependents[prereq_id].append(tid)`.
  4. Push all `tid` with `in_degree == 0` into a min-heap keyed by `(PRIORITY_RANK[g.priority], g.current_coverage if g.current_coverage is not None else 50.0, idx)`.
  5. Pop from heap into `ordered`, decrement `in_degree` of dependents, push newly zeroed nodes.
  6. **Cycle Guard:** If `len(ordered) < len(gaps)` (cyclic prerequisite graph), sort remaining unvisited nodes by `(PRIORITY_RANK[g.priority], g.current_coverage or 50.0)` and append them so the scheduler NEVER deadlocks or drops topics.

### 4.3 `build_day_slots(today: date, exam_date: date, daily_hours: float, weekend_hours: Optional[float] = None, rest_weekdays: Optional[list[int]] = None) -> list[DaySchedule]`
- Computes `days_count = max(1, (exam_date - today).days)`.
- `rest_set = set(rest_weekdays or [])`.
- For `offset` in `range(days_count)`:
  - `d = today + timedelta(days=offset)`
  - `wd = d.weekday()` (`0=Mon` .. `6=Sun`)
  - If `wd in rest_set` and `days_count > 1`: append `DaySchedule(date=d.isoformat(), available_hours=0.0, is_rest_day=True, blocks=[])`.
  - Else: `hrs = weekend_hours if (weekend_hours is not None and wd in (5, 6)) else daily_hours`; append `DaySchedule(date=d.isoformat(), available_hours=hrs, is_rest_day=False, blocks=[])`.
- Edge case guard: If ALL generated days were marked rest days (e.g., 1-day cram on a Sunday), unmark the last day and restore `daily_hours`.

### 4.4 `estimate_required_minutes(gap: TopicGapInput) -> int`
- If `gap.estimated_hours is not None`: `base = int(round(gap.estimated_hours * 60))`
- Else: `base = DEFAULT_TOPIC_MINUTES[gap.priority]`
- If `gap.current_coverage is not None`:
  - Scale remaining effort smoothly: `factor = max(0.35, 1.0 - (gap.current_coverage / 100.0) * 0.7)`
  - `base = int(round(base * factor))`
- Round to nearest 15 minutes and clamp to `[MIN_BLOCK_MINUTES, 600]`.

### 4.5 `allocate_study_blocks(slots: list[DaySchedule], ordered_gaps: list[TopicGapInput], max_block_minutes: int = 90, include_spaced_reviews: bool = True) -> tuple[list[DaySchedule], list[str]]`
- **Pass 1 — Primary Learning Blocks (Multi-Block Bin Packing + Interleaving):**
  - Track `remaining_mins: dict[str, int] = {g.topic_id: estimate_required_minutes(g) for g in ordered_gaps}`.
  - Track `first_completed_day_idx: dict[str, int] = {}` (records day index when a topic finishes its primary `learn` minutes).
  - Track `day_remaining: list[int] = [int(round(s.available_hours * 60)) for s in slots]`.
  - If `len(slots) >= 3`, reserve `min(60, day_remaining[-1])` minutes on the **last day** (`slots[-1]`) for exam-eve synthesis/mock review (`day_remaining[-1] -= reserved_mock_mins`), restoring it later in Pass 2.
  - Maintain a pointer queue over `ordered_gaps`. For each day `day_idx`:
    - Keep allocating blocks while `day_remaining[day_idx] >= MIN_BLOCK_MINUTES` and any topic has `remaining_mins > 0`:
      - Pick the earliest topic `g` in `ordered_gaps` that:
        1. Has `remaining_mins[g.topic_id] > 0`, AND
        2. Has all its in-scope `prerequisite_ids` already finished (or already scheduled on an earlier day; relax this check if no strictly-ready topic exists so time is never wasted), AND
        3. Prefer a topic NOT already scheduled on `day_idx` (cognitive interleaving); if none, allow a second block of the same topic.
      - `chunk = min(remaining_mins[g.topic_id], max_block_minutes, day_remaining[day_idx])`
      - If `chunk < MIN_BLOCK_MINUTES`: break for this day.
      - Append `StudyBlock(topic_id=g.topic_id, topic_title=g.topic_title, allocated_minutes=chunk, priority=g.priority, block_type="learn", notes=g.notes or f"Core study session: master definitions & practice problems for {g.topic_title}.")` to `slots[day_idx].blocks`.
      - Subtract `chunk` from both `remaining_mins[g.topic_id]` and `day_remaining[day_idx]`.
      - If `remaining_mins[g.topic_id] == 0` and `g.topic_id not in first_completed_day_idx`: set `first_completed_day_idx[g.topic_id] = day_idx`.

- **Pass 2 — Spaced Repetition Review Injection (Zero-LLM FSRS-Lite):**
  - Restore `reserved_mock_mins` to `day_remaining[-1]` if it was reserved.
  - If `include_spaced_reviews` is True:
    - For each topic `g` in `ordered_gaps` that finished on `done_idx = first_completed_day_idx.get(g.topic_id)`:
      - Candidate review offsets: `[2, 6]` days after `done_idx`.
      - For each `offset`:
        - `target_idx = done_idx + offset`
        - Search `[target_idx, target_idx + 1, target_idx - 1]` within valid non-rest indices `< len(slots)` for a day with `day_remaining[idx] >= REVIEW_BLOCK_MINUTES` and no existing `review` block for `g.topic_id` on that day.
        - If found, append `StudyBlock(topic_id=g.topic_id, topic_title=g.topic_title, allocated_minutes=REVIEW_BLOCK_MINUTES, priority=g.priority, block_type="review", notes=f"Active recall checkpoint (+{offset}d): solve 2–3 unseen problems on {g.topic_title} without notes.")` and subtract `REVIEW_BLOCK_MINUTES` from `day_remaining[idx]`.
  - **Exam-Eve Mock / Synthesis Block:**
    - If `len(slots) >= 2` and `day_remaining[-1] >= MIN_BLOCK_MINUTES` and not `slots[-1].is_rest_day`:
      - Allocate `min(60, day_remaining[-1])` minutes as `StudyBlock(topic_id="exam_mock_synthesis", topic_title="Timed Mock Exam & High-Priority Recap", allocated_minutes=..., priority="high", block_type="mock", notes="Timed mixed-topic drill covering your highest-priority gaps before exam day.")`.

- **Pass 3 — Unscheduled Overflow Report:**
  - `unscheduled_topic_ids = [g.topic_id for g in ordered_gaps if remaining_mins[g.topic_id] >= MIN_BLOCK_MINUTES]`
  - Return `(slots, unscheduled_topic_ids)`.

---

## Phase 5: Upgraded LangGraph Planner Agent (`backend/app/agents/planner_agent.py`)

### 5.1 State Definition (`PlannerAgentState`)
Extend `PlannerAgentState(TypedDict, total=False)` with:
- `user_id: str`
- `exam_date: str`
- `daily_hours: float`
- `weekend_hours: Optional[float]`
- `rest_weekdays: list[int]`
- `max_block_minutes: int`
- `include_spaced_reviews: bool`
- `syllabus_id: Optional[str]`
- `parent_plan_id: Optional[str]`
- `enrich_with_llm: bool`
- `topic_gaps: list[dict]`
- `preserved_completed_days: list[dict]` (used during rebalance to retain past completed days verbatim)
- `slots: list[dict]`
- `plan: Optional[dict]`
- `error: Optional[str]`

### 5.2 5-Node Linear `StateGraph`
Wire: `validate_inputs` -> `hydrate_context` -> `allocate_schedule` -> `generate_plan` -> `save_plan` -> `END`.
(Every node checks `if state.get("error"): return state` at line 1 so failures short-circuit cleanly.)

1. **`validate_inputs`**:
   - Keep EXACT existing validation & messages:
     - If `daily_hours <= 0`: return `{"error": "Daily hours must be greater than 0"}`.
     - Parse `exam_date` strictly via `datetime.strptime(exam_date, "%Y-%m-%d").date()`; if invalid or `< datetime.now(timezone.utc).date()`: return descriptive error.
     - Validate `weekend_hours is None or weekend_hours > 0`.
     - Validate all `rest_weekdays` are integers in `0..6`.

2. **`hydrate_context`** (NEW — eliminates hardcoded sample topics):
   - Convert any passed `state["topic_gaps"]` into `list[TopicGapInput]`.
   - If `topic_gaps` is empty and `syllabus_repo` is injected:
     - Fetch target `syllabus_id` (or latest syllabus for `user_id`) and its latest `SyllabusCoverage`.
     - Extract leaf topics whose coverage `status in ("none", "partial")` (or all leaves if unscanned), mapping `"none" -> "high"`, `"partial" -> "medium"`, carrying over `estimated_hours` and `current_coverage`.
   - If `graph_repo` (latest knowledge graph) is available, enrich each `TopicGapInput.prerequisite_ids` by matching concept titles/IDs to upstream directed edges in the graph (wrap in `try/except` so missing graph data never fails plan generation).
   - If `topic_gaps` is STILL empty after hydration, fall back to `[TopicGapInput(topic_id="general_revision", topic_title="General Syllabus Revision", priority="high", estimated_hours=2.0)]`.

3. **`allocate_schedule`**:
   - Calls `build_day_slots(today=datetime.now(timezone.utc).date(), exam_date=target_dt, daily_hours=..., weekend_hours=..., rest_weekdays=...)`.

4. **`generate_plan`**:
   - Calls `ordered = topological_sort_gaps(gaps)`.
   - Calls `filled_slots, unscheduled = allocate_study_blocks(slots, ordered, max_block_minutes=..., include_spaced_reviews=...)`.
   - If `state.get("preserved_completed_days")`: prepend preserved past days before `filled_slots`.
   - If `state.get("enrich_with_llm")` is True AND `groq_client` is available:
     - Make **AT MOST 1 single Groq JSON call** passing unique `{topic_id, topic_title, priority}` (max 15 topics) to get 1-sentence study tactics (`dict[str, str]`), updating `block.notes` on `learn` blocks. Wrap in `try/except` so any API failure silently keeps deterministic notes.
   - Compute `total_hours_allocated = round(sum(b.allocated_minutes for d in all_days for b in d.blocks) / 60.0, 2)` and `completion_percent`.
   - Construct `RevisionPlan(plan_id=f"plan_{uuid4().hex[:12]}", ...)`.

5. **`save_plan`**:
   - Persist via `await self.plan_repo.save_plan(plan)` when `error is None`.

---

## Phase 6: API Router (`backend/app/api/planner_agent.py`)

Keep `prefix="/api/agents/planner"`. Implement/update the following endpoints:

| Method & Path | Request | Response | Exact Behavior |
|---|---|---|---|
| `POST /run` | `PlannerRunRequest` | `202 Accepted` `{ thread_id, status: "running" }` | Generate collision-free `thread_id = f"{user.uid}:plan:{req.exam_date}:{uuid4().hex[:8]}"`. Queue `run_planner_agent_task` in `BackgroundTasks`. |
| `GET /runs/{thread_id}` | — | `202` / `400` / `403` / `404` / `200 RevisionPlan` | Keep strict `thread_id.startswith(f"{user.uid}:")` check (403 otherwise). Inspect `graph.aget_state(config)`. |
| `GET /latest` | — | `RevisionPlan \| None` | Calls `await plan_repo.get_latest_plan(user.uid)`. |
| `GET /history` | `?limit=20` | `list[PlanSummary]` | Calls `await plan_repo.list_plans(user.uid, limit=limit)`. |
| `GET /diff` | `?compare_plan_id=...` | `PlanDiffResponse` | Compares `compare_plan_id` vs `latest_plan` via `compute_plan_diff`. |
| `PATCH /{plan_id}/blocks/{block_id}` | `BlockStatusPatchRequest` | `RevisionPlan` | Calls `await plan_repo.update_block_completion(...)` (404 if missing). When `completed=True`, fire a non-blocking background task logging `signal_type="plan_block_completed"` (`topic_id`, `topic_title`, `allocated_minutes`) to `TwinService` / `twin_repo` (swallowing exceptions so `/plan` never fails if `/twin` is uninitialized). |
| `POST /{plan_id}/rebalance` | `RebalanceRequest` | `202 Accepted` `{ thread_id, status: "running" }` | Loads `old_plan` (404 if missing). Splits schedules at `today = datetime.now(timezone.utc).date().isoformat()`: preserves past days (`date < today`) with their completed blocks; aggregates ALL incomplete `learn` blocks (`not b.completed and b.block_type == "learn"`) from past AND future days back into `TopicGapInput` entries with their remaining `allocated_minutes / 60.0` as `estimated_hours`; queues a new planner run with `parent_plan_id=old_plan.plan_id` and `preserved_completed_days`. |

---

## Phase 7: Frontend Client, Modular Components & `/plan` Page

### 7.1 Typed API Client (`frontend/lib/api/planner.ts`)
Create a dedicated client file containing:
1. TypeScript interfaces mirroring Phase 1 (`TopicGapInput`, `StudyBlock`, `DaySchedule`, `RevisionPlan`, `PlanSummary`, `PlanDiffItem`, `PlanDiffResponse`, `PlannerRunRequest`).
2. `getDefaultExamDate(daysAhead = 14): string` — returns local ISO `YYYY-MM-DD` (NEVER hardcode `"2026-08-15"`).
3. API functions using the project's auth header helper:
   - `startPlannerRun(req: PlannerRunRequest): Promise<{ thread_id: string; status: string }>` -> calls **`POST /api/agents/planner/run`** (FIXES the `/runs` bug).
   - `pollPlannerRun(threadId: string, signal?: AbortSignal): Promise<{ status: "running" } | { status: "done"; plan: RevisionPlan }>` -> calls `GET /api/agents/planner/runs/${encodeURIComponent(threadId)}`.
   - `getLatestPlan(): Promise<RevisionPlan | null>` -> `GET /api/agents/planner/latest`.
   - `getPlanHistory(limit = 15): Promise<PlanSummary[]>` -> `GET /api/agents/planner/history?limit=${limit}`.
   - `getPlanDiff(comparePlanId: string): Promise<PlanDiffResponse>` -> `GET /api/agents/planner/diff?compare_plan_id=${encodeURIComponent(comparePlanId)}`.
   - `toggleBlockCompletion(planId: string, blockId: string, completed: boolean): Promise<RevisionPlan>` -> `PATCH /api/agents/planner/${planId}/blocks/${blockId}`.
   - `rebalancePlan(planId: string, req?: { daily_hours?: number; weekend_hours?: number }): Promise<{ thread_id: string; status: string }>` -> `POST /api/agents/planner/${planId}/rebalance`.
4. **Client-Side `.ics` Calendar Export (`exportPlanToIcs(plan: RevisionPlan): void`):**
   - Pure TypeScript function generating valid RFC 5545 `VCALENDAR` text:
     - For each non-rest `DaySchedule`, stack blocks sequentially starting at `09:00` local time (`DTSTART` / `DTEND` formatted as `YYYYMMDDTHHMMSS`), with `SUMMARY:[Polaris {block_type.toUpperCase()}] {topic_title}` and `DESCRIPTION:{notes}`.
     - Trigger browser download as `polaris-revision-plan-${plan.exam_date}.ics` via `Blob` + `URL.createObjectURL`.

### 7.2 Modular Components

1. **`frontend/components/planner/gap-source-picker.tsx`**
   - On mount, fetches user syllabi (`GET /api/syllabus`) and, for the selected syllabus, its stored coverage (`GET /api/syllabus/{id}/coverage`).
   - Maps leaf topics with status `none` (`high` priority) and `partial` (`medium` priority) into editable `TopicGapInput[]`.
   - Lets the student toggle topics on/off, adjust priority (`high`/`medium`/`low`), adjust estimated hours, or manually add a custom topic row.
   - Displays a clear empty state linking to `/syllabus` or `/gaps` if no syllabus exists yet (while still allowing manual topic entry).

2. **`frontend/components/planner/plan-diff-drawer.tsx`**
   - Accepts `{ currentPlanId: string; history: PlanSummary[]; open: boolean; onClose: () => void }`.
   - Dropdown listing all historical plans where `p.plan_id !== currentPlanId`. Defaults to `currentPlan.parent_plan_id` if present, otherwise the second-most-recent plan.
   - Calls `getPlanDiff(selectedOldId)` and displays color-coded rows:
     - `added` (emerald badge)
     - `removed` (rose badge)
     - `rescheduled` (amber badge, showing `old_dates` -> `new_dates`)
     - `duration_changed` (sky badge, showing `old_minutes`m -> `new_minutes`m)

### 7.3 Refactor `frontend/app/plan/page.tsx`
1. **Replace hardcoded state:**
   - Initialize `examDate` via `useState(() => getDefaultExamDate(14))`.
   - Remove the hardcoded 3-item DSA array completely; drive `topicGaps` via `<GapSourcePicker />`.
2. **Fix Polling Loop:**
   - Call `startPlannerRun(...)` (`POST /api/agents/planner/run`).
   - Poll `pollPlannerRun(threadId, abortController.signal)` every `1500ms` with a `30000ms` timeout (cleanup `AbortController` on unmount).
   - On completion, update `activePlan`, refresh `history = await getPlanHistory()`, and if a previous plan existed, surface a toast with a `"View Changes"` action that opens `<PlanDiffDrawer />`.
3. **Enhanced Schedule Controls Card:**
   - Inputs: Target Exam Date (`data-agent-target="exam-date-input"`), Weekday Study Hours (`0.5`–`12`, `data-agent-target="daily-hours-input"`), optional Weekend Study Hours, Rest Days pill toggles (`Mon`–`Sun`), Spaced Repetition toggle (`include_spaced_reviews`), and `"Generate Schedule"` button (`data-agent-target="generate-plan-btn"`).
4. **Actionable Timetable View:**
   - Top Progress Strip: Total Allocated Hours, Completion Progress Bar (`plan.completion_percent%`), Days Until Exam, **"Rebalance Unfinished"** button (`data-agent-target="rebalance-plan-btn"`, highlighted when any past-day block is unchecked), **"Compare Revisions"** button (`data-agent-target="plan-diff-toggle"`), and **"Export `.ics`"** button (`data-agent-target="export-ics-btn"`).
   - Warn visibly if `plan.unscheduled_topic_ids.length > 0` (*"X topic(s) didn't fit before exam day — increase daily hours or remove rest days."*).
   - Per-Day Cards:
     - Show `allocated_day_hours / available_hours hrs` utilization meter (or `"Rest Day"` badge).
     - Render every `StudyBlock` with an interactive completion checkbox (`toggleBlockCompletion` with optimistic update + rollback on error), block-type pill (`Learn` / `Review` / `Mock`), duration badge (`60m`), priority indicator, notes, and a quick `"Study in /chat"` link (`/chat?q=${encodeURIComponent(block.topic_title)}`).

---

## Phase 8: Verification & Automated Tests (`backend/tests/test_planner_v2.py`)

Run ALL existing planner tests PLUS these 8 new tests via `pytest backend/tests/test_planner_agent.py backend/tests/test_plan_diff_service.py backend/tests/test_planner_v2.py`:

1. `test_multi_block_fills_full_daily_hours`: Pass `daily_hours=4.0` and 4 gaps of `1.5h` each across 2 days -> assert Day 1 allocates `240` minutes across multiple blocks (NOT capped at 120 minutes).
2. `test_topological_order_schedules_prereqs_first`: Topic B depends on Topic A (`prerequisite_ids=["A"]`), even when B is `"high"` priority and A is `"medium"` -> assert Topic A's first `learn` block is scheduled on or before Topic B's first `learn` block.
3. `test_cyclic_prerequisites_do_not_crash`: Topic A requires B and B requires A -> assert `topological_sort_gaps` returns both topics deterministically without infinite loop.
4. `test_spaced_repetition_injects_review_blocks`: Schedule 1 high-priority topic across a 10-day horizon with `include_spaced_reviews=True` -> assert at least one `block_type == "review"` block is scheduled `>= 2` days after its `learn` block completes, and a `block_type == "mock"` block appears on the last day.
5. `test_diff_detects_second_occurrence_reschedule`: Old plan schedules `topic_1` on `["2026-12-10", "2026-12-12"]`; new plan schedules `topic_1` on `["2026-12-10", "2026-12-14"]` (same first date, shifted second date) -> assert `compute_plan_diff` returns `change_type == "rescheduled"` with exact `old_dates` and `new_dates`.
6. `test_block_completion_updates_percentage`: Mark 1 of 2 equal-duration blocks completed via `PlanRepository.update_block_completion` -> assert `completion_percent == 50.0` and `completed_at` is set.
7. `test_rebalance_carries_over_unfinished_blocks`: Create a plan with 1 completed past block and 1 unfinished past block -> trigger rebalance logic -> assert completed past block stays preserved and unfinished topic minutes are re-scheduled on/after today.
8. `test_ttl_cache_bounds_and_user_isolation`: Save plans for `user_a` and `user_b` -> assert `get_latest_plan("user_a")` never returns `user_b`'s plan and `_mem_plans` is an instance of `cachetools.TTLCache`.

### Final Static Grep Checks (Must Return 0 Matches)
```bash
grep -rn "/api/agents/planner/runs\"" frontend/
grep -rn "2026-08-15" frontend/app/plan/
```