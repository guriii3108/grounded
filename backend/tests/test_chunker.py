import io

import httpx
import pytest
from docx import Document as DocxDocument

from app.services.chunker import chunk_document, chunk_text
from app.services.parser import (
    DocumentParseError,
    ParsedDocument,
    ParsedPage,
    parse_bytes,
    parse_url,
)


def test_chunk_text_empty_and_short() -> None:
    assert chunk_text("   \n\t ") == []
    assert chunk_text("Short paragraph.", chunk_size=100, chunk_overlap=20) == ["Short paragraph."]


def test_chunk_text_overlap_validation() -> None:
    with pytest.raises(ValueError):
        chunk_text("hello", chunk_size=0, chunk_overlap=0)
    with pytest.raises(ValueError):
        chunk_text("hello", chunk_size=100, chunk_overlap=100)


def test_chunk_text_overlapping_windows() -> None:
    words = [f"word{i}" for i in range(60)]
    text = " ".join(words)
    chunks = chunk_text(text, chunk_size=80, chunk_overlap=20)

    assert len(chunks) > 2
    assert all(len(c) <= 80 for c in chunks)
    # Verify adjacent chunks share overlapping context
    first_tail_words = chunks[0].split()[-2:]
    assert any(w in chunks[1] for w in first_tail_words)


def test_chunk_document_preserves_pages() -> None:
    parsed = ParsedDocument(
        pages=[
            ParsedPage(page_number=1, text="Alpha " * 30),
            ParsedPage(page_number=4, text="Beta " * 30),
        ],
        total_pages=4,
    )
    chunks = chunk_document(parsed, chunk_size=80, chunk_overlap=10)
    assert chunks[0].page == 1
    assert any(c.page == 4 for c in chunks)
    assert [c.chunk_index for c in chunks] == list(range(len(chunks)))


def test_parse_markdown_and_docx_and_corrupt_pdf() -> None:
    md_parsed = parse_bytes(b"# Title\n\nSome content here.", "md", "notes.md")
    assert md_parsed.total_pages == 1
    assert "Some content here." in md_parsed.pages[0].text

    buf = io.BytesIO()
    doc = DocxDocument()
    doc.add_paragraph("Quarterly revenue grew 18% YoY.")
    doc.save(buf)
    docx_parsed = parse_bytes(buf.getvalue(), "docx", "report.docx")
    assert "Quarterly revenue grew 18% YoY." in docx_parsed.pages[0].text

    with pytest.raises(DocumentParseError):
        parse_bytes(b"%PDF-corrupt-bytes", "pdf", "broken.pdf")


async def test_parse_url_html() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            headers={"content-type": "text/html"},
            text=(
                "<html><head><script>evil()</script></head>"
                "<body><h1>Docs</h1><p>Grounded RAG.</p></body></html>"
            ),
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        parsed = await parse_url("https://example.com/docs", client=client)

    assert "Docs" in parsed.pages[0].text
    assert "Grounded RAG." in parsed.pages[0].text
    assert "evil()" not in parsed.pages[0].text
