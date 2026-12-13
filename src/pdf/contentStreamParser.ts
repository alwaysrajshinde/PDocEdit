import type { PdfFontResource } from './fontEncoding';
import {
  chooseSubstituteStandardFont,
  decodePdfBytes,
  encodeTextForExistingFont,
  encodeWinAnsiBytes,
} from './fontEncoding';
import type {
  FontSubstitutionNotice,
  PdfImageElement,
  PdfTextRun,
  RgbColor,
  StandardFontChoice,
  TextRunPatch,
} from './types';

export type PdfToken =
  | { type: 'number'; value: number; raw: string }
  | { type: 'name'; value: string; raw: string }
  | { type: 'string'; bytes: Uint8Array; raw: string }
  | { type: 'hex'; bytes: Uint8Array; raw: string }
  | { type: 'array'; items: PdfToken[] }
  | { type: 'dict'; raw: string }
  | { type: 'operator'; value: string }
  | { type: 'inlineImage'; raw: Uint8Array };

export interface ContentOp {
  index: number;
  operands: PdfToken[];
  operator: string;
}

function isWhitespace(b: number): boolean {
  return b === 0x00 || b === 0x09 || b === 0x0a || b === 0x0c || b === 0x0d || b === 0x20;
}

function isDelimiter(b: number): boolean {
  return (
    b === 0x28 || // (
    b === 0x29 || // )
    b === 0x3c || // <
    b === 0x3e || // >
    b === 0x5b || // [
    b === 0x5d || // ]
    b === 0x7b || // {
    b === 0x7d || // }
    b === 0x2f || // /
    b === 0x25    // %
  );
}

const latin1Decoder = new TextDecoder('latin1');
const latin1Encoder = new TextEncoder();

export function formatPdfLiteralString(bytes: Uint8Array): string {
  let out = '(';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 0x28) out += '\\(';
    else if (b === 0x29) out += '\\)';
    else if (b === 0x5c) out += '\\\\';
    else if (b === 0x0a) out += '\\n';
    else if (b === 0x0d) out += '\\r';
    else if (b === 0x09) out += '\\t';
    else if (b === 0x08) out += '\\b';
    else if (b === 0x0c) out += '\\f';
    else if (b < 0x20 || b >= 0x7f) {
      out += '\\' + b.toString(8).padStart(3, '0');
    } else {
      out += String.fromCharCode(b);
    }
  }
  out += ')';
  return out;
}

export function formatPdfHexString(bytes: Uint8Array): string {
  let out = '<';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0').toUpperCase();
  }
  out += '>';
  return out;
}

