/**
 * officeToPdf.ts — real, client-side OpenXML <-> PDF conversions.
 *
 * Uses `fflate` (pure JS ZIP inflate, works on Web, Android/iOS Hermes, and Node)
 * and `pdf-lib` to produce real, validated PDF and PPTX files without requiring
 * LibreOffice for everyday documents.
 *
 * Honest fidelity note:
 * - For pixel-perfect Word/PowerPoint rendering, enable the optional cloud
 *   conversion server (LibreOffice headless) in Settings.
 * - On-device / in-browser conversion reads the real XML structure (headings,
 *   paragraphs, bold/italic/underline/strike, font sizes, colors, alignment,
 *   bullet/numbered lists, tables, slide geometry, and embedded PNG/JPEG images)
 *   and renders a genuine, readable PDF (never a fake/blank placeholder).
 * - Legacy binary `.doc` / `.ppt` files are rejected clearly (must be saved as
 *   `.docx` / `.pptx` or converted with the cloud LibreOffice server).
 */
import { unzipSync, strFromU8 } from 'fflate';
import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  type RGB,
} from 'pdf-lib';
import { ConversionError } from './errors';
import { createZipStore } from './pdfIo';

/* ------------------------------------------------------------------ */
/* Minimal, solid XML parser (handles nested tags, attrs & entities)   */
/* ------------------------------------------------------------------ */

interface XmlNode {
  name: string;
  localName: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
  /** Ordered sequence of element children and text segments. */
  contents: Array<XmlNode | string>;
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#([0-9]+);/g, (_, dec: string) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function localOf(name: string): string {
  const idx = name.indexOf(':');
  return idx >= 0 ? name.slice(idx + 1) : name;
}

function parseAttributes(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrText)) !== null) {
    const val = decodeXmlEntities(m[2] ?? m[3] ?? '');
    attrs[m[1]] = val;
    const local = localOf(m[1]);
    if (!(local in attrs)) attrs[local] = val;
  }
  return attrs;
}

function parseXml(xml: string): XmlNode {
  const root: XmlNode = { name: '#root', localName: '#root', attrs: {}, children: [], text: '', contents: [] };
  const stack: XmlNode[] = [root];
  const len = xml.length;
  let i = 0;

  while (i < len) {
    const lt = xml.indexOf('<', i);
    if (lt === -1) {
      const tail = decodeXmlEntities(xml.slice(i));
      if (tail) {
        const cur = stack[stack.length - 1];
        cur.text += tail;
        cur.contents.push(tail);
      }
      break;
    }

    if (lt > i) {
      const txt = decodeXmlEntities(xml.slice(i, lt));
      if (txt) {
        const cur = stack[stack.length - 1];
        cur.text += txt;
        cur.contents.push(txt);
      }
    }

    // Comment <!-- ... -->
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4);
      i = end === -1 ? len : end + 3;
      continue;
    }
    // CDATA <![CDATA[ ... ]]>
    if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9);
      const data = end === -1 ? xml.slice(lt + 9) : xml.slice(lt + 9, end);
      const cur = stack[stack.length - 1];
      cur.text += data;
      cur.contents.push(data);
      i = end === -1 ? len : end + 3;
      continue;
    }
    // Processing instruction <? ... ?> or doctype <! ... >
    if (xml.startsWith('<?', lt)) {
      const end = xml.indexOf('?>', lt + 2);
      i = end === -1 ? len : end + 2;
      continue;
    }
    if (xml.startsWith('<!', lt)) {
      const end = xml.indexOf('>', lt + 2);
      i = end === -1 ? len : end + 1;
      continue;
    }

    // Find tag closing '>' respecting quotes.
    let gt = -1;
    let quote = '';
    for (let j = lt + 1; j < len; j++) {
      const ch = xml[j];
      if (quote) {
        if (ch === quote) quote = '';
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        gt = j;
        break;
      }
    }
    if (gt === -1) break;

    const rawTag = xml.slice(lt + 1, gt).trim();
    i = gt + 1;

    if (!rawTag) continue;

    // Closing tag </name>
    if (rawTag[0] === '/') {
      const closeName = rawTag.slice(1).trim();
      for (let s = stack.length - 1; s >= 1; s--) {
        if (stack[s].name === closeName || stack[s].localName === localOf(closeName)) {
          stack.length = s;
          break;
        }
      }
      continue;
    }

    const selfClosing = rawTag.endsWith('/');
    const tagBody = selfClosing ? rawTag.slice(0, -1).trim() : rawTag;
    const wsMatch = /\s/.exec(tagBody);
    const name = wsMatch ? tagBody.slice(0, wsMatch.index) : tagBody;
    const attrText = wsMatch ? tagBody.slice(wsMatch.index + 1) : '';
    const node: XmlNode = {
      name,
      localName: localOf(name),
      attrs: attrText ? parseAttributes(attrText) : {},
      children: [],
      text: '',
      contents: [],
    };
    const parent = stack[stack.length - 1];
    parent.children.push(node);
    parent.contents.push(node);
    if (!selfClosing) {
      stack.push(node);
    }
  }

  return root;
}

function child(node: XmlNode | undefined, localName: string): XmlNode | undefined {
  return node?.children.find((c) => c.localName === localName);
}

function childrenOf(node: XmlNode | undefined, localName: string): XmlNode[] {
  return node ? node.children.filter((c) => c.localName === localName) : [];
}

function findFirst(node: XmlNode | undefined, localName: string): XmlNode | undefined {
  if (!node) return undefined;
  if (node.localName === localName) return node;
  for (const c of node.children) {
    const found = findFirst(c, localName);
    if (found) return found;
  }
  return undefined;
}

function findAll(node: XmlNode | undefined, localName: string, out: XmlNode[] = []): XmlNode[] {
  if (!node) return out;
  if (node.localName === localName) out.push(node);
  for (const c of node.children) findAll(c, localName, out);
  return out;
}

function getAttr(node: XmlNode | undefined, key: string): string | undefined {
  if (!node) return undefined;
  return node.attrs[key] ?? node.attrs[localOf(key)];
}

/* ------------------------------------------------------------------ */
/* Shared typography, color & image helpers                            */
/* ------------------------------------------------------------------ */

const WINANSI_MAP: Record<string, string> = {
  '\u2018': "'",
  '\u2019': "'",
  '\u201A': "'",
  '\u201B': "'",
  '\u201C': '"',
  '\u201D': '"',
  '\u201E': '"',
  '\u2013': '-',
  '\u2014': ' -- ',
  '\u2015': '--',
  '\u2022': '•',
  '\u2023': '>',
  '\u2026': '...',
  '\u00A0': ' ',
  '\u2002': ' ',
  '\u2003': ' ',
  '\u2009': ' ',
  '\u200B': '',
  '\uFEFF': '',
  '\u2212': '-',
  '\u2192': '->',
  '\u2190': '<-',
  '\u2194': '<->',
  '\u21D2': '=>',
  '\u25AA': '*',
  '\u25AB': '-',
  '\u25CF': '•',
  '\u25CB': 'o',
  '\u25A0': '*',
  '\u25A1': '-',
  '\u2713': 'v',
  '\u2714': 'v',
  '\u2715': 'x',
  '\u2717': 'x',
  '\uF0B7': '•', // Symbol font bullet used by Word
  '\uF0A7': '-', // Wingdings square bullet
  '\uF0D8': '>', // Wingdings arrow bullet
  '\uF0FC': 'v', // Wingdings check bullet
  '\t': '    ',
};

function sanitizeForPdf(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch in WINANSI_MAP) {
      out += WINANSI_MAP[ch];
      continue;
    }
    const code = ch.charCodeAt(0);
    // WinAnsi covers printable ASCII + Latin-1 Supplement (0xA0–0xFF) plus bullet (0x2022).
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) {
      out += ch;
    } else if (ch === '\r') {
      continue;
    } else if (ch === '\n') {
      out += '\n';
    } else {
      // Skip unencodable glyphs cleanly instead of throwing WinAnsi errors.
      out += '';
    }
  }
  return out;
}

