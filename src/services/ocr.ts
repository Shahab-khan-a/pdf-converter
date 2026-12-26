/**
 * ocr.ts — OCR for scanned PDFs and images (Tesseract.js).
 *
 * - ocrImageToText: real OCR of one image file with tesseract.js.
 * - ocrPdfToDocx: renders each selected PDF page to an image, OCRs it,
 *   and builds a real .docx (RTL paragraphs for Urdu/Arabic).
 *
 * RENDERING LIMIT — read this before shipping:
 * Rendering a PDF page to a raster image needs a 2D canvas. In Expo Go
 * there is no canvas: pdfjs page.render() cannot run there. This module
 * therefore implements two real paths and refuses to fake the third:
 *   1. Web / Node: an HTML canvas (browser) or the `canvas` npm package
 *      (Node) is used — full on-device OCR works.
 *   2. React Native dev build: install a canvas implementation
 *      (e.g. `react-native-canvas` + `pdfjs-dist` with a custom canvas
 *      factory) and pass it via `setCanvasFactory()` — see below.
 *   3. Expo Go / no canvas available: ocrPdfToDocx throws
 *      RENDER_UNAVAILABLE with exact guidance. It never returns invented
 *      text. The supported fallback is cloud OCR via backendClient
 *      (only with the user's explicit consent in Settings).
 *
 * Languages: English (eng), Urdu (urd), Arabic (ara). Tesseract ships
 * `urd` and `ara` traineddata; Urdu/Arabic are right-to-left and are
 * written into the .docx with RTL paragraph settings.
 */
import * as FileSystem from 'expo-file-system';
import { Document, Packer, Paragraph, TextRun, AlignmentType } from 'docx';
import { pdfjsLib } from './pdfjs';
import { ConversionError } from './errors';
import {
  ensureOutputDir,
  outputPath,
  readFileAsBytes,
  uint8ArrayToBase64,
  uniqueOutputName,
  validateOutputFile,
  writeBase64String,
} from './pdfIo';
import { parsePageSelection } from './pdfToWord';

export type OcrLanguage = 'en' | 'ur' | 'ar';

export interface OcrWord {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

export interface OcrResult {
  text: string;
  confidence: number; // 0–100, mean word confidence from Tesseract
  words: OcrWord[];
  language: OcrLanguage;
  isRtl: boolean;
}

export interface OcrDocxResult {
  uri: string;
  fileName: string;
  fileSize: number;
  pageCount: number;
  pagesConverted: number;
  language: OcrLanguage;
}

const TESSERACT_LANG: Record<OcrLanguage, string> = {
  en: 'eng',
  ur: 'urd+eng', // Urdu documents often mix English labels/numbers
  ar: 'ara+eng',
};

export function isRtlLanguage(language: OcrLanguage): boolean {
  return language === 'ur' || language === 'ar';
}

function mimeTypeForImage(uri: string): string {
  const lower = uri.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

/** Read an image file and return a data URL Tesseract can recognise. */
async function imageUriToDataUrl(uri: string): Promise<string> {
  const bytes = await readFileAsBytes(uri);
  const base64 = uint8ArrayToBase64(bytes);
  if (!base64) {
    throw new ConversionError('INVALID_INPUT', 'The selected image is empty or unreadable.');
  }
  return `data:${mimeTypeForImage(uri)};base64,${base64}`;
}

/**
 * Run real OCR on one image file.
 * Returns the recognised text (possibly empty for a blank image — that is a
 * real result, not an error) plus per-word confidences and bounding boxes.
 */
export async function ocrImageToText(
  uri: string,
  language: OcrLanguage = 'en',
  onProgress?: (progress: number, stage: string) => void,
): Promise<OcrResult> {
  if (!uri) throw new ConversionError('INVALID_INPUT', 'No image file was selected.');
  onProgress?.(5, 'Loading OCR engine');
  const image = await imageUriToDataUrl(uri);

  // Dynamic import: tesseract.js is heavy (~2–4 MB + traineddata) and
  // must not be bundled into the app's startup path.
  const Tesseract = await import('tesseract.js');
  const worker = await Tesseract.createWorker(TESSERACT_LANG[language], undefined, {
    logger: (m: { status?: string; progress?: number }) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number') {
        onProgress?.(10 + Math.round(m.progress * 85), 'Recognising text');
      }
    },
  });
  try {
    onProgress?.(10, 'Recognising text');
    const { data } = await worker.recognize(image);
    const words: OcrWord[] = (data.words ?? []).map((w: {
      text: string;
      confidence: number;
      bbox: { x0: number; y0: number; x1: number; y1: number };
    }) => ({
      text: w.text,
      confidence: w.confidence,
      bbox: w.bbox,
    }));
    onProgress?.(100, 'Done');
    return {
      text: (data.text ?? '').replace(/\f/g, '\n').trim(),
      confidence: data.confidence ?? 0,
      words,
      language,
      isRtl: isRtlLanguage(language),
    };
  } finally {
    await worker.terminate();
  }
}

