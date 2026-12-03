from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.chat import PipelineConfigResponse, RetrievedChunkSchema

TestSetSourceLiteral = Literal["generated", "imported", "manual"]
EvalRunStatusLiteral = Literal["queued", "running", "completed", "failed", "cancelled"]


class TestCaseCreateRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    question: str = Field(min_length=1)
    expected_answer: str = Field(alias="expectedAnswer", min_length=1)
    source_chunk_id: str = Field(default="", alias="sourceChunkId")
    doc_name: str = Field(default="", alias="docName")
    page: int = Field(default=1, ge=1)
    snippet: str = Field(default="")


class TestCaseResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    question: str
    expected_answer: str = Field(alias="expectedAnswer")
    source_chunk_id: str = Field(alias="sourceChunkId")
    doc_name: str = Field(alias="docName")
    page: int
    snippet: str


class TestSetCreateRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    name: str = Field(min_length=1, max_length=200)
    collection_id: str = Field(alias="collectionId", min_length=1)
    source: TestSetSourceLiteral = "manual"
    cases: list[TestCaseCreateRequest] = Field(default_factory=list)


class TestSetImportRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    format: Literal["json", "csv"] = "json"
    cases: list[TestCaseCreateRequest] = Field(default_factory=list)
    csv_content: str = Field(default="", alias="csvContent")


class TestSetGenerateRequest(BaseModel):
    count: int = Field(default=5, ge=1, le=50)
    model: str = Field(default="openai/gpt-4o", min_length=1)
    commit: bool = False


class TestSetResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    name: str
    collection_id: str = Field(alias="collectionId")
    collection_name: str = Field(alias="collectionName")
    source: TestSetSourceLiteral
    case_count: int = Field(alias="caseCount")
    created_at: datetime = Field(alias="createdAt")
    cases: list[TestCaseResponse] = Field(default_factory=list)


class EvalRunCreateRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    name: str | None = Field(default=None, max_length=200)
    collection_id: str = Field(alias="collectionId", min_length=1)
    test_set_id: str = Field(alias="testSetId", min_length=1)
    config_id: str = Field(alias="configId", min_length=1)
    judge_model: str = Field(alias="judgeModel", min_length=1)


class EvalResultResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    question_id: str = Field(alias="questionId")
    question: str
    expected_answer: str = Field(alias="expectedAnswer")
    retrieved_hit: bool = Field(alias="retrievedHit")
    faithfulness: float
    relevance: float
    latency_ms: int = Field(alias="latencyMs")
    generated_answer: str = Field(alias="generatedAnswer")
    citations: list[int] = Field(default_factory=list)
    retrieved_chunks: list[RetrievedChunkSchema] = Field(
        default_factory=list, alias="retrievedChunks"
    )
    judge_reasoning: str = Field(alias="judgeReasoning")


class EvalRunResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    name: str
    collection_id: str = Field(alias="collectionId")
    collection_name: str = Field(alias="collectionName")
    test_set_id: str = Field(alias="testSetId")
    test_set_name: str = Field(alias="testSetName")
    config: PipelineConfigResponse
    judge_model: str = Field(alias="judgeModel")
    status: EvalRunStatusLiteral
    progress_percent: int | None = Field(default=None, alias="progressPercent")
    recall_at_k: float = Field(alias="recallAtK")
    mrr: float
    faithfulness: float
    answer_relevance: float = Field(alias="answerRelevance")
    p95_latency_ms: int = Field(alias="p95LatencyMs")
    token_cost_usd: float = Field(alias="tokenCostUsd")
    started_at: datetime = Field(alias="startedAt")
    completed_at: datetime | None = Field(default=None, alias="completedAt")
    results: list[EvalResultResponse] = Field(default_factory=list)
    diagnostic_insight: str | None = Field(default=None, alias="diagnosticInsight")


class ConfigDiffItem(BaseModel):
    key: str
    value_a: str = Field(alias="valueA")
    value_b: str = Field(alias="valueB")


class AggregateDeltas(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    recall_at_k: float = Field(alias="recallAtK")
    faithfulness: float
    answer_relevance: float = Field(alias="answerRelevance")
    mrr: float
    p95_latency_ms: int = Field(alias="p95LatencyMs")
    token_cost_usd: float = Field(alias="tokenCostUsd")


class PairedComparisonRow(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    question_id: str = Field(alias="questionId")
    question: str
    res_a: EvalResultResponse = Field(alias="resA")
    res_b: EvalResultResponse = Field(alias="resB")
    delta_faithfulness: float = Field(alias="deltaFaithfulness")
    delta_relevance: float = Field(alias="deltaRelevance")
    delta_latency_ms: int = Field(alias="deltaLatencyMs")


class CompareResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    run_a: EvalRunResponse = Field(alias="runA")
    run_b: EvalRunResponse = Field(alias="runB")
    different_test_sets: bool = Field(alias="differentTestSets")
    different_judges: bool = Field(alias="differentJudges")
    config_diffs: list[ConfigDiffItem] = Field(default_factory=list, alias="configDiffs")
    aggregate_deltas: AggregateDeltas = Field(alias="aggregateDeltas")
    paired_results: list[PairedComparisonRow] = Field(
        default_factory=list, alias="pairedResults"
    )
