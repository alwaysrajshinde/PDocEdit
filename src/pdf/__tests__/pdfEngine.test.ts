import { PDFDocument, PDFName, PDFString, StandardFonts, rgb } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { comparePdfDocuments, formatComparisonReportMarkdown } from '../comparisonEngine';
import {
  encodeTextForExistingFont,
  parseToUnicodeCMap,
  type PdfFontResource,
} from '../fontEncoding';
import { inspectPdfMetadataAndStructure, parseXmpPacket } from '../metadataInspector';
import {
  createPdfFromImages,
  exportPdfDocument,
  extractPdfPages,
  mergePdfDocuments,
  parsePdfDocument,
} from '../pdfEngine';
import { extractSmartFields } from '../smartFields';
import { editorReducer, initialEditorState } from '../../state/editorReducer';

async function createSamplePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle('Quarterly Report');
  doc.setAuthor('Jane Doe');

  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const helvBold = await doc.embedFont(StandardFonts.HelveticaBold);

  // Page 1: Title, table border, and data cells
  const p1 = doc.addPage([612, 792]);
  p1.drawText('Invoice #1042', { x: 50, y: 720, size: 20, font: helvBold, color: rgb(0, 0, 0) });
  p1.drawRectangle({ x: 50, y: 600, width: 500, height: 80, borderColor: rgb(0, 0, 0), borderWidth: 1 });
  p1.drawText('Subtotal: $250.00', { x: 60, y: 650, size: 12, font: helv, color: rgb(0.1, 0.1, 0.1) });
  p1.drawText('Footer Confidential', { x: 50, y: 40, size: 10, font: helv, color: rgb(0.4, 0.4, 0.4) });

  // Page 2
  const p2 = doc.addPage([612, 792]);
  p2.drawText('Second Page Summary', { x: 50, y: 720, size: 16, font: helvBold });

  return new Uint8Array(await doc.save());
}

