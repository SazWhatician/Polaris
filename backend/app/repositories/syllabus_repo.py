from __future__ import annotations

import asyncio
from datetime import UTC, datetime
from typing import Any

from cachetools import TTLCache
from google.cloud.firestore import Client as FirestoreClient
from google.cloud.firestore_v1 import DocumentSnapshot

from app.models.syllabus import (
    ManualStatus,
    Syllabus,
    SyllabusCoverage,
    SyllabusMetadata,
    Topic,
    TopicCoverage,
)

_mem_syllabi: TTLCache[str, dict[str, Any]] = TTLCache(maxsize=256, ttl=1800)
_mem_coverages: TTLCache[str, dict[str, Any]] = TTLCache(maxsize=256, ttl=1800)


def _cache_key(user_id: str, syllabus_id: str) -> str:
    return f"{user_id}:{syllabus_id}"


def _set_topic_manual_status_recursive(
    topics: list[Topic],
    topic_id: str,
    manual_status: ManualStatus,
) -> tuple[list[Topic], bool]:
    updated_list: list[Topic] = []
    found = False
    for topic in topics:
        new_children, child_found = _set_topic_manual_status_recursive(
            topic.children, topic_id, manual_status
        )
        if topic.id == topic_id:
            found = True
            updated_list.append(
                topic.model_copy(update={"manual_status": manual_status, "children": new_children})
            )
        else:
            if child_found:
                found = True
            updated_list.append(topic.model_copy(update={"children": new_children}))
    return updated_list, found


class SyllabusRepository:
    def __init__(self, client: FirestoreClient | None = None) -> None:
        self._client = client

    # ------- Syllabus CRUD -------

    async def create(self, syllabus: Syllabus) -> Syllabus:
        _mem_syllabi[_cache_key(syllabus.user_id, syllabus.id)] = _syllabus_to_dict(syllabus)
        if self._client is not None:
            try:
                await asyncio.to_thread(self._create_sync, syllabus)
            except Exception:
                pass
        return syllabus

    async def get(self, user_id: str, syllabus_id: str) -> Syllabus | None:
        key = _cache_key(user_id, syllabus_id)
        cached = _mem_syllabi.get(key)
        if cached is not None:
            return Syllabus.model_validate(cached)
        if self._client is not None:
            try:
                snap = await asyncio.to_thread(self._get_sync, user_id, syllabus_id)
                s = _syllabus_from_snapshot(snap) if snap and snap.exists else None
                if s is not None:
                    _mem_syllabi[key] = _syllabus_to_dict(s)
                return s
            except Exception:
                pass
        cached = _mem_syllabi.get(key)
        return Syllabus.model_validate(cached) if cached is not None else None

    async def list(self, user_id: str, limit: int = 50) -> list[Syllabus]:
        if self._client is not None:
            try:
                snaps = await asyncio.to_thread(self._list_sync, user_id, limit)
                items = [_syllabus_from_snapshot(s) for s in snaps]
                for item in items:
                    _mem_syllabi[_cache_key(item.user_id, item.id)] = _syllabus_to_dict(item)
                return items
            except Exception:
                pass
        items = [
            Syllabus.model_validate(data)
            for data in list(_mem_syllabi.values())
            if data.get("user_id") == user_id
        ]
        items.sort(key=lambda s: s.created_at, reverse=True)
        return items[:limit]

    async def list_syllabi(self, user_id: str, limit: int = 50) -> list[Syllabus]:
        return await self.list(user_id, limit=limit)

    async def delete(self, user_id: str, syllabus_id: str) -> None:
        _mem_syllabi.pop(_cache_key(user_id, syllabus_id), None)
        if self._client is not None:
            try:
                await asyncio.to_thread(self._delete_sync, user_id, syllabus_id)
            except Exception:
                pass

    async def update_tree(
        self,
        user_id: str,
        syllabus_id: str,
        tree: list[Topic],
    ) -> Syllabus | None:
        existing = await self.get(user_id, syllabus_id)
        if existing is None:
            return None
        now = datetime.now(UTC)
        updated = existing.model_copy(update={"tree": tree, "updated_at": now})
        _mem_syllabi[_cache_key(user_id, syllabus_id)] = _syllabus_to_dict(updated)
        if self._client is not None:
            try:
                await asyncio.to_thread(self._update_tree_sync, user_id, syllabus_id, tree, now)
            except Exception:
                pass
        return updated

    async def update_topic_manual_status(
        self,
        user_id: str,
        syllabus_id: str,
        topic_id: str,
        manual_status: ManualStatus,
    ) -> Syllabus | None:
        existing = await self.get(user_id, syllabus_id)
        if existing is None:
            return None
        updated_tree, found = _set_topic_manual_status_recursive(
            existing.tree, topic_id, manual_status
        )
        if not found:
            return None
        return await self.update_tree(user_id, syllabus_id, updated_tree)

    # ------- Coverage CRUD -------

    async def save_coverage(self, user_id: str, coverage: SyllabusCoverage) -> SyllabusCoverage:
        normalized = (
            coverage
            if coverage.user_id == user_id
            else coverage.model_copy(update={"user_id": user_id})
        )
        _mem_coverages[_cache_key(user_id, normalized.syllabus_id)] = _coverage_to_dict(normalized)
        if self._client is not None:
            try:
                await asyncio.to_thread(self._save_coverage_sync, user_id, normalized)
            except Exception:
                pass
        return normalized

    async def get_coverage(self, user_id: str, syllabus_id: str) -> SyllabusCoverage | None:
        key = _cache_key(user_id, syllabus_id)
        cached = _mem_coverages.get(key)
        if cached is not None:
            return SyllabusCoverage.model_validate(cached)
        if self._client is not None:
            try:
                snap = await asyncio.to_thread(self._get_coverage_sync, user_id, syllabus_id)
                c = _coverage_from_snapshot(snap) if snap and snap.exists else None
                if c is not None:
                    _mem_coverages[key] = _coverage_to_dict(c)
                return c
            except Exception:
                pass
        cached = _mem_coverages.get(key)
        return SyllabusCoverage.model_validate(cached) if cached is not None else None

    async def delete_coverage(self, user_id: str, syllabus_id: str) -> None:
        _mem_coverages.pop(_cache_key(user_id, syllabus_id), None)
        if self._client is not None:
            try:
                await asyncio.to_thread(self._delete_coverage_sync, user_id, syllabus_id)
            except Exception:
                pass

    # ------- Sync Internals -------

    def _syllabi_col(self, user_id: str) -> Any:
        return self._client.collection("users").document(user_id).collection("syllabi")

    def _coverage_col(self, user_id: str) -> Any:
        return self._client.collection("users").document(user_id).collection("syllabus_coverages")

    def _create_sync(self, syllabus: Syllabus) -> None:
        self._syllabi_col(syllabus.user_id).document(syllabus.id).set(_syllabus_to_dict(syllabus))

    def _get_sync(self, user_id: str, syllabus_id: str) -> DocumentSnapshot:
        return self._syllabi_col(user_id).document(syllabus_id).get()

    def _list_sync(self, user_id: str, limit: int) -> list[DocumentSnapshot]:
        from google.cloud.firestore_v1 import Query

        query = (
            self._syllabi_col(user_id)
            .order_by("created_at", direction=Query.DESCENDING)
            .limit(limit)
        )
        return list(query.stream())

    def _delete_sync(self, user_id: str, syllabus_id: str) -> None:
        self._syllabi_col(user_id).document(syllabus_id).delete()

    def _update_tree_sync(
        self,
        user_id: str,
        syllabus_id: str,
        tree: list[Topic],
        updated_at: datetime,
    ) -> None:
        self._syllabi_col(user_id).document(syllabus_id).update(
            {
                "tree": [t.model_dump() for t in tree],
                "updated_at": updated_at,
            }
        )

    def _save_coverage_sync(self, user_id: str, coverage: SyllabusCoverage) -> None:
        self._coverage_col(user_id).document(coverage.syllabus_id).set(_coverage_to_dict(coverage))

    def _get_coverage_sync(self, user_id: str, syllabus_id: str) -> DocumentSnapshot:
        return self._coverage_col(user_id).document(syllabus_id).get()

    def _delete_coverage_sync(self, user_id: str, syllabus_id: str) -> None:
        self._coverage_col(user_id).document(syllabus_id).delete()


