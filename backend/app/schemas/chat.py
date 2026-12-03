from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

RetrievalModeLiteral = Literal["hybrid", "vector", "keyword"]
RetrievalTypeLiteral = Literal["vector", "keyword", "hybrid"]


class PipelineConfigCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    chunk_size: int = Field(default=512, ge=64, le=4096)
    chunk_overlap: int = Field(default=64, ge=0, le=1024)
    embedding_model: str = Field(default="openai/text-embedding-3-small", min_length=1)
    retrieval_mode: RetrievalModeLiteral = "hybrid"
    top_k: int = Field(default=5, ge=1, le=50)
    score_threshold: float = Field(default=0.0, ge=0.0, le=1.0)
    chat_model: str = Field(default="openai/gpt-4o", min_length=1)
    temperature: float = Field(default=0.1, ge=0.0, le=2.0)
    system_prompt_template: str = Field(default="Grounded-Strict-v1", min_length=1)


class PipelineConfigResponse(BaseModel):
    id: str
    name: str
    chunk_size: int
    chunk_overlap: int
    embedding_model: str
    retrieval_mode: RetrievalModeLiteral
    top_k: int
    score_threshold: float
    chat_model: str
    temperature: float
    system_prompt_template: str
    is_locked: bool = False


class RetrievedChunkSchema(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    doc_name: str = Field(alias="docName")
    page: int
    text: str
    score: float
    retrieval_type: RetrievalTypeLiteral = Field(alias="retrievalType")
    is_ground_truth: bool | None = Field(default=None, alias="isGroundTruth")
    is_cited: bool | None = Field(default=None, alias="isCited")


class ChatMessageResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    role: Literal["user", "assistant"]
    content: str
    citations: list[int] | None = None
    latency_ms: int | None = Field(default=None, alias="latencyMs")
    tokens: int | None = None
    retrieved_chunks: list[RetrievedChunkSchema] | None = Field(
        default=None, alias="retrievedChunks"
    )
    is_not_found: bool | None = Field(default=None, alias="isNotFound")
    created_at: datetime = Field(alias="createdAt")


class ConversationResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    collection_id: str = Field(alias="collectionId")
    title: str
    created_at: datetime = Field(alias="createdAt")
    messages: list[ChatMessageResponse] = Field(default_factory=list)


class ChatRuntimeConfig(BaseModel):
    retrieval_mode: RetrievalModeLiteral = "hybrid"
    top_k: int = Field(default=5, ge=1, le=50)
    score_threshold: float = Field(default=0.0, ge=0.0, le=1.0)
    chat_model: str = Field(default="openai/gpt-4o", min_length=1)
    temperature: float = Field(default=0.1, ge=0.0, le=2.0)
    system_prompt_template: str = Field(default="Grounded-Strict-v1", min_length=1)
    index_id: str | None = None


class ChatRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    query: str = Field(min_length=1, max_length=4000)
    conversation_id: str | None = Field(default=None, alias="conversationId")
    config: ChatRuntimeConfig = Field(default_factory=ChatRuntimeConfig)
