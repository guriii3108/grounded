import json
import time
from collections.abc import AsyncIterator
from typing import Any

import httpx

from app.providers.base import (
    Capability,
    ChatCompletionResult,
    ChatMessageInput,
    DiscoveredModel,
    ProviderAdapter,
    ProviderError,
    ProviderTestResult,
)

EMBEDDING_HINTS = (
    "embed",
    "nomic",
    "bge",
    "mxbai",
    "e5-",
    "text-embedding",
    "jina-",
    "voyage",
    "gte-",
    "snowflake-arctic",
    "mistral-embed",
    "gemini-embedding",
)
NON_CHAT_HINTS = ("whisper", "tts", "dall-e", "moderation", "audio", "speech", "playai", "orpheus")


def _infer_capabilities(model_id: str) -> list[Capability]:
    lower = model_id.lower()
    if any(hint in lower for hint in EMBEDDING_HINTS):
        return ["embedding"]
    if any(hint in lower for hint in NON_CHAT_HINTS):
        return []
    return ["chat", "judge"]


def _infer_context_window(model_id: str) -> int | None:
    lower = model_id.lower()
    if "gpt-4o" in lower or "gpt-4.1" in lower or "o1" in lower or "o3" in lower:
        return 128000
    if "llama3" in lower or "llama-3" in lower:
        return 128000
    if "qwen" in lower or "mistral" in lower:
        return 32768
    return None


