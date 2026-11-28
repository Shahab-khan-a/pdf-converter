/**
 * pdfIo.ts — shared, real file I/O helpers for the conversion services.
 *
 * - All output goes to `<documentDirectory>SmartConverter/` so converted
 *   files are easy to find (see fileManager.listRecentFiles).
 * - Base64 helpers are chunked: naive `String.fromCharCode(...bytes)` blows
 *   the stack on multi-MB files.
 * - Validation helpers check real magic bytes; a conversion is never
 *   reported as successful on an invalid output file.
 */
import * as FileSystem from 'expo-file-system';
import { ConversionError } from './errors';

export const OUTPUT_DIR_NAME = 'SmartConverter';

export function getOutputDir(): string {
  const base = FileSystem.documentDirectory;
  if (!base) throw new ConversionError('WRITE_FAILED', 'App document directory is not available.');
  return `${base}${OUTPUT_DIR_NAME}/`;
}

export async function ensureOutputDir(): Promise<string> {
  const dir = getOutputDir();
  const info = await FileSystem.getInfoAsync(dir);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  }
  return dir;
}

/** Join the output dir with a file name (no path traversal). */
export function outputPath(fileName: string): string {
  const safe = fileName.replace(/[\\/]/g, '_');
  return `${getOutputDir()}${safe}`;
}

/** Read any file (content://, file://, cache) into bytes via base64. */
export async function readFileAsBytes(uri: string): Promise<Uint8Array> {
  let base64: string;
  try {
    base64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
  } catch (err) {
    throw new ConversionError(
      'INVALID_INPUT',
      'Could not read the selected file. It may have been moved or deleted.',
      'Pick the file again.',
      err,
    );
  }
  return base64ToUint8Array(base64);
}

/** File size in bytes, or null when the file cannot be stat'ed. */
export async function getFileSize(uri: string): Promise<number | null> {
  try {
    const info = await FileSystem.getInfoAsync(uri, { size: true });
    return info.exists && typeof info.size === 'number' ? info.size : null;
  } catch {
    return null;
  }
}

export function base64ToUint8Array(base64: string): Uint8Array {
  // atob is available in React Native (Hermes) and in browsers.
  const binary = globalThis.atob(base64.replace(/\s/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  // Chunked: spreading a multi-MB array into fromCharCode throws / OOMs.
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK)) as number[]);
  }
  return globalThis.btoa(binary);
}

/** Write bytes to a path (parent dir must already exist). */
export async function writeBytes(uri: string, bytes: Uint8Array): Promise<void> {
  try {
    await FileSystem.writeAsStringAsync(uri, uint8ArrayToBase64(bytes), {
      encoding: FileSystem.EncodingType.Base64,
    });
  } catch (err) {
    throw new ConversionError(
      'WRITE_FAILED',
      'Could not write the output file. Storage may be full.',
      'Free up space and try again.',
      err,
    );
  }
}

export async function writeBase64String(uri: string, base64: string): Promise<void> {
  try {
    await FileSystem.writeAsStringAsync(uri, base64, {
      encoding: FileSystem.EncodingType.Base64,
    });
  } catch (err) {
    throw new ConversionError(
      'WRITE_FAILED',
      'Could not write the output file. Storage may be full.',
      'Free up space and try again.',
      err,
    );
  }
}

/** First bytes of a file, as a base64 prefix — enough to check magic bytes. */
export async function readFileHeadBase64(uri: string): Promise<string> {
  const base64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  return base64;
}

export function isPdfBytes(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF
}

