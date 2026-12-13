import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  decodePDFRawStream,
  type PDFContext,
} from 'pdf-lib';
import type { StandardFontChoice } from './types';

// WinAnsi (CP1252) differences from Latin-1 in 0x80..0x9F
const WIN_ANSI_EXTRA: Record<number, number> = {
  0x80: 0x20ac, // €
  0x82: 0x201a, // ‚
  0x83: 0x0192, // ƒ
  0x84: 0x201e, // „
  0x85: 0x2026, // …
  0x86: 0x2020, // †
  0x87: 0x2021, // ‡
  0x88: 0x02c6, // ˆ
  0x89: 0x2030, // ‰
  0x8a: 0x0160, // Š
  0x8b: 0x2039, // ‹
  0x8c: 0x0152, // Œ
  0x8e: 0x017d, // Ž
  0x91: 0x2018, // ‘
  0x92: 0x2019, // ’
  0x93: 0x201c, // “
  0x94: 0x201d, // ”
  0x95: 0x2022, // •
  0x96: 0x2013, // –
  0x97: 0x2014, // —
  0x98: 0x02dc, // ˜
  0x99: 0x2122, // ™
  0x9a: 0x0161, // š
  0x9b: 0x203a, // ›
  0x9c: 0x0153, // œ
  0x9e: 0x017e, // ž
  0x9f: 0x0178, // Ÿ
};

const WIN_ANSI_REVERSE: Map<string, number> = (() => {
  const map = new Map<string, number>();
  for (let i = 0x20; i <= 0xff; i++) {
    const code = WIN_ANSI_EXTRA[i] ?? i;
    map.set(String.fromCharCode(code), i);
  }
  return map;
})();

const GLYPH_NAME_TO_UNICODE: Record<string, string> = {
  space: ' ',
  exclam: '!',
  quotedbl: '"',
  numbersign: '#',
  dollar: '$',
  percent: '%',
  ampersand: '&',
  quotesingle: "'",
  parenleft: '(',
  parenright: ')',
  asterisk: '*',
  plus: '+',
  comma: ',',
  hyphen: '-',
  minus: '-',
  period: '.',
  slash: '/',
  colon: ':',
  semicolon: ';',
  less: '<',
  equal: '=',
  greater: '>',
  question: '?',
  at: '@',
  bracketleft: '[',
  backslash: '\\',
  bracketright: ']',
  asciicircum: '^',
  underscore: '_',
  grave: '`',
  braceleft: '{',
  bar: '|',
  braceright: '}',
  asciitilde: '~',
  bullet: '•',
  endash: '–',
  emdash: '—',
  quoteleft: '‘',
  quoteright: '’',
  quotedblleft: '“',
  quotedblright: '”',
  Euro: '€',
  trademark: '™',
  copyright: '©',
  registered: '®',
  degree: '°',
  plusminus: '±',
  multiply: '×',
  divide: '÷',
  fi: 'ﬁ',
  fl: 'ﬂ',
  nbspace: ' ',
};

export interface PdfFontResource {
  key: string;
  baseFont: string;
  cleanFamily: string;
  subtype: string;
  isType0: boolean;
  isSubsetted: boolean;
  bytesPerChar: 1 | 2;
  /** code -> unicode string */
  toUnicode: Map<number, string>;
  /** unicode char -> code */
  fromUnicode: Map<string, number>;
  /** code -> width in 1/1000 em */
  widths: Map<number, number>;
  defaultWidth: number;
  hasToUnicode: boolean;
  /** Characters actually observed in original PDF content streams for this font */
  observedChars: Set<string>;
}

export function hasSubsetPrefix(baseFont: string): boolean {
  const clean = baseFont.startsWith('/') ? baseFont.slice(1) : baseFont;
  return /^[A-Z]{6}\+/.test(clean);
}

export function stripSubsetPrefix(baseFont: string): string {
  const clean = baseFont.startsWith('/') ? baseFont.slice(1) : baseFont;
  const plusIdx = clean.indexOf('+');
  if (plusIdx === 6 && /^[A-Z]{6}$/.test(clean.slice(0, 6))) {
    return clean.slice(7);
  }
  return clean;
}

