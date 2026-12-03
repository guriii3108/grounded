import uuid
from pathlib import Path
from typing import Annotated, cast

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    HTTPException,
    Response,
    UploadFile,
    status,
)
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.models.entities import BackgroundJob, Collection, CollectionIndex, Document
from app.schemas.collections import (
    CollectionCreateRequest,
    CollectionIndexCreateRequest,
    CollectionIndexResponse,
    CollectionResponse,
    CollectionUpdateRequest,
    DocumentResponse,
    DocumentStatusLiteral,
    DocumentTypeLiteral,
    DocumentUrlCreateRequest,
)
from app.workers.ingest_task import refresh_collection_counts
from app.workers.worker import enqueue_ingestion

router = APIRouter(tags=["collections"])

ALLOWED_EXTENSIONS: dict[str, DocumentTypeLiteral] = {
    "pdf": "pdf",
    "docx": "docx",
    "md": "md",
    "markdown": "md",
    "txt": "txt",
}


def _to_doc_response(doc: Document) -> DocumentResponse:
    return DocumentResponse(
        id=doc.id,
        name=doc.name,
        type=cast(DocumentTypeLiteral, doc.type),
        size_bytes=doc.size_bytes,
        pages=doc.pages,
        chunks_count=doc.chunks_count,
        status=cast(DocumentStatusLiteral, doc.status),
        progress_percent=doc.progress_percent,
        error_message=doc.error_message,
        added_at=doc.added_at,
    )


def _to_index_response(idx: CollectionIndex) -> CollectionIndexResponse:
    return CollectionIndexResponse(
        id=idx.id,
        name=idx.name,
        chunk_size=idx.chunk_size,
        chunk_overlap=idx.chunk_overlap,
        embedding_model=idx.embedding_model,
        dimension=idx.dimension,
        doc_count=idx.doc_count,
        chunk_count=idx.chunk_count,
        is_default=idx.is_default,
        created_at=idx.created_at,
    )


def _to_collection_response(col: Collection) -> CollectionResponse:
    indexes = sorted(col.indexes, key=lambda i: (not i.is_default, i.created_at))
    docs = sorted(col.documents, key=lambda d: d.added_at, reverse=True)
    return CollectionResponse(
        id=col.id,
        name=col.name,
        description=col.description,
        documents_count=col.documents_count,
        chunks_count=col.chunks_count,
        last_indexed_at=col.last_indexed_at,
        active_embedding_model=col.active_embedding_model,
        indexes=[_to_index_response(i) for i in indexes],
        documents=[_to_doc_response(d) for d in docs],
    )


async def _get_collection_full(db: AsyncSession, collection_id: str) -> Collection:
    stmt = (
        select(Collection)
        .where(Collection.id == collection_id)
        .options(selectinload(Collection.indexes), selectinload(Collection.documents))
    )
    col = (await db.execute(stmt)).scalar_one_or_none()
    if col is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Collection not found")
    return col


