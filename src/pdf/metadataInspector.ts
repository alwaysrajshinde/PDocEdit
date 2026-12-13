import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  PDFString,
  decodePDFRawStream,
} from 'pdf-lib';
import type {
  MetadataInspectionResult,
  PdfStructureInfo,
  SignatureDetail,
  StandardPdfMetadata,
  XmpMetadataInfo,
} from './types';

function decodePdfStringValue(obj: unknown): string | undefined {
  if (obj instanceof PDFString) return obj.decodeText();
  if (obj instanceof PDFHexString) return obj.decodeText();
  if (obj instanceof PDFName) return obj.decodeText();
  return undefined;
}

function formatPdfDate(raw?: string): string | undefined {
  if (!raw) return undefined;
  const m = raw.match(/^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?(.*)?$/);
  if (!m) return raw;
  const [, y, mo = '01', d = '01', h = '00', mi = '00', s = '00', tz = ''] = m;
  return `${y}-${mo}-${d} ${h}:${mi}:${s}${tz ? ' ' + tz.replace(/'/g, '') : ''}`;
}

function extractXmlTag(xml: string, tagName: string): string | undefined {
  // Matches <tagName>value</tagName> or <tagName><rdf:Seq/Alt><rdf:li>value</rdf:li>...
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const blockRe = new RegExp(`<${escaped}[^>]*>([\\s\\S]*?)<\\/${escaped}>`, 'i');
  const m = xml.match(blockRe);
  if (!m) {
    // Also check attribute form: tagName="value"
    const attrRe = new RegExp(`${escaped}\\s*=\\s*"([^"]*)"`, 'i');
    const am = xml.match(attrRe);
    return am ? am[1].trim() || undefined : undefined;
  }
  const inner = m[1];
  const liMatches = [...inner.matchAll(/<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/gi)].map((x) =>
    x[1].trim(),
  );
  if (liMatches.length > 0) {
    return liMatches.filter(Boolean).join(', ') || undefined;
  }
  const stripped = inner.replace(/<[^>]+>/g, '').trim();
  return stripped || undefined;
}

export function parseXmpPacket(
  rawXml: string | undefined,
  standard: StandardPdfMetadata,
): XmpMetadataInfo {
  if (!rawXml || !rawXml.trim()) {
    return {
      present: false,
      historyCount: 0,
      consistencyIssues: [],
    };
  }

  const dcTitle = extractXmlTag(rawXml, 'dc:title');
  const dcCreator = extractXmlTag(rawXml, 'dc:creator');
  const dcDescription = extractXmlTag(rawXml, 'dc:description');
  const dcSubject = extractXmlTag(rawXml, 'dc:subject');
  const xmpCreateDate = extractXmlTag(rawXml, 'xmp:CreateDate');
  const xmpModifyDate = extractXmlTag(rawXml, 'xmp:ModifyDate');
  const xmpMetadataDate = extractXmlTag(rawXml, 'xmp:MetadataDate');
  const xmpCreatorTool = extractXmlTag(rawXml, 'xmp:CreatorTool');
  const pdfProducer = extractXmlTag(rawXml, 'pdf:Producer');
  const pdfKeywords = extractXmlTag(rawXml, 'pdf:Keywords');
  const documentId = extractXmlTag(rawXml, 'xmpMM:DocumentID');
  const instanceId = extractXmlTag(rawXml, 'xmpMM:InstanceID');
  const historyMatches = [...rawXml.matchAll(/<stEvt:action>/gi)];

  const consistencyIssues: string[] = [];
  if (standard.title && dcTitle && standard.title !== dcTitle) {
    consistencyIssues.push(`Title mismatch: /Info ("${standard.title}") vs XMP ("${dcTitle}")`);
  }
  if (standard.author && dcCreator && standard.author !== dcCreator) {
    consistencyIssues.push(`Author mismatch: /Info ("${standard.author}") vs XMP ("${dcCreator}")`);
  }
  if (standard.creator && xmpCreatorTool && standard.creator !== xmpCreatorTool) {
    consistencyIssues.push(
      `Creator mismatch: /Info ("${standard.creator}") vs XMP ("${xmpCreatorTool}")`,
    );
  }
  if (standard.producer && pdfProducer && standard.producer !== pdfProducer) {
    consistencyIssues.push(
      `Producer mismatch: /Info ("${standard.producer}") vs XMP ("${pdfProducer}")`,
    );
  }

  return {
    present: true,
    rawXml,
    dcTitle,
    dcCreator,
    dcDescription,
    dcSubject,
    xmpCreateDate,
    xmpModifyDate,
    xmpMetadataDate,
    xmpCreatorTool,
    pdfProducer,
    pdfKeywords,
    documentId,
    instanceId,
    historyCount: historyMatches.length,
    consistencyIssues,
  };
}

