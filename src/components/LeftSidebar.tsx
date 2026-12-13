import { ArrowDown, ArrowUp, BookOpen, FileText, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { renderThumbnailDataUrl, type PdfJsDocument } from '../pdf/pdfRenderer';
import type { PdfOutlineItem } from '../pdf/types';

interface ThumbnailCardProps {
  pdfJsDoc: PdfJsDocument;
  origPageIndex: number;
  displayIndex: number;
  totalPages: number;
  rotation: number;
  isActive: boolean;
  onSelect: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
}

function ThumbnailCard({
  pdfJsDoc,
  origPageIndex,
  displayIndex,
  totalPages,
  rotation,
  isActive,
  onSelect,
  onMoveUp,
  onMoveDown,
  onDelete,
}: ThumbnailCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [thumbUrl, setThumbUrl] = useState<string>('');
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setIsVisible(true);
        }
      },
      { rootMargin: '150px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isVisible) return;
    let cancelled = false;
    renderThumbnailDataUrl(pdfJsDoc, origPageIndex + 1, 140, rotation)
      .then((url) => {
        if (!cancelled) setThumbUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [pdfJsDoc, origPageIndex, rotation, isVisible]);

  return (
    <div
      ref={cardRef}
      className={`thumb-card ${isActive ? 'active' : ''}`}
      onClick={onSelect}
    >
      <div className="thumb-img-wrap">
        {thumbUrl ? (
          <img src={thumbUrl} alt={`Page ${displayIndex + 1}`} />
        ) : (
          <span style={{ fontSize: 11, color: '#94a3b8' }}>Page {displayIndex + 1}</span>
        )}
      </div>
      <div className="thumb-footer">
        <span>
          Page {displayIndex + 1}
          {rotation !== 0 ? ` (${rotation}°)` : ''}
        </span>
        <div className="thumb-actions" onClick={(e) => e.stopPropagation()}>
          <button
            className="icon-mini-btn"
            disabled={displayIndex === 0}
            onClick={onMoveUp}
            title="Move Page Up"
          >
            <ArrowUp size={12} />
          </button>
          <button
            className="icon-mini-btn"
            disabled={displayIndex === totalPages - 1}
            onClick={onMoveDown}
            title="Move Page Down"
          >
            <ArrowDown size={12} />
          </button>
          <button
            className="icon-mini-btn danger"
            disabled={totalPages <= 1}
            onClick={onDelete}
            title="Delete Page"
          >
            <Trash2 size={12} />
          </button>
        </div>
      </div>
    </div>
  );
}

interface LeftSidebarProps {
  pdfJsDoc: PdfJsDocument | null;
  pageOrder: number[];
  pageRotations: Record<number, number>;
  currentPage: number;
  outline: PdfOutlineItem[];
  isOpen?: boolean;
  onCloseDrawer?: () => void;
  onSelectPage: (index: number) => void;
  onReorderPage: (fromIndex: number, toIndex: number) => void;
  onDeletePage: (index: number) => void;
}

export function LeftSidebar({
  pdfJsDoc,
  pageOrder,
  pageRotations,
  currentPage,
  outline,
  isOpen = false,
  onCloseDrawer,
  onSelectPage,
  onReorderPage,
  onDeletePage,
}: LeftSidebarProps) {
  const [tab, setTab] = useState<'pages' | 'outline'>('pages');

  const renderOutlineItems = (items: PdfOutlineItem[], depth = 0) =>
    items.map((item, idx) => (
      <div key={`${depth}-${idx}`}>
        <button
          className="tb-btn"
          style={{
            width: '100%',
            minWidth: 0,
            overflow: 'hidden',
            justifyContent: 'flex-start',
            paddingLeft: 10 + depth * 12,
            fontSize: 12,
            height: 28,
            textAlign: 'left',
          }}
          disabled={item.pageIndex === null}
          onClick={() => {
            if (item.pageIndex !== null) {
              const displayIdx = pageOrder.indexOf(item.pageIndex);
              if (displayIdx >= 0) onSelectPage(displayIdx);
            }
          }}
          title={item.title}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {item.title}
          </span>
        </button>
        {item.children.length > 0 && renderOutlineItems(item.children, depth + 1)}
      </div>
    ));

  return (
    <aside className={`left-sidebar ${isOpen ? 'open' : ''}`}>
      <div className="sidebar-header" style={{ padding: '6px 8px' }}>
        <div className="seg-control" style={{ flex: 1, minWidth: 0, gridTemplateColumns: '1fr 1fr' }}>
          <button
            className={`seg-btn ${tab === 'pages' ? 'active' : ''}`}
            style={{ fontSize: 11.5, gap: 4 }}
            onClick={() => setTab('pages')}
          >
            <FileText size={12} />
            <span>Pages ({pageOrder.length})</span>
          </button>
          <button
            className={`seg-btn ${tab === 'outline' ? 'active' : ''}`}
            style={{ fontSize: 11.5, gap: 4 }}
            onClick={() => setTab('outline')}
          >
            <BookOpen size={12} />
            <span>Outline</span>
          </button>
        </div>
        {onCloseDrawer && (
          <button
            className="icon-mini-btn mobile-only-btn"
            onClick={onCloseDrawer}
            aria-label="Close pages drawer"
          >
            <X size={15} />
          </button>
        )}
      </div>

      {tab === 'pages' ? (
        <div className="thumbnail-list">
          {pdfJsDoc &&
            pageOrder.map((origIdx, displayIdx) => (
              <ThumbnailCard
                key={`${origIdx}-${displayIdx}`}
                pdfJsDoc={pdfJsDoc}
                origPageIndex={origIdx}
                displayIndex={displayIdx}
                totalPages={pageOrder.length}
                rotation={pageRotations[origIdx] ?? 0}
                isActive={displayIdx === currentPage}
                onSelect={() => onSelectPage(displayIdx)}
                onMoveUp={() => onReorderPage(displayIdx, displayIdx - 1)}
                onMoveDown={() => onReorderPage(displayIdx, displayIdx + 1)}
                onDelete={() => onDeletePage(displayIdx)}
              />
            ))}
        </div>
      ) : (
        <div className="thumbnail-list" style={{ gap: 2 }}>
          {outline.length > 0 ? (
            renderOutlineItems(outline)
          ) : (
            <div className="info-card" style={{ fontSize: 12 }}>
              This PDF has no document outline / bookmarks.
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
