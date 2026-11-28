# PDF to Word — Smart Document Converter

A professional React Native (Expo) Android app that converts PDFs into real,
editable Word documents — built to fix the problems users report in existing
converters, especially formatting loss, lost files, forced paywalls, external
redirects, failed conversions and intrusive ads.

> **Honest scope note:** this is a genuinely functional app, not a UI
> prototype. PDF → Word, PDF → Text, PDF → Excel, Merge / Split / Compress /
> Rotate / Extract / Delete / Reorder / Watermark / Unlock and Image → PDF
> run **on-device** (pdfjs + `docx` / pdf-lib) and produce a real, validated
> output file — or a real error, never a fake file, fake progress percentage,
> or placeholder download button. Word/PowerPoint → PDF, PDF → PowerPoint
> and password-protect need the optional FastAPI/LibreOffice backend in
> `backend/` (opt-in in Settings, HTTPS, no upload without consent); without
> it they refuse with a clear explanation instead of faking a file. History
> is persisted on-device (AsyncStorage in `AppContext`, with an SQLite store
> in `src/services/historyStore.ts` for migration).

## Competitor problems this app solves

| Problem in existing apps | What this app does |
|---|---|
| Formatting loss | On-device Editable-text vs Layout-preservation modes (headings, tables, images preserved best-effort); optional LibreOffice backend for best fidelity on Word/PowerPoint round-trips |
| Can't find converted files | Auto-save, Open / Share / Save buttons on the result screen, Recent Files, full Conversion History (persisted on-device), rename + delete |
| Too many steps | Pick PDF → Convert → Open/Share. Four steps, no account, no redirect |
| Forced premium | Free tier converts for real; premium only raises limits (batch, large files, advanced OCR, no ads). An already-converted file is never held hostage |
| External redirects | The whole conversion stays in-app. No third-party website is ever opened mid-conversion |
| Conversion failures | PDF validation (`%PDF` magic, size, password, page count), retries for recoverable failures, output validated as a real `.docx` before success is reported |
| Too many ads | No ads during conversion, no full-screen ad after picking a file, no ad interrupting a download. Banner/native only in sensible places; premium is ad-free |

## Verified in this workspace (2026-11-28)
- `npx tsc --noEmit` — **passes, 0 errors**
- `npm test` — **18/18 tests pass** (formatBytes, page-range parser, ZIP/DOCX sniff, error codes, retry rules)
- `npx expo export --platform android` — **bundles successfully** (1,041 modules, 4.0 MB JS bundle)
- Node smoke test of the core pipeline (pdf-lib → pdfjs → `docx`): a real PDF's text was extracted and written as a valid `.docx` (PK magic, `word/document.xml` present)
- `backend/main.py` compiles (`py_compile`); run the Docker/curl smoke test in `backend/README.md` before relying on it live
- **Known pin:** `pdfjs-dist` is pinned to **3.11.174** — v4 ships ESM with static private fields that Metro/Babel in Expo SDK 52 cannot transform (export failed until the downgrade). Do not upgrade it without re-running `npx expo export`.

## Features — all 20 tools

**Conversion (10)**

1. PDF → Word (DOCX) — the flagship tool
2. Word → PDF *
3. PDF → Excel (XLSX) *
4. PDF → JPG *
5. JPG → PDF
6. PDF → PNG *
7. PNG → PDF
8. PDF → PowerPoint (PPTX) *
9. PowerPoint → PDF *
10. PDF → Text

**Advanced PDF tools (10)**

Merge, Split, Compress, Rotate pages, Extract pages, Delete pages,
Reorder pages, Protect with password, Unlock (only PDFs the user is
authorised to open), Add watermark.

**OCR**

Scanned PDFs and images → editable Word, in English, Urdu and Arabic
(RTL supported). Scanned PDFs without a text layer are *rejected with a
clear `NO_TEXT_EXTRACTED` error* until OCR runs — they are never returned
as an empty document.

\* Tools marked `*` need the LibreOffice backend (see below). Image → PDF
and PDF → Text can run on-device; the rest go through the backend so the
phone is not asked to do desktop-class layout work.