function scanRawPdfMarkers(bytes: Uint8Array): {
  pdfVersion: string;
  eofCount: number;
  xrefType: 'table' | 'stream' | 'hybrid' | 'unknown';
  hasObjectStreams: boolean;
} {
  const latin1 = new TextDecoder('latin1').decode(bytes);
  const verMatch = latin1.slice(0, 32).match(/%PDF-(\d+\.\d+)/);
  const pdfVersion = verMatch ? verMatch[1] : '1.x';

  const eofMatches = latin1.match(/%%EOF/g);
  const eofCount = eofMatches ? eofMatches.length : 1;

  const hasXrefTable = /\bxref\s*\r?\n\d+\s+\d+/.test(latin1);
  const hasXrefStream = /\/Type\s*\/XRef\b/.test(latin1);
  const hasObjectStreams = /\/Type\s*\/ObjStm\b/.test(latin1);

  let xrefType: 'table' | 'stream' | 'hybrid' | 'unknown' = 'unknown';
  if (hasXrefTable && hasXrefStream) xrefType = 'hybrid';
  else if (hasXrefStream) xrefType = 'stream';
  else if (hasXrefTable) xrefType = 'table';

  return { pdfVersion, eofCount, xrefType, hasObjectStreams };
}

function decodePermissions(pdfDoc: PDFDocument): string {
  if (!pdfDoc.isEncrypted) return 'Unrestricted (No Encryption)';
  const encRef = pdfDoc.context.trailerInfo.Encrypt;
  const encDict = encRef ? pdfDoc.context.lookup(encRef) : undefined;
  if (!(encDict instanceof PDFDict)) return 'Encrypted (Unknown Permissions)';
  const pObj = encDict.get(PDFName.of('P'));
  if (!(pObj instanceof PDFNumber)) return 'Encrypted';
  const p = pObj.asNumber();
  const flags: string[] = [];
  if (p & 4) flags.push('Print');
  if (p & 8) flags.push('Modify');
  if (p & 16) flags.push('Copy');
  if (p & 32) flags.push('Annotate');
  return flags.length > 0 ? `Restricted (${flags.join(', ')})` : 'Restricted (All Locked)';
}

