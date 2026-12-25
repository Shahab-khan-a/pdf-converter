import { base64ToUint8Array } from './pdfIo';

export interface DocxImageMedia {
  data: Uint8Array;
  width: number;
  height: number;
  type: 'png' | 'jpg';
}

// Precomputed CRC-32 table for PNG chunks.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let s1 = 1;
  let s2 = 0;
  for (let i = 0; i < bytes.length; i++) {
    s1 = (s1 + bytes[i]) % 65521;
    s2 = (s2 + s1) % 65521;
  }
  return ((s2 << 16) | s1) >>> 0;
}

function writeU32BE(buf: Uint8Array, offset: number, value: number): void {
  buf[offset] = (value >>> 24) & 0xff;
  buf[offset + 1] = (value >>> 16) & 0xff;
  buf[offset + 2] = (value >>> 8) & 0xff;
  buf[offset + 3] = value & 0xff;
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  writeU32BE(out, 0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crcInput = out.subarray(4, 8 + data.length);
  writeU32BE(out, 8 + data.length, crc32(crcInput));
  return out;
}

/**
 * Pure-TS PNG encoder (RGBA -> valid PNG bytes using uncompressed zlib stored blocks).
 * Works identically on Web, React Native (Android/iOS), and Node without a <canvas>.
 */
export function encodeRgbaToPng(
  rgba: Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type 0 (None)
    raw.set(rgba.subarray(y * stride, y * stride + stride), rowStart + 1);
  }

  // Wrap raw scanlines in zlib stored DEFLATE blocks (max 65535 bytes per block).
  const MAX_BLOCK = 65535;
  const blockCount = Math.max(1, Math.ceil(raw.length / MAX_BLOCK));
  const zlib = new Uint8Array(2 + raw.length + blockCount * 5 + 4);
  zlib[0] = 0x78; // CMF: deflate, 32K window
  zlib[1] = 0x01; // FLG: no dict, fastest
  let zOff = 2;
  let rOff = 0;
  for (let b = 0; b < blockCount; b++) {
    const len = Math.min(MAX_BLOCK, raw.length - rOff);
    const isFinal = b === blockCount - 1 ? 1 : 0;
    zlib[zOff++] = isFinal;
    zlib[zOff++] = len & 0xff;
    zlib[zOff++] = (len >>> 8) & 0xff;
    const nlen = ~len & 0xffff;
    zlib[zOff++] = nlen & 0xff;
    zlib[zOff++] = (nlen >>> 8) & 0xff;
    zlib.set(raw.subarray(rOff, rOff + len), zOff);
    zOff += len;
    rOff += len;
  }
  writeU32BE(zlib, zOff, adler32(raw));

  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, width);
  writeU32BE(ihdr, 4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const cIhdr = makePngChunk('IHDR', ihdr);
  const cIdat = makePngChunk('IDAT', zlib);
  const cIend = makePngChunk('IEND', new Uint8Array(0));

  const png = new Uint8Array(sig.length + cIhdr.length + cIdat.length + cIend.length);
  let pos = 0;
  for (const part of [sig, cIhdr, cIdat, cIend]) {
    png.set(part, pos);
    pos += part.length;
  }
  return png;
}

/** Expand pdfjs image data (1bpp grayscale, 24bpp RGB, 8bpp grayscale, or 32bpp RGBA) to RGBA. */
export function expandPdfPixelsToRgba(
  src: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  kind?: number,
): Uint8ClampedArray | null {
  const pixelCount = width * height;
  if (pixelCount <= 0) return null;

  const rgba = new Uint8ClampedArray(pixelCount * 4);
  if (kind === 3 || src.length === pixelCount * 4) {
    rgba.set(src.subarray(0, pixelCount * 4));
    return rgba;
  }
  if (kind === 2 || src.length === pixelCount * 3) {
    for (let i = 0, j = 0; i < pixelCount; i++, j += 3) {
      const o = i * 4;
      rgba[o] = src[j];
      rgba[o + 1] = src[j + 1];
      rgba[o + 2] = src[j + 2];
      rgba[o + 3] = 255;
    }
    return rgba;
  }
  if (src.length === pixelCount) {
    for (let i = 0; i < pixelCount; i++) {
      const v = src[i];
      const o = i * 4;
      rgba[o] = v;
      rgba[o + 1] = v;
      rgba[o + 2] = v;
      rgba[o + 3] = 255;
    }
    return rgba;
  }
  if (kind === 1 || src.length === Math.ceil(width / 8) * height) {
    const rowBytes = Math.ceil(width / 8);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const byte = src[y * rowBytes + (x >> 3)];
        const bit = (byte >> (7 - (x & 7))) & 1;
        const v = bit ? 255 : 0;
        const o = (y * width + x) * 4;
        rgba[o] = v;
        rgba[o + 1] = v;
        rgba[o + 2] = v;
        rgba[o + 3] = 255;
      }
    }
    return rgba;
  }
  return null;
}

