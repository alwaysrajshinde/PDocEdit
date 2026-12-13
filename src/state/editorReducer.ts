import type { ParsedDocumentData } from '../pdf/pdfEngine';
import type {
  FontSubstitutionNotice,
  MetadataInspectionResult,
  PdfAddedImage,
  PdfAddedText,
  PdfAnnotationItem,
  PdfMetadata,
  PdfOutlineItem,
  TextRunPatch,
} from '../pdf/types';

export type EditorTool =
  | 'select'
  | 'addText'
  | 'image'
  | 'highlight'
  | 'rect'
  | 'redact'
  | 'note'
  | 'ink'
  | 'signature';

export type SelectedItem =
  | { kind: 'textRun'; origPageIndex: number; opIndex: number }
  | { kind: 'addedText'; id: string }
  | { kind: 'image'; origPageIndex: number; opIndex: number }
  | { kind: 'addedImage'; id: string }
  | { kind: 'annotation'; id: string }
  | null;

export interface EditorSnapshot {
  pageOrder: number[];
  pageRotations: Record<number, number>;
  textPatches: Record<number, Record<number, TextRunPatch>>;
  removedImageOps: Record<number, number[]>;
  addedTexts: PdfAddedText[];
  addedImages: PdfAddedImage[];
  annotations: PdfAnnotationItem[];
  currentPage: number;
}

export interface EditorState extends EditorSnapshot {
  fileName: string | null;
  originalBytes: Uint8Array | null;
  parsedDoc: ParsedDocumentData | null;
  inspection: MetadataInspectionResult | null;
  outline: PdfOutlineItem[];
  metadata: PdfMetadata;
  metadataEdits: Partial<PdfMetadata>;
  updateModDate: boolean;
  stripPrivacyMetadata: boolean;
  zoom: number;
  activeTool: EditorTool;
  selectedItem: SelectedItem;
  isDirty: boolean;
  undoStack: EditorSnapshot[];
  redoStack: EditorSnapshot[];
  lastSubstitutions: FontSubstitutionNotice[];
}

export const initialEditorState: EditorState = {
  fileName: null,
  originalBytes: null,
  parsedDoc: null,
  inspection: null,
  outline: [],
  metadata: {},
  metadataEdits: {},
  updateModDate: true,
  stripPrivacyMetadata: false,
  pageOrder: [],
  pageRotations: {},
  textPatches: {},
  removedImageOps: {},
  addedTexts: [],
  addedImages: [],
  annotations: [],
  currentPage: 0,
  zoom: 1.15,
  activeTool: 'select',
  selectedItem: null,
  isDirty: false,
  undoStack: [],
  redoStack: [],
  lastSubstitutions: [],
};

function takeSnapshot(state: EditorState): EditorSnapshot {
  return {
    pageOrder: [...state.pageOrder],
    pageRotations: { ...state.pageRotations },
    textPatches: structuredClone(state.textPatches),
    removedImageOps: structuredClone(state.removedImageOps),
    addedTexts: state.addedTexts.map((t) => ({ ...t, color: { ...t.color } })),
    addedImages: [...state.addedImages],
    annotations: [...state.annotations],
    currentPage: state.currentPage,
  };
}

function pushHistory(state: EditorState): Pick<EditorState, 'undoStack' | 'redoStack' | 'isDirty'> {
  const nextUndo = [...state.undoStack, takeSnapshot(state)].slice(-50);
  return {
    undoStack: nextUndo,
    redoStack: [],
    isDirty: true,
  };
}

