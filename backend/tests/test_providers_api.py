from unittest.mock import AsyncMock, MagicMock, patch

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.entities import Provider
from app.providers.base import DiscoveredModel, ProviderTestResult


def _mock_adapter(success: bool = True, latency_ms: int = 42) -> MagicMock:
    adapter = MagicMock()
    adapter.test_connection = AsyncMock(
        return_value=ProviderTestResult(
            success=success,
            latency_ms=latency_ms,
            models=[
                DiscoveredModel(
                    id="gpt-4o",
                    name="GPT-4o",
                    capabilities=["chat", "judge"],
                    context_window=128000,
                )
            ]
            if success
            else [],
            error=None if success else "Unauthorized",
        )
    )
    return adapter


async def test_create_list_test_and_delete_provider(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    raw_key = "sk-live-secret-987654"
    with patch("app.api.providers.build_adapter", return_value=_mock_adapter(True, 38)):
        create_resp = await client.post(
            "/api/providers",
            json={
                "name": "OpenAI Primary",
                "type": "openai",
                "baseUrl": "https://api.openai.com/v1",
                "apiKey": raw_key,
            },
        )

    assert create_resp.status_code == 201
    data = create_resp.json()
    assert data["name"] == "OpenAI Primary"
    assert data["status"] == "connected"
    assert data["latencyMs"] == 38
    assert data["apiKeyMasked"] == "sk-...7654"
    assert data["modelsCount"] == 1
    assert raw_key not in create_resp.text
    assert "api_key_encrypted" not in data

    # Verify stored ciphertext is encrypted in database
    db_row = (await db_session.execute(select(Provider))).scalar_one()
    assert db_row.api_key_encrypted != raw_key
    assert raw_key not in db_row.api_key_encrypted

    # List providers
    list_resp = await client.get("/api/providers")
    assert list_resp.status_code == 200
    assert len(list_resp.json()) == 1

    # Test existing provider connection
    provider_id = data["id"]
    with patch("app.api.providers.adapter_from_model", return_value=_mock_adapter(True, 25)):
        test_resp = await client.post(f"/api/providers/{provider_id}/test")
    assert test_resp.status_code == 200
    assert test_resp.json()["success"] is True
    assert test_resp.json()["latencyMs"] == 25

    # Add custom model manually
    add_model_resp = await client.post(
        f"/api/providers/{provider_id}/models",
        json={"id": "text-embedding-3-small", "name": "Embed Small", "capabilities": ["embedding"]},
    )
    assert add_model_resp.status_code == 200
    assert add_model_resp.json()["modelsCount"] == 2

    # Delete provider
    del_resp = await client.delete(f"/api/providers/{provider_id}")
    assert del_resp.status_code == 204
    assert (await client.get("/api/providers")).json() == []


async def test_probe_provider_endpoint(client: AsyncClient) -> None:
    with patch("app.api.providers.build_adapter", return_value=_mock_adapter(True, 19)):
        resp = await client.post(
            "/api/providers/probe",
            json={
                "type": "ollama",
                "baseUrl": "http://localhost:11434",
                "apiKey": "",
            },
        )
    assert resp.status_code == 200
    payload = resp.json()
    assert payload["success"] is True
    assert payload["latencyMs"] == 19
    assert payload["models"][0]["id"] == "gpt-4o"


async def test_model_roles_persistence_and_bias_warning(client: AsyncClient) -> None:
    initial = await client.get("/api/settings/roles")
    assert initial.status_code == 200
    assert initial.json()["warning"] is None

    updated = await client.put(
        "/api/settings/roles",
        json={"chat": "openai/gpt-4o", "judge": "openai/gpt-4o-mini"},
    )
    assert updated.status_code == 200
    body = updated.json()
    assert body["chat"] == "openai/gpt-4o"
    assert body["judge"] == "openai/gpt-4o-mini"
    assert "Self-preference bias risk" in body["warning"]
