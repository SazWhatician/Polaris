from __future__ import annotations

import asyncio
import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from app.core.snapshot_store import (
    disk_path as _store_disk_path,
)
from app.core.snapshot_store import (
    get_lock as _get_lock,
)
from app.core.snapshot_store import (
    is_persistence_enabled as _store_persistence_enabled,
)
from app.core.snapshot_store import (
    read_snapshot_sync,
    write_snapshot_sync,
)
from app.core.snapshot_store import (
    supabase_bucket as _store_supabase_bucket,
)
from app.models.pathfinder import CareerPlan, PathfinderStateResponse

MAX_HISTORY = 5

_mem_state: dict[str, dict[str, Any]] = {}


def _safe_user_id(user_id: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9._-]", "_", user_id.strip())
    return cleaned[:120] or "anonymous"


def _local_path(safe_uid: str) -> Path | None:
    if not _store_persistence_enabled():
        return None
    return _store_disk_path(f"_pathfinder_{safe_uid}.json")


def _bucket() -> Any:
    if not _store_persistence_enabled():
        return None
    return _store_supabase_bucket()


def _recompute_readiness(plan: CareerPlan) -> CareerPlan:
    ready: list[str] = []
    weak: list[str] = []
    missing: list[str] = []
    for sg in plan.skill_gaps:
        if sg.completed or sg.status == "ready":
            ready.append(sg.skill)
        elif sg.status == "weak":
            weak.append(sg.skill)
        else:
            missing.append(sg.skill)
    total = max(1, len(plan.skill_gaps))
    return plan.model_copy(
        update={
            "ready_skills": ready,
            "weak_skills": weak,
            "missing_skills": missing,
            "readiness_score": round(len(ready) / total, 2),
            "updated_at": datetime.now(UTC).isoformat(),
        }
    )


class PathfinderRepository:
    """Durable per-user Pathfinder store (local disk + private Supabase Storage)."""

    def _load_raw_sync(self, user_id: str) -> tuple[dict[str, Any], bool]:
        safe_uid = _safe_user_id(user_id)
        if safe_uid in _mem_state and not _store_persistence_enabled():
            return _mem_state[safe_uid], True

        payload, remote_ok = read_snapshot_sync(
            remote_path=f"_pathfinder/{safe_uid}.json",
            local_path=_local_path(safe_uid),
            bucket=_bucket(),
            log_key="pathfinder_repo",
        )
        if isinstance(payload, dict):
            _mem_state[safe_uid] = payload
            return payload, remote_ok
        cached = _mem_state.get(safe_uid)
        if isinstance(cached, dict):
            return cached, remote_ok
        return {"latest_plan_id": None, "history": []}, remote_ok

    def _write_raw_sync(self, user_id: str, payload: dict[str, Any], *, allow_remote: bool) -> None:
        safe_uid = _safe_user_id(user_id)
        _mem_state[safe_uid] = payload
        if not _store_persistence_enabled():
            return
        write_snapshot_sync(
            remote_path=f"_pathfinder/{safe_uid}.json",
            local_path=_local_path(safe_uid),
            payload=payload,
            bucket=_bucket(),
            allow_remote=allow_remote,
            log_key="pathfinder_repo",
        )

    async def get_state(self, user_id: str) -> PathfinderStateResponse:
        def _run() -> PathfinderStateResponse:
            with _get_lock(f"pathfinder:{_safe_user_id(user_id)}"):
                raw, _ = self._load_raw_sync(user_id)
                history_raw = raw.get("history") if isinstance(raw.get("history"), list) else []
                history: list[CareerPlan] = []
                for item in history_raw:
                    try:
                        history.append(CareerPlan.model_validate(item))
                    except Exception:
                        continue
                latest_id = raw.get("latest_plan_id")
                latest = next((p for p in history if p.plan_id == latest_id), None)
                if latest is None and history:
                    latest = history[0]
                return PathfinderStateResponse(latest_plan=latest, history=history)

        return await asyncio.to_thread(_run)

    async def save_plan(self, user_id: str, plan: CareerPlan) -> CareerPlan:
        def _run() -> CareerPlan:
            with _get_lock(f"pathfinder:{_safe_user_id(user_id)}"):
                raw, remote_ok = self._load_raw_sync(user_id)
                history_raw = raw.get("history") if isinstance(raw.get("history"), list) else []
                filtered = [
                    item
                    for item in history_raw
                    if isinstance(item, dict) and item.get("plan_id") != plan.plan_id
                ]
                updated_history = [plan.model_dump(), *filtered][:MAX_HISTORY]
                self._write_raw_sync(
                    user_id,
                    {"latest_plan_id": plan.plan_id, "history": updated_history},
                    allow_remote=remote_ok,
                )
                return plan

        return await asyncio.to_thread(_run)

    async def toggle_completion(
        self,
        user_id: str,
        *,
        plan_id: str | None = None,
        skill: str | None = None,
        project_title: str | None = None,
        completed: bool = True,
    ) -> CareerPlan | None:
        def _run() -> CareerPlan | None:
            with _get_lock(f"pathfinder:{_safe_user_id(user_id)}"):
                raw, remote_ok = self._load_raw_sync(user_id)
                history_raw = raw.get("history") if isinstance(raw.get("history"), list) else []
                if not history_raw:
                    return None
                target_id = plan_id or raw.get("latest_plan_id")
                target_idx = 0
                if target_id:
                    for i, item in enumerate(history_raw):
                        if isinstance(item, dict) and item.get("plan_id") == target_id:
                            target_idx = i
                            break
                plan = CareerPlan.model_validate(history_raw[target_idx])
                changed = False

                if skill:
                    skill_norm = skill.strip().lower()
                    new_gaps = []
                    for sg in plan.skill_gaps:
                        if sg.skill.strip().lower() == skill_norm:
                            changed = True
                            new_gaps.append(sg.model_copy(update={"completed": completed}))
                        else:
                            new_gaps.append(sg)
                    if changed:
                        plan = plan.model_copy(update={"skill_gaps": new_gaps})

                if project_title:
                    proj_norm = project_title.strip().lower()
                    new_projects = []
                    for proj in plan.recommended_projects:
                        if proj.title.strip().lower() == proj_norm:
                            changed = True
                            new_projects.append(proj.model_copy(update={"completed": completed}))
                        else:
                            new_projects.append(proj)
                    if changed:
                        plan = plan.model_copy(update={"recommended_projects": new_projects})

                if not changed:
                    return plan

                plan = _recompute_readiness(plan)
                history_raw[target_idx] = plan.model_dump()
                self._write_raw_sync(
                    user_id,
                    {
                        "latest_plan_id": raw.get("latest_plan_id") or plan.plan_id,
                        "history": history_raw,
                    },
                    allow_remote=remote_ok,
                )
                return plan

        return await asyncio.to_thread(_run)
