from abc import ABC, abstractmethod
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Literal

Capability = Literal["chat", "embedding", "judge"]


@dataclass(slots=True)
class DiscoveredModel:
    id: str
    name: str
    capabilities: list[Capability]
    context_window: int | None = None


@dataclass(slots=True)
class ChatMessageInput:
    role: Literal["system", "user", "assistant"]
    content: str


@dataclass(slots=True)
class ChatCompletionResult:
    content: str
    model: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0


@dataclass(slots=True)
class ProviderTestResult:
    success: bool
    latency_ms: int
    models: list[DiscoveredModel] = field(default_factory=list)
    error: str | None = None


class ProviderError(RuntimeError):
    """Raised when an upstream LLM/embedding provider request fails."""


class ProviderAdapter(ABC):
    """Minimal provider interface covering OpenAI-compatible and Anthropic APIs."""

    @abstractmethod
    async def test_connection(self) -> ProviderTestResult:
        """Verify endpoint reachability, auth, and latency."""

    @abstractmethod
    async def list_models(self) -> list[DiscoveredModel]:
        """List available models from the provider."""

    @abstractmethod
    async def embed(self, texts: list[str], model: str) -> list[list[float]]:
        """Generate dense vector embeddings for a batch of texts."""

    @abstractmethod
    async def chat_complete(
        self,
        messages: list[ChatMessageInput],
        model: str,
        temperature: float = 0.1,
        max_tokens: int = 1024,
    ) -> ChatCompletionResult:
        """Execute a non-streaming chat completion."""

    @abstractmethod
    def chat_stream(
        self,
        messages: list[ChatMessageInput],
        model: str,
        temperature: float = 0.1,
        max_tokens: int = 1024,
    ) -> AsyncIterator[str]:
        """Stream text tokens from a chat completion."""