export function decodeWinAnsiByte(b: number): string {
  const mapped = WIN_ANSI_EXTRA[b] ?? b;
  return String.fromCharCode(mapped);
}

function parseHexToInt(hex: string): number {
  return parseInt(hex, 16);
}

function decodeUtf16BeHex(hex: string): string {
  const clean = hex.replace(/\s+/g, '');
  if (clean.length === 0) return '';
  let out = '';
  for (let i = 0; i < clean.length; i += 4) {
    const chunk = clean.slice(i, i + 4).padEnd(4, '0');
    const codeUnit = parseInt(chunk, 16);
    if (codeUnit !== 0) {
      out += String.fromCharCode(codeUnit);
    }
  }
  return out;
}

export function parseToUnicodeCMap(cmapText: string): {
  toUnicode: Map<number, string>;
  fromUnicode: Map<string, number>;
  bytesPerChar: 1 | 2;
} {
  const toUnicode = new Map<number, string>();
  const fromUnicode = new Map<string, number>();
  let bytesPerChar: 1 | 2 = 1;

  // Detect codespacerange width
  const csMatch = cmapText.match(/begincodespacerange\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/);
  if (csMatch && csMatch[1].length >= 4) {
    bytesPerChar = 2;
  }

  // Parse beginbfchar ... endbfchar
  const bfCharBlocks = cmapText.matchAll(/beginbfchar([\s\S]*?)endbfchar/g);
  for (const block of bfCharBlocks) {
    const lines = block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g);
    for (const m of lines) {
      if (m[1].length >= 4) bytesPerChar = 2;
      const src = parseHexToInt(m[1]);
      const dst = decodeUtf16BeHex(m[2]);
      if (dst) {
        toUnicode.set(src, dst);
        if (!fromUnicode.has(dst)) {
          fromUnicode.set(dst, src);
        }
      }
    }
  }

  // Parse beginbfrange ... endbfrange
  const bfRangeBlocks = cmapText.matchAll(/beginbfrange([\s\S]*?)endbfrange/g);
  for (const block of bfRangeBlocks) {
    const body = block[1];
    // Form 1: <start> <end> <dstStart>
    const simpleRanges = body.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g);
    for (const m of simpleRanges) {
      if (m[1].length >= 4) bytesPerChar = 2;
      const start = parseHexToInt(m[1]);
      const end = parseHexToInt(m[2]);
      let dst = parseHexToInt(m[3]);
      for (let code = start; code <= end && code - start < 4096; code++) {
        const ch = String.fromCodePoint(dst);
        toUnicode.set(code, ch);
        if (!fromUnicode.has(ch)) {
          fromUnicode.set(ch, code);
        }
        dst++;
      }
    }

    // Form 2: <start> <end> [<dst1> <dst2> ...]
    const arrayRanges = body.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*\[([^\]]+)\]/g);
    for (const m of arrayRanges) {
      if (m[1].length >= 4) bytesPerChar = 2;
      const start = parseHexToInt(m[1]);
      const end = parseHexToInt(m[2]);
      const items = [...m[3].matchAll(/<([0-9a-fA-F]+)>/g)];
      for (let i = 0; i < items.length && start + i <= end; i++) {
        const ch = decodeUtf16BeHex(items[i][1]);
        if (ch) {
          toUnicode.set(start + i, ch);
          if (!fromUnicode.has(ch)) {
            fromUnicode.set(ch, start + i);
          }
        }
      }
    }
  }

  return { toUnicode, fromUnicode, bytesPerChar };
}

function resolveObj(context: PDFContext, obj: unknown): unknown {
  if (obj instanceof PDFRef) {
    return context.lookup(obj);
  }
  return obj;
}

