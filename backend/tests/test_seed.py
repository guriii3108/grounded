from httpx import AsyncClient


async def test_seed_endpoint_is_idempotent(client: AsyncClient) -> None:
    first = await client.post("/api/seed")
    assert first.status_code == 200
    assert first.json()["seeded"] is True

    second = await client.post("/api/seed")
    assert second.status_code == 200
    assert second.json()["seeded"] is False

    cols = await client.get("/api/collections")
    assert len(cols.json()) == 1
    runs = await client.get("/api/eval-runs")
    assert len(runs.json()) == 2
