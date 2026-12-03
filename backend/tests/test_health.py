from unittest.mock import AsyncMock, patch

from httpx import AsyncClient


async def test_health_ok(client: AsyncClient) -> None:
    with patch("app.api.health.check_redis", new=AsyncMock(return_value="ok")):
        response = await client.get("/api/health")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["database"] == "ok"
    assert payload["redis"] == "ok"
    assert "X-Request-ID" in response.headers


async def test_health_degraded_when_redis_down(client: AsyncClient) -> None:
    with patch("app.api.health.check_redis", new=AsyncMock(return_value="error")):
        response = await client.get("/api/health")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "degraded"
    assert payload["database"] == "ok"
    assert payload["redis"] == "error"
