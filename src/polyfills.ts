/**
 * polyfills.ts — install missing Web globals required by pdfjs-dist, docx,
 * pdf-lib, and fflate when running on React Native Hermes (Android / iOS).
 *
 * Every polyfill only installs when the global is missing (or lacks required
 * options such as TextDecoder `{ fatal: true }`), so Web and Node keep their
 * native implementations untouched.
 */

const g = globalThis as Record<string, unknown>;

/* ------------------------------------------------------------------ */
/* 1. structuredClone (missing in Hermes — crashes pdfjs getDocument)  */
/* ------------------------------------------------------------------ */

function cloneValue<T>(value: T, seen: WeakMap<object, unknown>): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  const obj = value as unknown as object;
  if (seen.has(obj)) {
    return seen.get(obj) as T;
  }

  if (obj instanceof Date) {
    return new Date(obj.getTime()) as unknown as T;
  }
  if (obj instanceof RegExp) {
    return new RegExp(obj.source, obj.flags) as unknown as T;
  }
  if (obj instanceof ArrayBuffer) {
    const copy = obj.slice(0);
    seen.set(obj, copy);
    return copy as unknown as T;
  }
  if (ArrayBuffer.isView(obj)) {
    const view = obj as ArrayBufferView;
    const bufferCopy = view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength);
    if (view instanceof DataView) {
      const dv = new DataView(bufferCopy);
      seen.set(obj, dv);
      return dv as unknown as T;
    }
    const Ctor = (view as unknown as { constructor: new (buf: ArrayBuffer) => ArrayBufferView }).constructor;
    if (typeof Ctor === 'function') {
      const cloned = new Ctor(bufferCopy);
      seen.set(obj, cloned);
      return cloned as unknown as T;
    }
    const u8 = new Uint8Array(bufferCopy);
    seen.set(obj, u8);
    return u8 as unknown as T;
  }
  if (Array.isArray(obj)) {
    const out: unknown[] = new Array(obj.length);
    seen.set(obj, out);
    for (let i = 0; i < obj.length; i++) {
      if (i in obj) {
        out[i] = cloneValue(obj[i], seen);
      }
    }
    return out as unknown as T;
  }
  if (obj instanceof Map) {
    const out = new Map<unknown, unknown>();
    seen.set(obj, out);
    obj.forEach((v, k) => {
      out.set(cloneValue(k, seen), cloneValue(v, seen));
    });
    return out as unknown as T;
  }
  if (obj instanceof Set) {
    const out = new Set<unknown>();
    seen.set(obj, out);
    obj.forEach((v) => {
      out.add(cloneValue(v, seen));
    });
    return out as unknown as T;
  }

  const out: Record<string, unknown> = {};
  seen.set(obj, out);
  const keys = Object.keys(obj as Record<string, unknown>);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    out[k] = cloneValue((obj as Record<string, unknown>)[k], seen);
  }
  return out as unknown as T;
}

export function polyfillStructuredClone<T>(value: T, _options?: { transfer?: unknown[] } | null): T {
  return cloneValue(value, new WeakMap<object, unknown>());
}

if (typeof g.structuredClone !== 'function') {
  g.structuredClone = polyfillStructuredClone;
}

/* ------------------------------------------------------------------ */
/* 2. atob / btoa                                                      */
/* ------------------------------------------------------------------ */

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

if (typeof g.btoa !== 'function') {
  g.btoa = (input: string): string => {
    const str = String(input);
    let out = '';
    for (let i = 0; i < str.length; i += 3) {
      const a = str.charCodeAt(i);
      const b = i + 1 < str.length ? str.charCodeAt(i + 1) : NaN;
      const c = i + 2 < str.length ? str.charCodeAt(i + 2) : NaN;
      const n = (a << 16) | ((Number.isNaN(b) ? 0 : b) << 8) | (Number.isNaN(c) ? 0 : c);
      out += B64_CHARS[(n >>> 18) & 63];
      out += B64_CHARS[(n >>> 12) & 63];
      out += Number.isNaN(b) ? '=' : B64_CHARS[(n >>> 6) & 63];
      out += Number.isNaN(c) ? '=' : B64_CHARS[n & 63];
    }
    return out;
  };
}