/* ------------------------------------------------------------------ */
/* PDF page rendering (canvas)                                         */
/* ------------------------------------------------------------------ */

/** Minimal canvas factory interface pdfjs needs to render a page. */
export interface CanvasFactory {
  create(
    width: number,
    height: number,
  ): {
    canvas: unknown;
    context: unknown;
  };
  reset(
    canvasAndContext: { canvas: unknown; context: unknown },
    width: number,
    height: number,
  ): void;
  destroy(canvasAndContext: { canvas: unknown; context: unknown }): void;
}

let rnCanvasFactory: CanvasFactory | null = null;

/**
 * Register a canvas factory for React Native dev builds
 * (e.g. backed by react-native-canvas). Call once at app startup.
 * Without this, ocrPdfToDocx / pdfToImages throw RENDER_UNAVAILABLE on
 * native — by design, rather than returning fake OCR text.
 */
export function setCanvasFactory(factory: CanvasFactory | null): void {
  rnCanvasFactory = factory;
}

function renderUnavailableError(): ConversionError {
  return new ConversionError(
    'RENDER_UNAVAILABLE',
    'PDF page rendering to JPG/PNG images is not available in this mobile build because no native canvas/WebView renderer is linked.',
    'Use the web version or add a native WebView/canvas renderer (e.g. react-native-webview) and rebuild the app.',
  );
}

interface RenderedPage {
  dataUrl: string;
  width: number;
  height: number;
}

/**
 * Render one pdfjs page to an image data URL.
 * Web: HTML canvas. Node: the `canvas` package (dynamic import, optional).
 * React Native: the factory registered via setCanvasFactory(), if any.
 * `format` is honoured on web/Node (canvas.toDataURL); native factories
 * that only support PNG fall back to PNG bytes.
 */
export async function renderPageToImage(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  page: any,
  scale = 2,
  format: 'png' | 'jpg' = 'png',
): Promise<RenderedPage> {
  const viewport = page.getViewport({ scale });

  // 1) Browser / web build.
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const context = canvas.getContext('2d');
    if (!context) throw renderUnavailableError();
    if (format === 'jpg') {
      context.fillStyle = '#FFFFFF';
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    await page.render({ canvasContext: context, viewport }).promise;
    return {
      dataUrl: canvas.toDataURL(format === 'jpg' ? 'image/jpeg' : 'image/png', 0.92),
      width: canvas.width,
      height: canvas.height,
    };
  }

  // 2) Node (tests / backend tooling): optional `canvas` package.
  // Guarded so Metro never emits `require(undefined)` in Android/iOS bundles.
  const isNode =
    typeof process !== 'undefined' &&
    typeof (process as { versions?: { node?: string } }).versions?.node === 'string';
  if (isNode) {
    try {
      // eslint-disable-next-line no-eval
      const nodeRequire = eval('require') as (id: string) => unknown;
      const canvasPkg = nodeRequire('canvas') as {
        createCanvas: (w: number, h: number) => {
          getContext: (kind: string) => unknown;
          toDataURL: (type?: string) => string;
          width: number;
          height: number;
        };
      };
      const canvas = canvasPkg.createCanvas(
        Math.floor(viewport.width),
        Math.floor(viewport.height),
      );
      const context = canvas.getContext('2d');
      await page.render({ canvasContext: context, viewport }).promise;
      return {
        dataUrl: canvas.toDataURL(format === 'jpg' ? 'image/jpeg' : 'image/png'),
        width: canvas.width,
        height: canvas.height,
      };
    } catch {
      // `canvas` is not installed in this Node environment — fall through.
    }
  }

  // 3) React Native dev build with a registered canvas factory.
  if (rnCanvasFactory) {
    const canvasAndContext = rnCanvasFactory.create(
      Math.floor(viewport.width),
      Math.floor(viewport.height),
    );
    try {
      await page
        .render({ canvasContext: canvasAndContext.context, viewport })
        .promise;
      // react-native-canvas exposes toDataURL on the canvas object.
      const canvas = canvasAndContext.canvas as { toDataURL?: () => Promise<string> | string };
      if (typeof canvas?.toDataURL !== 'function') throw renderUnavailableError();
      const dataUrl = await canvas.toDataURL();
      return {
        dataUrl,
        width: Math.floor(viewport.width),
        height: Math.floor(viewport.height),
      };
    } finally {
      rnCanvasFactory.destroy(canvasAndContext);
    }
  }

  throw renderUnavailableError();
}

/* ------------------------------------------------------------------ */
/* Scanned PDF -> DOCX                                                 */
/* ------------------------------------------------------------------ */

