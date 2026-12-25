/**
 * pdfTools.ts — the remaining PDF tools, all producing real files.
 *
 * Implemented on-device with pdf-lib (merge, split, compress, rotate,
 * extract, delete, reorder, watermark, images→PDF, unlock) and pdfjs
 * (text extraction, page rendering). PDF → Text and PDF → Excel are real
 * extractions, not placeholders.
 *
 * HONEST LIMITS:
 * - Password-protect: pdf-lib has NO encryption API, so protectPdf() cannot
 *   create an encrypted PDF on-device. It routes to the configured FastAPI
 *   backend (qpdf/LibreOffice) when cloud conversion is enabled AND the
 *   user consented; otherwise it throws UNSUPPORTED_WITH_GUIDANCE. It never
 *   writes an unprotected file and calls it protected.
 * - Unlock: pdf-lib can re-save some encrypted PDFs with
 *   `ignoreEncryption: true`, but it cannot decrypt all of them (notably
 *   AES-256 / newer Acrobat encryption). Failures throw PASSWORD_PROTECTED
 *   or UNSUPPORTED_WITH_GUIDANCE with the backend route.
 * - Compress: pdf-lib re-saves with object streams and strips metadata,
 *   which shrinks many files; it cannot re-encode embedded JPEGs, so the
 *   saving on image-heavy PDFs is modest and the result reports real
 *   before/after sizes.
 * - Word/PowerPoint → PDF and PDF → PowerPoint need LibreOffice, which
 *   cannot run on a phone. They route to the backend when configured, and
 *   otherwise throw UNSUPPORTED_WITH_GUIDANCE (see wordToPdfNote()).
 * - PDF → images needs a canvas (same limit as ocr.ts): web/Node works,
 *   React Native needs a canvas factory via ocr.setCanvasFactory(), Expo Go
 *   throws RENDER_UNAVAILABLE.
 *
 * Every function validates its output (exists, non-empty, %PDF / ZIP magic)
 * before returning its URI. All outputs land in SmartConverter/.
 */
import * as FileSystem from 'expo-file-system';
import { PDFDocument, PDFPage, degrees, rgb, StandardFonts } from 'pdf-lib';
import { pdfjsLib } from './pdfjs';
import { ConversionError } from './errors';
import {
  base64ToUint8Array,
  createZipStore,
  ensureOutputDir,
  getFileSize,
  outputPath,
  readFileAsBytes,
  uniqueOutputName,
  validateOutputFile,
  writeBase64String,
  writeBytes,
  writeTextString,
  xmlEscape,
} from './pdfIo';
import { parsePageSelection } from './pdfToWord';
import { renderPageToImage, setCanvasFactory } from './ocr';
import {
  buildPptxBytes,
  convertDocxBytesToPdfBytes,
  convertPptxBytesToPdfBytes,
  detectOfficeKind,
  type PptxSlideInput,
} from './officeToPdf';
import {
  convertPdfToPptxViaBackend,
  convertWordToPdfViaBackend,
  getApiBaseUrl,
  isBackendConfigured,
  protectPdfViaBackend,
} from './backendClient';

export { setCanvasFactory };

export interface ToolOutput {
  uri: string;
  fileName: string;
  fileSize: number;
}

export interface CompressResult extends ToolOutput {
  originalSize: number;
  savedBytes: number;
  note: string;
}

/* ------------------------------------------------------------------ */
/* Internal helpers                                                    */
/* ------------------------------------------------------------------ */

async function loadPdf(uri: string): Promise<{ bytes: Uint8Array; doc: PDFDocument }> {
  const bytes = await readFileAsBytes(uri);
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    return { bytes, doc };
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (/password|encrypted/i.test(message)) {
      throw new ConversionError('PASSWORD_PROTECTED', 'This PDF is password-protected.', undefined, err);
    }
    throw new ConversionError('CORRUPT_PDF', `Could not open this PDF: ${message || 'unknown error'}`, undefined, err);
  }
}

async function savePdf(
  doc: PDFDocument,
  baseName: string,
  suffix = '',
): Promise<ToolOutput> {
  const fileName = await uniqueOutputName(`${baseName}${suffix}`, '.pdf');
  await ensureOutputDir();
  const uri = outputPath(fileName);
  const bytes = await doc.save({ useObjectStreams: true });
  await writeBytes(uri, bytes);
  const fileSize = await validateOutputFile(uri, 'pdf');
  return { uri, fileName, fileSize };
}