function decodeStreamText(streamObj: unknown): string {
  if (streamObj instanceof PDFRawStream) {
    const bytes = decodePDFRawStream(streamObj).decode();
    return new TextDecoder('latin1').decode(bytes);
  }
  if (streamObj instanceof PDFStream) {
    const contents = streamObj.getContents();
    return new TextDecoder('latin1').decode(contents);
  }
  return '';
}

export function extractFontResource(
  context: PDFContext,
  fontKey: string,
  fontDict: PDFDict,
): PdfFontResource {
  const subtypeObj = resolveObj(context, fontDict.get(PDFName.of('Subtype')));
  const subtype = subtypeObj instanceof PDFName ? subtypeObj.decodeText() : 'Type1';

  const baseFontObj = resolveObj(context, fontDict.get(PDFName.of('BaseFont')));
  const baseFont = baseFontObj instanceof PDFName ? baseFontObj.decodeText() : 'Helvetica';
  const cleanFamily = stripSubsetPrefix(baseFont);
  const isSubsetted = hasSubsetPrefix(baseFont);

  const isType0 = subtype === 'Type0';
  let bytesPerChar: 1 | 2 = isType0 ? 2 : 1;

  const toUnicode = new Map<number, string>();
  const fromUnicode = new Map<string, number>();
  let hasToUnicode = false;

  // 1. Parse ToUnicode CMap if present
  const toUnicodeObj = resolveObj(context, fontDict.get(PDFName.of('ToUnicode')));
  if (toUnicodeObj) {
    const cmapText = decodeStreamText(toUnicodeObj);
    if (cmapText) {
      const parsed = parseToUnicodeCMap(cmapText);
      for (const [k, v] of parsed.toUnicode) toUnicode.set(k, v);
      for (const [k, v] of parsed.fromUnicode) fromUnicode.set(k, v);
      if (isType0) bytesPerChar = parsed.bytesPerChar;
      hasToUnicode = toUnicode.size > 0;
    }
  }

  // 2. If single-byte font without full ToUnicode, populate WinAnsi baseline + /Differences
  if (!isType0 && !hasToUnicode) {
    for (let i = 0x20; i <= 0xff; i++) {
      const ch = decodeWinAnsiByte(i);
      toUnicode.set(i, ch);
      if (!fromUnicode.has(ch)) fromUnicode.set(ch, i);
    }

    const encObj = resolveObj(context, fontDict.get(PDFName.of('Encoding')));
    if (encObj instanceof PDFDict) {
      const diffs = resolveObj(context, encObj.get(PDFName.of('Differences')));
      if (diffs instanceof PDFArray) {
        let code = 0;
        for (let i = 0; i < diffs.size(); i++) {
          const item = resolveObj(context, diffs.get(i));
          if (item instanceof PDFNumber) {
            code = item.asNumber();
          } else if (item instanceof PDFName) {
            const glyph = item.decodeText();
            const ch =
              GLYPH_NAME_TO_UNICODE[glyph] ??
              (glyph.length === 1 ? glyph : undefined);
            if (ch) {
              toUnicode.set(code, ch);
              fromUnicode.set(ch, code);
            }
            code++;
          }
        }
      }
    }
  }

  // 3. Extract character widths (in 1/1000 em)
  const widths = new Map<number, number>();
  let defaultWidth = 500;

  if (!isType0) {
    const firstCharObj = resolveObj(context, fontDict.get(PDFName.of('FirstChar')));
    const widthsObj = resolveObj(context, fontDict.get(PDFName.of('Widths')));
    if (firstCharObj instanceof PDFNumber && widthsObj instanceof PDFArray) {
      const firstChar = firstCharObj.asNumber();
      for (let i = 0; i < widthsObj.size(); i++) {
        const wObj = resolveObj(context, widthsObj.get(i));
        if (wObj instanceof PDFNumber) {
          widths.set(firstChar + i, wObj.asNumber());
        }
      }
    }
  } else {
    const descArr = resolveObj(context, fontDict.get(PDFName.of('DescendantFonts')));
    if (descArr instanceof PDFArray && descArr.size() > 0) {
      const cidFont = resolveObj(context, descArr.get(0));
      if (cidFont instanceof PDFDict) {
        const dwObj = resolveObj(context, cidFont.get(PDFName.of('DW')));
        if (dwObj instanceof PDFNumber) {
          defaultWidth = dwObj.asNumber();
        }
        const wArr = resolveObj(context, cidFont.get(PDFName.of('W')));
        if (wArr instanceof PDFArray) {
          let i = 0;
          while (i < wArr.size()) {
            const cFirstObj = resolveObj(context, wArr.get(i));
            const nextObj = resolveObj(context, wArr.get(i + 1));
            if (cFirstObj instanceof PDFNumber && nextObj instanceof PDFArray) {
              const cFirst = cFirstObj.asNumber();
              for (let j = 0; j < nextObj.size(); j++) {
                const wVal = resolveObj(context, nextObj.get(j));
                if (wVal instanceof PDFNumber) {
                  widths.set(cFirst + j, wVal.asNumber());
                }
              }
              i += 2;
            } else if (cFirstObj instanceof PDFNumber && nextObj instanceof PDFNumber) {
              const cLast = nextObj.asNumber();
              const wVal = resolveObj(context, wArr.get(i + 2));
              if (wVal instanceof PDFNumber) {
                for (let c = cFirstObj.asNumber(); c <= cLast && c - cFirstObj.asNumber() < 2048; c++) {
                  widths.set(c, wVal.asNumber());
                }
              }
              i += 3;
            } else {
              i++;
            }
          }
        }
      }
    }
  }

  return {
    key: fontKey,
    baseFont,
    cleanFamily,
    subtype,
    isType0,
    isSubsetted,
    bytesPerChar,
    toUnicode,
    fromUnicode,
    widths,
    defaultWidth,
    hasToUnicode,
    observedChars: new Set<string>(),
  };
}

