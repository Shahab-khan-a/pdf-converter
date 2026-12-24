import { LineCapStyle, PDFDocument, StandardFonts, rgb } from 'pdf-lib';

import { ConversionError } from './errors';
import { renderPageToImage } from './ocr';
import {
  ensureOutputDir,
  outputPath,
  readFileAsBytes,
  uniqueOutputName,
  validateOutputFile,
  writeBytes,
} from './pdfIo';
import { pdfjsLib } from './pdfjs';
import type { PdfEditItem } from '../types';

export interface PdfEditorPageMeta {
  pageNumber: number;
  width: number;
  height: number;
}

export interface PdfPageTextToken {
  str: string;
  x: number; // normalized 0..1 from top-left
  y: number; // normalized 0..1 from top-left
  width: number; // normalized 0..1
  height: number; // normalized 0..1
  fontSize: number; // PDF points
}

export interface PdfEditorPagePreview {
  dataUrl: string | null;
  textSnippet: string;
  textTokens: PdfPageTextToken[];
  width: number;
  height: number;
}

export interface PdfEditorSession {
  pageCount: number;
  pages: PdfEditorPageMeta[];
  renderPreview: (pageNumber: number) => Promise<PdfEditorPagePreview>;
  dispose: () => Promise<void>;
}

export interface PdfEditorSaveResult {
  uri: string;
  fileName: string;
  fileSize: number;
  pageCount: number;
}

/** Parse a #RRGGBB hex string into pdf-lib rgb(0..1) values. */
export function parseHexColor(hex: string) {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return rgb(0.08, 0.09, 0.11);
  }
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return rgb(r, g, b);
}

/** Group raw pdfjs text runs on the same baseline into editable line tokens. */
function extractNormalizedTextTokens(
  items: unknown[],
  viewport: { width: number; height: number; transform: number[] },
): PdfPageTextToken[] {
  const vpW = viewport.width || 612;
  const vpH = viewport.height || 792;
  const raw: PdfPageTextToken[] = [];

  for (const entry of items) {
    const item = entry as {
      str?: string;
      transform?: number[];
      width?: number;
      height?: number;
    };
    if (!item.str || !item.transform || item.str.trim().length === 0) continue;
    const t =
      typeof pdfjsLib.Util?.transform === 'function'
        ? pdfjsLib.Util.transform(viewport.transform, item.transform)
        : [
            item.transform[0] ?? 1,
            item.transform[1] ?? 0,
            item.transform[2] ?? 0,
            -(item.transform[3] ?? 1),
            item.transform[4] ?? 0,
            vpH - (item.transform[5] ?? 0),
          ];
    const rawHeight =
      item.height && item.height > 0
        ? item.height
        : Math.hypot(t[2] ?? 0, t[3] ?? 0) || Math.hypot(t[0] ?? 0, t[1] ?? 0) || 11;
    const fontSize = Math.max(5, Math.min(72, Math.round(rawHeight * 10) / 10));
    const x = Math.max(0, Math.min(0.98, (t[4] ?? 0) / vpW));
    const y = Math.max(0, Math.min(0.98, ((t[5] ?? 0) - fontSize * 0.9) / vpH));
    const width = Math.max(
      0.02,
      Math.min(1 - x, (item.width || fontSize * item.str.length * 0.5) / vpW),
    );
    const height = Math.max(0.016, Math.min(0.2, (fontSize * 1.25) / vpH));
    raw.push({ str: item.str, x, y, width, height, fontSize });
  }

  raw.sort((a, b) => (Math.abs(a.y - b.y) > 0.008 ? a.y - b.y : a.x - b.x));

  const merged: PdfPageTextToken[] = [];
  for (const tok of raw) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      Math.abs(prev.y - tok.y) <= Math.max(prev.height, tok.height) * 0.45 &&
      tok.x - (prev.x + prev.width) < 0.025 &&
      tok.x >= prev.x - 0.01
    ) {
      const gap = tok.x - (prev.x + prev.width);
      const sep = gap > 0.004 && !prev.str.endsWith(' ') && !tok.str.startsWith(' ') ? ' ' : '';
      const newEnd = Math.max(prev.x + prev.width, tok.x + tok.width);
      prev.str = `${prev.str}${sep}${tok.str}`;
      prev.width = newEnd - prev.x;
      prev.height = Math.max(prev.height, tok.height);
      prev.fontSize = Math.round((prev.fontSize + tok.fontSize) / 2);
    } else {
      merged.push({ ...tok });
    }
  }
  return merged;
}