function parseHexColor(val: string | undefined, fallback?: RGB): RGB | undefined {
  if (!val) return fallback;
  const cleaned = val.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return fallback;
  const r = parseInt(cleaned.slice(0, 2), 16) / 255;
  const g = parseInt(cleaned.slice(2, 4), 16) / 255;
  const b = parseInt(cleaned.slice(4, 6), 16) / 255;
  return rgb(r, g, b);
}

function normalizeZipPath(baseDir: string, target: string): string {
  if (/^[a-z]+:\/\//i.test(target)) return '';
  const raw = target.startsWith('/') ? target.slice(1) : `${baseDir}${target}`;
  const parts = raw.split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') resolved.pop();
    else resolved.push(part);
  }
  return resolved.join('/');
}

function isPngSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
}

function isJpegSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function isZipSignature(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

function parseRelationships(zip: Record<string, Uint8Array>, relsPath: string, baseDir: string): Map<string, string> {
  const map = new Map<string, string>();
  const data = zip[relsPath];
  if (!data) return map;
  const doc = parseXml(strFromU8(data));
  for (const rel of findAll(doc, 'Relationship')) {
    const id = getAttr(rel, 'Id');
    const target = getAttr(rel, 'Target');
    const mode = getAttr(rel, 'TargetMode');
    if (!id || !target || mode === 'External') continue;
    const path = normalizeZipPath(baseDir, target);
    if (path) map.set(id, path);
  }
  return map;
}

interface FontBundle {
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
  boldItalic: PDFFont;
  mono: PDFFont;
}

async function loadFonts(pdfDoc: PDFDocument): Promise<FontBundle> {
  const [regular, bold, italic, boldItalic, mono] = await Promise.all([
    pdfDoc.embedFont(StandardFonts.Helvetica),
    pdfDoc.embedFont(StandardFonts.HelveticaBold),
    pdfDoc.embedFont(StandardFonts.HelveticaOblique),
    pdfDoc.embedFont(StandardFonts.HelveticaBoldOblique),
    pdfDoc.embedFont(StandardFonts.Courier),
  ]);
  return { regular, bold, italic, boldItalic, mono };
}

function pickFont(fonts: FontBundle, opts: { bold?: boolean; italic?: boolean; mono?: boolean }): PDFFont {
  if (opts.mono) return fonts.mono;
  if (opts.bold && opts.italic) return fonts.boldItalic;
  if (opts.bold) return fonts.bold;
  if (opts.italic) return fonts.italic;
  return fonts.regular;
}

interface StyledSpan {
  text: string;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  mono: boolean;
  color: RGB;
  breakLine?: boolean;
  imagePath?: string;
  imageWidthPt?: number;
  imageHeightPt?: number;
}

interface WrappedToken {
  text: string;
  width: number;
  span: StyledSpan;
  isWhitespace: boolean;
}

interface WrappedLine {
  tokens: WrappedToken[];
  width: number;
  maxFontSize: number;
}

function measureWidth(font: PDFFont, text: string, size: number): number {
  if (!text) return 0;
  try {
    return font.widthOfTextAtSize(text, size);
  } catch {
    return text.length * size * 0.5;
  }
}

function splitLongWord(word: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const parts: string[] = [];
  let current = '';
  for (let i = 0; i < word.length; i++) {
    const next = current + word[i];
    if (current && measureWidth(font, next, size) > maxWidth) {
      parts.push(current);
      current = word[i];
    } else {
      current = next;
    }
  }
  if (current) parts.push(current);
  return parts;
}

function wrapSpans(spans: StyledSpan[], fonts: FontBundle, maxWidth: number): WrappedLine[] {
  const lines: WrappedLine[] = [];
  let current: WrappedToken[] = [];
  let lineWidth = 0;
  let maxFontSize = 10.5;

  const flush = (trimTrailing = true) => {
    if (trimTrailing) {
      while (current.length > 0 && current[current.length - 1].isWhitespace) {
        lineWidth -= current.pop()!.width;
      }
    }
    lines.push({ tokens: current, width: Math.max(0, lineWidth), maxFontSize });
    current = [];
    lineWidth = 0;
    maxFontSize = 0;
  };

  for (const span of spans) {
    if (span.breakLine) {
      if (maxFontSize === 0) maxFontSize = span.fontSize || 10.5;
      flush(true);
      continue;
    }
    if (span.imagePath) continue;
    const clean = sanitizeForPdf(span.text);
    if (!clean) continue;
    const font = pickFont(fonts, span);
    const segments = clean.split(/(\n)/);

    for (const seg of segments) {
      if (seg === '\n') {
        if (maxFontSize === 0) maxFontSize = span.fontSize;
        flush(true);
        continue;
      }
      if (!seg) continue;
      const parts = seg.split(/(\s+)/);
      for (const part of parts) {
        if (!part) continue;
        const isWs = /^\s+$/.test(part);
        if (isWs && current.length === 0) continue;
        const w = measureWidth(font, part, span.fontSize);

        if (!isWs && current.length > 0 && lineWidth + w > maxWidth) {
          flush(true);
        }

        if (!isWs && w > maxWidth && maxWidth > 20) {
          const chunks = splitLongWord(part, font, span.fontSize, maxWidth);
          for (let c = 0; c < chunks.length; c++) {
            const chunk = chunks[c];
            const cw = measureWidth(font, chunk, span.fontSize);
            if (current.length > 0 && lineWidth + cw > maxWidth) flush(true);
            current.push({ text: chunk, width: cw, span, isWhitespace: false });
            lineWidth += cw;
            if (span.fontSize > maxFontSize) maxFontSize = span.fontSize;
          }
          continue;
        }

        current.push({ text: part, width: w, span, isWhitespace: isWs });
        lineWidth += w;
        if (span.fontSize > maxFontSize) maxFontSize = span.fontSize;
      }
    }
  }

  if (current.length > 0 || lines.length === 0) {
    flush(true);
  }
  for (const line of lines) {
    if (line.maxFontSize <= 0) line.maxFontSize = 10.5;
  }
  return lines;
}

function drawWrappedLine(
  page: PDFPage,
  line: WrappedLine,
  fonts: FontBundle,
  x: number,
  baselineY: number,
  maxWidth: number,
  align: 'left' | 'center' | 'right' | 'justify',
): void {
  let cursorX = x;
  if (align === 'center') cursorX = x + Math.max(0, (maxWidth - line.width) / 2);
  else if (align === 'right') cursorX = x + Math.max(0, maxWidth - line.width);

  for (const tok of line.tokens) {
    if (!tok.text) continue;
    const font = pickFont(fonts, tok.span);
    page.drawText(tok.text, {
      x: cursorX,
      y: baselineY,
      size: tok.span.fontSize,
      font,
      color: tok.span.color,
    });
    if (tok.span.underline && !tok.isWhitespace) {
      const thickness = Math.max(0.5, tok.span.fontSize * 0.06);
      page.drawLine({
        start: { x: cursorX, y: baselineY - thickness * 2 },
        end: { x: cursorX + tok.width, y: baselineY - thickness * 2 },
        thickness,
        color: tok.span.color,
      });
    }
    if (tok.span.strike && !tok.isWhitespace) {
      const thickness = Math.max(0.5, tok.span.fontSize * 0.06);
      page.drawLine({
        start: { x: cursorX, y: baselineY + tok.span.fontSize * 0.28 },
        end: { x: cursorX + tok.width, y: baselineY + tok.span.fontSize * 0.28 },
        thickness,
        color: tok.span.color,
      });
    }
    cursorX += tok.width;
  }
}

async function embedZipImage(
  pdfDoc: PDFDocument,
  zip: Record<string, Uint8Array>,
  cache: Map<string, PDFImage | null>,
  path: string,
): Promise<PDFImage | null> {
  if (cache.has(path)) return cache.get(path) ?? null;
  const bytes = zip[path];
  if (!bytes || bytes.length === 0) {
    cache.set(path, null);
    return null;
  }
  try {
    let img: PDFImage | null = null;
    if (isPngSignature(bytes)) img = await pdfDoc.embedPng(bytes);
    else if (isJpegSignature(bytes)) img = await pdfDoc.embedJpg(bytes);
    cache.set(path, img);
    return img;
  } catch {
    cache.set(path, null);
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Format detection                                                    */
/* ------------------------------------------------------------------ */

export type OfficeKind = 'docx' | 'pptx' | 'legacy-doc' | 'legacy-ppt' | 'unknown';

const MAX_OFFICE_INPUT_BYTES = 100 * 1024 * 1024; // 100 MB safety guard
const MAX_OFFICE_UNZIPPED_BYTES = 150 * 1024 * 1024; // ZIP-bomb / OOM guard

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function safeUnzipOffice(bytes: Uint8Array): Record<string, Uint8Array> {
  if (bytes.length > MAX_OFFICE_INPUT_BYTES) {
    throw new ConversionError(
      'TOO_LARGE',
      `This file is ${(bytes.length / 1024 / 1024).toFixed(1)} MB, over the 100 MB limit for on-device conversion.`,
    );
  }
  let totalUncompressed = 0;
  try {
    return unzipSync(bytes, {
      filter(file) {
        totalUncompressed += file.originalSize || 0;
        if (totalUncompressed > MAX_OFFICE_UNZIPPED_BYTES) {
          throw new ConversionError(
            'TOO_LARGE',
            'This Office archive expands beyond the 150 MB safety limit and cannot be converted on-device.',
          );
        }
        return true;
      },
    });
  } catch (err) {
    if (err instanceof ConversionError) throw err;
    throw new ConversionError('INVALID_INPUT', 'This Office file is corrupted or could not be opened.', undefined, err);
  }
}

export function detectOfficeKind(bytes: Uint8Array, fileName = ''): OfficeKind {
  const lower = fileName.toLowerCase();
  if (isZipSignature(bytes)) {
    try {
      let hasWord = false;
      let hasPpt = false;
      // Inspect entry headers only (filter returns false) — zero decompression cost.
      unzipSync(bytes, {
        filter(file) {
          if (file.name === 'word/document.xml') hasWord = true;
          else if (
            (file.name.startsWith('ppt/slides/') && file.name.endsWith('.xml')) ||
            file.name === 'ppt/presentation.xml'
          ) {
            hasPpt = true;
          }
          return false;
        },
      });
      if (hasWord) return 'docx';
      if (hasPpt) return 'pptx';
    } catch {
      // fall through to extension check
    }
  }
  // OLE2 compound file magic (legacy .doc / .ppt)
  if (bytes.length >= 4 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    return lower.endsWith('.ppt') ? 'legacy-ppt' : 'legacy-doc';
  }
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.pptx')) return 'pptx';
  if (lower.endsWith('.doc')) return 'legacy-doc';
  if (lower.endsWith('.ppt')) return 'legacy-ppt';
  return 'unknown';
}

/* ------------------------------------------------------------------ */
/* DOCX -> PDF                                                         */
/* ------------------------------------------------------------------ */

interface DocxStyleInfo {
  basedOn?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  color?: RGB;
  mono?: boolean;
  align?: 'left' | 'center' | 'right' | 'justify';
  spaceBefore?: number;
  spaceAfter?: number;
  lineMult?: number;
  headingLevel?: number;
}

interface NumberingLevel {
  numFmt: string;
  lvlText: string;
  leftPt: number;
}

function twipsToPt(v: string | undefined, fallback: number): number {
  if (!v) return fallback;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n / 20 : fallback;
}

function emuToPt(v: string | undefined): number | undefined {
  if (!v) return undefined;
  const n = parseFloat(v);
  return Number.isFinite(n) && n > 0 ? n / 12700 : undefined;
}

function mapDocxAlign(val: string | undefined): 'left' | 'center' | 'right' | 'justify' | undefined {
  if (!val) return undefined;
  const v = val.toLowerCase();
  if (v === 'center') return 'center';
  if (v === 'right' || v === 'end') return 'right';
  if (v === 'both' || v === 'distribute') return 'justify';
  if (v === 'left' || v === 'start') return 'left';
  return undefined;
}

function isOnFlag(node: XmlNode | undefined): boolean | undefined {
  if (!node) return undefined;
  const val = getAttr(node, 'val');
  if (!val) return true;
  const lower = val.toLowerCase();
  return lower !== '0' && lower !== 'false' && lower !== 'none';
}

function parseDocxStyles(zip: Record<string, Uint8Array>): Map<string, DocxStyleInfo> {
  const styles = new Map<string, DocxStyleInfo>();
  const data = zip['word/styles.xml'];
  if (!data) return styles;

  const doc = parseXml(strFromU8(data));
  // DocDefaults
  const docDefaults = findFirst(doc, 'docDefaults');
  const defaultRPr = findFirst(child(docDefaults, 'rPrDefault'), 'rPr');
  const defaultSz = getAttr(child(defaultRPr, 'sz'), 'val');
  const defaultInfo: DocxStyleInfo = {
    fontSize: defaultSz ? Math.max(7, parseFloat(defaultSz) / 2) : 11,
    color: parseHexColor(getAttr(child(defaultRPr, 'color'), 'val'), rgb(0.12, 0.12, 0.14)),
  };
  styles.set('__default__', defaultInfo);

  for (const st of findAll(doc, 'style')) {
    const id = getAttr(st, 'styleId');
    if (!id) continue;
    const basedOn = getAttr(child(st, 'basedOn'), 'val');
    const nameVal = (getAttr(child(st, 'name'), 'val') ?? id).toLowerCase();
    const rPr = child(st, 'rPr');
    const pPr = child(st, 'pPr');
    const spacing = child(pPr, 'spacing');

    const info: DocxStyleInfo = { basedOn };
    const sz = getAttr(child(rPr, 'sz'), 'val');
    if (sz) info.fontSize = Math.max(7, Math.min(72, parseFloat(sz) / 2));
    const b = isOnFlag(child(rPr, 'b'));
    if (b !== undefined) info.bold = b;
    const it = isOnFlag(child(rPr, 'i'));
    if (it !== undefined) info.italic = it;
    const col = parseHexColor(getAttr(child(rPr, 'color'), 'val'));
    if (col) info.color = col;
    const rFonts = child(rPr, 'rFonts');
    const fontName = (getAttr(rFonts, 'ascii') ?? getAttr(rFonts, 'hAnsi') ?? '').toLowerCase();
    if (/courier|consolas|mono|menlo|lucida console/.test(fontName)) info.mono = true;

    const jc = mapDocxAlign(getAttr(child(pPr, 'jc'), 'val'));
    if (jc) info.align = jc;
    const before = getAttr(spacing, 'before');
    if (before) info.spaceBefore = twipsToPt(before, 0);
    const after = getAttr(spacing, 'after');
    if (after) info.spaceAfter = twipsToPt(after, 0);
    const lineVal = getAttr(spacing, 'line');
    if (lineVal && getAttr(spacing, 'lineRule') !== 'exact') {
      const lm = parseFloat(lineVal) / 240;
      if (Number.isFinite(lm) && lm >= 0.8 && lm <= 3.0) info.lineMult = lm;
    }

    const hm = /^heading\s*([1-6])$/.exec(nameVal);
    if (hm) {
      info.headingLevel = parseInt(hm[1], 10);
      if (info.bold === undefined) info.bold = true;
      if (!info.fontSize) info.fontSize = [22, 18, 15, 13, 12, 11][info.headingLevel - 1];
      if (info.spaceBefore === undefined) info.spaceBefore = info.headingLevel <= 2 ? 14 : 10;
      if (info.spaceAfter === undefined) info.spaceAfter = 5;
    } else if (nameVal === 'title') {
      info.headingLevel = 0;
      if (info.bold === undefined) info.bold = true;
      if (!info.fontSize) info.fontSize = 26;
      if (info.spaceAfter === undefined) info.spaceAfter = 8;
    } else if (nameVal === 'subtitle') {
      if (!info.fontSize) info.fontSize = 14;
      if (!info.color) info.color = rgb(0.35, 0.39, 0.46);
      if (info.spaceAfter === undefined) info.spaceAfter = 10;
    }

    styles.set(id, info);
  }
  return styles;
}

function resolveDocxStyle(styles: Map<string, DocxStyleInfo>, styleId: string | undefined): DocxStyleInfo {
  const chain: DocxStyleInfo[] = [];
  const seen = new Set<string>();
  let cur = styleId;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const s = styles.get(cur);
    if (!s) break;
    chain.push(s);
    cur = s.basedOn;
  }
  const base = styles.get('__default__') ?? { fontSize: 11, color: rgb(0.12, 0.12, 0.14) };
  const merged: DocxStyleInfo = { ...base };
  for (let i = chain.length - 1; i >= 0; i--) {
    const item = chain[i];
    if (item.fontSize !== undefined) merged.fontSize = item.fontSize;
    if (item.bold !== undefined) merged.bold = item.bold;
    if (item.italic !== undefined) merged.italic = item.italic;
    if (item.color !== undefined) merged.color = item.color;
    if (item.mono !== undefined) merged.mono = item.mono;
    if (item.align !== undefined) merged.align = item.align;
    if (item.spaceBefore !== undefined) merged.spaceBefore = item.spaceBefore;
    if (item.spaceAfter !== undefined) merged.spaceAfter = item.spaceAfter;
    if (item.lineMult !== undefined) merged.lineMult = item.lineMult;
    if (item.headingLevel !== undefined) merged.headingLevel = item.headingLevel;
  }
  return merged;
}

function parseDocxNumbering(zip: Record<string, Uint8Array>): Map<string, Map<number, NumberingLevel>> {
  const result = new Map<string, Map<number, NumberingLevel>>();
  const data = zip['word/numbering.xml'];
  if (!data) return result;
  const doc = parseXml(strFromU8(data));
  const abstracts = new Map<string, Map<number, NumberingLevel>>();

  for (const abs of findAll(doc, 'abstractNum')) {
    const absId = getAttr(abs, 'abstractNumId');
    if (!absId) continue;
    const levels = new Map<number, NumberingLevel>();
    for (const lvl of childrenOf(abs, 'lvl')) {
      const ilvl = parseInt(getAttr(lvl, 'ilvl') ?? '0', 10);
      const numFmt = getAttr(child(lvl, 'numFmt'), 'val') ?? 'bullet';
      const lvlText = getAttr(child(lvl, 'lvlText'), 'val') ?? '•';
      const ind = child(child(lvl, 'pPr'), 'ind');
      const leftPt = twipsToPt(getAttr(ind, 'left'), 18 + ilvl * 18);
      levels.set(ilvl, { numFmt, lvlText, leftPt });
    }
    abstracts.set(absId, levels);
  }

  for (const num of findAll(doc, 'num')) {
    const numId = getAttr(num, 'numId');
    const absId = getAttr(child(num, 'abstractNumId'), 'val');
    if (!numId || !absId) continue;
    const levels = abstracts.get(absId);
    if (levels) result.set(numId, levels);
  }
  return result;
}

function toAlpha(n: number, upper: boolean): string {
  let num = Math.max(1, n);
  let out = '';
  while (num > 0) {
    num -= 1;
    out = String.fromCharCode((upper ? 65 : 97) + (num % 26)) + out;
    num = Math.floor(num / 26);
  }
  return out;
}

function toRoman(n: number, upper: boolean): string {
  const vals: Array<[number, string]> = [
    [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'],
    [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'],
    [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i'],
  ];
  let num = Math.max(1, n);
  let out = '';
  for (const [v, sym] of vals) {
    while (num >= v) {
      out += sym;
      num -= v;
    }
  }
  return upper ? out.toUpperCase() : out;
}

function formatListMarker(level: NumberingLevel, count: number): string {
  const fmt = level.numFmt.toLowerCase();
  if (fmt === 'bullet') return '• ';
  if (fmt === 'decimal') return `${count}. `;
  if (fmt === 'lowerletter') return `${toAlpha(count, false)}. `;
  if (fmt === 'upperletter') return `${toAlpha(count, true)}. `;
  if (fmt === 'lowerroman') return `${toRoman(count, false)}. `;
  if (fmt === 'upperroman') return `${toRoman(count, true)}. `;
  return '• ';
}

function extractDocxParagraphSpans(
  pNode: XmlNode,
  style: DocxStyleInfo,
  rels: Map<string, string>,
): { spans: StyledSpan[]; hasPageBreak: boolean } {
  const spans: StyledSpan[] = [];
  let hasPageBreak = false;

  const pPr = child(pNode, 'pPr');
  if (isOnFlag(child(pPr, 'pageBreakBefore'))) hasPageBreak = true;

  const walk = (node: XmlNode) => {
    for (const c of node.children) {
      if (c.localName === 'hyperlink' || c.localName === 'smartTag' || c.localName === 'sdt' || c.localName === 'sdtContent' || c.localName === 'ins') {
        walk(c);
        continue;
      }
      if (c.localName !== 'r') continue;

      const rPr = child(c, 'rPr');
      const sz = getAttr(child(rPr, 'sz'), 'val');
      const fontSize = sz ? Math.max(7, Math.min(72, parseFloat(sz) / 2)) : (style.fontSize ?? 11);
      const bFlag = isOnFlag(child(rPr, 'b'));
      const iFlag = isOnFlag(child(rPr, 'i'));
      const uFlag = isOnFlag(child(rPr, 'u'));
      const sFlag = isOnFlag(child(rPr, 'strike'));
      const rFonts = child(rPr, 'rFonts');
      const fName = (getAttr(rFonts, 'ascii') ?? getAttr(rFonts, 'hAnsi') ?? '').toLowerCase();
      const mono = style.mono || /courier|consolas|mono|menlo/.test(fName);
      const color = parseHexColor(getAttr(child(rPr, 'color'), 'val'), style.color ?? rgb(0.12, 0.12, 0.14))!;

      const baseSpan = {
        fontSize,
        bold: bFlag !== undefined ? bFlag : Boolean(style.bold),
        italic: iFlag !== undefined ? iFlag : Boolean(style.italic),
        underline: Boolean(uFlag),
        strike: Boolean(sFlag),
        mono: Boolean(mono),
        color,
      };

      for (const rc of c.children) {
        if (rc.localName === 't') {
          if (rc.text) spans.push({ ...baseSpan, text: rc.text });
        } else if (rc.localName === 'tab') {
          spans.push({ ...baseSpan, text: '    ' });
        } else if (rc.localName === 'br') {
          if (getAttr(rc, 'type') === 'page') hasPageBreak = true;
          else spans.push({ ...baseSpan, text: '', breakLine: true });
        } else if (rc.localName === 'drawing') {
          const blip = findFirst(rc, 'blip');
          const rId = getAttr(blip, 'r:embed') ?? getAttr(blip, 'r:link');
          const path = rId ? rels.get(rId) : undefined;
          if (path) {
            const ext = findFirst(rc, 'extent');
            spans.push({
              ...baseSpan,
              text: '',
              imagePath: path,
              imageWidthPt: emuToPt(getAttr(ext, 'cx')),
              imageHeightPt: emuToPt(getAttr(ext, 'cy')),
            });
          }
        } else if (rc.localName === 'pict') {
          const imgData = findFirst(rc, 'imagedata');
          const rId = getAttr(imgData, 'r:id');
          const path = rId ? rels.get(rId) : undefined;
          if (path) {
            spans.push({ ...baseSpan, text: '', imagePath: path });
          }
        }
      }
    }
  };

  walk(pNode);
  return { spans, hasPageBreak };
}

export async function convertDocxBytesToPdfBytes(
  bytes: Uint8Array,
  onProgress?: (progress: number, stage: string) => void,
): Promise<Uint8Array> {
  onProgress?.(5, 'Reading Word document');
  if (!isZipSignature(bytes)) {
    throw new ConversionError(
      'UNSUPPORTED',
      'Legacy binary .doc files cannot be converted locally. Please save the file as .docx and try again.',
    );
  }

  const zip = safeUnzipOffice(bytes);

  const docXmlBytes = zip['word/document.xml'];
  if (!docXmlBytes) {
    throw new ConversionError('INVALID_INPUT', 'This file is not a valid Word (.docx) document.');
  }

  const docTree = parseXml(strFromU8(docXmlBytes));
  const body = findFirst(docTree, 'body');
  if (!body) {
    throw new ConversionError('INVALID_INPUT', 'This Word document has no readable body.');
  }

  const rels = parseRelationships(zip, 'word/_rels/document.xml.rels', 'word/');
  const styles = parseDocxStyles(zip);
  const numbering = parseDocxNumbering(zip);

  // Page dimensions & margins from last sectPr (default US Letter / 0.75 in margins)
  const sectPr = findFirst(body, 'sectPr');
  const pgSz = child(sectPr, 'pgSz');
  const pgMar = child(sectPr, 'pgMar');
  const pageW = Math.max(200, twipsToPt(getAttr(pgSz, 'w'), 612));
  const pageH = Math.max(200, twipsToPt(getAttr(pgSz, 'h'), 792));
  const marginTop = Math.min(pageH * 0.25, Math.max(24, twipsToPt(getAttr(pgMar, 'top'), 54)));
  const marginBottom = Math.min(pageH * 0.25, Math.max(24, twipsToPt(getAttr(pgMar, 'bottom'), 54)));
  const marginLeft = Math.min(pageW * 0.25, Math.max(24, twipsToPt(getAttr(pgMar, 'left'), 54)));
  const marginRight = Math.min(pageW * 0.25, Math.max(24, twipsToPt(getAttr(pgMar, 'right'), 54)));
  const contentW = pageW - marginLeft - marginRight;

  const pdfDoc = await PDFDocument.create();
  const fonts = await loadFonts(pdfDoc);
  const imageCache = new Map<string, PDFImage | null>();
  const listCounters = new Map<string, number>();

  let page = pdfDoc.addPage([pageW, pageH]);
  let cursorY = pageH - marginTop;
  let pageHasContent = false;

  const newPage = () => {
    page = pdfDoc.addPage([pageW, pageH]);
    cursorY = pageH - marginTop;
    pageHasContent = false;
  };

  const ensureSpace = (needed: number) => {
    if (cursorY - needed < marginBottom && pageHasContent) {
      newPage();
    }
  };

  const bodyChildren = body.children;
  const total = Math.max(1, bodyChildren.length);

  for (let idx = 0; idx < bodyChildren.length; idx++) {
    if (idx % 10 === 0) {
      onProgress?.(10 + Math.round((80 * idx) / total), 'Rendering Word content to PDF');
    }
    if (idx > 0 && idx % 40 === 0) {
      await yieldToUi();
    }
    const block = bodyChildren[idx];

    if (block.localName === 'p') {
      const pPr = child(block, 'pPr');
      const pStyleId = getAttr(child(pPr, 'pStyle'), 'val');
      const style = resolveDocxStyle(styles, pStyleId);
      const align = mapDocxAlign(getAttr(child(pPr, 'jc'), 'val')) ?? style.align ?? 'left';
      const spacing = child(pPr, 'spacing');
      const spaceBefore = getAttr(spacing, 'before')
        ? twipsToPt(getAttr(spacing, 'before'), 0)
        : (style.spaceBefore ?? 0);
      const spaceAfter = getAttr(spacing, 'after')
        ? twipsToPt(getAttr(spacing, 'after'), 6)
        : (style.spaceAfter ?? (style.headingLevel !== undefined ? 6 : 6));
      const lineMult = style.lineMult ?? 1.25;

      const ind = child(pPr, 'ind');
      let indentLeft = twipsToPt(getAttr(ind, 'left'), 0);

      // List handling
      const numPr = child(pPr, 'numPr');
      let listPrefix = '';
      if (numPr) {
        const numId = getAttr(child(numPr, 'numId'), 'val');
        const ilvl = parseInt(getAttr(child(numPr, 'ilvl'), 'val') ?? '0', 10);
        if (numId && numId !== '0') {
          const level = numbering.get(numId)?.get(ilvl) ?? { numFmt: 'bullet', lvlText: '•', leftPt: 18 + ilvl * 18 };
          const key = `${numId}:${ilvl}`;
          const next = (listCounters.get(key) ?? 0) + 1;
          listCounters.set(key, next);
          listPrefix = formatListMarker(level, next);
          indentLeft = Math.max(indentLeft, Math.min(contentW * 0.4, level.leftPt));
        }
      }

      const { spans, hasPageBreak } = extractDocxParagraphSpans(block, style, rels);
      if (hasPageBreak && pageHasContent) newPage();

      // Check paragraph shading & bottom border
      const shdFill = parseHexColor(getAttr(child(pPr, 'shd'), 'fill'));
      const hasBottomBorder = Boolean(child(child(pPr, 'pBdr'), 'bottom'));

      const textSpans: StyledSpan[] = [];
      if (listPrefix) {
        textSpans.push({
          text: listPrefix,
          fontSize: style.fontSize ?? 11,
          bold: Boolean(style.bold),
          italic: false,
          underline: false,
          strike: false,
          mono: false,
          color: style.color ?? rgb(0.12, 0.12, 0.14),
        });
      }

      const inlineImages: StyledSpan[] = [];
      for (const s of spans) {
        if (s.imagePath) inlineImages.push(s);
        else textSpans.push(s);
      }

      const hasText = textSpans.some((s) => s.text.length > 0 || s.breakLine);
      const effectiveW = Math.max(60, contentW - indentLeft);
      const drawX = marginLeft + indentLeft;

      if (pageHasContent && spaceBefore > 0) cursorY -= Math.min(spaceBefore, 36);

      if (hasText) {
        const lines = wrapSpans(textSpans, fonts, effectiveW);
        for (const line of lines) {
          const lineH = Math.max(12, line.maxFontSize * lineMult);
          ensureSpace(lineH);
          if (shdFill) {
            page.drawRectangle({
              x: marginLeft - 2,
              y: cursorY - lineH + 2,
              width: contentW + 4,
              height: lineH,
              color: shdFill,
            });
          }
          const baselineY = cursorY - line.maxFontSize * 0.92;
          drawWrappedLine(page, line, fonts, drawX, baselineY, effectiveW, align);
          cursorY -= lineH;
          pageHasContent = true;
        }
      } else if (inlineImages.length === 0) {
        // Blank spacer line
        const spacer = Math.max(6, (style.fontSize ?? 11) * 0.6);
        cursorY -= spacer;
      }

      if (hasBottomBorder) {
        page.drawLine({
          start: { x: marginLeft, y: cursorY - 1 },
          end: { x: pageW - marginRight, y: cursorY - 1 },
          thickness: 0.75,
          color: rgb(0.75, 0.78, 0.84),
        });
        cursorY -= 4;
      }

      // Draw embedded images inside this paragraph
      for (const imgSpan of inlineImages) {
        if (!imgSpan.imagePath) continue;
        const img = await embedZipImage(pdfDoc, zip, imageCache, imgSpan.imagePath);
        if (!img) continue;
        const natW = img.width || 200;
        const natH = img.height || 150;
        let targetW = imgSpan.imageWidthPt ?? natW;
        let targetH = imgSpan.imageHeightPt ?? (targetW * natH) / natW;
        const maxImgW = effectiveW;
        const maxImgH = pageH - marginTop - marginBottom - 12;
        const scale = Math.min(1, maxImgW / Math.max(1, targetW), maxImgH / Math.max(1, targetH));
        targetW *= scale;
        targetH *= scale;

        ensureSpace(targetH + 6);
        let imgX = drawX;
        if (align === 'center') imgX = drawX + Math.max(0, (effectiveW - targetW) / 2);
        else if (align === 'right') imgX = drawX + Math.max(0, effectiveW - targetW);
        page.drawImage(img, {
          x: imgX,
          y: cursorY - targetH,
          width: targetW,
          height: targetH,
        });
        cursorY -= targetH + 6;
        pageHasContent = true;
      }

      if (spaceAfter > 0 && (hasText || inlineImages.length > 0)) {
        cursorY -= Math.min(spaceAfter, 24);
      }
    } else if (block.localName === 'tbl') {
      const tblGrid = child(block, 'tblGrid');
      const gridCols = childrenOf(tblGrid, 'gridCol')
        .map((gc) => twipsToPt(getAttr(gc, 'w'), 0))
        .filter((w) => w > 0);

      const trNodes = childrenOf(block, 'tr');
      if (trNodes.length === 0) continue;

      const maxCols = Math.max(
        gridCols.length,
        ...trNodes.map((tr) => childrenOf(tr, 'tc').length),
        1,
      );
      let colWidths: number[];
      if (gridCols.length === maxCols) {
        const sum = gridCols.reduce((a, b) => a + b, 0) || 1;
        colWidths = gridCols.map((w) => (w / sum) * contentW);
      } else {
        colWidths = Array.from({ length: maxCols }, () => contentW / maxCols);
      }

      const cellPad = 5;
      const borderColor = rgb(0.72, 0.75, 0.8);
      if (pageHasContent) cursorY -= 6;

      for (let rIdx = 0; rIdx < trNodes.length; rIdx++) {
        const tr = trNodes[rIdx];
        const tcNodes = childrenOf(tr, 'tc');
        interface CellRender {
          lines: WrappedLine[];
          fill?: RGB;
          width: number;
        }
        const cells: CellRender[] = [];
        let maxRowH = 18;
        let colCursor = 0;

        for (let cIdx = 0; cIdx < tcNodes.length; cIdx++) {
          const tc = tcNodes[cIdx];
          const tcPr = child(tc, 'tcPr');
          const spanVal = parseInt(getAttr(child(tcPr, 'gridSpan'), 'val') ?? '1', 10) || 1;
          let cellW = 0;
          for (let s = 0; s < spanVal && colCursor + s < colWidths.length; s++) {
            cellW += colWidths[colCursor + s];
          }
          if (cellW <= 0) cellW = contentW / maxCols;
          colCursor += spanVal;

          const fill = parseHexColor(getAttr(child(tcPr, 'shd'), 'fill'));
          const innerW = Math.max(16, cellW - cellPad * 2);
          const cellLines: WrappedLine[] = [];

          for (const cp of childrenOf(tc, 'p')) {
            const pStyleId = getAttr(child(child(cp, 'pPr'), 'pStyle'), 'val');
            const cStyle = resolveDocxStyle(styles, pStyleId);
            const { spans } = extractDocxParagraphSpans(cp, cStyle, rels);
            const sizedSpans = spans.map((sp) => ({
              ...sp,
              fontSize: Math.min(sp.fontSize, 10),
              bold: sp.bold || (rIdx === 0 && Boolean(fill)),
            }));
            const wrapped = wrapSpans(sizedSpans, fonts, innerW);
            cellLines.push(...wrapped);
          }
          if (cellLines.length === 0) {
            cellLines.push({ tokens: [], width: 0, maxFontSize: 9.5 });
          }

          const neededH = cellLines.reduce((acc, l) => acc + Math.max(11, l.maxFontSize * 1.25), cellPad * 2);
          if (neededH > maxRowH) maxRowH = neededH;
          cells.push({ lines: cellLines, fill, width: cellW });
        }

        ensureSpace(maxRowH);
        let cellX = marginLeft;
        const rowTopY = cursorY;

        for (const cell of cells) {
          if (cell.fill) {
            page.drawRectangle({
              x: cellX,
              y: rowTopY - maxRowH,
              width: cell.width,
              height: maxRowH,
              color: cell.fill,
            });
          }
          page.drawRectangle({
            x: cellX,
            y: rowTopY - maxRowH,
            width: cell.width,
            height: maxRowH,
            borderColor,
            borderWidth: 0.6,
          });
          let lineY = rowTopY - cellPad;
          const innerW = Math.max(16, cell.width - cellPad * 2);
          for (const line of cell.lines) {
            const lineH = Math.max(11, line.maxFontSize * 1.25);
            drawWrappedLine(page, line, fonts, cellX + cellPad, lineY - line.maxFontSize * 0.9, innerW, 'left');
            lineY -= lineH;
          }
          cellX += cell.width;
        }

        cursorY -= maxRowH;
        pageHasContent = true;
      }

      cursorY -= 8;
    }
  }

  onProgress?.(95, 'Saving PDF');
  return pdfDoc.save({ useObjectStreams: true });
}

/* ------------------------------------------------------------------ */
/* PPTX -> PDF                                                         */
/* ------------------------------------------------------------------ */

function parsePptxAlign(val: string | undefined): 'left' | 'center' | 'right' | 'justify' {
  if (!val) return 'left';
  const v = val.toLowerCase();
  if (v === 'ctr' || v === 'center') return 'center';
  if (v === 'r' || v === 'right') return 'right';
  if (v === 'just' || v === 'dist') return 'justify';
  return 'left';
}

function getShapeBoxPt(
  xfrm: XmlNode | undefined,
): { x: number; y: number; w: number; h: number } | null {
  if (!xfrm) return null;
  const off = child(xfrm, 'off');
  const ext = child(xfrm, 'ext');
  const x = emuToPt(getAttr(off, 'x')) ?? 0;
  const y = emuToPt(getAttr(off, 'y')) ?? 0;
  const w = emuToPt(getAttr(ext, 'cx'));
  const h = emuToPt(getAttr(ext, 'cy'));
  if (!w || !h) return null;
  return { x, y, w, h };
}

function extractDrawingSolidColor(node: XmlNode | undefined): RGB | undefined {
  if (!node) return undefined;
  const solidFill = child(node, 'solidFill');
  const srgb = child(solidFill, 'srgbClr');
  if (srgb) return parseHexColor(getAttr(srgb, 'val'));
  const prst = getAttr(child(solidFill, 'prstClr'), 'val');
  if (prst === 'white') return rgb(1, 1, 1);
  if (prst === 'black') return rgb(0.08, 0.08, 0.1);
  return undefined;
}

export async function convertPptxBytesToPdfBytes(
  bytes: Uint8Array,
  onProgress?: (progress: number, stage: string) => void,
): Promise<Uint8Array> {
  onProgress?.(5, 'Reading PowerPoint presentation');
  if (!isZipSignature(bytes)) {
    throw new ConversionError(
      'UNSUPPORTED',
      'Legacy binary .ppt files cannot be converted locally. Please save the file as .pptx and try again.',
    );
  }

  const zip = safeUnzipOffice(bytes);

  // Determine slide size and exact order from presentation.xml
  let slideW = 720; // default 10 in x 7.5 in or 16:9 below
  let slideH = 405;
  const slidePaths: string[] = [];

  const presBytes = zip['ppt/presentation.xml'];
  if (presBytes) {
    const presDoc = parseXml(strFromU8(presBytes));
    const sldSz = findFirst(presDoc, 'sldSz');
    const wPt = emuToPt(getAttr(sldSz, 'cx'));
    const hPt = emuToPt(getAttr(sldSz, 'cy'));
    if (wPt && hPt) {
      slideW = wPt;
      slideH = hPt;
    }
    const presRels = parseRelationships(zip, 'ppt/_rels/presentation.xml.rels', 'ppt/');
    const sldIdLst = findFirst(presDoc, 'sldIdLst');
    for (const sldId of childrenOf(sldIdLst, 'sldId')) {
      const rId = getAttr(sldId, 'r:id');
      const target = (rId && presRels.get(rId)) || undefined;
      if (target && zip[target]) slidePaths.push(target);
    }
  }

  if (slidePaths.length === 0) {
    const fallback = Object.keys(zip)
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
      .sort((a, b) => {
        const na = parseInt(/\d+/.exec(a)?.[0] ?? '0', 10);
        const nb = parseInt(/\d+/.exec(b)?.[0] ?? '0', 10);
        return na - nb;
      });
    slidePaths.push(...fallback);
  }

  if (slidePaths.length === 0) {
    throw new ConversionError('INVALID_INPUT', 'No slides were found in this PowerPoint file.');
  }

  const pdfDoc = await PDFDocument.create();
  const fonts = await loadFonts(pdfDoc);
  const imageCache = new Map<string, PDFImage | null>();

  for (let sIdx = 0; sIdx < slidePaths.length; sIdx++) {
    onProgress?.(
      10 + Math.round((85 * sIdx) / slidePaths.length),
      `Rendering slide ${sIdx + 1} of ${slidePaths.length}`,
    );
    if (sIdx > 0) await yieldToUi();
    const slidePath = slidePaths[sIdx];
    const slideName = slidePath.split('/').pop() ?? '';
    const rels = parseRelationships(zip, `ppt/slides/_rels/${slideName}.rels`, 'ppt/slides/');
    const slideDoc = parseXml(strFromU8(zip[slidePath]));
    const page = pdfDoc.addPage([slideW, slideH]);

    // Optional slide solid background
    const bgFill = extractDrawingSolidColor(child(findFirst(slideDoc, 'bg'), 'bgPr'));
    if (bgFill) {
      page.drawRectangle({ x: 0, y: 0, width: slideW, height: slideH, color: bgFill });
    } else {
      page.drawRectangle({ x: 0, y: 0, width: slideW, height: slideH, color: rgb(1, 1, 1) });
    }

    const spTree = findFirst(slideDoc, 'spTree');
    if (!spTree) continue;

    for (const elem of spTree.children) {
      if (elem.localName === 'pic') {
        const box = getShapeBoxPt(child(child(elem, 'spPr'), 'xfrm'));
        const blip = findFirst(elem, 'blip');
        const rId = getAttr(blip, 'r:embed');
        const imgPath = rId ? rels.get(rId) : undefined;
        if (box && imgPath) {
          const img = await embedZipImage(pdfDoc, zip, imageCache, imgPath);
          if (img) {
            page.drawImage(img, {
              x: box.x,
              y: slideH - box.y - box.h,
              width: box.w,
              height: box.h,
            });
          }
        }
      } else if (elem.localName === 'sp') {
        const spPr = child(elem, 'spPr');
        const box = getShapeBoxPt(child(spPr, 'xfrm'));
        const txBody = child(elem, 'txBody');
        const shapeFill = extractDrawingSolidColor(spPr);
        const lineColor = extractDrawingSolidColor(child(spPr, 'ln'));

        if (box) {
          if (shapeFill) {
            page.drawRectangle({
              x: box.x,
              y: slideH - box.y - box.h,
              width: box.w,
              height: box.h,
              color: shapeFill,
            });
          }
          if (lineColor) {
            page.drawRectangle({
              x: box.x,
              y: slideH - box.y - box.h,
              width: box.w,
              height: box.h,
              borderColor: lineColor,
              borderWidth: 0.75,
            });
          }
        }

        if (!txBody || !box) continue;
        const bodyPr = child(txBody, 'bodyPr');
        const padL = emuToPt(getAttr(bodyPr, 'lIns')) ?? 6;
        const padR = emuToPt(getAttr(bodyPr, 'rIns')) ?? 6;
        const padT = emuToPt(getAttr(bodyPr, 'tIns')) ?? 4;
        const innerW = Math.max(16, box.w - padL - padR);
        let cursorY = slideH - box.y - padT;
        const minY = slideH - box.y - box.h;

        // Detect title placeholder for sensible default sizing
        const phType = getAttr(findFirst(child(elem, 'nvSpPr'), 'ph'), 'type');
        const defaultSz = phType === 'title' || phType === 'ctrTitle' ? 28 : phType === 'subTitle' ? 18 : 14;
        const defaultBold = phType === 'title' || phType === 'ctrTitle';

        for (const p of childrenOf(txBody, 'p')) {
          const pPr = child(p, 'pPr');
          const align = parsePptxAlign(getAttr(pPr, 'algn'));
          const hasBullet = Boolean(child(pPr, 'buChar') || child(pPr, 'buAutoNum')) && !child(pPr, 'buNone');
          const spans: StyledSpan[] = [];
          if (hasBullet) {
            spans.push({
              text: '• ',
              fontSize: defaultSz,
              bold: false,
              italic: false,
              underline: false,
              strike: false,
              mono: false,
              color: rgb(0.15, 0.17, 0.2),
            });
          }
          for (const rc of p.children) {
            if (rc.localName === 'br') {
              spans.push({
                text: '',
                fontSize: defaultSz,
                bold: false,
                italic: false,
                underline: false,
                strike: false,
                mono: false,
                color: rgb(0.15, 0.17, 0.2),
                breakLine: true,
              });
              continue;
            }
            if (rc.localName !== 'r') continue;
            const rPr = child(rc, 'rPr');
            const szAttr = getAttr(rPr, 'sz');
            const fontSize = szAttr ? Math.max(7, Math.min(72, parseFloat(szAttr) / 100)) : defaultSz;
            const bAttr = getAttr(rPr, 'b');
            const iAttr = getAttr(rPr, 'i');
            const uAttr = getAttr(rPr, 'u');
            const color = extractDrawingSolidColor(rPr) ?? rgb(0.12, 0.14, 0.18);
            const tNode = child(rc, 't');
            if (!tNode?.text) continue;
            spans.push({
              text: tNode.text,
              fontSize,
              bold: bAttr !== undefined ? bAttr !== '0' && bAttr !== 'false' : defaultBold,
              italic: iAttr !== undefined ? iAttr !== '0' && iAttr !== 'false' : false,
              underline: Boolean(uAttr && uAttr !== 'none'),
              strike: Boolean(getAttr(rPr, 'strike') && getAttr(rPr, 'strike') !== 'noStrike'),
              mono: false,
              color,
            });
          }
          if (spans.length === 0) {
            cursorY -= defaultSz * 0.6;
            continue;
          }
          const lines = wrapSpans(spans, fonts, innerW);
          for (const line of lines) {
            const lh = Math.max(10, line.maxFontSize * 1.22);
            if (cursorY - lh < minY - 2) break;
            drawWrappedLine(page, line, fonts, box.x + padL, cursorY - line.maxFontSize * 0.9, innerW, align);
            cursorY -= lh;
          }
          cursorY -= 3;
        }
      } else if (elem.localName === 'graphicFrame') {
        const box = getShapeBoxPt(child(elem, 'xfrm'));
        const tbl = findFirst(elem, 'tbl');
        if (!box || !tbl) continue;

        const gridCols = childrenOf(child(tbl, 'tblGrid'), 'gridCol').map((gc) => emuToPt(getAttr(gc, 'w')) ?? 0);
        const rows = childrenOf(tbl, 'tr');
        const colSum = gridCols.reduce((a, b) => a + b, 0) || box.w;
        const colWidths = gridCols.length > 0
          ? gridCols.map((w) => (w / colSum) * box.w)
          : Array.from({ length: Math.max(1, childrenOf(rows[0], 'tc').length) }, () => box.w / Math.max(1, childrenOf(rows[0], 'tc').length));
        let rowY = slideH - box.y;
        const defaultRowH = rows.length > 0 ? box.h / rows.length : 24;

        for (let rIdx = 0; rIdx < rows.length; rIdx++) {
          const row = rows[rIdx];
          const rowH = emuToPt(getAttr(row, 'h')) ?? defaultRowH;
          const tcs = childrenOf(row, 'tc');
          let cellX = box.x;
          for (let cIdx = 0; cIdx < tcs.length; cIdx++) {
            const tc = tcs[cIdx];
            const w = colWidths[cIdx] ?? (box.w / Math.max(1, tcs.length));
            const tcPr = child(tc, 'tcPr');
            const fill = extractDrawingSolidColor(tcPr);
            if (fill) {
              page.drawRectangle({ x: cellX, y: rowY - rowH, width: w, height: rowH, color: fill });
            }
            page.drawRectangle({
              x: cellX,
              y: rowY - rowH,
              width: w,
              height: rowH,
              borderColor: rgb(0.72, 0.75, 0.8),
              borderWidth: 0.6,
            });
            const cellText = findAll(child(tc, 'txBody'), 't').map((t) => t.text).join(' ').trim();
            if (cellText) {
              const span: StyledSpan = {
                text: cellText,
                fontSize: 10,
                bold: rIdx === 0,
                italic: false,
                underline: false,
                strike: false,
                mono: false,
                color: rgb(0.12, 0.14, 0.18),
              };
              const lines = wrapSpans([span], fonts, Math.max(12, w - 8));
              let ty = rowY - 4;
              for (const l of lines) {
                const lh = l.maxFontSize * 1.2;
                if (ty - lh < rowY - rowH) break;
                drawWrappedLine(page, l, fonts, cellX + 4, ty - l.maxFontSize * 0.9, Math.max(12, w - 8), 'left');
                ty -= lh;
              }
            }
            cellX += w;
          }
          rowY -= rowH;
        }
      }
    }
  }

  onProgress?.(95, 'Saving PDF');
  return pdfDoc.save({ useObjectStreams: true });
}

/* ------------------------------------------------------------------ */
/* PDF -> PPTX (real OpenXML ZIP package)                              */
/* ------------------------------------------------------------------ */

export interface PptxSlideInput {
  widthPt: number;
  heightPt: number;
  /** Optional rendered raster image of the PDF page (PNG or JPEG). */
  imageBytes?: Uint8Array;
  imageExt?: 'png' | 'jpg';
  /** Fallback text boxes when no image is available. */
  textBoxes?: Array<{ text: string; xPt: number; yPt: number; wPt: number; hPt: number; fontSizePt: number }>;
}

function xmlEnc(value: string): string {
  return value
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function ptToEmu(pt: number): number {
  return Math.max(0, Math.round(pt * 12700));
}

export function buildPptxBytes(slides: PptxSlideInput[]): Uint8Array {
  if (slides.length === 0) {
    throw new ConversionError('INVALID_INPUT', 'Cannot create a PowerPoint file with no slides.');
  }
  const te = new TextEncoder();
  const sldW = ptToEmu(slides[0].widthPt || 720);
  const sldH = ptToEmu(slides[0].heightPt || 405);

  const entries: Array<{ path: string; data: Uint8Array }> = [];
  const hasPng = slides.some((s) => s.imageBytes && s.imageExt !== 'jpg');
  const hasJpg = slides.some((s) => s.imageBytes && s.imageExt === 'jpg');

  const slideOverrides = slides
    .map(
      (_, i) =>
        `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`,
    )
    .join('');

  entries.push({
    path: '[Content_Types].xml',
    data: te.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        (hasPng ? `<Default Extension="png" ContentType="image/png"/>` : '') +
        (hasJpg ? `<Default Extension="jpg" ContentType="image/jpeg"/>` : '') +
        `<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>` +
        `<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>` +
        `<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>` +
        `<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>` +
        slideOverrides +
        `</Types>`,
    ),
  });

  entries.push({
    path: '_rels/.rels',
    data: te.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>` +
        `</Relationships>`,
    ),
  });

  const sldIds = slides
    .map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`)
    .join('');
  entries.push({
    path: 'ppt/presentation.xml',
    data: te.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
        `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ` +
        `xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">` +
        `<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>` +
        `<p:sldIdLst>${sldIds}</p:sldIdLst>` +
        `<p:sldSz cx="${sldW}" cy="${sldH}" type="custom"/>` +
        `<p:notesSz cx="${sldH}" cy="${sldW}"/>` +
        `</p:presentation>`,
    ),
  });

  const presRels = slides
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`,
    )
    .join('');
  entries.push({
    path: 'ppt/_rels/presentation.xml.rels',
    data: te.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>` +
        presRels +
        `<Relationship Id="rId${slides.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>` +
        `</Relationships>`,
    ),
  });

  entries.push({
    path: 'ppt/theme/theme1.xml',
    data: te.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Default">` +
        `<a:themeElements>` +
        `<a:clrScheme name="Default">` +
        `<a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>` +
        `<a:dk2><a:srgbClr val="1F2937"/></a:dk2><a:lt2><a:srgbClr val="F3F4F6"/></a:lt2>` +
        `<a:accent1><a:srgbClr val="1D63ED"/></a:accent1><a:accent2><a:srgbClr val="D93025"/></a:accent2>` +
        `<a:accent3><a:srgbClr val="0F9D58"/></a:accent3><a:accent4><a:srgbClr val="F4B400"/></a:accent4>` +
        `<a:accent5><a:srgbClr val="4285F4"/></a:accent5><a:accent6><a:srgbClr val="AB47BC"/></a:accent6>` +
        `<a:hlink><a:srgbClr val="1D63ED"/></a:hlink><a:folHlink><a:srgbClr val="6B7280"/></a:folHlink>` +
        `</a:clrScheme>` +
        `<a:fontScheme name="Default"><a:majorFont><a:latin typeface="Calibri"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme>` +
        `<a:fmtScheme name="Default"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>` +
        `</a:themeElements></a:theme>`,
    ),
  });

  entries.push({
    path: 'ppt/slideMasters/slideMaster1.xml',
    data: te.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
        `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ` +
        `xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">` +
        `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>` +
        `<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
        `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>` +
        `</p:sldMaster>`,
    ),
  });

  entries.push({
    path: 'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    data: te.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>` +
        `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>` +
        `</Relationships>`,
    ),
  });

  entries.push({
    path: 'ppt/slideLayouts/slideLayout1.xml',
    data: te.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
        `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ` +
        `xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">` +
        `<p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>` +
        `</p:sldLayout>`,
    ),
  });

  entries.push({
    path: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
    data: te.encode(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>` +
        `</Relationships>`,
    ),
  });

  for (let i = 0; i < slides.length; i++) {
    const s = slides[i];
    const n = i + 1;
    let bodyShapes = '';
    let extraRel = '';

    if (s.imageBytes && s.imageBytes.length > 0) {
      const ext = s.imageExt === 'jpg' ? 'jpg' : 'png';
      const mediaName = `slide${n}.${ext}`;
      entries.push({ path: `ppt/media/${mediaName}`, data: s.imageBytes });
      extraRel = `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${mediaName}"/>`;
      const cx = ptToEmu(s.widthPt || 720);
      const cy = ptToEmu(s.heightPt || 405);
      bodyShapes +=
        `<p:pic>` +
        `<p:nvPicPr><p:cNvPr id="2" name="Page ${n}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>` +
        `<p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
        `<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
        `</p:pic>`;
    } else if (s.textBoxes && s.textBoxes.length > 0) {
      s.textBoxes.forEach((tb, ti) => {
        const sz = Math.max(800, Math.min(7200, Math.round((tb.fontSizePt || 12) * 100)));
        bodyShapes +=
          `<p:sp>` +
          `<p:nvSpPr><p:cNvPr id="${ti + 2}" name="Text ${ti + 1}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
          `<p:spPr><a:xfrm><a:off x="${ptToEmu(tb.xPt)}" y="${ptToEmu(tb.yPt)}"/><a:ext cx="${ptToEmu(tb.wPt)}" cy="${ptToEmu(tb.hPt)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
          `<p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>` +
          `<a:p><a:r><a:rPr lang="en-US" sz="${sz}" dirty="0"/><a:t>${xmlEnc(tb.text)}</a:t></a:r></a:p>` +
          `</p:txBody></p:sp>`;
      });
    }

    entries.push({
      path: `ppt/slides/slide${n}.xml`,
      data: te.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
          `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ` +
          `xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">` +
          `<p:cSld><p:spTree>` +
          `<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>` +
          bodyShapes +
          `</p:spTree></p:cSld>` +
          `<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>` +
          `</p:sld>`,
      ),
    });

    entries.push({
      path: `ppt/slides/_rels/slide${n}.xml.rels`,
      data: te.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>` +
          extraRel +
          `</Relationships>`,
      ),
    });
  }

  return createZipStore(entries);
}