export async function ocrPdfToDocx(
  inputUri: string,
  inputName: string,
  language: OcrLanguage = 'en',
  options: {
    pages?: string;
    outputName?: string;
    scale?: number;
    isPremium?: boolean;
    onProgress?: (progress: number, stage: string, page?: number, totalPages?: number) => void;
  } = {},
): Promise<OcrDocxResult> {
  if (!inputUri) throw new ConversionError('INVALID_INPUT', 'No PDF file was selected.');
  const { onProgress } = options;
  const emit = (p: number, stage: string, page?: number, total?: number) =>
    onProgress?.(Math.max(0, Math.min(100, Math.round(p))), stage, page, total);

  emit(2, 'Opening PDF');
  const bytes = await readFileAsBytes(inputUri);
  let pdf: pdfjsLib.PDFDocumentProxy;
  try {
    pdf = await pdfjsLib.getDocument({ data: bytes, disableWorker: true, isEvalSupported: false, verbosity: 0 } as unknown as Parameters<typeof pdfjsLib.getDocument>[0]).promise;
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (/password|encrypted/i.test(message)) {
      throw new ConversionError('PASSWORD_PROTECTED', 'This PDF is password-protected.', undefined, err);
    }
    throw new ConversionError('CORRUPT_PDF', `Could not open this PDF: ${message || 'unknown error'}`, undefined, err);
  }

  const totalPages = pdf.numPages;
  const selected = parsePageSelection(options.pages, totalPages);
  const pageNumbers = [...selected].sort((a, b) => a - b);
  const rtl = isRtlLanguage(language);

  // One worker for the whole document: creating a worker per page would
  // re-download/reload traineddata every time.
  emit(4, 'Loading OCR engine');
  const Tesseract = await import('tesseract.js');
  const worker = await Tesseract.createWorker(TESSERACT_LANG[language]);
  const pageTexts: string[] = [];
  try {
    for (let idx = 0; idx < pageNumbers.length; idx++) {
      const pageNumber = pageNumbers[idx];
      emit(
        5 + (85 * idx) / pageNumbers.length,
        'Rendering page',
        pageNumber,
        totalPages,
      );
      const page = await pdf.getPage(pageNumber);
      const rendered = await renderPageToImage(page, options.scale ?? 2);
      emit(
        5 + (85 * idx) / pageNumbers.length + 5,
        'Recognising text',
        pageNumber,
        totalPages,
      );
      const { data } = await worker.recognize(rendered.dataUrl);
      pageTexts.push((data.text ?? '').replace(/\f/g, '\n').trim());
    }
  } finally {
    await worker.terminate();
  }

  const allText = pageTexts.join('\n\n').trim();
  if (!allText) {
    throw new ConversionError(
      'NO_TEXT_OCR_NEEDED',
      'OCR found no readable text in the selected pages.',
      'Check the scan quality, or try a different OCR language in Settings.',
    );
  }

  emit(92, 'Building Word document');
  const baseName = (options.outputName ?? inputName.replace(/\.pdf$/i, '') ?? 'document').trim();
  const paragraphs = allText.split(/\n{2,}/).flatMap((block) => {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    return lines.map(
      (line) =>
        new Paragraph({
          alignment: rtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
          bidirectional: rtl,
          spacing: { after: 80, line: 276 },
          children: [new TextRun({ text: line, size: 24 })],
        }),
    );
  });

  const doc = new Document({
    title: baseName,
    creator: 'PDF to Word – Smart Document Converter',
    sections: [{ children: paragraphs }],
  });

  emit(96, 'Writing file');
  const fileName = await uniqueOutputName(baseName || 'document', '.docx');
  await ensureOutputDir();
  const outUri = outputPath(fileName);
  const base64 = await Packer.toBase64String(doc);
  await writeBase64String(outUri, base64);
  const fileSize = await validateOutputFile(outUri, 'docx');
  emit(100, 'Done');
  return {
    uri: outUri,
    fileName,
    fileSize,
    pageCount: totalPages,
    pagesConverted: pageNumbers.length,
    language,
  };
}

/** OCR a single image straight into a .docx (one paragraph per line). */
export async function ocrImageToDocx(
  uri: string,
  inputName: string,
  language: OcrLanguage = 'en',
): Promise<OcrDocxResult> {
  const result = await ocrImageToText(uri, language);
  const rtl = result.isRtl;
  const paragraphs = result.text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map(
      (line) =>
        new Paragraph({
          alignment: rtl ? AlignmentType.RIGHT : AlignmentType.LEFT,
          bidirectional: rtl,
          spacing: { after: 80, line: 276 },
          children: [new TextRun({ text: line, size: 24 })],
        }),
    );
  if (paragraphs.length === 0) {
    throw new ConversionError('NO_TEXT_OCR_NEEDED', 'OCR found no readable text in this image.');
  }
  const baseName = (inputName.replace(/\.[^.]+$/, '') || 'document').trim();
  const doc = new Document({
    title: baseName,
    creator: 'PDF to Word – Smart Document Converter',
    sections: [{ children: paragraphs }],
  });
  const fileName = await uniqueOutputName(baseName, '.docx');
  await ensureOutputDir();
  const outUri = outputPath(fileName);
  await writeBase64String(outUri, await Packer.toBase64String(doc));
  const fileSize = await validateOutputFile(outUri, 'docx');
  return { uri: outUri, fileName, fileSize, pageCount: 1, pagesConverted: 1, language };
}