class OpenAICompatibleAdapter(ProviderAdapter):
    """Adapter for OpenAI, Ollama, vLLM, Groq, OpenRouter, LM Studio, Together."""

    def __init__(
        self,
        base_url: str,
        api_key: str = "",
        is_ollama: bool = False,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        cleaned = base_url.strip().rstrip("/")
        self.raw_base_url = cleaned
        self.is_ollama = is_ollama
        self.api_base_url = (
            cleaned if cleaned.endswith("/v1") or not is_ollama else f"{cleaned}/v1"
        )
        self.api_key = api_key.strip()
        self._external_client = client

    def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        return headers

    def _get_client(self, timeout: float = 30.0) -> httpx.AsyncClient:
        if self._external_client is not None:
            return self._external_client
        return httpx.AsyncClient(timeout=timeout)

    async def test_connection(self) -> ProviderTestResult:
        started = time.perf_counter()
        try:
            models = await self.list_models()
            latency_ms = max(1, int((time.perf_counter() - started) * 1000))
            return ProviderTestResult(success=True, latency_ms=latency_ms, models=models)
        except Exception as exc:
            latency_ms = max(1, int((time.perf_counter() - started) * 1000))
            return ProviderTestResult(success=False, latency_ms=latency_ms, error=str(exc))

    async def list_models(self) -> list[DiscoveredModel]:
        client = self._get_client(timeout=15.0)
        close_client = self._external_client is None
        try:
            resp = await client.get(
                f"{self.api_base_url}/models",
                headers=self._headers(),
            )
            if resp.status_code == 404 and self.is_ollama:
                return await self._list_ollama_tags(client)
            if resp.status_code >= 400:
                raise ProviderError(
                    f"Provider returned HTTP {resp.status_code} listing models: {resp.text[:240]}"
                )
            payload = resp.json()
            raw_models = payload.get("data", [])
            return [
                DiscoveredModel(
                    id=str(item["id"]),
                    name=str(item.get("name") or item["id"]),
                    capabilities=_infer_capabilities(str(item["id"])),
                    context_window=_infer_context_window(str(item["id"])),
                )
                for item in raw_models
                if isinstance(item, dict)
                and item.get("id")
                and _infer_capabilities(str(item["id"]))
            ]
        except httpx.HTTPError as exc:
            raise ProviderError(f"Failed to reach {self.api_base_url}: {exc}") from exc
        finally:
            if close_client:
                await client.aclose()

    async def _list_ollama_tags(self, client: httpx.AsyncClient) -> list[DiscoveredModel]:
        root_url = self.raw_base_url.removesuffix("/v1")
        resp = await client.get(f"{root_url}/api/tags")
        if resp.status_code >= 400:
            raise ProviderError(f"Ollama returned HTTP {resp.status_code}: {resp.text[:240]}")
        payload = resp.json()
        models = payload.get("models", [])
        return [
            DiscoveredModel(
                id=str(item["name"]),
                name=str(item["name"]),
                capabilities=_infer_capabilities(str(item["name"])),
                context_window=_infer_context_window(str(item["name"])),
            )
            for item in models
            if isinstance(item, dict) and item.get("name")
        ]

    async def embed(self, texts: list[str], model: str) -> list[list[float]]:
        if not texts:
            return []
        client = self._get_client(timeout=60.0)
        close_client = self._external_client is None
        try:
            resp = await client.post(
                f"{self.api_base_url}/embeddings",
                headers=self._headers(),
                json={"model": model, "input": texts},
            )
            if resp.status_code >= 400:
                raise ProviderError(
                    f"Embedding request failed ({resp.status_code}): {resp.text[:240]}"
                )
            data = resp.json().get("data", [])
            ordered = sorted(data, key=lambda item: int(item.get("index", 0)))
            return [[float(x) for x in item["embedding"]] for item in ordered]
        except httpx.HTTPError as exc:
            raise ProviderError(f"Embedding HTTP error: {exc}") from exc
        finally:
            if close_client:
                await client.aclose()

    async def chat_complete(
        self,
        messages: list[ChatMessageInput],
        model: str,
        temperature: float = 0.1,
        max_tokens: int = 1024,
    ) -> ChatCompletionResult:
        client = self._get_client(timeout=90.0)
        close_client = self._external_client is None
        try:
            resp = await client.post(
                f"{self.api_base_url}/chat/completions",
                headers=self._headers(),
                json={
                    "model": model,
                    "messages": [{"role": m.role, "content": m.content} for m in messages],
                    "temperature": temperature,
                    "max_tokens": max_tokens,
                    "stream": False,
                },
            )
            if resp.status_code >= 400:
                raise ProviderError(
                    f"Chat completion failed ({resp.status_code}): {resp.text[:240]}"
                )
            payload: dict[str, Any] = resp.json()
            choices = payload.get("choices", [])
            if not choices:
                raise ProviderError("Provider returned empty choices.")
            content = str(choices[0].get("message", {}).get("content") or "")
            usage = payload.get("usage") or {}
            return ChatCompletionResult(
                content=content,
                model=str(payload.get("model") or model),
                prompt_tokens=int(usage.get("prompt_tokens") or 0),
                completion_tokens=int(usage.get("completion_tokens") or 0),
                total_tokens=int(usage.get("total_tokens") or 0),
            )
        except httpx.HTTPError as exc:
            raise ProviderError(f"Chat completion HTTP error: {exc}") from exc
        finally:
            if close_client:
                await client.aclose()

    async def chat_stream(
        self,
        messages: list[ChatMessageInput],
        model: str,
        temperature: float = 0.1,
        max_tokens: int = 1024,
    ) -> AsyncIterator[str]:
        client = self._get_client(timeout=120.0)
        close_client = self._external_client is None
        try:
            async with client.stream(
                "POST",
                f"{self.api_base_url}/chat/completions",
                headers=self._headers(),
                json={
                    "model": model,
                    "messages": [{"role": m.role, "content": m.content} for m in messages],
                    "temperature": temperature,
                    "max_tokens": max_tokens,
                    "stream": True,
                },
            ) as resp:
                if resp.status_code >= 400:
                    body = await resp.aread()
                    snippet = body.decode("utf-8", "ignore")[:240]
                    raise ProviderError(
                        f"Streaming failed ({resp.status_code}): {snippet}"
                    )
                async for line in resp.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    raw = line[5:].strip()
                    if not raw or raw == "[DONE]":
                        continue
                    try:
                        chunk = json.loads(raw)
                    except json.JSONDecodeError:
                        continue
                    choices = chunk.get("choices") or []
                    if not choices:
                        continue
                    delta = choices[0].get("delta") or {}
                    text = delta.get("content")
                    if isinstance(text, str) and text:
                        yield text
        except httpx.HTTPError as exc:
            raise ProviderError(f"Streaming HTTP error: {exc}") from exc
        finally:
            if close_client:
                await client.aclose()
