import io
import re
from dataclasses import dataclass
from html.parser import HTMLParser
from pathlib import Path

import httpx
from docx import Document as DocxDocument
from pypdf import PdfReader


class DocumentParseError(RuntimeError):
    """Raised when a document or URL cannot be parsed into readable text."""


@dataclass(slots=True)
class ParsedPage:
    page_number: int
    text: str


@dataclass(slots=True)
class ParsedDocument:
    pages: list[ParsedPage]
    total_pages: int


class _ReadableHTMLParser(HTMLParser):
    """Lightweight HTML-to-text extractor skipping scripts, styles, and nav chrome."""

    SKIP_TAGS = {"script", "style", "noscript", "svg"}
    BLOCK_TAGS = {"p", "div", "section", "article", "h1", "h2", "h3", "h4", "li", "tr", "br"}

    def __init__(self) -> None:
        super().__init__()
        self._skip_depth = 0
        self._chunks: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        lower = tag.lower()
        if lower in self.SKIP_TAGS:
            self._skip_depth += 1
        elif lower in self.BLOCK_TAGS and self._skip_depth == 0:
            self._chunks.append("\n")

    def handle_endtag(self, tag: str) -> None:
        lower = tag.lower()
        if lower in self.SKIP_TAGS and self._skip_depth > 0:
            self._skip_depth -= 1
        elif lower in self.BLOCK_TAGS and self._skip_depth == 0:
            self._chunks.append("\n")

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0 and data.strip():
            self._chunks.append(data.strip() + " ")

    def get_text(self) -> str:
        raw = "".join(self._chunks)
        lines = [re.sub(r"[ \t]+", " ", line).strip() for line in raw.splitlines()]
        return "\n".join(line for line in lines if line)


def _decode_text(data: bytes) -> str:
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        return data.decode("latin-1", errors="replace")


def parse_bytes(data: bytes, doc_type: str, filename: str = "") -> ParsedDocument:
    """Parse raw file bytes into page-attributed text."""
    kind = doc_type.lower().lstrip(".")
    if not kind and filename:
        kind = Path(filename).suffix.lower().lstrip(".")

    if kind == "pdf":
        try:
            reader = PdfReader(io.BytesIO(data))
            pages: list[ParsedPage] = []
            for idx, page in enumerate(reader.pages, start=1):
                extracted = (page.extract_text() or "").strip()
                if extracted:
                    pages.append(ParsedPage(page_number=idx, text=extracted))
            if not pages:
                raise DocumentParseError(
                    "PDF contains no extractable text (possibly scanned image)."
                )
            return ParsedDocument(pages=pages, total_pages=len(reader.pages))
        except DocumentParseError:
            raise
        except Exception as exc:
            raise DocumentParseError(f"Failed to parse PDF '{filename}': {exc}") from exc

    if kind == "docx":
        try:
            doc = DocxDocument(io.BytesIO(data))
            parts: list[str] = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
            for table in doc.tables:
                for row in table.rows:
                    cells = [cell.text.strip() for cell in row.cells if cell.text.strip()]
                    row_text = " | ".join(cells)
                    if row_text:
                        parts.append(row_text)
            text = "\n\n".join(parts).strip()
            if not text:
                raise DocumentParseError("DOCX document contains no readable text.")
            return ParsedDocument(pages=[ParsedPage(page_number=1, text=text)], total_pages=1)
        except DocumentParseError:
            raise
        except Exception as exc:
            raise DocumentParseError(f"Failed to parse DOCX '{filename}': {exc}") from exc

    if kind in ("md", "txt", "markdown"):
        text = _decode_text(data).strip()
        if not text:
            raise DocumentParseError("Text document is empty.")
        return ParsedDocument(pages=[ParsedPage(page_number=1, text=text)], total_pages=1)

    raise DocumentParseError(f"Unsupported document type: '{kind}'")


async def parse_url(url: str, client: httpx.AsyncClient | None = None) -> ParsedDocument:
    """Fetch a web URL and extract readable text."""
    close_client = client is None
    http_client = client or httpx.AsyncClient(follow_redirects=True, timeout=20.0)
    try:
        resp = await http_client.get(url)
        if resp.status_code >= 400:
            raise DocumentParseError(f"URL returned HTTP {resp.status_code}: {url}")
        content_type = resp.headers.get("content-type", "").lower()
        if "application/pdf" in content_type or url.lower().endswith(".pdf"):
            return parse_bytes(resp.content, "pdf", filename=url)
        if "text/plain" in content_type or "text/markdown" in content_type:
            return parse_bytes(resp.content, "txt", filename=url)

        parser = _ReadableHTMLParser()
        parser.feed(resp.text)
        text = parser.get_text().strip()
        if not text:
            raise DocumentParseError(f"No readable text extracted from URL: {url}")
        return ParsedDocument(pages=[ParsedPage(page_number=1, text=text)], total_pages=1)
    except DocumentParseError:
        raise
    except httpx.HTTPError as exc:
        raise DocumentParseError(f"Failed to fetch URL '{url}': {exc}") from exc
    finally:
        if close_client:
            await http_client.aclose()
