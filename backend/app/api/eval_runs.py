import uuid
from typing import Annotated, Any, cast

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.models.entities import (
    BackgroundJob,
    Collection,
    EvalResult,
    EvalRun,
    PipelineConfig,
    TestSet,
)
from app.schemas.chat import (
    PipelineConfigResponse,
    RetrievalModeLiteral,
    RetrievalTypeLiteral,
    RetrievedChunkSchema,
)
from app.schemas.evals import (
    AggregateDeltas,
    CompareResponse,
    ConfigDiffItem,
    EvalResultResponse,
    EvalRunCreateRequest,
    EvalRunResponse,
    EvalRunStatusLiteral,
    PairedComparisonRow,
)
from app.services.evaluator import compute_diagnostic_insight
from app.workers.worker import enqueue_eval_run

router = APIRouter(tags=["eval-runs"])

DIFF_CONFIG_KEYS = [
    "chat_model",
    "retrieval_mode",
    "top_k",
    "chunk_size",
    "chunk_overlap",
    "embedding_model",
    "score_threshold",
    "temperature",
    "system_prompt_template",
]


def _to_chunk_schemas(raw_chunks: list[dict[str, Any]]) -> list[RetrievedChunkSchema]:
    return [
        RetrievedChunkSchema(
            id=str(c.get("id") or ""),
            doc_name=str(c.get("docName") or c.get("doc_name") or ""),
            page=int(c.get("page") or 1),
            text=str(c.get("text") or ""),
            score=float(c.get("score") or 0.0),
            retrieval_type=cast(
                RetrievalTypeLiteral,
                c.get("retrievalType") or c.get("retrieval_type") or "hybrid",
            ),
            is_ground_truth=c.get("isGroundTruth"),
            is_cited=c.get("isCited"),
        )
        for c in raw_chunks
    ]


def _to_eval_result_response(res: EvalResult) -> EvalResultResponse:
    return EvalResultResponse(
        id=res.id,
        question_id=res.question_id,
        question=res.question,
        expected_answer=res.expected_answer,
        retrieved_hit=res.retrieved_hit,
        faithfulness=res.faithfulness,
        relevance=res.relevance,
        latency_ms=res.latency_ms,
        generated_answer=res.generated_answer,
        citations=list(res.citations or []),
        retrieved_chunks=_to_chunk_schemas(res.retrieved_chunks or []),
        judge_reasoning=res.judge_reasoning,
    )


def _to_eval_run_response(run: EvalRun) -> EvalRunResponse:
    snap = run.config_snapshot
    cfg_schema = PipelineConfigResponse(
        id=str(snap.get("id") or run.config_id),
        name=str(snap.get("name") or "Pipeline Config"),
        chunk_size=int(snap.get("chunk_size") or 512),
        chunk_overlap=int(snap.get("chunk_overlap") or 64),
        embedding_model=str(snap.get("embedding_model") or ""),
        retrieval_mode=cast(RetrievalModeLiteral, snap.get("retrieval_mode") or "hybrid"),
        top_k=int(snap.get("top_k") or 5),
        score_threshold=float(snap.get("score_threshold") or 0.0),
        chat_model=str(snap.get("chat_model") or ""),
        temperature=float(snap.get("temperature") or 0.1),
        system_prompt_template=str(snap.get("system_prompt_template") or "Grounded-Strict-v1"),
        is_locked=True,
    )
    results = [_to_eval_result_response(r) for r in run.results]
    insight = (
        compute_diagnostic_insight([(r.retrieved_hit, r.faithfulness) for r in run.results])
        if run.results
        else None
    )
    return EvalRunResponse(
        id=run.id,
        name=run.name,
        collection_id=run.collection_id,
        collection_name=run.collection.name if run.collection else run.collection_id,
        test_set_id=run.test_set_id,
        test_set_name=run.test_set.name if run.test_set else run.test_set_id,
        config=cfg_schema,
        judge_model=run.judge_model,
        status=cast(EvalRunStatusLiteral, run.status),
        progress_percent=run.progress_percent,
        recall_at_k=run.recall_at_k,
        mrr=run.mrr,
        faithfulness=run.faithfulness,
        answer_relevance=run.answer_relevance,
        p95_latency_ms=run.p95_latency_ms,
        token_cost_usd=run.token_cost_usd,
        started_at=run.started_at,
        completed_at=run.completed_at,
        results=results,
        diagnostic_insight=insight,
    )


async def _load_eval_run(db: AsyncSession, run_id: str) -> EvalRun:
    stmt = (
        select(EvalRun)
        .where(EvalRun.id == run_id)
        .options(
            selectinload(EvalRun.results),
            selectinload(EvalRun.collection),
            selectinload(EvalRun.test_set),
        )
    )
    run = (await db.execute(stmt)).scalar_one_or_none()
    if run is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Eval run not found")
    return run