if (typeof g.atob !== 'function') {
  g.atob = (input: string): string => {
    const str = String(input).replace(/[\t\n\f\r ]+/g, '').replace(/=+$/, '');
    let out = '';
    let bc = 0;
    let bs = 0;
    for (let i = 0; i < str.length; i++) {
      const idx = B64_CHARS.indexOf(str.charAt(i));
      if (idx === -1) continue;
      bs = bc % 4 ? bs * 64 + idx : idx;
      if (bc++ % 4) {
        out += String.fromCharCode(255 & (bs >> ((-2 * bc) & 6)));
      }
    }
    return out;
  };
}

/* ------------------------------------------------------------------ */
/* 3. TextEncoder / TextDecoder (Hermes may omit or lack fatal/utf-16) */
/* ------------------------------------------------------------------ */

export class PolyfillTextEncoder {
  readonly encoding = 'utf-8';

  encode(input = ''): Uint8Array {
    const str = String(input);
    const bytes: number[] = [];
    for (let i = 0; i < str.length; i++) {
      let cp = str.charCodeAt(i);
      if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < str.length) {
        const next = str.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          cp = ((cp - 0xd800) << 10) + (next - 0xdc00) + 0x10000;
          i += 1;
        }
      }
      if (cp <= 0x7f) {
        bytes.push(cp);
      } else if (cp <= 0x7ff) {
        bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
      } else if (cp <= 0xffff) {
        bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
      } else {
        bytes.push(
          0xf0 | (cp >> 18),
          0x80 | ((cp >> 12) & 0x3f),
          0x80 | ((cp >> 6) & 0x3f),
          0x80 | (cp & 0x3f),
        );
      }
    }
    return new Uint8Array(bytes);
  }
}

export class PolyfillTextDecoder {
  readonly encoding: string;
  readonly fatal: boolean;

  constructor(label = 'utf-8', options?: { fatal?: boolean }) {
    this.encoding = String(label || 'utf-8').toLowerCase().trim();
    this.fatal = Boolean(options?.fatal);
  }

  decode(input?: ArrayBuffer | ArrayBufferView): string {
    if (!input) return '';
    const bytes = ArrayBuffer.isView(input)
      ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
      : new Uint8Array(input);

    if (this.encoding === 'utf-16be' || this.encoding === 'utf-16le') {
      const be = this.encoding === 'utf-16be';
      let out = '';
      for (let i = 0; i + 1 < bytes.length; i += 2) {
        const code = be ? (bytes[i] << 8) | bytes[i + 1] : bytes[i] | (bytes[i + 1] << 8);
        out += String.fromCharCode(code);
      }
      return out;
    }

    if (
      this.encoding === 'latin1' ||
      this.encoding === 'iso-8859-1' ||
      this.encoding === 'windows-1252' ||
      this.encoding === 'ascii'
    ) {
      let out = '';
      for (let i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
      return out;
    }

    // UTF-8 decode
    let out = '';
    let i = 0;
    // Skip UTF-8 BOM if present
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      i = 3;
    }
    while (i < bytes.length) {
      const b0 = bytes[i++];
      if (b0 <= 0x7f) {
        out += String.fromCharCode(b0);
      } else if ((b0 & 0xe0) === 0xc0) {
        if (i >= bytes.length) {
          if (this.fatal) throw new TypeError('Invalid UTF-8 sequence');
          out += '\uFFFD';
          break;
        }
        const b1 = bytes[i++];
        if ((b1 & 0xc0) !== 0x80) {
          if (this.fatal) throw new TypeError('Invalid UTF-8 continuation byte');
          out += '\uFFFD';
          i -= 1;
          continue;
        }
        out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
      } else if ((b0 & 0xf0) === 0xe0) {
        if (i + 1 >= bytes.length) {
          if (this.fatal) throw new TypeError('Invalid UTF-8 sequence');
          out += '\uFFFD';
          break;
        }
        const b1 = bytes[i++];
        const b2 = bytes[i++];
        if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80) {
          if (this.fatal) throw new TypeError('Invalid UTF-8 continuation byte');
          out += '\uFFFD';
          continue;
        }
        out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
      } else if ((b0 & 0xf8) === 0xf0) {
        if (i + 2 >= bytes.length) {
          if (this.fatal) throw new TypeError('Invalid UTF-8 sequence');
          out += '\uFFFD';
          break;
        }
        const b1 = bytes[i++];
        const b2 = bytes[i++];
        const b3 = bytes[i++];
        if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80) {
          if (this.fatal) throw new TypeError('Invalid UTF-8 continuation byte');
          out += '\uFFFD';
          continue;
        }
        const cp =
          ((b0 & 0x07) << 18) |
          ((b1 & 0x3f) << 12) |
          ((b2 & 0x3f) << 6) |
          (b3 & 0x3f);
        out += String.fromCodePoint(cp);
      } else if (this.fatal) {
        throw new TypeError('Invalid UTF-8 lead byte');
      } else {
        out += '\uFFFD';
      }
    }
    return out;
  }
}

