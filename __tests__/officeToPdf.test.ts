jest.mock('expo-file-system', () => ({}));

import { unzipSync, strFromU8 } from 'fflate';
import { PDFDocument } from 'pdf-lib';
import { createZipStore, isPdfBytes, isDocxBytes } from '../src/services/pdfIo';
import {
  buildPptxBytes,
  convertDocxBytesToPdfBytes,
  convertPptxBytesToPdfBytes,
  detectOfficeKind,
} from '../src/services/officeToPdf';
import { ConversionError } from '../src/services/errors';

const te = new TextEncoder();

function makeMinimalDocx(): Uint8Array {
  const styles =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    `<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style>` +
    `</w:styles>`;

  const doc =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    `<w:body>` +
    `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Network Assignment — Title</w:t></w:r></w:p>` +
    `<w:p><w:r><w:t>Smart quotes: “hello” ‘world’ … • →</w:t></w:r>` +
    `<w:r><w:rPr><w:b/><w:i/></w:rPr><w:t> Bold Italic</w:t></w:r></w:p>` +
    `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>First bullet item</w:t></w:r></w:p>` +
    `<w:tbl><w:tblGrid><w:gridCol w:w="4000"/><w:gridCol w:w="4000"/></w:tblGrid>` +
    `<w:tr><w:tc><w:tcPr><w:shd w:fill="E5E7EB"/></w:tcPr><w:p><w:r><w:t>Header A</w:t></w:r></w:p></w:tc>` +
    `<w:tc><w:tcPr><w:shd w:fill="E5E7EB"/></w:tcPr><w:p><w:r><w:t>Header B</w:t></w:r></w:p></w:tc></w:tr>` +
    `<w:tr><w:tc><w:p><w:r><w:t>Val 1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Val 2</w:t></w:r></w:p></w:tc></w:tr>` +
    `</w:tbl>` +
    `<w:p><w:r><w:br w:type="page"/></w:r></w:p>` +
    `<w:p><w:r><w:t>Page 2 content</w:t></w:r></w:p>` +
    `<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080"/></w:sectPr>` +
    `</w:body></w:document>`;

  return createZipStore([
    { path: 'word/styles.xml', data: te.encode(styles) },
    { path: 'word/document.xml', data: te.encode(doc) },
  ]);
}

function makeMinimalPptx(): Uint8Array {
  const pres =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"/></p:sldIdLst>` +
    `<p:sldSz cx="9144000" cy="5143500" type="screen16x9"/>` +
    `</p:presentation>`;

  const presRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId2" Type="slide" Target="slides/slide1.xml"/>` +
    `<Relationship Id="rId3" Type="slide" Target="slides/slide2.xml"/>` +
    `</Relationships>`;

  const makeSlide = (title: string, body: string) =>
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" ` +
    `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
    `<p:cSld><p:spTree>` +
    `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="457200" y="365760"/><a:ext cx="8229600" cy="1000000"/></a:xfrm></p:spPr>` +
    `<p:txBody><a:p><a:r><a:rPr sz="3200" b="1"/><a:t>${title}</a:t></a:r></a:p></p:txBody></p:sp>` +
    `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Body"/></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="457200" y="1600000"/><a:ext cx="8229600" cy="2500000"/></a:xfrm></p:spPr>` +
    `<p:txBody><a:p><a:pPr><a:buChar char="•"/></a:pPr><a:r><a:t>${body}</a:t></a:r></a:p></p:txBody></p:sp>` +
    `</p:spTree></p:cSld></p:sld>`;

  return createZipStore([
    { path: 'ppt/presentation.xml', data: te.encode(pres) },
    { path: 'ppt/_rels/presentation.xml.rels', data: te.encode(presRels) },
    { path: 'ppt/slides/slide1.xml', data: te.encode(makeSlide('Slide One', 'Point A')) },
    { path: 'ppt/slides/slide2.xml', data: te.encode(makeSlide('Slide Two', 'Point B')) },
  ]);
}

describe('officeToPdf', () => {
  it('detects docx, pptx and legacy OLE2 files accurately', () => {
    expect(detectOfficeKind(makeMinimalDocx(), 'file.bin')).toBe('docx');
    expect(detectOfficeKind(makeMinimalPptx(), 'file.bin')).toBe('pptx');
    const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    expect(detectOfficeKind(ole, 'old.doc')).toBe('legacy-doc');
    expect(detectOfficeKind(ole, 'old.ppt')).toBe('legacy-ppt');
  });

  it('converts a real .docx with headings, lists, table, unicode and page break to a 2-page PDF', async () => {
    const docx = makeMinimalDocx();
    const pdfBytes = await convertDocxBytesToPdfBytes(docx);
    expect(isPdfBytes(pdfBytes)).toBe(true);
    const loaded = await PDFDocument.load(pdfBytes);
    expect(loaded.getPageCount()).toBe(2);
    expect(loaded.getPage(0).getWidth()).toBeCloseTo(612, 0);
  });

  it('rejects legacy binary .doc files cleanly with UNSUPPORTED', async () => {
    const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    await expect(convertDocxBytesToPdfBytes(ole)).rejects.toThrow(ConversionError);
  });

  it('converts a real 2-slide .pptx to a 2-page landscape PDF', async () => {
    const pptx = makeMinimalPptx();
    const pdfBytes = await convertPptxBytesToPdfBytes(pptx);
    expect(isPdfBytes(pdfBytes)).toBe(true);
    const loaded = await PDFDocument.load(pdfBytes);
    expect(loaded.getPageCount()).toBe(2);
    expect(loaded.getPage(0).getWidth()).toBeCloseTo(720, 0);
    expect(loaded.getPage(0).getHeight()).toBeCloseTo(405, 0);
  });

  it('builds a valid OpenXML .pptx archive containing slide XML and text boxes', () => {
    const pptxBytes = buildPptxBytes([
      {
        widthPt: 720,
        heightPt: 405,
        textBoxes: [{ text: 'Hello & <World>', xPt: 36, yPt: 36, wPt: 300, hPt: 40, fontSizePt: 18 }],
      },
    ]);
    expect(isDocxBytes(pptxBytes)).toBe(true); // PK\x03\x04 ZIP header
    const files = unzipSync(pptxBytes);
    expect(files['[Content_Types].xml']).toBeDefined();
    expect(files['ppt/presentation.xml']).toBeDefined();
    expect(files['ppt/slides/slide1.xml']).toBeDefined();
    expect(strFromU8(files['ppt/slides/slide1.xml'])).toContain('Hello &amp; &lt;World&gt;');
  });
});
