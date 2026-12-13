import { detectDateInText } from './dateUtils';
import type { ParsedDocumentData } from './pdfEngine';
import type { TextRunPatch } from './types';

export type SmartFieldKind = 'date' | 'email' | 'phone' | 'amount';

export interface SmartFieldItem {
  id: string;
  kind: SmartFieldKind;
  label: string;
  value: string;
  fullRunText: string;
  displayPageIndex: number;
  origPageIndex: number;
  opIndex: number;
}

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/;
const AMOUNT_RE = /(?:[$€£₹¥]|Rs\.?|INR|USD)\s*\d[\d,]*(?:\.\d{1,2})?/i;
const PHONE_RE = /(?:\+?\d{1,3}[\s-]?)?\(?\d{3,5}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,4}/;

export function extractSmartFields(
  parsedDoc: ParsedDocumentData,
  pageOrder: number[],
  textPatches: Record<number, Record<number, TextRunPatch>>,
): SmartFieldItem[] {
  const items: SmartFieldItem[] = [];

  pageOrder.forEach((origIdx, displayIdx) => {
    const page = parsedDoc.pages[origIdx];
    if (!page) return;

    for (const run of page.textRuns) {
      const patch = textPatches[origIdx]?.[run.opIndex];
      if (patch?.deleted) continue;
      const text = (patch?.text ?? run.text).trim();
      if (!text) continue;

      const dateHit = detectDateInText(text);
      if (dateHit) {
        items.push({
          id: `sf-date-${origIdx}-${run.opIndex}`,
          kind: 'date',
          label: 'Date',
          value: dateHit.matched,
          fullRunText: text,
          displayPageIndex: displayIdx,
          origPageIndex: origIdx,
          opIndex: run.opIndex,
        });
      }

      const emailHit = text.match(EMAIL_RE);
      if (emailHit) {
        items.push({
          id: `sf-email-${origIdx}-${run.opIndex}`,
          kind: 'email',
          label: 'Email',
          value: emailHit[0],
          fullRunText: text,
          displayPageIndex: displayIdx,
          origPageIndex: origIdx,
          opIndex: run.opIndex,
        });
      }

      const amountHit = text.match(AMOUNT_RE);
      if (amountHit) {
        items.push({
          id: `sf-amt-${origIdx}-${run.opIndex}`,
          kind: 'amount',
          label: 'Amount',
          value: amountHit[0],
          fullRunText: text,
          displayPageIndex: displayIdx,
          origPageIndex: origIdx,
          opIndex: run.opIndex,
        });
      }

      if (!dateHit && !amountHit) {
        const phoneHit = text.match(PHONE_RE);
        if (phoneHit) {
          const digits = phoneHit[0].replace(/\D/g, '');
          if (digits.length >= 10 && digits.length <= 15) {
            items.push({
              id: `sf-phone-${origIdx}-${run.opIndex}`,
              kind: 'phone',
              label: 'Phone',
              value: phoneHit[0].trim(),
              fullRunText: text,
              displayPageIndex: displayIdx,
              origPageIndex: origIdx,
              opIndex: run.opIndex,
            });
          }
        }
      }
    }
  });

  return items;
}
