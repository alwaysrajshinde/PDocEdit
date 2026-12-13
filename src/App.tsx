import { Camera, FileUp, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useReducer, useRef, useState, type DragEvent } from 'react';
import { BottomToolbar } from './components/BottomToolbar';
import { BrandLogo } from './components/BrandLogo';
import { LeftSidebar } from './components/LeftSidebar';
import {
  MobileBottomDock,
  MobileContextBar,
  MobileToolBanner,
  MobileToolsSheet,
} from './components/MobileSheets';
import {
  ComparisonModal,
  ExportModal,
  FindReplaceBar,
  MergeSplitModal,
  PasswordModal,
  SignatureModal,
  type FindStatus,
} from './components/Modals';
import { PageWorkspace } from './components/PageWorkspace';
import { RightSidebar } from './components/RightSidebar';
import { TopToolbar } from './components/TopToolbar';
import {
  comparePdfDocuments,
  type DocumentComparisonReport,
} from './pdf/comparisonEngine';
import { inspectPdfMetadataAndStructure } from './pdf/metadataInspector';
import { runLocalOcrOnCanvas } from './pdf/ocrService';
import { createPdfFromImages, exportPdfDocument, parsePdfDocument } from './pdf/pdfEngine';
import {
  extractPdfOutline,
  loadPdfJsDocument,
  type PdfJsDocument,
} from './pdf/pdfRenderer';
import { createSamplePdfBytes } from './pdf/samplePdf';
import { editorReducer, initialEditorState, type SelectedItem } from './state/editorReducer';