@router.get("/eval-runs", response_model=list[EvalRunResponse], response_model_by_alias=True)
async def list_eval_runs(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[EvalRunResponse]:
    """List evaluation runs ordered newest-first."""
    stmt = (
        select(EvalRun)
        .options(
            selectinload(EvalRun.results),
            selectinload(EvalRun.collection),
            selectinload(EvalRun.test_set),
        )
        .order_by(EvalRun.started_at.desc())
    )
    rows = (await db.execute(stmt)).scalars().all()
    return [_to_eval_run_response(r) for r in rows]


@router.post(
    "/eval-runs",
    response_model=EvalRunResponse,
    response_model_by_alias=True,
    status_code=status.HTTP_201_CREATED,
)
async def create_eval_run(
    payload: EvalRunCreateRequest,
    background_tasks: BackgroundTasks,
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> EvalRunResponse:
    """Snapshot and lock a pipeline config, then enqueue an async evaluation run."""
    col = await db.get(Collection, payload.collection_id)
    if col is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Collection not found")

    ts = await db.get(TestSet, payload.test_set_id)
    if ts is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Test set not found")

    cfg = await db.get(PipelineConfig, payload.config_id)
    if cfg is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Pipeline config not found"
        )

    # Lock config for reproducibility once used in a run
    cfg.is_locked = True
    config_snapshot = {
        "id": cfg.id,
        "name": cfg.name,
        "chunk_size": cfg.chunk_size,
        "chunk_overlap": cfg.chunk_overlap,
        "embedding_model": cfg.embedding_model,
        "retrieval_mode": cfg.retrieval_mode,
        "top_k": cfg.top_k,
        "score_threshold": cfg.score_threshold,
        "chat_model": cfg.chat_model,
        "temperature": cfg.temperature,
        "system_prompt_template": cfg.system_prompt_template,
    }

    run_id = f"run-{uuid.uuid4().hex[:12]}"
    model_short = cfg.chat_model.split("/")[-1]
    run_name = (payload.name or f"{model_short}-{cfg.retrieval_mode}-k{cfg.top_k}").strip()

    run = EvalRun(
        id=run_id,
        name=run_name,
        collection_id=col.id,
        test_set_id=ts.id,
        config_id=cfg.id,
        config_snapshot=config_snapshot,
        judge_model=payload.judge_model.strip(),
        status="queued",
        progress_percent=0,
    )
    job = BackgroundJob(
        id=f"job-eval-{run_id}",
        type="eval",
        title=f"Eval Run: {run_name}",
        target=ts.name,
        progress=5,
        status="running",
    )
    db.add(run)
    db.add(job)
    await db.commit()

    await enqueue_eval_run(
        eval_run_id=run.id,
        job_id=job.id,
        background_tasks=background_tasks,
        settings=settings,
    )
    loaded = await _load_eval_run(db, run_id)
    return _to_eval_run_response(loaded)


@router.get(
    "/eval-runs/{run_id}",
    response_model=EvalRunResponse,
    response_model_by_alias=True,
)
async def get_eval_run(
    run_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> EvalRunResponse:
    """Return full details, metrics, and per-question results for an evaluation run."""
    run = await _load_eval_run(db, run_id)
    return _to_eval_run_response(run)


@router.post(
    "/eval-runs/{run_id}/cancel",
    response_model=EvalRunResponse,
    response_model_by_alias=True,
)
async def cancel_eval_run(
    run_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> EvalRunResponse:
    """Mark an in-progress evaluation run as cancelled."""
    run = await _load_eval_run(db, run_id)
    if run.status in ("queued", "running"):
        run.status = "cancelled"
        job = await db.get(BackgroundJob, f"job-eval-{run.id}")
        if job is not None:
            job.status = "completed"
            job.progress = 100
        await db.commit()
    loaded = await _load_eval_run(db, run_id)
    return _to_eval_run_response(loaded)


@router.get("/compare", response_model=CompareResponse, response_model_by_alias=True)
async def compare_eval_runs(
    a: Annotated[str, Query(min_length=1)],
    b: Annotated[str, Query(min_length=1)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> CompareResponse:
    """Compare two evaluation runs side-by-side with config diffs and per-question deltas."""
    run_a = await _load_eval_run(db, a)
    run_b = await _load_eval_run(db, b)

    resp_a = _to_eval_run_response(run_a)
    resp_b = _to_eval_run_response(run_b)

    diffs: list[ConfigDiffItem] = []
    for key in DIFF_CONFIG_KEYS:
        val_a = str(run_a.config_snapshot.get(key, ""))
        val_b = str(run_b.config_snapshot.get(key, ""))
        if val_a != val_b:
            diffs.append(ConfigDiffItem(key=key, valueA=val_a, valueB=val_b))

    paired: list[PairedComparisonRow] = []
    by_q_id = {r.question_id: r for r in resp_b.results}
    by_q_text = {r.question: r for r in resp_b.results}

    for res_a in resp_a.results:
        res_b = by_q_id.get(res_a.question_id) or by_q_text.get(res_a.question)
        if res_b is None:
            continue
        paired.append(
            PairedComparisonRow(
                question_id=res_a.question_id,
                question=res_a.question,
                res_a=res_a,
                res_b=res_b,
                delta_faithfulness=round(res_b.faithfulness - res_a.faithfulness, 4),
                delta_relevance=round(res_b.relevance - res_a.relevance, 4),
                delta_latency_ms=res_b.latency_ms - res_a.latency_ms,
            )
        )

    paired.sort(key=lambda row: row.delta_faithfulness)

    return CompareResponse(
        run_a=resp_a,
        run_b=resp_b,
        different_test_sets=run_a.test_set_id != run_b.test_set_id,
        different_judges=run_a.judge_model != run_b.judge_model,
        config_diffs=diffs,
        aggregate_deltas=AggregateDeltas(
            recall_at_k=round(run_b.recall_at_k - run_a.recall_at_k, 4),
            faithfulness=round(run_b.faithfulness - run_a.faithfulness, 4),
            answer_relevance=round(run_b.answer_relevance - run_a.answer_relevance, 4),
            mrr=round(run_b.mrr - run_a.mrr, 4),
            p95_latency_ms=run_b.p95_latency_ms - run_a.p95_latency_ms,
            token_cost_usd=round(run_b.token_cost_usd - run_a.token_cost_usd, 4),
        ),
        paired_results=paired,
    )