function estimateCharWidthUnits(ch: string, cleanFamily: string): number {
  const lower = cleanFamily.toLowerCase();
  if (lower.includes('courier') || lower.includes('mono')) return 600;

  let w = 550;
  if (ch === ' ' || ch === '.' || ch === ',' || ch === ':' || ch === ';' || ch === '!' || ch === '|') {
    w = 290;
  } else if (ch === 'i' || ch === 'l' || ch === 'j' || ch === 't' || ch === 'f' || ch === 'r' || ch === 'I') {
    w = 320;
  } else if (ch === 'm' || ch === 'w' || ch === 'M' || ch === 'W') {
    w = 840;
  } else if (ch >= 'A' && ch <= 'Z') {
    w = 720;
  } else if (ch >= '0' && ch <= '9') {
    w = 570;
  } else if (ch === '&' || ch === '%' || ch === '@' || ch === '#') {
    w = 760;
  }

  if (lower.includes('bold') || lower.includes('black') || lower.includes('heavy')) {
    w *= 1.09;
  }
  if (lower.includes('times') || lower.includes('serif')) {
    w *= 0.93;
  }
  return w;
}

export function decodePdfBytes(
  bytes: Uint8Array,
  font: PdfFontResource | undefined,
): { text: string; widthEm: number } {
  if (!font) {
    let text = '';
    for (let i = 0; i < bytes.length; i++) {
      text += decodeWinAnsiByte(bytes[i]);
    }
    return { text, widthEm: bytes.length * 0.55 };
  }

  let text = '';
  let widthUnits = 0;
  const step = font.bytesPerChar;

  for (let i = 0; i < bytes.length; i += step) {
    const code =
      step === 2 && i + 1 < bytes.length
        ? (bytes[i] << 8) | bytes[i + 1]
        : bytes[i];
    let ch = '';
    const mapped = font.toUnicode.get(code);
    if (mapped !== undefined) {
      ch = mapped;
    } else if (step === 1) {
      ch = decodeWinAnsiByte(code);
    }
    text += ch;
    if (ch) font.observedChars.add(ch);
    const explicitW = font.widths.get(code);
    widthUnits += explicitW !== undefined ? explicitW : estimateCharWidthUnits(ch || ' ', font.cleanFamily);
  }

  return { text, widthEm: widthUnits / 1000 };
}

