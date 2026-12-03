from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.chat import router as chat_router
from app.api.collections import router as collections_router
from app.api.eval_runs import router as eval_runs_router
from app.api.health import router as health_router
from app.api.jobs import router as jobs_router
from app.api.providers import router as providers_router
from app.api.seed import router as seed_router
from app.api.test_sets import router as test_sets_router
from app.core.config import get_settings
from app.core.database import Base, engine
from app.core.logging import RequestIdMiddleware, configure_logging
from app.models import entities  # noqa: F401


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    """Application startup/shutdown lifecycle."""
    configure_logging()
    settings = get_settings()
    Path(settings.upload_dir).mkdir(parents=True, exist_ok=True)
    if settings.database_url.startswith("sqlite"):
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
    yield


def create_app() -> FastAPI:
    """Construct the FastAPI application."""
    settings = get_settings()

    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        lifespan=lifespan,
    )

    app.add_middleware(RequestIdMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(health_router, prefix="/api")
    app.include_router(providers_router, prefix="/api")
    app.include_router(collections_router, prefix="/api")
    app.include_router(chat_router, prefix="/api")
    app.include_router(test_sets_router, prefix="/api")
    app.include_router(eval_runs_router, prefix="/api")
    app.include_router(jobs_router, prefix="/api")
    app.include_router(seed_router, prefix="/api")
    return app


app = create_app()
