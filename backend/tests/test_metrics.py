import pytest

from app.models.entities import TestCase as EvalTestCase
from app.services.evaluator import (
    compute_diagnostic_insight,
    compute_percentile,
    compute_retrieval_metrics,
    estimate_token_cost_usd,
    parse_judge_json,
)
from app.services.retrieval import RetrievedChunkItem


def test_retrieval_metrics_id_and_snippet_matching() -> None:
    case = EvalTestCase(
        id="tc-1",
        test_set_id="ts-1",
        question="What was revenue?",
        expected_answer="$96B",
        source_chunk_id="chk-target",
        doc_name="10k.pdf",
        page=10,
        snippet="Services net sales reached $96,169 million in fiscal 2025.",
    )
    chunks = [
        RetrievedChunkItem("chk-other", "10k.pdf", 2, "Unrelated text", 0.9, "vector"),
        RetrievedChunkItem("chk-target", "10k.pdf", 10, "Services net sales...", 0.8, "hybrid"),
    ]
    hit, rr = compute_retrieval_metrics(chunks, case)
    assert hit is True
    assert rr == pytest.approx(0.5)

    # Snippet match when source_chunk_id is blank
    manual_case = EvalTestCase(
        id="tc-2",
        test_set_id="ts-1",
        question="What was revenue?",
        expected_answer="$96B",
        source_chunk_id="",
        doc_name="10k.pdf",
        page=10,
        snippet="Services net sales reached $96,169 million in fiscal 2025.",
    )
    hit2, rr2 = compute_retrieval_metrics(
        [
            RetrievedChunkItem(
                "chk-any",
                "10k.pdf",
                10,
                "In the period, Services net sales reached $96,169 million in fiscal 2025.",
                0.85,
                "hybrid",
            )
        ],
        manual_case,
    )
    assert hit2 is True
    assert rr2 == pytest.approx(1.0)


def test_percentile_and_cost_estimation() -> None:
    assert compute_percentile([], 95.0) == 0
    assert compute_percentile([100, 200, 300, 400, 1000], 95.0) == 1000
    assert estimate_token_cost_usd(2000, "ollama/llama3.3:70b") == 0.0
    assert estimate_token_cost_usd(1000, "openai/gpt-4o-mini") == pytest.approx(0.001)
    assert estimate_token_cost_usd(1000, "openai/gpt-4o") == pytest.approx(0.008)


def test_parse_judge_json_handles_fences_and_clamping() -> None:
    fenced = '```json\n{"faithfulness": 1.4, "relevance": 0.85, "reasoning": "Grounded."}\n```'
    score = parse_judge_json(fenced)
    assert score.faithfulness == 1.0
    assert score.relevance == 0.85
    assert score.reasoning == "Grounded."

    bad = parse_judge_json("not valid json at all")
    assert bad.faithfulness == 0.0
    assert "non-JSON" in bad.reasoning


def test_diagnostic_insight_identifies_synthesis_vs_retrieval() -> None:
    synth = compute_diagnostic_insight([(True, 0.5), (True, 0.6), (False, 0.4)])
    assert "generation synthesis" in synth

    retr = compute_diagnostic_insight([(False, 0.3), (False, 0.5), (True, 0.95)])
    assert "retrieval" in retr

    passing = compute_diagnostic_insight([(True, 0.9), (True, 0.85)])
    assert ">=80%" in passing
