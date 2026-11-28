/**
 * pdfToWord.ts — real PDF → DOCX conversion (on-device).
 *
 * Pipeline (no fake output, no fake progress):
 *   1. Read the PDF bytes, enforce the size limit (100 MB free / 500 MB
 *      premium) and load it with pdfjs-dist.
 *   2. Extract positioned text items per page (x, y, font size, font name),
 *      group them into lines, then paragraphs.
 *   3. Detect headings (large font) and tables (repeated column x-clusters).
 *   4. Build a genuine .docx with the `docx` library and write it to
 *      SmartConverter/<outputName>.docx.
 *   5. Validate the output (exists, non-empty, ZIP/PK magic) before
 *      reporting success. Any failure throws ConversionError.
 *
 * LIMITS — read before promising layout fidelity to a user:
 * - The `docx` library alone cannot perfectly preserve complex PDF layout.
 *   A PDF is a fixed-position drawing; a DOCX is flowing text. `editable`
 *   mode therefore produces clean, flowing, editable paragraphs (headings,
 *   tables, alignment preserved where detectable). `layout` mode is a
 *   best-effort approximation: it keeps line order, indentation and vertical
 *   spacing via indents/spacing, and keeps detected tables as tables — it
 *   does not reproduce pixel-perfect absolute positioning.
 * - Embedded images are extracted best-effort via pdfjs operator lists;
 *   vector drawings, gradients and some embedded images cannot be recovered
 *   on-device and are skipped (the text is never faked to compensate).
 * - Scanned/image-only PDFs contain no text layer: conversion throws
 *   NO_TEXT_OCR_NEEDED — route those files to ocrPdfToDocx instead.
 * - Encrypted PDFs throw PASSWORD_PROTECTED; corrupt files CORRUPT_PDF.
 *
 * Progress callbacks are real: they fire after each page is extracted and
 * after each build stage, as a fraction of pages actually processed.
 */
import * as FileSystem from 'expo-file-system';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import * as pdfjsLib from 'pdfjs-dist';
import { ConversionError } from './errors';
import {
  ensureOutputDir,
  getFileSize,
  isDocxBytes,
  outputPath,
  readFileAsBytes,
  readFileHeadBase64,
  base64ToUint8Array,
  uniqueOutputName,
  validateOutputFile,
} from './pdfIo';

// pdfjs needs its worker. In Expo the legacy build is the one that runs
// under Hermes; the assignment is guarded so a missing worker surfaces as
// a clear error instead of a silent hang.
try {
  const gwo = (pdfjsLib as unknown as { GlobalWorkerOptions?: { workerSrc?: string } })
    .GlobalWorkerOptions;
  if (gwo && !gwo.workerSrc) {
    // Metro resolves this to the bundled worker in a dev build / web.
    const req = (globalThis as unknown as { require?: (id: string) => unknown }).require;
    if (typeof req === 'function') {
      gwo.workerSrc = req('pdfjs-dist/legacy/build/pdf.worker.min.js') as string;
    }
  }
} catch {
  // Worker setup is best-effort here; getDocument will throw a usable
  // error if the worker truly cannot load.
}

export const MAX_FILE_SIZE_FREE = 100 * 1024 * 1024; // 100 MB
export const MAX_FILE_SIZE_PREMIUM = 500 * 1024 * 1024; // 500 MB

export type ConversionMode = 'editable' | 'layout';

export interface ConversionSettings {
  /** 'editable' = flowing paragraphs; 'layout' = best-effort position preservation. */
  mode: ConversionMode;
  /** Page selection like "1-3,5" or "all". Defaults to all pages. */
  pages?: string;
  /** Output file name without extension. Defaults to the input name. */
  outputName?: string;
  /** Premium unlocks the 500 MB limit. Defaults to false (100 MB). */
  isPremium?: boolean;
  /** Include embedded images when they can be extracted. Defaults to true. */
  includeImages?: boolean;
}

export interface ConversionResult {
  uri: string;
  fileName: string;
  fileSize: number;
  pageCount: number;
  pagesConverted: number;
  mode: ConversionMode;
}

export type ProgressCallback = (
  progress: number, // 0–100, based on pages actually processed
  stage: string,
  page?: number,
  totalPages?: number,
) => void;

/* ------------------------------------------------------------------ */
/* Page selection                                                      */
/* ------------------------------------------------------------------ */

