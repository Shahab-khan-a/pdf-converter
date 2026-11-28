# Testing — PDF to Word: Smart Document Converter

Rule for every test below: **a pass means a real file, a real error, or a
real UI state.** A test that asserts a fake success, a fake progress
percentage, or a placeholder download is not a test — delete it.

## 1. Automated tests (Jest)

Prerequisite (one-time — `package.json` does not yet include these):

```bash
npm install -D jest jest-expo @types/jest
# Add "test": "jest" to package.json scripts.
```

Then:

```bash
npm test            # or: npx jest
npm test -- __tests__/conversion.test.ts
```

`__tests__/conversion.test.ts` covers the real, pure helpers that exist
in `src/` today — it imports them, it does not re-implement them:

| Module | What is asserted |
|---|---|
| `src/utils/format.ts` — `formatBytes` | 0 → `0 B`, 1024 → `1.0 KB`, 1.5 MB, GB; negative / NaN / infinite → `0 B` (as implemented, not a throw) |
| `src/utils/format.ts` — `formatDuration`, `truncateName`, `sanitizeFileName` | `mm:ss`, extension kept on truncate, illegal filename chars stripped |
| `src/services/pdfToWord.ts` — `parsePageSelection` | `"1-3,5"`, `"all"`, `""`, dedupe; range-end clamping (`5-9` in 6 pages → 5–6); out-of-range / reversed / non-numeric / empty selections throw `ConversionError` with code `INVALID_INPUT` |
| `src/services/pdfIo.ts` — `isPdfBytes`, `isDocxBytes`, `createZipStore`, base64 round-trip | `%PDF` / `PK\x03\x04` magic bytes; a real ZIP built by `createZipStore` passes; PDF/text rejected as docx. **Documented limit:** `isDocxBytes` is a header sniff only — a truncated file with an intact PK header passes it; full validation (ZIP integrity + `word/document.xml`) is the backend's `validate_docx`, not this helper |
| `src/services/errors.ts` — `ConversionError`, `isRecoverable` | Code/message/guidance carried; only `WRITE_FAILED`, `NETWORK_ERROR`, `BACKEND_UNAVAILABLE` are retryable; `DUPLICATE_JOB` is **not** recoverable (a duplicate job must never auto-retry) |

Known gaps the tests do **not** cover (do not claim otherwise):
- No `makeJobKey` helper exists in `src/` yet — duplicate-job prevention
  currently rests on the `DUPLICATE_JOB` error code alone.
- No `getConversionErrorMessage` helper exists — screens format messages
  from `ConversionError` directly.
- Backend error codes (`INVALID_PDF`, `FILE_TOO_LARGE`,
  `NO_TEXT_EXTRACTED`) differ from app codes (`CORRUPT_PDF`, `TOO_LARGE`,
  `NO_TEXT_OCR_NEEDED`); the mapping must be written and tested when the
  backend client is added.

No test in the suite asserts that a conversion "succeeds" without a real
backend response and a validated `.docx`.

Backend smoke tests (run manually or in CI against a local server):

```bash
cd backend
pip install -r requirements.txt
uvicorn main:app --port 8000 &
curl -s http://localhost:8000/health
curl -s -X POST http://localhost:8000/convert/pdf-to-word \
  -F "file=@sample.pdf" -o converted.docx -w "%{http_code}\n"
python -c "import zipfile; print('word/document.xml' in zipfile.ZipFile('converted.docx').namelist())"
# Expected: HTTP 200 and True. Any other result is a failure, not a pass.
```

## 2. Manual test matrix

Create one fixture PDF per row (keep them in a local `test-fixtures/`
folder — do **not** commit copyrighted documents). For each row, convert
with mode **Editable text** and mode **Layout**, then check the
"Verify" column.

