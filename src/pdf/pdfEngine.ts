import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFString,
  StandardFonts,
  decodePDFRawStream,
  degrees,
  rgb,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';
import {
  extractPageElements,
  groupTextRuns,
  groupTokensIntoOps,
  patchContentStreamOps,
  serializeOps,
  tokenizeContentStream,
  type ContentOp,
} from './contentStreamParser';
import { extractFontResource, type PdfFontResource } from './fontEncoding';
import type {
  FontSubstitutionNotice,
  PdfAddedImage,
  PdfAddedText,
  PdfAnnotationItem,
  PdfImageElement,
  PdfMetadata,
  PdfPageInfo,
  PdfSecurityInfo,
  PdfTextRun,
  StandardFontChoice,
  TextRunPatch,
} from './types';

export interface ParsedPageData {
  info: PdfPageInfo;
  textRuns: PdfTextRun[];
  images: PdfImageElement[];
  fonts: Map<string, PdfFontResource>;
  ops: ContentOp[];
}

export interface ParsedDocumentData {
  pageCount: number;
  pages: ParsedPageData[];
  security: PdfSecurityInfo;
  metadata: PdfMetadata;
}

export interface ExportOptions {
  originalBytes: Uint8Array;
  pageOrder: number[]; // indices into original document
  pageRotations: Map<number, number>; // originalPageIndex -> delta or absolute degrees
  textPatches: Map<number, Map<number, TextRunPatch>>; // originalPageIndex -> opIndex -> patch
  removedImageOps: Map<number, Set<number>>; // originalPageIndex -> set of opIndex
  addedTexts: PdfAddedText[]; // keyed by current pageIndex in pageOrder
  addedImages: PdfAddedImage[]; // keyed by current pageIndex in pageOrder
  annotations: PdfAnnotationItem[]; // keyed by current pageIndex in pageOrder
  metadata?: PdfMetadata;
  metadataEdits?: Partial<PdfMetadata>;
  updateModDate?: boolean;
  stripPrivacyMetadata?: boolean;
}

const STANDARD_FONT_MAP: Record<Exclude<StandardFontChoice, 'Original'>, StandardFonts> = {
  Helvetica: StandardFonts.Helvetica,
  'Helvetica-Bold': StandardFonts.HelveticaBold,
  'Helvetica-Oblique': StandardFonts.HelveticaOblique,
  'Helvetica-BoldOblique': StandardFonts.HelveticaBoldOblique,
  'Times-Roman': StandardFonts.TimesRoman,
  'Times-Bold': StandardFonts.TimesRomanBold,
  'Times-Italic': StandardFonts.TimesRomanItalic,
  'Times-BoldItalic': StandardFonts.TimesRomanBoldItalic,
  Courier: StandardFonts.Courier,
  'Courier-Bold': StandardFonts.CourierBold,
  'Courier-Oblique': StandardFonts.CourierOblique,
  'Courier-BoldOblique': StandardFonts.CourierBoldOblique,
};

function decodePageContents(pdfDoc: PDFDocument, page: PDFPage): Uint8Array {
  const contents = page.node.Contents();
  if (!contents) return new Uint8Array(0);

  const chunks: Uint8Array[] = [];
  const pushStream = (obj: unknown) => {
    const resolved = obj instanceof PDFRef ? pdfDoc.context.lookup(obj) : obj;
    if (resolved instanceof PDFRawStream) {
      chunks.push(decodePDFRawStream(resolved).decode());
    } else if (resolved instanceof PDFStream) {
      chunks.push(resolved.getContents());
    }
  };

  if (contents instanceof PDFArray) {
    for (let i = 0; i < contents.size(); i++) {
      pushStream(contents.get(i));
    }
  } else {
    pushStream(contents);
  }

  if (chunks.length === 0) return new Uint8Array(0);
  if (chunks.length === 1) return chunks[0];

  const totalLen = chunks.reduce((acc, c) => acc + c.length + 1, 0);
  const combined = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    combined.set(c, offset);
    offset += c.length;
    combined[offset++] = 0x0a; // newline separator
  }
  return combined;
}

