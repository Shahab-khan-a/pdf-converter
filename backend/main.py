"""
PDF to Word — Smart Document Converter: conversion backend.

FastAPI service. One job: take a real PDF, return a real .docx.
No fake conversions, no fake progress, no placeholder files.

Conversion engines (in order):
  1. LibreOffice headless (``soffice --headless --convert-to docx``) — best
     layout fidelity available in this stack. Used whenever LibreOffice is
     installed (it is installed in the Docker image).
  2. PyMuPDF + python-docx fallback — text extraction with best-effort
     preservation of headings, paragraphs, tables and images. Honest
     limitation: this is NOT a perfect layout engine. Multi-column layouts,
     complex tables and exact font matching will drift. The response header
     ``X-Conversion-Engine`` tells the client which engine actually ran, and
     ``X-Conversion-Warning`` is set when the fallback was used.

Privacy / retention:
  * Files live only in a per-request temporary directory.
  * Input and output are deleted when the response finishes (Starlette
    ``BackgroundTask``) and, as a backstop, the temp directory is removed
    even if conversion raises.
  * Nothing is uploaded anywhere else, logged, or kept for advertising.
  * Cloud retention is therefore: zero — files exist only for the duration
    of the single request. If a deployment adds a queue/object store, that
    deployment MUST update this docstring, ``GET /`` and the privacy policy.

Run locally:
    pip install -r requirements.txt
    uvicorn main:app --host 0.0.0.0 --port 8000

Run with Docker:
    docker build -t pdf-to-word-backend .
    docker run -p 8000:8000 pdf-to-word-backend
"""

from __future__ import annotations

import io
import os
import re
import shutil
import subprocess
import tempfile
import zipfile
from pathlib import Path
from typing import Optional

import fitz  # PyMuPDF
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.shared import Pt
from fastapi import BackgroundTasks, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------

MAX_FILE_BYTES = int(os.environ.get("MAX_FILE_BYTES", 100 * 1024 * 1024))  # 100 MB
MAX_FILE_MB = MAX_FILE_BYTES // (1024 * 1024)
CONVERSION_TIMEOUT_SECONDS = int(os.environ.get("CONVERSION_TIMEOUT_SECONDS", "300"))
ALLOWED_ORIGINS = os.environ.get("ALLOWED_ORIGINS", "*").split(",")
APP_VERSION = "1.0.0"

SUPPORTED_MODES = {"editable", "layout"}
SUPPORTED_LANGUAGES = {"en", "ur", "ar"}  # English, Urdu, Arabic
RTL_LANGUAGES = {"ur", "ar"}

# Error codes — keep in sync with the mobile app
# (src/utils/conversion.ts) and TESTING.md.
ERROR_INVALID_PDF = "INVALID_PDF"
ERROR_FILE_TOO_LARGE = "FILE_TOO_LARGE"
ERROR_PASSWORD_PROTECTED = "PASSWORD_PROTECTED"
ERROR_INVALID_PAGES = "INVALID_PAGES"
ERROR_NO_TEXT = "NO_TEXT_EXTRACTED"
ERROR_CONVERSION_FAILED = "CONVERSION_FAILED"
ERROR_UNSUPPORTED_FILE = "UNSUPPORTED_FILE"


def error_response(status: int, code: str, message: str) -> JSONResponse:
    """One consistent error shape for every failure."""
    return JSONResponse(
        status_code=status,
        content={"detail": message, "code": code, "error": code},
    )


# ---------------------------------------------------------------------------
# App
# ---------------------------------------------------------------------------

