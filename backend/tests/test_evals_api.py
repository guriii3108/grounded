from unittest.mock import AsyncMock, MagicMock, patch

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.models.entities import (
    Chunk,
    Collection,
    CollectionIndex,
    Document,
    PipelineConfig,
    Provider,
)
from app.providers.base import ChatCompletionResult
from app.workers.eval_task import run_eval_job


async def _seed_eval_fixture(db_session: AsyncSession) -> None:
    db_session.add_all(
        [
            Provider(
                id="prov-openai",
                name="OpenAI",
                type="openai",
                base_url="https://api.openai.com/v1",
                api_key_encrypted="",
                api_key_masked="sk-...1234",
                status="connected",
                models=[],
            ),
            Provider(
                id="prov-anthropic",
                name="Anthropic",
                type="anthropic",
                base_url="https://api.anthropic.com/v1",
                api_key_encrypted="",
                api_key_masked="sk-...9999",
                status="connected",
                models=[],
            ),
            Collection(
                id="col-eval",
                name="Apple 10-K",
                description="Filings",
                active_embedding_model="openai/text-embedding-3-small",
                documents_count=1,
                chunks_count=1,
            ),
            CollectionIndex(
                id="idx-eval",
                collection_id="col-eval",
                name="Default",
                chunk_size=512,
                chunk_overlap=64,
                embedding_model="openai/text-embedding-3-small",
                dimension=3,
                doc_count=1,
                chunk_count=1,
                is_default=True,
            ),
            Document(
                id="doc-eval",
                collection_id="col-eval",
                name="Apple_10K.pdf",
                type="pdf",
                size_bytes=2048,
                pages=34,
                chunks_count=1,
                status="ready",
            ),
            Chunk(
                id="chk-apple-svc",
                index_id="idx-eval",
                document_id="doc-eval",
                page=34,
                chunk_index=0,
                text="Apple Services net sales were $96,169 million in fiscal 2025.",
                metadata_json={"doc_name": "Apple_10K.pdf", "page": 34},
                embedding=[1.0, 0.0, 0.0],
                tsv="apple services net sales were $96,169 million in fiscal 2025.",
            ),
        ]
    )
    await db_session.commit()


