/**
 * Unit tests for the app's real, pure helpers — no fakes, no mocks of the
 * logic under test.
 *
 * Modules under test (all exist in src/):
 *   src/utils/format.ts        formatBytes, sanitizeFileName, truncateName,
 *                              formatDuration
 *   src/services/pdfToWord.ts  parsePageSelection  ("1-3,5" / "all" -> Set)
 *   src/services/pdfIo.ts      isPdfBytes, isDocxBytes, createZipStore,
 *                              base64ToUint8Array, uint8ArrayToBase64
 *   src/services/errors.ts     ConversionError, isConversionError,
 *                              isRecoverable, RECOVERABLE_CODES
 *
 * Deliberately, NO test here asserts that a conversion "succeeds" without
 * a real backend response and a validated .docx. Fake-success tests are
 * forbidden (see TESTING.md).
 *
 * Honest limits of what is tested here:
 * - `isDocxBytes` is a PK-header sniff only. A truncated file that still
 *   starts with PK\\x03\\x04 passes it — the full check (valid ZIP +
 *   word/document.xml) lives in the backend's `validate_docx` and in
 *   `validateOutputFile`. The test below asserts the sniff's real
 *   behaviour, including that limitation, instead of pretending it is a
 *   full validation.
 * - `parsePageSelection` clamps range ends to the document (e.g. "5-9"
 *   in a 6-page PDF selects pages 5-6) but rejects a single page beyond
 *   the end. Both behaviours are asserted as they are.
 * - `formatBytes` returns "0 B" for negative / NaN / infinite input
 *   rather than throwing — asserted as implemented.
 */

// pdfIo / pdfToWord import expo-file-system; the pure functions tested
// here never touch it, so stub the native module out of the test run.
jest.mock('expo-file-system', () => ({}));
// pdfjs-dist v4 ships ESM (.mjs, import.meta) which Jest cannot parse;
// parsePageSelection (the only pdfToWord export tested here) never calls
// pdfjs, so stub the module out of the test run.
jest.mock('pdfjs-dist', () => ({ getDocument: jest.fn(), OPS: {}, GlobalWorkerOptions: {} }));

import {
  formatBytes,
  formatDuration,
  sanitizeFileName,
  truncateName,
} from '../src/utils/format';
import { parsePageSelection } from '../src/services/pdfToWord';
import {
  base64ToUint8Array,
  createZipStore,
  isDocxBytes,
  isPdfBytes,
  uint8ArrayToBase64,
} from '../src/services/pdfIo';
import {
  ConversionError,
  isConversionError,
  isRecoverable,
  type ConversionErrorCode,
} from '../src/services/errors';

// ---------------------------------------------------------------------------
// formatBytes — src/utils/format.ts (real behaviour, incl. "1.0 KB")
// ---------------------------------------------------------------------------

describe('formatBytes', () => {
  it('formats bytes, KB, MB and GB (one decimal, e.g. "1.0 KB")', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB');
    expect(formatBytes(2.5 * 1024 * 1024)).toBe('2.5 MB');
    expect(formatBytes(3 * 1024 * 1024 * 1024)).toBe('3.0 GB');
  });

  it('returns "0 B" for negative, NaN and infinite input instead of crashing', () => {
    expect(formatBytes(-1)).toBe('0 B');
    expect(formatBytes(Number.NaN)).toBe('0 B');
    expect(formatBytes(Number.POSITIVE_INFINITY)).toBe('0 B');
  });
});

describe('formatDuration / truncateName / sanitizeFileName', () => {
  it('formats mm:ss and guards bad input', () => {
    expect(formatDuration(90)).toBe('1:30');
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(-5)).toBe('0:00');
  });

  it('truncates long names but keeps the extension visible', () => {
    const name = truncateName('very-long-document-name.pdf', 24);
    expect(name.length).toBeLessThanOrEqual(24);
    expect(name.endsWith('.pdf')).toBe(true);
    expect(truncateName('short.pdf')).toBe('short.pdf');
  });

  it('strips characters illegal in file names and falls back when empty', () => {
    expect(sanitizeFileName('my/report: v2.pdf')).toBe('my_report_ v2.pdf');
    expect(sanitizeFileName('')).toBe('document');
    expect(sanitizeFileName('notes...')).toBe('notes');
  });
});

// ---------------------------------------------------------------------------
// parsePageSelection — src/services/pdfToWord.ts (1-based Set<number>)
// ---------------------------------------------------------------------------

describe('parsePageSelection', () => {
  it('returns all pages for "all", empty and undefined specs', () => {
    expect(parsePageSelection('all', 3)).toEqual(new Set([1, 2, 3]));
    expect(parsePageSelection('', 3)).toEqual(new Set([1, 2, 3]));
    expect(parsePageSelection(undefined, 2)).toEqual(new Set([1, 2]));
  });

  it('parses single pages and ranges into a sorted 1-based set', () => {
    expect(parsePageSelection('1-3,5', 6)).toEqual(new Set([1, 2, 3, 5]));
    expect(parsePageSelection('5', 6)).toEqual(new Set([5]));
    expect(parsePageSelection('2,2,1', 3)).toEqual(new Set([1, 2])); // deduped
    expect(parsePageSelection(' 1 - 2 ', 3)).toEqual(new Set([1, 2])); // whitespace ok
  });

  it('clamps a range end to the last page instead of failing', () => {
    expect(parsePageSelection('5-9', 6)).toEqual(new Set([5, 6]));
    expect(parsePageSelection('0-3', 6)).toEqual(new Set([1, 2, 3]));
  });

  it('throws ConversionError INVALID_INPUT on bad selections', () => {
    const bad = ['7', '3-1', '0', 'abc', '1-', ','];
    for (const spec of bad) {
      try {
        parsePageSelection(spec, 6);
        throw new Error(`expected parsePageSelection(${JSON.stringify(spec)}) to throw`);
      } catch (err) {
        expect(err).toBeInstanceOf(ConversionError);
        expect((err as ConversionError).code).toBe('INVALID_INPUT');
      }
    }
  });

  it('names the missing page in the error message', () => {
    try {
      parsePageSelection('7', 6);
      throw new Error('expected throw');
    } catch (err) {
      expect((err as ConversionError).message).toMatch(/Page 7 does not exist/);
    }
  });
});