function getPageFontResources(pdfDoc: PDFDocument, dictNode: PDFDict): Map<string, PdfFontResource> {
  const fonts = new Map<string, PdfFontResource>();
  let node: PDFDict | undefined = dictNode;

  while (node) {
    const resObj = node.get(PDFName.of('Resources'));
    const resDict = resObj instanceof PDFRef ? pdfDoc.context.lookup(resObj) : resObj;
    if (resDict instanceof PDFDict) {
      const fontObj = resDict.get(PDFName.of('Font'));
      const fontDict = fontObj instanceof PDFRef ? pdfDoc.context.lookup(fontObj) : fontObj;
      if (fontDict instanceof PDFDict) {
        for (const [keyName, val] of fontDict.entries()) {
          const key = keyName.decodeText();
          if (fonts.has(key)) continue;
          const resolvedFont = val instanceof PDFRef ? pdfDoc.context.lookup(val) : val;
          if (resolvedFont instanceof PDFDict) {
            fonts.set(key, extractFontResource(pdfDoc.context, key, resolvedFont));
          }
        }
      }
    }
    const parentRef: unknown = node.get(PDFName.of('Parent'));
    const parentObj: unknown = parentRef instanceof PDFRef ? pdfDoc.context.lookup(parentRef) : parentRef;
    node = parentObj instanceof PDFDict ? parentObj : undefined;
  }

  return fonts;
}

interface FormXObjectEntry {
  name: string;
  ref?: PDFRef;
  stream: PDFRawStream;
  fonts: Map<string, PdfFontResource>;
}

function getPageFormXObjects(
  pdfDoc: PDFDocument,
  page: PDFPage,
  pageFonts: Map<string, PdfFontResource>,
): Map<string, FormXObjectEntry> {
  const forms = new Map<string, FormXObjectEntry>();
  const resObj = page.node.get(PDFName.of('Resources'));
  const resDict = resObj instanceof PDFRef ? pdfDoc.context.lookup(resObj) : resObj;
  if (!(resDict instanceof PDFDict)) return forms;

  const xObj = resDict.get(PDFName.of('XObject'));
  const xDict = xObj instanceof PDFRef ? pdfDoc.context.lookup(xObj) : xObj;
  if (!(xDict instanceof PDFDict)) return forms;

  for (const [keyName, val] of xDict.entries()) {
    const name = keyName.decodeText();
    const ref = val instanceof PDFRef ? val : undefined;
    const resolved = ref ? pdfDoc.context.lookup(ref) : val;
    if (resolved instanceof PDFRawStream) {
      const subtype = resolved.dict.get(PDFName.of('Subtype'));
      if (subtype instanceof PDFName && subtype.decodeText() === 'Form') {
        const fmFonts = getPageFontResources(pdfDoc, resolved.dict);
        const merged = new Map(pageFonts);
        for (const [fk, fv] of fmFonts) merged.set(fk, fv);
        forms.set(name, { name, ref, stream: resolved, fonts: merged });
      }
    }
  }
  return forms;
}

export function detectSecurityAndSignatures(pdfDoc: PDFDocument): PdfSecurityInfo {
  const signatureFields: string[] = [];
  const catalog = pdfDoc.catalog;

  const acroFormObj = catalog.get(PDFName.of('AcroForm'));
  const acroForm = acroFormObj instanceof PDFRef ? pdfDoc.context.lookup(acroFormObj) : acroFormObj;
  if (acroForm instanceof PDFDict) {
    const fieldsObj = acroForm.get(PDFName.of('Fields'));
    const fields = fieldsObj instanceof PDFRef ? pdfDoc.context.lookup(fieldsObj) : fieldsObj;
    if (fields instanceof PDFArray) {
      for (let i = 0; i < fields.size(); i++) {
        const fObj = pdfDoc.context.lookup(fields.get(i));
        if (fObj instanceof PDFDict) {
          const ft = fObj.get(PDFName.of('FT'));
          const ftName = ft instanceof PDFName ? ft.decodeText() : '';
          const vObj = fObj.get(PDFName.of('V'));
          const vDict = vObj instanceof PDFRef ? pdfDoc.context.lookup(vObj) : vObj;
          const hasByteRange = vDict instanceof PDFDict && vDict.has(PDFName.of('ByteRange'));
          if (ftName === 'Sig' || hasByteRange) {
            const tObj = fObj.get(PDFName.of('T'));
            signatureFields.push(tObj ? String(tObj) : `Signature ${signatureFields.length + 1}`);
          }
        }
      }
    }
  }

  return {
    isEncrypted: pdfDoc.isEncrypted,
    hasDigitalSignatures: signatureFields.length > 0,
    signatureCount: signatureFields.length,
    signatureFields,
  };
}