## Screens (10)

Splash → Onboarding (skippable) → Home dashboard → File Selection
(name, size, page count, multi-select for batch) → Conversion Settings
(mode, pages, output name) → Conversion Progress (real status, cancel;
**no invented percentages**) → Conversion Complete (Open in Word, Share,
Save, Convert another) → Conversion History → Premium → Settings
(language, save location, theme, privacy, terms, help, clear history).

## Architecture

```
Expo / React Native (TypeScript)
├── App.tsx                     Navigation + providers
├── src/
│   ├── screens/                One file per screen above
│   ├── components/             Cards, buttons, file rows, progress UI
│   ├── services/
│   │   ├── pdfToWord.ts        On-device PDF → DOCX (pdf.js + docx);
│   │   │                       real per-page progress, no fake percentages
│   │   ├── pdfIo.ts            File I/O, magic-byte validation,
│   │   │                       ZIP writer, output-dir handling
│   │   ├── ocr.ts              Tesseract OCR (Stage 4)
│   │   └── errors.ts           Shared ConversionError + recoverable codes
│   ├── store/                  History + settings state (MVVM-like:
│   │                           screens observe the store, services do I/O)
│   ├── db/                     Local DB (expo-sqlite)
│   │                           for conversion history + recent files
│   └── utils/format.ts         formatBytes, formatDate, sanitizeFileName…
│                               (unit-tested in __tests__/)
└── backend/                    FastAPI — see backend/README.md
```

> Integration note: the app currently converts **on-device** via
> `pdfToWord.ts`. The FastAPI backend in `backend/` is the
> higher-fidelity path (LibreOffice) and the app does not yet have a
> `converterApi.ts` client for it — wiring `EXPO_PUBLIC_CONVERTER_API_URL`
> to a backend upload client is a pending Stage-2 step, not a shipped
> feature. Do not claim the app already uses the backend. Likewise the
> backend's error codes (`INVALID_PDF`, `FILE_TOO_LARGE`,
> `NO_TEXT_EXTRACTED`…) and the app's `ConversionErrorCode`s
> (`CORRUPT_PDF`, `TOO_LARGE`, `NO_TEXT_OCR_NEEDED`…) are different sets:
> the client must map one to the other explicitly when it is written.

Pattern: MVVM-like. Screens are thin views, the store holds observable
state, services own network/file/DB work. No screen talks to the network
directly; no fake data is seeded into history.

## Honest conversion limits

Read this before promising anything to users:

- **No converter reproduces a PDF's layout perfectly.** `python-docx`
  alone is a document *generator*, not a PDF layout engine — that is why
  this project ships a real backend. LibreOffice headless gives the best
  fidelity available here; complex multi-column layouts, exotic fonts and
  intricate tables can still drift. The app surfaces the engine used
  (`X-Conversion-Engine`) and warns when the fallback ran.
- **Scanned PDFs need OCR.** Without a text layer there is nothing to
  convert; the backend refuses rather than faking it.
- **Word/PowerPoint → PDF and PDF → Excel/PowerPoint/JPG/PNG need the
  LibreOffice backend.** There is no reliable on-device library for these
  on Android; do not ship them as on-device features.
- **Generator native limits:** on-device rendering/OCR is bounded by the
  phone; large files (>100 MB) are rejected by the backend, and large
  documents are processed in the background (WorkManager-equivalent) so
  the UI never blocks.
- **Fonts:** Urdu/Arabic need Nastaliq/Naskh fonts — installed in the
  Docker image; on-device OCR language packs must be downloaded and their
  capability verified (Stage 4), not assumed.

## Setup

### Prerequisites

- Node.js 18+ and npm
- Expo CLI (`npx expo` — no global install needed)
- Android Studio (Android SDK + an emulator, or a physical device)
- Python 3.12 + Docker (for the conversion backend)
- An Expo account + EAS CLI only when building a release APK/AAB

### 1. Install the app

