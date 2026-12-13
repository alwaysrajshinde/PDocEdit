import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlertTriangle,
  Download,
  Eraser,
  FileCode2,
  ListChecks,
  LocateFixed,
  RotateCcw,
  ScanText,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { detectDateInText } from '../pdf/dateUtils';
import { chooseSubstituteStandardFont, encodeTextForExistingFont } from '../pdf/fontEncoding';
import type { ParsedDocumentData } from '../pdf/pdfEngine';
import {
  clearLocalProfile,
  loadLocalProfile,
  saveLocalProfile,
  type LocalUserProfile,
} from '../pdf/profileStore';
import { extractSmartFields } from '../pdf/smartFields';
import { DatePickerDropdown } from './DatePickerDropdown';
import type {
  MetadataInspectionResult,
  PdfAddedImage,
  PdfAddedText,
  PdfAnnotationItem,
  PdfMetadata,
  RgbColor,
  StandardFontChoice,
  TextAlignment,
  TextRunPatch,
} from '../pdf/types';
import type { SelectedItem } from '../state/editorReducer';

const FONT_CHOICES: StandardFontChoice[] = [
  'Original',
  'Helvetica',
  'Helvetica-Bold',
  'Helvetica-Oblique',
  'Helvetica-BoldOblique',
  'Times-Roman',
  'Times-Bold',
  'Times-Italic',
  'Times-BoldItalic',
  'Courier',
  'Courier-Bold',
  'Courier-Oblique',
  'Courier-BoldOblique',
];