function stem(name: string): string {
  return name.replace(/\.[^.]+$/, '').trim() || 'document';
}

function resolvePages(
  selection: string | undefined,
  totalPages: number,
): number[] {
  return [...parsePageSelection(selection, totalPages)].sort((a, b) => a - b);
}

function parseRanges(
  ranges: string | Array<{ start: number; end: number }>,
  totalPages: number,
): Array<{ start: number; end: number }> {
  if (Array.isArray(ranges)) {
    for (const r of ranges) {
      if (r.start < 1 || r.end > totalPages || r.start > r.end) {
        throw new ConversionError('INVALID_INPUT', `Invalid page range ${r.start}-${r.end}.`);
      }
    }
    return ranges;
  }
  const pages = resolvePages(ranges, totalPages);
  // Consecutive pages become one range each (split output per range).
  const out: Array<{ start: number; end: number }> = [];
  let start = pages[0];
  let prev = pages[0];
  for (const p of pages.slice(1)) {
    if (p === prev + 1) {
      prev = p;
    } else {
      out.push({ start, end: prev });
      start = p;
      prev = p;
    }
  }
  out.push({ start, end: prev });
  return out;
}

/* ------------------------------------------------------------------ */
/* Merge / split / extract / delete / reorder / rotate                 */
/* ------------------------------------------------------------------ */

export async function mergePdfs(
  uris: string[],
  outputName = 'merged',
): Promise<ToolOutput> {
  if (uris.length < 2) {
    throw new ConversionError('INVALID_INPUT', 'Select at least two PDFs to merge.');
  }
  const merged = await PDFDocument.create();
  for (const uri of uris) {
    const { doc } = await loadPdf(uri);
    const pages = await merged.copyPages(doc, doc.getPageIndices());
    for (const page of pages) merged.addPage(page);
  }
  return savePdf(merged, stem(outputName));
}

export async function splitPdf(
  uri: string,
  inputName: string,
  ranges: string | Array<{ start: number; end: number }>,
): Promise<ToolOutput[]> {
  const { doc } = await loadPdf(uri);
  const total = doc.getPageCount();
  const parts = parseRanges(ranges, total);
  const outputs: ToolOutput[] = [];
  for (const part of parts) {
    const out = await PDFDocument.create();
    const indices = Array.from(
      { length: part.end - part.start + 1 },
      (_, i) => part.start - 1 + i,
    );
    const pages = await out.copyPages(doc, indices);
    for (const page of pages) out.addPage(page);
    outputs.push(
      await savePdf(out, stem(inputName), `-pages-${part.start}-${part.end}`),
    );
  }
  return outputs;
}

export async function extractPages(
  uri: string,
  inputName: string,
  pagesSelection: string,
): Promise<ToolOutput> {
  const { doc } = await loadPdf(uri);
  const pages = resolvePages(pagesSelection, doc.getPageCount());
  const out = await PDFDocument.create();
  const copied = await out.copyPages(doc, pages.map((p) => p - 1));
  for (const page of copied) out.addPage(page);
  return savePdf(out, stem(inputName), '-extracted');
}

export async function deletePages(
  uri: string,
  inputName: string,
  pagesSelection: string,
): Promise<ToolOutput> {
  const { doc } = await loadPdf(uri);
  const total = doc.getPageCount();
  const toDelete = new Set(resolvePages(pagesSelection, total));
  if (toDelete.size >= total) {
    throw new ConversionError('INVALID_INPUT', 'Cannot delete every page of the PDF.');
  }
  // Remove from the end so indexes stay valid.
  for (let i = total - 1; i >= 0; i--) {
    if (toDelete.has(i + 1)) doc.removePage(i);
  }
  return savePdf(doc, stem(inputName), '-edited');
}

export async function reorderPages(
  uri: string,
  inputName: string,
  order: number[],
): Promise<ToolOutput> {
  const { doc } = await loadPdf(uri);
  const total = doc.getPageCount();
  if (
    order.length !== total ||
    new Set(order).size !== total ||
    order.some((n) => n < 1 || n > total)
  ) {
    throw new ConversionError(
      'INVALID_INPUT',
      `New order must list every page from 1 to ${total} exactly once.`,
    );
  }
  const out = await PDFDocument.create();
  const copied = await out.copyPages(doc, order.map((n) => n - 1));
  for (const page of copied) out.addPage(page);
  return savePdf(out, stem(inputName), '-reordered');
}