if (typeof g.TextEncoder !== 'function') {
  g.TextEncoder = PolyfillTextEncoder;
}

let needsTextDecoder = typeof g.TextDecoder !== 'function';
if (!needsTextDecoder) {
  try {
    const NativeTD = g.TextDecoder as new (label?: string, opts?: { fatal?: boolean }) => {
      decode: (b?: Uint8Array) => string;
    };
    const test = new NativeTD('utf-8', { fatal: true });
    test.decode(new Uint8Array([0x41]));
  } catch {
    needsTextDecoder = true;
  }
}
if (needsTextDecoder) {
  g.TextDecoder = PolyfillTextDecoder;
}

/* ------------------------------------------------------------------ */
/* 4. ReadableStream (missing in Hermes — needed by pdfjs streams)     */
/* ------------------------------------------------------------------ */

interface StreamQueueStrategy<T> {
  highWaterMark?: number;
  size?: (chunk: T) => number;
}

interface StreamController<T> {
  readonly desiredSize: number | null;
  enqueue: (chunk: T) => void;
  close: () => void;
  error: (reason?: unknown) => void;
}

interface StreamUnderlyingSource<T> {
  start?: (controller: StreamController<T>) => unknown;
  pull?: (controller: StreamController<T>) => unknown;
  cancel?: (reason?: unknown) => unknown;
}

type ReadResult<T> = { value: T; done: false } | { value: undefined; done: true };

export class PolyfillReadableStream<T = unknown> {
  private _locked = false;

  private _state: 'readable' | 'closed' | 'errored' = 'readable';
  private _storedError: unknown;
  private _queue: Array<{ value: T; size: number }> = [];
  private _totalSize = 0;
  private _pendingReads: Array<{
    resolve: (res: ReadResult<T>) => void;
    reject: (err: unknown) => void;
  }> = [];
  private _started = false;
  private _pulling = false;
  private _pullAgain = false;
  private _highWaterMark: number;
  private _sizeFn: (chunk: T) => number;
  private _source: StreamUnderlyingSource<T>;
  private _controller: StreamController<T>;
  private _closedResolve!: () => void;
  private _closedReject!: (err: unknown) => void;
  private _closedPromise: Promise<void>;
  private _closedSettled = false;

  constructor(source: StreamUnderlyingSource<T> = {}, strategy: StreamQueueStrategy<T> = {}) {
    this._source = source ?? {};
    const hwm = strategy?.highWaterMark;
    this._highWaterMark = typeof hwm === 'number' && Number.isFinite(hwm) ? Math.max(0, hwm) : 1;
    this._sizeFn = typeof strategy?.size === 'function' ? strategy.size : () => 1;

    this._closedPromise = new Promise<void>((resolve, reject) => {
      this._closedResolve = resolve;
      this._closedReject = reject;
    });
    // Avoid unhandled rejection if nobody awaits reader.closed.
    this._closedPromise.catch(() => undefined);

    this._controller = {
      get desiredSize(): number | null {
        return self._getDesiredSize();
      },
      enqueue: (chunk: T) => this._enqueue(chunk),
      close: () => this._close(),
      error: (reason?: unknown) => this._error(reason),
    };
    const self = this;

    // Match WHATWG spec: call start() synchronously so pdf.js registers streamControllers immediately.
    try {
      const startResult = this._source.start?.(this._controller);
      Promise.resolve(startResult).then(
        () => {
          this._started = true;
          this._pullIfNeeded();
        },
        (err) => {
          this._error(err);
        },
      );
    } catch (err) {
      this._error(err);
    }
  }

  get locked(): boolean {
    return this._locked;
  }

  private _getDesiredSize(): number | null {
    if (this._state === 'errored') return null;
    if (this._state === 'closed') return 0;
    return this._highWaterMark - this._totalSize;
  }

  private _enqueue(chunk: T): void {
    if (this._state !== 'readable') return;
    if (this._pendingReads.length > 0) {
      const waiter = this._pendingReads.shift()!;
      waiter.resolve({ value: chunk, done: false });
      return;
    }
    let chunkSize = 1;
    try {
      const computed = this._sizeFn(chunk);
      if (typeof computed === 'number' && Number.isFinite(computed) && computed >= 0) {
        chunkSize = computed;
      }
    } catch (err) {
      this._error(err);
      return;
    }
    this._queue.push({ value: chunk, size: chunkSize });
    this._totalSize += chunkSize;
  }

