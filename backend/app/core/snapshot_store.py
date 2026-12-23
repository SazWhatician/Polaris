"""Shared durable JSON snapshot persistence (local disk + private Supabase Storage)."""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path
from typing import Any

from app.core.config import get_settings
from app.core.logging import get_logger
from app.core.supabase import get_supabase_client

log = get_logger(__name__)

_locks: dict[str, threading.RLock] = {}
_locks_guard = threading.Lock()


def get_lock(name: str) -> threading.RLock:
    with _locks_guard:
        lock = _locks.get(name)
        if lock is None:
            lock = threading.RLock()
            _locks[name] = lock
        return lock


def is_persistence_enabled() -> bool:
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return False
    return get_settings().app_env != "test"


def disk_path(filename: str) -> Path | None:
    if not is_persistence_enabled():
        return None
    settings = get_settings()
    base = (
        Path(settings.storage_dir)
        if settings.storage_dir
        else Path(__file__).resolve().parents[2] / "storage"
    )
    try:
        base.mkdir(parents=True, exist_ok=True)
        return base / filename
    except OSError:
        return None


def supabase_bucket() -> Any:
    if not is_persistence_enabled():
        return None
    sb = get_supabase_client()
    if sb is None:
        return None
    try:
        return sb.storage.from_(get_settings().supabase_storage_bucket)
    except Exception:
        return None


def is_not_found_error(exc: Exception) -> bool:
    if isinstance(exc, FileNotFoundError):
        return True
    status_code = getattr(exc, "status_code", None) or getattr(exc, "statusCode", None)
    if str(status_code) == "404":
        return True
    msg = str(exc).lower()
    return any(
        needle in msg
        for needle in ("not found", "nosuchkey", "object not found", "does not exist", "404")
    )


def read_snapshot_sync(
    *,
    remote_path: str,
    local_path: Path | None,
    bucket: Any = None,
    log_key: str = "snapshot_store",
) -> tuple[Any | None, bool]:
    """Read JSON snapshot from Supabase Storage (preferred) or local disk.

    Returns ``(payload, remote_ok)`` where ``remote_ok`` is False only when a
    configured remote bucket raised a transient (non-404) error, preventing
    callers from blindly overwriting remote data with a partial local state.
    """
    remote_ok = True
    if bucket is not None:
        try:
            raw_bytes = bucket.download(remote_path)
            if isinstance(raw_bytes, (bytes, bytearray)) and raw_bytes:
                return json.loads(raw_bytes.decode("utf-8")), True
            return None, True
        except Exception as exc:
            if not is_not_found_error(exc):
                remote_ok = False
                log.warning(f"{log_key}.remote_load_failed", path=remote_path, error=str(exc))

    if local_path is not None and local_path.is_file():
        try:
            return json.loads(local_path.read_text(encoding="utf-8")), remote_ok
        except Exception as exc:
            log.warning(f"{log_key}.disk_load_failed", path=str(local_path), error=str(exc))
    return None, remote_ok


def write_snapshot_sync(
    *,
    remote_path: str,
    local_path: Path | None,
    payload: Any,
    bucket: Any = None,
    allow_remote: bool = True,
    log_key: str = "snapshot_store",
) -> bool:
    """Persist JSON snapshot atomically to local disk and (when safe) Supabase Storage."""
    serialized = json.dumps(payload)

    if local_path is not None:
        try:
            local_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = local_path.with_suffix(local_path.suffix + ".tmp")
            tmp.write_text(serialized, encoding="utf-8")
            tmp.replace(local_path)
        except Exception as exc:
            log.warning(f"{log_key}.disk_save_failed", path=str(local_path), error=str(exc))

    if bucket is None:
        return True
    if not allow_remote:
        log.warning(f"{log_key}.remote_save_skipped_unloaded", path=remote_path)
        return False

    try:
        bucket.upload(
            remote_path,
            serialized.encode("utf-8"),
            file_options={"content-type": "application/json", "upsert": "true"},
        )
        return True
    except Exception as exc:
        log.warning(f"{log_key}.remote_save_failed", path=remote_path, error=str(exc))
        return False
