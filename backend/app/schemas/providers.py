from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

ProviderTypeLiteral = Literal["openai", "anthropic", "ollama", "openai-compatible"]
ProviderStatusLiteral = Literal["connected", "error", "untested"]
CapabilityLiteral = Literal["chat", "embedding", "judge"]


class ProviderModelSchema(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    name: str
    capabilities: list[CapabilityLiteral]
    context_window: int | None = Field(default=None, alias="contextWindow")


class ProviderCreateRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    name: str = Field(min_length=1, max_length=120)
    type: ProviderTypeLiteral
    base_url: str = Field(min_length=1, max_length=512, alias="baseUrl")
    api_key: str = Field(default="", alias="apiKey")
    models: list[ProviderModelSchema] | None = None
    auto_discover: bool = Field(default=True, alias="autoDiscover")


class ProviderProbeRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    type: ProviderTypeLiteral
    base_url: str = Field(min_length=1, max_length=512, alias="baseUrl")
    api_key: str = Field(default="", alias="apiKey")


class ProviderProbeResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    success: bool
    latency_ms: int = Field(alias="latencyMs")
    models: list[ProviderModelSchema] = Field(default_factory=list)
    error: str | None = None


class ProviderResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    name: str
    type: ProviderTypeLiteral
    base_url: str = Field(alias="baseUrl")
    api_key_masked: str = Field(alias="apiKeyMasked")
    status: ProviderStatusLiteral
    latency_ms: int | None = Field(default=None, alias="latencyMs")
    models_count: int = Field(alias="modelsCount")
    models: list[ProviderModelSchema] = Field(default_factory=list)


class ProviderTestResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    success: bool
    latency_ms: int = Field(alias="latencyMs")
    status: ProviderStatusLiteral
    models_count: int = Field(alias="modelsCount")
    models: list[ProviderModelSchema] = Field(default_factory=list)
    error: str | None = None


class ModelRolesSchema(BaseModel):
    chat: str
    embedding: str
    judge: str
    warning: str | None = None


class ModelRolesUpdateRequest(BaseModel):
    chat: str | None = None
    embedding: str | None = None
    judge: str | None = None
