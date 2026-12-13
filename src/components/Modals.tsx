import { AlertTriangle, Download, GitCompare, Layers, Lock, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  formatComparisonReportMarkdown,
  type DocumentComparisonReport,
} from '../pdf/comparisonEngine';
import { extractPdfPages, mergePdfDocuments } from '../pdf/pdfEngine';
import { loadPdfJsDocument } from '../pdf/pdfRenderer';
import type { FontSubstitutionNotice, PdfMetadata } from '../pdf/types';

/* 1. Find & Replace Bar */
export interface FindStatus {
  total: number;
  current: number;
  replaced?: number;
}

interface FindReplaceBarProps {
  onClose: () => void;
  onFind: (find: string, matchCase: boolean, direction: 1 | -1) => FindStatus;
  onReplaceCurrent: (find: string, replace: string, matchCase: boolean) => FindStatus;
  onReplaceAll: (find: string, replace: string, matchCase: boolean) => number;
}

export function FindReplaceBar({
  onClose,
  onFind,
  onReplaceCurrent,
  onReplaceAll,
}: FindReplaceBarProps) {
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [status, setStatus] = useState<FindStatus | null>(null);

  const runFind = (direction: 1 | -1) => {
    if (!findText) return;
    setStatus(onFind(findText, matchCase, direction));
  };

  const runReplaceOne = () => {
    if (!findText) return;
    setStatus(onReplaceCurrent(findText, replaceText, matchCase));
  };

  const runReplaceAll = () => {
    if (!findText) return;
    const replaced = onReplaceAll(findText, replaceText, matchCase);
    setStatus({ total: 0, current: 0, replaced });
  };

  const statusText = (() => {
    if (!status) return null;
    if (status.replaced !== undefined) {
      return status.replaced === 0
        ? 'No matches'
        : `Replaced ${status.replaced}`;
    }
    if (status.total === 0) return 'No matches';
    return `${status.current} of ${status.total}`;
  })();

  return (
    <div className="find-bar">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong style={{ fontSize: 12.5 }}>Find &amp; Replace</strong>
        <button className="icon-mini-btn" onClick={onClose} aria-label="Close Find & Replace">
          <X size={14} />
        </button>
      </div>
      <input
        className="field-input"
        placeholder="Find text..."
        value={findText}
        onChange={(e) => {
          setFindText(e.target.value);
          setStatus(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            runFind(e.shiftKey ? -1 : 1);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          }
        }}
        autoFocus
      />
      <input
        className="field-input"
        placeholder="Replace with..."
        value={replaceText}
        onChange={(e) => setReplaceText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            runReplaceOne();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          }
        }}
      />
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}>
          <input
            type="checkbox"
            checked={matchCase}
            onChange={(e) => {
              setMatchCase(e.target.checked);
              setStatus(null);
            }}
          />
          Match case
        </label>
        {statusText !== null && (
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{statusText}</span>
        )}
      </div>
      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <button
          className="tb-btn"
          disabled={!findText}
          onClick={() => runFind(-1)}
          title="Previous match (Shift+Enter)"
        >
          Prev
        </button>
        <button
          className="tb-btn"
          disabled={!findText}
          onClick={() => runFind(1)}
          title="Next match (Enter)"
        >
          Find Next
        </button>
        <button
          className="tb-btn"
          disabled={!findText}
          onClick={runReplaceOne}
          title="Replace selected match and jump to next"
        >
          Replace
        </button>
        <button
          className="tb-btn primary"
          disabled={!findText}
          onClick={runReplaceAll}
        >
          Replace All
        </button>
      </div>
    </div>
  );
}

/* 2. Signature Modal */
interface SignatureModalProps {
  onClose: () => void;
  onConfirm: (dataUrl: string, bytes: Uint8Array) => void;
}