app = FastAPI(
    title="PDF to Word — Smart Document Converter API",
    description=(
        "Converts a real PDF into a real .docx. LibreOffice headless when "
        "available, PyMuPDF + python-docx fallback otherwise. Files are "
        "deleted after the request; nothing is retained."
    ),
    version=APP_VERSION,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


def _libreoffice_binary() -> Optional[str]:
    """Return the LibreOffice binary path, or None if not installed."""
    return shutil.which("soffice") or shutil.which("libreoffice")


def _is_pdf_bytes(head: bytes) -> bool:
    return head.startswith(b"%PDF")


def _looks_encrypted(raw_head: bytes, doc: "fitz.Document") -> bool:
    """Password detection: PyMuPDF flag first, /Encrypt marker as backstop."""
    try:
        if doc.needs_pass:
            return True
    except Exception:
        pass
    return b"/Encrypt" in raw_head


# ---------------------------------------------------------------------------
# Page-range parsing  ("1-3,5" -> {0, 1, 2, 4}; "" / None -> all pages)
# ---------------------------------------------------------------------------

_PAGE_TOKEN = re.compile(r"^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$")


def parse_page_range(pages: Optional[str], page_count: int) -> list[int]:
    """
    Parse a 1-based page selection such as "1-3,5" into sorted 0-based
    page indexes. Raises ValueError with a human-readable message on any
    invalid input. ``None`` / "" / "all" means every page.
    """
    if pages is None or not pages.strip() or pages.strip().lower() == "all":
        return list(range(page_count))
    selected: set[int] = set()
    for token in pages.split(","):
        match = _PAGE_TOKEN.match(token)
        if not match:
            raise ValueError(f"Invalid page selection: {token.strip()!r}. Use e.g. '1-3,5'.")
        start = int(match.group(1))
        end = int(match.group(2)) if match.group(2) else start
        if start < 1 or end < start:
            raise ValueError(f"Invalid page range: {token.strip()!r}.")
        if end > page_count:
            raise ValueError(
                f"Page {end} does not exist: this PDF has {page_count} page(s)."
            )
        selected.update(range(start - 1, end))
    if not selected:
        raise ValueError("No pages selected.")
    return sorted(selected)


# ---------------------------------------------------------------------------
# Fallback conversion: PyMuPDF + python-docx
# ---------------------------------------------------------------------------

def _add_image_to_doc(doc: Document, pix: "fitz.Pixmap", max_width_pt: float = 468.0) -> None:
    """Embed one rendered page image. Best-effort: never fail the whole file."""
    try:
        from docx.shared import Emu

        png = pix.tobytes("png")
        stream = io.BytesIO(png)
        paragraph = doc.add_paragraph()
        run = paragraph.add_run()
        # Scale to page width while keeping aspect ratio.
        width_px, height_px = pix.width, pix.height
        width_pt = min(max_width_pt, width_px * 0.75)
        height_pt = width_pt * height_px / max(width_px, 1)
        run.add_picture(stream, width=Emu(int(width_pt * 12700)))
        _ = height_pt
    except Exception:
        pass


def convert_with_pymupdf(pdf_path: Path, out_path: Path, pages: list[int],
                          mode: str, language: str) -> dict:
    """
    Best-effort text conversion. Preserves, where the PDF text layer allows:
    paragraph breaks, heading sizes (large spans -> Heading styles),
    bold/italic, tables (via PyMuPDF table detection) and embedded images.
    Returns a dict of conversion notes for the response headers.
    Raises ValueError(ERROR_NO_TEXT) when the PDF has no extractable text
    on the selected pages — e.g. a scanned PDF with no text layer. That is
    an OCR job, not a silent empty .docx.
    """
    src = fitz.open(pdf_path)
    doc = Document()
    # Narrow default margins so wide tables survive.
    for section in doc.sections:
        section.left_margin = Pt(54)
        section.right_margin = Pt(54)

    rtl = language in RTL_LANGUAGES
    total_chars = 0
    tables_found = 0
    images_embedded = 0
    notes: list[str] = []

    for page_index in pages:
        page = src[page_index]
        text = page.get_text("text").strip()
        total_chars += len(text)

        # --- Tables first (best-effort, layout mode only) ---
        table_rects: list = []
        if mode == "layout":
            try:
                for table in page.find_tables():
                    table_rects.append(table.rect)
                    rows = table.extract()
                    if not rows:
                        continue
                    tables_found += 1
                    docx_table = doc.add_table(rows=0, cols=len(rows[0]))
                    docx_table.style = "Table Grid"
                    for row in rows:
                        cells = docx_table.add_row().cells
                        for i, value in enumerate(row):
                            if i < len(cells):
                                cells[i].text = "" if value is None else str(value)
                    doc.add_paragraph()
            except Exception:
                pass  # Table detection is best-effort; text below still counts.

        # --- Text blocks with font-size / bold info ---
        blocks = page.get_text("dict").get("blocks", [])
        for block in blocks:
            if block.get("type") != 0:  # 0 = text block; 1 = image block
                continue
            # Skip text already covered by an extracted table.
            if table_rects:
                try:
                    import fitz as _fitz

                    bbox = _fitz.Rect(block["bbox"])
                    if any(bbox.intersects(r) for r in table_rects):
                        continue
                except Exception:
                    pass
            for line in block.get("lines", []):
                paragraph = doc.add_paragraph()
                if rtl:
                    paragraph.alignment = WD_ALIGN_PARAGRAPH.RIGHT
                for span in line.get("spans", []):
                    span_text = span.get("text", "")
                    if not span_text.strip():
                        continue
                    size = float(span.get("size", 11))
                    run = paragraph.add_run(span_text)
                    run.font.size = Pt(max(8.0, min(size, 28.0)))
                    run.bold = bool(span.get("flags", 0) & 2)
                    run.italic = bool(span.get("flags", 0) & 1)
                    # Large text is most likely a heading.
                    if size >= 18:
                        paragraph.style = doc.styles["Heading 1"]
                    elif size >= 15:
                        paragraph.style = doc.styles["Heading 2"]
                    elif size >= 13:
                        paragraph.style = doc.styles["Heading 3"]

        # --- Images ---
        # Editable mode: embed raster images found on the page (best-effort).
        # Layout mode already keeps structure via LibreOffice when available;
        # in the fallback, embed images too so nothing silently vanishes.
        try:
            for img in page.get_images(full=True):
                xref = img[0]
                pix = fitz.Pixmap(src, xref)
                if pix.n > 4:  # CMYK / alpha: convert to RGB first
                    pix = fitz.Pixmap(fitz.csRGB, pix)
                if pix.width >= 50 and pix.height >= 50:
                    _add_image_to_doc(doc, pix)
                    images_embedded += 1
        except Exception:
            pass

        # If a page yielded neither text nor tables nor images, keep a marker
        # so page order is visible instead of silently dropping the page.
        if not text and not table_rects:
            doc.add_paragraph(f"[Page {page_index + 1}: no extractable text]")

    src.close()

    if total_chars == 0 and tables_found == 0 and images_embedded == 0:
        raise ValueError(
            "No extractable text was found on the selected page(s). "
            "This looks like a scanned PDF — use OCR mode instead."
        )

    doc.save(out_path)
    if tables_found:
        notes.append(f"{tables_found} table(s) extracted (best-effort)")
    if images_embedded:
        notes.append(f"{images_embedded} image(s) embedded")
    notes.append(
        "Fallback engine used: layout is best-effort, not pixel-perfect. "
        "For best fidelity, use a deployment with LibreOffice."
    )
    return {"engine": "pymupdf+python-docx", "notes": notes}


# ---------------------------------------------------------------------------
# Primary conversion: LibreOffice headless
# ---------------------------------------------------------------------------

def convert_with_libreoffice(pdf_path: Path, work_dir: Path, out_path: Path) -> dict:
    """Run soffice headless. Raises RuntimeError on any failure."""
    binary = _libreoffice_binary()
    if binary is None:
        raise RuntimeError("LibreOffice is not installed on this server.")
    result = subprocess.run(
        [binary, "--headless", "--norestore", "--convert-to", "docx",
         "--outdir", str(work_dir), str(pdf_path)],
        capture_output=True, text=True,
        timeout=CONVERSION_TIMEOUT_SECONDS,
    )
    candidate = work_dir / (pdf_path.stem + ".docx")
    if result.returncode != 0 or not candidate.exists() or candidate.stat().st_size == 0:
        detail = (result.stderr or result.stdout or "unknown error").strip()[:500]
        raise RuntimeError(f"LibreOffice conversion failed: {detail}")
    shutil.move(str(candidate), str(out_path))
    return {"engine": "libreoffice"}


# ---------------------------------------------------------------------------
# Output validation — never report success on an invalid file
# ---------------------------------------------------------------------------

def validate_docx(path: Path) -> None:
    """A .docx is a ZIP: check the PK header, that it opens as a ZIP, and
    that it contains word/document.xml. Raises ValueError otherwise."""
    with open(path, "rb") as fh:
        header = fh.read(4)
    if header != b"PK\x03\x04":
        raise ValueError("Generated file is not a valid .docx (bad ZIP header).")
    try:
        with zipfile.ZipFile(path) as zf:
            if zf.testzip() is not None:
                raise ValueError("Generated .docx is a corrupt ZIP archive.")
            if "word/document.xml" not in zf.namelist():
                raise ValueError("Generated .docx has no word/document.xml.")
    except zipfile.BadZipFile as exc:
        raise ValueError(f"Generated file is not a valid .docx: {exc}") from exc


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@app.get("/", summary="Service info")
async def root() -> dict:
    return {
        "name": "PDF to Word — Smart Document Converter API",
        "version": APP_VERSION,
        "status": "ok",
        "endpoints": {
            "convert": "POST /convert/pdf-to-word (multipart: file, mode, pages, language)",
            "health": "GET /health",
        },
        "limits": {
            "max_file_mb": MAX_FILE_MB,
            "conversion_timeout_seconds": CONVERSION_TIMEOUT_SECONDS,
            "password_protected_pdfs": "rejected — supply an unlocked PDF",
            "scanned_pdfs_without_text_layer": (
                "rejected with NO_TEXT_EXTRACTED — use OCR mode in the app"
            ),
        },
        "engines": {
            "primary": "libreoffice-headless (if installed)",
            "fallback": "pymupdf + python-docx (best-effort layout)",
            "libreoffice_available": _libreoffice_binary() is not None,
        },
        "retention": (
            "Files exist only for the duration of one request and are "
            "deleted when the response finishes. Nothing is retained, "
            "logged or used for advertising."
        ),
        "privacy": (
            "By uploading a file you consent to that single conversion. "
            "No document content is collected or shared."
        ),
    }


@app.get("/health", summary="Health check")
async def health() -> dict:
    return {
        "status": "ok",
        "version": APP_VERSION,
        "libreoffice_available": _libreoffice_binary() is not None,
        "max_file_mb": MAX_FILE_MB,
    }


@app.post("/convert/pdf-to-word", summary="Convert a PDF to .docx")
async def convert_pdf_to_word(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(..., description="The PDF file to convert"),
    mode: str = Form("editable", description="editable | layout"),
    pages: Optional[str] = Form(None, description="Page selection, e.g. '1-3,5' or 'all'"),
    language: str = Form("en", description="en | ur | ar — source document language"),
):
    """
    Multipart form fields:
      file:      the PDF (required)
      mode:      "editable" (flowing text, default) or "layout"
                 (preserve visual structure where the engine allows)
      pages:     e.g. "1-3,5", "all", or omitted for the whole document
      language:  "en" (default), "ur" or "ar" — enables RTL paragraph
                 direction in the fallback engine; LibreOffice handles
                 RTL natively from the PDF itself.

    Success: the real .docx as a download (``application/vnd...docx``).
    Failure: JSON ``{"detail": ..., "code": ...}`` — never a fake file.
    Progress is real: the client shows an indeterminate spinner while this
    request is in flight, never an invented percentage.
    """
    mode = (mode or "editable").strip().lower()
    language = (language or "en").strip().lower()
    if mode not in SUPPORTED_MODES:
        return error_response(400, ERROR_INVALID_PDF, f"Invalid mode {mode!r}: use 'editable' or 'layout'.")
    if language not in SUPPORTED_LANGUAGES:
        return error_response(400, ERROR_INVALID_PDF, f"Unsupported language {language!r}: use 'en', 'ur' or 'ar'.")
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        return error_response(
            400, ERROR_UNSUPPORTED_FILE,
            "Only .pdf files are accepted at this endpoint.",
        )

    tmpdir = tempfile.mkdtemp(prefix="pdf2word-")
    background_tasks.add_task(shutil.rmtree, tmpdir, True)
    work_dir = Path(tmpdir)
    pdf_path = work_dir / "input.pdf"
    out_path = work_dir / "output.docx"

    try:
        # --- Stream the upload to disk, enforcing the size limit as we go ---
        size = 0
        with open(pdf_path, "wb") as out:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                if size > MAX_FILE_BYTES:
                    return error_response(
                        413, ERROR_FILE_TOO_LARGE,
                        f"File is larger than the {MAX_FILE_MB} MB limit.",
                    )
                out.write(chunk)
        if size == 0:
            return error_response(400, ERROR_INVALID_PDF, "Uploaded file is empty.")

        # --- Validate: %PDF magic bytes ---
        with open(pdf_path, "rb") as fh:
            head = fh.read(8)
        if not _is_pdf_bytes(head):
            return error_response(
                400, ERROR_INVALID_PDF,
                "This file is not a valid PDF (missing %PDF header).",
            )

        # --- Open + password detection + page count ---
        try:
            probe = fitz.open(pdf_path)
        except Exception:
            return error_response(
                400, ERROR_INVALID_PDF,
                "This PDF could not be opened — it may be corrupted.",
            )
        with open(pdf_path, "rb") as fh:
            raw_head = fh.read(4096)
        if _looks_encrypted(raw_head, probe):
            probe.close()
            return error_response(
                422, ERROR_PASSWORD_PROTECTED,
                "This PDF is password-protected. Unlock it first, then convert.",
            )
        page_count = probe.page_count
        probe.close()
        if page_count == 0:
            return error_response(400, ERROR_INVALID_PDF, "This PDF has no pages.")

        # --- Page selection ---
        try:
            selected_pages = parse_page_range(pages, page_count)
        except ValueError as exc:
            return error_response(400, ERROR_INVALID_PAGES, str(exc))

        # --- Convert (LibreOffice first, fallback second) ---
        engine = "unknown"
        notes: list[str] = []
        try:
            if _libreoffice_binary() is not None:
                info = convert_with_libreoffice(pdf_path, work_dir, out_path)
                engine = info["engine"]
            else:
                info = convert_with_pymupdf(pdf_path, out_path, selected_pages, mode, language)
                engine = info["engine"]
                notes = info["notes"]
        except ValueError as exc:
            # NO_TEXT_EXTRACTED from the fallback: a scanned PDF, not a bug.
            message = str(exc)
            code = ERROR_NO_TEXT if "No extractable text" in message else ERROR_CONVERSION_FAILED
            status = 422 if code == ERROR_NO_TEXT else 500
            return error_response(status, code, message)
        except (RuntimeError, subprocess.TimeoutExpired) as exc:
            # LibreOffice failed: try the fallback once before giving up.
            if engine == "unknown" and _libreoffice_binary() is not None:
                try:
                    info = convert_with_pymupdf(pdf_path, out_path, selected_pages, mode, language)
                    engine = info["engine"]
                    notes = info["notes"] + [f"LibreOffice failed ({exc}); fallback used."]
                except ValueError as exc2:
                    message = str(exc2)
                    code = ERROR_NO_TEXT if "No extractable text" in message else ERROR_CONVERSION_FAILED
                    return error_response(422 if code == ERROR_NO_TEXT else 500, code, message)
                except Exception as exc2:  # noqa: BLE001 — report, don't crash
                    return error_response(500, ERROR_CONVERSION_FAILED, f"Conversion failed: {exc2}")
            else:
                return error_response(500, ERROR_CONVERSION_FAILED, f"Conversion failed: {exc}")

        # --- Validate the output before claiming success ---
        if not out_path.exists() or out_path.stat().st_size == 0:
            return error_response(500, ERROR_CONVERSION_FAILED, "Conversion produced an empty file.")
        try:
            validate_docx(out_path)
        except ValueError as exc:
            return error_response(500, ERROR_CONVERSION_FAILED, str(exc))

        # --- Return the real file; temp dir is deleted afterwards ---
        base = Path(file.filename).stem or "converted"
        safe_name = re.sub(r"[^A-Za-z0-9_.-]+", "_", base).strip("._") or "converted"
        download_name = f"{safe_name}.docx"
        headers = {
            "X-Conversion-Engine": engine,
            "X-Conversion-Mode": mode,
            "X-Conversion-Pages": ",".join(str(p + 1) for p in selected_pages),
        }
        if notes:
            headers["X-Conversion-Warning"] = "; ".join(notes)[:1000]
        return FileResponse(
            path=out_path,
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            filename=download_name,
            headers=headers,
            background=background_tasks,
        )
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001 — last-resort guard, never a fake file
        return error_response(500, ERROR_CONVERSION_FAILED, f"Unexpected conversion error: {exc}")


OFFICE_EXTENSIONS = {".docx", ".doc", ".pptx", ".ppt"}


@app.post("/convert/word-to-pdf", summary="Convert a Word or PowerPoint file to PDF (LibreOffice)")
async def convert_office_to_pdf(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(..., description="The .docx, .doc, .pptx or .ppt file to convert"),
):
    if not file.filename:
        return error_response(400, ERROR_UNSUPPORTED_FILE, "Missing filename.")
    suffix = Path(file.filename).suffix.lower()
    if suffix not in OFFICE_EXTENSIONS:
        return error_response(
            400, ERROR_UNSUPPORTED_FILE,
            "Only .docx, .doc, .pptx and .ppt files are accepted at this endpoint.",
        )

    binary = _libreoffice_binary()
    if binary is None:
        return error_response(
            501, ERROR_CONVERSION_FAILED,
            "LibreOffice is not installed on this server; cannot convert Office files to PDF.",
        )

    tmpdir = tempfile.mkdtemp(prefix="office2pdf-")
    background_tasks.add_task(shutil.rmtree, tmpdir, True)
    work_dir = Path(tmpdir)
    in_path = work_dir / f"input{suffix}"

    try:
        size = 0
        with open(in_path, "wb") as out:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                if size > MAX_FILE_BYTES:
                    return error_response(
                        413, ERROR_FILE_TOO_LARGE,
                        f"File is larger than the {MAX_FILE_MB} MB limit.",
                    )
                out.write(chunk)
        if size == 0:
            return error_response(400, ERROR_INVALID_PDF, "Uploaded file is empty.")

        result = subprocess.run(
            [binary, "--headless", "--norestore", "--convert-to", "pdf",
             "--outdir", str(work_dir), str(in_path)],
            capture_output=True, text=True,
            timeout=CONVERSION_TIMEOUT_SECONDS,
        )
        out_path = work_dir / "input.pdf"
        if result.returncode != 0 or not out_path.exists() or out_path.stat().st_size == 0:
            detail = (result.stderr or result.stdout or "unknown error").strip()[:500]
            return error_response(500, ERROR_CONVERSION_FAILED, f"LibreOffice failed: {detail}")

        with open(out_path, "rb") as fh:
            if not _is_pdf_bytes(fh.read(8)):
                return error_response(500, ERROR_CONVERSION_FAILED, "Output is not a valid PDF.")

        base = Path(file.filename).stem or "converted"
        safe_name = re.sub(r"[^A-Za-z0-9_.-]+", "_", base).strip("._") or "converted"
        return FileResponse(
            path=out_path,
            media_type="application/pdf",
            filename=f"{safe_name}.pdf",
            headers={"X-Conversion-Engine": "libreoffice"},
            background=background_tasks,
        )
    except subprocess.TimeoutExpired:
        return error_response(500, ERROR_CONVERSION_FAILED, "Conversion timed out.")
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        return error_response(500, ERROR_CONVERSION_FAILED, f"Unexpected conversion error: {exc}")