/** Parse "1-3,5" / "all" into a sorted set of 1-based page numbers. */
export function parsePageSelection(selection: string | undefined, totalPages: number): Set<number> {
  const pages = new Set<number>();
  const raw = (selection ?? '').trim().toLowerCase();
  if (!raw || raw === 'all') {
    for (let i = 1; i <= totalPages; i++) pages.add(i);
    return pages;
  }
  for (const part of raw.split(',')) {
    const token = part.trim();
    if (!token) continue;
    const range = token.match(/^(\d+)\s*-\s*(\d+)$/);
    if (range) {
      const start = Math.max(1, parseInt(range[1], 10));
      const end = Math.min(totalPages, parseInt(range[2], 10));
      if (start > end) {
        throw new ConversionError('INVALID_INPUT', `Invalid page range "${token}".`);
      }
      for (let i = start; i <= end; i++) pages.add(i);
    } else if (/^\d+$/.test(token)) {
      const n = parseInt(token, 10);
      if (n < 1 || n > totalPages) {
        throw new ConversionError(
          'INVALID_INPUT',
          `Page ${n} does not exist. This PDF has ${totalPages} pages.`,
        );
      }
      pages.add(n);
    } else {
      throw new ConversionError(
        'INVALID_INPUT',
        `Could not understand page selection "${selection}". Use e.g. "1-3,5" or "all".`,
      );
    }
  }
  if (pages.size === 0) throw new ConversionError('INVALID_INPUT', 'No pages selected.');
  return pages;
}

/* ------------------------------------------------------------------ */
/* Text extraction                                                     */
/* ------------------------------------------------------------------ */

interface TextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  fontName: string;
}

interface TextLine {
  items: TextItem[];
  text: string;
  y: number;
  x: number;
  fontSize: number;
  fontName: string;
}

interface PageContent {
  pageNumber: number;
  width: number;
  height: number;
  lines: TextLine[];
  images: Array<{ data: Uint8Array; width: number; height: number }>;
}

function groupItemsIntoLines(items: TextItem[]): TextLine[] {
  if (items.length === 0) return [];
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: TextItem[][] = [];
  for (const item of sorted) {
    const tolerance = Math.max(3, item.fontSize * 0.3);
    const line = lines.find((l) => Math.abs(l[0].y - item.y) <= tolerance);
    if (line) line.push(item);
    else lines.push([item]);
  }
  return lines
    .map((lineItems) => {
      const ordered = [...lineItems].sort((a, b) => a.x - b.x);
      // Re-insert a space when two items are far apart horizontally.
      let text = '';
      for (let i = 0; i < ordered.length; i++) {
        if (i > 0) {
          const prev = ordered[i - 1];
          const gap = ordered[i].x - (prev.x + prev.width);
          if (gap > Math.max(2, prev.fontSize * 0.25) && !text.endsWith(' ')) text += ' ';
        }
        text += ordered[i].str;
      }
      const first = ordered[0];
      return {
        items: ordered,
        text: text.replace(/\s+/g, ' ').trim(),
        y: first.y,
        x: first.x,
        fontSize: first.fontSize,
        fontName: first.fontName,
      };
    })
    .filter((l) => l.text.length > 0)
    .sort((a, b) => b.y - a.y);
}

/** Median font size of a page — the baseline for heading detection. */
function medianFontSize(lines: TextLine[]): number {
  if (lines.length === 0) return 11;
  const sizes = lines.map((l) => l.fontSize).sort((a, b) => a - b);
  return sizes[Math.floor(sizes.length / 2)] || 11;
}

/**
 * Detect table blocks: runs of >= 2 consecutive lines that share >= 2
 * column x-positions (within 5 pt). Returns blocks as { start, end } line
 * indexes; everything else is flowing text.
 */
function detectTableBlocks(lines: TextLine[]): Array<{ start: number; end: number }> {
  const columnXs = (line: TextLine): number[] => {
    const xs: number[] = [];
    for (const item of line.items) {
      if (!xs.some((x) => Math.abs(x - item.x) <= 5)) xs.push(item.x);
    }
    return xs.sort((a, b) => a - b);
  };
  const blocks: Array<{ start: number; end: number }> = [];
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    const cols = columnXs(lines[i]);
    const prevCols = i > 0 ? columnXs(lines[i - 1]) : [];
    const shared = cols.filter((x) => prevCols.some((p) => Math.abs(p - x) <= 5)).length;
    const isTableRow = cols.length >= 2 && (i === 0 || shared >= 2 || (start >= 0 && shared >= 1));
    if (isTableRow && start < 0) start = i;
    if (!isTableRow && start >= 0) {
      if (i - start >= 2) blocks.push({ start, end: i - 1 });
      start = -1;
    }
  }
  if (start >= 0 && lines.length - start >= 2) blocks.push({ start, end: lines.length - 1 });
  return blocks;
}

