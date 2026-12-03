from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

DocumentTypeLiteral = Literal["pdf", "docx", "md", "txt", "url"]
DocumentStatusLiteral = Literal["queued", "processing", "ready", "failed"]
JobTypeLiteral = Literal["ingestion", "eval"]
JobStatusLiteral = Literal["running", "completed", "failed"]


class DocumentResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    name: str
    type: DocumentTypeLiteral
    size_bytes: int = Field(alias="sizeBytes")
    pages: int
    chunks_count: int = Field(alias="chunksCount")
    status: DocumentStatusLiteral
    progress_percent: int | None = Field(default=None, alias="progressPercent")
    error_message: str | None = Field(default=None, alias="errorMessage")
    added_at: datetime = Field(alias="addedAt")


class CollectionIndexResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    name: str
    chunk_size: int = Field(alias="chunkSize")
    chunk_overlap: int = Field(alias="chunkOverlap")
    embedding_model: str = Field(alias="embeddingModel")
    dimension: int
    doc_count: int = Field(alias="docCount")
    chunk_count: int = Field(alias="chunkCount")
    is_default: bool = Field(alias="isDefault")
    created_at: datetime = Field(alias="createdAt")


class CollectionResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    name: str
    description: str
    documents_count: int = Field(alias="documentsCount")
    chunks_count: int = Field(alias="chunksCount")
    last_indexed_at: datetime = Field(alias="lastIndexedAt")
    active_embedding_model: str = Field(alias="activeEmbeddingModel")
    indexes: list[CollectionIndexResponse] = Field(default_factory=list)
    documents: list[DocumentResponse] = Field(default_factory=list)


class CollectionCreateRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    name: str = Field(min_length=1, max_length=200)
    description: str = Field(default="")
    embedding_model: str = Field(
        default="openai/text-embedding-3-small",
        alias="embeddingModel",
        min_length=1,
        max_length=256,
    )
    chunk_size: int = Field(default=512, alias="chunkSize", ge=64, le=4096)
    chunk_overlap: int = Field(default=64, alias="chunkOverlap", ge=0, le=1024)


class CollectionUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = None


class CollectionIndexCreateRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    name: str = Field(min_length=1, max_length=200)
    chunk_size: int = Field(default=512, alias="chunkSize", ge=64, le=4096)
    chunk_overlap: int = Field(default=64, alias="chunkOverlap", ge=0, le=1024)
    embedding_model: str = Field(alias="embeddingModel", min_length=1, max_length=256)
    set_as_default: bool = Field(default=True, alias="setAsDefault")


class DocumentUrlCreateRequest(BaseModel):
    url: str = Field(min_length=1, max_length=1024)
    name: str | None = Field(default=None, max_length=512)


class BackgroundJobResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    type: JobTypeLiteral
    title: str
    target: str
    progress: int
    status: JobStatusLiteral
    started_at: datetime = Field(alias="startedAt")