export function SignatureModal({ onClose, onConfirm }: SignatureModalProps) {
  const [mode, setMode] = useState<'draw' | 'type'>('draw');
  const [typedName, setTypedName] = useState('John Doe');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || mode !== 'draw') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }, [mode]);

  const handleConfirm = async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 420;
    canvas.height = 140;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (mode === 'draw' && canvasRef.current) {
      ctx.drawImage(canvasRef.current, 0, 0);
    } else {
      ctx.fillStyle = '#0f172a';
      ctx.font = 'italic 42px Georgia, "Times New Roman", serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(typedName || 'Signature', 20, 70);
    }

    const dataUrl = canvas.toDataURL('image/png');
    const res = await fetch(dataUrl);
    const bytes = new Uint8Array(await res.arrayBuffer());
    onConfirm(dataUrl, bytes);
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-card" role="dialog" aria-modal="true">
        <div className="modal-header">
          <span>Create Signature</span>
          <button className="icon-mini-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          <div className="seg-control" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <button
              className={`seg-btn ${mode === 'draw' ? 'active' : ''}`}
              onClick={() => setMode('draw')}
            >
              Draw Signature
            </button>
            <button
              className={`seg-btn ${mode === 'type' ? 'active' : ''}`}
              onClick={() => setMode('type')}
            >
              Type Signature
            </button>
          </div>

          {mode === 'draw' ? (
            <div>
              <canvas
                ref={canvasRef}
                width={420}
                height={140}
                style={{
                  width: '100%',
                  height: 140,
                  border: '1px solid var(--hairline-strong)',
                  borderRadius: 6,
                  background: '#ffffff',
                  cursor: 'crosshair',
                }}
                onMouseDown={(e) => {
                  const ctx = canvasRef.current?.getContext('2d');
                  const rect = canvasRef.current?.getBoundingClientRect();
                  if (!ctx || !rect) return;
                  setIsDrawing(true);
                  ctx.beginPath();
                  ctx.moveTo(
                    ((e.clientX - rect.left) / rect.width) * 420,
                    ((e.clientY - rect.top) / rect.height) * 140,
                  );
                }}
                onMouseMove={(e) => {
                  if (!isDrawing) return;
                  const ctx = canvasRef.current?.getContext('2d');
                  const rect = canvasRef.current?.getBoundingClientRect();
                  if (!ctx || !rect) return;
                  ctx.lineTo(
                    ((e.clientX - rect.left) / rect.width) * 420,
                    ((e.clientY - rect.top) / rect.height) * 140,
                  );
                  ctx.stroke();
                }}
                onMouseUp={() => setIsDrawing(false)}
                onMouseLeave={() => setIsDrawing(false)}
              />
              <button
                className="tb-btn"
                style={{ marginTop: 6 }}
                onClick={() => {
                  const ctx = canvasRef.current?.getContext('2d');
                  if (ctx) ctx.clearRect(0, 0, 420, 140);
                }}
              >
                Clear Pad
              </button>
            </div>
          ) : (
            <div className="field-group">
              <label className="field-label">Type your name</label>
              <input
                className="field-input"
                value={typedName}
                onChange={(e) => setTypedName(e.target.value)}
                style={{ fontFamily: 'Georgia, serif', fontStyle: 'italic', fontSize: 22 }}
              />
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button className="tb-btn" onClick={onClose}>
            Cancel
          </button>
          <button className="tb-btn primary" onClick={handleConfirm}>
            Place on Page
          </button>
        </div>
      </div>
    </div>
  );
}

/* 3. Merge / Split / Extract Modal */
interface MergeSplitModalProps {
  currentBytes: Uint8Array | null;
  totalPages: number;
  onClose: () => void;
  onDownloadBytes: (bytes: Uint8Array, name: string) => void;
  onLoadMerged: (bytes: Uint8Array, name: string) => void;
}

