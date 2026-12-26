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
  ImageRun,
  LineRuleType,
  Packer,
  PageOrientation,
  Paragraph,
  SectionType,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { pdfjsLib } from './pdfjs';
import { pdfImageToDocxMedia, type DocxImageMedia } from './imageEncode';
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
  writeBase64String,
} from './pdfIo';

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
  /** Left edge in viewport points (origin top-left). */
  x: number;
  /** Baseline Y in viewport points measured from BOTTOM (higher = closer to top), kept consistent with grouping. */
  y: number;
  /** Top edge Y in viewport points measured from TOP (0 = top of page). */
  topY: number;
  width: number;
  fontSize: number;
  fontName: string;
  bold: boolean;
  italic: boolean;
  fontFamily: string;
  /** 6-digit uppercase hex RGB without '#', e.g. '111827'. */
  color: string;
}

interface PositionedImage {
  media: DocxImageMedia;
  /** Left edge in viewport points. */
  xPt: number;
  /** Top edge in viewport points (0 = top of page). */
  topYPt: number;
  /** Rendered width on the PDF page in points. */
  widthPt: number;
  /** Rendered height on the PDF page in points. */
  heightPt: number;
}

interface TextLine {
  items: TextItem[];
  text: string;
  y: number;
  topY: number;
  x: number;
  endX: number;
  fontSize: number;
  fontName: string;
}

interface PageContent {
  pageNumber: number;
  width: number;
  height: number;
  lines: TextLine[];
  images: PositionedImage[];
}

function toHexByte(v: number): string {
  return Math.max(0, Math.min(255, Math.round(v)))
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
}