/**
 * Split one text line into cells at wide horizontal gaps (table columns).
 * Returns the cell texts in column order.
 */
function splitLineIntoCells(line: TextLine): string[] {
  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < line.items.length; i++) {
    if (i > 0) {
      const prev = line.items[i - 1];
      const gap = line.items[i].x - (prev.x + prev.width);
      if (gap > Math.max(10, prev.fontSize * 0.9)) {
        cells.push(current.replace(/\s+/g, ' ').trim());
        current = '';
      } else if (gap > Math.max(2, prev.fontSize * 0.25) && !current.endsWith(' ')) {
        current += ' ';
      }
    }
    current += line.items[i].str;
  }
  cells.push(current.replace(/\s+/g, ' ').trim());
  return cells.filter((c) => c.length > 0);
}

/** Best-effort embedded-image extraction; returns [] when not possible. */
async function extractPageImages(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  page: any,
): Promise<Array<{ data: Uint8Array; width: number; height: number }>> {
  try {
    const opList = await page.getOperatorList();
    const OPS = pdfjsLib.OPS;
    const names: string[] = [];
    for (let i = 0; i < opList.fnArray.length; i++) {
      if (opList.fnArray[i] === OPS.paintImageXObject) {
        const name = opList.argsArray[i]?.[0];
        if (typeof name === 'string' && !names.includes(name)) names.push(name);
      }
    }
    const images: Array<{ data: Uint8Array; width: number; height: number }> = [];
    for (const name of names) {
      try {
        const img = await new Promise<unknown>((resolve) => {
          let done = false;
          const finish = (value: unknown) => {
            if (!done) {
              done = true;
              resolve(value);
            }
          };
          try {
            page.objs.get(name, (obj: unknown) => finish(obj));
          } catch {
            finish(null);
          }
          setTimeout(() => finish(null), 1500);
        });
        // pdfjs returns a PDFImage / bitmap-like object in web builds.
        // In React Native there is no canvas to re-encode it, so only
        // already-encoded image bytes can be used; anything else is skipped.
        const candidate = img as { data?: Uint8Array; width?: number; height?: number } | null;
        if (
          candidate?.data instanceof Uint8Array &&
          candidate.data.length > 100 &&
          (candidate.data[0] === 0xff || candidate.data[0] === 0x89)
        ) {
          images.push({
            data: candidate.data,
            width: candidate.width ?? 0,
            height: candidate.height ?? 0,
          });
        }
      } catch {
        // One bad image must not fail the whole conversion.
      }
    }
    return images;
  } catch {
    return [];
  }
}

/* ------------------------------------------------------------------ */
/* DOCX building                                                       */
/* ------------------------------------------------------------------ */

const TWIPS_PER_POINT = 20;

function isHeading(line: TextLine, medianSize: number): boolean {
  const bold = /bold|black|heavy/i.test(line.fontName);
  return (
    line.fontSize >= medianSize * 1.35 &&
    line.text.length <= 120 &&
    (bold || line.fontSize >= medianSize * 1.6)
  );
}

function headingLevel(line: TextLine, medianSize: number): (typeof HeadingLevel)[keyof typeof HeadingLevel] {
  if (line.fontSize >= medianSize * 2) return HeadingLevel.HEADING_1;
  if (line.fontSize >= medianSize * 1.6) return HeadingLevel.HEADING_2;
  return HeadingLevel.HEADING_3;
}

function alignmentFor(line: TextLine, pageWidth: number): (typeof AlignmentType)[keyof typeof AlignmentType] {
  const lineEnd = line.x + line.items.reduce((w, it) => w + it.width, 0);
  const leftMargin = line.x;
  const rightMargin = pageWidth - lineEnd;
  if (Math.abs(leftMargin - rightMargin) < 20 && leftMargin > 30) return AlignmentType.CENTER;
  if (rightMargin < 15 && leftMargin > 60) return AlignmentType.RIGHT;
  return AlignmentType.LEFT;
}

