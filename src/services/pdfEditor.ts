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
  bold: boolean;
  italic: boolean;
  color: string;
  backgroundColor?: string;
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

function toHexByte(v: number): string {
  return Math.max(0, Math.min(255, Math.round(v)))
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

function isLightColor(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 195;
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

/** Resolve bold/italic flags from pdfjs fontName, styles, and commonObjs metadata. */
function resolveFontFlags(
  fontName: string | undefined,
  styles: Record<string, { fontFamily?: string }> | undefined,
  commonObjs: { has?: (id: string) => boolean; get?: (id: string) => any } | undefined,
): { bold: boolean; italic: boolean } {
  if (!fontName) return { bold: false, italic: false };
  const obj = commonObjs?.has?.(fontName) ? commonObjs.get?.(fontName) : null;
  const family = styles?.[fontName]?.fontFamily ?? '';
  const combined = `${obj?.name ?? ''} ${family} ${fontName}`;
  const bold = Boolean(
    obj?.bold ||
      obj?.black ||
      /bold|black|heavy|semibold|demi|700|800|900/i.test(combined),
  );
  const italic = Boolean(obj?.italic || /italic|oblique/i.test(combined));
  return { bold, italic };
}

interface ColoredTextRun {
  x: number; // normalized 0..1
  y: number; // normalized 0..1 (baseline)
  color: string;
}

function mulMatrix(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function parseRgbArgs(args: unknown[]): string | null {
  if (!args || args.length === 0) return null;
  const first = args[0];
  if (typeof first === 'string' && /^#[0-9a-f]{6}$/i.test(first)) {
    return first.toUpperCase();
  }
  const arr = Array.isArray(first) || ArrayBuffer.isView(first) ? Array.from(first as ArrayLike<number>) : args;
  if (arr.length >= 3) {
    const r = Number(arr[0]);
    const g = Number(arr[1]);
    const b = Number(arr[2]);
    if ([r, g, b].every(Number.isFinite)) {
      const scale = r <= 1 && g <= 1 && b <= 1 && (r !== 0 || g !== 0 || b !== 0) ? 255 : 1;
      return rgbToHex(r * scale, g * scale, b * scale);
    }
  }
  return null;
}

/** Extract normalized (x, y, fillColor) for every text show operator in a pdfjs operator list. */
function extractColoredRunsFromOpList(
  opList: { fnArray?: number[]; argsArray?: unknown[][] } | null | undefined,
  viewport: { width: number; height: number; transform: number[] },
): ColoredTextRun[] {
  const OPS = (pdfjsLib as unknown as { OPS?: Record<string, number> }).OPS;
  if (!OPS || !opList?.fnArray || !opList.argsArray) return [];
  const vpW = viewport.width || 612;
  const vpH = viewport.height || 792;

  const stack: Array<{ ctm: number[]; fill: string }> = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  let fill = '#111827';
  let textMatrix = [1, 0, 0, 1, 0, 0];
  let lineMatrix = [1, 0, 0, 1, 0, 0];
  let leading = 0;

  const runs: ColoredTextRun[] = [];
  const { fnArray, argsArray } = opList;

  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i];
    const args = (argsArray[i] ?? []) as unknown[];

    if (fn === OPS.save) {
      stack.push({ ctm: [...ctm], fill });
    } else if (fn === OPS.restore) {
      const prev = stack.pop();
      if (prev) {
        ctm = prev.ctm;
        fill = prev.fill;
      }
    } else if (fn === OPS.transform && args.length >= 6) {
      ctm = mulMatrix(ctm, args.slice(0, 6).map(Number));
    } else if (fn === OPS.setFillRGBColor) {
      const hex = parseRgbArgs(args);
      if (hex) fill = hex;
    } else if (fn === OPS.setFillGray && args.length >= 1) {
      const g = Number(args[0]);
      if (Number.isFinite(g)) {
        const val = g <= 1 ? g * 255 : g;
        fill = rgbToHex(val, val, val);
      }
    } else if (fn === OPS.setFillCMYKColor && args.length >= 4) {
      const [c, m, y, k] = args.map(Number);
      if ([c, m, y, k].every(Number.isFinite)) {
        const r = 255 * (1 - c) * (1 - k);
        const g = 255 * (1 - m) * (1 - k);
        const b = 255 * (1 - y) * (1 - k);
        fill = rgbToHex(r, g, b);
      }
    } else if (fn === OPS.beginText) {
      textMatrix = [1, 0, 0, 1, 0, 0];
      lineMatrix = [1, 0, 0, 1, 0, 0];
    } else if (fn === OPS.setLeading && args.length >= 1) {
      leading = Number(args[0]) || 0;
    } else if (fn === OPS.setTextMatrix && args.length >= 6) {
      textMatrix = args.slice(0, 6).map(Number);
      lineMatrix = [...textMatrix];
    } else if (fn === OPS.moveText && args.length >= 2) {
      lineMatrix = mulMatrix(lineMatrix, [1, 0, 0, 1, Number(args[0]) || 0, Number(args[1]) || 0]);
      textMatrix = [...lineMatrix];
    } else if (fn === OPS.setLeadingMoveText && args.length >= 2) {
      const ty = Number(args[1]) || 0;
      leading = -ty;
      lineMatrix = mulMatrix(lineMatrix, [1, 0, 0, 1, Number(args[0]) || 0, ty]);
      textMatrix = [...lineMatrix];
    } else if (fn === OPS.nextLine) {
      lineMatrix = mulMatrix(lineMatrix, [1, 0, 0, 1, 0, -leading]);
      textMatrix = [...lineMatrix];
    } else if (
      fn === OPS.showText ||
      fn === OPS.showSpacedText ||
      fn === OPS.nextLineShowText ||
      fn === OPS.nextLineSetSpacingShowText
    ) {
      if (fn === OPS.nextLineShowText || fn === OPS.nextLineSetSpacingShowText) {
        lineMatrix = mulMatrix(lineMatrix, [1, 0, 0, 1, 0, -leading]);
        textMatrix = [...lineMatrix];
      }
      const combined = mulMatrix(viewport.transform, mulMatrix(ctm, textMatrix));
      runs.push({
        x: Math.max(0, Math.min(1, combined[4] / vpW)),
        y: Math.max(0, Math.min(1, combined[5] / vpH)),
        color: fill,
      });
    }
  }

  return runs;
}

function matchRunColor(
  x: number,
  baselineY: number,
  runs: ColoredTextRun[],
): string {
  let bestColor = '#111827';
  let bestDist = 0.04;
  for (const r of runs) {
    const d = Math.hypot(r.x - x, (r.y - baselineY) * 1.5);
    if (d < bestDist) {
      bestDist = d;
      bestColor = r.color;
    }
  }
  return bestColor;
}

/** Sample background color around a token box from a rendered Web canvas. */
function sampleTokenBackground(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  tok: PdfPageTextToken,
): string | undefined {
  const pxLeft = Math.max(0, Math.min(canvasWidth - 1, Math.round(tok.x * canvasWidth) - 2));
  const pxRight = Math.max(0, Math.min(canvasWidth - 1, Math.round((tok.x + tok.width) * canvasWidth) + 2));
  const pxTop = Math.max(0, Math.min(canvasHeight - 1, Math.round(tok.y * canvasHeight) - 2));
  const pxBottom = Math.max(0, Math.min(canvasHeight - 1, Math.round((tok.y + tok.height) * canvasHeight) + 2));
  const samples = [
    [pxLeft, pxTop],
    [pxRight, pxTop],
    [pxLeft, pxBottom],
    [pxRight, pxBottom],
  ];
  const counts = new Map<string, number>();
  for (const [sx, sy] of samples) {
    try {
      const data = ctx.getImageData(sx, sy, 1, 1).data;
      if (data[3] < 200) continue;
      const hex = rgbToHex(data[0], data[1], data[2]);
      counts.set(hex, (counts.get(hex) ?? 0) + 1);
    } catch {
      return isLightColor(tok.color) ? undefined : '#FFFFFF';
    }
  }
  let bestHex: string | undefined;
  let bestCount = 0;
  for (const [hex, count] of counts.entries()) {
    if (count > bestCount) {
      bestCount = count;
      bestHex = hex;
    }
  }
  if (bestHex) return bestHex;
  return isLightColor(tok.color) ? undefined : '#FFFFFF';
}

/** Group raw pdfjs text runs on the same baseline into editable line tokens. */
function extractNormalizedTextTokens(
  items: unknown[],
  viewport: { width: number; height: number; transform: number[] },
  styles?: Record<string, { fontFamily?: string }>,
  commonObjs?: { has?: (id: string) => boolean; get?: (id: string) => any },
  coloredRuns: ColoredTextRun[] = [],
  canvasCtx?: CanvasRenderingContext2D | null,
  canvasWidth = 0,
  canvasHeight = 0,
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
      fontName?: string;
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
    const matrixFontSize =
      Math.hypot(t[2] ?? 0, t[3] ?? 0) || Math.hypot(t[0] ?? 0, t[1] ?? 0);
    const rawHeight =
      matrixFontSize > 0
        ? matrixFontSize
        : item.height && item.height > 0
          ? item.height
          : 11;
    const fontSize = Math.max(6, Math.min(72, Math.round(rawHeight * 10) / 10));
    const x = Math.max(0, Math.min(0.98, (t[4] ?? 0) / vpW));
    const baselineY = Math.max(0, Math.min(1, (t[5] ?? 0) / vpH));
    const y = Math.max(0, Math.min(0.98, ((t[5] ?? 0) - fontSize * 0.9) / vpH));
    const width = Math.max(
      0.02,
      Math.min(1 - x, (item.width || fontSize * item.str.length * 0.5) / vpW),
    );
    const height = Math.max(0.016, Math.min(0.2, (fontSize * 1.25) / vpH));
    const { bold, italic } = resolveFontFlags(item.fontName, styles, commonObjs);
    const color = matchRunColor(x, baselineY, coloredRuns);
    raw.push({ str: item.str, x, y, width, height, fontSize, bold, italic, color });
  }

  raw.sort((a, b) => (Math.abs(a.y - b.y) > 0.008 ? a.y - b.y : a.x - b.x));

  const merged: PdfPageTextToken[] = [];
  for (const tok of raw) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      Math.abs(prev.y - tok.y) <= Math.max(prev.height, tok.height) * 0.45 &&
      tok.x - (prev.x + prev.width) < 0.025 &&
      tok.x >= prev.x - 0.01 &&
      prev.bold === tok.bold &&
      prev.italic === tok.italic &&
      prev.color === tok.color
    ) {
      const gap = tok.x - (prev.x + prev.width);
      const sep = gap > 0.004 && !prev.str.endsWith(' ') && !tok.str.startsWith(' ') ? ' ' : '';
      const newEnd = Math.max(prev.x + prev.width, tok.x + tok.width);
      prev.str = `${prev.str}${sep}${tok.str}`;
      prev.width = newEnd - prev.x;
      prev.height = Math.max(prev.height, tok.height);
      prev.fontSize = Math.round(((prev.fontSize + tok.fontSize) / 2) * 10) / 10;
    } else {
      merged.push({ ...tok });
    }
  }

  for (const tok of merged) {
    tok.backgroundColor = canvasCtx
      ? sampleTokenBackground(canvasCtx, canvasWidth, canvasHeight, tok)
      : isLightColor(tok.color)
        ? undefined
        : '#FFFFFF';
  }
  return merged;
}

