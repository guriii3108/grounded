import json
import time
import uuid
from collections.abc import AsyncIterator
from typing import Annotated, Any, cast

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.models.entities import Collection, Conversation, Message, PipelineConfig, Provider
from app.providers.base import ChatMessageInput
from app.providers.registry import adapter_from_model, resolve_model_ref
from app.schemas.chat import (
    ChatMessageResponse,
    ChatRequest,
    ConversationResponse,
    PipelineConfigCreateRequest,
    PipelineConfigResponse,
    RetrievalModeLiteral,
    RetrievalTypeLiteral,
    RetrievedChunkSchema,
)
from app.services.chat import build_rag_messages, detect_not_found, extract_citations
from app.services.retrieval import RetrievedChunkItem, retrieve_chunks

router = APIRouter(tags=["chat"])


def _to_config_response(cfg: PipelineConfig) -> PipelineConfigResponse:
    return PipelineConfigResponse(
        id=cfg.id,
        name=cfg.name,
        chunk_size=cfg.chunk_size,
        chunk_overlap=cfg.chunk_overlap,
        embedding_model=cfg.embedding_model,
        retrieval_mode=cast(RetrievalModeLiteral, cfg.retrieval_mode),
        top_k=cfg.top_k,
        score_threshold=cfg.score_threshold,
        chat_model=cfg.chat_model,
        temperature=cfg.temperature,
        system_prompt_template=cfg.system_prompt_template,
        is_locked=cfg.is_locked,
    )


def _to_chunk_schema(
    chunk: RetrievedChunkItem,
    is_cited: bool | None = None,
) -> RetrievedChunkSchema:
    return RetrievedChunkSchema(
        id=chunk.id,
        doc_name=chunk.doc_name,
        page=chunk.page,
        text=chunk.text,
        score=chunk.score,
        retrieval_type=chunk.retrieval_type,
        is_cited=is_cited,
    )


def _to_message_response(msg: Message) -> ChatMessageResponse:
    chunks_raw = msg.retrieved_chunks or []
    chunks = [
        RetrievedChunkSchema(
            id=str(c["id"]),
            doc_name=str(c.get("docName") or c.get("doc_name") or ""),
            page=int(c.get("page") or 1),
            text=str(c.get("text") or ""),
            score=float(c.get("score") or 0.0),
            retrieval_type=cast(
                RetrievalTypeLiteral, c.get("retrievalType") or c.get("retrieval_type") or "hybrid"
            ),
            is_ground_truth=c.get("isGroundTruth"),
            is_cited=c.get("isCited"),
        )
        for c in chunks_raw
    ]
    return ChatMessageResponse(
        id=msg.id,
        role=cast(Any, msg.role),
        content=msg.content,
        citations=msg.citations,
        latency_ms=msg.latency_ms,
        tokens=msg.tokens,
        retrieved_chunks=chunks if msg.retrieved_chunks is not None else None,
        is_not_found=msg.is_not_found if msg.role == "assistant" else None,
        created_at=msg.created_at,
    )