@router.get("/collections", response_model=list[CollectionResponse], response_model_by_alias=True)
async def list_collections(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[CollectionResponse]:
    """List all document collections with their indexes and documents."""
    stmt = (
        select(Collection)
        .options(selectinload(Collection.indexes), selectinload(Collection.documents))
        .order_by(Collection.created_at.desc())
    )
    rows = (await db.execute(stmt)).scalars().all()
    return [_to_collection_response(row) for row in rows]


@router.post(
    "/collections",
    response_model=CollectionResponse,
    response_model_by_alias=True,
    status_code=status.HTTP_201_CREATED,
)
async def create_collection(
    payload: CollectionCreateRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CollectionResponse:
    """Create a new collection and bind its initial immutable index."""
    if payload.chunk_overlap >= payload.chunk_size:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="chunkOverlap must be smaller than chunkSize.",
        )

    col_id = f"col-{uuid.uuid4().hex[:12]}"
    col = Collection(
        id=col_id,
        name=payload.name.strip(),
        description=payload.description.strip(),
        active_embedding_model=payload.embedding_model.strip(),
        documents_count=0,
        chunks_count=0,
    )
    default_index = CollectionIndex(
        id=f"idx-{uuid.uuid4().hex[:12]}",
        collection_id=col_id,
        name=f"Default {payload.chunk_size}/{payload.chunk_overlap}",
        chunk_size=payload.chunk_size,
        chunk_overlap=payload.chunk_overlap,
        embedding_model=payload.embedding_model.strip(),
        dimension=1536,
        is_default=True,
    )
    db.add(col)
    db.add(default_index)
    await db.commit()

    full = await _get_collection_full(db, col_id)
    return _to_collection_response(full)


@router.get(
    "/collections/{collection_id}",
    response_model=CollectionResponse,
    response_model_by_alias=True,
)
async def get_collection(
    collection_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CollectionResponse:
    """Fetch a single collection with its indexes and documents."""
    col = await _get_collection_full(db, collection_id)
    return _to_collection_response(col)


@router.patch(
    "/collections/{collection_id}",
    response_model=CollectionResponse,
    response_model_by_alias=True,
)
async def update_collection(
    collection_id: str,
    payload: CollectionUpdateRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CollectionResponse:
    """Update collection name or description."""
    col = await _get_collection_full(db, collection_id)
    if payload.name is not None:
        col.name = payload.name.strip()
    if payload.description is not None:
        col.description = payload.description.strip()
    await db.commit()
    updated = await _get_collection_full(db, collection_id)
    return _to_collection_response(updated)


@router.delete("/collections/{collection_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_collection(
    collection_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Response:
    """Delete a collection, cascading all documents, indexes, chunks, and files."""
    col = await _get_collection_full(db, collection_id)
    for doc in col.documents:
        if doc.storage_path:
            Path(doc.storage_path).unlink(missing_ok=True)
    await db.delete(col)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/collections/{collection_id}/indexes",
    response_model=CollectionIndexResponse,
    response_model_by_alias=True,
    status_code=status.HTTP_201_CREATED,
)
async def create_collection_index(
    collection_id: str,
    payload: CollectionIndexCreateRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CollectionIndexResponse:
    """Create a new immutable index version on an existing collection."""
    if payload.chunk_overlap >= payload.chunk_size:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="chunkOverlap must be smaller than chunkSize.",
        )

    col = await _get_collection_full(db, collection_id)
    if payload.set_as_default:
        for existing in col.indexes:
            existing.is_default = False
        col.active_embedding_model = payload.embedding_model.strip()

    new_index = CollectionIndex(
        id=f"idx-{uuid.uuid4().hex[:12]}",
        collection_id=col.id,
        name=payload.name.strip(),
        chunk_size=payload.chunk_size,
        chunk_overlap=payload.chunk_overlap,
        embedding_model=payload.embedding_model.strip(),
        dimension=1536,
        is_default=payload.set_as_default,
    )
    db.add(new_index)
    await db.commit()
    await db.refresh(new_index)
    return _to_index_response(new_index)


@router.post(
    "/collections/{collection_id}/documents",
    response_model=DocumentResponse,
    response_model_by_alias=True,
    status_code=status.HTTP_201_CREATED,
)
async def upload_document(
    collection_id: str,
    background_tasks: BackgroundTasks,
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    file: Annotated[UploadFile, File(...)],
) -> DocumentResponse:
    """Upload a document file and enqueue asynchronous ingestion."""
    col = await db.get(Collection, collection_id)
    if col is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Collection not found")

    safe_name = Path(file.filename or "document.txt").name
    ext = Path(safe_name).suffix.lower().lstrip(".")
    doc_type = ALLOWED_EXTENSIONS.get(ext)
    if doc_type is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file extension '.{ext}'. Allowed: pdf, docx, md, txt.",
        )

    raw_bytes = await file.read()
    doc_id = f"doc-{uuid.uuid4().hex[:12]}"
    dest_dir = Path(settings.upload_dir) / collection_id
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest_path = dest_dir / f"{doc_id}_{safe_name}"
    dest_path.write_bytes(raw_bytes)

    doc = Document(
        id=doc_id,
        collection_id=collection_id,
        name=safe_name,
        type=doc_type,
        size_bytes=len(raw_bytes),
        pages=1,
        chunks_count=0,
        status="queued",
        progress_percent=0,
        storage_path=str(dest_path),
    )
    job = BackgroundJob(
        id=f"job-ingest-{doc_id}",
        type="ingestion",
        title=f"Ingesting {safe_name}",
        target=collection_id,
        progress=10,
        status="running",
    )
    db.add(doc)
    db.add(job)
    await db.flush()
    await refresh_collection_counts(db, collection_id)
    await db.commit()
    await db.refresh(doc)

    await enqueue_ingestion(
        document_id=doc.id,
        job_id=job.id,
        background_tasks=background_tasks,
        settings=settings,
    )
    return _to_doc_response(doc)


@router.post(
    "/collections/{collection_id}/documents/url",
    response_model=DocumentResponse,
    response_model_by_alias=True,
    status_code=status.HTTP_201_CREATED,
)
async def add_url_document(
    collection_id: str,
    payload: DocumentUrlCreateRequest,
    background_tasks: BackgroundTasks,
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> DocumentResponse:
    """Register a web URL document and enqueue asynchronous ingestion."""
    col = await db.get(Collection, collection_id)
    if col is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Collection not found")

    url = payload.url.strip()
    if not url.startswith(("http://", "https://")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="URL must start with http:// or https://",
        )

    doc_id = f"doc-{uuid.uuid4().hex[:12]}"
    display_name = (payload.name or url).strip()
    doc = Document(
        id=doc_id,
        collection_id=collection_id,
        name=display_name,
        type="url",
        size_bytes=0,
        pages=1,
        chunks_count=0,
        status="queued",
        progress_percent=0,
        source_url=url,
    )
    job = BackgroundJob(
        id=f"job-ingest-{doc_id}",
        type="ingestion",
        title=f"Ingesting {display_name}",
        target=collection_id,
        progress=10,
        status="running",
    )
    db.add(doc)
    db.add(job)
    await db.flush()
    await refresh_collection_counts(db, collection_id)
    await db.commit()
    await db.refresh(doc)

    await enqueue_ingestion(
        document_id=doc.id,
        job_id=job.id,
        background_tasks=background_tasks,
        settings=settings,
    )
    return _to_doc_response(doc)


@router.post(
    "/collections/{collection_id}/documents/{document_id}/retry",
    response_model=DocumentResponse,
    response_model_by_alias=True,
)
async def retry_document_ingestion(
    collection_id: str,
    document_id: str,
    background_tasks: BackgroundTasks,
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> DocumentResponse:
    """Reset a failed document and re-enqueue ingestion."""
    doc = await db.get(Document, document_id)
    if doc is None or doc.collection_id != collection_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")

    doc.status = "queued"
    doc.progress_percent = 0
    doc.error_message = None

    job_id = f"job-ingest-{doc.id}"
    job = await db.get(BackgroundJob, job_id)
    if job is None:
        job = BackgroundJob(
            id=job_id,
            type="ingestion",
            title=f"Retrying {doc.name}",
            target=collection_id,
            progress=10,
            status="running",
        )
        db.add(job)
    else:
        job.status = "running"
        job.progress = 10

    await db.commit()
    await db.refresh(doc)

    await enqueue_ingestion(
        document_id=doc.id,
        job_id=job.id,
        background_tasks=background_tasks,
        settings=settings,
    )
    return _to_doc_response(doc)


@router.delete(
    "/collections/{collection_id}/documents/{document_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_document(
    collection_id: str,
    document_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Response:
    """Delete a single document and its vector chunks, refreshing collection counts."""
    doc = await db.get(Document, document_id)
    if doc is None or doc.collection_id != collection_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")

    if doc.storage_path:
        Path(doc.storage_path).unlink(missing_ok=True)
    await db.delete(doc)
    await db.flush()
    await refresh_collection_counts(db, collection_id)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
