import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PdfOutlineItem } from './types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type PdfJsDocument = pdfjsLib.PDFDocumentProxy;
export type PdfJsPage = pdfjsLib.PDFPageProxy;
export type PdfJsViewport = pdfjsLib.PageViewport;

export interface LoadPdfResult {
  doc: PdfJsDocument;
  numPages: number;
}

export async function loadPdfJsDocument(
  bytes: Uint8Array,
  password?: string,
): Promise<LoadPdfResult> {
  // Always pass a copy so worker transfer never detaches caller's in-memory buffer
  const loadingTask = pdfjsLib.getDocument({
    data: bytes.slice(),
    password,
    useSystemFonts: true,
  });

  const doc = await loadingTask.promise;
  return { doc, numPages: doc.numPages };
}

export async function renderPdfPageToCanvas(
  doc: PdfJsDocument,
  pageNumber1Based: number,
  canvas: HTMLCanvasElement,
  scale: number,
  rotationOverride?: number,
): Promise<PdfJsViewport> {
  const page = await doc.getPage(pageNumber1Based);
  const viewport = page.getViewport({
    scale,
    rotation: rotationOverride,
  });

  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(viewport.width * dpr);
  canvas.height = Math.floor(viewport.height * dpr);
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not acquire 2D canvas context');

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, viewport.width, viewport.height);

  await page.render({
    canvasContext: ctx,
    canvas,
    viewport,
  }).promise;

  return viewport;
}

export async function renderThumbnailDataUrl(
  doc: PdfJsDocument,
  pageNumber1Based: number,
  targetWidth = 140,
  rotationOverride?: number,
): Promise<string> {
  const page = await doc.getPage(pageNumber1Based);
  const baseVp = page.getViewport({ scale: 1, rotation: rotationOverride });
  const scale = targetWidth / baseVp.width;
  const viewport = page.getViewport({ scale, rotation: rotationOverride });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));

  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  await page.render({
    canvasContext: ctx,
    canvas,
    viewport,
  }).promise;

  const url = canvas.toDataURL('image/png');
  canvas.width = 0;
  canvas.height = 0;
  return url;
}

export async function extractPdfOutline(doc: PdfJsDocument): Promise<PdfOutlineItem[]> {
  try {
    const raw = await doc.getOutline();
    if (!raw || raw.length === 0) return [];

    const mapItems = async (items: typeof raw): Promise<PdfOutlineItem[]> => {
      const out: PdfOutlineItem[] = [];
      for (const item of items) {
        let pageIndex: number | null = null;
        try {
          if (typeof item.dest === 'string') {
            const dest = await doc.getDestination(item.dest);
            if (Array.isArray(dest) && dest[0]) {
              pageIndex = await doc.getPageIndex(dest[0] as Parameters<PdfJsDocument['getPageIndex']>[0]);
            }
          } else if (Array.isArray(item.dest) && item.dest[0]) {
            pageIndex = await doc.getPageIndex(item.dest[0] as Parameters<PdfJsDocument['getPageIndex']>[0]);
          }
        } catch {
          pageIndex = null;
        }
        out.push({
          title: item.title || 'Untitled',
          pageIndex,
          children: item.items?.length ? await mapItems(item.items) : [],
        });
      }
      return out;
    };

    return await mapItems(raw);
  } catch {
    return [];
  }
}
