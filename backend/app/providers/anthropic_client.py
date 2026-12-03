import json
import time
from collections.abc import AsyncIterator
from typing import Any

import httpx

from app.providers.base import (
    ChatCompletionResult,
    ChatMessageInput,
    DiscoveredModel,
    ProviderAdapter,
    ProviderError,
    ProviderTestResult,
)

ANTHROPIC_VERSION = "2023-06-01"

FALLBACK_ANTHROPIC_MODELS: list[DiscoveredModel] = [
    DiscoveredModel(
        id="claude-3-7-sonnet",
        name="Claude 3.7 Sonnet",
        capabilities=["chat", "judge"],
        context_window=200000,
    ),
    DiscoveredModel(
        id="claude-3-5-haiku",
        name="Claude 3.5 Haiku",
        capabilities=["chat", "judge"],
        context_window=200000,
    ),
]


class AnthropicAdapter(ProviderAdapter):
    """Native adapter for Anthropic Messages API."""

    def __init__(
        self,
        base_url: str = "https://api.anthropic.com/v1",
        api_key: str = "",
        client: httpx.AsyncClient | None = None,
    ) -> None:
        cleaned = base_url.strip().rstrip("/")
        self.api_base_url = cleaned if cleaned.endswith("/v1") else f"{cleaned}/v1"
        self.api_key = api_key.strip()
        self._external_client = client

    def _headers(self) -> dict[str, str]:
        return {
            "Content-Type": "application/json",
            "x-api-key": self.api_key,
            "anthropic-version": ANTHROPIC_VERSION,
        }

    def _get_client(self, timeout: float = 30.0) -> httpx.AsyncClient:
        if self._external_client is not None:
            return self._external_client
        return httpx.AsyncClient(timeout=timeout)

    @staticmethod
    def _split_messages(
        messages: list[ChatMessageInput],
    ) -> tuple[str | None, list[dict[str, str]]]:
        system_parts = [m.content for m in messages if m.role == "system" and m.content]
        convo = [
            {"role": m.role, "content": m.content}
            for m in messages
            if m.role in ("user", "assistant")
        ]
        return ("\n\n".join(system_parts) if system_parts else None, convo)

    async def test_connection(self) -> ProviderTestResult:
        started = time.perf_counter()
        if not self.api_key:
            return ProviderTestResult(
                success=False,
                latency_ms=1,
                error="Anthropic requires an API key.",
            )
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
            if resp.status_code == 404:
                return list(FALLBACK_ANTHROPIC_MODELS)
            if resp.status_code >= 400:
                raise ProviderError(
                    f"Anthropic returned HTTP {resp.status_code}: {resp.text[:240]}"
                )
            payload = resp.json()
            raw_models = payload.get("data", [])
            discovered = [
                DiscoveredModel(
                    id=str(item["id"]),
                    name=str(item.get("display_name") or item["id"]),
                    capabilities=["chat", "judge"],
                    context_window=200000,
                )
                for item in raw_models
                if isinstance(item, dict) and item.get("id")
            ]
            return discovered or list(FALLBACK_ANTHROPIC_MODELS)
        except httpx.HTTPError as exc:
            raise ProviderError(f"Failed to reach Anthropic API: {exc}") from exc
        finally:
            if close_client:
                await client.aclose()

    async def embed(self, texts: list[str], model: str) -> list[list[float]]:
        raise NotImplementedError(
            "Anthropic does not offer an embeddings endpoint; "
            "use OpenAI, Ollama, or OpenAI-compatible."
        )

    async def chat_complete(
        self,
        messages: list[ChatMessageInput],
        model: str,
        temperature: float = 0.1,
        max_tokens: int = 1024,
    ) -> ChatCompletionResult:
        system_prompt, convo = self._split_messages(messages)
        body: dict[str, Any] = {
            "model": model,
            "messages": convo,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if system_prompt:
            body["system"] = system_prompt

        client = self._get_client(timeout=90.0)
        close_client = self._external_client is None
        try:
            resp = await client.post(
                f"{self.api_base_url}/messages",
                headers=self._headers(),
                json=body,
            )
            if resp.status_code >= 400:
                raise ProviderError(
                    f"Anthropic completion failed ({resp.status_code}): {resp.text[:240]}"
                )
            payload: dict[str, Any] = resp.json()
            blocks = payload.get("content", [])
            text = "".join(
                str(b.get("text", ""))
                for b in blocks
                if isinstance(b, dict) and b.get("type") == "text"
            )
            usage = payload.get("usage") or {}
            input_tokens = int(usage.get("input_tokens") or 0)
            output_tokens = int(usage.get("output_tokens") or 0)
            return ChatCompletionResult(
                content=text,
                model=str(payload.get("model") or model),
                prompt_tokens=input_tokens,
                completion_tokens=output_tokens,
                total_tokens=input_tokens + output_tokens,
            )
        except httpx.HTTPError as exc:
            raise ProviderError(f"Anthropic HTTP error: {exc}") from exc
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
        system_prompt, convo = self._split_messages(messages)
        body: dict[str, Any] = {
            "model": model,
            "messages": convo,
            "temperature": temperature,
            "max_tokens": max_tokens,
            "stream": True,
        }
        if system_prompt:
            body["system"] = system_prompt

        client = self._get_client(timeout=120.0)
        close_client = self._external_client is None
        try:
            async with client.stream(
                "POST",
                f"{self.api_base_url}/messages",
                headers=self._headers(),
                json=body,
            ) as resp:
                if resp.status_code >= 400:
                    err = await resp.aread()
                    raise ProviderError(
                        f"Anthropic streaming failed ({resp.status_code}): "
                        f"{err.decode('utf-8', 'ignore')[:240]}"
                    )
                async for line in resp.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    raw = line[5:].strip()
                    if not raw:
                        continue
                    try:
                        event = json.loads(raw)
                    except json.JSONDecodeError:
                        continue
                    if event.get("type") == "content_block_delta":
                        delta = event.get("delta") or {}
                        text = delta.get("text")
                        if isinstance(text, str) and text:
                            yield text
        except httpx.HTTPError as exc:
            raise ProviderError(f"Anthropic streaming error: {exc}") from exc
        finally:
            if close_client:
                await client.aclose()
