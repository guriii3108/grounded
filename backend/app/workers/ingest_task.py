import logging
import traceback
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.database import AsyncSessionLocal
from app.models.entities import (
    BackgroundJob,
    Chunk,
    Collection,
    CollectionIndex,
    Document,
    Provider,
)
from app.providers.registry import adapter_from_model, resolve_model_ref
from app.services.chunker import chunk_document
from app.services.parser import parse_bytes, parse_url

logger = logging.getLogger(__name__)
EMBED_BATCH_SIZE = 32


async def refresh_collection_counts(db: AsyncSession, collection_id: str) -> None:
    """Recompute document and chunk counts for a collection and all its indexes."""
    collection = await db.get(Collection, collection_id)
    if collection is None:
        return

    doc_count = (
        await db.execute(
            select(func.count(Document.id)).where(Document.collection_id == collection_id)
        )
    ).scalar_one()

    indexes = (
        (
            await db.execute(
                select(CollectionIndex).where(CollectionIndex.collection_id == collection_id)
            )
        )
        .scalars()
        .all()
    )

    total_chunks = 0
    for idx in indexes:
        idx_chunks = (
            await db.execute(select(func.count(Chunk.id)).where(Chunk.index_id == idx.id))
        ).scalar_one()
        idx_docs = (
            await db.execute(
                select(func.count(func.distinct(Chunk.document_id))).where(Chunk.index_id == idx.id)
            )
        ).scalar_one()
        idx.chunk_count = int(idx_chunks or 0)
        idx.doc_count = int(idx_docs or 0)
        if idx.is_default:
            total_chunks = idx.chunk_count

    if total_chunks == 0 and indexes:
        total_chunks = max(idx.chunk_count for idx in indexes)

    collection.documents_count = int(doc_count or 0)
    collection.chunks_count = total_chunks
    collection.last_indexed_at = datetime.now(UTC)


async def run_ingestion_job(
    db: AsyncSession,
    document_id: str,
    job_id: str | None = None,
    settings: Settings | None = None,
) -> None:
    """Parse, chunk, embed, and store chunks for a single document."""
    cfg = settings or get_settings()

    doc = await db.get(Document, document_id)
    if doc is None:
        logger.warning("Ingestion skipped; document %s not found.", document_id)
        return

    collection = await db.get(Collection, doc.collection_id)
    if collection is None:
        logger.warning("Ingestion skipped; collection %s not found.", doc.collection_id)
        return

    index_stmt = (
        select(CollectionIndex)
        .where(CollectionIndex.collection_id == collection.id)
        .order_by(CollectionIndex.is_default.desc(), CollectionIndex.created_at.asc())
    )
    index = (await db.execute(index_stmt)).scalars().first()
    if index is None:
        index = CollectionIndex(
            id=f"idx-{uuid.uuid4().hex[:12]}",
            collection_id=collection.id,
            name="Default Hybrid 512/64",
            chunk_size=512,
            chunk_overlap=64,
            embedding_model=collection.active_embedding_model,
            dimension=1536,
            is_default=True,
        )
        db.add(index)
        await db.flush()

    job = await db.get(BackgroundJob, job_id) if job_id else None

    try:
        doc.status = "processing"
        doc.progress_percent = 15
        doc.error_message = None
        if job is not None:
            job.status = "running"
            job.progress = 20
        await db.commit()

        # 1. Parse source file or URL
        if doc.type == "url":
            if not doc.source_url:
                raise ValueError("URL document is missing source_url.")
            parsed = await parse_url(doc.source_url)
        else:
            if not doc.storage_path:
                raise ValueError("Uploaded document is missing storage_path.")
            file_path = Path(doc.storage_path)
            if not file_path.exists():
                raise FileNotFoundError(f"Stored upload not found: {file_path}")
            parsed = parse_bytes(file_path.read_bytes(), doc.type, filename=doc.name)

        doc.pages = parsed.total_pages
        doc.progress_percent = 40
        if job is not None:
            job.progress = 40
        await db.commit()

        # 2. Chunk document
        text_chunks = chunk_document(
            parsed,
            chunk_size=index.chunk_size,
            chunk_overlap=index.chunk_overlap,
        )
        if not text_chunks:
            raise ValueError("Document yielded zero text chunks after parsing.")

        doc.progress_percent = 60
        if job is not None:
            job.progress = 60
        await db.commit()

        # 3. Embed chunks via configured provider
        providers = list((await db.execute(select(Provider))).scalars().all())
        provider, model_id = resolve_model_ref(providers, index.embedding_model)
        adapter = adapter_from_model(provider, cfg.encryption_key)

        embeddings: list[list[float]] = []
        texts = [c.text for c in text_chunks]
        for start in range(0, len(texts), EMBED_BATCH_SIZE):
            batch = texts[start : start + EMBED_BATCH_SIZE]
            batch_vecs = await adapter.embed(batch, model=model_id)
            if len(batch_vecs) != len(batch):
                raise RuntimeError(
                    f"Embedding count mismatch: sent {len(batch)}, got {len(batch_vecs)}."
                )
            embeddings.extend(batch_vecs)

        dim = len(embeddings[0])
        if index.chunk_count == 0:
            index.dimension = dim
        elif dim != index.dimension:
            raise ValueError(
                f"Embedding dimension mismatch for index '{index.name}': "
                f"expected {index.dimension}, got {dim}."
            )

        # 4. Replace previous chunks for idempotent retries
        await db.execute(
            delete(Chunk).where(Chunk.index_id == index.id, Chunk.document_id == doc.id)
        )

        is_postgres = (
            db.bind is not None and db.bind.dialect.name == "postgresql"
        )
        for chunk_item, vec in zip(text_chunks, embeddings, strict=True):
            db.add(
                Chunk(
                    id=f"chk-{uuid.uuid4().hex[:12]}",
                    index_id=index.id,
                    document_id=doc.id,
                    page=chunk_item.page,
                    chunk_index=chunk_item.chunk_index,
                    text=chunk_item.text,
                    metadata_json={
                        "doc_name": doc.name,
                        "page": chunk_item.page,
                        "chunk_index": chunk_item.chunk_index,
                    },
                    embedding=vec,
                    tsv=None if is_postgres else chunk_item.text.lower(),
                )
            )
        await db.flush()

        if is_postgres:
            await db.execute(
                update(Chunk)
                .where(Chunk.index_id == index.id, Chunk.document_id == doc.id)
                .values(tsv=func.to_tsvector("english", Chunk.text))
            )

        doc.chunks_count = len(text_chunks)
        doc.status = "ready"
        doc.progress_percent = 100
        await refresh_collection_counts(db, collection.id)

        if job is not None:
            job.status = "completed"
            job.progress = 100

        await db.commit()
    except Exception as exc:
        await db.rollback()
        err_trace = traceback.format_exc(limit=4)
        logger.exception("Document ingestion failed for %s: %s", document_id, exc)

        failed_doc = await db.get(Document, document_id)
        if failed_doc is not None:
            failed_doc.status = "failed"
            failed_doc.progress_percent = 0
            failed_doc.error_message = f"{exc}\n\n{err_trace}"
        if job_id:
            failed_job = await db.get(BackgroundJob, job_id)
            if failed_job is not None:
                failed_job.status = "failed"
        await db.commit()


async def ingest_document_task(
    ctx: dict[str, Any],
    document_id: str,
    job_id: str | None = None,
) -> None:
    """arq entrypoint for background document ingestion."""
    settings: Settings = ctx.get("settings") or get_settings()
    async with AsyncSessionLocal() as db:
        await run_ingestion_job(db, document_id=document_id, job_id=job_id, settings=settings)