def _sse_event(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


@router.get("/pipeline-configs", response_model=list[PipelineConfigResponse])
async def list_pipeline_configs(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[PipelineConfigResponse]:
    """List saved pipeline configurations."""
    rows = (
        await db.execute(select(PipelineConfig).order_by(PipelineConfig.created_at.desc()))
    ).scalars().all()
    return [_to_config_response(row) for row in rows]


@router.post(
    "/pipeline-configs",
    response_model=PipelineConfigResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_pipeline_config(
    payload: PipelineConfigCreateRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> PipelineConfigResponse:
    """Create a new versioned pipeline configuration."""
    if payload.chunk_overlap >= payload.chunk_size:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="chunk_overlap must be smaller than chunk_size.",
        )
    cfg = PipelineConfig(
        id=f"cfg-{uuid.uuid4().hex[:12]}",
        name=payload.name.strip(),
        chunk_size=payload.chunk_size,
        chunk_overlap=payload.chunk_overlap,
        embedding_model=payload.embedding_model.strip(),
        retrieval_mode=payload.retrieval_mode,
        top_k=payload.top_k,
        score_threshold=payload.score_threshold,
        chat_model=payload.chat_model.strip(),
        temperature=payload.temperature,
        system_prompt_template=payload.system_prompt_template.strip(),
        is_locked=False,
    )
    db.add(cfg)
    await db.commit()
    await db.refresh(cfg)
    return _to_config_response(cfg)


@router.get(
    "/collections/{collection_id}/conversations",
    response_model=list[ConversationResponse],
    response_model_by_alias=True,
)
async def list_conversations(
    collection_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[ConversationResponse]:
    """Return persisted conversations and messages for a collection."""
    col = await db.get(Collection, collection_id)
    if col is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Collection not found")

    stmt = (
        select(Conversation)
        .where(Conversation.collection_id == collection_id)
        .options(selectinload(Conversation.messages))
        .order_by(Conversation.created_at.desc())
    )
    convos = (await db.execute(stmt)).scalars().all()
    results: list[ConversationResponse] = []
    for convo in convos:
        msgs = sorted(convo.messages, key=lambda m: m.created_at)
        results.append(
            ConversationResponse(
                id=convo.id,
                collection_id=convo.collection_id,
                title=convo.title,
                created_at=convo.created_at,
                messages=[_to_message_response(m) for m in msgs],
            )
        )
    return results


@router.delete(
    "/collections/{collection_id}/conversations/{conversation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_conversation(
    collection_id: str,
    conversation_id: str,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> Response:
    """Delete a conversation and all its persisted messages."""
    convo = await db.get(Conversation, conversation_id)
    if convo is None or convo.collection_id != collection_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found")
    await db.delete(convo)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/collections/{collection_id}/chat")
async def chat_stream(
    collection_id: str,
    payload: ChatRequest,
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> StreamingResponse:
    """Retrieve grounded chunks and stream an answer with inline citations over SSE."""
    col = await db.get(Collection, collection_id)
    if col is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Collection not found")

    # Load or create conversation
    convo: Conversation | None = None
    history: list[ChatMessageInput] = []
    if payload.conversation_id:
        stmt = (
            select(Conversation)
            .where(Conversation.id == payload.conversation_id)
            .options(selectinload(Conversation.messages))
        )
        convo = (await db.execute(stmt)).scalar_one_or_none()
        if convo is None or convo.collection_id != collection_id:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found"
            )
        for prev in sorted(convo.messages, key=lambda m: m.created_at)[-6:]:
            if prev.role in ("user", "assistant"):
                history.append(
                    ChatMessageInput(role=cast(Any, prev.role), content=prev.content)
                )
    else:
        convo = Conversation(
            id=f"conv-{uuid.uuid4().hex[:12]}",
            collection_id=collection_id,
            title=payload.query.strip()[:80] or "Grounded Chat",
        )
        db.add(convo)
        await db.flush()

    user_msg = Message(
        id=f"msg-{uuid.uuid4().hex[:12]}",
        conversation_id=convo.id,
        role="user",
        content=payload.query.strip(),
    )
    db.add(user_msg)
    await db.commit()

    convo_id = convo.id
    user_msg_id = user_msg.id

    async def event_generator() -> AsyncIterator[str]:
        started = time.perf_counter()
        try:
            chunks = await retrieve_chunks(
                db=db,
                collection_id=collection_id,
                query=payload.query.strip(),
                retrieval_mode=payload.config.retrieval_mode,
                top_k=payload.config.top_k,
                score_threshold=payload.config.score_threshold,
                index_id=payload.config.index_id,
                settings=settings,
            )

            initial_chunk_schemas = [
                _to_chunk_schema(c).model_dump(by_alias=True, exclude_none=True)
                for c in chunks
            ]
            yield _sse_event(
                "meta",
                {
                    "conversationId": convo_id,
                    "userMessageId": user_msg_id,
                    "retrievedChunks": initial_chunk_schemas,
                },
            )

            collected_tokens: list[str] = []
            if not chunks:
                fallback_text = (
                    "Not found in the documents. No retrieved passages matched the "
                    "configured threshold for this query."
                )
                collected_tokens.append(fallback_text)
                yield _sse_event("token", {"text": fallback_text})
            else:
                providers = list((await db.execute(select(Provider))).scalars().all())
                provider, model_id = resolve_model_ref(providers, payload.config.chat_model)
                adapter = adapter_from_model(provider, settings.encryption_key)
                rag_messages = build_rag_messages(
                    query=payload.query.strip(),
                    chunks=chunks,
                    history=history,
                    template=payload.config.system_prompt_template,
                )

                async for token in adapter.chat_stream(
                    messages=rag_messages,
                    model=model_id,
                    temperature=payload.config.temperature,
                ):
                    if await request.is_disconnected():
                        return
                    collected_tokens.append(token)
                    yield _sse_event("token", {"text": token})

            full_text = "".join(collected_tokens).strip()
            citations = extract_citations(full_text, max_index=len(chunks))
            is_not_found = detect_not_found(full_text) or len(chunks) == 0
            latency_ms = max(1, int((time.perf_counter() - started) * 1000))
            approx_tokens = max(1, len(full_text.split()))

            final_chunks = [
                _to_chunk_schema(c, is_cited=(idx in citations)).model_dump(
                    by_alias=True, exclude_none=True
                )
                for idx, c in enumerate(chunks, start=1)
            ]

            assistant_msg = Message(
                id=f"msg-{uuid.uuid4().hex[:12]}",
                conversation_id=convo_id,
                role="assistant",
                content=full_text,
                citations=citations,
                retrieved_chunks=final_chunks,
                latency_ms=latency_ms,
                tokens=approx_tokens,
                is_not_found=is_not_found,
            )
            db.add(assistant_msg)
            await db.commit()
            await db.refresh(assistant_msg)

            done_payload = _to_message_response(assistant_msg).model_dump(
                by_alias=True, mode="json"
            )
            yield _sse_event("done", {"message": done_payload})
        except Exception as exc:
            yield _sse_event("error", {"detail": str(exc)})

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
