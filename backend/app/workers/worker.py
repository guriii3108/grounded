from typing import Any

from arq.connections import RedisSettings

from app.core.config import get_settings


async def startup(ctx: dict[str, Any]) -> None:
    """Worker startup hook."""
    ctx["settings"] = get_settings()


async def shutdown(ctx: dict[str, Any]) -> None:
    """Worker shutdown hook."""
    ctx.clear()


async def ping_worker(ctx: dict[str, Any]) -> str:
    """Smoke-test task for worker readiness."""
    return "pong"


class WorkerSettings:
    functions = [ping_worker]
    on_startup = startup
    on_shutdown = shutdown
    redis_settings = RedisSettings.from_dsn(get_settings().redis_url)