describe('PDF Content-Stream Engine & Editor', () => {
  it('parses existing text runs, metadata, and page dimensions', async () => {
    const bytes = await createSamplePdf();
    const parsed = await parsePdfDocument(bytes);

    expect(parsed.pageCount).toBe(2);
    expect(parsed.metadata.title).toBe('Quarterly Report');
    expect(parsed.metadata.author).toBe('Jane Doe');
    expect(parsed.pages[0].info.width).toBe(612);
    expect(parsed.pages[0].info.height).toBe(792);

    const texts = parsed.pages[0].textRuns.map((r) => r.text);
    expect(texts).toContain('Invoice #1042');
    expect(texts).toContain('Subtotal: $250.00');
    expect(texts).toContain('Footer Confidential');
  });

  it('genuinely modifies existing text in the PDF content stream and preserves surrounding content', async () => {
    const bytes = await createSamplePdf();
    const parsed = await parsePdfDocument(bytes);
    const subtotalRun = parsed.pages[0].textRuns.find((r) => r.text.includes('Subtotal'));
    const footerRun = parsed.pages[0].textRuns.find((r) => r.text.includes('Footer'));
    expect(subtotalRun).toBeDefined();
    expect(footerRun).toBeDefined();

    const patches = new Map([[0, new Map([[subtotalRun!.opIndex, { text: 'Subtotal: $999.00', fontSize: 14, color: { r: 0.8, g: 0.1, b: 0.1 } }]])]]);

    const { bytes: exportedBytes } = await exportPdfDocument({
      originalBytes: bytes,
      pageOrder: [0, 1],
      pageRotations: new Map(),
      textPatches: patches,
      removedImageOps: new Map(),
      addedTexts: [],
      addedImages: [],
      annotations: [],
    });

    const reParsed = await parsePdfDocument(exportedBytes);
    const reTexts = reParsed.pages[0].textRuns.map((r) => r.text);

    expect(reTexts).toContain('Subtotal: $999.00');
    expect(reTexts).not.toContain('Subtotal: $250.00');
    expect(reTexts).toContain('Invoice #1042');
    expect(reTexts).toContain('Footer Confidential');

    const updatedRun = reParsed.pages[0].textRuns.find((r) => r.text === 'Subtotal: $999.00');
    expect(updatedRun?.fontSize).toBe(14);
    expect(updatedRun?.color.r).toBeCloseTo(0.8, 1);

    // Ensure footer stayed at its exact original coordinates
    const reFooter = reParsed.pages[0].textRuns.find((r) => r.text === 'Footer Confidential');
    expect(reFooter?.x).toBeCloseTo(footerRun!.x, 1);
    expect(reFooter?.y).toBeCloseTo(footerRun!.y, 1);
    expect(reParsed.metadata.title).toBe('Quarterly Report');
  });

  it('genuinely deletes text from the exported PDF content stream', async () => {
    const bytes = await createSamplePdf();
    const parsed = await parsePdfDocument(bytes);
    const footerRun = parsed.pages[0].textRuns.find((r) => r.text.includes('Footer'));
    expect(footerRun).toBeDefined();

    const patches = new Map([[0, new Map([[footerRun!.opIndex, { deleted: true }]])]]);
    const { bytes: exported } = await exportPdfDocument({
      originalBytes: bytes,
      pageOrder: [0, 1],
      pageRotations: new Map(),
      textPatches: patches,
      removedImageOps: new Map(),
      addedTexts: [],
      addedImages: [],
      annotations: [],
    });

    const reParsed = await parsePdfDocument(exported);
    const texts = reParsed.pages[0].textRuns.map((r) => r.text);
    expect(texts).not.toContain('Footer Confidential');
    expect(texts).toContain('Invoice #1042');
  });

  it('supports page rotation, reordering, extraction, and merging', async () => {
    const bytes = await createSamplePdf();
    const { bytes: rotatedReordered } = await exportPdfDocument({
      originalBytes: bytes,
      pageOrder: [1, 0],
      pageRotations: new Map([[1, 90]]),
      textPatches: new Map(),
      removedImageOps: new Map(),
      addedTexts: [],
      addedImages: [],
      annotations: [],
    });

    const reParsed = await parsePdfDocument(rotatedReordered);
    expect(reParsed.pageCount).toBe(2);
    expect(reParsed.pages[0].info.rotation).toBe(90);
    expect(reParsed.pages[0].textRuns[0].text).toBe('Second Page Summary');

    const extracted = await extractPdfPages(bytes, [1]);
    const extractedParsed = await parsePdfDocument(extracted);
    expect(extractedParsed.pageCount).toBe(1);
    expect(extractedParsed.pages[0].textRuns[0].text).toBe('Second Page Summary');

    const merged = await mergePdfDocuments([bytes, extracted]);
    const mergedParsed = await parsePdfDocument(merged);
    expect(mergedParsed.pageCount).toBe(3);
  });

  it('parses ToUnicode CMap for Type0/CID fonts', () => {
    const cmap = `
      begincodespacerange
      <0000> <FFFF>
      endcodespacerange
      beginbfchar
      <0003> <0041>
      <0004> <0042>
      endbfchar
      beginbfrange
      <0010> <0012> <0030>
      endbfrange
    `;
    const { toUnicode, fromUnicode, bytesPerChar } = parseToUnicodeCMap(cmap);
    expect(bytesPerChar).toBe(2);
    expect(toUnicode.get(0x0003)).toBe('A');
    expect(toUnicode.get(0x0010)).toBe('0');
    expect(toUnicode.get(0x0012)).toBe('2');
    expect(fromUnicode.get('B')).toBe(0x0004);
  });

  it('detects digital signatures in AcroForm fields', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([400, 400]);
    const sigField = doc.context.obj({
      FT: PDFName.of('Sig'),
      T: 'Signature1',
    });
    const sigRef = doc.context.register(sigField);
    const acroForm = doc.context.obj({
      Fields: [sigRef],
    });
    doc.catalog.set(PDFName.of('AcroForm'), acroForm);

    const bytes = new Uint8Array(await doc.save());
    const parsed = await parsePdfDocument(bytes);
    expect(parsed.security.hasDigitalSignatures).toBe(true);
    expect(parsed.security.signatureCount).toBe(1);
  });

  it('supports undo/redo and wipes memory on CLOSE_DOCUMENT', async () => {
    const bytes = await createSamplePdf();
    const parsed = await parsePdfDocument(bytes);
    const inspection = await inspectPdfMetadataAndStructure(bytes);

    let state = editorReducer(initialEditorState, {
      type: 'LOAD_DOCUMENT',
      fileName: 'test.pdf',
      bytes,
      parsedDoc: parsed,
      inspection,
      outline: [],
    });
    expect(state.isDirty).toBe(false);

    state = editorReducer(state, {
      type: 'PATCH_TEXT_RUN',
      origPageIndex: 0,
      opIndex: parsed.pages[0].textRuns[0].opIndex,
      patch: { text: 'Updated Title' },
    });
    expect(state.isDirty).toBe(true);
    expect(state.undoStack.length).toBe(1);

    state = editorReducer(state, { type: 'UNDO' });
    expect(state.isDirty).toBe(false);
    expect(state.redoStack.length).toBe(1);

    state = editorReducer(state, { type: 'REDO' });
    expect(state.isDirty).toBe(true);

    state = editorReducer(state, {
      type: 'REVERT_TEXT_RUN',
      origPageIndex: 0,
      opIndex: parsed.pages[0].textRuns[0].opIndex,
    });
    expect(state.isDirty).toBe(false);
    expect(state.textPatches[0]).toBeUndefined();

    const bufRef = state.originalBytes!;
    state = editorReducer(state, { type: 'CLOSE_DOCUMENT' });
    expect(state.originalBytes).toBeNull();
    expect(bufRef.every((b) => b === 0)).toBe(true);
  });

  it('inspects metadata, XMP consistency, internal structure, and preserves catalog on export', async () => {
    const doc = await PDFDocument.create();
    doc.setTitle('Audit Report');
    doc.setAuthor('Alice');
    doc.catalog.set(PDFName.of('Lang'), PDFString.of('en-US'));
    const helv = await doc.embedFont(StandardFonts.Helvetica);
    const p1 = doc.addPage([612, 792]);
    p1.drawText('Original Line', { x: 50, y: 700, size: 12, font: helv });
    const p2 = doc.addPage([612, 792]);
    p2.drawText('Untouched Page 2', { x: 50, y: 700, size: 12, font: helv });

    const origBytes = new Uint8Array(await doc.save());
    const origMeta = await inspectPdfMetadataAndStructure(origBytes);
    expect(origMeta.standard.title).toBe('Audit Report');
    expect(origMeta.standard.language).toBe('en-US');
    expect(origMeta.piiWarnings.some((w) => w.includes('Alice'))).toBe(true);
    expect(origMeta.structure.catalogKeys).toContain('Lang');

    // Parse XMP packet with intentional mismatch
    const xmp = parseXmpPacket(
      '<x:xmpmeta><rdf:RDF><rdf:Description><dc:title><rdf:Alt><rdf:li>Different Title</rdf:li></rdf:Alt></dc:title><xmpMM:DocumentID>uuid:123</xmpMM:DocumentID></rdf:Description></rdf:RDF></x:xmpmeta>',
      origMeta.standard,
    );
    expect(xmp.present).toBe(true);
    expect(xmp.documentId).toBe('uuid:123');
    expect(xmp.consistencyIssues.length).toBe(1);

    // Edit page 1 text & title, keep page 2 untouched
    const origParsed = await parsePdfDocument(origBytes);
    const patches = new Map([[0, new Map([[origParsed.pages[0].textRuns[0].opIndex, { text: 'Edited Line' }]])]]);
    const { bytes: exportedBytes } = await exportPdfDocument({
      originalBytes: origBytes,
      pageOrder: [0, 1],
      pageRotations: new Map(),
      textPatches: patches,
      removedImageOps: new Map(),
      addedTexts: [],
      addedImages: [],
      annotations: [],
      metadataEdits: { title: 'Audit Report v2' },
      updateModDate: true,
    });

    const report = await comparePdfDocuments(origBytes, exportedBytes);
    expect(report.preservedCatalogKeys).toContain('Lang');
    expect(report.unchangedPages).toEqual([2]);
    expect(report.pageDiffs[0].modifiedRuns).toEqual([
      { before: 'Original Line', after: 'Edited Line' },
    ]);
    const titleDiff = report.metadataDiff.find((m) => m.field === 'Title');
    expect(titleDiff?.status).toBe('modified');
    expect(titleDiff?.exported).toBe('Audit Report v2');

    const md = formatComparisonReportMarkdown(report);
    expect(md).toContain('PDF Integrity & Comparison Report');
    expect(md).toContain('Unchanged Pages: 2');
  });

  it('extracts and edits text inside Form XObjects and moves text runs accurately', async () => {
    const doc = await PDFDocument.create();
    const helv = await doc.embedFont(StandardFonts.Helvetica);

    // Create a Form XObject containing text (common in Chrome/Canva/LaTeX PDFs)
    const formStream = doc.context.flateStream('BT /F1 14 Tf 10 20 Td (Form XObject Text) Tj ET');
    formStream.dict.set(PDFName.of('Type'), PDFName.of('XObject'));
    formStream.dict.set(PDFName.of('Subtype'), PDFName.of('Form'));
    formStream.dict.set(PDFName.of('BBox'), doc.context.obj([0, 0, 300, 100]));
    formStream.dict.set(
      PDFName.of('Resources'),
      doc.context.obj({ Font: { F1: helv.ref } }),
    );
    const formRef = doc.context.register(formStream);

    const page = doc.addPage([612, 792]);
    const pageRes = page.node.Resources()!;
    pageRes.set(PDFName.of('XObject'), doc.context.obj({ Fm1: formRef }));
    const contentStream = doc.context.flateStream('q 1 0 0 1 50 600 cm /Fm1 Do Q');
    page.node.set(PDFName.of('Contents'), doc.context.register(contentStream));

    const bytes = new Uint8Array(await doc.save());
    const parsed = await parsePdfDocument(bytes);
    expect(parsed.pages[0].textRuns.length).toBe(1);
    const run = parsed.pages[0].textRuns[0];
    expect(run.text).toBe('Form XObject Text');
    expect(run.formXObjectName).toBe('Fm1');
    expect(run.x).toBeCloseTo(60, 1);
    expect(run.y).toBeCloseTo(620, 1);

    // Edit text and move by (+25, -15)
    const patches = new Map([[0, new Map([[run.opIndex, { text: 'Updated Form Text', dx: 25, dy: -15 }]])]]);
    const { bytes: exported } = await exportPdfDocument({
      originalBytes: bytes,
      pageOrder: [0],
      pageRotations: new Map(),
      textPatches: patches,
      removedImageOps: new Map(),
      addedTexts: [],
      addedImages: [],
      annotations: [],
    });

    const reParsed = await parsePdfDocument(exported);
    expect(reParsed.pages[0].textRuns[0].text).toBe('Updated Form Text');
    expect(reParsed.pages[0].textRuns[0].x).toBeCloseTo(85, 1);
    expect(reParsed.pages[0].textRuns[0].y).toBeCloseTo(605, 1);
  });

  it('groups split Tj fragments on the same baseline while keeping distant columns separate', async () => {
    const doc = await PDFDocument.create();
    const helv = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([612, 792]);
    const pageRes = page.node.Resources()!;
    pageRes.set(PDFName.of('Font'), doc.context.obj({ F1: helv.ref }));

    // Emit "Hello", "World", "2026" as separate Tj operators on y=700, plus a distant column at x=350
    const stream = doc.context.flateStream(
      'BT /F1 12 Tf 50 700 Td (Hello) Tj 32 0 Td (World) Tj 36 0 Td (2026) Tj 240 0 Td (Column2) Tj ET',
    );
    page.node.set(PDFName.of('Contents'), doc.context.register(stream));

    const bytes = new Uint8Array(await doc.save());
    const parsed = await parsePdfDocument(bytes);

    expect(parsed.pages[0].textRuns.length).toBe(2);
    expect(parsed.pages[0].textRuns[0].text).toBe('Hello World 2026');
    expect(parsed.pages[0].textRuns[0].groupedOpIndices?.length).toBe(3);
    expect(parsed.pages[0].textRuns[1].text).toBe('Column2');

    // Edit the grouped phrase and export
    const leadOp = parsed.pages[0].textRuns[0].opIndex;
    const patches = new Map([[0, new Map([[leadOp, { text: 'Updated Phrase' }]])]]);
    const { bytes: exported } = await exportPdfDocument({
      originalBytes: bytes,
      pageOrder: [0],
      pageRotations: new Map(),
      textPatches: patches,
      removedImageOps: new Map(),
      addedTexts: [],
      addedImages: [],
      annotations: [],
    });

    const reParsed = await parsePdfDocument(exported);
    const texts = reParsed.pages[0].textRuns.map((r) => r.text);
    expect(texts).toContain('Updated Phrase');
    expect(texts).toContain('Column2');
    expect(texts.join(' ')).not.toContain('World');
    expect(texts.join(' ')).not.toContain('2026');
  });

  it('extracts Smart Fields (dates, emails, phones, amounts) and scrubs personal metadata on export', async () => {
    const doc = await PDFDocument.create();
    doc.setTitle('Offer Letter');
    doc.setAuthor('HR Confidential');
    doc.setCreator('Word 2026');
    doc.setSubject('Private Offer');
    const helv = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([612, 792]);
    page.drawText('Joining Date: 1st December 2026', { x: 50, y: 720, size: 12, font: helv });
    page.drawText('Email ID: candidate@example.com', { x: 50, y: 700, size: 12, font: helv });
    page.drawText('Mobile No: 9623678891', { x: 50, y: 680, size: 12, font: helv });
    page.drawText('Salary: $12,500.00', { x: 50, y: 660, size: 12, font: helv });

    const bytes = new Uint8Array(await doc.save());
    const parsed = await parsePdfDocument(bytes);
    const fields = extractSmartFields(parsed, [0], {});

    expect(fields.find((f) => f.kind === 'date')?.value).toBe('1st December 2026');
    expect(fields.find((f) => f.kind === 'email')?.value).toBe('candidate@example.com');
    expect(fields.find((f) => f.kind === 'phone')?.value).toBe('9623678891');
    expect(fields.find((f) => f.kind === 'amount')?.value).toBe('$12,500.00');

    const { bytes: scrubbed } = await exportPdfDocument({
      originalBytes: bytes,
      pageOrder: [0],
      pageRotations: new Map(),
      textPatches: new Map(),
      removedImageOps: new Map(),
      addedTexts: [],
      addedImages: [],
      annotations: [],
      stripPrivacyMetadata: true,
    });

    const scrubbedMeta = await inspectPdfMetadataAndStructure(scrubbed);
    expect(scrubbedMeta.standard.author).toBeUndefined();
    expect(scrubbedMeta.standard.creator).toBeUndefined();
    expect(scrubbedMeta.standard.subject).toBeUndefined();
    expect(scrubbedMeta.xmp.present).toBe(false);
  });

  it('permanently removes underlying text inside redaction boxes and builds PDFs from images', async () => {
    const doc = await PDFDocument.create();
    const helv = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([612, 792]);
    page.drawText('Secret SSN: 123-45-6789', { x: 50, y: 700, size: 12, font: helv });
    page.drawText('Public Header', { x: 50, y: 750, size: 12, font: helv });

    const bytes = new Uint8Array(await doc.save());
    const { bytes: redacted } = await exportPdfDocument({
      originalBytes: bytes,
      pageOrder: [0],
      pageRotations: new Map(),
      textPatches: new Map(),
      removedImageOps: new Map(),
      addedTexts: [],
      addedImages: [],
      annotations: [
        {
          id: 'red-1',
          pageIndex: 0,
          kind: 'redact',
          x: 45,
          y: 695,
          width: 180,
          height: 22,
          color: { r: 0, g: 0, b: 0 },
          opacity: 1,
        },
      ],
    });

    const reParsed = await parsePdfDocument(redacted);
    const texts = reParsed.pages[0].textRuns.map((r) => r.text);
    expect(texts).not.toContain('Secret SSN: 123-45-6789');
    expect(texts).toContain('Public Header');

    // Minimal valid 1x1 PNG
    const tinyPng = Uint8Array.from([
      137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6,
      0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 11, 73, 68, 65, 84, 8, 215, 99, 96, 0, 2, 0, 0, 5, 0, 1,
      226, 38, 5, 155, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
    ]);
    const imgPdfBytes = await createPdfFromImages([{ bytes: tinyPng, mimeType: 'image/png' }]);
    const imgParsed = await parsePdfDocument(imgPdfBytes);
    expect(imgParsed.pageCount).toBe(1);
    expect(imgParsed.pages[0].info.imageCount).toBe(1);
  });

  it('preserves exact user-space fontSize when Tm has scaling and restores CMYK color', async () => {
    const doc = await PDFDocument.create();
    const helv = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([612, 792]);
    page.node.Resources()!.set(PDFName.of('Font'), doc.context.obj({ F1: helv.ref }));

    // Use 12 0 0 12 Tm with /F1 1 Tf (effective 12pt) and CMYK black (0 0 0 1 k)
    const stream = doc.context.flateStream(
      'BT /F1 1 Tf 0 0 0 1 k 12 0 0 12 50 700 Tm (Scaled Line) Tj 0 -2 Td (Next Line) Tj ET',
    );
    page.node.set(PDFName.of('Contents'), doc.context.register(stream));

    const bytes = new Uint8Array(await doc.save());
    const parsed = await parsePdfDocument(bytes);
    expect(parsed.pages[0].textRuns[0].fontSize).toBeCloseTo(12, 1);

    const patches = new Map([
      [
        0,
        new Map([
          [
            parsed.pages[0].textRuns[0].opIndex,
            { text: 'Scaled Edited', fontSize: 18, color: { r: 0.9, g: 0.1, b: 0.1 } },
          ],
        ]),
      ],
    ]);
    const { bytes: exported } = await exportPdfDocument({
      originalBytes: bytes,
      pageOrder: [0],
      pageRotations: new Map(),
      textPatches: patches,
      removedImageOps: new Map(),
      addedTexts: [],
      addedImages: [],
      annotations: [],
    });

    const reParsed = await parsePdfDocument(exported);
    expect(reParsed.pages[0].textRuns[0].text).toBe('Scaled Edited');
    expect(reParsed.pages[0].textRuns[0].fontSize).toBeCloseTo(18, 1);
    // Next line must stay 12pt and black (CMYK restored)
    expect(reParsed.pages[0].textRuns[1].fontSize).toBeCloseTo(12, 1);
    expect(reParsed.pages[0].textRuns[1].color.r).toBeCloseTo(0, 1);
  });

  it('handles REPLACE_ONE_TEXT and REPLACE_ALL_TEXT across textRuns and addedTexts safely', async () => {
    const doc = await PDFDocument.create();
    const helv = await doc.embedFont(StandardFonts.Helvetica);
    const p1 = doc.addPage([612, 792]);
    p1.drawText('Total: $12,500.00 due', { x: 50, y: 700, size: 12, font: helv });
    p1.drawText('total: $12,500.00 net', { x: 50, y: 680, size: 12, font: helv });

    const bytes = new Uint8Array(await doc.save());
    const parsed = await parsePdfDocument(bytes);
    const inspection = await inspectPdfMetadataAndStructure(bytes);

    let state = editorReducer(initialEditorState, {
      type: 'LOAD_DOCUMENT',
      fileName: 'replace-test.pdf',
      bytes,
      parsedDoc: parsed,
      inspection,
      outline: [],
    });

    state = editorReducer(state, {
      type: 'ADD_TEXT',
      item: {
        id: 'added-1',
        pageIndex: 0,
        text: 'Added $12,500.00 note',
        x: 50,
        y: 640,
        fontSize: 12,
        fontFamily: 'Helvetica',
        color: { r: 0, g: 0, b: 0 },
        alignment: 'left',
        width: 200,
      },
    });
    const undoBeforeNoOp = state.undoStack.length;

    // No-match REPLACE_ALL_TEXT must not push undo history
    state = editorReducer(state, {
      type: 'REPLACE_ALL_TEXT',
      find: 'NonExistentToken',
      replace: 'X',
      matchCase: false,
    });
    expect(state.undoStack.length).toBe(undoBeforeNoOp);

    // Single replacement on first run only
    state = editorReducer(state, {
      type: 'REPLACE_ONE_TEXT',
      target: {
        kind: 'textRun',
        origPageIndex: 0,
        opIndex: parsed.pages[0].textRuns[0].opIndex,
      },
      find: 'Total',
      replace: 'Amount',
      matchCase: true,
    });
    expect(state.textPatches[0]?.[parsed.pages[0].textRuns[0].opIndex]?.text).toBe(
      'Amount: $12,500.00 due',
    );
    expect(state.textPatches[0]?.[parsed.pages[0].textRuns[1].opIndex]).toBeUndefined();

    // Replace all with literal '$' in both search and replacement across runs + addedTexts
    state = editorReducer(state, {
      type: 'REPLACE_ALL_TEXT',
      find: '$12,500.00',
      replace: '$99,999.00',
      matchCase: false,
    });
    expect(state.textPatches[0]?.[parsed.pages[0].textRuns[0].opIndex]?.text).toBe(
      'Amount: $99,999.00 due',
    );
    expect(state.textPatches[0]?.[parsed.pages[0].textRuns[1].opIndex]?.text).toBe(
      'total: $99,999.00 net',
    );
    expect(state.addedTexts[0].text).toBe('Added $99,999.00 note');

    // Single replacement on addedText
    state = editorReducer(state, {
      type: 'REPLACE_ONE_TEXT',
      target: { kind: 'addedText', id: 'added-1' },
      find: 'note',
      replace: 'entry',
      matchCase: true,
    });
    expect(state.addedTexts[0].text).toBe('Added $99,999.00 entry');
  });

  it('rejects unembedded/unobserved glyphs on subsetted single-byte fonts so .notdef boxes never appear', () => {
    const subsetWithToUnicode: PdfFontResource = {
      key: 'F1',
      baseFont: 'ABCDEF+Arial-BoldMT',
      cleanFamily: 'Arial-BoldMT',
      subtype: 'TrueType',
      isType0: false,
      isSubsetted: true,
      bytesPerChar: 1,
      toUnicode: new Map([
        [82, 'R'],
        [97, 'a'],
        [32, ' '],
        [83, 'S'],
        [104, 'h'],
        [105, 'i'],
        [110, 'n'],
        [100, 'd'],
        [101, 'e'],
      ]),
      fromUnicode: new Map([
        ['R', 82],
        ['a', 97],
        [' ', 32],
        ['S', 83],
        ['h', 104],
        ['i', 105],
        ['n', 110],
        ['d', 100],
        ['e', 101],
      ]),
      widths: new Map(),
      defaultWidth: 500,
      hasToUnicode: true,
      observedChars: new Set(['R', 'a', ' ', 'S', 'h', 'i', 'n', 'd', 'e']),
    };

    const res1 = encodeTextForExistingFont('Raj Shinde', subsetWithToUnicode);
    expect(res1.ok).toBe(false);
    expect(res1.missingChars).toEqual(['j']);

    // Subsetted WinAnsi font without ToUnicode: 'j' was never observed in original stream
    const subsetWithoutToUnicode: PdfFontResource = {
      ...subsetWithToUnicode,
      hasToUnicode: false,
      fromUnicode: new Map(),
      toUnicode: new Map(),
    };
    const res2 = encodeTextForExistingFont('Raj Shinde', subsetWithoutToUnicode);
    expect(res2.ok).toBe(false);
    expect(res2.missingChars).toEqual(['j']);

    // Text using only observed subset glyphs remains encodable with the original font
    const res3 = encodeTextForExistingFont('Ra Shinde', subsetWithoutToUnicode);
    expect(res3.ok).toBe(true);
  });

  it('replaces a single word cleanly in multi-word text and preserves exact text on export', async () => {
    const doc = await PDFDocument.create();
    const helv = await doc.embedFont(StandardFonts.Helvetica);
    const p1 = doc.addPage([612, 792]);
    p1.drawText('Dear Nitin Sham Chorage,', { x: 50, y: 700, size: 12, font: helv });
    p1.drawText('Start date: 1st December 2026', { x: 50, y: 680, size: 12, font: helv });

    const bytes = new Uint8Array(await doc.save());
    const parsed = await parsePdfDocument(bytes);
    const inspection = await inspectPdfMetadataAndStructure(bytes);

    let state = editorReducer(initialEditorState, {
      type: 'LOAD_DOCUMENT',
      fileName: 'letter.pdf',
      bytes,
      parsedDoc: parsed,
      inspection,
      outline: [],
    });

    const targetRun = parsed.pages[0].textRuns.find((r) => r.text.includes('Sham'))!;
    expect(targetRun).toBeDefined();

    state = editorReducer(state, {
      type: 'REPLACE_ONE_TEXT',
      target: { kind: 'textRun', origPageIndex: 0, opIndex: targetRun.opIndex },
      find: 'Sham',
      replace: 'Raj',
      matchCase: false,
    });

    expect(state.textPatches[0]?.[targetRun.opIndex]?.text).toBe('Dear Nitin Raj Chorage,');

    const patchMap = new Map<number, Map<number, { text?: string }>>();
    patchMap.set(
      0,
      new Map(Object.entries(state.textPatches[0] ?? {}).map(([k, v]) => [Number(k), v])),
    );

    const { bytes: exported } = await exportPdfDocument({
      originalBytes: bytes,
      pageOrder: [0],
      pageRotations: new Map(),
      textPatches: patchMap,
      removedImageOps: new Map(),
      addedTexts: [],
      addedImages: [],
      annotations: [],
    });

    const reParsed = await parsePdfDocument(exported);
    expect(reParsed.pages[0].textRuns.map((r) => r.text)).toContain('Dear Nitin Raj Chorage,');
    expect(reParsed.pages[0].textRuns.some((r) => r.text.includes('Sham'))).toBe(false);
  });
});
