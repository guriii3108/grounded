from dataclasses import dataclass

from app.services.parser import ParsedDocument


@dataclass(slots=True)
class TextChunk:
    chunk_index: int
    page: int
    text: str


def chunk_text(
    text: str,
    chunk_size: int = 512,
    chunk_overlap: int = 64,
) -> list[str]:
    """Split text into overlapping windows snapped cleanly to word boundaries."""
    if chunk_size <= 0:
        raise ValueError("chunk_size must be positive.")
    if chunk_overlap < 0 or chunk_overlap >= chunk_size:
        raise ValueError("chunk_overlap must satisfy 0 <= chunk_overlap < chunk_size.")

    cleaned = " ".join(text.split())
    if not cleaned:
        return []
    if len(cleaned) <= chunk_size:
        return [cleaned]

    chunks: list[str] = []
    start = 0
    total_len = len(cleaned)

    while start < total_len:
        end = min(start + chunk_size, total_len)
        if end < total_len:
            boundary = cleaned.rfind(" ", start + max(1, chunk_size // 2), end)
            if boundary > start:
                end = boundary

        segment = cleaned[start:end].strip()
        if segment:
            chunks.append(segment)

        if end >= total_len:
            break

        next_start = max(start + 1, end - chunk_overlap)
        if next_start < total_len and cleaned[next_start] != " " and next_start > start:
            space_after = cleaned.find(" ", next_start, end)
            if space_after != -1 and space_after < end:
                next_start = space_after + 1
        start = next_start

    return chunks


def chunk_document(
    parsed: ParsedDocument,
    chunk_size: int = 512,
    chunk_overlap: int = 64,
) -> list[TextChunk]:
    """Chunk a parsed multi-page document while preserving page numbers."""
    result: list[TextChunk] = []
    idx = 0
    for page in parsed.pages:
        for piece in chunk_text(page.text, chunk_size=chunk_size, chunk_overlap=chunk_overlap):
            result.append(TextChunk(chunk_index=idx, page=page.page_number, text=piece))
            idx += 1
    return result
