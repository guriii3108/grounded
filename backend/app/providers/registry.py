from collections.abc import AsyncIterator

import httpx

from app.core.security import decrypt_secret
from app.models.entities import Provider
from app.providers.anthropic_client import AnthropicAdapter
from app.providers.base import (
    ChatCompletionResult,
    ChatMessageInput,
    DiscoveredModel,
    ProviderAdapter,
    ProviderError,
    ProviderTestResult,
)
from app.providers.local_embed import (
    LOCAL_EMBED_MODEL_ID,
    LOCAL_NEURAL_MODEL_ID,
    embed_texts_local,
    has_fastembed,
)
from app.providers.openai_compat import OpenAICompatibleAdapter


class LocalBuiltinAdapter(ProviderAdapter):
    """Zero-dependency built-in embedding adapter for local/offline operation."""

    async def test_connection(self) -> ProviderTestResult:
        return ProviderTestResult(
            success=True,
            latency_ms=1,
            models=await self.list_models(),
        )

    async def list_models(self) -> list[DiscoveredModel]:
        models = [
            DiscoveredModel(
                id=LOCAL_EMBED_MODEL_ID,
                name="Grounded Local (384d)",
                capabilities=["embedding"],
            )
        ]
        if has_fastembed():
            models.insert(
                0,
                DiscoveredModel(
                    id=LOCAL_NEURAL_MODEL_ID,
                    name="BGE Small EN v1.5 (384d ONNX)",
                    capabilities=["embedding"],
                ),
            )
        return models

    async def embed(self, texts: list[str], model: str) -> list[list[float]]:
        return embed_texts_local(texts, model_id=model)

    async def chat_complete(
        self,
        messages: list[ChatMessageInput],
        model: str,
        temperature: float = 0.1,
        max_tokens: int = 1024,
    ) -> ChatCompletionResult:
        raise NotImplementedError("Built-in local provider supports embeddings only.")

    async def chat_stream(
        self,
        messages: list[ChatMessageInput],
        model: str,
        temperature: float = 0.1,
        max_tokens: int = 1024,
    ) -> AsyncIterator[str]:
        raise NotImplementedError("Built-in local provider supports embeddings only.")
        yield ""


def build_adapter(
    provider_type: str,
    base_url: str,
    api_key: str = "",
    client: httpx.AsyncClient | None = None,
) -> ProviderAdapter:
    """Instantiate the matching thin provider adapter."""
    if provider_type == "local":
        return LocalBuiltinAdapter()
    if provider_type == "anthropic":
        return AnthropicAdapter(base_url=base_url, api_key=api_key, client=client)
    if provider_type in ("openai", "ollama", "openai-compatible"):
        return OpenAICompatibleAdapter(
            base_url=base_url,
            api_key=api_key,
            is_ollama=(provider_type == "ollama"),
            client=client,
        )
    raise ProviderError(f"Unsupported provider type: {provider_type}")


def adapter_from_model(
    provider: Provider,
    encryption_key: str,
    client: httpx.AsyncClient | None = None,
) -> ProviderAdapter:
    """Create a provider adapter from a persisted Provider row."""
    if provider.type == "local":
        return LocalBuiltinAdapter()
    raw_key = (
        decrypt_secret(provider.api_key_encrypted, encryption_key)
        if provider.api_key_encrypted
        else ""
    )
    return build_adapter(
        provider_type=provider.type,
        base_url=provider.base_url,
        api_key=raw_key,
        client=client,
    )


def resolve_model_ref(
    providers: list[Provider],
    model_ref: str,
) -> tuple[Provider, str]:
    """Resolve a '<provider_type_or_id>/<model_id>' reference to a Provider row and model ID."""
    if "/" not in model_ref:
        raise ProviderError(
            f"Invalid model reference '{model_ref}'. Expected '<provider>/<model_id>'."
        )
    prefix, model_id = model_ref.split("/", 1)

    for provider in providers:
        if provider.id == prefix:
            return provider, model_id
    for provider in providers:
        if provider.type == prefix:
            return provider, model_id

    if prefix == "local":
        return (
            Provider(
                id="prov-local-builtin",
                name="Grounded Local",
                type="local",
                base_url="local://builtin",
                api_key_encrypted="",
                api_key_masked="local-no-key",
                status="connected",
                models=[],
            ),
            model_id,
        )

    raise ProviderError(f"No configured provider found matching '{prefix}' for '{model_ref}'.")


def check_judge_bias_warning(chat_model: str, judge_model: str) -> str | None:
    """Warn when generator and judge share the same provider or model family."""
    if not chat_model or not judge_model:
        return None
    chat_prefix, _, chat_name = chat_model.partition("/")
    judge_prefix, _, judge_name = judge_model.partition("/")

    if chat_prefix == judge_prefix:
        return (
            f"Self-preference bias risk: chat ({chat_model}) and judge ({judge_model}) "
            "belong to the same provider family."
        )
    if chat_name and chat_name == judge_name:
        return (
            f"Self-preference bias risk: chat and judge use the same model ({chat_name})."
        )
    return None