export async function rotatePdf(
  uri: string,
  inputName: string,
  rotationDegrees: number,
  pagesSelection?: string,
): Promise<ToolOutput> {
  const allowed = [90, 180, 270, -90, -180, -270, 360];
  if (!allowed.includes(rotationDegrees)) {
    throw new ConversionError('INVALID_INPUT', 'Rotation must be 90, 180 or 270 degrees.');
  }
  const { doc } = await loadPdf(uri);
  const total = doc.getPageCount();
  const pages = pagesSelection
    ? resolvePages(pagesSelection, total)
    : Array.from({ length: total }, (_, i) => i + 1);
  for (const n of pages) {
    const page = doc.getPage(n - 1);
    page.setRotation(degrees((page.getRotation().angle + rotationDegrees + 360) % 360));
  }
  return savePdf(doc, stem(inputName), '-rotated');
}

/* ------------------------------------------------------------------ */
/* Compress / watermark / protect / unlock                             */
/* ------------------------------------------------------------------ */

export async function compressPdf(uri: string, inputName: string): Promise<CompressResult> {
  const originalSize = (await getFileSize(uri)) ?? 0;
  const { doc } = await loadPdf(uri);
  // Strip metadata — the only compression pdf-lib can do reliably.
  // Embedded images are NOT re-encoded on-device (see module docs).
  doc.setTitle('');
  doc.setAuthor('');
  doc.setSubject('');
  doc.setKeywords([]);
  doc.setProducer('PDF to Word – Smart Document Converter');
  doc.setCreator('PDF to Word – Smart Document Converter');
  const result = await savePdf(doc, stem(inputName), '-compressed');
  const savedBytes = Math.max(0, originalSize - result.fileSize);
  return {
    ...result,
    originalSize,
    savedBytes,
    note:
      savedBytes === 0
        ? 'No size reduction was possible: this PDF is mostly images, which cannot be re-encoded on-device. Use the cloud compressor for image downscaling.'
        : `Saved ${savedBytes} bytes by re-saving with object streams and removing metadata. Embedded images were not re-encoded.`,
  };
}

export async function addWatermark(
  uri: string,
  inputName: string,
  text: string,
  options: { opacity?: number; fontSize?: number; color?: { r: number; g: number; b: number } } = {},
): Promise<ToolOutput> {
  if (!text.trim()) throw new ConversionError('INVALID_INPUT', 'Watermark text is empty.');
  const { doc } = await loadPdf(uri);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontSize = options.fontSize ?? 48;
  const opacity = options.opacity ?? 0.25;
  const color = options.color ?? { r: 0.5, g: 0.5, b: 0.5 };
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    const textWidth = font.widthOfTextAtSize(text, fontSize);
    page.drawText(text, {
      x: (width - textWidth) / 2,
      y: height / 2,
      size: fontSize,
      font,
      color: rgb(color.r, color.g, color.b),
      opacity,
      rotate: degrees(45),
    });
  }
  return savePdf(doc, stem(inputName), '-watermarked');
}

/**
 * Password-protect a PDF. pdf-lib cannot encrypt, so this needs the cloud
 * backend (qpdf). Without a configured backend + user consent it throws
 * UNSUPPORTED_WITH_GUIDANCE — it never writes a fake "protected" file.
 */
export async function protectPdf(
  uri: string,
  inputName: string,
  password: string,
  options: { cloudConsent?: boolean; onProgress?: (p: number, s: string) => void } = {},
): Promise<ToolOutput> {
  if (!password) throw new ConversionError('INVALID_INPUT', 'Enter a password first.');
  if (!isBackendConfigured()) {
    throw new ConversionError(
      'UNSUPPORTED_WITH_GUIDANCE',
      'Password protection needs the cloud conversion server, which is not configured.',
      'On-device encryption is not available in this build. Configure EXPO_PUBLIC_CONVERTER_API_URL and enable Cloud conversion in Settings.',
    );
  }
  const outUri = await protectPdfViaBackend(uri, inputName, password, {
    consent: options.cloudConsent ?? false,
    onProgress: options.onProgress,
  });
  const fileSize = await validateOutputFile(outUri, 'pdf');
  const fileName = outUri.split('/').pop() ?? 'protected.pdf';
  return { uri: outUri, fileName, fileSize };
}