/**
 * Open a PDF for interactive editing: inspects page dimensions via pdfjs-dist
 * and provides per-page previews (rendered image on Web / canvas-enabled
 * builds, or extracted text snippet fallback on native without canvas) plus
 * normalized text line tokens with font size, bold/italic, and fill color.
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
    let canvasCtx: CanvasRenderingContext2D | null = null;
    let canvasWidth = 0;
    let canvasHeight = 0;

    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      try {
        const renderVp = page.getViewport({ scale: 1.5 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(renderVp.width);
        canvas.height = Math.floor(renderVp.height);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          await page.render({ canvasContext: ctx, viewport: renderVp }).promise;
          dataUrl = canvas.toDataURL('image/png', 0.92);
          canvasCtx = ctx;
          canvasWidth = canvas.width;
          canvasHeight = canvas.height;
        }
      } catch {
        dataUrl = null;
      }
    } else {
      try {
        const rendered = await renderPageToImage(page, 1.5, 'png');
        dataUrl = rendered.dataUrl;
      } catch {
        // Native mobile without a canvas factory falls back to text preview.
      }
    }

    try {
      const opList =
        typeof page.getOperatorList === 'function' ? await page.getOperatorList() : null;
      const coloredRuns = extractColoredRunsFromOpList(
        opList as { fnArray?: number[]; argsArray?: unknown[][] } | null,
        vp,
      );
      const content = await page.getTextContent();
      textTokens = extractNormalizedTextTokens(
        content.items,
        vp,
        content.styles as Record<string, { fontFamily?: string }> | undefined,
        page.commonObjs as { has?: (id: string) => boolean; get?: (id: string) => any } | undefined,
        coloredRuns,
        canvasCtx,
        canvasWidth,
        canvasHeight,
      );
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

  const regularFont = await doc.embedFont(StandardFonts.Helvetica);
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);
  const italicFont = await doc.embedFont(StandardFonts.HelveticaOblique);
  const boldItalicFont = await doc.embedFont(StandardFonts.HelveticaBoldOblique);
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
        const activeFont =
          edit.bold && edit.italic
            ? boldItalicFont
            : edit.bold
              ? boldFont
              : edit.italic
                ? italicFont
                : regularFont;
        page.drawText(text, {
          x: tx,
          y: ty,
          size,
          lineHeight,
          maxWidth,
          font: activeFont,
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