  private _close(): void {
    if (this._state !== 'readable') return;
    this._state = 'closed';
    while (this._pendingReads.length > 0) {
      const waiter = this._pendingReads.shift()!;
      waiter.resolve({ value: undefined, done: true });
    }
    if (!this._closedSettled) {
      this._closedSettled = true;
      this._closedResolve();
    }
  }

  private _error(reason?: unknown): void {
    if (this._state !== 'readable') return;
    this._state = 'errored';
    this._storedError = reason;
    this._queue = [];
    this._totalSize = 0;
    while (this._pendingReads.length > 0) {
      const waiter = this._pendingReads.shift()!;
      waiter.reject(reason);
    }
    if (!this._closedSettled) {
      this._closedSettled = true;
      this._closedReject(reason);
    }
  }

  private _shouldPull(): boolean {
    if (!this._started || this._state !== 'readable' || typeof this._source.pull !== 'function') {
      return false;
    }
    if (this._pendingReads.length > 0) return true;
    const desired = this._getDesiredSize();
    return desired !== null && desired > 0;
  }

  private _pullIfNeeded(): void {
    if (!this._shouldPull()) return;
    if (this._pulling) {
      this._pullAgain = true;
      return;
    }
    this._pulling = true;
    this._pullAgain = false;
    let pullResult: unknown;
    try {
      pullResult = this._source.pull?.(this._controller);
    } catch (err) {
      this._pulling = false;
      this._error(err);
      return;
    }
    Promise.resolve(pullResult).then(
      () => {
        this._pulling = false;
        if (this._pullAgain && this._pendingReads.length > 0) {
          this._pullIfNeeded();
        }
      },
      (err) => {
        this._pulling = false;
        this._error(err);
      },
    );
  }

  async cancel(reason?: unknown): Promise<void> {
    if (this._state === 'closed') return;
    if (this._state === 'errored') throw this._storedError;
    this._state = 'closed';
    this._queue = [];
    this._totalSize = 0;
    while (this._pendingReads.length > 0) {
      const waiter = this._pendingReads.shift()!;
      waiter.resolve({ value: undefined, done: true });
    }
    if (!this._closedSettled) {
      this._closedSettled = true;
      this._closedResolve();
    }
    await this._source.cancel?.(reason);
  }

  getReader() {
    if (this._locked) {
      throw new TypeError('ReadableStream is already locked to a reader');
    }
    this._locked = true;
    return {
      closed: this._closedPromise,
      read: (): Promise<ReadResult<T>> => {
        if (this._queue.length > 0) {
          const entry = this._queue.shift()!;
          this._totalSize = Math.max(0, this._totalSize - entry.size);
          this._pullIfNeeded();
          return Promise.resolve({ value: entry.value, done: false });
        }
        if (this._state === 'closed') {
          return Promise.resolve({ value: undefined, done: true });
        }
        if (this._state === 'errored') {
          return Promise.reject(this._storedError);
        }
        return new Promise<ReadResult<T>>((resolve, reject) => {
          this._pendingReads.push({ resolve, reject });
          this._pullIfNeeded();
        });
      },
      cancel: (reason?: unknown): Promise<void> => this.cancel(reason),
      releaseLock: (): void => {
        this._locked = false;
      },
    };
  }
}

if (typeof g.ReadableStream !== 'function') {
  g.ReadableStream = PolyfillReadableStream;
}

/* ------------------------------------------------------------------ */
/* 5. crypto.getRandomValues (via expo-crypto on Hermes)               */
/* ------------------------------------------------------------------ */

const existingCrypto = g.crypto as { getRandomValues?: (arr: ArrayBufferView) => ArrayBufferView } | undefined;
if (!existingCrypto || typeof existingCrypto.getRandomValues !== 'function') {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const ExpoCrypto = require('expo-crypto') as {
      getRandomValues?: <T extends ArrayBufferView>(array: T) => T;
    };
    if (typeof ExpoCrypto?.getRandomValues === 'function') {
      const target = existingCrypto ?? {};
      target.getRandomValues = (arr: ArrayBufferView) => ExpoCrypto.getRandomValues!(arr);
      g.crypto = target;
    }
  } catch {
    // Fallback pseudo-random only if expo-crypto is unavailable in test envs.
  }
}