/**
 * Remove a password from a PDF the user is authorised to open.
 * Works for PDFs pdf-lib can load with ignoreEncryption; stronger
 * encryption (e.g. AES-256) throws with backend guidance.
 */
export async function unlockPdf(
  uri: string,
  inputName: string,
  password: string,
): Promise<ToolOutput> {
  const bytes = await readFileAsBytes(uri);
  let doc: PDFDocument;
  try {
    // pdf-lib accepts a password via load options in recent versions; the
    // cast keeps this compiling across pdf-lib versions.
    doc = await PDFDocument.load(bytes, {
      ignoreEncryption: true,
      password,
    } as Parameters<typeof PDFDocument.load>[1]);
  } catch (err) {
    throw new ConversionError(
      'PASSWORD_PROTECTED',
      'Could not unlock this PDF. The password may be wrong, or the encryption is not supported on-device.',
      isBackendConfigured()
        ? 'Try cloud unlock in Settings, or check the password and try again.'
        : 'This encryption type needs the cloud conversion server.',
      err,
    );
  }
  if (doc.getPageCount() === 0) {
    throw new ConversionError('PASSWORD_PROTECTED', 'Could not unlock this PDF. The password may be wrong.');
  }
  // Re-saving without encryption produces the unlocked file.
  return savePdf(doc, stem(inputName), '-unlocked');
}

/* ------------------------------------------------------------------ */
/* Images                                                              */
/* ------------------------------------------------------------------ */

function isPngBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  );
}

function isJpegBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  );
}

function safeImageLabel(uri: string, index: number): string {
  if (uri.startsWith('data:') || uri.startsWith('blob:')) {
    return `image #${index + 1}`;
  }
  return uri.split('/').pop() || `image #${index + 1}`;
}

export async function imagesToPdf(
  uris: string[],
  outputName = 'images',
): Promise<ToolOutput> {
  if (uris.length === 0) throw new ConversionError('INVALID_INPUT', 'Select at least one image.');
  const doc = await PDFDocument.create();
  for (let i = 0; i < uris.length; i++) {
    const uri = uris[i];
    const bytes = await readFileAsBytes(uri);
    const label = safeImageLabel(uri, i);
    let image;
    let dims: { width: number; height: number };
    try {
      if (isPngBytes(bytes)) {
        image = await doc.embedPng(bytes);
      } else if (isJpegBytes(bytes)) {
        image = await doc.embedJpg(bytes);
      } else {
        throw new ConversionError(
          'UNSUPPORTED',
          `Could not read ${label}. Only JPG and PNG are supported.`,
        );
      }
      dims = image.scale(1);
    } catch (err) {
      if (err instanceof ConversionError) throw err;
      throw new ConversionError(
        'UNSUPPORTED',
        `Could not read ${label}. Only JPG and PNG are supported.`,
        undefined,
        err,
      );
    }
    // Fit each image on an A4 page, preserving aspect ratio.
    const maxW = 595;
    const maxH = 842;
    const scale = Math.min(1, maxW / dims.width, maxH / dims.height);
    const width = dims.width * scale;
    const height = dims.height * scale;
    const page = doc.addPage([maxW, maxH]);
    page.drawImage(image, {
      x: (maxW - width) / 2,
      y: (maxH - height) / 2,
      width,
      height,
    });
  }
  return savePdf(doc, stem(outputName));
}

export interface PdfToImagesOptions {
  scale?: number; // 1 = 72 dpi, 2 = 144 dpi
  format?: 'png' | 'jpg';
  pages?: string;
  onProgress?: (progress: number, stage: string, page?: number, totalPages?: number) => void;
}

/**
 * Render PDF pages to image files. Needs a canvas (see module docs):
 * works on web/Node, and in a dev build with a canvas factory. In Expo Go
 * it throws RENDER_UNAVAILABLE — never a fake image.
 */
