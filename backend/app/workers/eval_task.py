import logging
import time
import traceback
import uuid
from datetime import UTC, datetime
from typing import Any, cast

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import Settings, get_settings
from app.core.database import AsyncSessionLocal
from app.models.entities import (
    BackgroundJob,
    EvalResult,
    EvalRun,
    PipelineConfig,
    Provider,
    TestSet,
)
from app.providers.registry import adapter_from_model, resolve_model_ref
from app.services.chat import build_rag_messages, extract_citations, format_context_block
from app.services.evaluator import (
    compute_percentile,
    compute_retrieval_metrics,
    estimate_token_cost_usd,
    evaluate_case_with_judge,
    is_chunk_match,
)
from app.services.retrieval import RetrievalMode, retrieve_chunks

logger = logging.getLogger(__name__)


async def run_eval_job(
    db: AsyncSession,
    eval_run_id: str,
    job_id: str | None = None,
    settings: Settings | None = None,
) -> None:
    """Execute an evaluation run across all test cases with cooperative cancellation."""
    cfg = settings or get_settings()

    run = await db.get(EvalRun, eval_run_id)
    if run is None:
        logger.warning("Eval skipped; run %s not found.", eval_run_id)
        return

    test_set = (
        await db.execute(
            select(TestSet)
            .where(TestSet.id == run.test_set_id)
            .options(selectinload(TestSet.cases))
        )
    ).scalar_one_or_none()
    if test_set is None:
        run.status = "failed"
        await db.commit()
        return

    pipeline_cfg = await db.get(PipelineConfig, run.config_id)
    if pipeline_cfg is None:
        run.status = "failed"
        await db.commit()
        return

    job = await db.get(BackgroundJob, job_id) if job_id else None

    try:
        run.status = "running"
        run.progress_percent = 5
        if job is not None:
            job.status = "running"
            job.progress = 5
        await db.commit()

        # Clear any prior partial results if re-run
        await db.execute(delete(EvalResult).where(EvalResult.eval_run_id == run.id))
        await db.commit()

        cases = sorted(test_set.cases, key=lambda c: c.created_at)
        if not cases:
            run.status = "completed"
            run.progress_percent = 100
            run.completed_at = datetime.now(UTC)
            if job is not None:
                job.status = "completed"
                job.progress = 100
            await db.commit()
            return

        providers = list((await db.execute(select(Provider))).scalars().all())
        gen_provider, gen_model_id = resolve_model_ref(providers, pipeline_cfg.chat_model)
        judge_provider, judge_model_id = resolve_model_ref(providers, run.judge_model)
        gen_adapter = adapter_from_model(gen_provider, cfg.encryption_key)
        judge_adapter = adapter_from_model(judge_provider, cfg.encryption_key)

        hits = 0
        mrr_sum = 0.0
        faith_sum = 0.0
        rel_sum = 0.0
        latencies: list[int] = []
        total_cost = 0.0

        total_cases = len(cases)
        for idx, case in enumerate(cases, start=1):
            # Cooperative cancellation check before each question
            await db.refresh(run)
            if run.status == "cancelled":
                if job is not None:
                    job.status = "completed"
                    job.progress = 100
                await db.commit()
                return

            q_start = time.perf_counter()
            retrieval_mode: RetrievalMode = (
                cast(RetrievalMode, pipeline_cfg.retrieval_mode)
                if pipeline_cfg.retrieval_mode in ("hybrid", "vector", "keyword")
                else "hybrid"
            )
            retrieved = await retrieve_chunks(
                db=db,
                collection_id=run.collection_id,
                query=case.question,
                retrieval_mode=retrieval_mode,
                top_k=pipeline_cfg.top_k,
                score_threshold=pipeline_cfg.score_threshold,
                settings=cfg,
            )
            hit, rr = compute_retrieval_metrics(retrieved, case)

            if not retrieved:
                generated_answer = "Not found in the documents."
                gen_tokens = 0
            else:
                rag_msgs = build_rag_messages(
                    query=case.question,
                    chunks=retrieved,
                    template=pipeline_cfg.system_prompt_template,
                )
                completion = await gen_adapter.chat_complete(
                    messages=rag_msgs,
                    model=gen_model_id,
                    temperature=pipeline_cfg.temperature,
                )
                generated_answer = completion.content.strip()
                gen_tokens = completion.total_tokens or len(generated_answer.split())

            latency_ms = max(1, int((time.perf_counter() - q_start) * 1000))
            citations = extract_citations(generated_answer, max_index=len(retrieved))

            context_text = format_context_block(retrieved)
            judge_score, judge_tokens = await evaluate_case_with_judge(
                adapter=judge_adapter,
                model_id=judge_model_id,
                question=case.question,
                expected_answer=case.expected_answer,
                generated_answer=generated_answer,
                context_text=context_text,
            )

            total_cost += estimate_token_cost_usd(gen_tokens, pipeline_cfg.chat_model)
            total_cost += estimate_token_cost_usd(judge_tokens, run.judge_model)

            serialized_chunks = [
                {
                    "id": chunk.id,
                    "docName": chunk.doc_name,
                    "page": chunk.page,
                    "text": chunk.text,
                    "score": chunk.score,
                    "retrievalType": chunk.retrieval_type,
                    "isGroundTruth": is_chunk_match(chunk, case),
                    "isCited": c_idx in citations,
                }
                for c_idx, chunk in enumerate(retrieved, start=1)
            ]

            db.add(
                EvalResult(
                    id=f"eres-{uuid.uuid4().hex[:12]}",
                    eval_run_id=run.id,
                    question_id=case.id,
                    question=case.question,
                    expected_answer=case.expected_answer,
                    retrieved_hit=hit,
                    faithfulness=judge_score.faithfulness,
                    relevance=judge_score.relevance,
                    latency_ms=latency_ms,
                    generated_answer=generated_answer,
                    citations=citations,
                    retrieved_chunks=serialized_chunks,
                    judge_reasoning=judge_score.reasoning,
                )
            )

            if hit:
                hits += 1
            mrr_sum += rr
            faith_sum += judge_score.faithfulness
            rel_sum += judge_score.relevance
            latencies.append(latency_ms)

            pct = max(5, min(95, int((idx / total_cases) * 90) + 5))
            run.progress_percent = pct
            if job is not None:
                job.progress = pct
            await db.commit()

        run.recall_at_k = round(hits / total_cases, 4)
        run.mrr = round(mrr_sum / total_cases, 4)
        run.faithfulness = round(faith_sum / total_cases, 4)
        run.answer_relevance = round(rel_sum / total_cases, 4)
        run.p95_latency_ms = compute_percentile(latencies, 95.0)
        run.token_cost_usd = round(total_cost, 4)
        run.status = "completed"
        run.progress_percent = 100
        run.completed_at = datetime.now(UTC)

        if job is not None:
            job.status = "completed"
            job.progress = 100

        await db.commit()
    except Exception as exc:
        await db.rollback()
        logger.exception("Eval run %s failed: %s\n%s", eval_run_id, exc, traceback.format_exc())
        failed_run = await db.get(EvalRun, eval_run_id)
        if failed_run is not None:
            failed_run.status = "failed"
        if job_id:
            failed_job = await db.get(BackgroundJob, job_id)
            if failed_job is not None:
                failed_job.status = "failed"
        await db.commit()


async def eval_run_task(
    ctx: dict[str, Any],
    eval_run_id: str,
    job_id: str | None = None,
) -> None:
    """arq worker entrypoint for evaluation runs."""
    settings: Settings = ctx.get("settings") or get_settings()
    async with AsyncSessionLocal() as db:
        await run_eval_job(db, eval_run_id=eval_run_id, job_id=job_id, settings=settings)
