import pytest

from app.providers.base import ChatMessageInput
from app.services.chat import build_rag_messages, detect_not_found, extract_citations
from app.services.retrieval import (
    RetrievedChunkItem,
    cosine_similarity,
    keyword_relevance_score,
    reciprocal_rank_fusion,
)


def test_cosine_similarity_cases() -> None:
    assert cosine_similarity([1.0, 0.0], [1.0, 0.0]) == pytest.approx(1.0)
    assert cosine_similarity([1.0, 0.0], [0.0, 1.0]) == pytest.approx(0.0)
    assert cosine_similarity([], []) == 0.0
    assert cosine_similarity([1.0], [1.0, 2.0]) == 0.0


def test_reciprocal_rank_fusion_boosts_overlap() -> None:
    v1 = RetrievedChunkItem("c1", "doc.pdf", 1, "chunk one", 0.9, "vector")
    v2 = RetrievedChunkItem("c2", "doc.pdf", 2, "chunk two", 0.8, "vector")
    k1 = RetrievedChunkItem("c2", "doc.pdf", 2, "chunk two", 0.7, "keyword")
    k2 = RetrievedChunkItem("c3", "doc.pdf", 3, "chunk three", 0.6, "keyword")

    fused = reciprocal_rank_fusion([v1, v2], [k1, k2], top_k=3)
    assert [item.id for item in fused] == ["c2", "c1", "c3"]
    assert fused[0].retrieval_type == "hybrid"
    assert fused[1].retrieval_type == "vector"
    assert fused[2].retrieval_type == "keyword"


def test_keyword_relevance_score() -> None:
    score = keyword_relevance_score(
        "Apple Services revenue",
        "Apple Services net sales revenue grew",
    )
    assert score > 0.5
    assert keyword_relevance_score("Apple", "Microsoft Azure") == 0.0


def test_extract_citations_and_not_found() -> None:
    assert extract_citations("Revenue grew [2], beating prior [1] and [2] and [99].", 3) == [2, 1]
    assert detect_not_found("Not found in the documents.") is True
    assert detect_not_found("Services revenue was $96B [1].") is False


def test_build_rag_messages_includes_context_and_history() -> None:
    chunks = [RetrievedChunkItem("c1", "10k.pdf", 12, "Services grew 13%.", 0.91, "hybrid")]
    history = [ChatMessageInput(role="user", content="Hello")]
    msgs = build_rag_messages("What grew?", chunks, history=history)

    assert msgs[0].role == "system"
    assert "[1] Source: 10k.pdf (page 12)" in msgs[0].content
    assert msgs[-1].role == "user"
    assert msgs[-1].content == "What grew?"
