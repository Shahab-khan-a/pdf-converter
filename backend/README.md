# PDF to Word — Conversion Backend (FastAPI)

Real PDF → real `.docx` conversion. No fake files, no fake progress.

## What it does

| Endpoint | Method | Description |
|---|---|---|
| `/` | GET | Service info, limits, engines, retention policy |
| `/health` | GET | `{"status": "ok", "libreoffice_available": true/false, ...}` |
| `/convert/pdf-to-word` | POST | Multipart PDF upload → `.docx` download |

### `POST /convert/pdf-to-word`

Form fields:

| Field | Required | Description |
|---|---|---|
| `file` | Yes | The PDF (`.pdf`, max 100 MB) |
| `mode` | No | `editable` (default, flowing text) or `layout` (preserve structure) |
| `pages` | No | Page selection, e.g. `1-3,5`, or `all` / omitted for the whole document |
| `language` | No | `en` (default), `ur`, `ar` — enables RTL paragraphs in the fallback engine |

Success: HTTP 200, `Content-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document`,
with headers `X-Conversion-Engine`, `X-Conversion-Mode`, `X-Conversion-Pages`, and
`X-Conversion-Warning` when the fallback engine was used.

Failure: JSON `{"detail": "...", "code": "..."}` — never a file. Codes:

| Code | HTTP | Meaning |
|---|---|---|
| `INVALID_PDF` | 400 | Missing `%PDF` header, empty or corrupt file |
| `UNSUPPORTED_FILE` | 400 | Not a `.pdf` upload |
| `FILE_TOO_LARGE` | 413 | Over the 100 MB limit |
| `INVALID_PAGES` | 400 | Bad page range, or a page beyond the document |
| `PASSWORD_PROTECTED` | 422 | Encrypted PDF — unlock it first, then convert |
| `NO_TEXT_EXTRACTED` | 422 | Scanned PDF with no text layer — needs OCR mode, not conversion |
| `CONVERSION_FAILED` | 500 | Engine failed (LibreOffice tried, then the fallback) |

## Engines — honest fidelity note

1. **LibreOffice headless** (`soffice --headless --convert-to docx`) — best
   layout fidelity in this stack. Used whenever it is installed.
2. **PyMuPDF + python-docx fallback** — extracts text with font sizes,
   bold/italic, headings, best-effort tables and embedded images.
   It is **not** a pixel-perfect layout engine: multi-column flow, complex
   tables and exact fonts will drift. The response header says which engine
   actually ran, so the app can tell the user.

A `python-docx`-only converter can never reproduce a PDF's layout exactly —
that is why this backend exists, and why LibreOffice is installed in Docker.

## Privacy / retention

- Each request gets its own temporary directory; input and output are
  deleted when the response finishes.
- Nothing is retained, logged, or used for advertising.
- **Retention: zero.** Files exist only for the duration of one request.
- If a deployment ever adds a queue or object store, update `main.py`,
  `GET /`, and the privacy policy first — do not silently retain files.

## Run locally

```bash
cd backend
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

Without LibreOffice installed locally the fallback engine runs — fine for
development, but test layout fidelity against the Docker image before release.

## Run with Docker (recommended — includes LibreOffice)

```bash
cd backend
docker build -t pdf-to-word-backend .
docker run -p 8000:8000 pdf-to-word-backend
# Production CORS:
docker run -p 8000:8000 \
  -e ALLOWED_ORIGINS="https://your-app.example.com" \
  pdf-to-word-backend
```

## Test it

```bash
curl http://localhost:8000/health

curl -X POST http://localhost:8000/convert/pdf-to-word \
  -F "file=@sample.pdf" \
  -F "mode=editable" \
  -F "pages=all" \
  -F "language=en" \
  -o converted.docx

# Verify the output is a real .docx (ZIP with word/document.xml):
python -c "import zipfile; z=zipfile.ZipFile('converted.docx'); print('word/document.xml' in z.namelist())"
# Or simply open converted.docx in Microsoft Word / LibreOffice Writer.
```

## Configuration (environment variables)

| Variable | Default | Description |
|---|---|---|
| `MAX_FILE_BYTES` | `104857600` (100 MB) | Upload size limit |
| `CONVERSION_TIMEOUT_SECONDS` | `300` | Per-conversion LibreOffice timeout |
| `ALLOWED_ORIGINS` | `*` | CORS origins, comma-separated — **restrict in production** |

## What this backend does NOT do

- **OCR** — scanned PDFs return `NO_TEXT_EXTRACTED`. OCR (ML Kit /
  Tesseract on-device in the app, or an OCR stage here) is a separate
  Stage-4 feature; do not pretend a scanned page converted.
- **Word/PowerPoint → PDF** — needs LibreOffice; the same image can do it,
  but no endpoint is wired up yet. Add one the same way as
  `/convert/pdf-to-word` rather than faking it client-side.
- **Password cracking** — password-protected PDFs are rejected. Unlocking
  is only for PDFs the user is authorised to open.
