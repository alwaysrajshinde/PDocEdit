# PDocEdit

**PDocEdit** is a local-first PDF editor and document inspector that runs directly in your browser. It lets you edit existing PDF text inside the document's content stream, inspect metadata and internal PDF structure, and compare original vs. exported files without uploading your documents to a server.

**Live App:** https://pdocedit.pages.dev

---

## Features

### Direct PDF Editing
- **Edit Existing Text**: Click any text on a page to select it, drag to reposition, or double-click to edit inline. Adjacent text fragments on the same line are grouped into editable phrases while keeping separate table columns intact.
- **Formatting & Font Handling**: Change font size, font family, color, alignment, and X/Y offset. When an embedded or subset font lacks a character you typed, PDocEdit substitutes a matching standard PDF font and notifies you.
- **Form XObject Support**: Extracts and edits text inside Form XObjects as well as main page content streams.
- **Insert & Annotate**: Add new text blocks, PNG/JPEG images, highlights, rectangles, sticky notes, freehand drawings, and drawn or typed signatures.
- **Find & Replace**: Search across all pages and replace text in bulk.
- **Undo & Redo**: Full undo/redo history for document edits.

### Page & Document Tools
- **Page Management**: Rotate pages left/right, reorder pages, or delete pages from the sidebar.
- **Merge & Split**: Combine multiple local PDFs into one file or extract specific page ranges.
- **Local OCR**: Run in-browser OCR (via `tesseract.js`) on scanned pages to extract editable text blocks.
- **Password-Protected PDFs**: Unlock encrypted PDFs locally in memory.

### Metadata, Integrity & Comparison
- **Metadata Inspector**: View and legitimately edit standard PDF metadata (`Title`, `Author`, `Subject`, `Keywords`, `Language`) while seeing original `CreationDate`, `ModDate`, `Creator`, `Producer`, and `Permissions`.
- **XMP & Privacy Audit**: Inspect XMP metadata packets, check `/Info` vs. XMP consistency, and spot personal/software metadata before sharing.
- **Structure & Signatures**: Inspect PDF version, cross-reference type, `%%EOF` revision count, indirect objects, embedded files, form fields, and digital signatures (with clear warnings when edits invalidate existing signatures).
- **Compare & Report**: Compare the original and exported PDFs side by side (metadata diff, text changes, font changes, and unchanged pages) and export reports as Markdown or JSON.

### Privacy-First & Cross-Device
- **In-Memory Processing**: Uploaded PDFs stay in browser memory and are cleared when you close the document or tab.
- **Responsive Design**: Works on desktop, tablet, and mobile screens with slide-over sidebars, a touch tool rail, zoom presets + Fit-to-Width, and Light/Dark themes.

---

## Tech Stack

- **UI**: React 19, TypeScript, Vite, Lucide Icons
- **PDF Rendering & Outlines**: `pdfjs-dist`
- **PDF Structure & Content-Stream Editing**: `pdf-lib` + custom content-stream parser/patcher
- **Local OCR**: `tesseract.js`
- **Testing & Linting**: Vitest, oxlint

---

## Running Locally

### Prerequisites
- [Node.js](https://nodejs.org/) (v20 or newer recommended)

### Setup
```bash
git clone https://github.com/alwaysrajshinde/PDocEdit.git
cd PDocEdit
npm install
npm run dev
```

Open `http://localhost:5173/` in your browser.

### Scripts
- `npm run dev` — Start the local development server
- `npm run build` — Typecheck and build the production bundle into `dist/`
- `npm test` — Run the Vitest test suite
- `npm run lint` — Run `oxlint` checks

---

## Deploying to Cloudflare Pages

```bash
npm run build
npx wrangler login
npx wrangler pages deploy dist --project-name pdocedit
```

Security and caching headers are configured in [public/_headers](public/_headers).
