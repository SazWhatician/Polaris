from __future__ import annotations

import asyncio
from datetime import UTC, datetime
from typing import Any

from cachetools import TTLCache
from firebase_admin import firestore

from app.core.logging import get_logger
from app.models.planner import PlanSummary, RevisionPlan, StudyBlock

log = get_logger(__name__)

MAX_CACHED_PLANS_PER_USER = 20
_mem_plans: TTLCache[str, list[dict[str, Any]]] = TTLCache(maxsize=256, ttl=1800)


def _plan_to_summary(plan: RevisionPlan) -> PlanSummary:
    return PlanSummary(
        plan_id=plan.plan_id,
        exam_date=plan.exam_date,
        daily_hours=plan.daily_hours,
        total_hours_allocated=plan.total_hours_allocated,
        completion_percent=plan.completion_percent,
        parent_plan_id=plan.parent_plan_id,
        created_at=plan.created_at,
    )


def _upsert_cached_plan(plan: RevisionPlan) -> None:
    existing = [
        dict(item)
        for item in _mem_plans.get(plan.user_id, [])
        if item.get("plan_id") != plan.plan_id
    ]
    existing.append(plan.model_dump(mode="json"))
    existing.sort(key=lambda item: str(item.get("created_at") or ""), reverse=True)
    _mem_plans[plan.user_id] = existing[:MAX_CACHED_PLANS_PER_USER]


class PlanRepository:
    def __init__(self, db: firestore.firestore.Client | None = None) -> None:
        self._db = db

    @property
    def db(self) -> firestore.firestore.Client:
        if self._db is None:
            self._db = firestore.client()
        return self._db

    def _plans_col(self, user_id: str) -> Any:
        return self.db.collection("users").document(user_id).collection("plans")

    def _save_plan_sync(self, plan: RevisionPlan) -> None:
        self._plans_col(plan.user_id).document(plan.plan_id).set(plan.model_dump(mode="json"))

    def _get_latest_sync(self, user_id: str) -> dict[str, Any] | None:
        query = (
            self._plans_col(user_id)
            .order_by("created_at", direction=firestore.Query.DESCENDING)
            .limit(1)
        )
        docs = list(query.stream())
        if not docs:
            return None
        return docs[0].to_dict() or None

    def _get_by_id_sync(self, user_id: str, plan_id: str) -> dict[str, Any] | None:
        snap = self._plans_col(user_id).document(plan_id).get()
        if not snap.exists:
            return None
        return snap.to_dict() or None

    def _list_plans_sync(self, user_id: str, limit: int) -> list[dict[str, Any]]:
        capped = min(max(1, limit), 50)
        query = (
            self._plans_col(user_id)
            .order_by("created_at", direction=firestore.Query.DESCENDING)
            .limit(capped)
        )
        return [d.to_dict() or {} for d in query.stream() if d.exists]

    async def save_plan(self, plan: RevisionPlan) -> RevisionPlan:
        """Persists a revision plan to Firestore via asyncio.to_thread and updates bounded cache."""
        _upsert_cached_plan(plan)
        try:
            await asyncio.to_thread(self._save_plan_sync, plan)
        except Exception as exc:
            log.warning(
                "plan_repo.save_failed",
                user_id=plan.user_id,
                plan_id=plan.plan_id,
                error=str(exc),
            )
        return plan

    async def get_latest_plan(self, user_id: str) -> RevisionPlan | None:
        """Fetches the user's most recent revision plan ordered by created_at."""
        try:
            data = await asyncio.to_thread(self._get_latest_sync, user_id)
            if data:
                plan = RevisionPlan.model_validate(data)
                _upsert_cached_plan(plan)
                return plan
        except Exception as exc:
            log.warning("plan_repo.get_latest_failed", user_id=user_id, error=str(exc))

        cached = _mem_plans.get(user_id, [])
        if not cached:
            return None
        newest = sorted(cached, key=lambda item: str(item.get("created_at") or ""), reverse=True)[0]
        return RevisionPlan.model_validate(newest)

    async def get_plan_by_id(self, user_id: str, plan_id: str) -> RevisionPlan | None:
        """Fetches a specific plan by plan_id for the user."""
        try:
            data = await asyncio.to_thread(self._get_by_id_sync, user_id, plan_id)
            if data:
                plan = RevisionPlan.model_validate(data)
                _upsert_cached_plan(plan)
                return plan
        except Exception as exc:
            log.warning(
                "plan_repo.get_by_id_failed",
                user_id=user_id,
                plan_id=plan_id,
                error=str(exc),
            )

        for item in _mem_plans.get(user_id, []):
            if item.get("plan_id") == plan_id:
                return RevisionPlan.model_validate(item)
        return None

    async def list_plans(self, user_id: str, limit: int = 20) -> list[PlanSummary]:
        """Lists historical plan summaries ordered newest-first."""
        capped = min(max(1, limit), 50)
        try:
            rows = await asyncio.to_thread(self._list_plans_sync, user_id, capped)
            if rows:
                plans = [RevisionPlan.model_validate(r) for r in rows]
                for p in plans:
                    _upsert_cached_plan(p)
                return [_plan_to_summary(p) for p in plans[:limit]]
        except Exception as exc:
            log.warning("plan_repo.list_failed", user_id=user_id, error=str(exc))

        cached = sorted(
            _mem_plans.get(user_id, []),
            key=lambda item: str(item.get("created_at") or ""),
            reverse=True,
        )[:limit]
        return [_plan_to_summary(RevisionPlan.model_validate(item)) for item in cached]

    async def update_block_completion(
        self,
        user_id: str,
        plan_id: str,
        block_id: str,
        completed: bool,
    ) -> tuple[RevisionPlan, StudyBlock] | None:
        """Toggles completion on a study block, recomputes plan completion_percent, and saves."""
        plan = await self.get_plan_by_id(user_id, plan_id)
        if plan is None:
            return None

        target_block: StudyBlock | None = None
        completed_at = datetime.now(UTC).isoformat() if completed else None
        for day in plan.schedules:
            for block in day.blocks:
                if block.block_id == block_id:
                    block.completed = completed
                    block.completed_at = completed_at
                    target_block = block
                    break
            if target_block is not None:
                break

        if target_block is None:
            return None

        total_mins = sum(b.allocated_minutes for d in plan.schedules for b in d.blocks)
        done_mins = sum(
            b.allocated_minutes for d in plan.schedules for b in d.blocks if b.completed
        )
        plan.completion_percent = (
            round((done_mins / total_mins) * 100.0, 1) if total_mins > 0 else 0.0
        )

        saved = await self.save_plan(plan)
        return saved, target_block