function rgbToHex6(r: number, g: number, b: number): string {
  return `${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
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

function applyMatrix(m: number[], x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function parseRgbArgsHex6(args: unknown[]): string | null {
  if (!args || args.length === 0) return null;
  const first = args[0];
  if (typeof first === 'string' && /^#?[0-9a-f]{6}$/i.test(first)) {
    return first.replace('#', '').toUpperCase();
  }
  const arr =
    Array.isArray(first) || ArrayBuffer.isView(first)
      ? Array.from(first as ArrayLike<number>)
      : args;
  if (arr.length >= 3) {
    const r = Number(arr[0]);
    const g = Number(arr[1]);
    const b = Number(arr[2]);
    if ([r, g, b].every(Number.isFinite)) {
      const scale = r <= 1 && g <= 1 && b <= 1 && (r !== 0 || g !== 0 || b !== 0) ? 255 : 1;
      return rgbToHex6(r * scale, g * scale, b * scale);
    }
  }
  return null;
}

function mapWordFontFamily(rawFamily: string, rawName: string): string {
  const combined = `${rawFamily} ${rawName}`.toLowerCase();
  if (/courier|consolas|mono|menlo|fixed|inconsolata|lucida console/.test(combined)) {
    return 'Courier New';
  }
  if (/times|georgia|garamond|palatino|serif|cambria|bookman|century/.test(combined) && !/sans/.test(combined)) {
    return 'Times New Roman';
  }
  if (/calibri/.test(combined)) return 'Calibri';
  if (/verdana/.test(combined)) return 'Verdana';
  if (/tahoma/.test(combined)) return 'Tahoma';
  return 'Arial';
}

function resolveFontInfo(
  fontName: string | undefined,
  styles: Record<string, { fontFamily?: string }> | undefined,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  commonObjs: { has?: (id: string) => boolean; get?: (id: string) => any } | undefined,
): { bold: boolean; italic: boolean; fontFamily: string } {
  if (!fontName) return { bold: false, italic: false, fontFamily: 'Arial' };
  const obj = commonObjs?.has?.(fontName) ? commonObjs.get?.(fontName) : null;
  const rawFamily = String(styles?.[fontName]?.fontFamily ?? '');
  const rawName = String(obj?.name ?? '');
  const combined = `${rawName} ${rawFamily} ${fontName}`;
  const bold = Boolean(
    obj?.bold ||
      obj?.black ||
      /bold|black|heavy|semibold|demi|700|800|900/i.test(combined),
  );
  const italic = Boolean(obj?.italic || /italic|oblique/i.test(combined));
  const fontFamily = mapWordFontFamily(rawFamily, `${rawName} ${fontName}`);
  return { bold, italic, fontFamily };
}

interface OpTextColorSample {
  x: number;
  y: number;
  color: string;
}

/**
 * Single opList pass extracting both:
 *   1. Fill colors at each text show operator (matched to text items)
 *   2. Exact placed image bounds (in viewport points, top-down)
 */
async function extractOpListVisuals(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  page: any,
  viewport: { width: number; height: number; transform: number[] },
  includeImages: boolean,
): Promise<{ colors: OpTextColorSample[]; images: PositionedImage[] }> {
  const colors: OpTextColorSample[] = [];
  const images: PositionedImage[] = [];

  try {
    const opList = await page.getOperatorList();
    const OPS = pdfjsLib.OPS;
    const namedOps = new Set(
      [OPS.paintImageXObject, OPS.paintImageXObjectRepeat].filter(
        (v): v is number => typeof v === 'number',
      ),
    );
    const seenImagePlacements = new Set<string>();
    const stack: Array<{ ctm: number[]; fill: string }> = [];
    let ctm = [1, 0, 0, 1, 0, 0];
    let fill = '000000';
    let textMatrix = [1, 0, 0, 1, 0, 0];
    let lineMatrix = [1, 0, 0, 1, 0, 0];
    let leading = 0;

    const recordImage = async (rawObj: unknown, currentCtm: number[]) => {
      const media = pdfImageToDocxMedia(rawObj);
      if (!media || media.width <= 4 || media.height <= 4) return;
      const total = mulMatrix(viewport.transform, currentCtm);
      const pts = [
        applyMatrix(total, 0, 0),
        applyMatrix(total, 1, 0),
        applyMatrix(total, 0, 1),
        applyMatrix(total, 1, 1),
      ];
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const minX = Math.max(0, Math.min(...xs));
      const maxX = Math.min(viewport.width, Math.max(...xs));
      const minY = Math.max(0, Math.min(...ys));
      const maxY = Math.min(viewport.height, Math.max(...ys));
      const widthPt = Math.max(12, maxX - minX);
      const heightPt = Math.max(12, maxY - minY);
      const key = `${Math.round(minX)}:${Math.round(minY)}:${Math.round(widthPt)}:${Math.round(heightPt)}`;
      if (seenImagePlacements.has(key)) return;
      seenImagePlacements.add(key);
      images.push({ media, xPt: minX, topYPt: minY, widthPt, heightPt });
    };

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
        const hex = parseRgbArgsHex6(args);
        if (hex) fill = hex;
      } else if (fn === OPS.setFillGray && args.length >= 1) {
        const gv = Number(args[0]);
        if (Number.isFinite(gv)) {
          const v = gv <= 1 ? gv * 255 : gv;
          fill = rgbToHex6(v, v, v);
        }
      } else if (fn === OPS.setFillCMYKColor && args.length >= 4) {
        const [c, m, y, k] = args.map(Number);
        if ([c, m, y, k].every(Number.isFinite)) {
          fill = rgbToHex6(
            255 * (1 - c) * (1 - k),
            255 * (1 - m) * (1 - k),
            255 * (1 - y) * (1 - k),
          );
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
        const total = mulMatrix(viewport.transform, mulMatrix(ctm, textMatrix));
        colors.push({ x: total[4], y: total[5], color: fill });
      } else if (includeImages && fn === OPS.paintInlineImageXObject) {
        await recordImage(args[0], ctm);
      } else if (includeImages && namedOps.has(fn)) {
        const name = args[0];
        if (typeof name !== 'string') continue;
        try {
          const store = name.startsWith('g_') ? page.commonObjs : page.objs;
          const img = await new Promise<unknown>((resolve) => {
            let done = false;
            const finish = (value: unknown) => {
              if (!done) {
                done = true;
                resolve(value);
              }
            };
            try {
              if (store?.has?.(name)) {
                finish(store.get(name));
                return;
              }
              store?.get?.(name, (obj: unknown) => finish(obj));
            } catch {
              finish(null);
            }
            setTimeout(() => finish(null), 1500);
          });
          await recordImage(img, ctm);
        } catch {
          // Skip one unreadable image without failing the page.
        }
      }
    }
  } catch {
    // Non-fatal: keep text even if operator list fails.
  }

  return { colors, images };
}

function matchRunColor(x: number, topY: number, samples: OpTextColorSample[]): string {
  if (samples.length === 0) return '000000';
  let best = '000000';
  let bestDist = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const dy = Math.abs(s.y - topY);
    if (dy > 14) continue;
    const dx = Math.abs(s.x - x);
    const d = dy * 4 + dx;
    if (d < bestDist) {
      bestDist = d;
      best = s.color;
    }
  }
  return best;
}

function cleanPdfTextRun(raw: string): string {
  // Strip Private Use Area icon-font codepoints (Material Icons / FontAwesome ligature boxes).
  return raw.replace(/[\uE000-\uF8FF]/g, '');
}

/**
 * Split multi-column UI cards / layouts into sequential column chunks when
 * items on the same y-row are separated by a wide gutter (>25% of page width),
 * preventing unrelated columns from interleaving onto one line.
 */
function orderItemsByColumns(items: TextItem[], pageWidth: number): TextItem[][] {
  if (items.length === 0) return [];
  const xSorted = [...items].sort((a, b) => a.x - b.x);
  const gutterThreshold = Math.max(40, pageWidth * 0.14);

  // Check if a clean vertical gutter divides the page into distinct columns.
  let splitX: number | null = null;
  let maxGap = 0;
  for (let i = 1; i < xSorted.length; i++) {
    const prevEnd = xSorted[i - 1].x + xSorted[i - 1].width;
    const gap = xSorted[i].x - prevEnd;
    if (gap > maxGap && gap >= gutterThreshold) {
      maxGap = gap;
      splitX = (prevEnd + xSorted[i].x) / 2;
    }
  }

  if (splitX !== null) {
    const left = items.filter((it) => it.x + it.width * 0.5 < splitX!);
    const right = items.filter((it) => it.x + it.width * 0.5 >= splitX!);
    if (left.length >= 3 && right.length >= 3) {
      return [...orderItemsByColumns(left, pageWidth), ...orderItemsByColumns(right, pageWidth)];
    }
  }
  return [items];
}

function groupItemsIntoLines(items: TextItem[], pageWidth = 612): TextLine[] {
  if (items.length === 0) return [];
  const regions = orderItemsByColumns(items, pageWidth);
  const result: TextLine[] = [];

  for (const region of regions) {
    const sorted = [...region].sort((a, b) => b.y - a.y || a.x - b.x);
    const lines: TextItem[][] = [];
    for (const item of sorted) {
      const tolerance = Math.max(3, item.fontSize * 0.3);
      const line = lines.find((l) => Math.abs(l[0].y - item.y) <= tolerance);
      if (line) line.push(item);
      else lines.push([item]);
    }
    const regionLines = lines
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
        const last = ordered[ordered.length - 1];
        const endX = Math.max(first.x + first.width, last.x + last.width);
        const dominantSize = ordered.reduce((acc, it) => (it.str.trim().length > acc.len ? { len: it.str.trim().length, size: it.fontSize } : acc), { len: 0, size: first.fontSize }).size;
        const minTopY = Math.min(...ordered.map((it) => it.topY));
        return {
          items: ordered,
          text: text.replace(/\s+/g, ' ').trim(),
          y: first.y,
          topY: minTopY,
          x: first.x,
          endX,
          fontSize: dominantSize,
          fontName: first.fontName,
        };
      })
      .filter((l) => l.text.length > 0)
      .sort((a, b) => b.y - a.y);

    result.push(...regionLines);
  }
  return result;
}

/**
 * Detect table blocks: runs of >= 2 consecutive lines that share >= 2
 * column x-positions (within 5 pt), counting only real horizontal gaps
 * (> 10 pt or 0.9 * fontSize) so inline bold/italic runs are never mistaken
 * for separate table columns.
 */
function detectTableBlocks(lines: TextLine[]): Array<{ start: number; end: number }> {
  const columnXs = (line: TextLine): number[] => {
    const xs: number[] = [];
    for (let i = 0; i < line.items.length; i++) {
      const it = line.items[i];
      if (i > 0) {
        const prev = line.items[i - 1];
        const gap = it.x - (prev.x + prev.width);
        if (gap <= Math.max(10, prev.fontSize * 0.9)) continue;
      }
      if (!xs.some((x) => Math.abs(x - it.x) <= 5)) xs.push(it.x);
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

/** Split one text line into styled cells preserving exact run styles. */
function splitLineIntoStyledCells(line: TextLine): TextItem[][] {
  const cells: TextItem[][] = [];
  let current: TextItem[] = [];
  for (let i = 0; i < line.items.length; i++) {
    const it = line.items[i];
    if (i > 0) {
      const prev = line.items[i - 1];
      const gap = it.x - (prev.x + prev.width);
      if (gap > Math.max(10, prev.fontSize * 0.9)) {
        if (current.length > 0) cells.push(current);
        current = [];
      } else if (gap > Math.max(2, prev.fontSize * 0.25) && !current[current.length - 1]?.str.endsWith(' ')) {
        current.push({ ...prev, str: ' ', width: gap });
      }
    }
    current.push(it);
  }
  if (current.length > 0) cells.push(current);
  return cells.filter((c) => c.some((it) => it.str.trim().length > 0));
}

/* ------------------------------------------------------------------ */
/* DOCX building — faithful page size, margins, typography & spacing   */
/* ------------------------------------------------------------------ */

const TWIPS_PER_POINT = 20;
const PX_PER_POINT = 96 / 72;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function buildStyledTextRuns(items: TextItem[], forceBold = false): TextRun[] {
  const runs: Array<{
    text: string;
    size: number;
    bold: boolean;
    italic: boolean;
    font: string;
    color: string;
  }> = [];

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    let text = it.str;
    if (i > 0) {
      const prev = items[i - 1];
      const gap = it.x - (prev.x + prev.width);
      if (gap > Math.max(2, prev.fontSize * 0.22) && !text.startsWith(' ')) {
        const lastRun = runs[runs.length - 1];
        if (lastRun && !lastRun.text.endsWith(' ')) {
          lastRun.text += ' ';
        }
      }
    }
    if (!text) continue;
    const size = clamp(Math.round(it.fontSize * 2), 8, 288); // exact half-point precision
    const bold = forceBold || it.bold;
    const italic = it.italic;
    const font = it.fontFamily || 'Arial';
    const color = it.color || '000000';

    const last = runs[runs.length - 1];
    if (
      last &&
      last.size === size &&
      last.bold === bold &&
      last.italic === italic &&
      last.font === font &&
      last.color === color
    ) {
      last.text += text;
    } else {
      runs.push({ text, size, bold, italic, font, color });
    }
  }

  // Trim leading/trailing whitespace on the paragraph boundaries only.
  if (runs.length > 0) runs[0].text = runs[0].text.replace(/^\s+/, '');
  if (runs.length > 0) runs[runs.length - 1].text = runs[runs.length - 1].text.replace(/\s+$/, '');

  return runs
    .filter((r) => r.text.length > 0)
    .map(
      (r) =>
        new TextRun({
          text: r.text,
          size: r.size,
          bold: r.bold,
          italics: r.italic,
          font: r.font,
          // Keep near-black colors as pure explicit RGB so Word doesn't remap via theme.
          color: r.color,
        }),
    );
}

function alignmentFor(
  line: TextLine,
  pageWidth: number,
  marginLeftPt: number,
  marginRightPt: number,
): (typeof AlignmentType)[keyof typeof AlignmentType] {
  const leftMargin = line.x;
  const rightMargin = Math.max(0, pageWidth - line.endX);
  const textWidth = Math.max(0, line.endX - line.x);
  // Ignore lines that almost fill the content width — they are normal left-aligned lines.
  if (textWidth < pageWidth * 0.78) {
    if (Math.abs(leftMargin - rightMargin) <= 18 && leftMargin > marginLeftPt + 12) {
      return AlignmentType.CENTER;
    }
    if (rightMargin <= marginRightPt + 14 && leftMargin > marginLeftPt + 40) {
      return AlignmentType.RIGHT;
    }
  }
  return AlignmentType.LEFT;
}

function buildTableBlock(lines: TextLine[], contentWidthPt: number): Table {
  const styledRows = lines.map((line) => splitLineIntoStyledCells(line));
  const maxCols = Math.max(1, ...styledRows.map((r) => r.length));

  // Estimate column widths proportionally from real cell X-starts across rows.
  const colStarts = new Array<number>(maxCols).fill(0);
  const colCounts = new Array<number>(maxCols).fill(0);
  for (const row of styledRows) {
    for (let c = 0; c < row.length; c++) {
      const firstX = row[c][0]?.x;
      if (Number.isFinite(firstX)) {
        colStarts[c] += firstX;
        colCounts[c] += 1;
      }
    }
  }
  const avgStarts = colStarts.map((s, c) => (colCounts[c] > 0 ? s / colCounts[c] : 0));
  const totalDxa = Math.max(1200, Math.round(contentWidthPt * TWIPS_PER_POINT));
  const colWidthsDxa: number[] = [];
  let remaining = totalDxa;
  for (let c = 0; c < maxCols; c++) {
    if (c === maxCols - 1) {
      colWidthsDxa.push(Math.max(400, remaining));
    } else if (colCounts[c] > 0 && colCounts[c + 1] > 0 && avgStarts[c + 1] > avgStarts[c] + 10) {
      const w = clamp(
        Math.round((avgStarts[c + 1] - avgStarts[c]) * TWIPS_PER_POINT),
        400,
        Math.max(400, remaining - 400 * (maxCols - c - 1)),
      );
      colWidthsDxa.push(w);
      remaining -= w;
    } else {
      const w = Math.max(400, Math.round(totalDxa / maxCols));
      colWidthsDxa.push(w);
      remaining -= w;
    }
  }

  const rows = styledRows.map((cells, rowIndex) => {
    const padded = [...cells];
    while (padded.length < maxCols) padded.push([]);
    return new TableRow({
      tableHeader: rowIndex === 0,
      children: padded.map(
        (cellItems, colIdx) =>
          new TableCell({
            width: { size: colWidthsDxa[colIdx], type: WidthType.DXA },
            shading:
              rowIndex === 0 ? { type: ShadingType.CLEAR, fill: 'F1F5F9' } : undefined,
            borders: {
              top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
              left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
              right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
            },
            children: [
              new Paragraph({
                spacing: { before: 20, after: 20, line: 240, lineRule: LineRuleType.AUTO },
                children: cellItems.length > 0 ? buildStyledTextRuns(cellItems) : [new TextRun({ text: '' })],
              }),
            ],
          }),
      ),
    });
  });

  return new Table({
    width: { size: totalDxa, type: WidthType.DXA },
    columnWidths: colWidthsDxa,
    rows,
  });
}

function buildDocument(pages: PageContent[], settings: ConversionSettings): Document {
  const sections = pages.map((page, pageIdx) => {
    const children: Array<Paragraph | Table> = [];
    const tableBlocks = detectTableBlocks(page.lines);
    const inTable = new Set<number>();
    for (const b of tableBlocks) for (let i = b.start; i <= b.end; i++) inTable.add(i);

    // Derive exact page margins from the PDF's real content bounds so text isn't
    // squeezed inside Word's default 1-inch margins or double-indented in layout mode.
    const allLefts = [
      ...page.lines.map((l) => l.x),
      ...page.images.map((im) => im.xPt),
    ];
    const allRights = [
      ...page.lines.map((l) => Math.max(0, page.width - l.endX)),
      ...page.images.map((im) => Math.max(0, page.width - (im.xPt + im.widthPt))),
    ];
    const allTops = [
      ...page.lines.map((l) => l.topY - l.fontSize * 0.9),
      ...page.images.map((im) => im.topYPt),
    ];
    const allBottoms = [
      ...page.lines.map((l) => Math.max(0, page.height - (l.topY + l.fontSize * 0.3))),
      ...page.images.map((im) => Math.max(0, page.height - (im.topYPt + im.heightPt))),
    ];

    const marginLeftPt = allLefts.length > 0 ? clamp(Math.min(...allLefts), 12, 108) : 36;
    const marginRightPt = allRights.length > 0 ? clamp(Math.min(...allRights), 12, 108) : 36;
    const marginTopPt = allTops.length > 0 ? clamp(Math.min(...allTops), 12, 90) : 36;
    const marginBottomPt = allBottoms.length > 0 ? clamp(Math.min(...allBottoms), 12, 90) : 36;
    const contentWidthPt = Math.max(120, page.width - marginLeftPt - marginRightPt);

    // Collect text lines, table blocks, and positioned images in true vertical reading order.
    type FlowItem =
      | { kind: 'line'; topY: number; bottomY: number; line: TextLine }
      | { kind: 'table'; topY: number; bottomY: number; lines: TextLine[] }
      | { kind: 'image'; topY: number; bottomY: number; image: PositionedImage };

    const flow: FlowItem[] = [];
    for (let i = 0; i < page.lines.length; i++) {
      if (inTable.has(i)) {
        const block = tableBlocks.find((b) => b.start === i);
        if (block) {
          const slice = page.lines.slice(block.start, block.end + 1);
          flow.push({
            kind: 'table',
            topY: slice[0].topY - slice[0].fontSize * 0.9,
            bottomY: slice[slice.length - 1].topY + slice[slice.length - 1].fontSize * 0.3,
            lines: slice,
          });
          i = block.end;
          continue;
        }
      }
      const line = page.lines[i];
      flow.push({
        kind: 'line',
        topY: line.topY - line.fontSize * 0.9,
        bottomY: line.topY + line.fontSize * 0.3,
        line,
      });
    }

    if (settings.includeImages !== false) {
      for (const image of page.images) {
        flow.push({
          kind: 'image',
          topY: image.topYPt,
          bottomY: image.topYPt + image.heightPt,
          image,
        });
      }
    }

    flow.sort((a, b) => a.topY - b.topY);

    let prevBottomY = marginTopPt;
    for (let f = 0; f < flow.length; f++) {
      const entry = flow[f];
      const gapPt = f === 0 ? Math.max(0, entry.topY - marginTopPt) : Math.max(0, entry.topY - prevBottomY);
      const maxBeforeTwips = Math.round(page.height * 0.45 * TWIPS_PER_POINT);
      const beforeTwips = clamp(Math.round(gapPt * TWIPS_PER_POINT), 0, maxBeforeTwips);

      if (entry.kind === 'line') {
        const line = entry.line;
        const runs = buildStyledTextRuns(line.items);
        if (runs.length === 0) continue;
        const alignment = alignmentFor(line, page.width, marginLeftPt, marginRightPt);
        const leftIndentTwips =
          alignment === AlignmentType.LEFT
            ? Math.max(0, Math.round((line.x - marginLeftPt) * TWIPS_PER_POINT))
            : 0;

        children.push(
          new Paragraph({
            alignment,
            indent: leftIndentTwips > 4 ? { left: leftIndentTwips } : undefined,
            spacing: {
              before: beforeTwips,
              after: 0,
              line: settings.mode === 'layout' ? Math.max(180, Math.round(line.fontSize * 1.15 * TWIPS_PER_POINT)) : 240,
              lineRule: settings.mode === 'layout' ? LineRuleType.AT_LEAST : LineRuleType.AUTO,
            },
            children: runs,
          }),
        );
        prevBottomY = Math.max(prevBottomY, entry.bottomY);
      } else if (entry.kind === 'table') {
        if (beforeTwips > 0) {
          children.push(new Paragraph({ spacing: { before: beforeTwips, after: 0, line: 20, lineRule: LineRuleType.EXACT }, children: [] }));
        }
        children.push(buildTableBlock(entry.lines, contentWidthPt));
        prevBottomY = Math.max(prevBottomY, entry.bottomY);
      } else {
        const img = entry.image;
        try {
          const maxImgWidthPt = contentWidthPt;
          const maxImgHeightPt = Math.max(120, page.height - marginTopPt - marginBottomPt);
          const scale = Math.min(
            1,
            maxImgWidthPt / Math.max(1, img.widthPt),
            maxImgHeightPt / Math.max(1, img.heightPt),
          );
          const widthPt = Math.max(12, img.widthPt * scale);
          const heightPt = Math.max(12, img.heightPt * scale);
          const widthPx = Math.max(16, Math.round(widthPt * PX_PER_POINT));
          const heightPx = Math.max(16, Math.round(heightPt * PX_PER_POINT));
          const imgRight = Math.max(0, page.width - (img.xPt + widthPt));
          const imgAlign =
            Math.abs(img.xPt - imgRight) <= 20
              ? AlignmentType.CENTER
              : imgRight <= marginRightPt + 14 && img.xPt > marginLeftPt + 40
                ? AlignmentType.RIGHT
                : AlignmentType.LEFT;
          const imgIndent =
            imgAlign === AlignmentType.LEFT
              ? Math.max(0, Math.round((img.xPt - marginLeftPt) * TWIPS_PER_POINT))
              : 0;

          children.push(
            new Paragraph({
              alignment: imgAlign,
              indent: imgIndent > 4 ? { left: imgIndent } : undefined,
              spacing: { before: beforeTwips, after: 0 },
              children: [
                new ImageRun({
                  data: img.media.data,
                  transformation: { width: widthPx, height: heightPx },
                  type: img.media.type,
                } as any),
              ],
            }),
          );
          prevBottomY = Math.max(prevBottomY, entry.bottomY);
        } catch {
          // Skip an unusable image without failing the document.
        }
      }
    }

    const wTwips = Math.max(2000, Math.round(page.width * TWIPS_PER_POINT));
    const hTwips = Math.max(2000, Math.round(page.height * TWIPS_PER_POINT));
    const isLandscape = wTwips > hTwips;

    return {
      properties: {
        type: pageIdx === 0 ? undefined : SectionType.NEXT_PAGE,
        page: {
          // docx@9 expects width <= height when orientation is LANDSCAPE and writes w:w as the wide edge.
          size: isLandscape
            ? { width: hTwips, height: wTwips, orientation: PageOrientation.LANDSCAPE }
            : { width: wTwips, height: hTwips, orientation: PageOrientation.PORTRAIT },
          margin: {
            top: Math.round(marginTopPt * TWIPS_PER_POINT),
            right: Math.round(marginRightPt * TWIPS_PER_POINT),
            bottom: Math.round(marginBottomPt * TWIPS_PER_POINT),
            left: Math.round(marginLeftPt * TWIPS_PER_POINT),
            header: 0,
            footer: 0,
            gutter: 0,
          },
        },
      },
      children: children.length > 0 ? children : [new Paragraph({ children: [] })],
    };
  });

  return new Document({
    title: settings.outputName ?? 'Converted Document',
    creator: 'PDF to Word – Smart Document Converter',
    sections: sections.length > 0 ? sections : [{ children: [new Paragraph({ children: [] })] }],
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
      } MB limit.`,
      'Split the PDF into smaller parts and convert them separately.',
    );
  }

  const bytes = await readFileAsBytes(inputUri);
  if (typeof __DEV__ !== 'undefined' && __DEV__) console.log('[pdfToWord] Read input bytes:', bytes.length);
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
    const loadingTask = pdfjsLib.getDocument({
      data: bytes,
      disableWorker: true,
      isEvalSupported: false,
      verbosity: 0,
    } as unknown as Parameters<typeof pdfjsLib.getDocument>[0]);
    pdf = await loadingTask.promise;
    if (typeof __DEV__ !== 'undefined' && __DEV__) console.log('[pdfToWord] PDF opened, pages:', pdf.numPages);
  } catch (err) {
    if (typeof __DEV__ !== 'undefined' && __DEV__) console.error('[pdfToWord] pdfjs getDocument failed:', err);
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

  // Extract text and images page by page. Progress = pages actually processed.
  const pages: PageContent[] = [];
  let totalTextChars = 0;
  let totalImages = 0;
  for (let idx = 0; idx < pageNumbers.length; idx++) {
    const pageNumber = pageNumbers[idx];
    emit(5 + (80 * idx) / pageNumbers.length, 'Extracting text', pageNumber, totalPages);
    if (idx % 5 === 0) {
      await new Promise<void>((r) => setTimeout(r, 0));
    }
    const page = await pdf.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();
    const { colors: colorSamples, images } = await extractOpListVisuals(
      page,
      viewport,
      settings.includeImages !== false,
    );
    const styles = textContent.styles as Record<string, { fontFamily?: string }> | undefined;
    const commonObjs = page.commonObjs as
      | { has?: (id: string) => boolean; get?: (id: string) => any }
      | undefined;
    const items: TextItem[] = [];
    for (const raw of textContent.items) {
      const item = raw as unknown as {
        str?: string;
        transform?: number[];
        width?: number;
        height?: number;
        fontName?: string;
      };
      if (!item.str || !item.transform) continue;
      const cleaned = cleanPdfTextRun(item.str);
      if (cleaned.trim().length === 0) continue;
      const vpTx = mulMatrix(viewport.transform, item.transform);
      const scaleY = Math.hypot(vpTx[2] || 0, vpTx[3] || 0);
      const scaleX = Math.hypot(vpTx[0] || 0, vpTx[1] || 0);
      const rawSize = scaleY || scaleX || item.height || 11;
      const fontSize = Math.max(4, Math.min(144, Math.round(rawSize * 2) / 2));
      const x = vpTx[4] ?? 0;
      const topY = vpTx[5] ?? 0;
      const y = viewport.height - topY;
      // Skip duplicate overprinted text runs at the exact same position.
      if (
        items.some(
          (prev) =>
            prev.str === cleaned &&
            Math.abs(prev.x - x) < 1 &&
            Math.abs(prev.topY - topY) < 1,
        )
      ) {
        continue;
      }
      const { bold, italic, fontFamily } = resolveFontInfo(item.fontName, styles, commonObjs);
      const color = matchRunColor(x, topY, colorSamples);
      items.push({
        str: cleaned,
        x,
        y,
        topY,
        width: item.width ?? 0,
        fontSize,
        fontName: item.fontName ?? '',
        bold,
        italic,
        fontFamily,
        color,
      });
    }
    const lines = groupItemsIntoLines(items, viewport.width);
    totalTextChars += lines.reduce((sum, l) => sum + l.text.length, 0);
    totalImages += images.length;
    pages.push({
      pageNumber,
      width: viewport.width,
      height: viewport.height,
      lines,
      images,
    });
  }

  if (totalTextChars === 0 && totalImages === 0) {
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
    await writeBase64String(outUri, base64);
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