export type EditorAction =
  | {
      type: 'LOAD_DOCUMENT';
      fileName: string;
      bytes: Uint8Array;
      parsedDoc: ParsedDocumentData;
      inspection: MetadataInspectionResult;
      outline: PdfOutlineItem[];
    }
  | { type: 'CLOSE_DOCUMENT' }
  | { type: 'UPDATE_METADATA_FIELD'; field: keyof PdfMetadata; value: string }
  | { type: 'SET_UPDATE_MOD_DATE'; value: boolean }
  | { type: 'SCRUB_PRIVACY_METADATA' }
  | { type: 'SET_CURRENT_PAGE'; page: number }
  | { type: 'SET_ZOOM'; zoom: number }
  | { type: 'SET_TOOL'; tool: EditorTool }
  | { type: 'SELECT_ITEM'; item: SelectedItem }
  | {
      type: 'PATCH_TEXT_RUN';
      origPageIndex: number;
      opIndex: number;
      patch: TextRunPatch;
    }
  | {
      type: 'REVERT_TEXT_RUN';
      origPageIndex: number;
      opIndex: number;
    }
  | { type: 'ADD_TEXT'; item: PdfAddedText }
  | { type: 'UPDATE_ADDED_TEXT'; id: string; updates: Partial<PdfAddedText> }
  | { type: 'DELETE_ADDED_TEXT'; id: string }
  | { type: 'REMOVE_EXISTING_IMAGE'; origPageIndex: number; opIndex: number }
  | { type: 'ADD_IMAGE'; item: PdfAddedImage }
  | { type: 'UPDATE_ADDED_IMAGE'; id: string; updates: Partial<PdfAddedImage> }
  | { type: 'DELETE_ADDED_IMAGE'; id: string }
  | { type: 'ADD_ANNOTATION'; item: PdfAnnotationItem }
  | { type: 'DELETE_ANNOTATION'; id: string }
  | { type: 'ROTATE_PAGE'; pageIndex: number; deltaDeg: number }
  | { type: 'DELETE_PAGE'; pageIndex: number }
  | { type: 'REORDER_PAGES'; fromIndex: number; toIndex: number }
  | { type: 'REPLACE_ALL_TEXT'; find: string; replace: string; matchCase: boolean }
  | {
      type: 'REPLACE_ONE_TEXT';
      target:
        | { kind: 'textRun'; origPageIndex: number; opIndex: number }
        | { kind: 'addedText'; id: string };
      find: string;
      replace: string;
      matchCase: boolean;
    }
  | { type: 'SET_SUBSTITUTIONS'; notices: FontSubstitutionNotice[] }
  | { type: 'MARK_SAVED' }
  | { type: 'UNDO' }
  | { type: 'REDO' };

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case 'LOAD_DOCUMENT': {
      // Wipe previous buffer from memory before replacing
      if (state.originalBytes) {
        state.originalBytes.fill(0);
      }
      const pageOrder = Array.from({ length: action.parsedDoc.pageCount }, (_, i) => i);
      const pageRotations: Record<number, number> = {};
      for (const p of action.parsedDoc.pages) {
        pageRotations[p.info.pageIndex] = p.info.rotation;
      }
      return {
        ...initialEditorState,
        fileName: action.fileName,
        originalBytes: action.bytes,
        parsedDoc: action.parsedDoc,
        inspection: action.inspection,
        outline: action.outline,
        metadata: action.parsedDoc.metadata,
        pageOrder,
        pageRotations,
        zoom: state.zoom,
      };
    }

    case 'UPDATE_METADATA_FIELD':
      return {
        ...state,
        isDirty: true,
        metadataEdits: {
          ...state.metadataEdits,
          [action.field]: action.value,
        },
      };

    case 'SET_UPDATE_MOD_DATE':
      return {
        ...state,
        updateModDate: action.value,
      };

    case 'SCRUB_PRIVACY_METADATA':
      return {
        ...state,
        isDirty: true,
        stripPrivacyMetadata: true,
        metadataEdits: {
          ...state.metadataEdits,
          author: '',
          subject: '',
          keywords: '',
        },
      };

    case 'CLOSE_DOCUMENT': {
      if (state.originalBytes) {
        state.originalBytes.fill(0);
      }
      return { ...initialEditorState };
    }

    case 'SET_CURRENT_PAGE':
      return {
        ...state,
        currentPage: Math.max(0, Math.min(state.pageOrder.length - 1, action.page)),
        selectedItem: null,
      };

    case 'SET_ZOOM':
      return {
        ...state,
        zoom: Math.max(0.25, Math.min(4.0, Number(action.zoom.toFixed(2)))),
      };

    case 'SET_TOOL':
      return { ...state, activeTool: action.tool };

    case 'SELECT_ITEM':
      return { ...state, selectedItem: action.item };

    case 'PATCH_TEXT_RUN': {
      const history = pushHistory(state);
      const prevPagePatches = state.textPatches[action.origPageIndex] ?? {};
      const prevRunPatch = prevPagePatches[action.opIndex] ?? {};
      const mergedPatch: TextRunPatch = { ...prevRunPatch, ...action.patch };
      return {
        ...state,
        ...history,
        textPatches: {
          ...state.textPatches,
          [action.origPageIndex]: {
            ...prevPagePatches,
            [action.opIndex]: mergedPatch,
          },
        },
        selectedItem: mergedPatch.deleted
          ? null
          : { kind: 'textRun', origPageIndex: action.origPageIndex, opIndex: action.opIndex },
      };
    }

    case 'REVERT_TEXT_RUN': {
      const prevPagePatches = state.textPatches[action.origPageIndex];
      if (!prevPagePatches || !(action.opIndex in prevPagePatches)) return state;
      const history = pushHistory(state);
      const nextPagePatches = { ...prevPagePatches };
      delete nextPagePatches[action.opIndex];
      const nextTextPatches = { ...state.textPatches };
      if (Object.keys(nextPagePatches).length === 0) {
        delete nextTextPatches[action.origPageIndex];
      } else {
        nextTextPatches[action.origPageIndex] = nextPagePatches;
      }
      const stillDirty =
        Object.keys(nextTextPatches).length > 0 ||
        state.addedTexts.length > 0 ||
        state.addedImages.length > 0 ||
        state.annotations.length > 0 ||
        Object.keys(state.removedImageOps).length > 0 ||
        Object.keys(state.metadataEdits).length > 0;
      return {
        ...state,
        ...history,
        isDirty: stillDirty,
        textPatches: nextTextPatches,
      };
    }

    case 'ADD_TEXT': {
      const history = pushHistory(state);
      return {
        ...state,
        ...history,
        addedTexts: [...state.addedTexts, action.item],
        selectedItem: { kind: 'addedText', id: action.item.id },
        activeTool: 'select',
      };
    }

    case 'UPDATE_ADDED_TEXT': {
      const history = pushHistory(state);
      return {
        ...state,
        ...history,
        addedTexts: state.addedTexts.map((t) =>
          t.id === action.id ? { ...t, ...action.updates } : t,
        ),
      };
    }

    case 'DELETE_ADDED_TEXT': {
      const history = pushHistory(state);
      return {
        ...state,
        ...history,
        addedTexts: state.addedTexts.filter((t) => t.id !== action.id),
        selectedItem: null,
      };
    }

    case 'REMOVE_EXISTING_IMAGE': {
      const history = pushHistory(state);
      const existing = state.removedImageOps[action.origPageIndex] ?? [];
      if (existing.includes(action.opIndex)) return state;
      return {
        ...state,
        ...history,
        removedImageOps: {
          ...state.removedImageOps,
          [action.origPageIndex]: [...existing, action.opIndex],
        },
        selectedItem: null,
      };
    }

    case 'ADD_IMAGE': {
      const history = pushHistory(state);
      return {
        ...state,
        ...history,
        addedImages: [...state.addedImages, action.item],
        selectedItem: { kind: 'addedImage', id: action.item.id },
        activeTool: 'select',
      };
    }

    case 'UPDATE_ADDED_IMAGE': {
      const history = pushHistory(state);
      return {
        ...state,
        ...history,
        addedImages: state.addedImages.map((img) =>
          img.id === action.id ? { ...img, ...action.updates } : img,
        ),
      };
    }

    case 'DELETE_ADDED_IMAGE': {
      const history = pushHistory(state);
      return {
        ...state,
        ...history,
        addedImages: state.addedImages.filter((img) => img.id !== action.id),
        selectedItem: null,
      };
    }

    case 'ADD_ANNOTATION': {
      const history = pushHistory(state);
      return {
        ...state,
        ...history,
        annotations: [...state.annotations, action.item],
        selectedItem: { kind: 'annotation', id: action.item.id },
      };
    }

    case 'DELETE_ANNOTATION': {
      const history = pushHistory(state);
      return {
        ...state,
        ...history,
        annotations: state.annotations.filter((a) => a.id !== action.id),
        selectedItem: null,
      };
    }

    case 'ROTATE_PAGE': {
      const origIdx = state.pageOrder[action.pageIndex];
      if (origIdx === undefined) return state;
      const history = pushHistory(state);
      const currentRot = state.pageRotations[origIdx] ?? 0;
      const nextRot = ((currentRot + action.deltaDeg) % 360 + 360) % 360;
      return {
        ...state,
        ...history,
        pageRotations: {
          ...state.pageRotations,
          [origIdx]: nextRot,
        },
      };
    }

    case 'DELETE_PAGE': {
      if (state.pageOrder.length <= 1) return state;
      const history = pushHistory(state);
      const nextOrder = state.pageOrder.filter((_, idx) => idx !== action.pageIndex);
      const remapPageIdx = <T extends { pageIndex: number }>(items: T[]): T[] =>
        items
          .filter((it) => it.pageIndex !== action.pageIndex)
          .map((it) =>
            it.pageIndex > action.pageIndex ? { ...it, pageIndex: it.pageIndex - 1 } : it,
          );

      return {
        ...state,
        ...history,
        pageOrder: nextOrder,
        addedTexts: remapPageIdx(state.addedTexts),
        addedImages: remapPageIdx(state.addedImages),
        annotations: remapPageIdx(state.annotations),
        currentPage: Math.min(state.currentPage, nextOrder.length - 1),
        selectedItem: null,
      };
    }

    case 'REORDER_PAGES': {
      const { fromIndex, toIndex } = action;
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= state.pageOrder.length ||
        toIndex >= state.pageOrder.length
      ) {
        return state;
      }
      const history = pushHistory(state);
      const nextOrder = [...state.pageOrder];
      const [moved] = nextOrder.splice(fromIndex, 1);
      nextOrder.splice(toIndex, 0, moved);

      const remapIndex = (idx: number): number => {
        if (idx === fromIndex) return toIndex;
        if (fromIndex < toIndex && idx > fromIndex && idx <= toIndex) return idx - 1;
        if (fromIndex > toIndex && idx >= toIndex && idx < fromIndex) return idx + 1;
        return idx;
      };

      return {
        ...state,
        ...history,
        pageOrder: nextOrder,
        addedTexts: state.addedTexts.map((t) => ({ ...t, pageIndex: remapIndex(t.pageIndex) })),
        addedImages: state.addedImages.map((i) => ({ ...i, pageIndex: remapIndex(i.pageIndex) })),
        annotations: state.annotations.map((a) => ({ ...a, pageIndex: remapIndex(a.pageIndex) })),
        currentPage: remapIndex(state.currentPage),
      };
    }

    case 'REPLACE_ONE_TEXT': {
      if (!state.parsedDoc || !action.find) return state;
      const escaped = action.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, action.matchCase ? '' : 'i');

      if (action.target.kind === 'textRun') {
        const { origPageIndex, opIndex } = action.target;
        const page = state.parsedDoc.pages[origPageIndex];
        const run = page?.textRuns.find((r) => r.opIndex === opIndex);
        if (!run) return state;
        const existingPatch = state.textPatches[origPageIndex]?.[opIndex];
        if (existingPatch?.deleted) return state;
        const currentText = existingPatch?.text ?? run.text;
        if (!regex.test(currentText)) return state;

        const history = pushHistory(state);
        const nextPatches = structuredClone(state.textPatches);
        if (!nextPatches[origPageIndex]) nextPatches[origPageIndex] = {};
        nextPatches[origPageIndex][opIndex] = {
          ...(existingPatch ?? {}),
          text: currentText.replace(regex, () => action.replace),
        };
        return {
          ...state,
          ...history,
          textPatches: nextPatches,
        };
      }

      const targetId = action.target.id;
      const targetAdded = state.addedTexts.find((t) => t.id === targetId);
      if (!targetAdded || !regex.test(targetAdded.text)) return state;

      const history = pushHistory(state);
      return {
        ...state,
        ...history,
        addedTexts: state.addedTexts.map((t) =>
          t.id === targetId ? { ...t, text: t.text.replace(regex, () => action.replace) } : t
        ),
      };
    }

    case 'REPLACE_ALL_TEXT': {
      if (!state.parsedDoc || !action.find) return state;
      const flags = action.matchCase ? 'g' : 'gi';
      const escaped = action.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, flags);
      const nextPatches = structuredClone(state.textPatches);
      let replacedCount = 0;

      for (const origIdx of state.pageOrder) {
        const page = state.parsedDoc.pages[origIdx];
        if (!page) continue;
        for (const run of page.textRuns) {
          const existingPatch = nextPatches[origIdx]?.[run.opIndex];
          if (existingPatch?.deleted) continue;
          const currentText = existingPatch?.text ?? run.text;
          let matched = 0;
          const replaced = currentText.replace(regex, () => {
            matched += 1;
            return action.replace;
          });
          if (matched > 0) {
            replacedCount += matched;
            if (!nextPatches[origIdx]) nextPatches[origIdx] = {};
            nextPatches[origIdx][run.opIndex] = {
              ...(existingPatch ?? {}),
              text: replaced,
            };
          }
        }
      }

      const activePages = new Set(state.pageOrder);
      const nextAdded = state.addedTexts.map((t) => {
        if (!activePages.has(t.pageIndex)) return t;
        let matched = 0;
        const replaced = t.text.replace(regex, () => {
          matched += 1;
          return action.replace;
        });
        if (matched === 0) return t;
        replacedCount += matched;
        return { ...t, text: replaced };
      });

      if (replacedCount === 0) return state;

      const history = pushHistory(state);
      return {
        ...state,
        ...history,
        textPatches: nextPatches,
        addedTexts: nextAdded,
      };
    }

    case 'SET_SUBSTITUTIONS':
      return { ...state, lastSubstitutions: action.notices };

    case 'MARK_SAVED':
      return { ...state, isDirty: false };

    case 'UNDO': {
      if (state.undoStack.length === 0) return state;
      const prev = state.undoStack[state.undoStack.length - 1];
      const nextUndo = state.undoStack.slice(0, -1);
      const nextRedo = [...state.redoStack, takeSnapshot(state)].slice(-50);
      return {
        ...state,
        ...prev,
        undoStack: nextUndo,
        redoStack: nextRedo,
        selectedItem: null,
        isDirty: nextUndo.length > 0,
      };
    }

    case 'REDO': {
      if (state.redoStack.length === 0) return state;
      const next = state.redoStack[state.redoStack.length - 1];
      const nextRedo = state.redoStack.slice(0, -1);
      const nextUndo = [...state.undoStack, takeSnapshot(state)].slice(-50);
      return {
        ...state,
        ...next,
        undoStack: nextUndo,
        redoStack: nextRedo,
        selectedItem: null,
        isDirty: true,
      };
    }

    default:
      return state;
  }
}
