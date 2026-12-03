import logging
from typing import Annotated, Literal

import redis.asyncio as aioredis
from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.schemas.health import HealthResponse

logger = logging.getLogger(__name__)
router = APIRouter(tags=["health"])


async def check_redis(redis_url: str) -> Literal["ok", "error"]:
    """Ping Redis with a short timeout to verify queue connectivity."""
    client: aioredis.Redis = aioredis.Redis.from_url(
        redis_url, socket_connect_timeout=1.0, socket_timeout=1.0
    )
    try:
        pong = await client.ping()
        return "ok" if pong else "error"
    except Exception as exc:
        logger.warning("Redis health check failed: %s", exc)
        return "error"
    finally:
        await client.aclose()


@router.get("/health", response_model=HealthResponse)
async def health_check(
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> HealthResponse:
    """Verify API, database, and Redis connectivity."""
    db_status: Literal["ok", "error"] = "error"
    try:
        await db.execute(text("SELECT 1"))
        db_status = "ok"
    except Exception as exc:
        logger.warning("Database health check failed: %s", exc)

    redis_status = await check_redis(settings.redis_url)
    overall: Literal["ok", "degraded"] = (
        "ok" if db_status == "ok" and redis_status == "ok" else "degraded"
    )

    return HealthResponse(
        status=overall,
        version=settings.app_version,
        database=db_status,
        redis=redis_status,
    )
