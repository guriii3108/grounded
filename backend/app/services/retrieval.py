import math
import re
from dataclasses import dataclass
from typing import Literal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.models.entities import Chunk, CollectionIndex, Document, Provider
from app.providers.registry import adapter_from_model, resolve_model_ref

RetrievalMode = Literal["hybrid", "vector", "keyword"]
RetrievalType = Literal["vector", "keyword", "hybrid"]


@dataclass(slots=True)
class RetrievedChunkItem:
    id: str
    doc_name: str
    page: int
    text: str
    score: float
    retrieval_type: RetrievalType


def cosine_similarity(vec_a: list[float], vec_b: list[float]) -> float:
    """Compute cosine similarity between two equal-length vectors."""
    if not vec_a or not vec_b or len(vec_a) != len(vec_b):
        return 0.0
    dot = sum(a * b for a, b in zip(vec_a, vec_b, strict=True))
    norm_a = math.sqrt(sum(a * a for a in vec_a))
    norm_b = math.sqrt(sum(b * b for b in vec_b))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return dot / (norm_a * norm_b)


def _tokenize_terms(query: str) -> list[str]:
    return [t for t in re.findall(r"[a-z0-9]+", query.lower()) if len(t) > 1]


def keyword_relevance_score(query: str, text: str) -> float:
    """Lightweight portable keyword relevance score for non-Postgres backends."""
    terms = _tokenize_terms(query)
    if not terms:
        return 0.0
    lower_text = text.lower()
    matched = sum(1 for term in terms if term in lower_text)
    if matched == 0:
        return 0.0
    tf_bonus = sum(min(lower_text.count(term), 3) for term in terms)
    coverage = matched / len(terms)
    return min(1.0, 0.7 * coverage + 0.1 * (tf_bonus / len(terms)))


def reciprocal_rank_fusion(
    vector_results: list[RetrievedChunkItem],
    keyword_results: list[RetrievedChunkItem],
    top_k: int = 5,
    rrf_k: int = 60,
) -> list[RetrievedChunkItem]:
    """Fuse vector and keyword ranked lists via Reciprocal Rank Fusion (RRF)."""
    fused_scores: dict[str, float] = {}
    items_by_id: dict[str, RetrievedChunkItem] = {}
    sources_by_id: dict[str, set[str]] = {}

    for rank, item in enumerate(vector_results, start=1):
        fused_scores[item.id] = fused_scores.get(item.id, 0.0) + 1.0 / (rrf_k + rank)
        items_by_id[item.id] = item
        sources_by_id.setdefault(item.id, set()).add("vector")

    for rank, item in enumerate(keyword_results, start=1):
        fused_scores[item.id] = fused_scores.get(item.id, 0.0) + 1.0 / (rrf_k + rank)
        if item.id not in items_by_id:
            items_by_id[item.id] = item
        sources_by_id.setdefault(item.id, set()).add("keyword")

    if not fused_scores:
        return []

    max_possible = 2.0 / (rrf_k + 1)
    ranked_ids = sorted(fused_scores.keys(), key=lambda cid: fused_scores[cid], reverse=True)

    output: list[RetrievedChunkItem] = []
    for cid in ranked_ids[:top_k]:
        base = items_by_id[cid]
        src = sources_by_id[cid]
        rtype: RetrievalType = (
            "hybrid"
            if len(src) > 1
            else ("vector" if "vector" in src else "keyword")
        )
        normalized_score = min(1.0, fused_scores[cid] / max_possible)
        output.append(
            RetrievedChunkItem(
                id=base.id,
                doc_name=base.doc_name,
                page=base.page,
                text=base.text,
                score=round(normalized_score, 4),
                retrieval_type=rtype,
            )
        )
    return output


async def _embed_query(
    db: AsyncSession,
    embedding_model: str,
    query: str,
    settings: Settings,
) -> list[float]:
    providers = list((await db.execute(select(Provider))).scalars().all())
    provider, model_id = resolve_model_ref(providers, embedding_model)
    adapter = adapter_from_model(provider, settings.encryption_key)
    vectors = await adapter.embed([query], model=model_id)
    if not vectors:
        return []
    return vectors[0]


