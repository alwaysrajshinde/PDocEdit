import {
  Download,
  EyeOff,
  FolderOpen,
  GitCompare,
  Highlighter,
  ImagePlus,
  Layers,
  Moon,
  MousePointer2,
  PanelLeft,
  PanelRight,
  PenTool,
  Redo2,
  RotateCcw,
  RotateCw,
  ScanText,
  Search,
  Signature,
  Square,
  StickyNote,
  Sun,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import type { EditorTool } from '../state/editorReducer';
import { BrandLogo } from './BrandLogo';

interface TopToolbarProps {
  hasDoc: boolean;
  fileName: string | null;
  isDirty: boolean;
  hasSignatures: boolean;
  canUndo: boolean;
  canRedo: boolean;
  activeTool: EditorTool;
  isOcrRunning: boolean;
  isLeftOpen: boolean;
  isRightOpen: boolean;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onOpenFile: () => void;
  onCloseDoc: () => void;
  onSelectTool: (tool: EditorTool) => void;
  onUndo: () => void;
  onRedo: () => void;
  onRotateLeft: () => void;
  onRotateRight: () => void;
  onToggleFind: () => void;
  onOpenMergeSplit: () => void;
  onRunOcr: () => void;
  onOpenCompare: () => void;
  onOpenExport: () => void;
  onTriggerImageUpload: () => void;
  onOpenSignature: () => void;
}

export function TopToolbar(props: TopToolbarProps) {
  const {
    hasDoc,
    fileName,
    isDirty,
    hasSignatures,
    canUndo,
    canRedo,
    activeTool,
    isOcrRunning,
    isLeftOpen,
    isRightOpen,
    theme,
    onToggleTheme,
    onToggleLeft,
    onToggleRight,
    onOpenFile,
    onCloseDoc,
    onSelectTool,
    onUndo,
    onRedo,
    onRotateLeft,
    onRotateRight,
    onToggleFind,
    onOpenMergeSplit,
    onRunOcr,
    onOpenCompare,
    onOpenExport,
    onTriggerImageUpload,
    onOpenSignature,
  } = props;

  return (
    <header className="top-toolbar">
      <div className="toolbar-group">
        {hasDoc && (
          <button
            className={`tb-btn mobile-only-btn ${isLeftOpen ? 'active' : ''}`}
            onClick={onToggleLeft}
            title="Pages & Outline"
            aria-label="Toggle Pages Sidebar"
          >
            <PanelLeft size={16} strokeWidth={1.75} />
          </button>
        )}

        <div className={`brand-mark ${hasDoc ? 'hide-on-mobile-doc' : ''}`}>
          <div className="brand-glyph">
            <BrandLogo size={28} />
          </div>
          <span className="desktop-only">PDocEdit</span>
        </div>

        <div className="toolbar-divider desktop-only" />

        <button className="tb-btn" onClick={onOpenFile} title="Open PDF (Ctrl+O)">
          <FolderOpen size={16} strokeWidth={1.75} />
          <span className="desktop-only">Open</span>
        </button>

        <button
          className="tb-btn desktop-only"
          onClick={onOpenMergeSplit}
          title="Merge, Split, or Extract PDFs"
        >
          <Layers size={16} strokeWidth={1.75} />
          <span className="compact-label">Merge / Split</span>
        </button>

        {hasDoc && (
          <button
            className="tb-btn desktop-only"
            onClick={onCloseDoc}
            title="Close document & clear memory"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        )}
      </div>

      {hasDoc && (
        <div className="toolbar-tools-desktop">
          <button
            className={`tb-btn ${activeTool === 'select' ? 'active' : ''}`}
            onClick={() => onSelectTool('select')}
            title="Select & Edit Existing Text"
          >
            <MousePointer2 size={16} strokeWidth={1.75} />
            <span className="compact-label">Edit text</span>
          </button>

          <button
            className={`tb-btn ${activeTool === 'addText' ? 'active' : ''}`}
            onClick={() => onSelectTool('addText')}
            title="Insert New Text"
          >
            <Type size={16} strokeWidth={1.75} />
            <span className="compact-label">Add text</span>
          </button>

          <button
            className="tb-btn"
            onClick={onTriggerImageUpload}
            title="Insert Image (PNG/JPEG)"
          >
            <ImagePlus size={16} strokeWidth={1.75} />
            <span className="compact-label">Image</span>
          </button>

          <div className="toolbar-divider" />

          <button
            className={`tb-btn ${activeTool === 'highlight' ? 'active' : ''}`}
            onClick={() => onSelectTool('highlight')}
            title="Highlight Area"
          >
            <Highlighter size={16} strokeWidth={1.75} />
          </button>

          <button
            className={`tb-btn ${activeTool === 'rect' ? 'active' : ''}`}
            onClick={() => onSelectTool('rect')}
            title="Draw Rectangle"
          >
            <Square size={16} strokeWidth={1.75} />
          </button>

          <button
            className={`tb-btn ${activeTool === 'redact' ? 'active' : ''}`}
            onClick={() => onSelectTool('redact')}
            title="Permanent Redact (removes underlying text on export)"
          >
            <EyeOff size={16} strokeWidth={1.75} />
            <span className="compact-label">Redact</span>
          </button>

          <button
            className={`tb-btn ${activeTool === 'note' ? 'active' : ''}`}
            onClick={() => onSelectTool('note')}
            title="Add Sticky Note"
          >
            <StickyNote size={16} strokeWidth={1.75} />
          </button>

          <button
            className={`tb-btn ${activeTool === 'ink' ? 'active' : ''}`}
            onClick={() => onSelectTool('ink')}
            title="Freehand Draw"
          >
            <PenTool size={16} strokeWidth={1.75} />
          </button>

          <button
            className={`tb-btn ${activeTool === 'signature' ? 'active' : ''}`}
            onClick={onOpenSignature}
            title="Add Signature"
          >
            <Signature size={16} strokeWidth={1.75} />
            <span className="compact-label">Sign</span>
          </button>

          <div className="toolbar-divider" />

          <button className="tb-btn" onClick={onToggleFind} title="Find & Replace (Ctrl+F)">
            <Search size={16} strokeWidth={1.75} />
          </button>

          <button className="tb-btn" onClick={onRotateLeft} title="Rotate Page Left 90°">
            <RotateCcw size={16} strokeWidth={1.75} />
          </button>

          <button className="tb-btn" onClick={onRotateRight} title="Rotate Page Right 90°">
            <RotateCw size={16} strokeWidth={1.75} />
          </button>

          <button
            className="tb-btn"
            onClick={onRunOcr}
            disabled={isOcrRunning}
            title="Run Local OCR on Current Page"
          >
            <ScanText size={16} strokeWidth={1.75} />
            <span className="compact-label">{isOcrRunning ? 'OCR...' : 'OCR'}</span>
          </button>
        </div>
      )}

      <div className="toolbar-group">
        {hasDoc && (
          <>
            <div className="doc-title-pill desktop-only" title={fileName ?? undefined}>
              <span className="doc-title-text">{fileName}</span>
            </div>

            {isDirty && <span className="meta-tag modified">Modified</span>}
            {hasSignatures && (
              <span
                className="meta-tag signed desktop-only"
                title="Document has digital signatures; editing invalidates them on export"
              >
                Signed
              </span>
            )}
          </>
        )}

        <span
          className="meta-tag local desktop-only"
          title="Local-only: documents remain in browser memory"
        >
          Local
        </span>

        <button
          className="tb-btn"
          onClick={onToggleTheme}
          title={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
          aria-label="Toggle theme"
        >
          {theme === 'light' ? (
            <Moon size={16} strokeWidth={1.75} />
          ) : (
            <Sun size={16} strokeWidth={1.75} />
          )}
        </button>

        {hasDoc && (
          <>
            <div className="toolbar-divider desktop-only" />

            <button
              className="tb-btn"
              onClick={onUndo}
              disabled={!canUndo}
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
            >
              <Undo2 size={16} strokeWidth={1.75} />
            </button>

            <button
              className="tb-btn"
              onClick={onRedo}
              disabled={!canRedo}
              title="Redo (Ctrl+Y)"
              aria-label="Redo"
            >
              <Redo2 size={16} strokeWidth={1.75} />
            </button>

            <button
              className="tb-btn desktop-only"
              onClick={onOpenCompare}
              title="Compare Original vs Edited PDF & Integrity Report"
            >
              <GitCompare size={16} strokeWidth={1.75} />
              <span className="compact-label">Compare</span>
            </button>

            <button
              className="tb-btn primary"
              onClick={onOpenExport}
              title="Preview Changes & Export PDF (Ctrl+S)"
            >
              <Download size={16} strokeWidth={1.75} />
              <span>Export</span>
            </button>

            <button
              className={`tb-btn mobile-only-btn ${isRightOpen ? 'active' : ''}`}
              onClick={onToggleRight}
              title="Inspector & Metadata"
              aria-label="Toggle Inspector Sidebar"
            >
              <PanelRight size={16} strokeWidth={1.75} />
            </button>
          </>
        )}
      </div>
    </header>
  );
}