// ---------------------------------------------------------------------------
// Magic-byte checks + real ZIP writer — src/services/pdfIo.ts
// ---------------------------------------------------------------------------

describe('isPdfBytes / isDocxBytes', () => {
  const pdf = new TextEncoder().encode('%PDF-1.7\n%âãÏÓ\n');
  const text = new TextEncoder().encode('hello world, this is text');

  it('recognises a PDF by its %PDF header and rejects text', () => {
    expect(isPdfBytes(pdf)).toBe(true);
    expect(isPdfBytes(text)).toBe(false);
    expect(isPdfBytes(new Uint8Array(0))).toBe(false);
  });

  it('recognises a real .docx built by createZipStore (PK header)', () => {
    const docx = createZipStore([
      { path: '[Content_Types].xml', data: new TextEncoder().encode('<Types/>') },
      {
        path: 'word/document.xml',
        data: new TextEncoder().encode('<w:document><w:body><w:p>Hello</w:p></w:body></w:document>'),
      },
    ]);
    expect(isDocxBytes(docx)).toBe(true);
    // The archive is a structurally real ZIP: central directory + EOCD present.
    // Expo's TextDecoder polyfill does not support 'latin1' in Jest; Buffer does.
    const asText = Buffer.from(docx).toString('latin1');
    expect(asText).toContain('PK\x01\x02');
    expect(asText).toContain('PK\x05\x06');
    expect(isPdfBytes(docx)).toBe(false);
  });

  it('rejects PDF bytes and plain text as docx', () => {
    expect(isDocxBytes(pdf)).toBe(false);
    expect(isDocxBytes(text)).toBe(false);
    expect(isDocxBytes(new Uint8Array(0))).toBe(false);
  });

  it('DOCUMENTED LIMIT: a truncated file with an intact PK header passes the sniff', () => {
    // isDocxBytes checks the first 4 bytes only. Full validation
    // (ZIP integrity + word/document.xml) is the backend's validate_docx
    // and the app's validateOutputFile — not this helper.
    const docx = createZipStore([
      { path: 'word/document.xml', data: new TextEncoder().encode('<w:document/>') },
    ]);
    expect(isDocxBytes(docx.slice(0, 10))).toBe(true);
  });
});

describe('base64 round-trip (chunked helpers)', () => {
  it('uint8ArrayToBase64 -> base64ToUint8Array preserves multi-KB data', () => {
    const original = new Uint8Array(100_000);
    for (let i = 0; i < original.length; i++) original[i] = i % 256;
    const roundTripped = base64ToUint8Array(uint8ArrayToBase64(original));
    expect(roundTripped).toEqual(original);
  });
});

// ---------------------------------------------------------------------------
// Errors — src/services/errors.ts (incl. the duplicate-job code)
// ---------------------------------------------------------------------------

describe('ConversionError', () => {
  it('carries code, message and guidance, and is an Error', () => {
    const err = new ConversionError(
      'PASSWORD_PROTECTED',
      'This PDF is password-protected.',
      'Unlock it first, then convert.',
    );
    expect(err).toBeInstanceOf(Error);
    expect(err.code).toBe('PASSWORD_PROTECTED');
    expect(err.message).toBe('This PDF is password-protected.');
    expect(err.guidance).toBe('Unlock it first, then convert.');
    expect(isConversionError(err)).toBe(true);
    expect(isConversionError(err, 'PASSWORD_PROTECTED')).toBe(true);
    expect(isConversionError(err, 'NETWORK_ERROR')).toBe(false);
    expect(isConversionError(new Error('plain'))).toBe(false);
  });

  it('every app error code is a distinct, non-empty string', () => {
    const codes: ConversionErrorCode[] = [
      'CORRUPT_PDF',
      'PASSWORD_PROTECTED',
      'UNSUPPORTED',
      'UNSUPPORTED_WITH_GUIDANCE',
      'TOO_LARGE',
      'NO_TEXT_OCR_NEEDED',
      'WRITE_FAILED',
      'RENDER_UNAVAILABLE',
      'NETWORK_ERROR',
      'CANCELLED',
      'INVALID_INPUT',
      'DUPLICATE_JOB',
      'CONSENT_REQUIRED',
      'BACKEND_UNAVAILABLE',
    ];
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) {
      expect(typeof code).toBe('string');
      expect(code.length).toBeGreaterThan(0);
    }
  });

  it('only transient failures are recoverable (retryable)', () => {
    const recoverable: ConversionErrorCode[] = [
      'WRITE_FAILED',
      'NETWORK_ERROR',
      'BACKEND_UNAVAILABLE',
    ];
    const notRecoverable: ConversionErrorCode[] = [
      'CORRUPT_PDF',
      'PASSWORD_PROTECTED',
      'TOO_LARGE',
      'INVALID_INPUT',
      'CANCELLED',
      // A duplicate job must never auto-retry: it is already running.
      'DUPLICATE_JOB',
      'NO_TEXT_OCR_NEEDED',
    ];
    for (const code of recoverable) {
      expect(isRecoverable(new ConversionError(code, 'x'))).toBe(true);
    }
    for (const code of notRecoverable) {
      expect(isRecoverable(new ConversionError(code, 'x'))).toBe(false);
    }
  });
});