function canvasToPngBytes(canvas: HTMLCanvasElement): Uint8Array | null {
  try {
    const dataUrl = canvas.toDataURL('image/png');
    const comma = dataUrl.indexOf(',');
    if (comma < 0) return null;
    return base64ToUint8Array(dataUrl.slice(comma + 1));
  } catch {
    return null;
  }
}

/**
 * Detect CSS box-shadow blurs, rounded-corner alpha masks, and solid black/white
 * stencil masks emitted by Chrome/Figma PDF exports so they are not embedded as
 * giant black-and-white rectangles in the output Word document.
 */
export function isLikelyMaskOrShadowRgba(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
): boolean {
  const total = width * height;
  if (total <= 0) return true;
  const step = Math.max(1, Math.floor(total / 2500));
  let sampled = 0;
  let transparent = 0;
  let extremeBW = 0;
  let colorful = 0;

  for (let i = 0; i < total; i += step) {
    const o = i * 4;
    const r = rgba[o];
    const g = rgba[o + 1];
    const b = rgba[o + 2];
    const a = rgba[o + 3];
    sampled++;
    if (a < 35) {
      transparent++;
      continue;
    }
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    if (max - min > 22) {
      colorful++;
    }
    if ((r < 24 && g < 24 && b < 24) || (r > 238 && g > 238 && b > 238)) {
      extremeBW++;
    }
  }

  if (sampled === 0) return true;
  // Faint drop-shadow / alpha-only overlay.
  if (transparent / sampled > 0.72 && colorful / sampled < 0.03) {
    return true;
  }
  // Achromatic solid black/white mask (rounded-rect clip / shadow box).
  if (colorful / sampled < 0.02 && (extremeBW + transparent) / sampled > 0.88) {
    return true;
  }
  return false;
}

/**
 * Convert a pdfjs image object (`PDFImage` with `bitmap` or `data` pixels, or
 * pre-encoded JPEG/PNG bytes) into valid PNG/JPG bytes for `docx` `ImageRun`.
 */
export function pdfImageToDocxMedia(img: unknown): DocxImageMedia | null {
  if (!img || typeof img !== 'object') return null;
  const candidate = img as {
    data?: Uint8Array | Uint8ClampedArray;
    bitmap?: { width?: number; height?: number };
    width?: number;
    height?: number;
    kind?: number;
  };

  // Skip 1-bit stencil / clip masks.
  if (candidate.kind === 1) return null;

  // 1. Pre-encoded JPEG or PNG bytes.
  if (candidate.data && candidate.data.length > 100) {
    const b0 = candidate.data[0];
    const b1 = candidate.data[1];
    const b2 = candidate.data[2];
    const b3 = candidate.data[3];
    if (b0 === 0xff && b1 === 0xd8 && b2 === 0xff) {
      return {
        data: new Uint8Array(candidate.data),
        width: candidate.width ?? 0,
        height: candidate.height ?? 0,
        type: 'jpg',
      };
    }
    if (b0 === 0x89 && b1 === 0x50 && b2 === 0x4e && b3 === 0x47) {
      return {
        data: new Uint8Array(candidate.data),
        width: candidate.width ?? 0,
        height: candidate.height ?? 0,
        type: 'png',
      };
    }
  }

  const width = Math.round(candidate.width || candidate.bitmap?.width || 0);
  const height = Math.round(candidate.height || candidate.bitmap?.height || 0);
  if (width <= 0 || height <= 0) return null;

  // 2. Web ImageBitmap (used by modern Chrome in pdfjs-dist).
  if (
    candidate.bitmap &&
    typeof document !== 'undefined' &&
    typeof document.createElement === 'function'
  ) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(candidate.bitmap as unknown as CanvasImageSource, 0, 0);
      try {
        const pixels = ctx.getImageData(0, 0, width, height).data;
        if (isLikelyMaskOrShadowRgba(pixels, width, height)) return null;
      } catch {
        // Ignore security/readback failures and still export.
      }
      const png = canvasToPngBytes(canvas);
      if (png) return { data: png, width, height, type: 'png' };
    }
  }

  // 3. Raw pixel buffer from pdfjs (RGB 24bpp, RGBA 32bpp, Grayscale 8bpp).
  if (candidate.data && candidate.data.length > 0) {
    // Skip single-channel grayscale buffers (typically PDF SMask / box-shadow blurs).
    if (candidate.data.length === width * height && candidate.kind !== 2 && candidate.kind !== 3) {
      return null;
    }
    const rgba = expandPdfPixelsToRgba(candidate.data, width, height, candidate.kind);
    if (!rgba) return null;
    if (isLikelyMaskOrShadowRgba(rgba, width, height)) return null;

    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const imgData = new ImageData(new Uint8ClampedArray(rgba), width, height);
        ctx.putImageData(imgData, 0, 0);
        const png = canvasToPngBytes(canvas);
        if (png) return { data: png, width, height, type: 'png' };
      }
    }

    const png = encodeRgbaToPng(new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength), width, height);
    return { data: png, width, height, type: 'png' };
  }

  return null;
}