function buildTableBlock(lines: TextLine[]): Table {
  const rows = lines.map((line, rowIndex) => {
    const cells = splitLineIntoCells(line);
    return new TableRow({
      tableHeader: rowIndex === 0,
      children: cells.map(
        (cell) =>
          new TableCell({
            shading:
              rowIndex === 0 ? { type: ShadingType.CLEAR, fill: 'D9E2F3' } : undefined,
            borders: {
              top: { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' },
              left: { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' },
              right: { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' },
            },
            children: [
              new Paragraph({
                children: [
                  new TextRun({ text: cell, size: 22, bold: rowIndex === 0 }),
                ],
              }),
            ],
          }),
      ),
    });
  });
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows,
  });
}

function buildDocument(pages: PageContent[], settings: ConversionSettings): Document {
  const children: Array<Paragraph | Table> = [];

  for (const page of pages) {
    const median = medianFontSize(page.lines);
    const tableBlocks = detectTableBlocks(page.lines);
    const inTable = new Set<number>();
    for (const b of tableBlocks) for (let i = b.start; i <= b.end; i++) inTable.add(i);

    let prevY: number | null = null;
    let prevFontSize = median;

    const pushLineParagraph = (line: TextLine, lineIndex: number) => {
      const gap = prevY === null ? 0 : prevY - line.y;
      const heading = isHeading(line, median);
      if (settings.mode === 'layout') {
        // Best-effort position preservation: indent from the line's x and
        // vertical spacing from the gap to the previous line.
        children.push(
          new Paragraph({
            heading: heading ? headingLevel(line, median) : undefined,
            alignment: heading ? AlignmentType.LEFT : alignmentFor(line, page.width),
            indent: { left: Math.max(0, Math.round(line.x * TWIPS_PER_POINT)) },
            spacing: {
              before: Math.max(0, Math.min(240, Math.round((gap - prevFontSize) * TWIPS_PER_POINT))),
              after: 40,
              line: 276,
            },
            children: [
              new TextRun({
                text: line.text,
                size: Math.round(line.fontSize * 2),
                bold: /bold/i.test(line.fontName),
              }),
            ],
          }),
        );
      } else {
        children.push(
          new Paragraph({
            heading: heading ? headingLevel(line, median) : undefined,
            alignment: heading ? AlignmentType.LEFT : alignmentFor(line, page.width),
            spacing: { after: heading ? 120 : 80, line: 276 },
            children: [
              new TextRun({
                text: line.text,
                size: heading ? undefined : Math.round(line.fontSize * 2),
                bold: /bold/i.test(line.fontName),
              }),
            ],
          }),
        );
      }
      prevY = line.y;
      prevFontSize = line.fontSize;
      void lineIndex;
    };

    for (let i = 0; i < page.lines.length; i++) {
      if (inTable.has(i)) {
        const block = tableBlocks.find((b) => b.start === i);
        if (block) {
          children.push(buildTableBlock(page.lines.slice(block.start, block.end + 1)));
          children.push(new Paragraph({ spacing: { after: 120 } }));
          prevY = page.lines[block.end].y;
          i = block.end;
          continue;
        }
      }
      pushLineParagraph(page.lines[i], i);
    }

    if (settings.includeImages !== false && page.images.length > 0) {
      for (const img of page.images) {
        try {
          const width = img.width > 0 ? Math.min(600, img.width) : 500;
          const height =
            img.width > 0 && img.height > 0
              ? Math.round((width * img.height) / img.width)
              : 300;
          children.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                new ImageRun({
                  data: img.data,
                  transformation: { width, height },
                  type: 'png',
                } as any),
              ],
            }),
          );
        } catch {
          // An unusable image is skipped, never faked.
        }
      }
    }

    // Page break between converted pages (not after the last one).
    if (page !== pages[pages.length - 1]) {
      children.push(new Paragraph({ children: [], pageBreakBefore: true }));
    }
  }

  return new Document({
    title: settings.outputName ?? 'Converted Document',
    creator: 'PDF to Word – Smart Document Converter',
    sections: [{ children }],
  });
}

/* ------------------------------------------------------------------ */
/* Main conversion                                                     */
/* ------------------------------------------------------------------ */

