import { Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { renderPdfPageToCanvas, type PdfJsDocument, type PdfJsViewport } from '../pdf/pdfRenderer';
import type { ParsedPageData } from '../pdf/pdfEngine';
import type {
  PdfAddedImage,
  PdfAddedText,
  PdfAnnotationItem,
  RgbColor,
  TextRunPatch,
} from '../pdf/types';
import type { EditorTool, SelectedItem } from '../state/editorReducer';

function cssFontFromPdf(fontName: string): {
  family: string;
  weight: string;
  style: string;
} {
  const lower = fontName.toLowerCase();
  const weight = lower.includes('bold') ? '700' : '400';
  const style = lower.includes('italic') || lower.includes('oblique') ? 'italic' : 'normal';
  let family = 'Helvetica, Arial, sans-serif';
  if (lower.includes('times') || lower.includes('serif')) {
    family = '"Times New Roman", Times, serif';
  } else if (lower.includes('courier') || lower.includes('mono')) {
    family = '"Courier New", Courier, monospace';
  }
  return { family, weight, style };
}

function rgbCss(c: RgbColor, alpha = 1): string {
  const r = Math.round(c.r * 255);
  const g = Math.round(c.g * 255);
  const b = Math.round(c.b * 255);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

let measureCanvasCtx: CanvasRenderingContext2D | null = null;
function measureTextPx(
  text: string,
  fontSizePx: number,
  cssFont: { family: string; weight: string; style: string },
): number {
  if (typeof document === 'undefined' || !text) return 0;
  if (!measureCanvasCtx) {
    measureCanvasCtx = document.createElement('canvas').getContext('2d');
  }
  if (!measureCanvasCtx) return 0;
  measureCanvasCtx.font = `${cssFont.style} ${cssFont.weight} ${fontSizePx}px ${cssFont.family}`;
  return measureCanvasCtx.measureText(text).width;
}

function sampleCanvasBg(canvas: HTMLCanvasElement | null, vx: number, vy: number): string {
  if (!canvas || canvas.width === 0 || canvas.height === 0) return '#ffffff';
  const ctx = canvas.getContext('2d');
  if (!ctx) return '#ffffff';
  const dpr = window.devicePixelRatio || 1;
  const px = Math.max(0, Math.min(canvas.width - 1, Math.round(vx * dpr)));
  const py = Math.max(0, Math.min(canvas.height - 1, Math.round(vy * dpr)));
  try {
    const data = ctx.getImageData(px, py, 1, 1).data;
    return `rgb(${data[0]}, ${data[1]}, ${data[2]})`;
  } catch {
    return '#ffffff';
  }
}

interface PageWorkspaceProps {
  pdfJsDoc: PdfJsDocument;
  pageData: ParsedPageData;
  displayPageIndex: number;
  origPageIndex: number;
  rotation: number;
  zoom: number;
  activeTool: EditorTool;
  selectedItem: SelectedItem;
  textPatches: Record<number, TextRunPatch>;
  removedImageOps: number[];
  addedTexts: PdfAddedText[];
  addedImages: PdfAddedImage[];
  annotations: PdfAnnotationItem[];
  pendingSignatureDataUrl: string | null;
  pendingSignatureBytes: Uint8Array | null;
  onSetZoom?: (zoom: number) => void;
  onDoubleTapZoom?: () => void;
  canvasRefOut: (canvas: HTMLCanvasElement | null) => void;
  onSelectItem: (item: SelectedItem) => void;
  onPatchTextRun: (origPageIndex: number, opIndex: number, patch: TextRunPatch) => void;
  onAddText: (item: PdfAddedText) => void;
  onUpdateAddedText: (id: string, updates: Partial<PdfAddedText>) => void;
  onUpdateAddedImage: (id: string, updates: Partial<PdfAddedImage>) => void;
  onAddAnnotation: (item: PdfAnnotationItem) => void;
  onSignaturePlaced: () => void;
}

export function PageWorkspace(props: PageWorkspaceProps) {
  const {
    pdfJsDoc,
    pageData,
    displayPageIndex,
    origPageIndex,
    rotation,
    zoom,
    activeTool,
    selectedItem,
    textPatches,
    removedImageOps,
    addedTexts,
    addedImages,
    annotations,
    pendingSignatureDataUrl,
    pendingSignatureBytes,
    onSetZoom,
    onDoubleTapZoom,
    canvasRefOut,
    onSelectItem,
    onPatchTextRun,
    onAddText,
    onUpdateAddedText,
    onUpdateAddedImage,
    onAddAnnotation,
    onSignaturePlaced,
  } = props;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const layerRef = useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState<PdfJsViewport | null>(null);
  const [bgColors, setBgColors] = useState<Record<number, string>>({});
  const [inlineEditOp, setInlineEditOp] = useState<number | null>(null);
  const [inlineDraft, setInlineDraft] = useState('');
  const [pinchScale, setPinchScale] = useState(1);
  const pinchRef = useRef<{ startDist: number; startZoom: number } | null>(null);
  const lastTapRef = useRef<number>(0);

  // Drawing state for highlight, rect, ink
  const [drawStart, setDrawStart] = useState<{ vx: number; vy: number } | null>(null);
  const [drawCurrent, setDrawCurrent] = useState<{ vx: number; vy: number } | null>(null);
  const [inkPoints, setInkPoints] = useState<Array<{ x: number; y: number }>>([]);

  // Dragging state for textRun / addedText / addedImage
  const [dragState, setDragState] = useState<
    | {
        kind: 'addedText' | 'addedImage';
        id: string;
        startPdfX: number;
        startPdfY: number;
        origX: number;
        origY: number;
      }
    | {
        kind: 'textRun';
        origPageIndex: number;
        opIndex: number;
        startPdfX: number;
        startPdfY: number;
        origDx: number;
        origDy: number;
        curDx: number;
        curDy: number;
        hasMoved: boolean;
      }
    | null
  >(null);

  useEffect(() => {
    canvasRefOut(canvasRef.current);
  }, [canvasRefOut]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;

    renderPdfPageToCanvas(pdfJsDoc, origPageIndex + 1, canvas, zoom, rotation)
      .then((vp) => {
        if (cancelled) return;
        setViewport(vp);
        const sampled: Record<number, string> = {};
        for (const run of pageData.textRuns) {
          const [vx1, vy1] = vp.convertToViewportPoint(run.x, run.y - run.height * 0.14);
          const [vx2, vy2] = vp.convertToViewportPoint(
            run.x + run.width,
            run.y + run.height * 0.9,
          );
          const left = Math.min(vx1, vx2);
          const top = Math.min(vy1, vy2);
          sampled[run.opIndex] = sampleCanvasBg(
            canvas,
            Math.max(1, left - 4),
            Math.max(1, top + 2),
          );
        }
        setBgColors(sampled);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [pdfJsDoc, origPageIndex, zoom, rotation, pageData.textRuns]);

  const getLocalCoords = (e: PointerEvent) => {
    const rect = layerRef.current?.getBoundingClientRect();
    if (!rect) return { vx: 0, vy: 0 };
    return { vx: e.clientX - rect.left, vy: e.clientY - rect.top };
  };

  const handleLayerPointerDown = (e: PointerEvent) => {
    if (!viewport) return;
    const { vx, vy } = getLocalCoords(e);
    const [pdfX, pdfY] = viewport.convertToPdfPoint(vx, vy);

    if (activeTool === 'select') {
      onSelectItem(null);
      setInlineEditOp(null);
      const now = Date.now();
      if (now - lastTapRef.current < 300) {
        onDoubleTapZoom?.();
        lastTapRef.current = 0;
      } else {
        lastTapRef.current = now;
      }
      return;
    }

    if (activeTool === 'addText') {
      onAddText({
        id: `txt-${Date.now()}`,
        pageIndex: displayPageIndex,
        text: 'New Text',
        x: pdfX,
        y: pdfY,
        fontFamily: 'Helvetica',
        fontSize: 14,
        color: { r: 0.06, g: 0.09, b: 0.16 },
        alignment: 'left',
        width: 140,
      });
      return;
    }

    if (activeTool === 'note') {
      const noteText = window.prompt('Enter sticky note text:', 'Review note');
      if (noteText !== null) {
        onAddAnnotation({
          id: `note-${Date.now()}`,
          pageIndex: displayPageIndex,
          kind: 'note',
          x: pdfX,
          y: pdfY - 36,
          width: 140,
          height: 36,
          color: { r: 0.98, g: 0.85, b: 0.3 },
          opacity: 0.92,
          text: noteText,
        });
      }
      return;
    }

    if (activeTool === 'signature' && pendingSignatureDataUrl && pendingSignatureBytes) {
      onAddAnnotation({
        id: `sig-${Date.now()}`,
        pageIndex: displayPageIndex,
        kind: 'signature',
        x: pdfX - 75,
        y: pdfY - 25,
        width: 150,
        height: 50,
        color: { r: 0, g: 0, b: 0 },
        opacity: 1,
        imageDataUrl: pendingSignatureDataUrl,
        imageBytes: pendingSignatureBytes,
      });
      onSignaturePlaced();
      return;
    }

    if (activeTool === 'highlight' || activeTool === 'rect' || activeTool === 'redact') {
      setDrawStart({ vx, vy });
      setDrawCurrent({ vx, vy });
      return;
    }

    if (activeTool === 'ink') {
      setInkPoints([{ x: pdfX, y: pdfY }]);
    }
  };

  const handleLayerPointerMove = (e: PointerEvent) => {
    if (!viewport) return;
    const { vx, vy } = getLocalCoords(e);

    if (dragState) {
      const [pdfX, pdfY] = viewport.convertToPdfPoint(vx, vy);
      const deltaX = pdfX - dragState.startPdfX;
      const deltaY = pdfY - dragState.startPdfY;
      if (dragState.kind === 'textRun') {
        if (dragState.hasMoved || Math.hypot(deltaX, deltaY) > 6) {
          setDragState({
            ...dragState,
            curDx: Number((dragState.origDx + deltaX).toFixed(1)),
            curDy: Number((dragState.origDy + deltaY).toFixed(1)),
            hasMoved: true,
          });
        }
      } else if (dragState.kind === 'addedText') {
        onUpdateAddedText(dragState.id, {
          x: dragState.origX + deltaX,
          y: dragState.origY + deltaY,
        });
      } else {
        onUpdateAddedImage(dragState.id, {
          x: dragState.origX + deltaX,
          y: dragState.origY + deltaY,
        });
      }
      return;
    }

    if (drawStart && (activeTool === 'highlight' || activeTool === 'rect' || activeTool === 'redact')) {
      setDrawCurrent({ vx, vy });
    } else if (activeTool === 'ink' && inkPoints.length > 0) {
      const [pdfX, pdfY] = viewport.convertToPdfPoint(vx, vy);
      setInkPoints((prev) => [...prev, { x: pdfX, y: pdfY }]);
    }
  };

  const handleLayerPointerUp = () => {
    if (dragState) {
      if (dragState.kind === 'textRun' && dragState.hasMoved) {
        onPatchTextRun(dragState.origPageIndex, dragState.opIndex, {
          dx: dragState.curDx,
          dy: dragState.curDy,
        });
      }
      setDragState(null);
      return;
    }

    if (!viewport) return;

    if (
      drawStart &&
      drawCurrent &&
      (activeTool === 'highlight' || activeTool === 'rect' || activeTool === 'redact')
    ) {
      const x1 = Math.min(drawStart.vx, drawCurrent.vx);
      const y1 = Math.min(drawStart.vy, drawCurrent.vy);
      const x2 = Math.max(drawStart.vx, drawCurrent.vx);
      const y2 = Math.max(drawStart.vy, drawCurrent.vy);

      if (x2 - x1 > 6 && y2 - y1 > 6) {
        const [p1x, p1y] = viewport.convertToPdfPoint(x1, y2);
        const [p2x, p2y] = viewport.convertToPdfPoint(x2, y1);
        onAddAnnotation({
          id: `${activeTool}-${Date.now()}`,
          pageIndex: displayPageIndex,
          kind: activeTool,
          x: Math.min(p1x, p2x),
          y: Math.min(p1y, p2y),
          width: Math.abs(p2x - p1x),
          height: Math.abs(p2y - p1y),
          color:
            activeTool === 'highlight'
              ? { r: 1, g: 0.92, b: 0.23 }
              : activeTool === 'redact'
                ? { r: 0, g: 0, b: 0 }
                : { r: 0.15, g: 0.39, b: 0.92 },
          opacity: activeTool === 'highlight' ? 0.38 : 1,
        });
      }
      setDrawStart(null);
      setDrawCurrent(null);
      return;
    }

    if (activeTool === 'ink' && inkPoints.length > 1) {
      onAddAnnotation({
        id: `ink-${Date.now()}`,
        pageIndex: displayPageIndex,
        kind: 'ink',
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        color: { r: 0.1, g: 0.1, b: 0.1 },
        opacity: 1,
        paths: [inkPoints],
      });
      setInkPoints([]);
    }
  };

  const commitInlineEdit = (opIndex: number) => {
    onPatchTextRun(origPageIndex, opIndex, { text: inlineDraft });
    setInlineEditOp(null);
  };

  const toBoxStyle = (pdfX: number, pdfY: number, pdfW: number, pdfH: number) => {
    if (!viewport) return { left: 0, top: 0, width: 0, height: 0 };
    const [vx1, vy1] = viewport.convertToViewportPoint(pdfX, pdfY);
    const [vx2, vy2] = viewport.convertToViewportPoint(pdfX + pdfW, pdfY + pdfH);
    return {
      left: Math.min(vx1, vx2),
      top: Math.min(vy1, vy2),
      width: Math.max(12, Math.abs(vx2 - vx1)),
      height: Math.max(12, Math.abs(vy2 - vy1)),
    };
  };

  const pageAddedTexts = addedTexts.filter((t) => t.pageIndex === displayPageIndex);
  const pageAddedImages = addedImages.filter((i) => i.pageIndex === displayPageIndex);
  const pageAnnotations = annotations.filter((a) => a.pageIndex === displayPageIndex);

  return (
    <>
      <div
        className="page-stage"
        style={{
          cursor:
            activeTool === 'select'
              ? 'default'
              : activeTool === 'addText'
                ? 'text'
                : 'crosshair',
          transform: pinchScale !== 1 ? `scale(${pinchScale})` : undefined,
          transformOrigin: 'top center',
        }}
        onTouchStart={(e) => {
          if (e.touches.length === 2) {
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            pinchRef.current = { startDist: Math.hypot(dx, dy), startZoom: zoom };
          }
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 2 && pinchRef.current) {
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            const dist = Math.hypot(dx, dy);
            if (pinchRef.current.startDist > 10) {
              setPinchScale(Math.max(0.5, Math.min(2.5, dist / pinchRef.current.startDist)));
            }
          }
        }}
        onTouchEnd={() => {
          if (pinchRef.current) {
            const targetZoom = Math.max(
              0.35,
              Math.min(4.0, pinchRef.current.startZoom * pinchScale),
            );
            pinchRef.current = null;
            setPinchScale(1);
            onSetZoom?.(targetZoom);
          }
        }}
      >
      <canvas ref={canvasRef} className="page-canvas" />

      <div
        ref={layerRef}
        className="interaction-layer"
        style={{
          touchAction: activeTool === 'select' && !dragState ? 'pan-x pan-y' : 'none',
        }}
        onPointerDown={handleLayerPointerDown}
        onPointerMove={handleLayerPointerMove}
        onPointerUp={handleLayerPointerUp}
      >
        {/* Removed Existing Images Preview */}
        {viewport &&
          pageData.images.map((img) => {
            const isRemoved = removedImageOps.includes(img.opIndex);
            const box = toBoxStyle(img.x, img.y, img.width, img.height);
            const isSelected =
              selectedItem?.kind === 'image' &&
              selectedItem.origPageIndex === origPageIndex &&
              selectedItem.opIndex === img.opIndex;
            if (isRemoved) {
              return (
                <div
                  key={img.id}
                  style={{
                    position: 'absolute',
                    ...box,
                    background: '#ffffff',
                    border: '1px dashed rgba(220,38,38,0.4)',
                  }}
                />
              );
            }
            return (
              <div
                key={img.id}
                onMouseDown={(e) => {
                  if (activeTool !== 'select') return;
                  e.stopPropagation();
                  onSelectItem({ kind: 'image', origPageIndex, opIndex: img.opIndex });
                }}
                style={{
                  position: 'absolute',
                  ...box,
                  border: isSelected ? '2px solid #2563eb' : '1px solid transparent',
                  cursor: activeTool === 'select' ? 'pointer' : 'inherit',
                }}
              />
            );
          })}

        {/* Existing PDF Content-Stream Text Runs */}
        {viewport &&
          pageData.textRuns.map((run) => {
            const patch = textPatches[run.opIndex];
            const isDeleted = Boolean(patch?.deleted);
            const isEdited = Boolean(
              patch &&
                (patch.text !== undefined ||
                  patch.fontFamily !== undefined ||
                  patch.fontSize !== undefined ||
                  patch.color !== undefined ||
                  patch.dx !== undefined ||
                  patch.dy !== undefined),
            );
            const isSelected =
              selectedItem?.kind === 'textRun' &&
              selectedItem.origPageIndex === origPageIndex &&
              selectedItem.opIndex === run.opIndex;

            const isDraggingThis =
              dragState?.kind === 'textRun' && dragState.opIndex === run.opIndex && dragState.hasMoved;
            const dx = isDraggingThis ? dragState.curDx : (patch?.dx ?? 0);
            const dy = isDraggingThis ? dragState.curDy : (patch?.dy ?? 0);
            const showAsEdited = isEdited || isDraggingThis;
            const fontSize = patch?.fontSize ?? run.fontSize;
            const origBox = toBoxStyle(run.x, run.y - run.height * 0.22, run.width, run.height * 1.16);
            const movedBox = toBoxStyle(
              run.x + dx,
              run.y + dy - fontSize * 0.22,
              run.width,
              fontSize * 1.16,
            );
            const cssFont = cssFontFromPdf(
              patch?.fontFamily && patch.fontFamily !== 'Original'
                ? patch.fontFamily
                : run.fontFamily,
            );

            if (inlineEditOp === run.opIndex) {
              const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
              if (isMobile) return null;
              return (
                <input
                  key={run.id}
                  autoFocus
                  className="inline-text-editor"
                  style={{
                    left: movedBox.left,
                    top: movedBox.top,
                    fontSize:
                      typeof window !== 'undefined' && window.innerWidth < 768
                        ? Math.max(16, fontSize * zoom)
                        : fontSize * zoom,
                    fontFamily: cssFont.family,
                    fontWeight: cssFont.weight,
                    fontStyle: cssFont.style,
                    color: rgbCss(patch?.color ?? run.color),
                    width: Math.min(
                      Math.max(movedBox.width + 40, 120),
                      Math.max(80, viewport.width - movedBox.left - 8),
                    ),
                    maxWidth: Math.max(80, viewport.width - movedBox.left - 8),
                  }}
                  value={inlineDraft}
                  onMouseDown={(e) => e.stopPropagation()}
                  onChange={(e) => setInlineDraft(e.target.value)}
                  onBlur={() => commitInlineEdit(run.opIndex)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitInlineEdit(run.opIndex);
                    if (e.key === 'Escape') setInlineEditOp(null);
                  }}
                />
              );
            }

            const bgSample = bgColors[run.opIndex] ?? '#ffffff';

            return (
              <div key={run.id}>
                {/* Mask original position if edited/moved/deleted */}
                {(showAsEdited || isDeleted) && (
                  <div
                    className={`text-run-box ${isDeleted ? 'deleted-preview' : ''}`}
                    style={{
                      left: Math.max(0, origBox.left - 2),
                      top: Math.max(0, origBox.top - 1),
                      width:
                        Math.max(
                          origBox.width,
                          measureTextPx(
                            run.originalText,
                            run.fontSize * zoom,
                            cssFontFromPdf(run.fontFamily),
                          ),
                        ) + 8,
                      height: origBox.height + 2,
                      background: bgSample,
                    }}
                  />
                )}

                {!isDeleted && (
                  <div
                    className={`text-run-box ${isSelected ? 'selected' : ''} ${
                      showAsEdited ? 'edited-preview' : ''
                    }`}
                    style={{
                      ...movedBox,
                      ...(showAsEdited
                        ? {
                            width: 'auto',
                            minWidth: movedBox.width + 6,
                            maxWidth: Math.max(movedBox.width, viewport.width - movedBox.left - 8),
                            minHeight: movedBox.height,
                            height: 'auto',
                            background: bgSample,
                          }
                        : {}),
                      fontSize: fontSize * zoom,
                      fontFamily: cssFont.family,
                      fontWeight: cssFont.weight,
                      fontStyle: cssFont.style,
                      color: showAsEdited ? rgbCss(patch?.color ?? run.color) : 'transparent',
                      cursor: isSelected ? 'move' : 'text',
                    }}
                    onPointerDown={(e) => {
                      if (activeTool !== 'select' || !viewport) return;
                      e.stopPropagation();
                      const wasSelected = isSelected;
                      onSelectItem({
                        kind: 'textRun',
                        origPageIndex,
                        opIndex: run.opIndex,
                      });
                      if (!wasSelected || e.detail >= 2) return;
                      const { vx: lvx, vy: lvy } = getLocalCoords(e);
                      const [px, py] = viewport.convertToPdfPoint(lvx, lvy);
                      setDragState({
                        kind: 'textRun',
                        origPageIndex,
                        opIndex: run.opIndex,
                        startPdfX: px,
                        startPdfY: py,
                        origDx: patch?.dx ?? 0,
                        origDy: patch?.dy ?? 0,
                        curDx: patch?.dx ?? 0,
                        curDy: patch?.dy ?? 0,
                        hasMoved: false,
                      });
                    }}
                    onDoubleClick={(e) => {
                      if (activeTool !== 'select') return;
                      e.stopPropagation();
                      setInlineDraft(patch?.text ?? run.text);
                      setInlineEditOp(run.opIndex);
                    }}
                    title="Click to select, drag to move, double-click to edit inline"
                  >
                    {showAsEdited ? (patch?.text ?? run.text) : ''}
                    {isSelected && (
                      <button
                        type="button"
                        className="desktop-only"
                        style={{
                          position: 'absolute',
                          top: -24,
                          left: 0,
                          height: 20,
                          padding: '0 8px',
                          borderRadius: 4,
                          border: '1px solid var(--accent)',
                          background: 'var(--accent)',
                          color: '#ffffff',
                          fontSize: 11,
                          fontWeight: 600,
                          lineHeight: '18px',
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                          boxShadow: '0 2px 6px rgba(0, 0, 0, 0.16)',
                          zIndex: 20,
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setInlineDraft(patch?.text ?? run.text);
                          setInlineEditOp(run.opIndex);
                        }}
                      >
                        Edit text
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}

        {/* Added Text Blocks */}
        {viewport &&
          pageAddedTexts.map((item) => {
            const [vx, vy] = viewport.convertToViewportPoint(item.x, item.y);
            const isSelected = selectedItem?.kind === 'addedText' && selectedItem.id === item.id;
            const cssFont = cssFontFromPdf(item.fontFamily);
            return (
              <div
                key={item.id}
                onPointerDown={(e) => {
                  if (activeTool !== 'select') return;
                  e.stopPropagation();
                  onSelectItem({ kind: 'addedText', id: item.id });
                  const { vx: lvx, vy: lvy } = getLocalCoords(e);
                  const [px, py] = viewport.convertToPdfPoint(lvx, lvy);
                  setDragState({
                    kind: 'addedText',
                    id: item.id,
                    startPdfX: px,
                    startPdfY: py,
                    origX: item.x,
                    origY: item.y,
                  });
                }}
                style={{
                  position: 'absolute',
                  left: vx,
                  top: vy - item.fontSize * zoom,
                  fontSize: item.fontSize * zoom,
                  fontFamily: cssFont.family,
                  fontWeight: cssFont.weight,
                  fontStyle: cssFont.style,
                  color: rgbCss(item.color),
                  textAlign: item.alignment,
                  minWidth: Math.min(item.width * zoom, Math.max(40, viewport.width - vx - 8)),
                  maxWidth: Math.max(40, viewport.width - vx - 8),
                  whiteSpace: 'pre-wrap',
                  overflowWrap: 'anywhere',
                  lineHeight: 1.25,
                  border: isSelected ? '1.5px solid #2563eb' : '1px dashed rgba(37,99,235,0.35)',
                  padding: '1px 3px',
                  cursor: 'move',
                  background: 'rgba(255,255,255,0.7)',
                }}
              >
                {item.text}
              </div>
            );
          })}

        {/* Added Images */}
        {viewport &&
          pageAddedImages.map((img) => {
            const box = toBoxStyle(img.x, img.y, img.width, img.height);
            const isSelected = selectedItem?.kind === 'addedImage' && selectedItem.id === img.id;
            return (
              <img
                key={img.id}
                src={img.dataUrl}
                alt="Inserted"
                draggable={false}
                onPointerDown={(e) => {
                  if (activeTool !== 'select') return;
                  e.stopPropagation();
                  onSelectItem({ kind: 'addedImage', id: img.id });
                  const { vx: lvx, vy: lvy } = getLocalCoords(e);
                  const [px, py] = viewport.convertToPdfPoint(lvx, lvy);
                  setDragState({
                    kind: 'addedImage',
                    id: img.id,
                    startPdfX: px,
                    startPdfY: py,
                    origX: img.x,
                    origY: img.y,
                  });
                }}
                style={{
                  position: 'absolute',
                  ...box,
                  border: isSelected ? '2px solid #2563eb' : '1px solid transparent',
                  cursor: 'move',
                }}
              />
            );
          })}

        {/* Annotations & Signatures */}
        {viewport &&
          pageAnnotations.map((ann) => {
            const isSelected = selectedItem?.kind === 'annotation' && selectedItem.id === ann.id;
            if (ann.kind === 'ink' && ann.paths) {
              return (
                <svg
                  key={ann.id}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    pointerEvents: 'none',
                  }}
                >
                  {ann.paths.map((stroke, idx) => {
                    const pts = stroke
                      .map((p) => {
                        const [vx, vy] = viewport.convertToViewportPoint(p.x, p.y);
                        return `${vx},${vy}`;
                      })
                      .join(' ');
                    return (
                      <polyline
                        key={idx}
                        fill="none"
                        stroke={rgbCss(ann.color, ann.opacity)}
                        strokeWidth={2 * zoom}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={pts}
                      />
                    );
                  })}
                </svg>
              );
            }

            const box = toBoxStyle(ann.x, ann.y, ann.width, ann.height);
            if (ann.kind === 'signature' && ann.imageDataUrl) {
              return (
                <img
                  key={ann.id}
                  src={ann.imageDataUrl}
                  alt="Signature"
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    onSelectItem({ kind: 'annotation', id: ann.id });
                  }}
                  style={{
                    position: 'absolute',
                    ...box,
                    border: isSelected ? '1.5px solid #2563eb' : '1px solid transparent',
                    cursor: 'pointer',
                  }}
                />
              );
            }

            return (
              <div
                key={ann.id}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  onSelectItem({ kind: 'annotation', id: ann.id });
                }}
                style={{
                  position: 'absolute',
                  ...box,
                  background:
                    ann.kind === 'highlight'
                      ? rgbCss(ann.color, ann.opacity)
                      : ann.kind === 'redact'
                        ? '#000000'
                        : ann.kind === 'note'
                          ? 'rgba(254, 240, 138, 0.92)'
                          : 'transparent',
                  border:
                    ann.kind === 'rect'
                      ? `2px solid ${rgbCss(ann.color)}`
                      : isSelected
                        ? '1.5px solid #2563eb'
                        : ann.kind === 'note'
                          ? '1px solid #d97706'
                          : 'none',
                  padding: ann.kind === 'note' ? 4 : 0,
                  fontSize: 10 * zoom,
                  color: '#1e293b',
                  overflow: 'hidden',
                  cursor: 'pointer',
                }}
              >
                {ann.kind === 'note' ? ann.text : null}
              </div>
            );
          })}

        {/* Active Drawing Preview */}
        {drawStart && drawCurrent && (
          <div
            style={{
              position: 'absolute',
              left: Math.min(drawStart.vx, drawCurrent.vx),
              top: Math.min(drawStart.vy, drawCurrent.vy),
              width: Math.abs(drawCurrent.vx - drawStart.vx),
              height: Math.abs(drawCurrent.vy - drawStart.vy),
              background:
                activeTool === 'highlight'
                  ? 'rgba(255, 235, 59, 0.35)'
                  : activeTool === 'redact'
                    ? 'rgba(0, 0, 0, 0.85)'
                    : 'transparent',
              border: activeTool === 'rect' ? '2px solid #2563eb' : 'none',
              pointerEvents: 'none',
            }}
          />
        )}

        {/* Active Ink Stroke Preview */}
        {viewport && inkPoints.length > 1 && (
          <svg
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              pointerEvents: 'none',
            }}
          >
            <polyline
              fill="none"
              stroke="#111827"
              strokeWidth={2 * zoom}
              strokeLinecap="round"
              strokeLinejoin="round"
              points={inkPoints
                .map((p) => {
                  const [vx, vy] = viewport.convertToViewportPoint(p.x, p.y);
                  return `${vx},${vy}`;
                })
                .join(' ')}
            />
          </svg>
        )}

        {/* Floating Contextual Quick-Bar for Selected Text Run */}
        {viewport &&
          selectedItem?.kind === 'textRun' &&
          selectedItem.origPageIndex === origPageIndex &&
          inlineEditOp !== selectedItem.opIndex &&
          (() => {
            const run = pageData.textRuns.find((r) => r.opIndex === selectedItem.opIndex);
            if (!run) return null;
            const patch = textPatches[run.opIndex];
            if (patch?.deleted) return null;
            const isDraggingThis =
              dragState?.kind === 'textRun' && dragState.opIndex === run.opIndex && dragState.hasMoved;
            const dx = isDraggingThis ? dragState.curDx : (patch?.dx ?? 0);
            const dy = isDraggingThis ? dragState.curDy : (patch?.dy ?? 0);
            const curSize = patch?.fontSize ?? run.fontSize;
            const box = toBoxStyle(
              run.x + dx,
              run.y + dy - curSize * 0.2,
              run.width,
              curSize * 1.15,
            );
            const placeBelow = box.top < 46;
            const maxLeft = Math.max(8, (viewport?.width ?? 600) - 210);
            return (
              <div
                className="floating-quick-bar"
                style={{
                  left: Math.min(maxLeft, Math.max(8, box.left)),
                  top: placeBelow ? box.top + box.height + 6 : box.top - 6,
                  transform: placeBelow ? 'none' : 'translateY(-100%)',
                }}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <button
                  className="fq-btn"
                  title="Edit Text Inline"
                  onClick={() => {
                    setInlineDraft(patch?.text ?? run.text);
                    setInlineEditOp(run.opIndex);
                  }}
                >
                  <Pencil size={12} />
                  <span>Edit</span>
                </button>
                <div className="fq-divider" />
                <button
                  className="fq-btn"
                  title="Decrease Font Size"
                  onClick={() =>
                    onPatchTextRun(origPageIndex, run.opIndex, {
                      fontSize: Math.max(6, Number((curSize - 1).toFixed(1))),
                    })
                  }
                >
                  A−
                </button>
                <span style={{ fontSize: 11, padding: '0 3px', color: '#94a3b8' }}>
                  {Math.round(curSize)}pt
                </span>
                <button
                  className="fq-btn"
                  title="Increase Font Size"
                  onClick={() =>
                    onPatchTextRun(origPageIndex, run.opIndex, {
                      fontSize: Math.min(96, Number((curSize + 1).toFixed(1))),
                    })
                  }
                >
                  A+
                </button>
                <div className="fq-divider" />
                <button
                  className="fq-btn danger"
                  title="Delete Text"
                  onClick={() =>
                    onPatchTextRun(origPageIndex, run.opIndex, { deleted: true })
                  }
                >
                  <Trash2 size={12} />
                </button>
              </div>
            );
          })()}
        </div>
      </div>

      {/* Keyboard-Safe Mobile Text Editor (pinned near top so virtual keyboard never covers it) */}
      {inlineEditOp !== null &&
        typeof window !== 'undefined' &&
        window.innerWidth < 768 && (
          <div className="mobile-text-editor-bar" onPointerDown={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 13 }}>Edit text</strong>
              <button
                className="tb-btn danger-outline"
                style={{ minHeight: 32, padding: '0 10px', fontSize: 12 }}
                onClick={() => {
                  onPatchTextRun(origPageIndex, inlineEditOp, { deleted: true });
                  setInlineEditOp(null);
                }}
              >
                <Trash2 size={13} />
                <span>Delete</span>
              </button>
            </div>
            <textarea
              autoFocus
              className="field-textarea"
              rows={2}
              value={inlineDraft}
              onChange={(e) => setInlineDraft(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button
                className="tb-btn secondary"
                style={{ minHeight: 40, padding: '0 14px' }}
                onClick={() => setInlineEditOp(null)}
              >
                Cancel
              </button>
              <button
                className="tb-btn primary"
                style={{ minHeight: 40, padding: '0 16px' }}
                onClick={() => commitInlineEdit(inlineEditOp)}
              >
                Apply
              </button>
            </div>
          </div>
        )}
    </>
  );
}
