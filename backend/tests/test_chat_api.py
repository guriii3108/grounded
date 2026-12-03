import json
from collections.abc import AsyncIterator
from unittest.mock import AsyncMock, MagicMock, patch

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import Chunk, Collection, CollectionIndex, Document, Provider


def _parse_sse_events(body: str) -> list[tuple[str, dict[str, object]]]:
    events: list[tuple[str, dict[str, object]]] = []
    for block in body.strip().split("\n\n"):
        event_name = ""
        data_line = ""
        for line in block.splitlines():
            if line.startswith("event:"):
                event_name = line[6:].strip()
            elif line.startswith("data:"):
                data_line = line[5:].strip()
        if event_name and data_line:
            events.append((event_name, json.loads(data_line)))
    return events


async def test_pipeline_configs_crud(client: AsyncClient) -> None:
    resp = await client.post(
        "/api/pipeline-configs",
        json={
            "name": "Hybrid K5",
            "chunk_size": 512,
            "chunk_overlap": 64,
            "embedding_model": "openai/text-embedding-3-small",
            "retrieval_mode": "hybrid",
            "top_k": 5,
            "score_threshold": 0.15,
            "chat_model": "openai/gpt-4o",
            "temperature": 0.1,
            "system_prompt_template": "Grounded-Strict-v1",
        },
    )
    assert resp.status_code == 201
    created = resp.json()
    assert created["name"] == "Hybrid K5"
    assert created["is_locked"] is False

    listed = await client.get("/api/pipeline-configs")
    assert listed.status_code == 200
    assert len(listed.json()) == 1


async def test_chat_sse_retrieval_citations_and_persistence(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    db_session.add(
        Provider(
            id="prov-openai",
            name="OpenAI",
            type="openai",
            base_url="https://api.openai.com/v1",
            api_key_encrypted="",
            api_key_masked="sk-...1234",
            status="connected",
            models=[],
        )
    )
    col = Collection(
        id="col-test",
        name="Apple 10-K",
        description="Financials",
        active_embedding_model="openai/text-embedding-3-small",
        documents_count=1,
        chunks_count=1,
    )
    idx = CollectionIndex(
        id="idx-test",
        collection_id="col-test",
        name="Default",
        chunk_size=512,
        chunk_overlap=64,
        embedding_model="openai/text-embedding-3-small",
        dimension=3,
        doc_count=1,
        chunk_count=1,
        is_default=True,
    )
    doc = Document(
        id="doc-test",
        collection_id="col-test",
        name="Apple_10K.pdf",
        type="pdf",
        size_bytes=1024,
        pages=34,
        chunks_count=1,
        status="ready",
    )
    chunk = Chunk(
        id="chk-1",
        index_id="idx-test",
        document_id="doc-test",
        page=34,
        chunk_index=0,
        text="Services net sales reached $96,169 million in fiscal 2025.",
        metadata_json={"doc_name": "Apple_10K.pdf", "page": 34},
        embedding=[1.0, 0.0, 0.0],
        tsv="services net sales reached $96,169 million in fiscal 2025.",
    )
    db_session.add_all([col, idx, doc, chunk])
    await db_session.commit()

    async def fake_stream(*args: object, **kwargs: object) -> AsyncIterator[str]:
        yield "Services net sales "
        yield "reached $96,169 million [1]."

    mock_embed_adapter = MagicMock()
    mock_embed_adapter.embed = AsyncMock(return_value=[[1.0, 0.0, 0.0]])

    mock_chat_adapter = MagicMock()
    mock_chat_adapter.chat_stream = fake_stream

    with (
        patch("app.services.retrieval.adapter_from_model", return_value=mock_embed_adapter),
        patch("app.api.chat.adapter_from_model", return_value=mock_chat_adapter),
    ):
        resp = await client.post(
            "/api/collections/col-test/chat",
            json={
                "query": "What were Services net sales in 2025?",
                "config": {
                    "retrieval_mode": "hybrid",
                    "top_k": 5,
                    "score_threshold": 0.0,
                    "chat_model": "openai/gpt-4o",
                    "temperature": 0.1,
                    "system_prompt_template": "Grounded-Strict-v1",
                },
            },
        )

    assert resp.status_code == 200
    events = _parse_sse_events(resp.text)
    event_types = [ev[0] for ev in events]
    assert "meta" in event_types
    assert "token" in event_types
    assert event_types[-1] == "done"

    done_payload = events[-1][1]
    msg = done_payload["message"]
    assert isinstance(msg, dict)
    assert msg["citations"] == [1]
    assert msg["isNotFound"] is False
    assert msg["retrievedChunks"][0]["isCited"] is True

    # Verify conversation history persisted
    conv_resp = await client.get("/api/collections/col-test/conversations")
    assert conv_resp.status_code == 200
    convos = conv_resp.json()
    assert len(convos) == 1
    assert len(convos[0]["messages"]) == 2

    # Clean delete
    del_resp = await client.delete(
        f"/api/collections/col-test/conversations/{convos[0]['id']}"
    )
    assert del_resp.status_code == 204
    assert (await client.get("/api/collections/col-test/conversations")).json() == []


async def test_chat_returns_not_found_when_no_chunks_retrieved(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    db_session.add(
        Collection(
            id="col-empty",
            name="Empty",
            description="",
            active_embedding_model="openai/text-embedding-3-small",
        )
    )
    await db_session.commit()

    resp = await client.post(
        "/api/collections/col-empty/chat",
        json={
            "query": "Anything here?",
            "config": {"retrieval_mode": "keyword", "top_k": 5, "chat_model": "openai/gpt-4o"},
        },
    )
    assert resp.status_code == 200
    events = _parse_sse_events(resp.text)
    assert events[-1][0] == "done"
    done_msg = events[-1][1]["message"]
    assert isinstance(done_msg, dict)
    assert done_msg["isNotFound"] is True
    assert "Not found in the documents" in str(done_msg["content"])
