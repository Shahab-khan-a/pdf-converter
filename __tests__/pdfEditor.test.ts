const mockMemFiles = new Map<string, string>();

jest.mock('expo-file-system', () => ({
  documentDirectory: 'file:///mock-docs/',
  EncodingType: { Base64: 'base64', UTF8: 'utf8' },
  getInfoAsync: jest.fn(async (uri: string) => {
    const base64 = mockMemFiles.get(uri);
    if (!base64) return { exists: false };
    return {
      exists: true,
      isDirectory: false,
      size: Buffer.from(base64, 'base64').length,
    };
  }),
  makeDirectoryAsync: jest.fn(async () => undefined),
  readAsStringAsync: jest.fn(async (uri: string) => {
    const data = mockMemFiles.get(uri);
    if (!data) throw new Error(`Missing mock file: ${uri}`);
    return data;
  }),
  writeAsStringAsync: jest.fn(async (uri: string, content: string) => {
    mockMemFiles.set(uri, content);
  }),
}));

jest.mock('pdfjs-dist', () => ({ getDocument: jest.fn(), OPS: {}, GlobalWorkerOptions: {} }));

import { PDFDocument } from 'pdf-lib';
import { applyPdfEdits, parseHexColor } from '../src/services/pdfEditor';

describe('pdfEditor', () => {
  beforeEach(() => {
    mockMemFiles.clear();
  });

  it('parses valid hex colors and falls back on invalid input', () => {
    const red = parseHexColor('#FF0000');
    expect(red).toEqual({ type: 'RGB', red: 1, green: 0, blue: 0 });
    const fallback = parseHexColor('not-a-color');
    expect(fallback.type).toBe('RGB');
  });

  it('rejects saving when no edits are provided', async () => {
    await expect(applyPdfEdits('file:///mock-docs/in.pdf', 'in.pdf', [])).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it('draws text, highlight, and freehand strokes onto a real PDF and validates output', async () => {
    const src = await PDFDocument.create();
    src.addPage([600, 800]);
    const srcBytes = await src.save();
    mockMemFiles.set('file:///mock-docs/sample.pdf', Buffer.from(srcBytes).toString('base64'));

    const res = await applyPdfEdits('file:///mock-docs/sample.pdf', 'sample.pdf', [
      {
        id: 'h1',
        kind: 'highlight',
        page: 1,
        x: 0.1,
        y: 0.2,
        width: 0.3,
        height: 0.05,
        color: '#FACC15',
      },
      {
        id: 't1',
        kind: 'text',
        page: 1,
        x: 0.15,
        y: 0.25,
        text: 'Approved\nSigned',
        width: 0.4,
        backgroundColor: '#FFFFFF',
        coverWidth: 0.3,
        coverHeight: 0.04,
        fontSize: 16,
        color: '#144A9C',
        bold: true,
      },
      {
        id: 'd1',
        kind: 'draw',
        page: 1,
        points: [
          { x: 0.2, y: 0.7 },
          { x: 0.4, y: 0.75 },
          { x: 0.5, y: 0.72 },
        ],
        color: '#111827',
        strokeWidth: 3,
      },
    ]);

    expect(res.fileName).toBe('sample_edited.pdf');
    expect(res.pageCount).toBe(1);
    expect(res.fileSize).toBeGreaterThan(srcBytes.length);

    const outBase64 = mockMemFiles.get(res.uri);
    expect(outBase64).toBeDefined();
    const outDoc = await PDFDocument.load(Buffer.from(outBase64!, 'base64'));
    expect(outDoc.getPageCount()).toBe(1);
  });
});
