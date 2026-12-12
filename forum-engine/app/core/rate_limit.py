import time
from uuid import uuid4

from fastapi import Request

from app.core.errors import AppError


def rate_limit(bucket: str, max_requests: int, window_seconds: int):
    async def dependency(request: Request):
        redis = request.app.state.redis
        user_id = getattr(request.state, "user_id", None)
        client_host = request.client.host if request.client else "unknown"
        identity = f"u:{user_id}" if user_id else f"ip:{client_host}"
        key = f"rl:{bucket}:{identity}"

        now = time.time()
        window_start = now - window_seconds
        member = f"{now}:{uuid4().hex[:8]}"

        async with redis.pipeline(transaction=True) as pipe:
            pipe.zremrangebyscore(key, 0, window_start)
            pipe.zcard(key)
            pipe.zadd(key, {member: now})
            pipe.expire(key, window_seconds + 1)
            _, current_count, _, _ = await pipe.execute()

        if current_count >= max_requests:
            raise AppError(
                "RATE_LIMITED",
                f"Too many requests. Retry after {window_seconds}s.",
                429,
            )

    return dependency
