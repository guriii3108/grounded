import logging
from typing import Any

from arq import create_pool
from arq.connections import RedisSettings
from fastapi import BackgroundTasks

from app.core.config import Settings, get_settings
from app.core.database import AsyncSessionLocal
from app.workers.eval_task import eval_run_task, run_eval_job
from app.workers.ingest_task import ingest_document_task, run_ingestion_job

logger = logging.getLogger(__name__)


async def startup(ctx: dict[str, Any]) -> None:
    """Worker startup hook."""
    ctx["settings"] = get_settings()


async def shutdown(ctx: dict[str, Any]) -> None:
    """Worker shutdown hook."""
    ctx.clear()


async def ping_worker(ctx: dict[str, Any]) -> str:
    """Smoke-test task for worker readiness."""
    return "pong"


async def _run_local_ingestion(document_id: str, job_id: str | None, settings: Settings) -> None:
    async with AsyncSessionLocal() as db:
        await run_ingestion_job(db, document_id=document_id, job_id=job_id, settings=settings)


async def _run_local_eval(eval_run_id: str, job_id: str | None, settings: Settings) -> None:
    async with AsyncSessionLocal() as db:
        await run_eval_job(db, eval_run_id=eval_run_id, job_id=job_id, settings=settings)


async def enqueue_ingestion(
    document_id: str,
    job_id: str | None,
    background_tasks: BackgroundTasks,
    settings: Settings,
) -> None:
    """Enqueue ingestion on Redis/arq; fall back to FastAPI BackgroundTasks if Redis is offline."""
    try:
        pool = await create_pool(RedisSettings.from_dsn(settings.redis_url))
        try:
            await pool.enqueue_job("ingest_document_task", document_id, job_id)
            return
        finally:
            await pool.aclose()
    except Exception as exc:
        logger.info("Redis unavailable (%s); running ingestion via local BackgroundTasks.", exc)
        background_tasks.add_task(_run_local_ingestion, document_id, job_id, settings)


async def enqueue_eval_run(
    eval_run_id: str,
    job_id: str | None,
    background_tasks: BackgroundTasks,
    settings: Settings,
) -> None:
    """Enqueue eval run on Redis/arq; fall back to FastAPI BackgroundTasks if Redis is offline."""
    try:
        pool = await create_pool(RedisSettings.from_dsn(settings.redis_url))
        try:
            await pool.enqueue_job("eval_run_task", eval_run_id, job_id)
            return
        finally:
            await pool.aclose()
    except Exception as exc:
        logger.info("Redis unavailable (%s); running eval via local BackgroundTasks.", exc)
        background_tasks.add_task(_run_local_eval, eval_run_id, job_id, settings)


class WorkerSettings:
    functions = [ping_worker, ingest_document_task, eval_run_task]
    on_startup = startup
    on_shutdown = shutdown
    redis_settings = RedisSettings.from_dsn(get_settings().redis_url)
