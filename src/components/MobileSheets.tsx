import {
  Camera,
  Check,
  EyeOff,
  FileText,
  GitCompare,
  Highlighter,
  ImagePlus,
  Layers,
  Maximize2,
  Moon,
  MousePointer2,
  Pencil,
  PenTool,
  RotateCw,
  ScanText,
  Search,
  Signature,
  SlidersHorizontal,
  Square,
  StickyNote,
  Sun,
  Trash2,
  Type,
  Wrench,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { EditorTool, SelectedItem } from '../state/editorReducer';

interface MobileBottomDockProps {
  currentPage: number;
  totalPages: number;
  zoom: number;
  isLeftOpen: boolean;
  isRightOpen: boolean;
  isToolsOpen: boolean;
  onTogglePages: () => void;
  onToggleTools: () => void;
  onFitWidth: () => void;
  onToggleInspector: () => void;
}

export function MobileBottomDock({
  currentPage,
  totalPages,
  zoom,
  isLeftOpen,
  isRightOpen,
  isToolsOpen,
  onTogglePages,
  onToggleTools,
  onFitWidth,
  onToggleInspector,
}: MobileBottomDockProps) {
  return (
    <nav className="mobile-bottom-dock" aria-label="Mobile editor navigation">
      <button
        className={`dock-tab-btn ${isLeftOpen ? 'active' : ''}`}
        onClick={onTogglePages}
      >
        <FileText size={18} strokeWidth={1.75} />
        <span>
          Pages ({currentPage + 1}/{totalPages})
        </span>
      </button>

      <button
        className={`dock-tab-btn ${isToolsOpen ? 'active' : ''}`}
        onClick={onToggleTools}
      >
        <Wrench size={18} strokeWidth={1.75} />
        <span>Tools</span>
      </button>

      <button className="dock-tab-btn" onClick={onFitWidth}>
        <Maximize2 size={18} strokeWidth={1.75} />
        <span>Fit ({Math.round(zoom * 100)}%)</span>
      </button>

      <button
        className={`dock-tab-btn ${isRightOpen ? 'active' : ''}`}
        onClick={onToggleInspector}
      >
        <SlidersHorizontal size={18} strokeWidth={1.75} />
        <span>Inspect</span>
      </button>
    </nav>
  );
}

interface MobileContextBarProps {
  selectedItem: SelectedItem;
  currentFontSize?: number;
  onEditInline: () => void;
  onStepFontSize: (delta: number) => void;
  onOpenFormat: () => void;
  onDelete: () => void;
  onClearSelection: () => void;
}

export function MobileContextBar({
  selectedItem,
  currentFontSize,
  onEditInline,
  onStepFontSize,
  onOpenFormat,
  onDelete,
  onClearSelection,
}: MobileContextBarProps) {
  if (!selectedItem) return null;

  return (
    <div className="mobile-context-bar">
      <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
        {selectedItem.kind === 'textRun' && (
          <>
            <button className="fq-btn" onClick={onEditInline}>
              <Pencil size={14} />
              <span>Edit</span>
            </button>
            <button className="fq-btn" onClick={() => onStepFontSize(-1)}>
              A−
            </button>
            <span style={{ fontSize: 12, padding: '0 4px', opacity: 0.8 }}>
              {Math.round(currentFontSize ?? 12)}pt
            </span>
            <button className="fq-btn" onClick={() => onStepFontSize(1)}>
              A+
            </button>
          </>
        )}
        <button className="fq-btn" onClick={onOpenFormat}>
          <SlidersHorizontal size={14} />
          <span>Style</span>
        </button>
        <button className="fq-btn danger" onClick={onDelete}>
          <Trash2 size={14} />
          <span>Delete</span>
        </button>
      </div>
      <button className="fq-btn" onClick={onClearSelection} aria-label="Done">
        <Check size={15} />
      </button>
    </div>
  );
}

interface MobileToolBannerProps {
  activeTool: EditorTool;
  onDone: () => void;
}

const TOOL_HINTS: Partial<Record<EditorTool, string>> = {
  addText: 'Tap anywhere on the page to add text',
  highlight: 'Drag across text to highlight',
  rect: 'Drag on the page to draw a rectangle',
  redact: 'Drag to permanently redact text on export',
  note: 'Tap anywhere to place a sticky note',
  ink: 'Draw directly on the page with your finger',
  signature: 'Tap anywhere to place your signature',
};

export function MobileToolBanner({ activeTool, onDone }: MobileToolBannerProps) {
  if (activeTool === 'select') return null;
  return (
    <div className="mobile-tool-banner">
      <span>{TOOL_HINTS[activeTool] ?? 'Tool active'}</span>
      <button
        className="tb-btn primary"
        style={{ minHeight: 34, padding: '0 12px', fontSize: 12.5 }}
        onClick={onDone}
      >
        Done
      </button>
    </div>
  );
}

interface MobileToolsSheetProps {
  activeTool: EditorTool;
  zoom: number;
  theme: 'light' | 'dark';
  isOcrRunning: boolean;
  onClose: () => void;
  onSelectTool: (tool: EditorTool) => void;
  onTriggerImageUpload: () => void;
  onTriggerCameraScan: () => void;
  onOpenSignature: () => void;
  onRunOcr: () => void;
  onToggleFind: () => void;
  onRotateRight: () => void;
  onOpenMergeSplit: () => void;
  onOpenCompare: () => void;
  onSetZoom: (zoom: number) => void;
  onToggleTheme: () => void;
  onCloseDoc: () => void;
}

export function MobileToolsSheet(props: MobileToolsSheetProps) {
  const {
    activeTool,
    zoom,
    theme,
    isOcrRunning,
    onClose,
    onSelectTool,
    onTriggerImageUpload,
    onTriggerCameraScan,
    onOpenSignature,
    onRunOcr,
    onToggleFind,
    onRotateRight,
    onOpenMergeSplit,
    onOpenCompare,
    onSetZoom,
    onToggleTheme,
    onCloseDoc,
  } = props;

  const pickTool = (t: EditorTool) => {
    onSelectTool(t);
    onClose();
  };

  return (
    <>
      <div className="mobile-sheet-backdrop" onClick={onClose} />
      <div className="mobile-tools-sheet">
        <div className="mobile-sheet-handle" />
        <div className="sidebar-header" style={{ padding: '8px 16px' }}>
          <span>
            Tools &amp; Actions{' '}
            <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 400 }}>
              v{__APP_VERSION__}
            </span>
          </span>
          <button className="icon-mini-btn" onClick={onClose} aria-label="Close tools">
            <X size={16} />
          </button>
        </div>

        <div className="mobile-sheet-body">
          <div className="field-group">
            <span className="field-label">Edit &amp; Insert</span>
            <div className="mobile-tool-grid">
              <button
                className={`mobile-tool-tile ${activeTool === 'select' ? 'active' : ''}`}
                onClick={() => pickTool('select')}
              >
                <MousePointer2 size={18} />
                <span>Edit text</span>
              </button>
              <button
                className={`mobile-tool-tile ${activeTool === 'addText' ? 'active' : ''}`}
                onClick={() => pickTool('addText')}
              >
                <Type size={18} />
                <span>Add text</span>
              </button>
              <button
                className="mobile-tool-tile"
                onClick={() => {
                  onClose();
                  onTriggerImageUpload();
                }}
              >
                <ImagePlus size={18} />
                <span>Image</span>
              </button>
              <button
                className="mobile-tool-tile"
                onClick={() => {
                  onClose();
                  onTriggerCameraScan();
                }}
              >
                <Camera size={18} />
                <span>Scan to PDF</span>
              </button>
              <button
                className="mobile-tool-tile"
                disabled={isOcrRunning}
                onClick={() => {
                  onClose();
                  onRunOcr();
                }}
              >
                <ScanText size={18} />
                <span>{isOcrRunning ? 'OCR...' : 'Local OCR'}</span>
              </button>
            </div>
          </div>

          <div className="field-group">
            <span className="field-label">Annotate &amp; Sign</span>
            <div className="mobile-tool-grid">
              <button
                className={`mobile-tool-tile ${activeTool === 'highlight' ? 'active' : ''}`}
                onClick={() => pickTool('highlight')}
              >
                <Highlighter size={18} />
                <span>Highlight</span>
              </button>
              <button
                className={`mobile-tool-tile ${activeTool === 'rect' ? 'active' : ''}`}
                onClick={() => pickTool('rect')}
              >
                <Square size={18} />
                <span>Rectangle</span>
              </button>
              <button
                className={`mobile-tool-tile ${activeTool === 'redact' ? 'active' : ''}`}
                onClick={() => pickTool('redact')}
              >
                <EyeOff size={18} />
                <span>Redact</span>
              </button>
              <button
                className={`mobile-tool-tile ${activeTool === 'note' ? 'active' : ''}`}
                onClick={() => pickTool('note')}
              >
                <StickyNote size={18} />
                <span>Note</span>
              </button>
              <button
                className={`mobile-tool-tile ${activeTool === 'ink' ? 'active' : ''}`}
                onClick={() => pickTool('ink')}
              >
                <PenTool size={18} />
                <span>Draw</span>
              </button>
              <button
                className="mobile-tool-tile"
                onClick={() => {
                  onClose();
                  onOpenSignature();
                }}
              >
                <Signature size={18} />
                <span>Sign</span>
              </button>
            </div>
          </div>

          <div className="field-group">
            <span className="field-label">Document &amp; View</span>
            <div className="mobile-tool-grid">
              <button
                className="mobile-tool-tile"
                onClick={() => {
                  onClose();
                  onToggleFind();
                }}
              >
                <Search size={18} />
                <span>Find</span>
              </button>
              <button
                className="mobile-tool-tile"
                onClick={() => {
                  onRotateRight();
                  onClose();
                }}
              >
                <RotateCw size={18} />
                <span>Rotate 90°</span>
              </button>
              <button
                className="mobile-tool-tile"
                onClick={() => {
                  onClose();
                  onOpenMergeSplit();
                }}
              >
                <Layers size={18} />
                <span>Merge / Split</span>
              </button>
              <button
                className="mobile-tool-tile"
                onClick={() => {
                  onClose();
                  onOpenCompare();
                }}
              >
                <GitCompare size={18} />
                <span>Compare</span>
              </button>
              <button
                className="mobile-tool-tile"
                onClick={() => onSetZoom(zoom + 0.2)}
              >
                <ZoomIn size={18} />
                <span>Zoom in</span>
              </button>
              <button
                className="mobile-tool-tile"
                onClick={() => onSetZoom(zoom - 0.2)}
              >
                <ZoomOut size={18} />
                <span>Zoom out</span>
              </button>
              <button
                className="mobile-tool-tile"
                onClick={() => {
                  onToggleTheme();
                  onClose();
                }}
              >
                {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
                <span>{theme === 'light' ? 'Dark' : 'Light'}</span>
              </button>
              <button
                className="mobile-tool-tile"
                style={{ color: 'var(--danger)' }}
                onClick={() => {
                  onClose();
                  onCloseDoc();
                }}
              >
                <X size={18} />
                <span>Close PDF</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