function parseHexBytes(hexStr: string): Uint8Array {
  const clean = hexStr.replace(/\s+/g, '');
  const padded = clean.length % 2 === 1 ? clean + '0' : clean;
  const bytes = new Uint8Array(padded.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(padded.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return bytes;
}

export function tokenizeContentStream(data: Uint8Array): PdfToken[] {
  const tokens: PdfToken[] = [];
  const len = data.length;
  let i = 0;

  const readToken = (): PdfToken | null => {
    while (i < len) {
      const b = data[i];
      if (isWhitespace(b)) {
        i++;
        continue;
      }
      // Comment
      if (b === 0x25) {
        while (i < len && data[i] !== 0x0a && data[i] !== 0x0d) i++;
        continue;
      }
      break;
    }

    if (i >= len) return null;
    const b = data[i];

    // Literal string (...)
    if (b === 0x28) {
      const start = i;
      i++;
      let depth = 1;
      const out: number[] = [];
      while (i < len && depth > 0) {
        const ch = data[i];
        if (ch === 0x5c) {
          i++;
          if (i >= len) break;
          const esc = data[i];
          if (esc === 0x6e) { out.push(0x0a); i++; }
          else if (esc === 0x72) { out.push(0x0d); i++; }
          else if (esc === 0x74) { out.push(0x09); i++; }
          else if (esc === 0x62) { out.push(0x08); i++; }
          else if (esc === 0x66) { out.push(0x0c); i++; }
          else if (esc === 0x28 || esc === 0x29 || esc === 0x5c) { out.push(esc); i++; }
          else if (esc === 0x0d) {
            i++;
            if (i < len && data[i] === 0x0a) i++;
          } else if (esc === 0x0a) {
            i++;
          } else if (esc >= 0x30 && esc <= 0x37) {
            let oct = String.fromCharCode(esc);
            i++;
            for (let k = 0; k < 2 && i < len && data[i] >= 0x30 && data[i] <= 0x37; k++) {
              oct += String.fromCharCode(data[i++]);
            }
            out.push(parseInt(oct, 8) & 0xff);
          } else {
            out.push(esc);
            i++;
          }
        } else if (ch === 0x28) {
          depth++;
          out.push(ch);
          i++;
        } else if (ch === 0x29) {
          depth--;
          if (depth > 0) out.push(ch);
          i++;
        } else {
          out.push(ch);
          i++;
        }
      }
      return {
        type: 'string',
        bytes: new Uint8Array(out),
        raw: latin1Decoder.decode(data.subarray(start, i)),
      };
    }

    // Dict << ... >> or Hex < ... >
    if (b === 0x3c) {
      if (i + 1 < len && data[i + 1] === 0x3c) {
        const start = i;
        i += 2;
        let depth = 1;
        while (i < len && depth > 0) {
          if (data[i] === 0x3c && i + 1 < len && data[i + 1] === 0x3c) {
            depth++;
            i += 2;
          } else if (data[i] === 0x3e && i + 1 < len && data[i + 1] === 0x3e) {
            depth--;
            i += 2;
          } else if (data[i] === 0x28) {
            // skip string inside dict
            readToken();
          } else {
            i++;
          }
        }
        return {
          type: 'dict',
          raw: latin1Decoder.decode(data.subarray(start, i)),
        };
      } else {
        const start = i;
        i++;
        while (i < len && data[i] !== 0x3e) i++;
        const hexBody = latin1Decoder.decode(data.subarray(start + 1, i));
        if (i < len && data[i] === 0x3e) i++;
        return {
          type: 'hex',
          bytes: parseHexBytes(hexBody),
          raw: latin1Decoder.decode(data.subarray(start, i)),
        };
      }
    }

    // Array [ ... ]
    if (b === 0x5b) {
      i++;
      const items: PdfToken[] = [];
      while (i < len) {
        while (i < len && isWhitespace(data[i])) i++;
        if (i < len && data[i] === 0x5d) {
          i++;
          break;
        }
        const tok = readToken();
        if (!tok) break;
        items.push(tok);
      }
      return { type: 'array', items };
    }

    // Name /...
    if (b === 0x2f) {
      const start = i;
      i++;
      while (i < len && !isWhitespace(data[i]) && !isDelimiter(data[i])) i++;
      const raw = latin1Decoder.decode(data.subarray(start, i));
      return { type: 'name', value: raw.slice(1), raw };
    }

    // Regular token (number or operator)
    const start = i;
    while (i < len && !isWhitespace(data[i]) && !isDelimiter(data[i])) i++;
    const raw = latin1Decoder.decode(data.subarray(start, i));
    if (raw.length === 0) {
      i++;
      return readToken();
    }

    // Handle inline image BI ... ID ... EI
    if (raw === 'BI') {
      const biStart = start;
      // Scan until whitespace + ID + whitespace, then EI
      while (i < len - 2) {
        if (
          isWhitespace(data[i]) &&
          data[i + 1] === 0x45 && // E
          data[i + 2] === 0x49 && // I
          (i + 3 >= len || isWhitespace(data[i + 3]))
        ) {
          i += 3;
          break;
        }
        i++;
      }
      return {
        type: 'inlineImage',
        raw: data.subarray(biStart, i),
      };
    }

    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(raw)) {
      return { type: 'number', value: parseFloat(raw), raw };
    }

    return { type: 'operator', value: raw };
  };

  while (i < len) {
    const tok = readToken();
    if (!tok) break;
    tokens.push(tok);
  }
  return tokens;
}

export function groupTokensIntoOps(tokens: PdfToken[]): ContentOp[] {
  const ops: ContentOp[] = [];
  let operands: PdfToken[] = [];
  let opIndex = 0;

  for (const tok of tokens) {
    if (tok.type === 'operator') {
      ops.push({ index: opIndex++, operands, operator: tok.value });
      operands = [];
    } else if (tok.type === 'inlineImage') {
      ops.push({ index: opIndex++, operands: [tok], operator: '__INLINE_IMAGE__' });
      operands = [];
    } else {
      operands.push(tok);
    }
  }
  return ops;
}

export function serializeToken(tok: PdfToken): string {
  switch (tok.type) {
    case 'number':
      return tok.raw;
    case 'name':
      return tok.raw;
    case 'string':
      return formatPdfLiteralString(tok.bytes);
    case 'hex':
      return formatPdfHexString(tok.bytes);
    case 'array':
      return '[' + tok.items.map(serializeToken).join(' ') + ']';
    case 'dict':
      return tok.raw;
    case 'operator':
      return tok.value;
    case 'inlineImage':
      return latin1Decoder.decode(tok.raw);
  }
}

export function serializeOps(ops: ContentOp[]): Uint8Array {
  const lines: string[] = [];
  for (const op of ops) {
    if (op.operator === '__INLINE_IMAGE__') {
      lines.push(serializeToken(op.operands[0]));
    } else if (op.operands.length > 0) {
      lines.push(op.operands.map(serializeToken).join(' ') + ' ' + op.operator);
    } else {
      lines.push(op.operator);
    }
  }
  return latin1Encoder.encode(lines.join('\n'));
}

type Matrix6 = [number, number, number, number, number, number];

function mulMatrix(m1: Matrix6, m2: Matrix6): Matrix6 {
  return [
    m1[0] * m2[0] + m1[1] * m2[2],
    m1[0] * m2[1] + m1[1] * m2[3],
    m1[2] * m2[0] + m1[3] * m2[2],
    m1[2] * m2[1] + m1[3] * m2[3],
    m1[4] * m2[0] + m1[5] * m2[2] + m2[4],
    m1[4] * m2[1] + m1[5] * m2[3] + m2[5],
  ];
}

interface GraphicsState {
  ctm: Matrix6;
  fontKey: string;
  fontSize: number;
  charSpacing: number;
  wordSpacing: number;
  hScale: number;
  leading: number;
  fillColor: RgbColor;
}

function cloneState(s: GraphicsState): GraphicsState {
  return {
    ctm: [...s.ctm] as Matrix6,
    fontKey: s.fontKey,
    fontSize: s.fontSize,
    charSpacing: s.charSpacing,
    wordSpacing: s.wordSpacing,
    hScale: s.hScale,
    leading: s.leading,
    fillColor: { ...s.fillColor },
  };
}

function numAt(operands: PdfToken[], idx: number, fallback = 0): number {
  const t = operands[idx];
  return t && t.type === 'number' ? t.value : fallback;
}

export interface DoInvocation {
  name: string;
  ctm: Matrix6;
  opIndex: number;
}

export interface ExtractOptions {
  initialCtm?: Matrix6;
  opOffset?: number;
  formXObjectName?: string;
}

export function extractPageElements(
  ops: ContentOp[],
  pageIndex: number,
  fonts: Map<string, PdfFontResource>,
  options?: ExtractOptions,
): { textRuns: PdfTextRun[]; images: PdfImageElement[]; doInvocations: DoInvocation[] } {
  const textRuns: PdfTextRun[] = [];
  const images: PdfImageElement[] = [];
  const doInvocations: DoInvocation[] = [];
  const opOffset = options?.opOffset ?? 0;
  const formXObjectName = options?.formXObjectName;

  const stack: GraphicsState[] = [];
  let state: GraphicsState = {
    ctm: options?.initialCtm ? ([...options.initialCtm] as Matrix6) : [1, 0, 0, 1, 0, 0],
    fontKey: '',
    fontSize: 12,
    charSpacing: 0,
    wordSpacing: 0,
    hScale: 100,
    leading: 0,
    fillColor: { r: 0, g: 0, b: 0 },
  };

  let tm: Matrix6 = [1, 0, 0, 1, 0, 0];
  let tlm: Matrix6 = [1, 0, 0, 1, 0, 0];
  let inText = false;

  for (const op of ops) {
    const { operator, operands } = op;

    switch (operator) {
      case 'q':
        stack.push(cloneState(state));
        break;
      case 'Q':
        if (stack.length > 0) state = stack.pop()!;
        break;
      case 'cm':
        if (operands.length >= 6) {
          const m: Matrix6 = [
            numAt(operands, 0, 1),
            numAt(operands, 1, 0),
            numAt(operands, 2, 0),
            numAt(operands, 3, 1),
            numAt(operands, 4, 0),
            numAt(operands, 5, 0),
          ];
          state.ctm = mulMatrix(m, state.ctm);
        }
        break;
      case 'BT':
        inText = true;
        tm = [1, 0, 0, 1, 0, 0];
        tlm = [1, 0, 0, 1, 0, 0];
        break;
      case 'ET':
        inText = false;
        break;
      case 'Tf':
        if (operands.length >= 2 && operands[0].type === 'name') {
          state.fontKey = operands[0].value;
          state.fontSize = numAt(operands, 1, 12);
        }
        break;
      case 'Tc':
        state.charSpacing = numAt(operands, 0, 0);
        break;
      case 'Tw':
        state.wordSpacing = numAt(operands, 0, 0);
        break;
      case 'Tz':
        state.hScale = numAt(operands, 0, 100);
        break;
      case 'TL':
        state.leading = numAt(operands, 0, 0);
        break;
      case 'rg':
        if (operands.length >= 3) {
          state.fillColor = {
            r: Math.max(0, Math.min(1, numAt(operands, 0, 0))),
            g: Math.max(0, Math.min(1, numAt(operands, 1, 0))),
            b: Math.max(0, Math.min(1, numAt(operands, 2, 0))),
          };
        }
        break;
      case 'g':
        if (operands.length >= 1) {
          const v = Math.max(0, Math.min(1, numAt(operands, 0, 0)));
          state.fillColor = { r: v, g: v, b: v };
        }
        break;
      case 'k':
        if (operands.length >= 4) {
          const c = numAt(operands, 0, 0);
          const m = numAt(operands, 1, 0);
          const y = numAt(operands, 2, 0);
          const k = numAt(operands, 3, 0);
          state.fillColor = {
            r: Math.max(0, 1 - Math.min(1, c * (1 - k) + k)),
            g: Math.max(0, 1 - Math.min(1, m * (1 - k) + k)),
            b: Math.max(0, 1 - Math.min(1, y * (1 - k) + k)),
          };
        }
        break;
      case 'Td': {
        const tx = numAt(operands, 0, 0);
        const ty = numAt(operands, 1, 0);
        tlm = mulMatrix([1, 0, 0, 1, tx, ty], tlm);
        tm = [...tlm] as Matrix6;
        break;
      }
      case 'TD': {
        const tx = numAt(operands, 0, 0);
        const ty = numAt(operands, 1, 0);
        state.leading = -ty;
        tlm = mulMatrix([1, 0, 0, 1, tx, ty], tlm);
        tm = [...tlm] as Matrix6;
        break;
      }
      case 'Tm':
        if (operands.length >= 6) {
          tm = [
            numAt(operands, 0, 1),
            numAt(operands, 1, 0),
            numAt(operands, 2, 0),
            numAt(operands, 3, 1),
            numAt(operands, 4, 0),
            numAt(operands, 5, 0),
          ];
          tlm = [...tm] as Matrix6;
        }
        break;
      case 'T*':
        tlm = mulMatrix([1, 0, 0, 1, 0, -state.leading], tlm);
        tm = [...tlm] as Matrix6;
        break;
      case 'Tj':
      case 'TJ':
      case "'":
      case '"': {
        if (!inText) break;

        if (operator === "'") {
          tlm = mulMatrix([1, 0, 0, 1, 0, -state.leading], tlm);
          tm = [...tlm] as Matrix6;
        } else if (operator === '"') {
          state.wordSpacing = numAt(operands, 0, 0);
          state.charSpacing = numAt(operands, 1, 0);
          tlm = mulMatrix([1, 0, 0, 1, 0, -state.leading], tlm);
          tm = [...tlm] as Matrix6;
        }

        const font = fonts.get(state.fontKey);
        const combined = mulMatrix(tm, state.ctm);
        const effSize = Math.abs(state.fontSize) * Math.hypot(combined[2], combined[3]) || Math.abs(state.fontSize) || 12;
        const scaleX = Math.hypot(combined[0], combined[1]) * (state.hScale / 100);

        let text = '';
        let totalWidth = 0;

        if (operator === 'TJ' && operands[0]?.type === 'array') {
          for (const item of operands[0].items) {
            if (item.type === 'string' || item.type === 'hex') {
              const decoded = decodePdfBytes(item.bytes, font);
              text += decoded.text;
              const charCount = decoded.text.length;
              const spaceCount = (decoded.text.match(/ /g) ?? []).length;
              totalWidth +=
                (decoded.widthEm * Math.abs(state.fontSize) +
                  charCount * state.charSpacing +
                  spaceCount * state.wordSpacing) *
                scaleX;
            } else if (item.type === 'number') {
              // Kerning adjustment in thousandths of text space unit
              const kernPt = (-item.value / 1000) * Math.abs(state.fontSize) * scaleX;
              totalWidth += kernPt;
              if (item.value < -150 && text.length > 0 && !text.endsWith(' ')) {
                text += ' ';
              }
            }
          }
        } else {
          const strTok = operator === '"' ? operands[2] : operands[0];
          if (strTok && (strTok.type === 'string' || strTok.type === 'hex')) {
            const decoded = decodePdfBytes(strTok.bytes, font);
            text = decoded.text;
            const charCount = decoded.text.length;
            const spaceCount = (decoded.text.match(/ /g) ?? []).length;
            totalWidth =
              (decoded.widthEm * Math.abs(state.fontSize) +
                charCount * state.charSpacing +
                spaceCount * state.wordSpacing) *
              scaleX;
          }
        }

        const cleanText = text;
        if (cleanText.trim().length > 0) {
          const uniqueOpIndex = opOffset + op.index;
          textRuns.push({
            id: formXObjectName
              ? `p${pageIndex}-fm-${formXObjectName}-op${op.index}`
              : `p${pageIndex}-op${op.index}`,
            pageIndex,
            opIndex: uniqueOpIndex,
            localOpIndex: op.index,
            formXObjectName,
            text: cleanText,
            originalText: cleanText,
            x: combined[4],
            y: combined[5],
            width: Math.max(totalWidth, effSize * 0.5),
            height: effSize,
            fontKey: state.fontKey,
            fontFamily: font?.cleanFamily ?? 'Helvetica',
            fontSize: Number(effSize.toFixed(2)),
            color: { ...state.fillColor },
            alignment: 'left',
            charSpacing: state.charSpacing,
            wordSpacing: state.wordSpacing,
            isEdited: false,
            isDeleted: false,
            isSubstitutedFont: false,
          });
        }

        // Advance text matrix horizontally
        const textSpaceAdvance =
          scaleX !== 0 ? totalWidth / Math.hypot(state.ctm[0], state.ctm[1]) : 0;
        tm = mulMatrix([1, 0, 0, 1, textSpaceAdvance, 0], tm);
        break;
      }
      case 'Do': {
        if (operands[0]?.type === 'name') {
          doInvocations.push({
            name: operands[0].value,
            ctm: [...state.ctm] as Matrix6,
            opIndex: op.index,
          });
          // CTM maps unit square [0,0]..[1,1] to page space for Image XObjects
          const x0 = state.ctm[4];
          const y0 = state.ctm[5];
          const w = Math.hypot(state.ctm[0], state.ctm[1]);
          const h = Math.hypot(state.ctm[2], state.ctm[3]);
          images.push({
            id: `p${pageIndex}-img${op.index}`,
            pageIndex,
            opIndex: op.index,
            xObjectName: operands[0].value,
            x: x0,
            y: y0,
            width: w,
            height: h,
            isRemoved: false,
          });
        }
        break;
      }
      default:
        break;
    }
  }

  return { textRuns, images, doInvocations };
}

/**
 * Groups adjacent PDF text-showing operators that share the same baseline, font size,
 * color, and form context into logical phrases/lines while keeping separate table
 * columns and distant blocks distinct.
 */
export function groupTextRuns(runs: PdfTextRun[]): PdfTextRun[] {
  if (runs.length <= 1) {
    return runs.map((r) => ({ ...r, groupedOpIndices: [r.opIndex] }));
  }

  // Sort by formXObjectName, then top-to-bottom baseline (y desc), then left-to-right (x asc)
  const sorted = [...runs].sort((a, b) => {
    const fmCmp = (a.formXObjectName ?? '').localeCompare(b.formXObjectName ?? '');
    if (fmCmp !== 0) return fmCmp;
    const tol = Math.max(a.fontSize, b.fontSize, 8) * 0.35;
    if (Math.abs(a.y - b.y) > tol) return b.y - a.y;
    return a.x - b.x;
  });

  const grouped: PdfTextRun[] = [];
  let current: PdfTextRun = { ...sorted[0], groupedOpIndices: [sorted[0].opIndex] };

  for (let i = 1; i < sorted.length; i++) {
    const next = sorted[i];
    const maxSize = Math.max(current.fontSize, next.fontSize, 8);
    const sameForm = (current.formXObjectName ?? '') === (next.formXObjectName ?? '');
    const sameBaseline = Math.abs(current.y - next.y) <= maxSize * 0.35;
    const sameSize = Math.abs(current.fontSize - next.fontSize) <= 0.6;
    const sameFont = current.fontFamily === next.fontFamily;
    const sameColor =
      Math.abs(current.color.r - next.color.r) <= 0.05 &&
      Math.abs(current.color.g - next.color.g) <= 0.05 &&
      Math.abs(current.color.b - next.color.b) <= 0.05;

    const curEnd = current.x + current.width;
    const gap = next.x - curEnd;
    const reasonableGap = gap >= -maxSize * 0.35 && gap <= maxSize * 1.25;

    if (sameForm && sameBaseline && sameSize && sameFont && sameColor && reasonableGap) {
      const needsSpace =
        gap > maxSize * 0.16 &&
        !current.text.endsWith(' ') &&
        !next.text.startsWith(' ');
      const joinedText = current.text + (needsSpace ? ' ' : '') + next.text;
      const newEnd = Math.max(curEnd, next.x + next.width);
      current = {
        ...current,
        text: joinedText,
        originalText: joinedText,
        width: Math.max(current.width, newEnd - current.x),
        height: Math.max(current.height, next.height),
        groupedOpIndices: [...(current.groupedOpIndices ?? [current.opIndex]), next.opIndex],
      };
    } else {
      grouped.push(current);
      current = { ...next, groupedOpIndices: [next.opIndex] };
    }
  }
  grouped.push(current);

  return grouped;
}

export interface PatchedStreamResult {
  ops: ContentOp[];
  substitutions: FontSubstitutionNotice[];
  neededStandardFonts: Set<Exclude<StandardFontChoice, 'Original'>>;
}

function makeNumToken(n: number): PdfToken {
  const s = Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/\.?0+$/, '');
  return { type: 'number', value: n, raw: s };
}

