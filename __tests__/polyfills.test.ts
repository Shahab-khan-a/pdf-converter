import {
  PolyfillReadableStream,
  polyfillStructuredClone,
  PolyfillTextDecoder,
  PolyfillTextEncoder,
} from '../src/polyfills';

describe('Hermes polyfills', () => {
  it('deep-clones nested objects, TypedArrays, Maps, Sets, Dates and cyclic refs', () => {
    const bytes = new Uint8Array([1, 2, 3, 4, 5]).subarray(1, 4); // offset view [2,3,4]
    const original: Record<string, unknown> = {
      num: 42,
      date: new Date('2026-01-01T00:00:00.000Z'),
      re: /abc/gi,
      bytes,
      map: new Map([['k', { v: 1 }]]),
      set: new Set([1, 2]),
      arr: [1, { nested: true }],
    };
    original.self = original;

    const cloned = polyfillStructuredClone(original, { transfer: [] });
    expect(cloned).not.toBe(original);
    expect(cloned.self).toBe(cloned);
    expect(Array.from(cloned.bytes as Uint8Array)).toEqual([2, 3, 4]);
    expect(cloned.bytes).not.toBe(bytes);
    (cloned.bytes as Uint8Array)[0] = 99;
    expect(bytes[0]).toBe(2);
    expect((cloned.date as Date).toISOString()).toBe('2026-01-01T00:00:00.000Z');
    expect((cloned.re as RegExp).flags).toBe('gi');
    expect((cloned.map as Map<string, { v: number }>).get('k')?.v).toBe(1);
    expect((cloned.set as Set<number>).has(2)).toBe(true);
  });

  it('encodes and decodes UTF-8 round-trip including multi-byte and fatal mode', () => {
    const enc = new PolyfillTextEncoder();
    const dec = new PolyfillTextDecoder('utf-8', { fatal: true });
    const sample = 'Hello PDF — اردو 🚀';
    const bytes = enc.encode(sample);
    expect(dec.decode(bytes)).toBe(sample);
    expect(() => dec.decode(new Uint8Array([0xff, 0xfe]))).toThrow(TypeError);
  });

  it('decodes UTF-16BE, UTF-16LE and latin1 for pdfjs-dist', () => {
    expect(new PolyfillTextDecoder('utf-16be').decode(new Uint8Array([0x00, 0x41, 0x00, 0x42]))).toBe('AB');
    expect(new PolyfillTextDecoder('utf-16le').decode(new Uint8Array([0x41, 0x00, 0x42, 0x00]))).toBe('AB');
    expect(new PolyfillTextDecoder('latin1').decode(new Uint8Array([0x48, 0x69]))).toBe('Hi');
  });

  it('streams chunks, handles async pull and closes cleanly with PolyfillReadableStream', async () => {
    const chunks = ['a', 'b', 'c'];
    let idx = 0;
    const stream = new PolyfillReadableStream<string>(
      {
        start(controller) {
          controller.enqueue(chunks[idx++]);
        },
        pull(controller) {
          if (idx < chunks.length) {
            controller.enqueue(chunks[idx++]);
          } else {
            controller.close();
          }
        },
      },
      { highWaterMark: 2, size: () => 1 },
    );

    const reader = stream.getReader();
    const collected: string[] = [];
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      collected.push(value);
    }
    expect(collected).toEqual(['a', 'b', 'c']);
  });
});
