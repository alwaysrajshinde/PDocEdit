import { inspectPdfMetadataAndStructure } from './metadataInspector';
import { parsePdfDocument } from './pdfEngine';
import type { MetadataInspectionResult, SignatureDetail } from './types';

export interface MetadataDiffEntry {
  field: string;
  original: string;
  exported: string;
  status: 'unchanged' | 'modified' | 'added' | 'removed';
}

export interface PageTextDiff {
  pageIndex: number;
  originalRunCount: number;
  exportedRunCount: number;
  modifiedRuns: Array<{ before: string; after: string }>;
  addedRuns: string[];
  removedRuns: string[];
  originalFontFamilies: string[];
  exportedFontFamilies: string[];
  addedFonts: string[];
  originalOpCount: number;
  exportedOpCount: number;
}

export interface DocumentComparisonReport {
  generatedAt: string;
  original: MetadataInspectionResult;
  exported: MetadataInspectionResult;
  metadataDiff: MetadataDiffEntry[];
  pageDiffs: PageTextDiff[];
  unchangedPages: number[];
  preservedCatalogKeys: string[];
  signatureStatus: {
    hadSignatures: boolean;
    signaturesInvalidated: boolean;
    details: SignatureDetail[];
    summary: string;
  };
  knownLimitations: string[];
}

export async function comparePdfDocuments(
  originalBytes: Uint8Array,
  exportedBytes: Uint8Array,
): Promise<DocumentComparisonReport> {
  const [origMeta, expMeta, origParsed, expParsed] = await Promise.all([
    inspectPdfMetadataAndStructure(originalBytes),
    inspectPdfMetadataAndStructure(exportedBytes),
    parsePdfDocument(originalBytes),
    parsePdfDocument(exportedBytes),
  ]);

  const fields: Array<[string, string | undefined, string | undefined]> = [
    ['Title', origMeta.standard.title, expMeta.standard.title],
    ['Author', origMeta.standard.author, expMeta.standard.author],
    ['Subject', origMeta.standard.subject, expMeta.standard.subject],
    ['Keywords', origMeta.standard.keywords, expMeta.standard.keywords],
    ['Creator', origMeta.standard.creator, expMeta.standard.creator],
    ['Producer', origMeta.standard.producer, expMeta.standard.producer],
    ['CreationDate', origMeta.standard.creationDate, expMeta.standard.creationDate],
    ['ModDate', origMeta.standard.modDate, expMeta.standard.modDate],
    ['Language', origMeta.standard.language, expMeta.standard.language],
    ['PDF Version', origMeta.standard.pdfVersion, expMeta.standard.pdfVersion],
    ['Page Count', String(origMeta.standard.pageCount), String(expMeta.standard.pageCount)],
  ];

  const metadataDiff: MetadataDiffEntry[] = fields.map(([field, a, b]) => {
    const origVal = a ?? '—';
    const expVal = b ?? '—';
    let status: MetadataDiffEntry['status'] = 'unchanged';
    if (!a && b) status = 'added';
    else if (a && !b) status = 'removed';
    else if (origVal !== expVal) status = 'modified';
    return { field, original: origVal, exported: expVal, status };
  });

  const pageDiffs: PageTextDiff[] = [];
  const unchangedPages: number[] = [];
  const maxPages = Math.min(origParsed.pageCount, expParsed.pageCount);

  for (let i = 0; i < maxPages; i++) {
    const op = origParsed.pages[i];
    const ep = expParsed.pages[i];

    const origTexts = op.textRuns.map((r) => r.text);
    const expTexts = ep.textRuns.map((r) => r.text);

    const modifiedRuns: Array<{ before: string; after: string }> = [];
    const addedRuns: string[] = [];
    const removedRuns: string[] = [];

    const minLen = Math.min(origTexts.length, expTexts.length);
    for (let j = 0; j < minLen; j++) {
      if (origTexts[j] !== expTexts[j]) {
        modifiedRuns.push({ before: origTexts[j], after: expTexts[j] });
      }
    }
    if (expTexts.length > origTexts.length) {
      addedRuns.push(...expTexts.slice(origTexts.length));
    } else if (origTexts.length > expTexts.length) {
      removedRuns.push(...origTexts.slice(expTexts.length));
    }

    const origFonts = [...new Set([...op.fonts.values()].map((f) => f.cleanFamily))];
    const expFonts = [...new Set([...ep.fonts.values()].map((f) => f.cleanFamily))];
    const addedFonts = expFonts.filter((f) => !origFonts.includes(f));

    const hasDiff =
      modifiedRuns.length > 0 ||
      addedRuns.length > 0 ||
      removedRuns.length > 0 ||
      addedFonts.length > 0 ||
      op.info.rotation !== ep.info.rotation;

    if (!hasDiff) {
      unchangedPages.push(i + 1);
    }

    pageDiffs.push({
      pageIndex: i,
      originalRunCount: origTexts.length,
      exportedRunCount: expTexts.length,
      modifiedRuns,
      addedRuns,
      removedRuns,
      originalFontFamilies: origFonts,
      exportedFontFamilies: expFonts,
      addedFonts,
      originalOpCount: op.ops.length,
      exportedOpCount: ep.ops.length,
    });
  }

  const preservedCatalogKeys = origMeta.structure.catalogKeys.filter((k) =>
    expMeta.structure.catalogKeys.includes(k),
  );

  const hadSignatures = origMeta.structure.signatures.length > 0;
  const anyChanges =
    pageDiffs.some(
      (d) => d.modifiedRuns.length > 0 || d.addedRuns.length > 0 || d.removedRuns.length > 0,
    ) ||
    metadataDiff.some((m) => m.status !== 'unchanged') ||
    origMeta.standard.pageCount !== expMeta.standard.pageCount;

  const signaturesInvalidated = hadSignatures && anyChanges;

  const details: SignatureDetail[] = origMeta.structure.signatures.map((sig) => ({
    ...sig,
    status: signaturesInvalidated ? 'invalidated-by-edits' : sig.status,
  }));

  const signatureSummary = !hadSignatures
    ? 'No digital signatures present in the original document.'
    : signaturesInvalidated
      ? `Original document had ${details.length} digital signature(s). Modifications in the exported PDF invalidate existing cryptographic signatures.`
      : `Document has ${details.length} digital signature(s); no content or metadata changes were applied.`;

  return {
    generatedAt: new Date().toISOString(),
    original: origMeta,
    exported: expMeta,
    metadataDiff,
    pageDiffs,
    unchangedPages,
    preservedCatalogKeys,
    signatureStatus: {
      hadSignatures,
      signaturesInvalidated,
      details,
      summary: signatureSummary,
    },
    knownLimitations: [
      'Cryptographic X.509 certificate chain validation against external OS/Adobe trust stores is not performed locally in the browser.',
      'Re-saving via pdf-lib writes a clean cross-reference table rather than appending an incremental %%EOF revision.',
      'Subset-embedded fonts missing newly typed glyphs automatically substitute a matching PDF Standard 14 font.',
    ],
  };
}