async def test_test_sets_crud_import_and_generate(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    await _seed_eval_fixture(db_session)

    # Create test set
    ts_resp = await client.post(
        "/api/test-sets",
        json={"name": "Gold 10-K", "collectionId": "col-eval", "source": "manual"},
    )
    assert ts_resp.status_code == 201
    ts_id = ts_resp.json()["id"]

    # Import CSV
    csv_text = (
        "question,expectedAnswer,docName,page,snippet\n"
        "\"What were Services net sales?\",\"$96,169 million\",\"Apple_10K.pdf\",34,"
        "\"Apple Services net sales were $96,169 million in fiscal 2025.\"\n"
    )
    imp_resp = await client.post(
        f"/api/test-sets/{ts_id}/import",
        json={"format": "csv", "csvContent": csv_text},
    )
    assert imp_resp.status_code == 201
    assert len(imp_resp.json()) == 1

    # Synthetic generation (preview)
    mock_gen = MagicMock()
    mock_gen.chat_complete = AsyncMock(
        return_value=ChatCompletionResult(
            content='{"question":"How much was Services revenue?","expected_answer":"$96,169M"}',
            model="gpt-4o",
            total_tokens=40,
        )
    )
    with patch("app.api.test_sets.adapter_from_model", return_value=mock_gen):
        gen_resp = await client.post(
            f"/api/test-sets/{ts_id}/generate",
            json={"count": 1, "model": "openai/gpt-4o", "commit": False},
        )
    assert gen_resp.status_code == 200
    assert gen_resp.json()[0]["sourceChunkId"] == "chk-apple-svc"


async def test_eval_run_execution_cancel_and_compare(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    await _seed_eval_fixture(db_session)

    ts_resp = await client.post(
        "/api/test-sets",
        json={
            "name": "Benchmark Suite",
            "collectionId": "col-eval",
            "source": "manual",
            "cases": [
                {
                    "question": "What were Apple Services net sales in 2025?",
                    "expectedAnswer": "$96,169 million.",
                    "sourceChunkId": "chk-apple-svc",
                    "docName": "Apple_10K.pdf",
                    "page": 34,
                    "snippet": "Apple Services net sales were $96,169 million in fiscal 2025.",
                }
            ],
        },
    )
    ts_id = ts_resp.json()["id"]

    cfg_a = (
        await client.post(
            "/api/pipeline-configs",
            json={
                "name": "Run A Hybrid",
                "retrieval_mode": "hybrid",
                "top_k": 5,
                "chat_model": "openai/gpt-4o",
            },
        )
    ).json()
    cfg_b = (
        await client.post(
            "/api/pipeline-configs",
            json={
                "name": "Run B Keyword",
                "retrieval_mode": "keyword",
                "top_k": 3,
                "chat_model": "openai/gpt-4o",
            },
        )
    ).json()

    with patch("app.api.eval_runs.enqueue_eval_run", new=AsyncMock()):
        run_a = (
            await client.post(
                "/api/eval-runs",
                json={
                    "name": "run-a",
                    "collectionId": "col-eval",
                    "testSetId": ts_id,
                    "configId": cfg_a["id"],
                    "judgeModel": "anthropic/claude-3-7-sonnet",
                },
            )
        ).json()
        run_b = (
            await client.post(
                "/api/eval-runs",
                json={
                    "name": "run-b",
                    "collectionId": "col-eval",
                    "testSetId": ts_id,
                    "configId": cfg_b["id"],
                    "judgeModel": "anthropic/claude-3-7-sonnet",
                },
            )
        ).json()

    # Config locked once referenced by eval run
    cfg_a_db = await db_session.get(PipelineConfig, cfg_a["id"])
    assert cfg_a_db is not None and cfg_a_db.is_locked is True

    mock_embed = MagicMock()
    mock_embed.embed = AsyncMock(return_value=[[1.0, 0.0, 0.0]])

    mock_gen = MagicMock()
    mock_gen.chat_complete = AsyncMock(
        return_value=ChatCompletionResult(
            content="Services net sales were $96,169 million [1].",
            model="gpt-4o",
            total_tokens=100,
        )
    )

    mock_judge = MagicMock()
    mock_judge.chat_complete = AsyncMock(
        side_effect=[
            ChatCompletionResult(
                content='{"faithfulness": 0.95, "relevance": 0.92, "reasoning": "Exact match."}',
                model="claude-3-7-sonnet",
                total_tokens=80,
            ),
            ChatCompletionResult(
                content='{"faithfulness": 0.80, "relevance": 0.88, "reasoning": "Good."}',
                model="claude-3-7-sonnet",
                total_tokens=80,
            ),
        ]
    )

    def _adapter_dispatch(provider: Provider, enc_key: str) -> MagicMock:
        if provider.type == "anthropic":
            return mock_judge
        # Distinguish embed vs chat via test setup: return a combined mock
        combined = MagicMock()
        combined.embed = mock_embed.embed
        combined.chat_complete = mock_gen.chat_complete
        return combined

    settings = Settings(encryption_key="test-key")
    with (
        patch("app.services.retrieval.adapter_from_model", side_effect=_adapter_dispatch),
        patch("app.workers.eval_task.adapter_from_model", side_effect=_adapter_dispatch),
    ):
        await run_eval_job(
            db_session, eval_run_id=run_a["id"], job_id=f"job-eval-{run_a['id']}", settings=settings
        )
        await run_eval_job(
            db_session, eval_run_id=run_b["id"], job_id=f"job-eval-{run_b['id']}", settings=settings
        )

    detail_a = (await client.get(f"/api/eval-runs/{run_a['id']}")).json()
    assert detail_a["status"] == "completed"
    assert detail_a["recallAtK"] == 1.0
    assert detail_a["mrr"] == 1.0
    assert detail_a["faithfulness"] == 0.95
    assert detail_a["results"][0]["citations"] == [1]

    cmp_resp = await client.get(f"/api/compare?a={run_a['id']}&b={run_b['id']}")
    assert cmp_resp.status_code == 200
    cmp = cmp_resp.json()
    assert cmp["differentTestSets"] is False
    assert cmp["differentJudges"] is False
    assert {d["key"] for d in cmp["configDiffs"]} == {"retrieval_mode", "top_k"}
    assert cmp["aggregateDeltas"]["faithfulness"] == -0.15
    assert len(cmp["pairedResults"]) == 1

    # Test cancel endpoint on a queued run
    with patch("app.api.eval_runs.enqueue_eval_run", new=AsyncMock()):
        run_c = (
            await client.post(
                "/api/eval-runs",
                json={
                    "collectionId": "col-eval",
                    "testSetId": ts_id,
                    "configId": cfg_a["id"],
                    "judgeModel": "anthropic/claude-3-7-sonnet",
                },
            )
        ).json()
    cancel_resp = await client.post(f"/api/eval-runs/{run_c['id']}/cancel")
    assert cancel_resp.status_code == 200
    assert cancel_resp.json()["status"] == "cancelled"
