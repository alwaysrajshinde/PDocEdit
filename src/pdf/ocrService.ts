import { createWorker } from 'tesseract.js';
import type { PdfAddedText } from './types';

export interface OcrProgressCallback {
  (progress: number, status: string): void;
}

/**
 * Runs local in-browser Tesseract OCR on a rendered page canvas and returns
 * positioned editable text blocks in PDF user-space coordinates.
 */
export async function runLocalOcrOnCanvas(
  canvas: HTMLCanvasElement,
  pageIndex: number,
  pageWidthPt: number,
  pageHeightPt: number,
  onProgress?: OcrProgressCallback,
): Promise<PdfAddedText[]> {
  onProgress?.(0.05, 'Initializing local OCR engine...');

  const worker = await createWorker('eng', 1, {
    logger: (m) => {
      if (typeof m.progress === 'number') {
        onProgress?.(0.1 + m.progress * 0.85, m.status || 'Recognizing text...');
      }
    },
  });

  try {
    const result = await worker.recognize(canvas);
    const scaleX = pageWidthPt / canvas.width;
    const scaleY = pageHeightPt / canvas.height;

    const blocks: PdfAddedText[] = [];
    const lines = result.data.blocks?.flatMap((b) => b.paragraphs.flatMap((p) => p.lines)) ?? [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const text = line.text.trim();
      if (!text) continue;

      const { x0, y0, x1, y1 } = line.bbox;
      const boxHeightPt = Math.max(8, (y1 - y0) * scaleY);
      const fontSize = Number(Math.min(48, Math.max(7, boxHeightPt * 0.82)).toFixed(1));
      const pdfX = x0 * scaleX;
      // Convert top-left canvas Y to bottom-left PDF baseline Y
      const pdfY = pageHeightPt - y1 * scaleY + fontSize * 0.15;

      blocks.push({
        id: `ocr-p${pageIndex}-${Date.now()}-${i}`,
        pageIndex,
        text,
        x: pdfX,
        y: pdfY,
        fontFamily: 'Helvetica',
        fontSize,
        color: { r: 0.08, g: 0.08, b: 0.08 },
        alignment: 'left',
        width: Math.max(20, (x1 - x0) * scaleX),
      });
    }

    onProgress?.(1, 'OCR complete');
    return blocks;
  } finally {
    await worker.terminate();
  }
}