export async function parsePdfDocument(bytes: Uint8Array): Promise<ParsedDocumentData> {
  const pdfDoc = await PDFDocument.load(bytes, {
    ignoreEncryption: true,
    updateMetadata: false,
  });

  const security = detectSecurityAndSignatures(pdfDoc);
  const metadata: PdfMetadata = {
    title: pdfDoc.getTitle() || undefined,
    author: pdfDoc.getAuthor() || undefined,
    subject: pdfDoc.getSubject() || undefined,
    creator: pdfDoc.getCreator() || undefined,
    producer: pdfDoc.getProducer() || undefined,
  };

  const pdfPages = pdfDoc.getPages();
  const pages: ParsedPageData[] = [];

  for (let i = 0; i < pdfPages.length; i++) {
    const page = pdfPages[i];
    const { width, height } = page.getSize();
    const rotation = page.getRotation().angle;
    const fonts = getPageFontResources(pdfDoc, page.node);
    const rawContents = decodePageContents(pdfDoc, page);
    const tokens = tokenizeContentStream(rawContents);
    const ops = groupTokensIntoOps(tokens);
    const { textRuns, images, doInvocations } = extractPageElements(ops, i, fonts);

    // Inspect any Form XObjects invoked via Do (common in Chrome, Figma, Canva, LaTeX PDFs)
    const formXObjects = getPageFormXObjects(pdfDoc, page, fonts);
    const formNamesList = [...formXObjects.keys()];
    const filteredImages = images.filter((img) => !formXObjects.has(img.xObjectName));

    for (const inv of doInvocations) {
      const fm = formXObjects.get(inv.name);
      if (!fm) continue;
      const formIdx = formNamesList.indexOf(inv.name);
      const fmBytes = decodePDFRawStream(fm.stream).decode();
      const fmOps = groupTokensIntoOps(tokenizeContentStream(fmBytes));
      const fmExtracted = extractPageElements(fmOps, i, fm.fonts, {
        initialCtm: inv.ctm,
        opOffset: (formIdx + 1) * 1_000_000,
        formXObjectName: inv.name,
      });
      textRuns.push(...fmExtracted.textRuns);
    }

    const groupedRuns = groupTextRuns(textRuns);
    const isScanned = groupedRuns.length === 0 && filteredImages.length > 0;

    pages.push({
      info: {
        pageIndex: i,
        width,
        height,
        rotation,
        isScanned,
        textRunCount: groupedRuns.length,
        imageCount: filteredImages.length,
      },
      textRuns: groupedRuns,
      images: filteredImages,
      fonts,
      ops,
    });
  }

  return {
    pageCount: pdfPages.length,
    pages,
    security,
    metadata,
  };
}

/**
 * Exports a genuinely modified PDF with updated content streams, embedded fonts,
 * images, annotations, page rotations/reordering/deletions, and preserved metadata.
 */