function rgbToHex(c: RgbColor): string {
  const toHex = (n: number) =>
    Math.round(Math.max(0, Math.min(1, n)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(c.r)}${toHex(c.g)}${toHex(c.b)}`;
}

function hexToRgb(hex: string): RgbColor {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return { r: r || 0, g: g || 0, b: b || 0 };
}

interface RightSidebarProps {
  parsedDoc: ParsedDocumentData | null;
  inspection: MetadataInspectionResult | null;
  metadataEdits: Partial<PdfMetadata>;
  stripPrivacyMetadata: boolean;
  isDirty: boolean;
  isOpen?: boolean;
  onCloseDrawer?: () => void;
  currentPage: number;
  pageOrder: number[];
  pageRotations: Record<number, number>;
  selectedItem: SelectedItem;
  textPatches: Record<number, Record<number, TextRunPatch>>;
  addedTexts: PdfAddedText[];
  addedImages: PdfAddedImage[];
  annotations: PdfAnnotationItem[];
  isOcrRunning: boolean;
  ocrProgressText: string | null;
  onPatchTextRun: (origPageIndex: number, opIndex: number, patch: TextRunPatch) => void;
  onRevertTextRun: (origPageIndex: number, opIndex: number) => void;
  onUpdateAddedText: (id: string, updates: Partial<PdfAddedText>) => void;
  onDeleteAddedText: (id: string) => void;
  onRemoveExistingImage: (origPageIndex: number, opIndex: number) => void;
  onUpdateAddedImage: (id: string, updates: Partial<PdfAddedImage>) => void;
  onDeleteAddedImage: (id: string) => void;
  onDeleteAnnotation: (id: string) => void;
  onUpdateMetadata: (field: keyof PdfMetadata, value: string) => void;
  onScrubPrivacy: () => void;
  onOpenCompare: () => void;
  onJumpToRun: (displayPageIndex: number, origPageIndex: number, opIndex: number) => void;
  onExportMetadataReport: () => void;
  onRunOcr: () => void;
}

export function RightSidebar(props: RightSidebarProps) {
  const {
    parsedDoc,
    inspection,
    metadataEdits,
    stripPrivacyMetadata,
    isDirty,
    isOpen = false,
    onCloseDrawer,
    currentPage,
    pageOrder,
    pageRotations,
    selectedItem,
    textPatches,
    addedTexts,
    addedImages,
    annotations,
    isOcrRunning,
    ocrProgressText,
    onPatchTextRun,
    onRevertTextRun,
    onUpdateAddedText,
    onDeleteAddedText,
    onRemoveExistingImage,
    onUpdateAddedImage,
    onDeleteAddedImage,
    onDeleteAnnotation,
    onUpdateMetadata,
    onScrubPrivacy,
    onOpenCompare,
    onJumpToRun,
    onExportMetadataReport,
    onRunOcr,
  } = props;

  const [tab, setTab] = useState<'edit' | 'fields' | 'metadata' | 'integrity'>('edit');
  const [profile, setProfile] = useState<LocalUserProfile>(() => loadLocalProfile());
  const [showProfileEditor, setShowProfileEditor] = useState(false);

  const smartFields = useMemo(
    () => (parsedDoc ? extractSmartFields(parsedDoc, pageOrder, textPatches) : []),
    [parsedDoc, pageOrder, textPatches],
  );

  if (!parsedDoc) {
    return (
      <aside className={`right-sidebar ${isOpen ? 'open' : ''}`}>
        <div className="sidebar-header">Properties</div>
        <div className="inspector-body">
          <div className="info-card">
            Open a PDF document to inspect and edit text, metadata, fonts, and document structure.
          </div>
        </div>
      </aside>
    );
  }

  const origIdx = pageOrder[currentPage] ?? 0;
  const pageData = parsedDoc.pages[origIdx];

  const renderTabBar = () => (
    <div className="sidebar-header" style={{ padding: '6px 8px' }}>
      <div className="seg-control" style={{ flex: 1, minWidth: 0, gridTemplateColumns: 'repeat(4, 1fr)' }}>
        <button
          className={`seg-btn ${tab === 'edit' ? 'active' : ''}`}
          style={{ fontSize: 11, gap: 3, padding: '0 4px' }}
          onClick={() => setTab('edit')}
        >
          <SlidersHorizontal size={12} />
          <span>Edit</span>
        </button>
        <button
          className={`seg-btn ${tab === 'fields' ? 'active' : ''}`}
          style={{ fontSize: 11, gap: 3, padding: '0 4px' }}
          onClick={() => setTab('fields')}
        >
          <ListChecks size={12} />
          <span>Fields{smartFields.length > 0 ? ` (${smartFields.length})` : ''}</span>
        </button>
        <button
          className={`seg-btn ${tab === 'metadata' ? 'active' : ''}`}
          style={{ fontSize: 11, gap: 3, padding: '0 4px' }}
          onClick={() => setTab('metadata')}
        >
          <FileCode2 size={12} />
          <span>Meta</span>
        </button>
        <button
          className={`seg-btn ${tab === 'integrity' ? 'active' : ''}`}
          style={{ fontSize: 11, gap: 3, padding: '0 4px' }}
          onClick={() => setTab('integrity')}
        >
          <ShieldCheck size={12} />
          <span>Trust</span>
        </button>
      </div>
      {onCloseDrawer && (
        <button
          className="icon-mini-btn mobile-only-btn"
          onClick={onCloseDrawer}
          aria-label="Close inspector drawer"
        >
          <X size={15} />
        </button>
      )}
    </div>
  );

  // SMART FIELDS TAB
  if (tab === 'fields') {
    return (
      <aside className={`right-sidebar ${isOpen ? 'open' : ''}`}>
        {renderTabBar()}
        <div className="inspector-body">
          <div className="info-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>Smart Fields ({smartFields.length})</strong>
              <button
                className="tb-btn"
                style={{ height: 24, padding: '0 8px', fontSize: 11.5 }}
                onClick={() => setShowProfileEditor((v) => !v)}
              >
                {showProfileEditor ? 'Hide Profile' : 'My Profile'}
              </button>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
              Auto-detected dates, emails, phone numbers, and amounts. Edit here to update the PDF
              content stream in-place.
            </div>
          </div>

          {showProfileEditor && (
            <div className="info-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <strong style={{ fontSize: 12 }}>Local Quick-Fill Profile (Browser Only)</strong>
              <input
                className="field-input"
                placeholder="Your Email"
                value={profile.email}
                onChange={(e) => {
                  const next = { ...profile, email: e.target.value };
                  setProfile(next);
                  saveLocalProfile(next);
                }}
              />
              <input
                className="field-input"
                placeholder="Your Phone"
                value={profile.phone}
                onChange={(e) => {
                  const next = { ...profile, phone: e.target.value };
                  setProfile(next);
                  saveLocalProfile(next);
                }}
              />
              <button
                className="tb-btn danger-outline"
                style={{ height: 28, fontSize: 11.5 }}
                onClick={() => setProfile(clearLocalProfile())}
              >
                Clear Saved Profile
              </button>
            </div>
          )}

          {smartFields.length === 0 ? (
            <div className="info-card" style={{ fontSize: 12 }}>
              No structured dates, emails, phone numbers, or currency amounts detected in this PDF.
            </div>
          ) : (
            smartFields.map((field) => (
              <div
                key={field.id}
                className="field-group"
                style={{
                  border: '1px solid var(--hairline)',
                  borderRadius: 'var(--radius-sm)',
                  padding: 10,
                  background: 'var(--bg-subtle)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 4,
                  }}
                >
                  <span className="meta-tag">{field.label} · P{field.displayPageIndex + 1}</span>
                  <button
                    className="icon-mini-btn"
                    title="Jump to field on page"
                    onClick={() => {
                      onJumpToRun(field.displayPageIndex, field.origPageIndex, field.opIndex);
                      onCloseDrawer?.();
                    }}
                  >
                    <LocateFixed size={13} />
                  </button>
                </div>
                <input
                  className="field-input"
                  value={field.value}
                  onChange={(e) => {
                    const updated = field.fullRunText.replace(field.value, e.target.value);
                    onPatchTextRun(field.origPageIndex, field.opIndex, { text: updated });
                  }}
                />
                {field.kind === 'email' && profile.email && field.value !== profile.email && (
                  <button
                    className="tb-btn secondary"
                    style={{ height: 26, fontSize: 11.5, marginTop: 4 }}
                    onClick={() => {
                      const updated = field.fullRunText.replace(field.value, profile.email);
                      onPatchTextRun(field.origPageIndex, field.opIndex, { text: updated });
                    }}
                  >
                    Fill my email ({profile.email})
                  </button>
                )}
                {field.kind === 'phone' && profile.phone && field.value !== profile.phone && (
                  <button
                    className="tb-btn secondary"
                    style={{ height: 26, fontSize: 11.5, marginTop: 4 }}
                    onClick={() => {
                      const updated = field.fullRunText.replace(field.value, profile.phone);
                      onPatchTextRun(field.origPageIndex, field.opIndex, { text: updated });
                    }}
                  >
                    Fill my phone ({profile.phone})
                  </button>
                )}
                {field.kind === 'date' && (
                  <div style={{ marginTop: 6 }}>
                    <DatePickerDropdown
                      currentText={field.fullRunText}
                      onApplyDate={(formatted, matched) => {
                        const updated = matched
                          ? field.fullRunText.replace(matched, formatted)
                          : formatted;
                        onPatchTextRun(field.origPageIndex, field.opIndex, { text: updated });
                      }}
                    />
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </aside>
    );
  }

  // METADATA TAB
  if (tab === 'metadata' && inspection) {
    const { standard, xmp, piiWarnings } = inspection;
    const val = (f: keyof PdfMetadata) => metadataEdits[f] ?? standard[f] ?? '';
    const isEdited = (f: keyof PdfMetadata) =>
      metadataEdits[f] !== undefined && metadataEdits[f] !== (standard[f] ?? '');

    return (
      <aside className={`right-sidebar ${isOpen ? 'open' : ''}`}>
        {renderTabBar()}
        <div className="inspector-body">
          <div className="info-card">
            <strong>Standard PDF Metadata</strong>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
              Edit fields legitimately. Original timestamps &amp; creator provenance are preserved
              unless modified.
            </div>
          </div>

          {(
            [
              ['title', 'Title'],
              ['author', 'Author'],
              ['subject', 'Subject'],
              ['keywords', 'Keywords (comma-separated)'],
              ['language', 'Language (e.g. en-US)'],
            ] as Array<[keyof PdfMetadata, string]>
          ).map(([field, label]) => (
            <div className="field-group" key={field}>
              <label
                className="field-label"
                style={{ display: 'flex', justifyContent: 'space-between' }}
              >
                <span>{label}</span>
                {isEdited(field) && (
                  <span style={{ color: 'var(--warning)', fontWeight: 600 }}>Edited</span>
                )}
              </label>
              <input
                className="field-input"
                value={val(field)}
                placeholder="Not set"
                onChange={(e) => onUpdateMetadata(field, e.target.value)}
              />
            </div>
          ))}

          <div className="info-card" style={{ fontSize: 11.5 }}>
            <div><strong>PDF Version:</strong> {standard.pdfVersion}</div>
            <div><strong>Creator:</strong> {standard.creator || '—'}</div>
            <div><strong>Producer:</strong> {standard.producer || '—'}</div>
            <div><strong>Created:</strong> {standard.creationDate || '—'}</div>
            <div><strong>Modified:</strong> {standard.modDate || '—'}</div>
            <div><strong>Permissions:</strong> {standard.permissions}</div>
          </div>

          <div className="info-card" style={{ fontSize: 11.5 }}>
            <strong>XMP Metadata Packet:</strong> {xmp.present ? 'Present' : 'Not present'}
            {xmp.present && (
              <div style={{ marginTop: 4 }}>
                <div><strong>dc:title:</strong> {xmp.dcTitle || '—'}</div>
                <div><strong>dc:creator:</strong> {xmp.dcCreator || '—'}</div>
                <div><strong>xmp:CreatorTool:</strong> {xmp.xmpCreatorTool || '—'}</div>
                <div><strong>xmpMM:DocumentID:</strong> {xmp.documentId || '—'}</div>
                <div><strong>Edit History Events:</strong> {xmp.historyCount}</div>
              </div>
            )}
          </div>

          {xmp.consistencyIssues.length > 0 && (
            <div className="info-card warning" style={{ fontSize: 11.5 }}>
              <strong>Metadata Inconsistencies:</strong>
              <ul style={{ margin: '4px 0 0 14px', padding: 0 }}>
                {xmp.consistencyIssues.map((iss, i) => (
                  <li key={i}>{iss}</li>
                ))}
              </ul>
            </div>
          )}

          {piiWarnings.length > 0 && (
            <div className="info-card warning" style={{ fontSize: 11.5 }}>
              <strong>Personal / Software Info Detected:</strong>
              <ul style={{ margin: '4px 0 0 14px', padding: 0 }}>
                {piiWarnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {stripPrivacyMetadata ? (
            <div className="info-card success" style={{ fontSize: 11.5 }}>
              <strong>Privacy Scrub Enabled:</strong> Personal metadata (`Author`, `Creator`,
              `Producer`, `Subject`, `Keywords`) and the XMP packet will be stripped on export.
            </div>
          ) : (
            <button
              className="tb-btn secondary"
              style={{ width: '100%', justifyContent: 'center' }}
              onClick={onScrubPrivacy}
            >
              <Eraser size={14} />
              <span>Scrub Personal Metadata &amp; XMP</span>
            </button>
          )}

          <button
            className="tb-btn secondary"
            style={{ width: '100%', justifyContent: 'center' }}
            onClick={onExportMetadataReport}
          >
            <Download size={14} />
            <span>Export Metadata Report (.json)</span>
          </button>
        </div>
      </aside>
    );
  }

  // INTEGRITY & STRUCTURE TAB
  if (tab === 'integrity' && inspection) {
    const { structure } = inspection;
    return (
      <aside className={`right-sidebar ${isOpen ? 'open' : ''}`}>
        {renderTabBar()}
        <div className="inspector-body">
          <div className="info-card" style={{ fontSize: 12 }}>
            <strong>Internal PDF Structure</strong>
            <div style={{ marginTop: 6 }}>
              <div><strong>File Size:</strong> {(structure.fileSizeBytes / 1024).toFixed(1)} KB</div>
              <div><strong>Indirect Objects:</strong> {structure.indirectObjectCount}</div>
              <div><strong>Cross-Reference:</strong> {structure.xrefType}</div>
              <div><strong>Object Streams:</strong> {structure.hasObjectStreams ? 'Yes' : 'No'}</div>
              <div>
                <strong>%%EOF Markers:</strong> {structure.eofCount}{' '}
                {structure.hasIncrementalUpdates ? '(Incremental updates)' : '(Single revision)'}
              </div>
              <div><strong>Embedded Files:</strong> {structure.embeddedFilesCount}</div>
              <div><strong>Annotations:</strong> {structure.annotationCount}</div>
              <div><strong>Form Fields:</strong> {structure.formFieldCount}</div>
            </div>
          </div>

          <div className="info-card" style={{ fontSize: 11.5 }}>
            <strong>Catalog Dictionary Keys:</strong>
            <div style={{ marginTop: 4, color: 'var(--text-secondary)' }}>
              {structure.catalogKeys.join(', ')}
            </div>
          </div>

          {structure.signatures.length > 0 ? (
            <div className={`info-card ${isDirty ? 'danger' : 'warning'}`} style={{ fontSize: 11.5 }}>
              <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                <ShieldAlert size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>
                    {isDirty
                      ? 'Signatures Invalidated by Edits'
                      : `${structure.signatures.length} Digital Signature(s) Detected`}
                  </strong>
                  {structure.signatures.map((sig, i) => (
                    <div key={i} style={{ marginTop: 6, borderTop: '1px solid rgba(0,0,0,0.1)', paddingTop: 4 }}>
                      <div><strong>Field:</strong> {sig.fieldName}</div>
                      {sig.signerName && <div><strong>Signer:</strong> {sig.signerName}</div>}
                      {sig.signDate && <div><strong>Signed:</strong> {sig.signDate}</div>}
                      {sig.reason && <div><strong>Reason:</strong> {sig.reason}</div>}
                      {sig.subFilter && <div><strong>SubFilter:</strong> {sig.subFilter}</div>}
                      <div>
                        <strong>ByteRange Covers File:</strong>{' '}
                        {sig.coversWholeFile ? 'Yes' : 'No / Partial'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="info-card success" style={{ fontSize: 12 }}>
              No digital signatures present. Document is not cryptographically locked.
            </div>
          )}
        </div>
      </aside>
    );
  }

  // EDIT TAB (Contextual)
  // 1. Existing PDF Content-Stream Text Run Selected
  if (selectedItem?.kind === 'textRun' && pageData) {
    const run = pageData.textRuns.find((r) => r.opIndex === selectedItem.opIndex);
    if (run) {
      const patch = textPatches[selectedItem.origPageIndex]?.[selectedItem.opIndex] ?? {};
      const currentText = patch.text ?? run.text;
      const currentFont = patch.fontFamily ?? 'Original';
      const currentSize = patch.fontSize ?? run.fontSize;
      const currentColor = patch.color ?? run.color;
      const currentAlign = patch.alignment ?? run.alignment;
      const dx = patch.dx ?? 0;
      const dy = patch.dy ?? 0;

      const fontRes = pageData.fonts.get(run.fontKey);
      const encCheck =
        currentFont === 'Original'
          ? encodeTextForExistingFont(currentText, fontRes)
          : { ok: true, missingChars: [] as string[] };
      const substituteFont = chooseSubstituteStandardFont(run.fontFamily);

      // Smart Table Column Boundary Guard: check nearest text run to the right on same baseline
      const adjacentCol = pageData.textRuns
        .filter(
          (other) =>
            other.opIndex !== run.opIndex &&
            Math.abs(other.y - (run.y + dy)) <= Math.max(other.fontSize, currentSize) * 0.4 &&
            other.x > run.x + dx,
        )
        .sort((a, b) => a.x - b.x)[0];

      const origLen = Math.max(1, run.originalText.length);
      const estNewWidth =
        run.width * (currentText.length / origLen) * (currentSize / Math.max(1, run.fontSize));
      const hitsAdjacentCol = Boolean(adjacentCol && run.x + dx + estNewWidth > adjacentCol.x - 4);
      const hasOverflow =
        hitsAdjacentCol ||
        estNewWidth > run.width * 1.18 ||
        run.x + dx + estNewWidth > pageData.info.width - 12;

      return (
        <aside className={`right-sidebar ${isOpen ? 'open' : ''}`}>
          {renderTabBar()}
          <div className="inspector-body">
            <div className="field-group">
              <label className="field-label">Text Content (Content Stream)</label>
              <textarea
                className="field-textarea"
                rows={3}
                value={currentText}
                onChange={(e) =>
                  onPatchTextRun(selectedItem.origPageIndex, selectedItem.opIndex, {
                    text: e.target.value,
                  })
                }
              />
              {detectDateInText(currentText) && (
                <div style={{ marginTop: 4 }}>
                  <DatePickerDropdown
                    currentText={currentText}
                    onApplyDate={(formatted, matched) => {
                      const nextText = matched
                        ? currentText.replace(matched, formatted)
                        : formatted;
                      onPatchTextRun(selectedItem.origPageIndex, selectedItem.opIndex, {
                        text: nextText,
                      });
                    }}
                  />
                </div>
              )}
            </div>

            {hasOverflow && (
              <div className="info-card warning" style={{ fontSize: 11.5 }}>
                <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                  <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <strong>Text Overflow Warning:</strong>{' '}
                    {hitsAdjacentCol && adjacentCol
                      ? `Edited text may overlap adjacent column "${adjacentCol.text.slice(0, 24)}".`
                      : 'Edited text is wider than the original bounding box and may overlap adjacent elements.'}
                  </div>
                </div>
              </div>
            )}

            <div className="field-group">
              <label className="field-label">
                Font Family <span style={{ fontWeight: 400 }}>({run.fontFamily})</span>
              </label>
              <select
                className="field-select"
                value={currentFont}
                onChange={(e) =>
                  onPatchTextRun(selectedItem.origPageIndex, selectedItem.opIndex, {
                    fontFamily: e.target.value as StandardFontChoice,
                  })
                }
              >
                {FONT_CHOICES.map((f) => (
                  <option key={f} value={f}>
                    {f === 'Original' ? `Original (${run.fontFamily})` : f}
                  </option>
                ))}
              </select>
            </div>

            {!encCheck.ok && (
              <div className="info-card warning" style={{ fontSize: 11.5 }}>
                <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                  <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <strong>Font Substitution Notice:</strong> Embedded font{' '}
                    <code>{run.fontFamily}</code> lacks glyphs for{' '}
                    <code>{encCheck.missingChars.slice(0, 5).join(', ')}</code>. On export,{' '}
                    <strong>{substituteFont}</strong> will be substituted automatically.
                  </div>
                </div>
              </div>
            )}

            <div className="field-row">
              <div className="field-group">
                <label className="field-label">Size (pt)</label>
                <input
                  type="number"
                  className="field-input"
                  min={4}
                  max={144}
                  step={0.5}
                  value={currentSize}
                  onChange={(e) =>
                    onPatchTextRun(selectedItem.origPageIndex, selectedItem.opIndex, {
                      fontSize: Math.max(4, Number(e.target.value) || 12),
                    })
                  }
                />
              </div>
              <div className="field-group">
                <label className="field-label">Color</label>
                <input
                  type="color"
                  className="field-input"
                  style={{ height: 34, padding: 2 }}
                  value={rgbToHex(currentColor)}
                  onChange={(e) =>
                    onPatchTextRun(selectedItem.origPageIndex, selectedItem.opIndex, {
                      color: hexToRgb(e.target.value),
                    })
                  }
                />
              </div>
            </div>

            <div className="field-group">
              <label className="field-label">Alignment</label>
              <div className="seg-control">
                {(['left', 'center', 'right'] as TextAlignment[]).map((al) => (
                  <button
                    key={al}
                    className={`seg-btn ${currentAlign === al ? 'active' : ''}`}
                    onClick={() =>
                      onPatchTextRun(selectedItem.origPageIndex, selectedItem.opIndex, {
                        alignment: al,
                      })
                    }
                    title={`Align ${al}`}
                  >
                    {al === 'left' && <AlignLeft size={15} />}
                    {al === 'center' && <AlignCenter size={15} />}
                    {al === 'right' && <AlignRight size={15} />}
                  </button>
                ))}
              </div>
            </div>

            <div className="field-row">
              <div className="field-group">
                <label className="field-label">Offset X (pt)</label>
                <input
                  type="number"
                  className="field-input"
                  step={1}
                  value={dx}
                  onChange={(e) =>
                    onPatchTextRun(selectedItem.origPageIndex, selectedItem.opIndex, {
                      dx: Number(e.target.value) || 0,
                    })
                  }
                />
              </div>
              <div className="field-group">
                <label className="field-label">Offset Y (pt)</label>
                <input
                  type="number"
                  className="field-input"
                  step={1}
                  value={dy}
                  onChange={(e) =>
                    onPatchTextRun(selectedItem.origPageIndex, selectedItem.opIndex, {
                      dy: Number(e.target.value) || 0,
                    })
                  }
                />
              </div>
            </div>

            {Object.keys(patch).length > 0 && (
              <button
                className="tb-btn secondary"
                style={{ width: '100%', justifyContent: 'center' }}
                onClick={() =>
                  onRevertTextRun(selectedItem.origPageIndex, selectedItem.opIndex)
                }
              >
                <RotateCcw size={14} />
                <span>Revert Run to Original</span>
              </button>
            )}

            <button
              className="tb-btn danger-outline"
              style={{ width: '100%', justifyContent: 'center' }}
              onClick={() =>
                onPatchTextRun(selectedItem.origPageIndex, selectedItem.opIndex, {
                  deleted: true,
                })
              }
            >
              <Trash2 size={14} />
              <span>Delete Text from PDF</span>
            </button>
          </div>
        </aside>
      );
    }
  }

  // 2. Added Text Block Selected
  if (selectedItem?.kind === 'addedText') {
    const item = addedTexts.find((t) => t.id === selectedItem.id);
    if (item) {
      return (
        <aside className={`right-sidebar ${isOpen ? 'open' : ''}`}>
          {renderTabBar()}
          <div className="inspector-body">
            <div className="field-group">
              <label className="field-label">Added Text</label>
              <textarea
                className="field-textarea"
                rows={4}
                value={item.text}
                onChange={(e) => onUpdateAddedText(item.id, { text: e.target.value })}
              />
            </div>

            <div className="field-group">
              <label className="field-label">Font</label>
              <select
                className="field-select"
                value={item.fontFamily}
                onChange={(e) =>
                  onUpdateAddedText(item.id, {
                    fontFamily: e.target.value as Exclude<StandardFontChoice, 'Original'>,
                  })
                }
              >
                {FONT_CHOICES.filter((f) => f !== 'Original').map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>

            <div className="field-row">
              <div className="field-group">
                <label className="field-label">Size (pt)</label>
                <input
                  type="number"
                  className="field-input"
                  min={6}
                  max={144}
                  value={item.fontSize}
                  onChange={(e) =>
                    onUpdateAddedText(item.id, {
                      fontSize: Math.max(6, Number(e.target.value) || 12),
                    })
                  }
                />
              </div>
              <div className="field-group">
                <label className="field-label">Color</label>
                <input
                  type="color"
                  className="field-input"
                  style={{ height: 34, padding: 2 }}
                  value={rgbToHex(item.color)}
                  onChange={(e) => onUpdateAddedText(item.id, { color: hexToRgb(e.target.value) })}
                />
              </div>
            </div>

            <div className="field-group">
              <label className="field-label">Alignment</label>
              <div className="seg-control">
                {(['left', 'center', 'right'] as TextAlignment[]).map((al) => (
                  <button
                    key={al}
                    className={`seg-btn ${item.alignment === al ? 'active' : ''}`}
                    onClick={() => onUpdateAddedText(item.id, { alignment: al })}
                  >
                    {al === 'left' && <AlignLeft size={15} />}
                    {al === 'center' && <AlignCenter size={15} />}
                    {al === 'right' && <AlignRight size={15} />}
                  </button>
                ))}
              </div>
            </div>

            <button
              className="tb-btn danger-outline"
              style={{ width: '100%', justifyContent: 'center' }}
              onClick={() => onDeleteAddedText(item.id)}
            >
              <Trash2 size={14} />
              <span>Delete Text Block</span>
            </button>
          </div>
        </aside>
      );
    }
  }

  // 3. Existing Embedded Image Selected
  if (selectedItem?.kind === 'image' && pageData) {
    const img = pageData.images.find((im) => im.opIndex === selectedItem.opIndex);
    if (img) {
      return (
        <aside className={`right-sidebar ${isOpen ? 'open' : ''}`}>
          {renderTabBar()}
          <div className="inspector-body">
            <div className="info-card">
              <div><strong>Object:</strong> /{img.xObjectName}</div>
              <div><strong>Size:</strong> {Math.round(img.width)} × {Math.round(img.height)} pt</div>
            </div>
            <button
              className="tb-btn danger-outline"
              style={{ width: '100%', justifyContent: 'center' }}
              onClick={() =>
                onRemoveExistingImage(selectedItem.origPageIndex, selectedItem.opIndex)
              }
            >
              <Trash2 size={14} />
              <span>Remove Image from PDF</span>
            </button>
          </div>
        </aside>
      );
    }
  }

  // 4. Added Image Selected
  if (selectedItem?.kind === 'addedImage') {
    const img = addedImages.find((im) => im.id === selectedItem.id);
    if (img) {
      return (
        <aside className={`right-sidebar ${isOpen ? 'open' : ''}`}>
          {renderTabBar()}
          <div className="inspector-body">
            <div className="field-row">
              <div className="field-group">
                <label className="field-label">Width (pt)</label>
                <input
                  type="number"
                  className="field-input"
                  min={16}
                  value={Math.round(img.width)}
                  onChange={(e) =>
                    onUpdateAddedImage(img.id, { width: Math.max(16, Number(e.target.value) || 100) })
                  }
                />
              </div>
              <div className="field-group">
                <label className="field-label">Height (pt)</label>
                <input
                  type="number"
                  className="field-input"
                  min={16}
                  value={Math.round(img.height)}
                  onChange={(e) =>
                    onUpdateAddedImage(img.id, { height: Math.max(16, Number(e.target.value) || 100) })
                  }
                />
              </div>
            </div>
            <button
              className="tb-btn danger-outline"
              style={{ width: '100%', justifyContent: 'center' }}
              onClick={() => onDeleteAddedImage(img.id)}
            >
              <Trash2 size={14} />
              <span>Delete Image</span>
            </button>
          </div>
        </aside>
      );
    }
  }

  // 5. Annotation Selected
  if (selectedItem?.kind === 'annotation') {
    const ann = annotations.find((a) => a.id === selectedItem.id);
    if (ann) {
      return (
        <aside className={`right-sidebar ${isOpen ? 'open' : ''}`}>
          {renderTabBar()}
          <div className="inspector-body">
            {ann.text !== undefined && (
              <div className="info-card">
                <strong>Note:</strong> {ann.text}
              </div>
            )}
            <button
              className="tb-btn danger-outline"
              style={{ width: '100%', justifyContent: 'center' }}
              onClick={() => onDeleteAnnotation(ann.id)}
            >
              <Trash2 size={14} />
              <span>Remove Annotation</span>
            </button>
          </div>
        </aside>
      );
    }
  }

  // Default Edit Tab
  return (
    <aside className={`right-sidebar ${isOpen ? 'open' : ''}`}>
      {renderTabBar()}
      <div className="inspector-body">
        {pageData && (
          <div className="info-card">
            <div>
              <strong>Page {currentPage + 1}:</strong> {Math.round(pageData.info.width)} ×{' '}
              {Math.round(pageData.info.height)} pt
            </div>
            <div>
              <strong>Rotation:</strong> {pageRotations[origIdx] ?? pageData.info.rotation}°
            </div>
            <div>
              <strong>Editable Text Runs:</strong> {pageData.textRuns.length}
            </div>
            <div>
              <strong>Embedded Images:</strong> {pageData.images.length}
            </div>
          </div>
        )}

        <div className="info-card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <strong>Quick Tools</strong>
          {smartFields.length > 0 && (
            <button
              className="tb-btn secondary"
              style={{ width: '100%', justifyContent: 'flex-start' }}
              onClick={() => setTab('fields')}
            >
              <ListChecks size={14} />
              <span>Smart Fields ({smartFields.length} detected)</span>
            </button>
          )}
          <button
            className="tb-btn secondary"
            style={{ width: '100%', justifyContent: 'flex-start' }}
            onClick={() => setTab('metadata')}
          >
            <Eraser size={14} />
            <span>Metadata &amp; Privacy Scrub</span>
          </button>
          <button
            className="tb-btn secondary"
            style={{ width: '100%', justifyContent: 'flex-start' }}
            onClick={onOpenCompare}
          >
            <ShieldCheck size={14} />
            <span>Compare &amp; Visual Diff</span>
          </button>
        </div>

        {parsedDoc.security.isEncrypted && (
          <div className="info-card warning">
            <strong>Encrypted PDF:</strong> Original content streams are encrypted. You can add new
            text, images, annotations, and signatures, or run local OCR on rendered pages.
          </div>
        )}

        {pageData?.info.isScanned && (
          <div className="info-card warning">
            <div style={{ marginBottom: 8 }}>
              <strong>Scanned Page Detected:</strong> This page contains image data without a text
              layer. Run local OCR to extract editable text.
            </div>
            <button
              className="tb-btn primary"
              style={{ width: '100%' }}
              onClick={onRunOcr}
              disabled={isOcrRunning}
            >
              <ScanText size={14} />
              <span>{isOcrRunning ? ocrProgressText || 'Running OCR...' : 'Run Local OCR'}</span>
            </button>
          </div>
        )}

        <div className="info-card success">
          <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
            <ShieldCheck size={15} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>Local-First Privacy:</strong> All parsing, OCR, metadata inspection, and
              content-stream editing run strictly in browser memory.
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