# ------- Helper Functions -------


def _syllabus_to_dict(syllabus: Syllabus) -> dict[str, Any]:
    return {
        "id": syllabus.id,
        "user_id": syllabus.user_id,
        "name": syllabus.name,
        "raw_text": syllabus.raw_text,
        "tree": [t.model_dump() for t in syllabus.tree],
        "metadata": syllabus.metadata.model_dump(),
        "created_at": syllabus.created_at,
        "updated_at": syllabus.updated_at,
    }


def _syllabus_from_snapshot(snap: DocumentSnapshot) -> Syllabus:
    data = snap.to_dict() or {}
    return Syllabus(
        id=data["id"],
        user_id=data["user_id"],
        name=data["name"],
        raw_text=data.get("raw_text", ""),
        tree=[Topic.model_validate(t) for t in data.get("tree", [])],
        metadata=SyllabusMetadata.model_validate(data.get("metadata") or {}),
        created_at=data["created_at"],
        updated_at=data["updated_at"],
    )


def _coverage_to_dict(coverage: SyllabusCoverage) -> dict[str, Any]:
    return {
        "syllabus_id": coverage.syllabus_id,
        "user_id": coverage.user_id,
        "overall_score": coverage.overall_score,
        "previous_overall_score": coverage.previous_overall_score,
        "score_delta": coverage.score_delta,
        "corpus_fingerprint": coverage.corpus_fingerprint,
        "scoped_document_ids": list(coverage.scoped_document_ids),
        "is_stale": coverage.is_stale,
        "topics": {tid: c.model_dump() for tid, c in coverage.topics.items()},
        "computed_at": coverage.computed_at,
    }


def _coverage_from_snapshot(snap: DocumentSnapshot) -> SyllabusCoverage:
    data = snap.to_dict() or {}
    computed = data.get("computed_at") or data.get("updated_at") or datetime.now(UTC)
    return SyllabusCoverage(
        syllabus_id=data["syllabus_id"],
        user_id=data.get("user_id", ""),
        overall_score=float(data["overall_score"]),
        previous_overall_score=data.get("previous_overall_score"),
        score_delta=data.get("score_delta"),
        corpus_fingerprint=data.get("corpus_fingerprint", ""),
        scoped_document_ids=list(data.get("scoped_document_ids") or []),
        is_stale=bool(data.get("is_stale", False)),
        topics={tid: TopicCoverage.model_validate(c) for tid, c in data.get("topics", {}).items()},
        computed_at=computed,
    )
