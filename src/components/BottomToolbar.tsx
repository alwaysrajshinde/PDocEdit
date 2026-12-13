import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Maximize2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

const ZOOM_PRESETS = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 3.0];

interface BottomToolbarProps {
  currentPage: number;
  totalPages: number;
  zoom: number;
  onSetPage: (page: number) => void;
  onSetZoom: (zoom: number) => void;
  onFitWidth: () => void;
}

export function BottomToolbar({
  currentPage,
  totalPages,
  zoom,
  onSetPage,
  onSetZoom,
  onFitWidth,
}: BottomToolbarProps) {
  return (
    <footer className="bottom-toolbar">
      <div className="toolbar-group">
        <button
          className="tb-btn desktop-only"
          disabled={currentPage <= 0}
          onClick={() => onSetPage(0)}
          title="First Page"
        >
          <ChevronsLeft size={15} />
        </button>
        <button
          className="tb-btn"
          disabled={currentPage <= 0}
          onClick={() => onSetPage(currentPage - 1)}
          title="Previous Page"
        >
          <ChevronLeft size={15} />
        </button>

        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, margin: '0 4px' }}>
          <span className="desktop-only">Page</span>
          <input
            type="number"
            className="page-jump-input"
            min={1}
            max={Math.max(1, totalPages)}
            value={totalPages > 0 ? currentPage + 1 : 0}
            disabled={totalPages === 0}
            onChange={(e) => {
              const val = parseInt(e.target.value, 10);
              if (!Number.isNaN(val)) {
                onSetPage(Math.max(0, Math.min(totalPages - 1, val - 1)));
              }
            }}
          />
          <span>/ {totalPages}</span>
        </span>

        <button
          className="tb-btn"
          disabled={currentPage >= totalPages - 1}
          onClick={() => onSetPage(currentPage + 1)}
          title="Next Page"
        >
          <ChevronRight size={15} />
        </button>
        <button
          className="tb-btn desktop-only"
          disabled={currentPage >= totalPages - 1}
          onClick={() => onSetPage(totalPages - 1)}
          title="Last Page"
        >
          <ChevronsRight size={15} />
        </button>
      </div>

      <div className="toolbar-group">
        <button
          className="tb-btn"
          onClick={() => onSetZoom(zoom - 0.15)}
          disabled={zoom <= 0.25}
          title="Zoom Out (Ctrl+-)"
          aria-label="Zoom out"
        >
          <ZoomOut size={15} />
        </button>
        <select
          className="zoom-select"
          value={ZOOM_PRESETS.includes(Number(zoom.toFixed(2))) ? zoom.toFixed(2) : 'custom'}
          onChange={(e) => {
            const val = parseFloat(e.target.value);
            if (!Number.isNaN(val)) onSetZoom(val);
          }}
          aria-label="Zoom level"
        >
          {!ZOOM_PRESETS.includes(Number(zoom.toFixed(2))) && (
            <option value="custom">{Math.round(zoom * 100)}%</option>
          )}
          {ZOOM_PRESETS.map((p) => (
            <option key={p} value={p.toFixed(2)}>
              {Math.round(p * 100)}%
            </option>
          ))}
        </select>
        <button
          className="tb-btn"
          onClick={() => onSetZoom(zoom + 0.15)}
          disabled={zoom >= 4.0}
          title="Zoom In (Ctrl+=)"
          aria-label="Zoom in"
        >
          <ZoomIn size={15} />
        </button>
        <button
          className="tb-btn"
          onClick={onFitWidth}
          title="Fit page to viewport width"
        >
          <Maximize2 size={14} />
          <span className="desktop-only">Fit</span>
        </button>
        <span
          className="mono desktop-only"
          style={{
            fontSize: 11,
            color: 'var(--text-muted)',
            marginLeft: 8,
            paddingLeft: 8,
            borderLeft: '1px solid var(--hairline)',
          }}
          title={`Build ${__BUILD_TIME__} UTC`}
        >
          v{__APP_VERSION__}
        </span>
      </div>
    </footer>
  );
}