async def _vector_search(
    db: AsyncSession,
    index_id: str,
    query_vec: list[float],
    limit: int,
    score_threshold: float,
) -> list[RetrievedChunkItem]:
    if not query_vec:
        return []

    is_postgres = db.bind is not None and db.bind.dialect.name == "postgresql"
    if is_postgres:
        similarity = (1.0 - Chunk.embedding.cosine_distance(query_vec)).label("score")
        stmt = (
            select(Chunk, Document.name, similarity)
            .join(Document, Chunk.document_id == Document.id)
            .where(Chunk.index_id == index_id, Chunk.embedding.is_not(None))
            .order_by(similarity.desc())
            .limit(limit)
        )
        rows = (await db.execute(stmt)).all()
        results: list[RetrievedChunkItem] = []
        for chunk, doc_name, score in rows:
            score_val = float(score or 0.0)
            if score_val >= score_threshold:
                results.append(
                    RetrievedChunkItem(
                        id=chunk.id,
                        doc_name=doc_name,
                        page=chunk.page,
                        text=chunk.text,
                        score=round(score_val, 4),
                        retrieval_type="vector",
                    )
                )
        return results

    # Portable Python cosine similarity fallback (used in SQLite unit/API tests)
    stmt_fallback = (
        select(Chunk, Document.name)
        .join(Document, Chunk.document_id == Document.id)
        .where(Chunk.index_id == index_id, Chunk.embedding.is_not(None))
    )
    rows_fb = (await db.execute(stmt_fallback)).all()
    scored: list[RetrievedChunkItem] = []
    for chunk, doc_name in rows_fb:
        if not chunk.embedding:
            continue
        sim = cosine_similarity(query_vec, chunk.embedding)
        if sim >= score_threshold:
            scored.append(
                RetrievedChunkItem(
                    id=chunk.id,
                    doc_name=doc_name,
                    page=chunk.page,
                    text=chunk.text,
                    score=round(sim, 4),
                    retrieval_type="vector",
                )
            )
    scored.sort(key=lambda item: item.score, reverse=True)
    return scored[:limit]


async def _keyword_search(
    db: AsyncSession,
    index_id: str,
    query: str,
    limit: int,
    score_threshold: float,
) -> list[RetrievedChunkItem]:
    is_postgres = db.bind is not None and db.bind.dialect.name == "postgresql"
    if is_postgres:
        ts_query = func.websearch_to_tsquery("english", query)
        rank = func.ts_rank_cd(Chunk.tsv, ts_query).label("score")
        stmt = (
            select(Chunk, Document.name, rank)
            .join(Document, Chunk.document_id == Document.id)
            .where(Chunk.index_id == index_id, Chunk.tsv.op("@@")(ts_query))
            .order_by(rank.desc())
            .limit(limit)
        )
        rows = (await db.execute(stmt)).all()
        results: list[RetrievedChunkItem] = []
        for chunk, doc_name, score in rows:
            score_val = float(score or 0.0)
            if score_val >= score_threshold:
                results.append(
                    RetrievedChunkItem(
                        id=chunk.id,
                        doc_name=doc_name,
                        page=chunk.page,
                        text=chunk.text,
                        score=round(score_val, 4),
                        retrieval_type="keyword",
                    )
                )
        return results

    stmt_fb = (
        select(Chunk, Document.name)
        .join(Document, Chunk.document_id == Document.id)
        .where(Chunk.index_id == index_id)
    )
    rows_fb = (await db.execute(stmt_fb)).all()
    scored: list[RetrievedChunkItem] = []
    for chunk, doc_name in rows_fb:
        kw_score = keyword_relevance_score(query, chunk.text)
        if kw_score > 0.0 and kw_score >= score_threshold:
            scored.append(
                RetrievedChunkItem(
                    id=chunk.id,
                    doc_name=doc_name,
                    page=chunk.page,
                    text=chunk.text,
                    score=round(kw_score, 4),
                    retrieval_type="keyword",
                )
            )
    scored.sort(key=lambda item: item.score, reverse=True)
    return scored[:limit]


async def retrieve_chunks(
    db: AsyncSession,
    collection_id: str,
    query: str,
    retrieval_mode: RetrievalMode = "hybrid",
    top_k: int = 5,
    score_threshold: float = 0.0,
    index_id: str | None = None,
    settings: Settings | None = None,
) -> list[RetrievedChunkItem]:
    """Retrieve top-k chunks for a collection using vector, keyword, or hybrid RRF search."""
    cfg = settings or get_settings()
    if index_id:
        index = await db.get(CollectionIndex, index_id)
    else:
        stmt = (
            select(CollectionIndex)
            .where(CollectionIndex.collection_id == collection_id)
            .order_by(CollectionIndex.is_default.desc(), CollectionIndex.created_at.asc())
        )
        index = (await db.execute(stmt)).scalars().first()

    if index is None:
        return []

    candidate_limit = max(top_k * 3, 20)

    if retrieval_mode == "keyword":
        return await _keyword_search(
            db, index_id=index.id, query=query, limit=top_k, score_threshold=score_threshold
        )

    query_vec = await _embed_query(db, index.embedding_model, query, cfg)
    vector_hits = await _vector_search(
        db,
        index_id=index.id,
        query_vec=query_vec,
        limit=candidate_limit if retrieval_mode == "hybrid" else top_k,
        score_threshold=score_threshold,
    )

    if retrieval_mode == "vector":
        return vector_hits[:top_k]

    keyword_hits = await _keyword_search(
        db,
        index_id=index.id,
        query=query,
        limit=candidate_limit,
        score_threshold=0.0,
    )
    return reciprocal_rank_fusion(vector_hits, keyword_hits, top_k=top_k)
