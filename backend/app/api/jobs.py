from typing import Annotated, cast

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.entities import BackgroundJob
from app.schemas.collections import BackgroundJobResponse, JobStatusLiteral, JobTypeLiteral

router = APIRouter(tags=["jobs"])


@router.get("/jobs", response_model=list[BackgroundJobResponse], response_model_by_alias=True)
async def list_jobs(
    db: Annotated[AsyncSession, Depends(get_db)],
    include_completed: Annotated[bool, Query()] = False,
) -> list[BackgroundJobResponse]:
    """Return active background jobs (or recent jobs when include_completed=true)."""
    stmt = select(BackgroundJob).order_by(BackgroundJob.started_at.desc())
    if not include_completed:
        stmt = stmt.where(BackgroundJob.status == "running")
    rows = (await db.execute(stmt)).scalars().all()
    return [
        BackgroundJobResponse(
            id=row.id,
            type=cast(JobTypeLiteral, row.type),
            title=row.title,
            target=row.target,
            progress=row.progress,
            status=cast(JobStatusLiteral, row.status),
            started_at=row.started_at,
        )
        for row in rows
    ]