/**
 * Applies text-run patches and image removals directly to the parsed PDF content stream
 * operators, preserving all surrounding layout, graphics, tables, and headers/footers.
 */
export function patchContentStreamOps(
  ops: ContentOp[],
  pageIndex: number,
  fonts: Map<string, PdfFontResource>,
  textPatches: Map<number, TextRunPatch>,
  removedImageOps: Set<number>,
  standardFontKeyLookup: (font: Exclude<StandardFontChoice, 'Original'>) => string,
): PatchedStreamResult {
  const outOps: ContentOp[] = [];
  const substitutions: FontSubstitutionNotice[] = [];
  const neededStandardFonts = new Set<Exclude<StandardFontChoice, 'Original'>>();

  // Pre-scan original text operators so subsetted fonts know which characters
  // actually exist in the original page content stream before patching.
  let scanFontKey = '';
  for (const op of ops) {
    if (op.operator === 'Tf' && op.operands[0]?.type === 'name') {
      scanFontKey = op.operands[0].value;
    } else if (op.operator === 'Tj' || op.operator === "'" || op.operator === '"') {
      const f = fonts.get(scanFontKey);
      if (f?.isSubsetted) {
        const strTok = op.operands.find((t) => t.type === 'string' || t.type === 'hex');
        if (strTok && (strTok.type === 'string' || strTok.type === 'hex')) {
          decodePdfBytes(strTok.bytes, f);
        }
      }
    } else if (op.operator === 'TJ' && op.operands[0]?.type === 'array') {
      const f = fonts.get(scanFontKey);
      if (f?.isSubsetted) {
        for (const item of op.operands[0].items) {
          if (item.type === 'string' || item.type === 'hex') decodePdfBytes(item.bytes, f);
        }
      }
    }
  }

  let curFontKey = '';
  let curFontSize = 12;
  let curTc = 0;
  let curTw = 0;
  let curColor: RgbColor = { r: 0, g: 0, b: 0 };
  let curCmyk: [number, number, number, number] = [0, 0, 0, 1];
  let curColorOp: 'rg' | 'g' | 'k' = 'g';
  const ctmStack: Matrix6[] = [];
  let ctm: Matrix6 = [1, 0, 0, 1, 0, 0];
  let tm: Matrix6 = [1, 0, 0, 1, 0, 0];
  let tlm: Matrix6 = [1, 0, 0, 1, 0, 0];
  let leading = 0;

  for (const op of ops) {
    // Track current state so we can restore it after a patched operator
    if (op.operator === 'q') {
      ctmStack.push([...ctm] as Matrix6);
    } else if (op.operator === 'Q') {
      if (ctmStack.length > 0) ctm = ctmStack.pop()!;
    } else if (op.operator === 'cm' && op.operands.length >= 6) {
      ctm = mulMatrix(
        [
          numAt(op.operands, 0, 1),
          numAt(op.operands, 1, 0),
          numAt(op.operands, 2, 0),
          numAt(op.operands, 3, 1),
          numAt(op.operands, 4, 0),
          numAt(op.operands, 5, 0),
        ],
        ctm,
      );
    } else if (op.operator === 'BT') {
      tm = [1, 0, 0, 1, 0, 0];
      tlm = [1, 0, 0, 1, 0, 0];
    } else if (op.operator === 'TL') {
      leading = numAt(op.operands, 0, 0);
    } else if (op.operator === 'Td') {
      tlm = mulMatrix([1, 0, 0, 1, numAt(op.operands, 0, 0), numAt(op.operands, 1, 0)], tlm);
      tm = [...tlm] as Matrix6;
    } else if (op.operator === 'TD') {
      const ty = numAt(op.operands, 1, 0);
      leading = -ty;
      tlm = mulMatrix([1, 0, 0, 1, numAt(op.operands, 0, 0), ty], tlm);
      tm = [...tlm] as Matrix6;
    } else if (op.operator === 'T*') {
      tlm = mulMatrix([1, 0, 0, 1, 0, -leading], tlm);
      tm = [...tlm] as Matrix6;
    } else if (op.operator === 'Tm' && op.operands.length >= 6) {
      tm = [
        numAt(op.operands, 0, 1),
        numAt(op.operands, 1, 0),
        numAt(op.operands, 2, 0),
        numAt(op.operands, 3, 1),
        numAt(op.operands, 4, 0),
        numAt(op.operands, 5, 0),
      ];
      tlm = [...tm] as Matrix6;
    } else if (op.operator === 'Tf' && op.operands[0]?.type === 'name') {
      curFontKey = op.operands[0].value;
      curFontSize = numAt(op.operands, 1, 12);
    } else if (op.operator === 'Tc') {
      curTc = numAt(op.operands, 0, 0);
    } else if (op.operator === 'Tw') {
      curTw = numAt(op.operands, 0, 0);
    } else if (op.operator === 'rg' && op.operands.length >= 3) {
      curColor = {
        r: numAt(op.operands, 0, 0),
        g: numAt(op.operands, 1, 0),
        b: numAt(op.operands, 2, 0),
      };
      curColorOp = 'rg';
    } else if (op.operator === 'g' && op.operands.length >= 1) {
      const v = numAt(op.operands, 0, 0);
      curColor = { r: v, g: v, b: v };
      curColorOp = 'g';
    } else if (op.operator === 'k' && op.operands.length >= 4) {
      curCmyk = [
        numAt(op.operands, 0, 0),
        numAt(op.operands, 1, 0),
        numAt(op.operands, 2, 0),
        numAt(op.operands, 3, 1),
      ];
      curColorOp = 'k';
    }

    // Remove embedded image XObject if requested
    if (removedImageOps.has(op.index) && op.operator === 'Do') {
      continue;
    }

    const patch = textPatches.get(op.index);
    if (!patch) {
      outOps.push(op);
      continue;
    }

    // Genuine deletion: replace with empty Tj so Tlm/Td relative offsets stay intact
    if (patch.deleted) {
      outOps.push({
        index: op.index,
        operator: 'Tj',
        operands: [{ type: 'string', bytes: new Uint8Array(0), raw: '()' }],
      });
      continue;
    }

    const comb = mulMatrix(tm, ctm);
    const scaleY = Math.hypot(comb[2], comb[3]) || 1;
    const origFont = fonts.get(curFontKey);
    let targetFontKey = curFontKey;
    let targetFontSize =
      patch.fontSize !== undefined ? patch.fontSize / scaleY : curFontSize;
    let useStandardFont: Exclude<StandardFontChoice, 'Original'> | null = null;

    if (patch.fontFamily && patch.fontFamily !== 'Original') {
      useStandardFont = patch.fontFamily;
      neededStandardFonts.add(useStandardFont);
      targetFontKey = standardFontKeyLookup(useStandardFont);
    }

    const targetText = patch.text;
    let encodedBytes: Uint8Array | null = null;
    let isHex = false;

    if (targetText !== undefined) {
      if (!useStandardFont) {
        const enc = encodeTextForExistingFont(targetText, origFont);
        if (enc.ok && enc.bytes) {
          encodedBytes = enc.bytes;
          isHex = Boolean(enc.isHex);
        } else {
          // Original embedded/subset font lacks glyphs for the new text -> substitute cleanly
          useStandardFont = chooseSubstituteStandardFont(origFont?.cleanFamily ?? 'Helvetica');
          neededStandardFonts.add(useStandardFont);
          targetFontKey = standardFontKeyLookup(useStandardFont);
          encodedBytes = encodeWinAnsiBytes(targetText);
          isHex = false;
          substitutions.push({
            pageIndex,
            runId: `p${pageIndex}-op${op.index}`,
            originalFont: origFont?.cleanFamily ?? 'Embedded Font',
            substitutedFont: useStandardFont,
            reason: `Original font lacks glyphs for: ${enc.missingChars.slice(0, 6).join(', ')}`,
          });
        }
      } else {
        encodedBytes = encodeWinAnsiBytes(targetText);
        isHex = false;
      }
    }

    const needFontOverride =
      targetFontKey !== curFontKey || Math.abs(targetFontSize - curFontSize) > 0.01;
    const needColorOverride = patch.color !== undefined;
    const dx = patch.dx ?? 0;
    const dy = patch.dy ?? 0;
    const needMove = Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01;

    // Convert user-space (dx, dy) into text-space (tx, ty) via inverse of (Tm * CTM)
    let tx = dx;
    let ty = dy;
    if (needMove) {
      const comb = mulMatrix(tm, ctm);
      const det = comb[0] * comb[3] - comb[1] * comb[2];
      if (Math.abs(det) > 1e-6) {
        tx = (dx * comb[3] - dy * comb[2]) / det;
        ty = (dy * comb[0] - dx * comb[1]) / det;
      }
      outOps.push({
        index: op.index,
        operator: 'Td',
        operands: [makeNumToken(tx), makeNumToken(ty)],
      });
    }

    const needSpacingReset =
      useStandardFont !== null && (Math.abs(curTc) > 0.001 || Math.abs(curTw) > 0.001);

    if (needSpacingReset) {
      if (Math.abs(curTc) > 0.001) {
        outOps.push({ index: op.index, operator: 'Tc', operands: [makeNumToken(0)] });
      }
      if (Math.abs(curTw) > 0.001) {
        outOps.push({ index: op.index, operator: 'Tw', operands: [makeNumToken(0)] });
      }
    }

    if (needFontOverride && targetFontKey) {
      outOps.push({
        index: op.index,
        operator: 'Tf',
        operands: [
          { type: 'name', value: targetFontKey, raw: '/' + targetFontKey },
          makeNumToken(targetFontSize),
        ],
      });
    }

    if (needColorOverride && patch.color) {
      outOps.push({
        index: op.index,
        operator: 'rg',
        operands: [
          makeNumToken(patch.color.r),
          makeNumToken(patch.color.g),
          makeNumToken(patch.color.b),
        ],
      });
    }

    if (encodedBytes !== null) {
      if (op.operator === "'" || op.operator === '"') {
        if (op.operator === '"' && op.operands.length >= 2) {
          const twTok = op.operands[0];
          const tcTok = op.operands[1];
          if (twTok.type === 'number') {
            outOps.push({ index: op.index, operator: 'Tw', operands: [twTok] });
          }
          if (tcTok.type === 'number') {
            outOps.push({ index: op.index, operator: 'Tc', operands: [tcTok] });
          }
        }
        outOps.push({ index: op.index, operator: 'T*', operands: [] });
      }
      outOps.push({
        index: op.index,
        operator: 'Tj',
        operands: [
          isHex
            ? { type: 'hex', bytes: encodedBytes, raw: formatPdfHexString(encodedBytes) }
            : { type: 'string', bytes: encodedBytes, raw: formatPdfLiteralString(encodedBytes) },
        ],
      });
    } else {
      // Keep original text bytes, just with updated font/color/position
      outOps.push(op);
    }

    // Restore graphics/text state so subsequent operators in the same BT..ET are unaffected
    if (needColorOverride) {
      if (curColorOp === 'rg') {
        outOps.push({
          index: op.index,
          operator: 'rg',
          operands: [
            makeNumToken(curColor.r),
            makeNumToken(curColor.g),
            makeNumToken(curColor.b),
          ],
        });
      } else if (curColorOp === 'k') {
        outOps.push({
          index: op.index,
          operator: 'k',
          operands: [
            makeNumToken(curCmyk[0]),
            makeNumToken(curCmyk[1]),
            makeNumToken(curCmyk[2]),
            makeNumToken(curCmyk[3]),
          ],
        });
      } else {
        outOps.push({
          index: op.index,
          operator: 'g',
          operands: [makeNumToken(curColor.r)],
        });
      }
    }

    if (needSpacingReset) {
      if (Math.abs(curTc) > 0.001) {
        outOps.push({ index: op.index, operator: 'Tc', operands: [makeNumToken(curTc)] });
      }
      if (Math.abs(curTw) > 0.001) {
        outOps.push({ index: op.index, operator: 'Tw', operands: [makeNumToken(curTw)] });
      }
    }

    if (needFontOverride && curFontKey) {
      outOps.push({
        index: op.index,
        operator: 'Tf',
        operands: [
          { type: 'name', value: curFontKey, raw: '/' + curFontKey },
          makeNumToken(curFontSize),
        ],
      });
    }

    if (needMove) {
      outOps.push({
        index: op.index,
        operator: 'Td',
        operands: [makeNumToken(-tx), makeNumToken(-ty)],
      });
    }
  }

  return { ops: outOps, substitutions, neededStandardFonts };
}
