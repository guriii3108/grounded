import csv
import io
import uuid
from typing import Annotated, cast

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.models.entities import (
    Chunk,
    Collection,
    CollectionIndex,
    Document,
    Provider,
    TestCase,
    TestSet,
)
from app.providers.registry import adapter_from_model, resolve_model_ref
from app.schemas.evals import (
    TestCaseCreateRequest,
    TestCaseResponse,
    TestSetCreateRequest,
    TestSetGenerateRequest,
    TestSetImportRequest,
    TestSetResponse,
    TestSetSourceLiteral,
)
from app.services.evaluator import generate_qa_from_chunk

router = APIRouter(tags=["test-sets"])


def _to_case_response(tc: TestCase) -> TestCaseResponse:
    return TestCaseResponse(
        id=tc.id,
        question=tc.question,
        expected_answer=tc.expected_answer,
        source_chunk_id=tc.source_chunk_id,
        doc_name=tc.doc_name,
        page=tc.page,
        snippet=tc.snippet,
    )


def _to_test_set_response(ts: TestSet, collection_name: str) -> TestSetResponse:
    cases = sorted(ts.cases, key=lambda c: c.created_at)
    return TestSetResponse(
        id=ts.id,
        name=ts.name,
        collection_id=ts.collection_id,
        collection_name=collection_name,
        source=cast(TestSetSourceLiteral, ts.source),
        case_count=len(cases),
        created_at=ts.created_at,
        cases=[_to_case_response(c) for c in cases],
    )


async def _load_test_set(db: AsyncSession, test_set_id: str) -> tuple[TestSet, str]:
    stmt = (
        select(TestSet)
        .where(TestSet.id == test_set_id)
        .options(selectinload(TestSet.cases), selectinload(TestSet.collection))
    )
    ts = (await db.execute(stmt)).scalar_one_or_none()
    if ts is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Test set not found")
    col_name = ts.collection.name if ts.collection else ts.collection_id
    return ts, col_name