/**
 * Open a PDF for interactive editing: inspects page dimensions via pdfjs-dist
 * and provides per-page previews (rendered image on Web / canvas-enabled
 * builds, or extracted text snippet fallback on native without canvas) plus
 * normalized text line tokens so users can tap existing PDF text to edit it.
 */
export async function loadPdfEditorSession(uri: string): Promise<PdfEditorSession> {
  const bytes = await readFileAsBytes(uri);
  if (bytes.length === 0) {
    throw new ConversionError('CORRUPT_PDF', 'The selected PDF file is empty.');
  }
  if (!(bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) {
    throw new ConversionError('CORRUPT_PDF', 'The selected file is not a valid PDF.');
  }

  let pdf: pdfjsLib.PDFDocumentProxy;
  try {
    pdf = await pdfjsLib.getDocument({
      data: bytes,
      disableWorker: true,
      isEvalSupported: false,
      verbosity: 0,
    } as unknown as Parameters<typeof pdfjsLib.getDocument>[0]).promise;
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (/password|encrypted/i.test(message)) {
      throw new ConversionError(
        'PASSWORD_PROTECTED',
        'This PDF is password-protected.',
        'Unlock it first using PDF Tools → Unlock PDF.',
        err,
      );
    }
    throw new ConversionError(
      'CORRUPT_PDF',
      `Could not open this PDF: ${message || 'unknown error'}`,
      undefined,
      err,
    );
  }

  const pages: PdfEditorPageMeta[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    pages.push({ pageNumber: p, width: vp.width, height: vp.height });
  }

  const renderPreview = async (pageNumber: number): Promise<PdfEditorPagePreview> => {
    const page = await pdf.getPage(pageNumber);
    const vp = page.getViewport({ scale: 1 });
    let dataUrl: string | null = null;
    let textSnippet = '';
    let textTokens: PdfPageTextToken[] = [];
    try {
      const rendered = await renderPageToImage(page, 1.5, 'png');
      dataUrl = rendered.dataUrl;
    } catch {
      // Native mobile without a canvas factory falls back to text preview.
    }
    try {
      const content = await page.getTextContent();
      textTokens = extractNormalizedTextTokens(content.items, vp);
      textSnippet = textTokens
        .map((t) => t.str.trim())
        .filter(Boolean)
        .join(' ')
        .slice(0, 1200);
    } catch {
      textSnippet = '';
      textTokens = [];
    }
    return { dataUrl, textSnippet, textTokens, width: vp.width, height: vp.height };
  };

  return {
    pageCount: pdf.numPages,
    pages,
    renderPreview,
    dispose: async () => {
      try {
        await pdf.destroy();
      } catch {
        // Ignore cleanup failures.
      }
    },
  };
}

/**
 * Apply user annotations (text with optional background cover & wrap width,
 * highlights, freehand strokes) to the PDF via pdf-lib and save a validated
 * edited PDF into SmartConverter/.
 */
export async function applyPdfEdits(
  uri: string,
  inputName: string,
  edits: PdfEditItem[],
): Promise<PdfEditorSaveResult> {
  if (edits.length === 0) {
    throw new ConversionError(
      'INVALID_INPUT',
      'Add at least one edit (text, highlight, or drawing) before saving.',
    );
  }

  const bytes = await readFileAsBytes(uri);
  if (bytes.length === 0) {
    throw new ConversionError('CORRUPT_PDF', 'The selected PDF file is empty.');
  }

  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (/password|encrypted/i.test(message)) {
      throw new ConversionError('PASSWORD_PROTECTED', 'This PDF is password-protected.', undefined, err);
    }
    throw new ConversionError(
      'CORRUPT_PDF',
      `Could not open this PDF: ${message || 'unknown error'}`,
      undefined,
      err,
    );
  }

  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pdfPages = doc.getPages();

  for (const edit of edits) {
    const pageIndex = edit.page - 1;
    if (pageIndex < 0 || pageIndex >= pdfPages.length) continue;
    const page = pdfPages[pageIndex];
    const { width, height } = page.getSize();
    const color = parseHexColor(edit.color);

    if (edit.kind === 'highlight') {
      const rx = Math.max(0, Math.min(1, edit.x)) * width;
      const rw = Math.max(0.01, Math.min(1 - edit.x, edit.width)) * width;
      const rh = Math.max(0.01, Math.min(1 - edit.y, edit.height)) * height;
      const ry = height - Math.max(0, Math.min(1, edit.y)) * height - rh;
      page.drawRectangle({
        x: rx,
        y: Math.max(0, ry),
        width: rw,
        height: rh,
        color,
        opacity: edit.opacity ?? 0.35,
      });
    } else if (edit.kind === 'text') {
      const text = edit.text.trim();
      if (!text && !edit.backgroundColor) continue;
      const size = Math.max(5, Math.min(72, edit.fontSize || 16));
      const lineHeight = size * 1.25;
      const tx = Math.max(4, Math.min(width - 20, edit.x * width));
      const maxWidth =
        edit.width && edit.width > 0
          ? Math.max(30, Math.min(width - tx - 4, edit.width * width))
          : undefined;
      const topY = height - edit.y * height;
      const ty = Math.max(4, Math.min(height - size, topY - size));

      if (edit.backgroundColor) {
        const lineCount = Math.max(1, text.split(/\r?\n/).length);
        const estimatedWidth = maxWidth ?? Math.min(width - tx - 4, Math.max(40, text.length * size * 0.56));
        const coverW = Math.max(estimatedWidth, (edit.coverWidth ?? 0) * width) + 6;
        const coverH = Math.max(lineCount * lineHeight, (edit.coverHeight ?? 0) * height) + 4;
        const coverY = Math.max(0, topY - coverH + 2);
        page.drawRectangle({
          x: Math.max(0, tx - 3),
          y: coverY,
          width: Math.min(width, coverW),
          height: coverH,
          color: parseHexColor(edit.backgroundColor),
        });
      }

      if (text) {
        page.drawText(text, {
          x: tx,
          y: ty,
          size,
          lineHeight,
          maxWidth,
          font,
          color,
        });
      }
    } else if (edit.kind === 'draw') {
      if (edit.points.length === 0) continue;
      const thickness = Math.max(1, Math.min(16, edit.strokeWidth || 3));
      if (edit.points.length === 1) {
        const pt = edit.points[0];
        page.drawCircle({
          x: pt.x * width,
          y: height - pt.y * height,
          size: thickness / 2,
          color,
        });
        continue;
      }
      for (let i = 1; i < edit.points.length; i++) {
        const p1 = edit.points[i - 1];
        const p2 = edit.points[i];
        page.drawLine({
          start: { x: p1.x * width, y: height - p1.y * height },
          end: { x: p2.x * width, y: height - p2.y * height },
          thickness,
          color,
          lineCap: LineCapStyle.Round,
        });
      }
    }
  }

  const stem = inputName.replace(/\.[^.]+$/, '').trim() || 'document';
  const fileName = await uniqueOutputName(`${stem}_edited`, '.pdf');
  await ensureOutputDir();
  const outUri = outputPath(fileName);
  const outBytes = await doc.save({ useObjectStreams: true });
  await writeBytes(outUri, outBytes);
  const fileSize = await validateOutputFile(outUri, 'pdf');

  return {
    uri: outUri,
    fileName,
    fileSize,
    pageCount: pdfPages.length,
  };
}