function triggerDownload(bytes: Uint8Array, filename: string) {
  const blob = new Blob([bytes.slice().buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function App() {
  const [state, dispatch] = useReducer(editorReducer, initialEditorState);
  const [pdfJsDoc, setPdfJsDoc] = useState<PdfJsDocument | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Modals & Floating Bars
  const [showFind, setShowFind] = useState(false);
  const [showMergeSplit, setShowMergeSplit] = useState(false);
  const [showSignature, setShowSignature] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [comparisonState, setComparisonState] = useState<{
    report: DocumentComparisonReport;
    exportedBytes: Uint8Array;
  } | null>(null);
  const [leftDrawerOpen, setLeftDrawerOpen] = useState(false);
  const [rightDrawerOpen, setRightDrawerOpen] = useState(false);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [mobileEditState, setMobileEditState] = useState<{
    origPageIndex: number;
    opIndex: number;
    draft: string;
  } | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('pdf-studio-theme');
    return saved === 'dark' ? 'dark' : 'light';
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('pdf-studio-theme', theme);
  }, [theme]);

  // Password prompt state
  const [pendingPwFile, setPendingPwFile] = useState<{
    name: string;
    bytes: Uint8Array;
    error?: string;
  } | null>(null);

  // Signature placement state
  const [pendingSig, setPendingSig] = useState<{
    dataUrl: string;
    bytes: Uint8Array;
  } | null>(null);

  // OCR state
  const [isOcrRunning, setIsOcrRunning] = useState(false);
  const [ocrProgressText, setOcrProgressText] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const activeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const workspaceRef = useRef<HTMLElement | null>(null);
  const findCursorRef = useRef<number>(-1);
  const lastFindQueryRef = useRef<{ find: string; matchCase: boolean } | null>(null);

  const handleCanvasRefOut = useCallback((c: HTMLCanvasElement | null) => {
    activeCanvasRef.current = c;
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3800);
  }, []);

  const loadPdfFromBytes = useCallback(
    async (bytes: Uint8Array, fileName: string, password?: string) => {
      try {
        const [{ doc }, parsedDoc, inspection] = await Promise.all([
          loadPdfJsDocument(bytes, password),
          parsePdfDocument(bytes),
          inspectPdfMetadataAndStructure(bytes),
        ]);
        const outline = await extractPdfOutline(doc);

        setPdfJsDoc((prev) => {
          if (prev) prev.cleanup().catch(() => {});
          return doc;
        });

        dispatch({
          type: 'LOAD_DOCUMENT',
          fileName,
          bytes,
          parsedDoc,
          inspection,
          outline,
        });
        if (parsedDoc.pages[0]) {
          const w = window.innerWidth;
          const sidebarW = w >= 1024 ? 240 + 296 : 0;
          const availW = Math.max(260, w - sidebarW - 44);
          const pageW = parsedDoc.pages[0].info.width;
          const targetZoom = pageW * 1.15 > availW ? Math.max(0.35, availW / pageW) : 1.15;
          dispatch({ type: 'SET_ZOOM', zoom: targetZoom });
        }
        setPendingPwFile(null);
        showToast(`Loaded "${fileName}" (${parsedDoc.pageCount} pages)`);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.toLowerCase().includes('password') ||
          (typeof err === 'object' && err !== null && 'name' in err && (err as { name: string }).name === 'PasswordException')
        ) {
          setPendingPwFile({
            name: fileName,
            bytes,
            error: password ? 'Incorrect password. Please try again.' : undefined,
          });
        } else {
          showToast(`Failed to open PDF: ${msg}`);
        }
      }
    },
    [showToast],
  );

  const handleOpenFile = async (file: File) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    await loadPdfFromBytes(bytes, file.name);
  };

  const handleCloseDoc = useCallback(() => {
    if (pdfJsDoc) {
      pdfJsDoc.cleanup().catch(() => {});
      setPdfJsDoc(null);
    }
    for (const img of state.addedImages) {
      if (img.dataUrl.startsWith('blob:')) URL.revokeObjectURL(img.dataUrl);
    }
    dispatch({ type: 'CLOSE_DOCUMENT' });
    setShowFind(false);
    setShowExport(false);
    setMobileToolsOpen(false);
    setLeftDrawerOpen(false);
    setRightDrawerOpen(false);
    setMobileEditState(null);
    showToast('Document closed and cleared from memory');
  }, [pdfJsDoc, state.addedImages, showToast]);

  // Ensure temporary document buffers are wiped on tab close and warn if unsaved
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (state.isDirty) {
        e.preventDefault();
        e.returnValue = '';
      }
      if (state.originalBytes) {
        state.originalBytes.fill(0);
      }
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [state.originalBytes, state.isDirty]);

  // Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      if (e.key === 'Escape') {
        setShowFind(false);
        setShowExport(false);
        setShowSignature(false);
        setShowMergeSplit(false);
        setComparisonState(null);
        setMobileToolsOpen(false);
        setLeftDrawerOpen(false);
        setRightDrawerOpen(false);
        setMobileEditState(null);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        fileInputRef.current?.click();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && state.parsedDoc) {
        e.preventDefault();
        setShowExport(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && state.parsedDoc) {
        e.preventDefault();
        setShowFind((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && !isInput) {
        e.preventDefault();
        dispatch({ type: 'UNDO' });
      } else if (
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'z')
      ) {
        if (!isInput) {
          e.preventDefault();
          dispatch({ type: 'REDO' });
        }
      } else if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        dispatch({ type: 'SET_ZOOM', zoom: state.zoom + 0.15 });
      } else if ((e.ctrlKey || e.metaKey) && e.key === '-') {
        e.preventDefault();
        dispatch({ type: 'SET_ZOOM', zoom: state.zoom - 0.15 });
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !isInput && state.selectedItem) {
        e.preventDefault();
        const sel = state.selectedItem;
        if (sel.kind === 'textRun') {
          dispatch({
            type: 'PATCH_TEXT_RUN',
            origPageIndex: sel.origPageIndex,
            opIndex: sel.opIndex,
            patch: { deleted: true },
          });
        } else if (sel.kind === 'addedText') {
          dispatch({ type: 'DELETE_ADDED_TEXT', id: sel.id });
        } else if (sel.kind === 'addedImage') {
          dispatch({ type: 'DELETE_ADDED_IMAGE', id: sel.id });
        } else if (sel.kind === 'image') {
          dispatch({
            type: 'REMOVE_EXISTING_IMAGE',
            origPageIndex: sel.origPageIndex,
            opIndex: sel.opIndex,
          });
        } else if (sel.kind === 'annotation') {
          dispatch({ type: 'DELETE_ANNOTATION', id: sel.id });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [state.parsedDoc, state.zoom, state.selectedItem]);

  type FindTargetItem =
    | { kind: 'textRun'; origPageIndex: number; opIndex: number }
    | { kind: 'addedText'; id: string };

  const collectFindMatches = (
    find: string,
    matchCase: boolean
  ): Array<{ displayPage: number; item: FindTargetItem; text: string }> => {
    if (!state.parsedDoc || !find) return [];
    const needle = matchCase ? find : find.toLowerCase();
    const matches: Array<{ displayPage: number; item: FindTargetItem; text: string }> = [];

    state.pageOrder.forEach((origIdx, displayIdx) => {
      const page = state.parsedDoc!.pages[origIdx];
      if (!page) return;
      for (const run of page.textRuns) {
        const patch = state.textPatches[origIdx]?.[run.opIndex];
        if (patch?.deleted) continue;
        const txt = patch?.text ?? run.text;
        const hay = matchCase ? txt : txt.toLowerCase();
        if (hay.includes(needle)) {
          matches.push({
            displayPage: displayIdx,
            item: { kind: 'textRun', origPageIndex: origIdx, opIndex: run.opIndex },
            text: txt,
          });
        }
      }
      for (const added of state.addedTexts) {
        if (added.pageIndex !== origIdx) continue;
        const hay = matchCase ? added.text : added.text.toLowerCase();
        if (hay.includes(needle)) {
          matches.push({
            displayPage: displayIdx,
            item: { kind: 'addedText', id: added.id },
            text: added.text,
          });
        }
      }
    });

    return matches;
  };

  const focusFindMatch = (match: { displayPage: number; item: SelectedItem }) => {
    if (state.activeTool !== 'select') {
      dispatch({ type: 'SET_TOOL', tool: 'select' });
    }
    dispatch({ type: 'SET_CURRENT_PAGE', page: match.displayPage });
    dispatch({ type: 'SELECT_ITEM', item: match.item });
  };

  const handleFind = (find: string, matchCase: boolean, direction: 1 | -1): FindStatus => {
    if (
      !lastFindQueryRef.current ||
      lastFindQueryRef.current.find !== find ||
      lastFindQueryRef.current.matchCase !== matchCase
    ) {
      findCursorRef.current = -1;
      lastFindQueryRef.current = { find, matchCase };
    }

    const matches = collectFindMatches(find, matchCase);
    if (matches.length === 0) {
      findCursorRef.current = -1;
      return { total: 0, current: 0 };
    }

    const nextIdx =
      direction === 1
        ? (findCursorRef.current + 1) % matches.length
        : findCursorRef.current <= 0
          ? matches.length - 1
          : findCursorRef.current - 1;
    findCursorRef.current = nextIdx;
    focusFindMatch(matches[nextIdx]);
    return { total: matches.length, current: nextIdx + 1 };
  };

  const handleReplaceCurrent = (
    find: string,
    replace: string,
    matchCase: boolean
  ): FindStatus => {
    if (
      !lastFindQueryRef.current ||
      lastFindQueryRef.current.find !== find ||
      lastFindQueryRef.current.matchCase !== matchCase
    ) {
      findCursorRef.current = -1;
      lastFindQueryRef.current = { find, matchCase };
    }

    const matches = collectFindMatches(find, matchCase);
    if (matches.length === 0) {
      findCursorRef.current = -1;
      return { total: 0, current: 0 };
    }

    const selectedIdx = state.selectedItem
      ? matches.findIndex((m) => {
          if (m.item.kind === 'textRun' && state.selectedItem?.kind === 'textRun') {
            return (
              m.item.origPageIndex === state.selectedItem.origPageIndex &&
              m.item.opIndex === state.selectedItem.opIndex
            );
          }
          if (m.item.kind === 'addedText' && state.selectedItem?.kind === 'addedText') {
            return m.item.id === state.selectedItem.id;
          }
          return false;
        })
      : -1;

    const targetIdx =
      selectedIdx >= 0
        ? selectedIdx
        : findCursorRef.current >= 0 && findCursorRef.current < matches.length
          ? findCursorRef.current
          : 0;

    const targetMatch = matches[targetIdx];
    dispatch({
      type: 'REPLACE_ONE_TEXT',
      target: targetMatch.item,
      find,
      replace,
      matchCase,
    });

    const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const singleRegex = new RegExp(escaped, matchCase ? '' : 'i');
    const updatedText = targetMatch.text.replace(singleRegex, () => replace);
    const stillMatches = singleRegex.test(updatedText);

    if (stillMatches) {
      findCursorRef.current = targetIdx;
      focusFindMatch(targetMatch);
      return { total: matches.length, current: targetIdx + 1 };
    }

    const remainingTotal = matches.length - 1;
    if (remainingTotal === 0) {
      findCursorRef.current = -1;
      return { total: 0, current: 0 };
    }

    const nextOldIdx = (targetIdx + 1) % matches.length;
    const nextNewIdx = targetIdx % remainingTotal;
    findCursorRef.current = nextNewIdx;
    focusFindMatch(matches[nextOldIdx]);
    return { total: remainingTotal, current: nextNewIdx + 1 };
  };

  const handleReplaceAll = (find: string, replace: string, matchCase: boolean): number => {
    const matches = collectFindMatches(find, matchCase);
    if (matches.length === 0) {
      showToast(`No matches found for "${find}"`);
      return 0;
    }
    const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const globalRegex = new RegExp(escaped, matchCase ? 'g' : 'gi');
    let totalOccurrences = 0;
    for (const m of matches) {
      const found = m.text.match(globalRegex);
      if (found) totalOccurrences += found.length;
    }
    dispatch({ type: 'REPLACE_ALL_TEXT', find, replace, matchCase });
    findCursorRef.current = -1;
    showToast(
      `Replaced ${totalOccurrences} occurrence${totalOccurrences === 1 ? '' : 's'} of "${find}"`
    );
    return totalOccurrences;
  };

  const handleRunOcr = async () => {
    if (!state.parsedDoc || !activeCanvasRef.current) return;
    const origIdx = state.pageOrder[state.currentPage];
    const pageData = state.parsedDoc.pages[origIdx];
    if (!pageData) return;

    setIsOcrRunning(true);
    try {
      const blocks = await runLocalOcrOnCanvas(
        activeCanvasRef.current,
        state.currentPage,
        pageData.info.width,
        pageData.info.height,
        (_, status) => setOcrProgressText(status),
      );
      for (const b of blocks) {
        dispatch({ type: 'ADD_TEXT', item: b });
      }
      showToast(`Local OCR extracted ${blocks.length} editable text block(s)`);
    } catch (err) {
      showToast(`OCR failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsOcrRunning(false);
      setOcrProgressText(null);
    }
  };

  const buildExportResult = async () => {
    if (!state.originalBytes) throw new Error('No document loaded');
    const patchesMap = new Map<number, Map<number, (typeof state.textPatches)[number][number]>>();
    for (const [pKey, opObj] of Object.entries(state.textPatches)) {
      const inner = new Map<number, (typeof state.textPatches)[number][number]>();
      for (const [opKey, patch] of Object.entries(opObj)) {
        inner.set(Number(opKey), patch);
      }
      patchesMap.set(Number(pKey), inner);
    }

    const rotMap = new Map<number, number>();
    for (const [k, v] of Object.entries(state.pageRotations)) {
      rotMap.set(Number(k), v);
    }

    const removedImgMap = new Map<number, Set<number>>();
    for (const [k, arr] of Object.entries(state.removedImageOps)) {
      removedImgMap.set(Number(k), new Set(arr));
    }

    return exportPdfDocument({
      originalBytes: state.originalBytes,
      pageOrder: state.pageOrder,
      pageRotations: rotMap,
      textPatches: patchesMap,
      removedImageOps: removedImgMap,
      addedTexts: state.addedTexts,
      addedImages: state.addedImages,
      annotations: state.annotations,
      metadata: state.metadata,
      metadataEdits: state.metadataEdits,
      updateModDate: state.updateModDate,
      stripPrivacyMetadata: state.stripPrivacyMetadata,
    });
  };

  const handleOpenCompare = async () => {
    if (!state.originalBytes) return;
    try {
      showToast('Generating comparison & integrity report...');
      const { bytes: exportedBytes } = await buildExportResult();
      const report = await comparePdfDocuments(state.originalBytes, exportedBytes);
      setComparisonState({ report, exportedBytes });
    } catch (err) {
      showToast(`Comparison failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleConfirmExport = async () => {
    if (!state.originalBytes || !state.fileName) return;
    setIsExporting(true);
    try {
      const { bytes, substitutions } = await buildExportResult();

      dispatch({ type: 'SET_SUBSTITUTIONS', notices: substitutions });
      dispatch({ type: 'MARK_SAVED' });

      const outName = state.fileName.replace(/\.pdf$/i, '') + '-edited.pdf';
      triggerDownload(bytes, outName);
      setShowExport(false);
      showToast(
        substitutions.length > 0
          ? `Exported "${outName}" (${substitutions.length} font substitution(s))`
          : `Exported "${outName}" successfully`,
      );
    } catch (err) {
      showToast(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleDrop = async (e: DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type === 'application/pdf') {
      await handleOpenFile(file);
    }
  };

  const modifiedRunsCount = Object.values(state.textPatches).reduce(
    (acc, p) => acc + Object.keys(p).length,
    0,
  );
  const addedItemsCount =
    state.addedTexts.length + state.addedImages.length + state.annotations.length;

  const currentOrigIdx = state.pageOrder[state.currentPage] ?? 0;
  const currentPageData = state.parsedDoc?.pages[currentOrigIdx];

  const handleFitWidth = useCallback(() => {
    if (!currentPageData || !workspaceRef.current) return;
    const availW = Math.max(240, workspaceRef.current.clientWidth - 40);
    const rot = (state.pageRotations[currentOrigIdx] ?? currentPageData.info.rotation) % 180;
    const pageW = rot === 90 ? currentPageData.info.height : currentPageData.info.width;
    dispatch({ type: 'SET_ZOOM', zoom: availW / pageW });
  }, [currentPageData, state.pageRotations, currentOrigIdx]);

  return (
    <div
      className="app-shell"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
    >
      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        style={{ display: 'none' }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) await handleOpenFile(f);
          e.target.value = '';
        }}
      />

      <input
        ref={cameraInputRef}
        type="file"
        accept="image/png,image/jpeg,.png,.jpg,.jpeg"
        capture="environment"
        multiple
        style={{ display: 'none' }}
        onChange={async (e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length === 0) return;
          try {
            const imgs = await Promise.all(
              files.map(async (f) => ({
                bytes: new Uint8Array(await f.arrayBuffer()),
                mimeType: (f.type === 'image/png' ? 'image/png' : 'image/jpeg') as
                  | 'image/png'
                  | 'image/jpeg',
              })),
            );
            const pdfBytes = await createPdfFromImages(imgs);
            await loadPdfFromBytes(pdfBytes, `Scan-${new Date().toISOString().slice(0, 10)}.pdf`);
          } catch (err) {
            showToast(`Scan to PDF failed: ${err instanceof Error ? err.message : String(err)}`);
          }
          e.target.value = '';
        }}
      />

      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,.png,.jpg,.jpeg"
        style={{ display: 'none' }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f || !currentPageData) return;
          const bytes = new Uint8Array(await f.arrayBuffer());
          const dataUrl = URL.createObjectURL(f);
          const mimeType = f.type === 'image/png' ? 'image/png' : 'image/jpeg';
          dispatch({
            type: 'ADD_IMAGE',
            item: {
              id: `img-${Date.now()}`,
              pageIndex: state.currentPage,
              dataUrl,
              bytes,
              mimeType,
              x: currentPageData.info.width / 2 - 90,
              y: currentPageData.info.height / 2 - 60,
              width: 180,
              height: 120,
            },
          });
          e.target.value = '';
        }}
      />

      <TopToolbar
        hasDoc={Boolean(state.parsedDoc)}
        fileName={state.fileName}
        isDirty={state.isDirty}
        hasSignatures={Boolean(state.parsedDoc?.security.hasDigitalSignatures)}
        canUndo={state.undoStack.length > 0}
        canRedo={state.redoStack.length > 0}
        activeTool={state.activeTool}
        isOcrRunning={isOcrRunning}
        isLeftOpen={leftDrawerOpen}
        isRightOpen={rightDrawerOpen}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        onToggleLeft={() => {
          setLeftDrawerOpen((v) => !v);
          setRightDrawerOpen(false);
        }}
        onToggleRight={() => {
          setRightDrawerOpen((v) => !v);
          setLeftDrawerOpen(false);
        }}
        onOpenFile={() => fileInputRef.current?.click()}
        onCloseDoc={handleCloseDoc}
        onSelectTool={(tool) => dispatch({ type: 'SET_TOOL', tool })}
        onUndo={() => dispatch({ type: 'UNDO' })}
        onRedo={() => dispatch({ type: 'REDO' })}
        onRotateLeft={() =>
          dispatch({ type: 'ROTATE_PAGE', pageIndex: state.currentPage, deltaDeg: -90 })
        }
        onRotateRight={() =>
          dispatch({ type: 'ROTATE_PAGE', pageIndex: state.currentPage, deltaDeg: 90 })
        }
        onToggleFind={() => setShowFind((v) => !v)}
        onOpenMergeSplit={() => setShowMergeSplit(true)}
        onRunOcr={handleRunOcr}
        onOpenCompare={handleOpenCompare}
        onOpenExport={() => setShowExport(true)}
        onTriggerImageUpload={() => imageInputRef.current?.click()}
        onOpenSignature={() => setShowSignature(true)}
      />

      <div className="editor-body">
        {state.parsedDoc && pdfJsDoc ? (
          <>
            {(leftDrawerOpen || rightDrawerOpen) && (
              <div
                className="drawer-backdrop"
                onClick={() => {
                  setLeftDrawerOpen(false);
                  setRightDrawerOpen(false);
                }}
              />
            )}

            <LeftSidebar
              pdfJsDoc={pdfJsDoc}
              pageOrder={state.pageOrder}
              pageRotations={state.pageRotations}
              currentPage={state.currentPage}
              outline={state.outline}
              isOpen={leftDrawerOpen}
              onCloseDrawer={() => setLeftDrawerOpen(false)}
              onSelectPage={(idx) => {
                dispatch({ type: 'SET_CURRENT_PAGE', page: idx });
                setLeftDrawerOpen(false);
              }}
              onReorderPage={(fromIndex, toIndex) =>
                dispatch({ type: 'REORDER_PAGES', fromIndex, toIndex })
              }
              onDeletePage={(idx) => dispatch({ type: 'DELETE_PAGE', pageIndex: idx })}
            />

            <main
              ref={workspaceRef}
              className="main-workspace"
              onWheel={(e) => {
                if (e.ctrlKey || e.metaKey) {
                  e.preventDefault();
                  const delta = e.deltaY < 0 ? 0.1 : -0.1;
                  dispatch({ type: 'SET_ZOOM', zoom: state.zoom + delta });
                }
              }}
            >
              {currentPageData && (
                <PageWorkspace
                  pdfJsDoc={pdfJsDoc}
                  pageData={currentPageData}
                  displayPageIndex={state.currentPage}
                  origPageIndex={currentOrigIdx}
                  rotation={state.pageRotations[currentOrigIdx] ?? currentPageData.info.rotation}
                  zoom={state.zoom}
                  activeTool={state.activeTool}
                  selectedItem={state.selectedItem}
                  textPatches={state.textPatches[currentOrigIdx] ?? {}}
                  removedImageOps={state.removedImageOps[currentOrigIdx] ?? []}
                  addedTexts={state.addedTexts}
                  addedImages={state.addedImages}
                  annotations={state.annotations}
                  pendingSignatureDataUrl={pendingSig?.dataUrl ?? null}
                  pendingSignatureBytes={pendingSig?.bytes ?? null}
                  onSetZoom={(z) => dispatch({ type: 'SET_ZOOM', zoom: z })}
                  onDoubleTapZoom={() => {
                    if (!currentPageData || !workspaceRef.current) return;
                    const availW = Math.max(240, workspaceRef.current.clientWidth - 24);
                    const fitZ = availW / currentPageData.info.width;
                    dispatch({
                      type: 'SET_ZOOM',
                      zoom: Math.abs(state.zoom - fitZ) < 0.1 ? Math.min(1.6, fitZ * 1.65) : fitZ,
                    });
                  }}
                  canvasRefOut={handleCanvasRefOut}
                  onSelectItem={(item) => dispatch({ type: 'SELECT_ITEM', item })}
                  onPatchTextRun={(origPageIndex, opIndex, patch) =>
                    dispatch({ type: 'PATCH_TEXT_RUN', origPageIndex, opIndex, patch })
                  }
                  onAddText={(item) => dispatch({ type: 'ADD_TEXT', item })}
                  onUpdateAddedText={(id, updates) =>
                    dispatch({ type: 'UPDATE_ADDED_TEXT', id, updates })
                  }
                  onUpdateAddedImage={(id, updates) =>
                    dispatch({ type: 'UPDATE_ADDED_IMAGE', id, updates })
                  }
                  onAddAnnotation={(item) => dispatch({ type: 'ADD_ANNOTATION', item })}
                  onSignaturePlaced={() => {
                    setPendingSig(null);
                    dispatch({ type: 'SET_TOOL', tool: 'select' });
                  }}
                />
              )}
            </main>

            <RightSidebar
              parsedDoc={state.parsedDoc}
              inspection={state.inspection}
              metadataEdits={state.metadataEdits}
              stripPrivacyMetadata={state.stripPrivacyMetadata}
              isDirty={state.isDirty}
              isOpen={rightDrawerOpen}
              onCloseDrawer={() => setRightDrawerOpen(false)}
              currentPage={state.currentPage}
              pageOrder={state.pageOrder}
              pageRotations={state.pageRotations}
              selectedItem={state.selectedItem}
              textPatches={state.textPatches}
              addedTexts={state.addedTexts}
              addedImages={state.addedImages}
              annotations={state.annotations}
              isOcrRunning={isOcrRunning}
              ocrProgressText={ocrProgressText}
              onPatchTextRun={(origPageIndex, opIndex, patch) =>
                dispatch({ type: 'PATCH_TEXT_RUN', origPageIndex, opIndex, patch })
              }
              onRevertTextRun={(origPageIndex, opIndex) =>
                dispatch({ type: 'REVERT_TEXT_RUN', origPageIndex, opIndex })
              }
              onUpdateAddedText={(id, updates) =>
                dispatch({ type: 'UPDATE_ADDED_TEXT', id, updates })
              }
              onDeleteAddedText={(id) => dispatch({ type: 'DELETE_ADDED_TEXT', id })}
              onRemoveExistingImage={(origPageIndex, opIndex) =>
                dispatch({ type: 'REMOVE_EXISTING_IMAGE', origPageIndex, opIndex })
              }
              onUpdateAddedImage={(id, updates) =>
                dispatch({ type: 'UPDATE_ADDED_IMAGE', id, updates })
              }
              onDeleteAddedImage={(id) => {
                const target = state.addedImages.find((im) => im.id === id);
                if (target?.dataUrl.startsWith('blob:')) URL.revokeObjectURL(target.dataUrl);
                dispatch({ type: 'DELETE_ADDED_IMAGE', id });
              }}
              onDeleteAnnotation={(id) => dispatch({ type: 'DELETE_ANNOTATION', id })}
              onUpdateMetadata={(field, value) =>
                dispatch({ type: 'UPDATE_METADATA_FIELD', field, value })
              }
              onScrubPrivacy={() => {
                dispatch({ type: 'SCRUB_PRIVACY_METADATA' });
                showToast('Personal metadata & XMP will be scrubbed on export');
              }}
              onOpenCompare={handleOpenCompare}
              onJumpToRun={(displayPageIndex, origPageIndex, opIndex) => {
                dispatch({ type: 'SET_CURRENT_PAGE', page: displayPageIndex });
                dispatch({
                  type: 'SELECT_ITEM',
                  item: { kind: 'textRun', origPageIndex, opIndex },
                });
              }}
              onExportMetadataReport={() => {
                if (!state.inspection) return;
                const payload = JSON.stringify(
                  {
                    ...state.inspection,
                    userMetadataEdits: state.metadataEdits,
                  },
                  null,
                  2,
                );
                const blob = new Blob([payload], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${(state.fileName || 'document').replace(/\.pdf$/i, '')}-metadata-report.json`;
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              }}
              onRunOcr={handleRunOcr}
            />
          </>
        ) : (
          <main className="main-workspace">
            <div className={`start-sheet ${isDragging ? 'dragging' : ''}`}>
              <div className="start-brand">
                <BrandLogo size={44} />
                <span className="start-brand-name">PDocEdit</span>
              </div>
              <h1 className="start-title">Open a PDF to edit</h1>
              <p className="start-lead">
                Edit existing text directly in the PDF content stream, inspect XMP metadata and
                internal structure, and verify every change before exporting.
              </p>
              <div className="start-actions">
                <button
                  className="tb-btn primary"
                  style={{ height: 40, padding: '0 20px', fontSize: 14 }}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <FileUp size={16} strokeWidth={1.75} />
                  <span>Open PDF</span>
                </button>
                <button
                  className="tb-btn secondary"
                  style={{ height: 40, padding: '0 16px', fontSize: 14 }}
                  onClick={() => cameraInputRef.current?.click()}
                >
                  <Camera size={16} strokeWidth={1.75} />
                  <span>Scan to PDF</span>
                </button>
                <button
                  className="tb-btn secondary"
                  style={{ height: 40, padding: '0 16px', fontSize: 14 }}
                  onClick={async () => {
                    const bytes = await createSamplePdfBytes();
                    await loadPdfFromBytes(bytes, 'Sample-Proposal.pdf');
                  }}
                >
                  Try sample PDF
                </button>
              </div>
              <div className="start-meta-row">
                <span className="start-meta-item">
                  <ShieldCheck size={15} strokeWidth={1.75} />
                  Local browser memory only
                </span>
                <span className="start-meta-item">Drop a file anywhere to open</span>
              </div>
            </div>
            <div
              className="mono"
              style={{
                position: 'fixed',
                right: 16,
                bottom: 12,
                fontSize: 11.5,
                color: 'var(--text-muted)',
                pointerEvents: 'none',
              }}
              title={`Build ${__BUILD_TIME__} UTC`}
            >
              v{__APP_VERSION__}
            </div>
          </main>
        )}
      </div>

      {state.parsedDoc && (
        <>
          <MobileToolBanner
            activeTool={state.activeTool}
            onDone={() => dispatch({ type: 'SET_TOOL', tool: 'select' })}
          />
          <MobileContextBar
            selectedItem={state.selectedItem}
            currentFontSize={
              state.selectedItem?.kind === 'textRun' && currentPageData
                ? (state.textPatches[state.selectedItem.origPageIndex]?.[
                    state.selectedItem.opIndex
                  ]?.fontSize ??
                  currentPageData.textRuns.find(
                    (r) => r.opIndex === (state.selectedItem as { opIndex: number }).opIndex,
                  )?.fontSize)
                : undefined
            }
            onEditInline={() => {
              if (state.selectedItem?.kind === 'textRun' && currentPageData) {
                const run = currentPageData.textRuns.find(
                  (r) => r.opIndex === (state.selectedItem as { opIndex: number }).opIndex,
                );
                if (run) {
                  const curText =
                    state.textPatches[state.selectedItem.origPageIndex]?.[run.opIndex]?.text ??
                    run.text;
                  setMobileEditState({
                    origPageIndex: state.selectedItem.origPageIndex,
                    opIndex: run.opIndex,
                    draft: curText,
                  });
                }
              }
            }}
            onStepFontSize={(delta) => {
              if (state.selectedItem?.kind === 'textRun' && currentPageData) {
                const run = currentPageData.textRuns.find(
                  (r) => r.opIndex === (state.selectedItem as { opIndex: number }).opIndex,
                );
                if (!run) return;
                const cur =
                  state.textPatches[state.selectedItem.origPageIndex]?.[run.opIndex]?.fontSize ??
                  run.fontSize;
                dispatch({
                  type: 'PATCH_TEXT_RUN',
                  origPageIndex: state.selectedItem.origPageIndex,
                  opIndex: run.opIndex,
                  patch: { fontSize: Math.max(6, Math.min(96, Number((cur + delta).toFixed(1)))) },
                });
              }
            }}
            onOpenFormat={() => {
              setRightDrawerOpen(true);
              setLeftDrawerOpen(false);
            }}
            onDelete={() => {
              const sel = state.selectedItem;
              if (!sel) return;
              if (sel.kind === 'textRun') {
                dispatch({
                  type: 'PATCH_TEXT_RUN',
                  origPageIndex: sel.origPageIndex,
                  opIndex: sel.opIndex,
                  patch: { deleted: true },
                });
              } else if (sel.kind === 'addedText') {
                dispatch({ type: 'DELETE_ADDED_TEXT', id: sel.id });
              } else if (sel.kind === 'addedImage') {
                dispatch({ type: 'DELETE_ADDED_IMAGE', id: sel.id });
              } else if (sel.kind === 'image') {
                dispatch({
                  type: 'REMOVE_EXISTING_IMAGE',
                  origPageIndex: sel.origPageIndex,
                  opIndex: sel.opIndex,
                });
              } else if (sel.kind === 'annotation') {
                dispatch({ type: 'DELETE_ANNOTATION', id: sel.id });
              }
            }}
            onClearSelection={() => dispatch({ type: 'SELECT_ITEM', item: null })}
          />
          <MobileBottomDock
            currentPage={state.currentPage}
            totalPages={state.pageOrder.length}
            zoom={state.zoom}
            isLeftOpen={leftDrawerOpen}
            isRightOpen={rightDrawerOpen}
            isToolsOpen={mobileToolsOpen}
            onTogglePages={() => {
              setLeftDrawerOpen((v) => !v);
              setRightDrawerOpen(false);
              setMobileToolsOpen(false);
            }}
            onToggleTools={() => {
              setMobileToolsOpen((v) => !v);
              setLeftDrawerOpen(false);
              setRightDrawerOpen(false);
            }}
            onFitWidth={handleFitWidth}
            onToggleInspector={() => {
              setRightDrawerOpen((v) => !v);
              setLeftDrawerOpen(false);
              setMobileToolsOpen(false);
            }}
          />
          {mobileToolsOpen && (
            <MobileToolsSheet
              activeTool={state.activeTool}
              zoom={state.zoom}
              theme={theme}
              isOcrRunning={isOcrRunning}
              onClose={() => setMobileToolsOpen(false)}
              onSelectTool={(tool) => dispatch({ type: 'SET_TOOL', tool })}
              onTriggerImageUpload={() => imageInputRef.current?.click()}
              onTriggerCameraScan={() => cameraInputRef.current?.click()}
              onOpenSignature={() => setShowSignature(true)}
              onRunOcr={handleRunOcr}
              onToggleFind={() => setShowFind((v) => !v)}
              onRotateRight={() =>
                dispatch({ type: 'ROTATE_PAGE', pageIndex: state.currentPage, deltaDeg: 90 })
              }
              onOpenMergeSplit={() => setShowMergeSplit(true)}
              onOpenCompare={handleOpenCompare}
              onSetZoom={(z) => dispatch({ type: 'SET_ZOOM', zoom: z })}
              onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              onCloseDoc={handleCloseDoc}
            />
          )}
        </>
      )}

      {state.parsedDoc && (
        <BottomToolbar
          currentPage={state.currentPage}
          totalPages={state.pageOrder.length}
          zoom={state.zoom}
          onSetPage={(page) => dispatch({ type: 'SET_CURRENT_PAGE', page })}
          onSetZoom={(zoom) => dispatch({ type: 'SET_ZOOM', zoom })}
          onFitWidth={handleFitWidth}
        />
      )}

      {showFind && (
        <FindReplaceBar
          onClose={() => setShowFind(false)}
          onFind={handleFind}
          onReplaceCurrent={handleReplaceCurrent}
          onReplaceAll={handleReplaceAll}
        />
      )}

      {showSignature && (
        <SignatureModal
          onClose={() => setShowSignature(false)}
          onConfirm={(dataUrl, bytes) => {
            setPendingSig({ dataUrl, bytes });
            setShowSignature(false);
            dispatch({ type: 'SET_TOOL', tool: 'signature' });
            showToast('Click anywhere on the page to place your signature');
          }}
        />
      )}

      {showMergeSplit && (
        <MergeSplitModal
          currentBytes={state.originalBytes}
          totalPages={state.pageOrder.length}
          onClose={() => setShowMergeSplit(false)}
          onDownloadBytes={triggerDownload}
          onLoadMerged={loadPdfFromBytes}
        />
      )}

      {pendingPwFile && (
        <PasswordModal
          fileName={pendingPwFile.name}
          error={pendingPwFile.error}
          onCancel={() => setPendingPwFile(null)}
          onSubmit={(pw) => loadPdfFromBytes(pendingPwFile.bytes, pendingPwFile.name, pw)}
        />
      )}

      {showExport && state.fileName && (
        <ExportModal
          fileName={state.fileName}
          hasSignatures={Boolean(state.parsedDoc?.security.hasDigitalSignatures)}
          modifiedRunsCount={modifiedRunsCount}
          addedItemsCount={addedItemsCount}
          metadataEdits={state.metadataEdits}
          updateModDate={state.updateModDate}
          substitutions={state.lastSubstitutions}
          isExporting={isExporting}
          onToggleUpdateModDate={(val) => dispatch({ type: 'SET_UPDATE_MOD_DATE', value: val })}
          onClose={() => setShowExport(false)}
          onConfirmExport={handleConfirmExport}
        />
      )}

      {comparisonState && state.originalBytes && (
        <ComparisonModal
          report={comparisonState.report}
          originalBytes={state.originalBytes}
          exportedBytes={comparisonState.exportedBytes}
          onClose={() => setComparisonState(null)}
          onDownloadText={(content, filename, mime) => {
            const blob = new Blob([content], { type: mime });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }}
        />
      )}

      {mobileEditState && (
        <div className="mobile-text-editor-bar">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: 13 }}>Edit text</strong>
            <button
              className="tb-btn danger-outline"
              style={{ minHeight: 32, padding: '0 10px', fontSize: 12 }}
              onClick={() => {
                dispatch({
                  type: 'PATCH_TEXT_RUN',
                  origPageIndex: mobileEditState.origPageIndex,
                  opIndex: mobileEditState.opIndex,
                  patch: { deleted: true },
                });
                setMobileEditState(null);
              }}
            >
              Delete
            </button>
          </div>
          <textarea
            autoFocus
            className="field-textarea"
            rows={2}
            value={mobileEditState.draft}
            onChange={(e) =>
              setMobileEditState((prev) => (prev ? { ...prev, draft: e.target.value } : null))
            }
          />
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button
              className="tb-btn secondary"
              style={{ minHeight: 40, padding: '0 14px' }}
              onClick={() => setMobileEditState(null)}
            >
              Cancel
            </button>
            <button
              className="tb-btn primary"
              style={{ minHeight: 40, padding: '0 16px' }}
              onClick={() => {
                dispatch({
                  type: 'PATCH_TEXT_RUN',
                  origPageIndex: mobileEditState.origPageIndex,
                  opIndex: mobileEditState.opIndex,
                  patch: { text: mobileEditState.draft },
                });
                setMobileEditState(null);
              }}
            >
              Apply
            </button>
          </div>
        </div>
      )}

      {toast && <div className="toast-banner">{toast}</div>}
    </div>
  );
}

export default App;