export function MergeSplitModal({
  currentBytes,
  totalPages,
  onClose,
  onDownloadBytes,
  onLoadMerged,
}: MergeSplitModalProps) {
  const [tab, setTab] = useState<'merge' | 'extract'>(currentBytes ? 'extract' : 'merge');
  const [mergeFiles, setMergeFiles] = useState<Array<{ name: string; bytes: Uint8Array }>>([]);
  const [rangeInput, setRangeInput] = useState(totalPages > 0 ? `1-${totalPages}` : '1');
  const [busy, setBusy] = useState(false);

  const parsePageRanges = (input: string, max: number): number[] => {
    const out: number[] = [];
    for (const part of input.split(',')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      if (trimmed.includes('-')) {
        const [a, b] = trimmed.split('-').map((n) => parseInt(n.trim(), 10));
        if (!Number.isNaN(a) && !Number.isNaN(b)) {
          for (let p = Math.max(1, a); p <= Math.min(max, b); p++) out.push(p - 1);
        }
      } else {
        const p = parseInt(trimmed, 10);
        if (!Number.isNaN(p) && p >= 1 && p <= max) out.push(p - 1);
      }
    }
    return [...new Set(out)];
  };

  const handleMerge = async (openInEditor: boolean) => {
    if (mergeFiles.length < 2) return;
    setBusy(true);
    try {
      const merged = await mergePdfDocuments(mergeFiles.map((f) => f.bytes));
      if (openInEditor) {
        onLoadMerged(merged, 'merged-document.pdf');
        onClose();
      } else {
        onDownloadBytes(merged, 'merged-document.pdf');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleExtract = async () => {
    if (!currentBytes) return;
    const indices = parsePageRanges(rangeInput, totalPages);
    if (indices.length === 0) return;
    setBusy(true);
    try {
      const extracted = await extractPdfPages(currentBytes, indices);
      onDownloadBytes(extracted, `extracted-pages-${rangeInput.replace(/\s+/g, '')}.pdf`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-card" role="dialog" aria-modal="true">
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Layers size={16} /> Merge &amp; Split PDFs
          </span>
          <button className="icon-mini-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          <div className="seg-control" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <button
              className={`seg-btn ${tab === 'merge' ? 'active' : ''}`}
              onClick={() => setTab('merge')}
            >
              Merge PDFs
            </button>
            <button
              className={`seg-btn ${tab === 'extract' ? 'active' : ''}`}
              onClick={() => setTab('extract')}
              disabled={!currentBytes}
            >
              Split / Extract Pages
            </button>
          </div>

          {tab === 'merge' ? (
            <>
              <input
                type="file"
                accept=".pdf,application/pdf"
                multiple
                onChange={async (e) => {
                  const files = Array.from(e.target.files ?? []);
                  const loaded = await Promise.all(
                    files.map(async (f) => ({
                      name: f.name,
                      bytes: new Uint8Array(await f.arrayBuffer()),
                    })),
                  );
                  setMergeFiles((prev) => [...prev, ...loaded]);
                }}
              />
              {mergeFiles.length > 0 && (
                <div className="info-card">
                  {mergeFiles.map((f, i) => (
                    <div
                      key={i}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        padding: '3px 0',
                      }}
                    >
                      <span>
                        {i + 1}. {f.name}
                      </span>
                      <button
                        className="icon-mini-btn danger"
                        onClick={() =>
                          setMergeFiles((prev) => prev.filter((_, idx) => idx !== i))
                        }
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button
                  className="tb-btn"
                  disabled={mergeFiles.length < 2 || busy}
                  onClick={() => handleMerge(false)}
                >
                  Download Merged
                </button>
                <button
                  className="tb-btn primary"
                  disabled={mergeFiles.length < 2 || busy}
                  onClick={() => handleMerge(true)}
                >
                  Merge &amp; Open
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="field-group">
                <label className="field-label">
                  Page ranges to extract (1–{totalPages}, e.g. <code>1-3, 5</code>)
                </label>
                <input
                  className="field-input"
                  value={rangeInput}
                  onChange={(e) => setRangeInput(e.target.value)}
                />
              </div>
              <button
                className="tb-btn primary"
                disabled={!currentBytes || busy}
                onClick={handleExtract}
              >
                <Download size={14} />
                <span>Extract &amp; Download PDF</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* 4. Password Modal */
interface PasswordModalProps {
  fileName: string;
  error?: string;
  onCancel: () => void;
  onSubmit: (password: string) => void;
}

export function PasswordModal({ fileName, error, onCancel, onSubmit }: PasswordModalProps) {
  const [pw, setPw] = useState('');
  return (
    <div className="modal-backdrop">
      <div className="modal-card" style={{ maxWidth: 400 }} role="dialog" aria-modal="true">
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Lock size={16} /> Password Required
          </span>
        </div>
        <div className="modal-body">
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            <strong>{fileName}</strong> is password-protected. Enter the password to unlock it
            locally in memory.
          </div>
          <input
            type="password"
            className="field-input"
            placeholder="Enter PDF password..."
            value={pw}
            autoFocus
            onChange={(e) => setPw(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && pw) onSubmit(pw);
            }}
          />
          {error && <div className="info-card danger">{error}</div>}
        </div>
        <div className="modal-footer">
          <button className="tb-btn" onClick={onCancel}>
            Cancel
          </button>
          <button className="tb-btn primary" disabled={!pw} onClick={() => onSubmit(pw)}>
            Unlock PDF
          </button>
        </div>
      </div>
    </div>
  );
}

/* 5. Export Preview & Report Modal */
interface ExportModalProps {
  fileName: string;
  hasSignatures: boolean;
  modifiedRunsCount: number;
  addedItemsCount: number;
  metadataEdits: Partial<PdfMetadata>;
  updateModDate: boolean;
  substitutions: FontSubstitutionNotice[];
  isExporting: boolean;
  onToggleUpdateModDate: (val: boolean) => void;
  onClose: () => void;
  onConfirmExport: () => void;
}

export function ExportModal({
  fileName,
  hasSignatures,
  modifiedRunsCount,
  addedItemsCount,
  metadataEdits,
  updateModDate,
  substitutions,
  isExporting,
  onToggleUpdateModDate,
  onClose,
  onConfirmExport,
}: ExportModalProps) {
  const editedMetaKeys = Object.keys(metadataEdits).filter(
    (k) => metadataEdits[k as keyof PdfMetadata] !== undefined,
  );
  return (
    <div className="modal-backdrop">
      <div className="modal-card" role="dialog" aria-modal="true">
        <div className="modal-header">
          <span>Export Modified PDF</span>
          <button className="icon-mini-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          <div className="info-card">
            <div>
              <strong>Output File:</strong> {fileName.replace(/\.pdf$/i, '')}-edited.pdf
            </div>
            <div>
              <strong>Content-Stream Text Edits:</strong> {modifiedRunsCount}
            </div>
            <div>
              <strong>Added Text / Images / Annotations:</strong> {addedItemsCount}
            </div>
            <div>
              <strong>User-Edited Metadata Fields:</strong>{' '}
              {editedMetaKeys.length > 0 ? editedMetaKeys.join(', ') : 'None (Original preserved)'}
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
            <input
              type="checkbox"
              checked={updateModDate}
              onChange={(e) => onToggleUpdateModDate(e.target.checked)}
            />
            <span>
              Update <code>ModDate</code> timestamp to current time (recommended for integrity)
            </span>
          </label>

          {hasSignatures && (
            <div className="info-card danger">
              <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>Digital Signature Warning:</strong> The original PDF contains digital
                  signature(s). Exporting a modified version will invalidate cryptographic
                  signatures. Your original file remains untouched.
                </div>
              </div>
            </div>
          )}

          {substitutions.length > 0 && (
            <div className="info-card warning">
              <strong>Font Substitutions Applied ({substitutions.length}):</strong>
              <ul style={{ margin: '6px 0 0 16px', padding: 0 }}>
                {substitutions.slice(0, 5).map((s, i) => (
                  <li key={i}>
                    {s.originalFont} → {s.substitutedFont} ({s.reason})
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button className="tb-btn" onClick={onClose}>
            Cancel
          </button>
          <button className="tb-btn primary" disabled={isExporting} onClick={onConfirmExport}>
            <Download size={14} />
            <span>{isExporting ? 'Exporting...' : 'Download Edited PDF'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/* 6. Document Comparison & Integrity Report Modal */
interface ComparisonModalProps {
  report: DocumentComparisonReport;
  originalBytes: Uint8Array;
  exportedBytes: Uint8Array;
  onClose: () => void;
  onDownloadText: (content: string, filename: string, mime: string) => void;
}

export function ComparisonModal({
  report,
  originalBytes,
  exportedBytes,
  onClose,
  onDownloadText,
}: ComparisonModalProps) {
  const [tab, setTab] = useState<'overview' | 'visual' | 'metadata' | 'pages'>('overview');
  const [diffPage, setDiffPage] = useState(0);
  const [diffResult, setDiffResult] = useState<{
    pageIndex: number;
    origUrl: string;
    expUrl: string;
    diffUrl: string;
    changedPct: string;
  } | null>(null);

  useEffect(() => {
    if (tab !== 'visual') return;
    let cancelled = false;

    (async () => {
      try {
        const [{ doc: origDoc }, { doc: expDoc }] = await Promise.all([
          loadPdfJsDocument(originalBytes),
          loadPdfJsDocument(exportedBytes),
        ]);
        const pNum = Math.min(diffPage + 1, Math.min(origDoc.numPages, expDoc.numPages));
        const [origPage, expPage] = await Promise.all([
          origDoc.getPage(pNum),
          expDoc.getPage(pNum),
        ]);

        const baseVp = origPage.getViewport({ scale: 1 });
        const scale = Math.min(1.0, 420 / baseVp.width);
        const vpOrig = origPage.getViewport({ scale });
        const vpExp = expPage.getViewport({ scale });

        const w = Math.max(1, Math.floor(vpOrig.width));
        const h = Math.max(1, Math.floor(vpOrig.height));

        const cOrig = document.createElement('canvas');
        const cExp = document.createElement('canvas');
        const cDiff = document.createElement('canvas');
        cOrig.width = cExp.width = cDiff.width = w;
        cOrig.height = cExp.height = cDiff.height = h;

        const ctxOrig = cOrig.getContext('2d')!;
        const ctxExp = cExp.getContext('2d')!;
        const ctxDiff = cDiff.getContext('2d')!;

        await Promise.all([
          origPage.render({ canvasContext: ctxOrig, canvas: cOrig, viewport: vpOrig }).promise,
          expPage.render({ canvasContext: ctxExp, canvas: cExp, viewport: vpExp }).promise,
        ]);

        const d1 = ctxOrig.getImageData(0, 0, w, h).data;
        const d2 = ctxExp.getImageData(0, 0, w, h).data;
        const outImg = ctxDiff.createImageData(w, h);
        let changed = 0;

        for (let i = 0; i < d1.length; i += 4) {
          const delta =
            Math.abs(d1[i] - d2[i]) +
            Math.abs(d1[i + 1] - d2[i + 1]) +
            Math.abs(d1[i + 2] - d2[i + 2]);
          if (delta > 36) {
            changed++;
            outImg.data[i] = 220;
            outImg.data[i + 1] = 38;
            outImg.data[i + 2] = 38;
            outImg.data[i + 3] = 255;
          } else {
            const lum = Math.round((d1[i] + d1[i + 1] + d1[i + 2]) / 3);
            outImg.data[i] = outImg.data[i + 1] = outImg.data[i + 2] = Math.min(255, lum + 55);
            outImg.data[i + 3] = 255;
          }
        }
        ctxDiff.putImageData(outImg, 0, 0);

        if (!cancelled) {
          setDiffResult({
            pageIndex: diffPage,
            origUrl: cOrig.toDataURL('image/png'),
            expUrl: cExp.toDataURL('image/png'),
            diffUrl: cDiff.toDataURL('image/png'),
            changedPct: ((changed / (w * h)) * 100).toFixed(2),
          });
        }
        origDoc.cleanup().catch(() => {});
        expDoc.cleanup().catch(() => {});
      } catch {
        // ignore visual diff errors
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [tab, diffPage, originalBytes, exportedBytes]);

  return (
    <div className="modal-backdrop">
      <div className="modal-card" style={{ maxWidth: 740 }} role="dialog" aria-modal="true">
        <div className="modal-header">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <GitCompare size={16} /> Original vs Edited Document Comparison
          </span>
          <button className="icon-mini-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div className="seg-control" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
            <button
              className={`seg-btn ${tab === 'overview' ? 'active' : ''}`}
              onClick={() => setTab('overview')}
            >
              Overview
            </button>
            <button
              className={`seg-btn ${tab === 'visual' ? 'active' : ''}`}
              onClick={() => setTab('visual')}
            >
              Visual Diff
            </button>
            <button
              className={`seg-btn ${tab === 'metadata' ? 'active' : ''}`}
              onClick={() => setTab('metadata')}
            >
              Metadata
            </button>
            <button
              className={`seg-btn ${tab === 'pages' ? 'active' : ''}`}
              onClick={() => setTab('pages')}
            >
              Pages &amp; Fonts
            </button>
          </div>

          {tab === 'overview' && (
            <>
              <div className="info-card" style={{ fontSize: 12.5 }}>
                <div>
                  <strong>Original:</strong> {(report.original.structure.fileSizeBytes / 1024).toFixed(1)} KB,{' '}
                  {report.original.structure.indirectObjectCount} objects,{' '}
                  {report.original.structure.eofCount} %%EOF
                </div>
                <div>
                  <strong>Exported:</strong> {(report.exported.structure.fileSizeBytes / 1024).toFixed(1)} KB,{' '}
                  {report.exported.structure.indirectObjectCount} objects,{' '}
                  {report.exported.structure.eofCount} %%EOF
                </div>
                <div>
                  <strong>Preserved Catalog Keys:</strong>{' '}
                  {report.preservedCatalogKeys.join(', ') || 'None'}
                </div>
                <div>
                  <strong>Unchanged Pages:</strong>{' '}
                  {report.unchangedPages.length > 0 ? report.unchangedPages.join(', ') : 'None'}
                </div>
              </div>

              <div
                className={`info-card ${
                  report.signatureStatus.signaturesInvalidated ? 'danger' : 'success'
                }`}
                style={{ fontSize: 12.5 }}
              >
                <strong>Digital Signatures:</strong> {report.signatureStatus.summary}
              </div>

              <div className="info-card warning" style={{ fontSize: 11.5 }}>
                <strong>Known Comparison Limitations:</strong>
                <ul style={{ margin: '4px 0 0 16px', padding: 0 }}>
                  {report.knownLimitations.map((lim, i) => (
                    <li key={i}>{lim}</li>
                  ))}
                </ul>
              </div>
            </>
          )}

          {tab === 'visual' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <select
                  className="field-select"
                  style={{ width: 'auto', minHeight: 32, padding: '4px 8px' }}
                  value={diffPage}
                  onChange={(e) => setDiffPage(Number(e.target.value))}
                >
                  {report.pageDiffs.map((p) => (
                    <option key={p.pageIndex} value={p.pageIndex}>
                      Page {p.pageIndex + 1}
                    </option>
                  ))}
                </select>
                {diffResult && (
                  <span className="meta-tag modified">
                    {diffResult.changedPct}% pixels changed
                  </span>
                )}
              </div>

              {!diffResult || diffResult.pageIndex !== diffPage ? (
                <div className="info-card">Rendering visual pixel diff...</div>
              ) : (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                    gap: 8,
                  }}
                >
                  <div className="info-card" style={{ padding: 6, textAlign: 'center' }}>
                    <div style={{ fontSize: 11, marginBottom: 4 }}>Original</div>
                    <img
                      src={diffResult.origUrl}
                      alt="Original page"
                      style={{ width: '100%', borderRadius: 4, border: '1px solid var(--hairline)' }}
                    />
                  </div>
                  <div className="info-card" style={{ padding: 6, textAlign: 'center' }}>
                    <div style={{ fontSize: 11, marginBottom: 4 }}>Exported</div>
                    <img
                      src={diffResult.expUrl}
                      alt="Exported page"
                      style={{ width: '100%', borderRadius: 4, border: '1px solid var(--hairline)' }}
                    />
                  </div>
                  <div className="info-card" style={{ padding: 6, textAlign: 'center' }}>
                    <div style={{ fontSize: 11, marginBottom: 4 }}>Changed Pixels (Red)</div>
                    <img
                      src={diffResult.diffUrl}
                      alt="Pixel diff"
                      style={{ width: '100%', borderRadius: 4, border: '1px solid var(--hairline)' }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'metadata' && (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--hairline-strong)', textAlign: 'left' }}>
                    <th style={{ padding: '6px 8px' }}>Field</th>
                    <th style={{ padding: '6px 8px' }}>Original</th>
                    <th style={{ padding: '6px 8px' }}>Exported</th>
                    <th style={{ padding: '6px 8px' }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {report.metadataDiff.map((m) => (
                    <tr key={m.field} style={{ borderBottom: '1px solid var(--hairline)' }}>
                      <td style={{ padding: '6px 8px', fontWeight: 600 }}>{m.field}</td>
                      <td style={{ padding: '6px 8px' }}>{m.original}</td>
                      <td style={{ padding: '6px 8px' }}>{m.exported}</td>
                      <td style={{ padding: '6px 8px' }}>
                        <span
                          className={`meta-tag ${
                            m.status === 'unchanged' ? 'local' : 'modified'
                          }`}
                        >
                          {m.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'pages' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {report.pageDiffs.map((p) => (
                <div key={p.pageIndex} className="info-card" style={{ fontSize: 12 }}>
                  <div>
                    <strong>Page {p.pageIndex + 1}:</strong> {p.originalOpCount} →{' '}
                    {p.exportedOpCount} content-stream operators
                  </div>
                  <div>
                    Modified Runs: {p.modifiedRuns.length} | Added: {p.addedRuns.length} | Removed:{' '}
                    {p.removedRuns.length}
                  </div>
                  {p.modifiedRuns.map((mr, i) => (
                    <div key={i} style={{ marginTop: 3, color: 'var(--text-secondary)' }}>
                      <code>"{mr.before}"</code> → <code>"{mr.after}"</code>
                    </div>
                  ))}
                  {p.addedFonts.length > 0 && (
                    <div style={{ marginTop: 3, color: 'var(--warning)' }}>
                      Added/Substituted Fonts: {p.addedFonts.join(', ')}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button
            className="tb-btn"
            onClick={() =>
              onDownloadText(
                formatComparisonReportMarkdown(report),
                'pdf-comparison-report.md',
                'text/markdown',
              )
            }
          >
            <Download size={14} />
            <span>Export Markdown</span>
          </button>
          <button
            className="tb-btn"
            onClick={() =>
              onDownloadText(
                JSON.stringify(report, null, 2),
                'pdf-comparison-report.json',
                'application/json',
              )
            }
          >
            <Download size={14} />
            <span>Export JSON</span>
          </button>
          <button className="tb-btn primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