export async function exportPdfDocument(
  options: ExportOptions,
): Promise<{ bytes: Uint8Array; substitutions: FontSubstitutionNotice[] }> {
  const outDoc = await PDFDocument.load(options.originalBytes, {
    ignoreEncryption: true,
    updateMetadata: false,
  });

  // Apply only explicit user-edited metadata fields; preserve original fields otherwise
  const edits = options.metadataEdits;
  if (edits) {
    if (edits.title !== undefined) outDoc.setTitle(edits.title);
    if (edits.author !== undefined) outDoc.setAuthor(edits.author);
    if (edits.subject !== undefined) outDoc.setSubject(edits.subject);
    if (edits.keywords !== undefined) {
      outDoc.setKeywords(
        edits.keywords
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      );
    }
    if (edits.language !== undefined) {
      if (edits.language.trim()) {
        outDoc.catalog.set(PDFName.of('Lang'), PDFString.of(edits.language.trim()));
      } else {
        outDoc.catalog.delete(PDFName.of('Lang'));
      }
    }
  }

  if (options.stripPrivacyMetadata) {
    outDoc.setAuthor('');
    outDoc.setCreator('');
    outDoc.setProducer('');
    outDoc.setSubject('');
    outDoc.setKeywords([]);
    outDoc.catalog.delete(PDFName.of('Metadata'));
  }

  if (options.updateModDate) {
    outDoc.setModificationDate(new Date());
  }

  const embeddedFonts = new Map<Exclude<StandardFontChoice, 'Original'>, PDFFont>();
  const getEmbeddedFont = async (choice: Exclude<StandardFontChoice, 'Original'>) => {
    let f = embeddedFonts.get(choice);
    if (!f) {
      f = await outDoc.embedFont(STANDARD_FONT_MAP[choice]);
      embeddedFonts.set(choice, f);
    }
    return f;
  };

  const allSubstitutions: FontSubstitutionNotice[] = [];

  // Preserve original page objects in place; remove deleted pages & reorder if needed
  const origCount = outDoc.getPageCount();
  const keptSet = new Set(options.pageOrder);
  const origPages = outDoc.getPages();
  const targetPages: PDFPage[] = options.pageOrder.map((origIdx) => origPages[origIdx]);

  // Remove any pages that were deleted (highest index first)
  for (let i = origCount - 1; i >= 0; i--) {
    if (!keptSet.has(i)) {
      outDoc.removePage(i);
    }
  }

  // Check if remaining pages need reordering
  const currentPages = outDoc.getPages();
  const needsReorder = targetPages.some((p, idx) => currentPages[idx] !== p);
  if (needsReorder) {
    for (let i = currentPages.length - 1; i >= 0; i--) {
      outDoc.removePage(i);
    }
    for (const p of targetPages) {
      outDoc.addPage(p);
    }
  }

  const finalPages = outDoc.getPages();

  for (let outIdx = 0; outIdx < finalPages.length; outIdx++) {
    const origIdx = options.pageOrder[outIdx];
    const page = finalPages[outIdx];

    // Apply rotation if changed
    const targetRot = options.pageRotations.get(origIdx);
    if (targetRot !== undefined) {
      page.setRotation(degrees(targetRot));
    }

    // 1. Patch existing content stream if there are text patches, redactions, or removed images
    const rawPagePatches = options.textPatches.get(origIdx);
    const redactBoxes = options.annotations.filter(
      (a) => a.pageIndex === outIdx && a.kind === 'redact',
    );
    const removedImgs = options.removedImageOps.get(origIdx);

    if (
      (rawPagePatches && rawPagePatches.size > 0) ||
      redactBoxes.length > 0 ||
      (removedImgs && removedImgs.size > 0)
    ) {
      const fonts = getPageFontResources(outDoc, page.node);
      const mainPatches = new Map<number, TextRunPatch>();
      const formPatchesByIdx = new Map<number, Map<number, TextRunPatch>>();

      const pagePatches = new Map<number, TextRunPatch>(rawPagePatches ?? []);

      if (pagePatches.size > 0 || redactBoxes.length > 0) {
        // Expand grouped-run patches & apply permanent redaction deletions
        const rawContentsForGroup = decodePageContents(outDoc, page);
        const opsForGroup = groupTokensIntoOps(tokenizeContentStream(rawContentsForGroup));
        const { textRuns: mainRawRuns, doInvocations: mainDos } = extractPageElements(
          opsForGroup,
          origIdx,
          fonts,
        );
        const formXObjsForGroup = getPageFormXObjects(outDoc, page, fonts);
        const fmNamesForGroup = [...formXObjsForGroup.keys()];
        const allRawRuns = [...mainRawRuns];
        for (const inv of mainDos) {
          const fm = formXObjsForGroup.get(inv.name);
          if (!fm) continue;
          const fmIdx = fmNamesForGroup.indexOf(inv.name);
          const fmOps = groupTokensIntoOps(
            tokenizeContentStream(decodePDFRawStream(fm.stream).decode()),
          );
          const fmExt = extractPageElements(fmOps, origIdx, fm.fonts, {
            initialCtm: inv.ctm,
            opOffset: (fmIdx + 1) * 1_000_000,
            formXObjectName: inv.name,
          });
          allRawRuns.push(...fmExt.textRuns);
        }

        // Permanently delete any text run whose bounding box intersects a redaction box
        if (redactBoxes.length > 0) {
          for (const run of allRawRuns) {
            const rx1 = run.x;
            const ry1 = run.y - run.height * 0.2;
            const rx2 = run.x + run.width;
            const ry2 = run.y + run.height * 0.9;
            const hitsRedact = redactBoxes.some(
              (b) => rx1 < b.x + b.width && rx2 > b.x && ry1 < b.y + b.height && ry2 > b.y,
            );
            if (hitsRedact) {
              pagePatches.set(run.opIndex, { deleted: true });
            }
          }
        }

        const groupedByLeadOp = new Map(
          groupTextRuns(allRawRuns).map((r) => [r.opIndex, r]),
        );

        const expandedPatches = new Map<number, TextRunPatch>();
        for (const [opIdx, patch] of pagePatches.entries()) {
          const grouped = groupedByLeadOp.get(opIdx);
          if (grouped && grouped.groupedOpIndices && grouped.groupedOpIndices.length > 1) {
            if (patch.deleted) {
              for (const gOp of grouped.groupedOpIndices) {
                expandedPatches.set(gOp, { deleted: true });
              }
            } else {
              expandedPatches.set(grouped.groupedOpIndices[0], {
                ...patch,
                text: patch.text ?? grouped.originalText,
              });
              for (let k = 1; k < grouped.groupedOpIndices.length; k++) {
                expandedPatches.set(grouped.groupedOpIndices[k], { deleted: true });
              }
            }
          } else {
            expandedPatches.set(opIdx, patch);
          }
        }

        for (const [opIdx, patch] of expandedPatches.entries()) {
          if (opIdx >= 1_000_000) {
            const fmIdx = Math.floor(opIdx / 1_000_000) - 1;
            const localOp = opIdx % 1_000_000;
            if (!formPatchesByIdx.has(fmIdx)) formPatchesByIdx.set(fmIdx, new Map());
            formPatchesByIdx.get(fmIdx)!.set(localOp, patch);
          } else {
            mainPatches.set(opIdx, patch);
          }
        }
      }

      if (mainPatches.size > 0 || (removedImgs && removedImgs.size > 0)) {
        const rawContents = decodePageContents(outDoc, page);
        const tokens = tokenizeContentStream(rawContents);
        const ops = groupTokensIntoOps(tokens);

        const assignedFontKeys = new Map<Exclude<StandardFontChoice, 'Original'>, string>();
        let subCounter = 1;
        const lookupFontKey = (choice: Exclude<StandardFontChoice, 'Original'>): string => {
          const existing = assignedFontKeys.get(choice);
          if (existing) return existing;
          let candidate = `F_Sub${subCounter++}`;
          while (fonts.has(candidate)) {
            candidate = `F_Sub${subCounter++}`;
          }
          assignedFontKeys.set(choice, candidate);
          return candidate;
        };

        const patched = patchContentStreamOps(
          ops,
          origIdx,
          fonts,
          mainPatches,
          removedImgs ?? new Set(),
          lookupFontKey,
        );

        allSubstitutions.push(...patched.substitutions);

        if (patched.neededStandardFonts.size > 0) {
          let resObj = page.node.get(PDFName.of('Resources'));
          let resDict = resObj instanceof PDFRef ? outDoc.context.lookup(resObj) : resObj;
          if (!(resDict instanceof PDFDict)) {
            resDict = outDoc.context.obj({});
            page.node.set(PDFName.of('Resources'), resDict);
          }
          let fontObj = (resDict as PDFDict).get(PDFName.of('Font'));
          let fontDict = fontObj instanceof PDFRef ? outDoc.context.lookup(fontObj) : fontObj;
          if (!(fontDict instanceof PDFDict)) {
            fontDict = outDoc.context.obj({});
            (resDict as PDFDict).set(PDFName.of('Font'), fontDict);
          }

          for (const choice of patched.neededStandardFonts) {
            const pdfFont = await getEmbeddedFont(choice);
            const key = assignedFontKeys.get(choice)!;
            (fontDict as PDFDict).set(PDFName.of(key), pdfFont.ref);
          }
        }

        const newStreamBytes = serializeOps(patched.ops);
        const newStream = outDoc.context.flateStream(newStreamBytes);
        const newStreamRef = outDoc.context.register(newStream);
        page.node.set(PDFName.of('Contents'), newStreamRef);
      }

      // Patch any Form XObjects that had text edits
      if (formPatchesByIdx.size > 0) {
        const formXObjects = getPageFormXObjects(outDoc, page, fonts);
        const formNamesList = [...formXObjects.keys()];
        for (const [fmIdx, fmPatches] of formPatchesByIdx.entries()) {
          const fmName = formNamesList[fmIdx];
          if (!fmName) continue;
          const fm = formXObjects.get(fmName);
          if (!fm || !fm.ref) continue;

          const fmBytes = decodePDFRawStream(fm.stream).decode();
          const fmOps = groupTokensIntoOps(tokenizeContentStream(fmBytes));
          const fmAssigned = new Map<Exclude<StandardFontChoice, 'Original'>, string>();
          let fmSub = 1;
          const fmLookup = (choice: Exclude<StandardFontChoice, 'Original'>): string => {
            const ex = fmAssigned.get(choice);
            if (ex) return ex;
            let cand = `F_Sub${fmSub++}`;
            while (fm.fonts.has(cand)) cand = `F_Sub${fmSub++}`;
            fmAssigned.set(choice, cand);
            return cand;
          };

          const fmPatched = patchContentStreamOps(
            fmOps,
            origIdx,
            fm.fonts,
            fmPatches,
            new Set(),
            fmLookup,
          );
          allSubstitutions.push(...fmPatched.substitutions);

          const newFmDict = fm.stream.dict.clone(outDoc.context);
          if (fmPatched.neededStandardFonts.size > 0) {
            let resObj = newFmDict.get(PDFName.of('Resources'));
            let resDict = resObj instanceof PDFRef ? outDoc.context.lookup(resObj) : resObj;
            if (!(resDict instanceof PDFDict)) {
              resDict = outDoc.context.obj({});
              newFmDict.set(PDFName.of('Resources'), resDict);
            }
            let fontObj = (resDict as PDFDict).get(PDFName.of('Font'));
            let fontDict = fontObj instanceof PDFRef ? outDoc.context.lookup(fontObj) : fontObj;
            if (!(fontDict instanceof PDFDict)) {
              fontDict = outDoc.context.obj({});
              (resDict as PDFDict).set(PDFName.of('Font'), fontDict);
            }
            for (const choice of fmPatched.neededStandardFonts) {
              const pdfFont = await getEmbeddedFont(choice);
              const key = fmAssigned.get(choice)!;
              (fontDict as PDFDict).set(PDFName.of(key), pdfFont.ref);
            }
          }

          const newFmStream = outDoc.context.flateStream(serializeOps(fmPatched.ops));
          // Preserve Form XObject dictionary entries (Subtype, BBox, Matrix, Resources)
          for (const [k, v] of newFmDict.entries()) {
            if (k !== PDFName.of('Length') && k !== PDFName.of('Filter')) {
              newFmStream.dict.set(k, v);
            }
          }
          outDoc.context.assign(fm.ref, newFmStream);
        }
      }
    }

    // 2. Draw newly added text blocks
    const pageAddedTexts = options.addedTexts.filter((t) => t.pageIndex === outIdx);
    for (const item of pageAddedTexts) {
      const font = await getEmbeddedFont(item.fontFamily);
      const lines = item.text.split(/\r?\n/);
      const lineHeight = item.fontSize * 1.25;
      for (let li = 0; li < lines.length; li++) {
        const line = lines[li];
        if (!line) continue;
        const textWidth = font.widthOfTextAtSize(line, item.fontSize);
        let drawX = item.x;
        if (item.alignment === 'center' && item.width > 0) {
          drawX = item.x + (item.width - textWidth) / 2;
        } else if (item.alignment === 'right' && item.width > 0) {
          drawX = item.x + (item.width - textWidth);
        }
        page.drawText(line, {
          x: drawX,
          y: item.y - li * lineHeight,
          size: item.fontSize,
          font,
          color: rgb(item.color.r, item.color.g, item.color.b),
        });
      }
    }

    // 3. Draw newly inserted images
    const pageAddedImages = options.addedImages.filter((img) => img.pageIndex === outIdx);
    for (const img of pageAddedImages) {
      const embeddedImg =
        img.mimeType === 'image/png'
          ? await outDoc.embedPng(img.bytes)
          : await outDoc.embedJpg(img.bytes);
      page.drawImage(embeddedImg, {
        x: img.x,
        y: img.y,
        width: img.width,
        height: img.height,
      });
    }

    // 4. Draw annotations and signatures
    const pageAnnotations = options.annotations.filter((a) => a.pageIndex === outIdx);
    for (const ann of pageAnnotations) {
      if (ann.kind === 'highlight') {
        page.drawRectangle({
          x: ann.x,
          y: ann.y,
          width: ann.width,
          height: ann.height,
          color: rgb(ann.color.r, ann.color.g, ann.color.b),
          opacity: ann.opacity,
        });
      } else if (ann.kind === 'redact') {
        page.drawRectangle({
          x: ann.x,
          y: ann.y,
          width: ann.width,
          height: ann.height,
          color: rgb(0, 0, 0),
          opacity: 1,
        });
      } else if (ann.kind === 'rect') {
        page.drawRectangle({
          x: ann.x,
          y: ann.y,
          width: ann.width,
          height: ann.height,
          borderColor: rgb(ann.color.r, ann.color.g, ann.color.b),
          borderWidth: 1.5,
          opacity: ann.opacity,
        });
      } else if (ann.kind === 'note') {
        page.drawRectangle({
          x: ann.x,
          y: ann.y,
          width: Math.max(ann.width, 120),
          height: Math.max(ann.height, 36),
          color: rgb(1, 0.96, 0.72),
          borderColor: rgb(0.85, 0.7, 0.2),
          borderWidth: 1,
          opacity: 0.92,
        });
        if (ann.text) {
          const font = await getEmbeddedFont('Helvetica');
          page.drawText(ann.text.slice(0, 140), {
            x: ann.x + 6,
            y: ann.y + Math.max(ann.height, 36) - 14,
            size: 9,
            font,
            color: rgb(0.15, 0.15, 0.15),
          });
        }
      } else if (ann.kind === 'ink' || ann.kind === 'signature') {
        if (ann.imageBytes) {
          const sigImg = await outDoc.embedPng(ann.imageBytes);
          page.drawImage(sigImg, {
            x: ann.x,
            y: ann.y,
            width: ann.width,
            height: ann.height,
          });
        } else if (ann.paths) {
          for (const stroke of ann.paths) {
            for (let s = 1; s < stroke.length; s++) {
              page.drawLine({
                start: stroke[s - 1],
                end: stroke[s],
                thickness: ann.kind === 'signature' ? 2 : 1.8,
                color: rgb(ann.color.r, ann.color.g, ann.color.b),
                opacity: ann.opacity,
              });
            }
          }
        }
      }
    }
  }

  const bytes = await outDoc.save();
  return { bytes: new Uint8Array(bytes), substitutions: allSubstitutions };
}