export function formatComparisonReportMarkdown(report: DocumentComparisonReport): string {
  const lines: string[] = [
    `# PDF Integrity & Comparison Report`,
    `Generated: ${report.generatedAt}`,
    ``,
    `## 1. Structural Summary`,
    `- Original Size: ${report.original.structure.fileSizeBytes} bytes (${report.original.structure.indirectObjectCount} indirect objects, ${report.original.structure.eofCount} %%EOF marker(s))`,
    `- Exported Size: ${report.exported.structure.fileSizeBytes} bytes (${report.exported.structure.indirectObjectCount} indirect objects, ${report.exported.structure.eofCount} %%EOF marker(s))`,
    `- Preserved Catalog Keys: ${report.preservedCatalogKeys.join(', ') || 'None'}`,
    `- Unchanged Pages: ${report.unchangedPages.length > 0 ? report.unchangedPages.join(', ') : 'None'}`,
    ``,
    `## 2. Digital Signature & Integrity Status`,
    `- ${report.signatureStatus.summary}`,
    ``,
    `## 3. Metadata Comparison`,
    `| Field | Original | Exported | Status |`,
    `|---|---|---|---|`,
    ...report.metadataDiff.map(
      (m) => `| ${m.field} | ${m.original} | ${m.exported} | ${m.status} |`,
    ),
    ``,
    `## 4. Page-by-Page Content & Font Diff`,
    ...report.pageDiffs.flatMap((p) => [
      `### Page ${p.pageIndex + 1}`,
      `- Operators: ${p.originalOpCount} -> ${p.exportedOpCount}`,
      `- Modified Runs: ${p.modifiedRuns.length}, Added: ${p.addedRuns.length}, Removed: ${p.removedRuns.length}`,
      `- Added/Substituted Fonts: ${p.addedFonts.join(', ') || 'None'}`,
    ]),
    ``,
    `## 5. Known Limitations`,
    ...report.knownLimitations.map((l) => `- ${l}`),
  ];
  return lines.join('\n');
}
