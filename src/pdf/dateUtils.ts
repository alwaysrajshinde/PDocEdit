export type DateFormatStyle = 'ordinal' | 'long' | 'dmy' | 'iso';

export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function getOrdinalSuffix(day: number): string {
  if (day >= 11 && day <= 13) return 'th';
  switch (day % 10) {
    case 1:
      return 'st';
    case 2:
      return 'nd';
    case 3:
      return 'rd';
    default:
      return 'th';
  }
}

export function formatPdfDateChoice(date: Date, style: DateFormatStyle): string {
  const d = date.getDate();
  const m = date.getMonth();
  const y = date.getFullYear();
  const pad = (n: number) => String(n).padStart(2, '0');

  switch (style) {
    case 'ordinal':
      return `${d}${getOrdinalSuffix(d)} ${MONTHS[m]} ${y}`;
    case 'long':
      return `${MONTHS[m]} ${d}, ${y}`;
    case 'dmy':
      return `${pad(d)}/${pad(m + 1)}/${y}`;
    case 'iso':
      return `${y}-${pad(m + 1)}-${pad(d)}`;
  }
}

const DATE_PATTERN =
  /\b(\d{1,2}(?:st|nd|rd|th)?\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}|(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4}|\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{2}-\d{2})\b/i;

export function detectDateInText(text: string): {
  matched: string;
  date: Date;
  style: DateFormatStyle;
} | null {
  const m = text.match(DATE_PATTERN);
  if (!m) return null;
  const raw = m[1];

  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) {
    return {
      matched: raw,
      date: new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])),
      style: 'iso',
    };
  }

  const dmy = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmy) {
    return {
      matched: raw,
      date: new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1])),
      style: 'dmy',
    };
  }

  const ord = raw.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})$/);
  if (ord) {
    const mIdx = MONTHS.findIndex((mo) => mo.toLowerCase() === ord[2].toLowerCase());
    if (mIdx >= 0) {
      return {
        matched: raw,
        date: new Date(Number(ord[3]), mIdx, Number(ord[1])),
        style: 'ordinal',
      };
    }
  }

  const lng = raw.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  if (lng) {
    const mIdx = MONTHS.findIndex((mo) => mo.toLowerCase() === lng[1].toLowerCase());
    if (mIdx >= 0) {
      return {
        matched: raw,
        date: new Date(Number(lng[3]), mIdx, Number(lng[2])),
        style: 'long',
      };
    }
  }

  return null;
}