export async function inspectPdfMetadataAndStructure(
  bytes: Uint8Array,
): Promise<MetadataInspectionResult> {
  const rawMarkers = scanRawPdfMarkers(bytes);
  const pdfDoc = await PDFDocument.load(bytes, {
    ignoreEncryption: true,
    updateMetadata: false,
  });

  // 1. Standard /Info metadata
  const infoRef = pdfDoc.context.trailerInfo.Info;
  const infoDict = infoRef ? pdfDoc.context.lookup(infoRef) : undefined;
  let rawCreationDate: string | undefined;
  let rawModDate: string | undefined;
  if (infoDict instanceof PDFDict) {
    rawCreationDate = decodePdfStringValue(infoDict.get(PDFName.of('CreationDate')));
    rawModDate = decodePdfStringValue(infoDict.get(PDFName.of('ModDate')));
  }

  const langObj = pdfDoc.catalog.get(PDFName.of('Lang'));
  const language = decodePdfStringValue(langObj);

  const standard: StandardPdfMetadata = {
    title: pdfDoc.getTitle() || undefined,
    author: pdfDoc.getAuthor() || undefined,
    subject: pdfDoc.getSubject() || undefined,
    keywords: pdfDoc.getKeywords() || undefined,
    creator: pdfDoc.getCreator() || undefined,
    producer: pdfDoc.getProducer() || undefined,
    creationDate: formatPdfDate(rawCreationDate),
    modDate: formatPdfDate(rawModDate),
    language,
    pdfVersion: rawMarkers.pdfVersion,
    pageCount: pdfDoc.getPageCount(),
    permissions: decodePermissions(pdfDoc),
  };

  // 2. XMP Metadata
  let xmpXml: string | undefined;
  const metaObj = pdfDoc.catalog.get(PDFName.of('Metadata'));
  const metaResolved = metaObj instanceof PDFRef ? pdfDoc.context.lookup(metaObj) : metaObj;
  if (metaResolved instanceof PDFRawStream) {
    xmpXml = new TextDecoder('utf-8').decode(decodePDFRawStream(metaResolved).decode());
  } else if (metaResolved instanceof PDFStream) {
    xmpXml = new TextDecoder('utf-8').decode(metaResolved.getContents());
  }
  const xmp = parseXmpPacket(xmpXml, standard);

  // 3. Internal Structure, Annotations, Embedded Files, Form Fields & Signatures
  const catalogKeys = [...pdfDoc.catalog.keys()].map((k) => k.decodeText());
  const indirectObjectCount = pdfDoc.context.enumerateIndirectObjects().length;

  let embeddedFilesCount = 0;
  const namesObj = pdfDoc.catalog.get(PDFName.of('Names'));
  const namesDict = namesObj instanceof PDFRef ? pdfDoc.context.lookup(namesObj) : namesObj;
  if (namesDict instanceof PDFDict) {
    const efObj = namesDict.get(PDFName.of('EmbeddedFiles'));
    const efDict = efObj instanceof PDFRef ? pdfDoc.context.lookup(efObj) : efObj;
    if (efDict instanceof PDFDict) {
      const namesArr = efDict.get(PDFName.of('Names'));
      const resolvedArr = namesArr instanceof PDFRef ? pdfDoc.context.lookup(namesArr) : namesArr;
      if (resolvedArr instanceof PDFArray) {
        embeddedFilesCount = Math.floor(resolvedArr.size() / 2);
      }
    }
  }

  let annotationCount = 0;
  for (const page of pdfDoc.getPages()) {
    const annots = page.node.Annots();
    if (annots instanceof PDFArray) {
      annotationCount += annots.size();
    }
  }

  let formFieldCount = 0;
  const signatures: SignatureDetail[] = [];
  const acroObj = pdfDoc.catalog.get(PDFName.of('AcroForm'));
  const acroDict = acroObj instanceof PDFRef ? pdfDoc.context.lookup(acroObj) : acroObj;
  if (acroDict instanceof PDFDict) {
    const fieldsObj = acroDict.get(PDFName.of('Fields'));
    const fields = fieldsObj instanceof PDFRef ? pdfDoc.context.lookup(fieldsObj) : fieldsObj;
    if (fields instanceof PDFArray) {
      formFieldCount = fields.size();
      for (let i = 0; i < fields.size(); i++) {
        const fObj = pdfDoc.context.lookup(fields.get(i));
        if (!(fObj instanceof PDFDict)) continue;
        const ft = decodePdfStringValue(fObj.get(PDFName.of('FT')));
        const vRef = fObj.get(PDFName.of('V'));
        const vDict = vRef instanceof PDFRef ? pdfDoc.context.lookup(vRef) : vRef;
        if (ft === 'Sig' || (vDict instanceof PDFDict && vDict.has(PDFName.of('ByteRange')))) {
          const fieldName = decodePdfStringValue(fObj.get(PDFName.of('T'))) ?? `Signature ${signatures.length + 1}`;
          let byteRange: number[] | undefined;
          let coversWholeFile: boolean | undefined;
          let signerName: string | undefined;
          let reason: string | undefined;
          let location: string | undefined;
          let signDate: string | undefined;
          let subFilter: string | undefined;
          let hasPkcs7Contents = false;

          if (vDict instanceof PDFDict) {
            signerName = decodePdfStringValue(vDict.get(PDFName.of('Name')));
            reason = decodePdfStringValue(vDict.get(PDFName.of('Reason')));
            location = decodePdfStringValue(vDict.get(PDFName.of('Location')));
            signDate = formatPdfDate(decodePdfStringValue(vDict.get(PDFName.of('M'))));
            subFilter = decodePdfStringValue(vDict.get(PDFName.of('SubFilter')));
            hasPkcs7Contents = vDict.has(PDFName.of('Contents'));

            const brObj = vDict.get(PDFName.of('ByteRange'));
            const brArr = brObj instanceof PDFRef ? pdfDoc.context.lookup(brObj) : brObj;
            if (brArr instanceof PDFArray && brArr.size() === 4) {
              byteRange = [0, 1, 2, 3].map((idx) => {
                const n = brArr.get(idx);
                return n instanceof PDFNumber ? n.asNumber() : 0;
              });
              coversWholeFile = byteRange[2] + byteRange[3] === bytes.length;
            }
          }

          signatures.push({
            fieldName,
            signerName,
            reason,
            location,
            signDate,
            subFilter,
            byteRange,
            coversWholeFile,
            hasPkcs7Contents,
            status: 'present-unverified',
          });
        }
      }
    }
  }

  const structure: PdfStructureInfo = {
    pdfVersion: rawMarkers.pdfVersion,
    fileSizeBytes: bytes.length,
    eofCount: rawMarkers.eofCount,
    hasIncrementalUpdates: rawMarkers.eofCount > 1,
    xrefType: rawMarkers.xrefType,
    hasObjectStreams: rawMarkers.hasObjectStreams,
    indirectObjectCount,
    catalogKeys,
    embeddedFilesCount,
    annotationCount,
    formFieldCount,
    signatures,
  };

  // 4. PII / Privacy Audit
  const piiWarnings: string[] = [];
  if (standard.author) piiWarnings.push(`Author field exposes: "${standard.author}"`);
  if (standard.creator) piiWarnings.push(`Creator software field: "${standard.creator}"`);
  if (xmp.dcCreator && xmp.dcCreator !== standard.author) {
    piiWarnings.push(`XMP dc:creator exposes: "${xmp.dcCreator}"`);
  }
  if (xmp.historyCount > 0) {
    piiWarnings.push(`XMP packet contains ${xmp.historyCount} edit history event(s)`);
  }
  if (embeddedFilesCount > 0) {
    piiWarnings.push(`Document contains ${embeddedFilesCount} embedded file(s)`);
  }

  return { standard, xmp, structure, piiWarnings };
}