export function isDocxBytes(bytes: Uint8Array): boolean {
  // DOCX/XLSX/PPTX are ZIP archives: PK\x03\x04
  return bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/**
 * Validate an output file on disk: it must exist, be non-empty, and start
 * with the expected magic bytes. Throws WRITE_FAILED otherwise — callers
 * must never report success without this check.
 */
export async function validateOutputFile(
  uri: string,
  kind: 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'txt' | 'png' | 'jpg',
): Promise<number> {
  const info = await FileSystem.getInfoAsync(uri, { size: true });
  if (!info.exists || typeof info.size !== 'number' || info.size === 0) {
    throw new ConversionError(
      'WRITE_FAILED',
      'Conversion produced an empty or missing output file.',
      'Please try the conversion again.',
    );
  }
  if (kind === 'txt') return info.size;
  const head = base64ToUint8Array(await readFileHeadBase64(uri));
  const ok =
    kind === 'pdf'
      ? isPdfBytes(head)
      : kind === 'png'
        ? head.length > 4 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47
        : kind === 'jpg'
          ? head.length > 2 && head[0] === 0xff && head[1] === 0xd8
          : isDocxBytes(head); // docx / xlsx / pptx are all ZIP-based
  if (!ok) {
    throw new ConversionError(
      'WRITE_FAILED',
      `Conversion produced an invalid ${kind.toUpperCase()} file.`,
      'Please try the conversion again.',
    );
  }
  return info.size;
}

/** Unique output name inside the output dir (appends -2, -3 … when needed). */
export async function uniqueOutputName(baseName: string, ext: string): Promise<string> {
  const dir = await ensureOutputDir();
  const cleanExt = ext.startsWith('.') ? ext : `.${ext}`;
  let candidate = `${baseName}${cleanExt}`;
  let n = 2;
  while (true) {
    const info = await FileSystem.getInfoAsync(`${dir}${candidate}`);
    if (!info.exists) return candidate;
    candidate = `${baseName}-${n}${cleanExt}`;
    n += 1;
  }
}

/* ------------------------------------------------------------------ */
/* Minimal ZIP writer (STORE, no compression)                          */
/*                                                                     */
/* Used to build a real .xlsx without pulling in a spreadsheet         */
/* library: an .xlsx is a ZIP of XML parts. Entries are stored         */
/* uncompressed, which every spreadsheet app accepts.                  */
/* ------------------------------------------------------------------ */

let crcTable: Uint32Array | undefined;

function crc32(data: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = crcTable[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date: Date): { time: number; date: number } {
  const time =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((Math.floor(date.getSeconds() / 2)) & 0x1f);
  const dosDate =
    (((date.getFullYear() - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0xf) << 5) |
    (date.getDate() & 0x1f);
  return { time, date: dosDate };
}

export interface ZipEntry {
  path: string;
  data: Uint8Array;
}

/** Build a valid ZIP archive (STORE entries) from in-memory parts. */
export function createZipStore(entries: ZipEntry[]): Uint8Array {
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const now = dosDateTime(new Date());

  const push = (arr: Uint8Array[], bytes: Uint8Array) => arr.push(bytes);
  const u16 = (v: number) => new Uint8Array([v & 0xff, (v >> 8) & 0xff]);
  const u32 = (v: number) =>
    new Uint8Array([v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >> 24) & 0xff]);

  for (const entry of entries) {
    const name = new TextEncoder().encode(entry.path);
    const crc = crc32(entry.data);
    const header = concatBytes([
      u32(0x04034b50), // local file header signature
      u16(20), // version needed
      u16(0x0800), // flags: UTF-8 file names
      u16(0), // method: STORE
      u16(now.time),
      u16(now.date),
      u32(crc),
      u32(entry.data.length),
      u32(entry.data.length),
      u16(name.length),
      u16(0), // extra length
      name,
      entry.data,
    ]);
    push(chunks, header);

    const centralHeader = concatBytes([
      u32(0x02014b50), // central directory signature
      u16(20), // version made by
      u16(20), // version needed
      u16(0x0800),
      u16(0),
      u16(now.time),
      u16(now.date),
      u32(crc),
      u32(entry.data.length),
      u32(entry.data.length),
      u16(name.length),
      u16(0),
      u16(0), // comment length
      u16(0), // disk number
      u16(0), // internal attrs
      u32(0), // external attrs
      u32(offset),
      name,
    ]);
    push(central, centralHeader);
    offset += header.length;
  }

  const centralDir = concatBytes(central);
  const end = concatBytes([
    u32(0x06054b50), // end of central directory
    u16(0),
    u16(0),
    u16(entries.length),
    u16(entries.length),
    u32(centralDir.length),
    u32(offset),
    u16(0),
  ]);
  return concatBytes([...chunks, centralDir, end]);
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