export async function convertPdfToDocx(
  inputUri: string,
  inputName: string,
  settings: ConversionSettings,
  onProgress?: ProgressCallback,
): Promise<ConversionResult> {
  if (!inputUri) throw new ConversionError('INVALID_INPUT', 'No PDF file was selected.');
  const emit = (p: number, stage: string, page?: number, total?: number) =>
    onProgress?.(Math.max(0, Math.min(100, Math.round(p))), stage, page, total);

  emit(1, 'Reading file');
  const size = await getFileSize(inputUri);
  const limit = settings.isPremium ? MAX_FILE_SIZE_PREMIUM : MAX_FILE_SIZE_FREE;
  if (size !== null && size > limit) {
    throw new ConversionError(
      'TOO_LARGE',
      `This PDF is ${(size / 1024 / 1024).toFixed(1)} MB, over the ${
        settings.isPremium ? '500' : '100'
      } MB limit${settings.isPremium ? '' : ' for free conversions'}.`,
      settings.isPremium
        ? 'Split the PDF into smaller parts and convert them separately.'
        : 'Upgrade to Premium for files up to 500 MB, or split the PDF first.',
    );
  }

  const bytes = await readFileAsBytes(inputUri);
  if (bytes.length === 0) {
    throw new ConversionError('CORRUPT_PDF', 'The selected file is empty.');
  }
  if (!(bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) {
    throw new ConversionError(
      'CORRUPT_PDF',
      'The selected file is not a valid PDF (missing %PDF header).',
      'Pick a different PDF file.',
    );
  }

  emit(3, 'Opening PDF');
  let pdf: pdfjsLib.PDFDocumentProxy;
  try {
    const loadingTask = pdfjsLib.getDocument({ data: bytes });
    pdf = await loadingTask.promise;
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (/password|encrypted/i.test(message)) {
      throw new ConversionError(
        'PASSWORD_PROTECTED',
        'This PDF is password-protected.',
        'Unlock it first (PDF Tools → Unlock PDF) and try again.',
        err,
      );
    }
    if (/invalid|corrupt|damaged|trailer|xref/i.test(message)) {
      throw new ConversionError(
        'CORRUPT_PDF',
        'This PDF appears to be corrupted and could not be opened.',
        'Try re-exporting or re-downloading the PDF.',
        err,
      );
    }
    throw new ConversionError('CORRUPT_PDF', `Could not open this PDF: ${message || 'unknown error'}`, undefined, err);
  }

  const totalPages = pdf.numPages;
  const selected = parsePageSelection(settings.pages, totalPages);
  const pageNumbers = [...selected].sort((a, b) => a - b);

  // Extract text page by page. Progress = pages actually processed.
  const pages: PageContent[] = [];
  let totalTextChars = 0;
  for (let idx = 0; idx < pageNumbers.length; idx++) {
    const pageNumber = pageNumbers[idx];
    emit(5 + (80 * idx) / pageNumbers.length, 'Extracting text', pageNumber, totalPages);
    const page = await pdf.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();
    const items: TextItem[] = [];
    for (const raw of textContent.items) {
      const item = raw as unknown as {
        str?: string;
        transform?: number[];
        width?: number;
        height?: number;
        fontName?: string;
      };
      if (!item.str || !item.transform || item.str.trim().length === 0) continue;
      const fontSize = Math.abs(item.transform[3] || item.height || 11);
      items.push({
        str: item.str,
        x: item.transform[4] ?? 0,
        y: item.transform[5] ?? 0,
        width: item.width ?? 0,
        fontSize,
        fontName: item.fontName ?? '',
      });
    }
    const lines = groupItemsIntoLines(items);
    totalTextChars += lines.reduce((sum, l) => sum + l.text.length, 0);
    const images =
      settings.includeImages !== false ? await extractPageImages(page) : [];
    pages.push({
      pageNumber,
      width: viewport.width,
      height: viewport.height,
      lines,
      images,
    });
  }

  if (totalTextChars === 0) {
    throw new ConversionError(
      'NO_TEXT_OCR_NEEDED',
      'No selectable text was found in the selected pages. This looks like a scanned PDF.',
      'Use OCR Scanner to convert it into an editable Word document.',
    );
  }

  emit(88, 'Building Word document');
  const baseName = (settings.outputName ?? inputName.replace(/\.pdf$/i, '') ?? 'document')
    .replace(/\.docx$/i, '')
    .trim();
  const doc = buildDocument(pages, { ...settings, outputName: baseName });

  emit(93, 'Writing file');
  const fileName = await uniqueOutputName(baseName || 'document', '.docx');
  const dir = await ensureOutputDir();
  const outUri = outputPath(fileName);
  let base64: string;
  try {
    base64 = await Packer.toBase64String(doc);
  } catch (err) {
    throw new ConversionError('WRITE_FAILED', 'Failed to build the Word document.', undefined, err);
  }
  try {
    await FileSystem.writeAsStringAsync(outUri, base64, {
      encoding: FileSystem.EncodingType.Base64,
    });
  } catch (err) {
    throw new ConversionError(
      'WRITE_FAILED',
      'Could not save the converted file. Storage may be full.',
      'Free up space and try again.',
      err,
    );
  }

  // Validate before reporting success: real file, non-empty, ZIP magic.
  const fileSize = await validateOutputFile(outUri, 'docx');
  const head = base64ToUint8Array(await readFileHeadBase64(outUri));
  if (!isDocxBytes(head)) {
    throw new ConversionError('WRITE_FAILED', 'The generated Word file failed validation.');
  }
  void dir;

  emit(100, 'Done');
  return {
    uri: outUri,
    fileName,
    fileSize,
    pageCount: totalPages,
    pagesConverted: pageNumbers.length,
    mode: settings.mode,
  };
}
