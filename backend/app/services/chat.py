import re

from app.providers.base import ChatMessageInput
from app.services.retrieval import RetrievedChunkItem

SYSTEM_PROMPTS: dict[str, str] = {
    "Grounded-Strict-v1": (
        "You are Grounded, a precise citation-first assistant. "
        "Answer ONLY using the numbered source passages provided in the context. "
        "Cite every factual claim inline with bracketed numbers like [1] or [2] matching the "
        "passage index. If the provided passages do not contain enough information to answer "
        'the question, reply exactly: "Not found in the documents." Do not fabricate facts.'
    ),
    "Grounded-Concise-v1": (
        "You are Grounded. Provide concise, direct answers grounded strictly in the numbered "
        "source passages below. Always include inline citations like [1]. "
        'If unsupported by the passages, reply: "Not found in the documents."'
    ),
}


def format_context_block(chunks: list[RetrievedChunkItem]) -> str:
    """Format retrieved chunks as numbered passages for grounded prompting."""
    if not chunks:
        return "(No passages retrieved.)"
    lines: list[str] = []
    for idx, chunk in enumerate(chunks, start=1):
        lines.append(
            f"[{idx}] Source: {chunk.doc_name} (page {chunk.page})\n{chunk.text}"
        )
    return "\n\n".join(lines)


def build_rag_messages(
    query: str,
    chunks: list[RetrievedChunkItem],
    history: list[ChatMessageInput] | None = None,
    template: str = "Grounded-Strict-v1",
) -> list[ChatMessageInput]:
    """Assemble system, conversation history, and grounded user prompt messages."""
    system_instruction = SYSTEM_PROMPTS.get(template, SYSTEM_PROMPTS["Grounded-Strict-v1"])
    context_block = format_context_block(chunks)

    messages: list[ChatMessageInput] = [
        ChatMessageInput(
            role="system",
            content=f"{system_instruction}\n\nRetrieved Context:\n{context_block}",
        )
    ]
    if history:
        messages.extend(history[-6:])
    messages.append(ChatMessageInput(role="user", content=query))
    return messages


def extract_citations(text: str, max_index: int) -> list[int]:
    """Extract unique 1-based bracketed citations [n] in order of appearance."""
    seen: set[int] = set()
    ordered: list[int] = []
    for match in re.finditer(r"\[(\d+)\]", text):
        num = int(match.group(1))
        if 1 <= num <= max_index and num not in seen:
            seen.add(num)
            ordered.append(num)
    return ordered


def detect_not_found(text: str) -> bool:
    """Return True if the model indicated the answer was not found in retrieved documents."""
    lower = text.strip().lower()
    return "not found in the documents" in lower or "not mentioned in the documents" in lower