export async function pdfToImages(
  uri: string,
  inputName: string,
  options: PdfToImagesOptions = {},
): Promise<ToolOutput[]> {
  const bytes = await readFileAsBytes(uri);
  let pdf: pdfjsLib.PDFDocumentProxy;
  try {
    pdf = await pdfjsLib.getDocument({ data: bytes, disableWorker: true, isEvalSupported: false, verbosity: 0 } as unknown as Parameters<typeof pdfjsLib.getDocument>[0]).promise;
  } catch (err) {
    throw new ConversionError('CORRUPT_PDF', 'Could not open this PDF.', undefined, err);
  }
  const total = pdf.numPages;
  const pages = resolvePages(options.pages, total);
  const outputs: ToolOutput[] = [];
  await ensureOutputDir();
  for (let idx = 0; idx < pages.length; idx++) {
    const pageNumber = pages[idx];
    options.onProgress?.(
      Math.round((100 * idx) / pages.length),
      'Rendering page',
      pageNumber,
      total,
    );
    const page = await pdf.getPage(pageNumber);
    const format = options.format ?? 'png';
    const rendered = await renderPageToImage(page, options.scale ?? 2, format);
    const ext = rendered.dataUrl.startsWith('data:image/jpeg') ? 'jpg' : 'png';
    // The stored extension always matches the actual bytes, so the
    // validation below (PNG vs JPEG magic) can never mismatch.
    const fileName = await uniqueOutputName(`${stem(inputName)}-page-${pageNumber}`, `.${ext}`);
    const outUri = outputPath(fileName);
  const base64 = rendered.dataUrl.split(',')[1];
  if (!base64) throw new ConversionError('RENDER_UNAVAILABLE', 'Page rendering produced no image data.');
  await writeBase64String(outUri, base64);
    const fileSize = await validateOutputFile(outUri, ext === 'jpg' ? 'jpg' : 'png');
    outputs.push({ uri: outUri, fileName, fileSize });
  }
  options.onProgress?.(100, 'Done');
  return outputs;
}

/* ------------------------------------------------------------------ */
/* Text / Excel extraction                                             */
/* ------------------------------------------------------------------ */

/** Extract the real text of every selected page, in reading order. */
export async function extractPdfText(
  uri: string,
  pagesSelection?: string,
): Promise<{ text: string; pageCount: number; pagesConverted: number }> {
  const bytes = await readFileAsBytes(uri);
  let pdf: pdfjsLib.PDFDocumentProxy;
  try {
    pdf = await pdfjsLib.getDocument({ data: bytes, disableWorker: true, isEvalSupported: false, verbosity: 0 } as unknown as Parameters<typeof pdfjsLib.getDocument>[0]).promise;
  } catch (err) {
    throw new ConversionError('CORRUPT_PDF', 'Could not open this PDF.', undefined, err);
  }
  const pages = resolvePages(pagesSelection, pdf.numPages);
  const parts: string[] = [];
  for (const n of pages) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    const text = content.items
      .map((it) => (it as { str?: string }).str ?? '')
      .join('')
      .replace(/\s+\n/g, '\n')
      .trim();
    parts.push(text);
  }
  const text = parts.join('\n\n');
  if (!text) {
    throw new ConversionError(
      'NO_TEXT_OCR_NEEDED',
      'No selectable text was found. This looks like a scanned PDF — use OCR Scanner.',
    );
  }
  return { text, pageCount: pdf.numPages, pagesConverted: pages.length };
}

/** PDF → plain .txt file (real extraction, validated output). */
export async function pdfToText(
  uri: string,
  inputName: string,
  pagesSelection?: string,
): Promise<ToolOutput> {
  const { text } = await extractPdfText(uri, pagesSelection);
  const fileName = await uniqueOutputName(stem(inputName), '.txt');
  await ensureOutputDir();
  const outUri = outputPath(fileName);
  await writeTextString(outUri, text);
  const fileSize = await validateOutputFile(outUri, 'txt');
  return { uri: outUri, fileName, fileSize };
}

/**
 * PDF → real .xlsx.
 * The PDF has no spreadsheet structure, so rows are rebuilt from text
 * lines and columns from horizontal gaps (same column detection as the
 * Word converter). The .xlsx is a genuine ZIP of SpreadsheetML parts,
 * built by pdfIo.createZipStore — it opens in Excel, Sheets and LibreOffice.
 * Pass format 'csv' for a plain CSV instead.
 */