/**
 * Checks whether all characters in `text` can be encoded using `font`'s existing
 * character map / encoding.
 */
export function encodeTextForExistingFont(
  text: string,
  font: PdfFontResource | undefined,
): { ok: boolean; bytes?: Uint8Array; isHex?: boolean; missingChars: string[] } {
  if (!font) {
    return { ok: false, missingChars: [...new Set(text)] };
  }

  const missing: string[] = [];
  const outBytes: number[] = [];

  for (const ch of text) {
    if (font.isType0) {
      const code = font.fromUnicode.get(ch);
      if (code === undefined) {
        missing.push(ch);
      } else if (
        ch.trim() !== '' &&
        font.widths.size > 0 &&
        font.widths.has(code) &&
        (font.widths.get(code) ?? 0) <= 0
      ) {
        missing.push(ch);
      } else {
        if (font.bytesPerChar === 2) {
          outBytes.push((code >> 8) & 0xff, code & 0xff);
        } else {
          outBytes.push(code & 0xff);
        }
      }
    } else {
      // If a single-byte font provides ToUnicode, only trust characters present in ToUnicode
      // rather than blindly falling back to WinAnsi (which emits .notdef boxes on subset fonts).
      const code = font.hasToUnicode
        ? font.fromUnicode.get(ch)
        : (font.fromUnicode.get(ch) ?? WIN_ANSI_REVERSE.get(ch));
      if (code === undefined) {
        missing.push(ch);
      } else if (
        ch.trim() !== '' &&
        font.widths.size > 0 &&
        (!font.widths.has(code) || (font.widths.get(code) ?? 0) <= 0)
      ) {
        missing.push(ch);
      } else if (
        font.isSubsetted &&
        !font.hasToUnicode &&
        ch.trim() !== '' &&
        font.observedChars.size > 0 &&
        !font.observedChars.has(ch)
      ) {
        missing.push(ch);
      } else {
        outBytes.push(code & 0xff);
      }
    }
  }

  if (missing.length > 0) {
    return { ok: false, missingChars: [...new Set(missing)] };
  }

  return {
    ok: true,
    bytes: new Uint8Array(outBytes),
    isHex: font.isType0,
    missingChars: [],
  };
}

export function encodeWinAnsiBytes(text: string): Uint8Array {
  const bytes: number[] = [];
  for (const ch of text) {
    const code = WIN_ANSI_REVERSE.get(ch);
    bytes.push(code !== undefined ? code : 0x3f); // '?' fallback for unrepresentable char
  }
  return new Uint8Array(bytes);
}

/**
 * Suggests the closest PDF Standard 14 font for a given embedded font name.
 */
export function chooseSubstituteStandardFont(
  originalFontName: string,
): Exclude<StandardFontChoice, 'Original'> {
  const lower = originalFontName.toLowerCase();
  const isBold = lower.includes('bold') || lower.includes('black') || lower.includes('heavy') || lower.includes('semibold');
  const isItalic = lower.includes('italic') || lower.includes('oblique');

  if (lower.includes('courier') || lower.includes('mono') || lower.includes('consola') || lower.includes('code')) {
    if (isBold && isItalic) return 'Courier-BoldOblique';
    if (isBold) return 'Courier-Bold';
    if (isItalic) return 'Courier-Oblique';
    return 'Courier';
  }

  if (
    lower.includes('times') ||
    lower.includes('serif') ||
    lower.includes('georgia') ||
    lower.includes('garamond') ||
    lower.includes('cambria') ||
    lower.includes('palatino')
  ) {
    if (isBold && isItalic) return 'Times-BoldItalic';
    if (isBold) return 'Times-Bold';
    if (isItalic) return 'Times-Italic';
    return 'Times-Roman';
  }

  if (isBold && isItalic) return 'Helvetica-BoldOblique';
  if (isBold) return 'Helvetica-Bold';
  if (isItalic) return 'Helvetica-Oblique';
  return 'Helvetica';
}
