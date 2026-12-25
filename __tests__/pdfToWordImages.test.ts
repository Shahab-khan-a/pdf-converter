jest.mock('expo-file-system', () => ({}));

import { Document, ImageRun, Packer, Paragraph } from 'docx';
import {
  encodeRgbaToPng,
  expandPdfPixelsToRgba,
  pdfImageToDocxMedia,
} from '../src/services/imageEncode';

describe('pdfToWord image encoding', () => {
  it('encodes RGBA pixels into a valid PNG with IHDR, IDAT, and IEND', () => {
    const rgba = new Uint8Array([
      255, 0, 0, 255,
      0, 255, 0, 255,
      0, 0, 255, 255,
      255, 255, 255, 255,
    ]);
    const png = encodeRgbaToPng(rgba, 2, 2);
    expect(Array.from(png.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ascii = Buffer.from(png).toString('latin1');
    expect(ascii).toContain('IHDR');
    expect(ascii).toContain('IDAT');
    expect(ascii).toContain('IEND');
  });

  it('converts pdfjs 24bpp RGB pixel objects to PNG media embeddable in docx', async () => {
    const rgb = new Uint8ClampedArray(8 * 8 * 3);
    for (let i = 0; i < 8 * 8; i++) {
      rgb[i * 3] = 20;
      rgb[i * 3 + 1] = 74;
      rgb[i * 3 + 2] = 156;
    }
    const media = pdfImageToDocxMedia({
      width: 8,
      height: 8,
      kind: 2,
      data: rgb,
    });
    expect(media).not.toBeNull();
    expect(media!.type).toBe('png');
    expect(media!.width).toBe(8);
    expect(media!.height).toBe(8);
    expect(Array.from(media!.data.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);

    const doc = new Document({
      sections: [
        {
          children: [
            new Paragraph({
              children: [
                new ImageRun({
                  data: media!.data,
                  transformation: { width: 100, height: 100 },
                  type: media!.type,
                } as any),
              ],
            }),
          ],
        },
      ],
    });
    const b64 = await Packer.toBase64String(doc);
    const zipText = Buffer.from(b64, 'base64').toString('latin1');
    expect(zipText).toContain('word/media/');
  });

  it('preserves pre-encoded JPEG streams as jpg and expands 1bpp bitmasks', () => {
    const fakeJpg = new Uint8Array(150);
    fakeJpg[0] = 0xff;
    fakeJpg[1] = 0xd8;
    fakeJpg[2] = 0xff;
    const jpgMedia = pdfImageToDocxMedia({ width: 10, height: 10, data: fakeJpg });
    expect(jpgMedia?.type).toBe('jpg');

    const mask = new Uint8Array([0b10101010, 0b01010101]);
    const rgba = expandPdfPixelsToRgba(mask, 8, 2, 1);
    expect(rgba).not.toBeNull();
    expect(rgba![0]).toBe(255);
    expect(rgba![4]).toBe(0);

    // 1bpp masks and black/white rounded-rect masks should be skipped for docx embedding.
    expect(pdfImageToDocxMedia({ width: 8, height: 2, kind: 1, data: mask })).toBeNull();
    const bwMask = new Uint8ClampedArray(10 * 10 * 4);
    for (let i = 0; i < 100; i++) {
      const v = i < 30 ? 0 : 255;
      bwMask[i * 4] = v;
      bwMask[i * 4 + 1] = v;
      bwMask[i * 4 + 2] = v;
      bwMask[i * 4 + 3] = 255;
    }
    expect(pdfImageToDocxMedia({ width: 10, height: 10, kind: 3, data: bwMask })).toBeNull();
  });
});