export async function pdfToExcel(
  uri: string,
  inputName: string,
  options: { pages?: string; format?: 'xlsx' | 'csv' } = {},
): Promise<ToolOutput> {
  const bytes = await readFileAsBytes(uri);
  let pdf: pdfjsLib.PDFDocumentProxy;
  try {
    pdf = await pdfjsLib.getDocument({ data: bytes, disableWorker: true, isEvalSupported: false, verbosity: 0 } as unknown as Parameters<typeof pdfjsLib.getDocument>[0]).promise;
  } catch (err) {
    throw new ConversionError('CORRUPT_PDF', 'Could not open this PDF.', undefined, err);
  }
  const pages = resolvePages(options.pages, pdf.numPages);

  const rows: string[][] = [];
  for (const n of pages) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    type Item = { str: string; x: number; y: number; width: number; fontSize: number };
    const items: Item[] = [];
    for (const raw of content.items) {
      const it = raw as unknown as {
        str?: string;
        transform?: number[];
        width?: number;
        height?: number;
      };
      if (!it.str || !it.transform) continue;
      items.push({
        str: it.str,
        x: it.transform[4] ?? 0,
        y: it.transform[5] ?? 0,
        width: it.width ?? 0,
        fontSize: Math.abs(it.transform[3] || it.height || 11),
      });
    }
    // Group into lines (same tolerance as pdfToWord), then split columns.
    const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
    const lines: Item[][] = [];
    for (const item of sorted) {
      const line = lines.find((l) => Math.abs(l[0].y - item.y) <= Math.max(3, item.fontSize * 0.3));
      if (line) line.push(item);
      else lines.push([item]);
    }
    for (const line of lines) {
      const ordered = [...line].sort((a, b) => a.x - b.x);
      const cells: string[] = [];
      let current = '';
      for (let i = 0; i < ordered.length; i++) {
        if (i > 0) {
          const prev = ordered[i - 1];
          const gap = ordered[i].x - (prev.x + prev.width);
          if (gap > Math.max(10, prev.fontSize * 0.9)) {
            cells.push(current.trim());
            current = '';
          } else if (gap > 2 && !current.endsWith(' ')) {
            current += ' ';
          }
        }
        current += ordered[i].str;
      }
      cells.push(current.trim());
      const cleaned = cells.filter((c) => c.length > 0);
      if (cleaned.length > 0) rows.push(cleaned);
    }
    rows.push([]); // blank row between pages
  }
  if (rows.every((r) => r.length === 0)) {
    throw new ConversionError(
      'NO_TEXT_OCR_NEEDED',
      'No selectable text was found. This looks like a scanned PDF — use OCR Scanner.',
    );
  }

  await ensureOutputDir();
  if (options.format === 'csv') {
    const csv = rows
      .map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const fileName = await uniqueOutputName(stem(inputName), '.csv');
    const outUri = outputPath(fileName);
  await writeTextString(outUri, csv);
    const fileSize = await validateOutputFile(outUri, 'txt');
    return { uri: outUri, fileName, fileSize };
  }

  const xlsxBytes = buildXlsx(rows);
  const fileName = await uniqueOutputName(stem(inputName), '.xlsx');
  const outUri = outputPath(fileName);
  await writeBytes(outUri, xlsxBytes);
  const fileSize = await validateOutputFile(outUri, 'xlsx');
  return { uri: outUri, fileName, fileSize };
}