@router.get("/test-sets", response_model=list[TestSetResponse], response_model_by_alias=True)
async def list_test_sets(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[TestSetResponse]:
    """List all ground-truth benchmark test sets."""
    stmt = (
        select(TestSet)
        .options(selectinload(TestSet.cases), selectinload(TestSet.collection))
        .order_by(TestSet.created_at.desc())
    )
    rows = (await db.execute(stmt)).scalars().all()
    return [
        _to_test_set_response(ts, ts.collection.name if ts.collection else ts.collection_id)
        for ts in rows
    ]


@router.post(
    "/test-sets",
    response_model=TestSetResponse,
    response_model_by_alias=True,
    status_code=status.HTTP_201_CREATED,
)
async def create_test_set(
    payload: TestSetCreateRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> TestSetResponse:
    """Create a benchmark test set linked to a collection."""
    col = await db.get(Collection, payload.collection_id)
    if col is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Collection not found")

    ts_id = f"ts-{uuid.uuid4().hex[:12]}"
    ts = TestSet(
        id=ts_id,
        name=payload.name.strip(),
        collection_id=col.id,
        source=payload.source,
    )
    db.add(ts)
    for item in payload.cases:
        db.add(
            TestCase(
                id=f"tc-{uuid.uuid4().hex[:12]}",
                test_set_id=ts_id,
                question=item.question.strip(),
                expected_answer=item.expected_answer.strip(),
                source_chunk_id=item.source_chunk_id.strip(),
                doc_name=item.doc_name.strip(),
                page=item.page,
                snippet=item.snippet.strip(),
            )
        )
    await db.commit()
    loaded, col_name = await _load_test_set(db, ts_id)
    return _to_test_set_response(loaded, col_name)


@router.get(
    "/test-sets/{test_set_id}",
    response_model=TestSetResponse,
    response_model_by_alias=True,
)
async def get_test_set(
    test_set_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> TestSetResponse:
    """Fetch a single test set and all its cases."""
    ts, col_name = await _load_test_set(db, test_set_id)
    return _to_test_set_response(ts, col_name)


@router.delete("/test-sets/{test_set_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_test_set(
    test_set_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Response:
    """Delete a test set and its test cases."""
    ts = await db.get(TestSet, test_set_id)
    if ts is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Test set not found")
    await db.delete(ts)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/test-sets/{test_set_id}/cases",
    response_model=TestCaseResponse,
    response_model_by_alias=True,
    status_code=status.HTTP_201_CREATED,
)
async def add_test_case(
    test_set_id: str,
    payload: TestCaseCreateRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> TestCaseResponse:
    """Add a single ground-truth test case to a test set."""
    ts = await db.get(TestSet, test_set_id)
    if ts is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Test set not found")

    tc = TestCase(
        id=f"tc-{uuid.uuid4().hex[:12]}",
        test_set_id=ts.id,
        question=payload.question.strip(),
        expected_answer=payload.expected_answer.strip(),
        source_chunk_id=payload.source_chunk_id.strip(),
        doc_name=payload.doc_name.strip(),
        page=payload.page,
        snippet=payload.snippet.strip(),
    )
    db.add(tc)
    await db.commit()
    await db.refresh(tc)
    return _to_case_response(tc)


@router.delete(
    "/test-sets/{test_set_id}/cases/{case_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_test_case(
    test_set_id: str,
    case_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Response:
    """Remove a test case from a test set."""
    tc = await db.get(TestCase, case_id)
    if tc is None or tc.test_set_id != test_set_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Test case not found")
    await db.delete(tc)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/test-sets/{test_set_id}/import",
    response_model=list[TestCaseResponse],
    response_model_by_alias=True,
    status_code=status.HTTP_201_CREATED,
)
async def import_test_cases(
    test_set_id: str,
    payload: TestSetImportRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[TestCaseResponse]:
    """Bulk-import test cases from JSON or CSV content."""
    ts = await db.get(TestSet, test_set_id)
    if ts is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Test set not found")

    parsed_items: list[TestCaseCreateRequest] = list(payload.cases)
    if payload.format == "csv" and payload.csv_content.strip():
        reader = csv.DictReader(io.StringIO(payload.csv_content.strip()))
        for row in reader:
            q = (row.get("question") or "").strip()
            a = (row.get("expectedAnswer") or row.get("expected_answer") or "").strip()
            if not q or not a:
                continue
            page_raw = row.get("page") or "1"
            parsed_items.append(
                TestCaseCreateRequest(
                    question=q,
                    expected_answer=a,
                    source_chunk_id=(
                        row.get("sourceChunkId") or row.get("source_chunk_id") or ""
                    ).strip(),
                    doc_name=(row.get("docName") or row.get("doc_name") or "").strip(),
                    page=max(1, int(page_raw)) if str(page_raw).isdigit() else 1,
                    snippet=(row.get("snippet") or "").strip(),
                )
            )

    created: list[TestCase] = []
    for item in parsed_items:
        tc = TestCase(
            id=f"tc-{uuid.uuid4().hex[:12]}",
            test_set_id=ts.id,
            question=item.question.strip(),
            expected_answer=item.expected_answer.strip(),
            source_chunk_id=item.source_chunk_id.strip(),
            doc_name=item.doc_name.strip(),
            page=item.page,
            snippet=item.snippet.strip(),
        )
        db.add(tc)
        created.append(tc)

    await db.commit()
    for tc in created:
        await db.refresh(tc)
    return [_to_case_response(tc) for tc in created]


@router.post(
    "/test-sets/{test_set_id}/generate",
    response_model=list[TestCaseResponse],
    response_model_by_alias=True,
)
async def generate_synthetic_cases(
    test_set_id: str,
    payload: TestSetGenerateRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> list[TestCaseResponse]:
    """Sample collection chunks and generate synthetic Q/A candidates via an LLM."""
    ts = await db.get(TestSet, test_set_id)
    if ts is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Test set not found")

    idx_stmt = (
        select(CollectionIndex)
        .where(CollectionIndex.collection_id == ts.collection_id)
        .order_by(CollectionIndex.is_default.desc(), CollectionIndex.created_at.asc())
    )
    index = (await db.execute(idx_stmt)).scalars().first()
    if index is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Collection has no indexed chunks for synthetic QA generation.",
        )

    chunk_stmt = (
        select(Chunk, Document.name)
        .join(Document, Chunk.document_id == Document.id)
        .where(Chunk.index_id == index.id)
        .order_by(Chunk.created_at.asc())
    )
    all_chunks = (await db.execute(chunk_stmt)).all()
    if not all_chunks:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No chunks found in collection index.",
        )

    # Evenly sample across available chunks
    step = max(1, len(all_chunks) // payload.count)
    sampled = all_chunks[::step][: payload.count]

    providers = list((await db.execute(select(Provider))).scalars().all())
    provider, model_id = resolve_model_ref(providers, payload.model)
    adapter = adapter_from_model(provider, settings.encryption_key)

    responses: list[TestCaseResponse] = []
    for chunk, doc_name in sampled:
        cand = await generate_qa_from_chunk(
            adapter=adapter,
            model_id=model_id,
            chunk_id=chunk.id,
            doc_name=doc_name,
            page=chunk.page,
            chunk_text=chunk.text,
        )
        if payload.commit:
            tc = TestCase(
                id=f"tc-{uuid.uuid4().hex[:12]}",
                test_set_id=ts.id,
                question=cand.question,
                expected_answer=cand.expected_answer,
                source_chunk_id=cand.source_chunk_id,
                doc_name=cand.doc_name,
                page=cand.page,
                snippet=cand.snippet,
            )
            db.add(tc)
            await db.flush()
            responses.append(_to_case_response(tc))
        else:
            responses.append(
                TestCaseResponse(
                    id=f"cand-{uuid.uuid4().hex[:8]}",
                    question=cand.question,
                    expected_answer=cand.expected_answer,
                    source_chunk_id=cand.source_chunk_id,
                    doc_name=cand.doc_name,
                    page=cand.page,
                    snippet=cand.snippet,
                )
            )

    if payload.commit:
        await db.commit()

    return responses
