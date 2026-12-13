import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

/**
 * Generates a realistic 2-page sample PDF in memory so users can immediately
 * test text editing, table preservation, font formatting, and page operations.
 */
export async function createSamplePdfBytes(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle('Sample Project Proposal');
  doc.setAuthor('PDocEdit');

  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const helvBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const times = await doc.embedFont(StandardFonts.TimesRoman);

  const p1 = doc.addPage([612, 792]);

  // Header band
  p1.drawRectangle({
    x: 0,
    y: 720,
    width: 612,
    height: 72,
    color: rgb(0.95, 0.97, 1),
  });
  p1.drawText('Q4 Product & Engineering Proposal', {
    x: 48,
    y: 750,
    size: 20,
    font: helvBold,
    color: rgb(0.08, 0.14, 0.28),
  });
  p1.drawText('Prepared for Executive Review  |  Document #2026-04', {
    x: 48,
    y: 732,
    size: 10,
    font: helv,
    color: rgb(0.35, 0.42, 0.55),
  });

  // Body section
  p1.drawText('1. Executive Summary', {
    x: 48,
    y: 680,
    size: 14,
    font: helvBold,
    color: rgb(0.1, 0.12, 0.16),
  });
  p1.drawText('Click any text on this page to select it, or double-click to edit inline.', {
    x: 48,
    y: 658,
    size: 11,
    font: times,
    color: rgb(0.15, 0.15, 0.15),
  });
  p1.drawText('All table borders, backgrounds, and surrounding layout remain intact.', {
    x: 48,
    y: 640,
    size: 11,
    font: times,
    color: rgb(0.15, 0.15, 0.15),
  });

  // Table
  const tableTop = 595;
  const rowH = 28;
  p1.drawRectangle({
    x: 48,
    y: tableTop - rowH,
    width: 516,
    height: rowH,
    color: rgb(0.15, 0.39, 0.92),
  });
  p1.drawText('Deliverable', { x: 60, y: tableTop - 19, size: 11, font: helvBold, color: rgb(1, 1, 1) });
  p1.drawText('Owner', { x: 280, y: tableTop - 19, size: 11, font: helvBold, color: rgb(1, 1, 1) });
  p1.drawText('Budget', { x: 470, y: tableTop - 19, size: 11, font: helvBold, color: rgb(1, 1, 1) });

  const rows = [
    ['PDF Content-Stream Engine', 'Core Team', '$12,500.00'],
    ['Local OCR & Privacy Layer', 'Security Team', '$8,200.00'],
    ['Desktop UI & Accessibility', 'Design Systems', '$9,400.00'],
  ];

  rows.forEach((row, idx) => {
    const y = tableTop - rowH * (idx + 2);
    p1.drawRectangle({
      x: 48,
      y,
      width: 516,
      height: rowH,
      borderColor: rgb(0.82, 0.85, 0.9),
      borderWidth: 1,
      color: idx % 2 === 1 ? rgb(0.98, 0.99, 1) : rgb(1, 1, 1),
    });
    p1.drawText(row[0], { x: 60, y: y + 9, size: 10.5, font: helv, color: rgb(0.1, 0.12, 0.16) });
    p1.drawText(row[1], { x: 280, y: y + 9, size: 10.5, font: helv, color: rgb(0.3, 0.35, 0.42) });
    p1.drawText(row[2], { x: 470, y: y + 9, size: 10.5, font: helvBold, color: rgb(0.1, 0.12, 0.16) });
  });

  p1.drawText('Confidential — Processed 100% Locally in Browser', {
    x: 48,
    y: 42,
    size: 9.5,
    font: helv,
    color: rgb(0.45, 0.5, 0.58),
  });

  // Page 2
  const p2 = doc.addPage([612, 792]);
  p2.drawText('2. Implementation Notes & Sign-Off', {
    x: 48,
    y: 730,
    size: 16,
    font: helvBold,
    color: rgb(0.08, 0.14, 0.28),
  });
  p2.drawText('Use the Sign tool in the top toolbar to place a drawn or typed signature below.', {
    x: 48,
    y: 702,
    size: 11,
    font: helv,
    color: rgb(0.2, 0.24, 0.3),
  });
  p2.drawRectangle({
    x: 48,
    y: 540,
    width: 240,
    height: 70,
    borderColor: rgb(0.75, 0.8, 0.86),
    borderWidth: 1,
  });
  p2.drawText('Authorized Signature', {
    x: 56,
    y: 548,
    size: 9,
    font: helv,
    color: rgb(0.45, 0.5, 0.58),
  });

  return new Uint8Array(await doc.save());
}