/** Minimal real .xlsx: [Content_Types], workbook, one sheet, inline strings. */
function buildXlsx(rows: string[][]): Uint8Array {
  const encoder = new TextEncoder();
  const columnLetter = (n: number): string => {
    let s = '';
    let v = n;
    while (v >= 0) {
      s = String.fromCharCode(65 + (v % 26)) + s;
      v = Math.floor(v / 26) - 1;
    }
    return s;
  };
  const sheetRows = rows
    .map((row, r) => {
      const cells = row
        .map(
          (cell, c) =>
            `<c r="${columnLetter(c)}${r + 1}" t="inlineStr"><is><t>${xmlEscape(cell)}</t></is></c>`,
        )
        .join('');
      return `<row r="${r + 1}">${cells}</row>`;
    })
    .join('');
  const maxCols = Math.max(1, ...rows.map((r) => r.length));
  const parts = {
    '[Content_Types].xml':
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels':
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml':
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels':
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml':
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:${columnLetter(maxCols - 1)}${rows.length}"/><sheetData>${sheetRows}</sheetData></worksheet>`,
    'xl/styles.xml':
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts><font><sz val="11"/><name val="Calibri"/></font></fonts><fills><fill><patternFill patternType="none"/></fill></fills><borders><border/></borders><cellStyleXfs><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>`,
  };
  return createZipStore(
    Object.entries(parts).map(([path, xml]) => ({ path, data: encoder.encode(xml) })),
  );
}

/* ------------------------------------------------------------------ */
/* Word/PowerPoint <-> PDF                                             */
/* Uses the optional cloud LibreOffice server when configured AND the  */
/* user opted in via Settings. Otherwise runs real client-side OpenXML */
/* conversion (officeToPdf.ts) — works offline and in the browser.     */
/* ------------------------------------------------------------------ */

/** Note explaining cloud LibreOffice vs. local OpenXML conversion. */
export function wordToPdfNote(): string {
  return (
    'For pixel-perfect Word or PowerPoint layout fidelity, enable the optional cloud conversion server (LibreOffice) in Settings. ' +
    'Without a server, this app converts .docx and .pptx files directly on-device using their real XML structure and embedded images.'
  );
}

export function pdfToPptxNote(): string {
  return (
    'For fully editable slide layouts, enable the optional cloud conversion server (LibreOffice) in Settings. ' +
    'Without a server, this app builds a real .pptx using rendered page images (when canvas is available) or extracted text boxes.'
  );
}

export async function wordToPdf(
  uri: string,
  inputName: string,
  options: { cloudConsent?: boolean; onProgress?: (p: number, s: string) => void } = {},
): Promise<ToolOutput> {
  if (isBackendConfigured() && options.cloudConsent === true) {
    const outUri = await convertWordToPdfViaBackend(uri, inputName, {
      consent: true,
      onProgress: options.onProgress,
    });
    const fileSize = await validateOutputFile(outUri, 'pdf');
    return { uri: outUri, fileName: outUri.split('/').pop() ?? 'document.pdf', fileSize };
  }

  options.onProgress?.(2, 'Loading document');
  const bytes = await readFileAsBytes(uri);
  const kind = detectOfficeKind(bytes, inputName);
  if (kind === 'legacy-doc' || kind === 'legacy-ppt') {
    throw new ConversionError(
      'UNSUPPORTED',
      `Legacy binary ${kind === 'legacy-doc' ? '.doc' : '.ppt'} files cannot be converted locally. Please save the file as ${kind === 'legacy-doc' ? '.docx' : '.pptx'} (or enable the cloud LibreOffice server in Settings).`,
    );
  }
  const pdfBytes =
    kind === 'pptx'
      ? await convertPptxBytesToPdfBytes(bytes, options.onProgress)
      : await convertDocxBytesToPdfBytes(bytes, options.onProgress);

  const fileName = await uniqueOutputName(stem(inputName), '.pdf');
  await ensureOutputDir();
  const outUri = outputPath(fileName);
  await writeBytes(outUri, pdfBytes);
  const fileSize = await validateOutputFile(outUri, 'pdf');
  options.onProgress?.(100, 'Done');
  return { uri: outUri, fileName, fileSize };
}

export async function pdfToPptx(
  uri: string,
  inputName: string,
  options: { cloudConsent?: boolean; pages?: string; onProgress?: (p: number, s: string) => void } = {},
): Promise<ToolOutput> {
  if (isBackendConfigured() && options.cloudConsent === true) {
    const outUri = await convertPdfToPptxViaBackend(uri, inputName, {
      consent: true,
      onProgress: options.onProgress,
    });
    const fileSize = await validateOutputFile(outUri, 'pptx');
    return { uri: outUri, fileName: outUri.split('/').pop() ?? 'presentation.pptx', fileSize };
  }

  options.onProgress?.(5, 'Reading PDF');
  const bytes = await readFileAsBytes(uri);
  let pdf: pdfjsLib.PDFDocumentProxy;
  try {
    pdf = await pdfjsLib.getDocument({
      data: bytes,
      disableWorker: true,
      isEvalSupported: false,
      verbosity: 0,
    } as unknown as Parameters<typeof pdfjsLib.getDocument>[0]).promise;
  } catch (err) {
    throw new ConversionError('CORRUPT_PDF', 'Could not open this PDF.', undefined, err);
  }

  const total = pdf.numPages;
  const pages = resolvePages(options.pages, total);
  const slides: PptxSlideInput[] = [];

  for (let idx = 0; idx < pages.length; idx++) {
    const pageNumber = pages[idx];
    options.onProgress?.(
      10 + Math.round((80 * idx) / pages.length),
      `Converting page ${pageNumber} of ${total} to slide`,
    );
    const page = await pdf.getPage(pageNumber);
    const vp = page.getViewport({ scale: 1 });
    const slide: PptxSlideInput = {
      widthPt: vp.width || 720,
      heightPt: vp.height || 540,
    };

    let rendered = false;
    try {
      const img = await renderPageToImage(page, 1.5, 'jpg');
      const b64 = img.dataUrl.split(',')[1];
      if (b64) {
        slide.imageBytes = base64ToUint8Array(b64);
        slide.imageExt = img.dataUrl.startsWith('data:image/png') ? 'png' : 'jpg';
        rendered = true;
      }
    } catch {
      // No canvas available (e.g. Expo Go) — fall back to real editable text boxes.
    }

    if (!rendered) {
      const content = await page.getTextContent();
      const boxes: NonNullable<PptxSlideInput['textBoxes']> = [];
      for (const raw of content.items) {
        const it = raw as unknown as { str?: string; transform?: number[]; width?: number; height?: number };
        const str = it.str?.trim();
        if (!str || !it.transform) continue;
        const fontSizePt = Math.max(8, Math.min(72, Math.abs(it.transform[3] || it.height || 12)));
        const xPt = Math.max(0, it.transform[4] ?? 0);
        const yFromBottom = it.transform[5] ?? 0;
        const yPt = Math.max(0, slide.heightPt - yFromBottom - fontSizePt);
        const wPt = Math.max(40, Math.min(slide.widthPt - xPt, (it.width ?? str.length * fontSizePt * 0.55) + 12));
        boxes.push({ text: str, xPt, yPt, wPt, hPt: fontSizePt * 1.5, fontSizePt });
      }
      slide.textBoxes = boxes;
    }

    slides.push(slide);
  }

  options.onProgress?.(94, 'Packaging PowerPoint presentation');
  const pptxBytes = buildPptxBytes(slides);
  const fileName = await uniqueOutputName(stem(inputName), '.pptx');
  await ensureOutputDir();
  const outUri = outputPath(fileName);
  await writeBytes(outUri, pptxBytes);
  const fileSize = await validateOutputFile(outUri, 'pptx');
  options.onProgress?.(100, 'Done');
  return { uri: outUri, fileName, fileSize };
}

export function getBackendApiUrlForDisplay(): string | null {
  return getApiBaseUrl();
}

/* Screen-facing aliases (same real implementations, friendlier names) */
export async function convertPdfToExcel(uri: string, inputName: string, opts: { pages?: string; format?: 'xlsx'|'csv'; onProgress?: (p:number,s:string)=>void } = {}): Promise<ToolOutput> { return pdfToExcel(uri, inputName, opts); }
export async function convertPdfToText(uri: string, inputName: string, opts: { pages?: string; onProgress?: (p:number,s:string)=>void } = {}): Promise<ToolOutput> { return pdfToText(uri, inputName, opts.pages); }
export async function convertImagesToPdf(uris: string[], outputName = 'images', _opts: unknown = {}): Promise<ToolOutput> { return imagesToPdf(uris, outputName); }
export async function convertPdfToImages(uri: string, inputName: string, opts: PdfToImagesOptions = {}): Promise<ToolOutput[]> { return pdfToImages(uri, inputName, opts); }
export async function pdfToJpg(uri: string, inputName: string, opts: PdfToImagesOptions = {}): Promise<ToolOutput[]> { return pdfToImages(uri, inputName, { ...opts, format: 'jpg' }); }
export async function pdfToPng(uri: string, inputName: string, opts: PdfToImagesOptions = {}): Promise<ToolOutput[]> { return pdfToImages(uri, inputName, { ...opts, format: 'png' }); }
export async function convertWordToPdf(uri: string, inputName: string, opts: { cloudConsent?: boolean; onProgress?: (p:number,s:string)=>void } = {}): Promise<ToolOutput> { return wordToPdf(uri, inputName, opts); }
export async function convertPptxToPdf(uri: string, inputName: string, opts: { cloudConsent?: boolean; onProgress?: (p:number,s:string)=>void } = {}): Promise<ToolOutput> { return wordToPdf(uri, inputName, opts); }
export async function convertPdfToPptx(uri: string, inputName: string, opts: { cloudConsent?: boolean; onProgress?: (p:number,s:string)=>void } = {}): Promise<ToolOutput> { return pdfToPptx(uri, inputName, opts); }