| # | Fixture | What to check | Verify |
|---|---|---|---|
| 1 | Simple text PDF (1–2 pages, headings + paragraphs) | Text editable, headings keep hierarchy, paragraph spacing sane | Opens in Word; text selectable + editable |
| 2 | PDF with images | Images present in the `.docx`, roughly in place | Images retained, file size grows vs text-only |
| 3 | Multi-column document (e.g. newsletter, 2-col) | Reading order is sensible in Editable mode; columns kept in Layout mode | No interleaved sentences; note any drift honestly — do not mark "perfect" |
| 4 | Tables (simple + merged cells) | Table readable, rows/columns intact | Table renders in Word; cell text editable |
| 5 | Scanned PDF (image-only, no text layer) | App/backend refuse with a clear OCR message | **No** empty `.docx`; error code `NO_TEXT_EXTRACTED`; OCR path offered |
| 6 | Urdu document (RTL, Nastaliq) | Text direction RTL, characters joined correctly | Readable Urdu in Word; no reversed/disconnected letters |
| 7 | Arabic document (RTL) | Same as Urdu | Readable Arabic in Word |
| 8 | Large PDF (50+ pages, ~50–90 MB) | Completes in background, UI stays responsive, no OOM | Converts or fails with a clear limit error; temp files cleaned |
| 9 | Password-protected PDF | Rejected before any conversion attempt | Error `PASSWORD_PROTECTED`; no upload of a file the user can't open |
| 10 | Corrupted PDF (truncated file, renamed `.txt`) | Rejected with a clear message | Error `INVALID_PDF`; no crash, no success screen |
| 11 | Unusual fonts (embedded custom font, symbol font) | Text present; font falls back legibly | Text editable; record substitution — do not claim the original font survived unless it did |
| 12 | PDF with mixed content (text + tables + images + columns) | Best overall fidelity case | Compare both modes; keep the better result and record which mode won |

## 3. Verification checklist (every release candidate)

- [ ] `.docx` opens in **Microsoft Word** (desktop or Android) — not just
      LibreOffice — with editable text.
- [ ] `.docx` passes `isValidDocxBytes` (PK header + `word/document.xml`).
- [ ] Tables are readable; images are retained where the source had them.
- [ ] File **sharing** works (Android share sheet, real file attached).
- [ ] File **saving** works (Storage Access Framework location the user picked).
- [ ] **Open in Word** opens the real file; **Convert another** resets state.
- [ ] Converted file appears in **History** and **Recent Files** with the
      right name, date, type and size; rename and delete work and the
      underlying file is actually renamed/deleted.
- [ ] Duplicate conversion of the same file while a job is running is
      blocked or deduped (same `makeJobKey`), not run twice.
- [ ] Cancelling mid-conversion stops the job and leaves no partial file
      presented as a result; temp files are cleaned up.
- [ ] Errors show a specific message + a **Retry** button; no error is
      ever shown as success.
- [ ] Progress screen shows real status only — no invented percentages.
- [ ] No ad appears during conversion, after file selection, or over a
      download. Premium purchase removes ads entirely.
- [ ] No external browser/website opens during conversion.
- [ ] Free-tier limits are stated on the Premium screen and enforced
      without trapping an already-converted file behind payment.
- [ ] History clear deletes local records (and offers to delete the files).
- [ ] Dark mode + light mode render every screen legibly; layout holds on
      small phones and tablets.

## 4. Regression checklist (run after any converter change)

- [ ] `npm test` green.
- [ ] Backend smoke test (Section 1) green against the Docker image
      (LibreOffice path) **and** against a bare `pip install` run
      (fallback path) — both engines must be exercised.
- [ ] Fixtures 1, 4, 5, 9, 10 re-run (text, tables, scanned, password, corrupt).
- [ ] A file converted in the previous build still opens (no format drift).

## 5. Known limitations to record, not hide

- Layout fidelity is best-effort; record per-fixture drift in the release
  notes instead of claiming perfection.
- OCR accuracy for Urdu/Arabic depends on the language pack and scan
  quality — measure it on fixtures 6–7 before advertising it.
- LibreOffice conversion of very large files can take minutes; the app
  must show elapsed real status and allow cancellation, never a fake
  "99%" that stalls.
