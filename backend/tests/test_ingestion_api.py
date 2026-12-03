from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.models.entities import Chunk, Document, Provider
from app.workers.ingest_task import run_ingestion_job


async def test_collection_upload_ingest_and_delete_flow(
    client: AsyncClient,
    db_session: AsyncSession,
    tmp_path: Path,
) -> None:
    # Seed a connected embedding provider in test DB
    db_session.add(
        Provider(
            id="prov-openai",
            name="OpenAI",
            type="openai",
            base_url="https://api.openai.com/v1",
            api_key_encrypted="",
            api_key_masked="sk-...1234",
            status="connected",
            models=[
                {
                    "id": "text-embedding-3-small",
                    "name": "Embed Small",
                    "capabilities": ["embedding"],
                }
            ],
        )
    )
    await db_session.commit()

    # 1. Create collection
    col_resp = await client.post(
        "/api/collections",
        json={
            "name": "SEC Filings",
            "description": "10-K reports",
            "embeddingModel": "openai/text-embedding-3-small",
            "chunkSize": 120,
            "chunkOverlap": 20,
        },
    )
    assert col_resp.status_code == 201
    col_data = col_resp.json()
    col_id = col_data["id"]
    assert len(col_data["indexes"]) == 1
    assert col_data["indexes"][0]["isDefault"] is True

    # 2. Upload markdown file (patch enqueue_ingestion so test drives worker synchronously)
    test_settings = Settings(upload_dir=str(tmp_path), encryption_key="test-key")
    with (
        patch("app.api.collections.get_settings", return_value=test_settings),
        patch("app.api.collections.enqueue_ingestion", new=AsyncMock()),
    ):
        sample_md = b"Services net sales were $96,169 million in 2025. " * 6
        upload_resp = await client.post(
            f"/api/collections/{col_id}/documents",
            files={"file": ("apple_10k.md", sample_md, "text/markdown")},
        )
    assert upload_resp.status_code == 201
    doc_id = upload_resp.json()["id"]
    assert upload_resp.json()["status"] == "queued"

    # Active jobs endpoint reports running ingestion job
    jobs_resp = await client.get("/api/jobs")
    assert jobs_resp.status_code == 200
    assert len(jobs_resp.json()) == 1

    # 3. Run ingestion worker with mocked embedding vector output (dim=4)
    mock_adapter = MagicMock()
    mock_adapter.embed = AsyncMock(
        side_effect=lambda texts, model: [[0.1, 0.2, 0.3, 0.4] for _ in texts]
    )
    with patch("app.workers.ingest_task.adapter_from_model", return_value=mock_adapter):
        await run_ingestion_job(
            db_session,
            document_id=doc_id,
            job_id=f"job-ingest-{doc_id}",
            settings=test_settings,
        )

    # Verify DB state & API response
    col_after = (await client.get(f"/api/collections/{col_id}")).json()
    assert col_after["documentsCount"] == 1
    assert col_after["chunksCount"] >= 1
    assert col_after["indexes"][0]["dimension"] == 4
    assert col_after["documents"][0]["status"] == "ready"
    assert col_after["documents"][0]["chunksCount"] == col_after["chunksCount"]

    # Active jobs cleared after completion
    assert (await client.get("/api/jobs")).json() == []
    stored_chunks = (await db_session.execute(select(Chunk))).scalars().all()
    assert len(stored_chunks) == col_after["chunksCount"]
    assert stored_chunks[0].embedding == [0.1, 0.2, 0.3, 0.4]

    # 4. Delete document updates counts and removes file
    del_doc_resp = await client.delete(f"/api/collections/{col_id}/documents/{doc_id}")
    assert del_doc_resp.status_code == 204
    col_empty = (await client.get(f"/api/collections/{col_id}")).json()
    assert col_empty["documentsCount"] == 0
    assert col_empty["chunksCount"] == 0


async def test_failed_ingestion_and_retry(
    client: AsyncClient,
    db_session: AsyncSession,
    tmp_path: Path,
) -> None:
    col_resp = await client.post(
        "/api/collections",
        json={"name": "Broken Docs", "embeddingModel": "openai/text-embedding-3-small"},
    )
    col_id = col_resp.json()["id"]

    test_settings = Settings(upload_dir=str(tmp_path), encryption_key="test-key")
    with (
        patch("app.api.collections.get_settings", return_value=test_settings),
        patch("app.api.collections.enqueue_ingestion", new=AsyncMock()),
    ):
        upload_resp = await client.post(
            f"/api/collections/{col_id}/documents",
            files={"file": ("corrupt.pdf", b"%PDF-not-valid", "application/pdf")},
        )
    doc_id = upload_resp.json()["id"]

    await run_ingestion_job(
        db_session,
        document_id=doc_id,
        job_id=f"job-ingest-{doc_id}",
        settings=test_settings,
    )

    doc_row = await db_session.get(Document, doc_id)
    assert doc_row is not None
    assert doc_row.status == "failed"
    assert doc_row.error_message is not None

    with patch("app.api.collections.enqueue_ingestion", new=AsyncMock()):
        retry_resp = await client.post(f"/api/collections/{col_id}/documents/{doc_id}/retry")
    assert retry_resp.status_code == 200
    assert retry_resp.json()["status"] == "queued"
    assert retry_resp.json()["errorMessage"] is None
