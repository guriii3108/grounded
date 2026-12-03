import json
import math
import re
from dataclasses import dataclass

from app.models.entities import TestCase
from app.providers.base import ChatMessageInput, ProviderAdapter
from app.services.retrieval import RetrievedChunkItem

JUDGE_SYSTEM_PROMPT = """You are a strict RAG evaluation judge.
Score the candidate answer against the retrieved context and ground-truth reference.
Return ONLY valid JSON with keys:
- "faithfulness": float between 0.0 and 1.0 (claims must be supported by retrieved context)
- "relevance": float between 0.0 and 1.0 (how completely the answer addresses the question)
- "reasoning": concise 1-2 sentence justification explaining the scores."""


SYNTHETIC_QA_SYSTEM_PROMPT = """You are creating a RAG benchmark test case from a passage.
Generate one factual question answerable strictly from the passage and a concise answer.
Return ONLY valid JSON with keys:
- "question": string
- "expected_answer": string"""


@dataclass(slots=True)
class JudgeScore:
    faithfulness: float
    relevance: float
    reasoning: str


@dataclass(slots=True)
class GeneratedCandidate:
    question: str
    expected_answer: str
    source_chunk_id: str
    doc_name: str
    page: int
    snippet: str


def is_chunk_match(chunk: RetrievedChunkItem, case: TestCase) -> bool:
    """Check whether a retrieved chunk matches the test case ground truth."""
    if case.source_chunk_id and chunk.id == case.source_chunk_id:
        return True
    snippet = " ".join(case.snippet.lower().split())
    if len(snippet) >= 24:
        chunk_text = " ".join(chunk.text.lower().split())
        probe = snippet[:60]
        if probe in chunk_text:
            return True
    return False


def compute_retrieval_metrics(
    retrieved: list[RetrievedChunkItem],
    case: TestCase,
) -> tuple[bool, float]:
    """Return (hit, reciprocal_rank) for a single test case."""
    for rank, chunk in enumerate(retrieved, start=1):
        if is_chunk_match(chunk, case):
            return True, 1.0 / rank
    return False, 0.0


def compute_percentile(values: list[int], percentile: float) -> int:
    """Compute nearest-rank percentile (e.g. 95 for p95) on integer latencies."""
    if not values:
        return 0
    ordered = sorted(values)
    idx = max(0, min(len(ordered) - 1, math.ceil((percentile / 100.0) * len(ordered)) - 1))
    return int(ordered[idx])


def estimate_token_cost_usd(total_tokens: int, model_ref: str) -> float:
    """Estimate USD token spend based on provider/model tier."""
    lower = model_ref.lower()
    if lower.startswith("ollama/") or "local" in lower:
        return 0.0
    if "mini" in lower or "haiku" in lower:
        rate_per_1k = 0.001
    elif "opus" in lower:
        rate_per_1k = 0.03
    else:
        rate_per_1k = 0.008
    return round((total_tokens / 1000.0) * rate_per_1k, 4)


def _clamp_score(value: object, default: float = 0.0) -> float:
    try:
        if isinstance(value, (int, float, str)):
            num = float(value)
        else:
            return default
    except (TypeError, ValueError):
        return default
    if math.isnan(num):
        return default
    return max(0.0, min(1.0, round(num, 4)))


def _extract_json_object(raw_text: str) -> dict[str, object] | None:
    cleaned = raw_text.strip()
    cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
    cleaned = re.sub(r"\s*```$", "", cleaned)

    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
    if match:
        try:
            parsed = json.loads(match.group(0))
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            return None
    return None


def parse_judge_json(raw_text: str) -> JudgeScore:
    """Parse LLM-as-judge JSON output safely with clamped scores."""
    obj = _extract_json_object(raw_text)
    if obj is None:
        return JudgeScore(
            faithfulness=0.0,
            relevance=0.0,
            reasoning=f"Judge returned non-JSON output: {raw_text[:200]}",
        )
    return JudgeScore(
        faithfulness=_clamp_score(obj.get("faithfulness")),
        relevance=_clamp_score(obj.get("relevance")),
        reasoning=str(obj.get("reasoning") or "No judge reasoning provided.").strip(),
    )


async def evaluate_case_with_judge(
    adapter: ProviderAdapter,
    model_id: str,
    question: str,
    expected_answer: str,
    generated_answer: str,
    context_text: str,
) -> tuple[JudgeScore, int]:
    """Score a generated answer using an LLM judge at temperature=0."""
    prompt = (
        f"Question:\n{question}\n\n"
        f"Ground-Truth Reference Answer:\n{expected_answer}\n\n"
        f"Retrieved Context:\n{context_text}\n\n"
        f"Candidate Generated Answer:\n{generated_answer}"
    )
    completion = await adapter.chat_complete(
        messages=[
            ChatMessageInput(role="system", content=JUDGE_SYSTEM_PROMPT),
            ChatMessageInput(role="user", content=prompt),
        ],
        model=model_id,
        temperature=0.0,
        max_tokens=400,
    )
    return parse_judge_json(completion.content), completion.total_tokens


async def generate_qa_from_chunk(
    adapter: ProviderAdapter,
    model_id: str,
    chunk_id: str,
    doc_name: str,
    page: int,
    chunk_text: str,
) -> GeneratedCandidate:
    """Generate a single grounded Q/A test case candidate from a source chunk."""
    completion = await adapter.chat_complete(
        messages=[
            ChatMessageInput(role="system", content=SYNTHETIC_QA_SYSTEM_PROMPT),
            ChatMessageInput(
                role="user",
                content=f"Source: {doc_name} (page {page})\n\nPassage:\n{chunk_text}",
            ),
        ],
        model=model_id,
        temperature=0.2,
        max_tokens=350,
    )
    obj = _extract_json_object(completion.content) or {}
    question = str(obj.get("question") or "").strip()
    expected = str(obj.get("expected_answer") or "").strip()
    if not question:
        question = f"What key fact is stated on page {page} of {doc_name}?"
    if not expected:
        expected = chunk_text[:220]
    return GeneratedCandidate(
        question=question,
        expected_answer=expected,
        source_chunk_id=chunk_id,
        doc_name=doc_name,
        page=page,
        snippet=chunk_text[:320],
    )


def compute_diagnostic_insight(
    results: list[tuple[bool, float]],
) -> str:
    """Diagnose whether low-faithfulness failures stem from retrieval or synthesis."""
    low_faith = [(hit, faith) for hit, faith in results if faith < 0.8]
    if not low_faith:
        return (
            "All evaluated questions met the >=80% faithfulness threshold "
            "with strong context grounding."
        )
    with_hit = sum(1 for hit, _ in low_faith if hit)
    pct_with_hit = round((with_hit / len(low_faith)) * 100)
    if pct_with_hit >= 60:
        return (
            f"{pct_with_hit}% of low-faithfulness questions had their ground-truth chunk "
            "retrieved; failures are primarily caused by generation synthesis rather than recall."
        )
    missed_pct = 100 - pct_with_hit
    return (
        f"{missed_pct}% of low-faithfulness questions missed the ground-truth chunk during "
        "retrieval; tuning retrieval mode, chunking, or top_k should improve scores."
    )