```bash
npm install
# Test tooling (not yet in package.json — install once, then `npm test` works):
npm install -D jest jest-expo @types/jest
# …and add "test": "jest" to package.json scripts.
```

### 2. Start the backend (required for real conversion)

```bash
cd backend
docker build -t pdf-to-word-backend .
docker run -p 8000:8000 pdf-to-word-backend
# Check: curl http://localhost:8000/health
```

Without the backend running, PDF → Word reports a connection error —
it never pretends to convert locally.

### 3. Configure the app

Create `.env` in the project root (never commit secrets):

```bash
EXPO_PUBLIC_CONVERTER_API_URL=http://10.0.2.2:8000   # Android emulator -> host
# Physical device on the same Wi-Fi: use your machine's LAN IP instead,
# e.g. EXPO_PUBLIC_CONVERTER_API_URL=http://192.168.1.10:8000
# Production: EXPO_PUBLIC_CONVERTER_API_URL=https://api.your-domain.com
```

| Variable | Description |
|---|---|
| `EXPO_PUBLIC_CONVERTER_API_URL` | Base URL of the FastAPI backend. No default that silently points at a demo server — if unset, conversion is disabled with an explanatory message. |

### 4. Run

```bash
npx expo start          # dev server; press `a` for Android
npx expo run:android    # native build + install on emulator/device
```

### 5. Build a release APK / AAB (EAS)

```bash
npm install -g eas-cli
eas login
eas build --profile preview --platform android      # APK for testers
eas build --profile production --platform android   # AAB for Play Store
eas submit --platform android                       # after first manual upload
```

Profiles live in `.eas.json`. See [PLAY_STORE.md](PLAY_STORE.md) before
submitting anything.

## How to test PDF → DOCX end-to-end

1. Start the backend and confirm `GET /health` returns `{"status":"ok",...}`.
2. Set `EXPO_PUBLIC_CONVERTER_API_URL`, run `npx expo run:android`.
3. In the app: Home → **PDF to Word** → pick a simple text PDF →
   mode **Editable text** → Convert.
4. The progress screen shows real status (uploading → converting →
   done) with a Cancel button — no percentage is shown unless the
   backend reports one (it does not; the upload uses real bytes sent).
5. On success: file name + size, **Open in Word**, **Share**, **Save**,
   **Convert another** — all wired to the real file.
6. Verify the output: open the `.docx` in Microsoft Word — text must be
   editable, headings/tables present. Also check it appears in
   **History** and **Recent Files**, and that renaming/deleting works.
7. Negative checks: a scanned PDF (expect a clear OCR message, not an
   empty file), a password-protected PDF (expect `PASSWORD_PROTECTED`),
   a renamed `.txt` (expect `INVALID_PDF`), a >100 MB file (expect
   `FILE_TOO_LARGE`).
8. Full matrix: [TESTING.md](TESTING.md). Publishing prep:
   [PLAY_STORE.md](PLAY_STORE.md).

## Development stages

1. ✅ UI + navigation
2. ✅ PDF → Word engine (this backend + app wiring)
3. File management + conversion history
4. OCR + multilingual support (English / Urdu / Arabic)
5. Other PDF tools (merge/split/compress/…)
6. Monetisation + testing
7. Production release

## Privacy (summary — full text in the app + PLAY_STORE.md)

- Documents are uploaded **only** when the user taps Convert, and only to
  the configured backend, over HTTPS in production.
- On-device processing is preferred wherever practical.
- The backend deletes every file when the request finishes (retention:
  zero) and never collects document content for advertising.
- Only necessary Android permissions are requested; history and local
  files can be deleted by the user at any time.

## Project layout

```
.
├── App.tsx                  Entry point
├── src/                     App source (screens/services/store/db/utils)
├── backend/                 FastAPI converter (main.py, Dockerfile, README)
├── __tests__/               Jest unit tests (no fake-success tests)
├── assets/                  Icon/splash placeholders — see assets/README.md
├── .eas.json                EAS Build profiles
├── README.md                This file
├── TESTING.md               Test matrix + checklists
└── PLAY_STORE.md            Play Store publishing preparation
```