export async function mergePdfDocuments(pdfBuffers: Uint8Array[]): Promise<Uint8Array> {
  const merged = await PDFDocument.create();
  for (const buf of pdfBuffers) {
    const doc = await PDFDocument.load(buf, { ignoreEncryption: true });
    const indices = doc.getPageIndices();
    const pages = await merged.copyPages(doc, indices);
    for (const p of pages) merged.addPage(p);
  }
  return new Uint8Array(await merged.save());
}

export async function extractPdfPages(
  sourceBytes: Uint8Array,
  pageIndices: number[],
): Promise<Uint8Array> {
  const src = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const out = await PDFDocument.create();
  const valid = pageIndices.filter((i) => i >= 0 && i < src.getPageCount());
  const pages = await out.copyPages(src, valid);
  for (const p of pages) out.addPage(p);
  return new Uint8Array(await out.save());
}

export async function splitPdfRanges(
  sourceBytes: Uint8Array,
  ranges: number[][],
): Promise<Uint8Array[]> {
  const results: Uint8Array[] = [];
  for (const range of ranges) {
    results.push(await extractPdfPages(sourceBytes, range));
  }
  return results;
}

/**
 * Converts one or more captured/uploaded PNG or JPEG images into a multi-page PDF
 * sized to fit Letter/A4 proportions while preserving image aspect ratios.
 */
export async function createPdfFromImages(
  images: Array<{ bytes: Uint8Array; mimeType: 'image/png' | 'image/jpeg' }>,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (const img of images) {
    const embedded =
      img.mimeType === 'image/png'
        ? await doc.embedPng(img.bytes)
        : await doc.embedJpg(img.bytes);
    const maxW = 595; // A4 width in pt
    const scale = embedded.width > maxW ? maxW / embedded.width : 1;
    const w = embedded.width * scale;
    const h = embedded.height * scale;
    const page = doc.addPage([w, h]);
    page.drawImage(embedded, { x: 0, y: 0, width: w, height: h });
  }
  return new Uint8Array(await doc.save());
}
