import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.security import encrypt_secret
from app.models.entities import (
    Chunk,
    Collection,
    CollectionIndex,
    Document,
    EvalResult,
    EvalRun,
    ModelRoleSetting,
    PipelineConfig,
    Provider,
    TestCase,
    TestSet,
)

router = APIRouter(tags=["seed"])


@router.post("/seed")
async def seed_sample_dataset(
    db: AsyncSession = Depends(get_db),  # noqa: B008
    settings: Settings = Depends(get_settings),  # noqa: B008
) -> dict[str, object]:
    """Idempotently populate sample collections, chunks, test set, configs, and eval runs."""
    existing_col = await db.get(Collection, "col-sec-10k")
    if existing_col is not None:
        return {"seeded": False, "message": "Sample dataset already present."}

    now = datetime.now(UTC)

    # Providers (only add defaults if none configured yet)
    existing_provs = (await db.execute(select(Provider))).scalars().all()
    if not existing_provs:
        db.add_all(
            [
                Provider(
                    id="prov-openai",
                    name="OpenAI",
                    type="openai",
                    base_url="https://api.openai.com/v1",
                    api_key_encrypted=encrypt_secret(
                        "sk-demo-placeholder", settings.encryption_key
                    ),
                    api_key_masked="sk-...demo",
                    status="untested",
                    models=[
                        {
                            "id": "gpt-4o",
                            "name": "GPT-4o (Omni)",
                            "capabilities": ["chat", "judge"],
                            "contextWindow": 128000,
                        },
                        {
                            "id": "gpt-4o-mini",
                            "name": "GPT-4o Mini",
                            "capabilities": ["chat", "judge"],
                            "contextWindow": 128000,
                        },
                        {
                            "id": "text-embedding-3-small",
                            "name": "text-embedding-3-small",
                            "capabilities": ["embedding"],
                        },
                    ],
                ),
                Provider(
                    id="prov-ollama",
                    name="Ollama (Local)",
                    type="ollama",
                    base_url="http://host.docker.internal:11434",
                    api_key_encrypted="",
                    api_key_masked="local-no-key",
                    status="untested",
                    models=[
                        {
                            "id": "llama3.3:70b",
                            "name": "Llama 3.3 (70B)",
                            "capabilities": ["chat", "judge"],
                            "contextWindow": 128000,
                        },
                        {
                            "id": "nomic-embed-text:latest",
                            "name": "nomic-embed-text",
                            "capabilities": ["embedding"],
                        },
                    ],
                ),
            ]
        )
        for role, ref in [
            ("chat", "openai/gpt-4o"),
            ("embedding", "openai/text-embedding-3-small"),
            ("judge", "openai/gpt-4o"),
        ]:
            if await db.get(ModelRoleSetting, role) is None:
                db.add(ModelRoleSetting(role=role, model_ref=ref))

    col = Collection(
        id="col-sec-10k",
        name="SEC 10-K Filings (Tech Giants)",
        description=(
            "Annual 10-K and 10-Q filings for Apple, Microsoft, Alphabet, and Amazon "
            "for FY2024–FY2025."
        ),
        active_embedding_model="openai/text-embedding-3-small",
        documents_count=2,
        chunks_count=3,
        last_indexed_at=now,
    )
    idx = CollectionIndex(
        id="idx-sec-default",
        collection_id="col-sec-10k",
        name="Default Hybrid 512/64",
        chunk_size=512,
        chunk_overlap=64,
        embedding_model="openai/text-embedding-3-small",
        dimension=4,
        doc_count=2,
        chunk_count=3,
        is_default=True,
    )
    doc1 = Document(
        id="doc-aapl-10k",
        collection_id="col-sec-10k",
        name="Apple_FY2025_Form_10K.pdf",
        type="pdf",
        size_bytes=421000,
        pages=84,
        chunks_count=2,
        status="ready",
        progress_percent=100,
    )
    doc2 = Document(
        id="doc-msft-10k",
        collection_id="col-sec-10k",
        name="Microsoft_FY2025_Annual_Report.pdf",
        type="pdf",
        size_bytes=512000,
        pages=96,
        chunks_count=1,
        status="ready",
        progress_percent=100,
    )

    is_pg = db.bind is not None and db.bind.dialect.name == "postgresql"
    c1_text = (
        "Services net sales were $96,169 million in fiscal 2025, an increase of 13% "
        "compared to $85,200 million in 2024, driven by advertising, cloud services, and App Store."
    )
    c2_text = (
        "Services gross margin reached 74.0% in 2025 compared to 73.8% in 2024, "
        "reflecting favorable services mix."
    )
    c3_text = (
        "Microsoft capital expenditures including finance leases totaled $55.7 billion in FY2025, "
        "with cloud AI demand reliant on specialized silicon and high-bandwidth memory suppliers."
    )

    chunks = [
        Chunk(
            id="chk-aapl-svc",
            index_id="idx-sec-default",
            document_id="doc-aapl-10k",
            page=34,
            chunk_index=0,
            text=c1_text,
            metadata_json={"doc_name": doc1.name, "page": 34},
            embedding=[0.9, 0.2, 0.1, 0.0],
            tsv=None if is_pg else c1_text.lower(),
        ),
        Chunk(
            id="chk-aapl-margin",
            index_id="idx-sec-default",
            document_id="doc-aapl-10k",
            page=36,
            chunk_index=1,
            text=c2_text,
            metadata_json={"doc_name": doc1.name, "page": 36},
            embedding=[0.7, 0.4, 0.1, 0.0],
            tsv=None if is_pg else c2_text.lower(),
        ),
        Chunk(
            id="chk-msft-capex",
            index_id="idx-sec-default",
            document_id="doc-msft-10k",
            page=48,
            chunk_index=0,
            text=c3_text,
            metadata_json={"doc_name": doc2.name, "page": 48},
            embedding=[0.1, 0.8, 0.5, 0.2],
            tsv=None if is_pg else c3_text.lower(),
        ),
    ]

    cfg_a = PipelineConfig(
        id="cfg-hybrid-k5",
        name="GPT-4o Hybrid (k=5)",
        chunk_size=512,
        chunk_overlap=64,
        embedding_model="openai/text-embedding-3-small",
        retrieval_mode="hybrid",
        top_k=5,
        score_threshold=0.15,
        chat_model="openai/gpt-4o",
        temperature=0.1,
        system_prompt_template="Grounded-Strict-v1",
        is_locked=True,
    )
    cfg_b = PipelineConfig(
        id="cfg-keyword-k3",
        name="Llama 3.3 Keyword (k=3)",
        chunk_size=512,
        chunk_overlap=64,
        embedding_model="openai/text-embedding-3-small",
        retrieval_mode="keyword",
        top_k=3,
        score_threshold=0.25,
        chat_model="ollama/llama3.3:70b",
        temperature=0.0,
        system_prompt_template="Grounded-Concise-v1",
        is_locked=True,
    )

    ts = TestSet(
        id="ts-sec-gold",
        name="SEC 10-K Gold Benchmark",
        collection_id="col-sec-10k",
        source="manual",
    )
    tc1 = TestCase(
        id="tc-sec-1",
        test_set_id="ts-sec-gold",
        question="What were Apple's Services net sales in fiscal 2025?",
        expected_answer="$96,169 million, a 13% increase over $85,200 million in 2024.",
        source_chunk_id="chk-aapl-svc",
        doc_name=doc1.name,
        page=34,
        snippet=c1_text,
    )
    tc2 = TestCase(
        id="tc-sec-2",
        test_set_id="ts-sec-gold",
        question="What were Microsoft's capital expenditures in FY2025?",
        expected_answer="$55.7 billion including finance leases.",
        source_chunk_id="chk-msft-capex",
        doc_name=doc2.name,
        page=48,
        snippet=c3_text,
    )

    run_a = EvalRun(
        id="run-gpt4o-hybrid-k5",
        name="v0.8.2-gpt4o-hybrid-k5",
        collection_id="col-sec-10k",
        test_set_id="ts-sec-gold",
        config_id="cfg-hybrid-k5",
        config_snapshot={
            "id": cfg_a.id,
            "name": cfg_a.name,
            "chunk_size": cfg_a.chunk_size,
            "chunk_overlap": cfg_a.chunk_overlap,
            "embedding_model": cfg_a.embedding_model,
            "retrieval_mode": cfg_a.retrieval_mode,
            "top_k": cfg_a.top_k,
            "score_threshold": cfg_a.score_threshold,
            "chat_model": cfg_a.chat_model,
            "temperature": cfg_a.temperature,
            "system_prompt_template": cfg_a.system_prompt_template,
        },
        judge_model="openai/gpt-4o",
        status="completed",
        progress_percent=100,
        recall_at_k=1.0,
        mrr=1.0,
        faithfulness=0.95,
        answer_relevance=0.94,
        p95_latency_ms=1380,
        token_cost_usd=0.04,
        started_at=now,
        completed_at=now,
    )
    run_b = EvalRun(
        id="run-llama3-keyword-k3",
        name="v0.8.3-llama3-keyword-k3",
        collection_id="col-sec-10k",
        test_set_id="ts-sec-gold",
        config_id="cfg-keyword-k3",
        config_snapshot={
            "id": cfg_b.id,
            "name": cfg_b.name,
            "chunk_size": cfg_b.chunk_size,
            "chunk_overlap": cfg_b.chunk_overlap,
            "embedding_model": cfg_b.embedding_model,
            "retrieval_mode": cfg_b.retrieval_mode,
            "top_k": cfg_b.top_k,
            "score_threshold": cfg_b.score_threshold,
            "chat_model": cfg_b.chat_model,
            "temperature": cfg_b.temperature,
            "system_prompt_template": cfg_b.system_prompt_template,
        },
        judge_model="openai/gpt-4o",
        status="completed",
        progress_percent=100,
        recall_at_k=0.5,
        mrr=0.5,
        faithfulness=0.81,
        answer_relevance=0.85,
        p95_latency_ms=890,
        token_cost_usd=0.0,
        started_at=now,
        completed_at=now,
    )

    eval_results = [
        EvalResult(
            id=f"eres-{uuid.uuid4().hex[:8]}",
            eval_run_id="run-gpt4o-hybrid-k5",
            question_id=tc1.id,
            question=tc1.question,
            expected_answer=tc1.expected_answer,
            retrieved_hit=True,
            faithfulness=0.96,
            relevance=0.95,
            latency_ms=1120,
            generated_answer="Apple Services net sales were $96,169 million in fiscal 2025 [1].",
            citations=[1],
            retrieved_chunks=[
                {
                    "id": "chk-aapl-svc",
                    "docName": doc1.name,
                    "page": 34,
                    "text": c1_text,
                    "score": 0.94,
                    "retrievalType": "hybrid",
                    "isGroundTruth": True,
                    "isCited": True,
                }
            ],
            judge_reasoning="All numeric figures match the retrieved 10-K passage directly.",
        ),
        EvalResult(
            id=f"eres-{uuid.uuid4().hex[:8]}",
            eval_run_id="run-gpt4o-hybrid-k5",
            question_id=tc2.id,
            question=tc2.question,
            expected_answer=tc2.expected_answer,
            retrieved_hit=True,
            faithfulness=0.94,
            relevance=0.93,
            latency_ms=1380,
            generated_answer="Microsoft FY2025 capital expenditures totaled $55.7 billion [1].",
            citations=[1],
            retrieved_chunks=[
                {
                    "id": "chk-msft-capex",
                    "docName": doc2.name,
                    "page": 48,
                    "text": c3_text,
                    "score": 0.91,
                    "retrievalType": "hybrid",
                    "isGroundTruth": True,
                    "isCited": True,
                }
            ],
            judge_reasoning="Directly grounded in page 48 of the annual report.",
        ),
        EvalResult(
            id=f"eres-{uuid.uuid4().hex[:8]}",
            eval_run_id="run-llama3-keyword-k3",
            question_id=tc1.id,
            question=tc1.question,
            expected_answer=tc1.expected_answer,
            retrieved_hit=True,
            faithfulness=0.88,
            relevance=0.9,
            latency_ms=890,
            generated_answer="Apple Services net sales reached $96,169 million [1].",
            citations=[1],
            retrieved_chunks=[
                {
                    "id": "chk-aapl-svc",
                    "docName": doc1.name,
                    "page": 34,
                    "text": c1_text,
                    "score": 0.78,
                    "retrievalType": "keyword",
                    "isGroundTruth": True,
                    "isCited": True,
                }
            ],
            judge_reasoning="Accurate figure cited cleanly.",
        ),
        EvalResult(
            id=f"eres-{uuid.uuid4().hex[:8]}",
            eval_run_id="run-llama3-keyword-k3",
            question_id=tc2.id,
            question=tc2.question,
            expected_answer=tc2.expected_answer,
            retrieved_hit=False,
            faithfulness=0.74,
            relevance=0.8,
            latency_ms=760,
            generated_answer="Microsoft reported elevated cloud infrastructure investments [1].",
            citations=[1],
            retrieved_chunks=[
                {
                    "id": "chk-aapl-margin",
                    "docName": doc1.name,
                    "page": 36,
                    "text": c2_text,
                    "score": 0.42,
                    "retrievalType": "keyword",
                    "isGroundTruth": False,
                    "isCited": True,
                }
            ],
            judge_reasoning="Missed exact $55.7B figure because the capex chunk was not retrieved.",
        ),
    ]

    db.add_all([col, idx, doc1, doc2, *chunks, cfg_a, cfg_b, ts, tc1, tc2, run_a, run_b])
    db.add_all(eval_results)
    await db.commit()

    return {"seeded": True, "message": "Sample dataset loaded."}
