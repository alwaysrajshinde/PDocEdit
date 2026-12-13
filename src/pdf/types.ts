export interface RgbColor {
  r: number; // 0..1
  g: number; // 0..1
  b: number; // 0..1
}

export type TextAlignment = 'left' | 'center' | 'right';

export type StandardFontChoice =
  | 'Original'
  | 'Helvetica'
  | 'Helvetica-Bold'
  | 'Helvetica-Oblique'
  | 'Helvetica-BoldOblique'
  | 'Times-Roman'
  | 'Times-Bold'
  | 'Times-Italic'
  | 'Times-BoldItalic'
  | 'Courier'
  | 'Courier-Bold'
  | 'Courier-Oblique'
  | 'Courier-BoldOblique';

export interface PdfTextRun {
  id: string;
  pageIndex: number;
  opIndex: number;
  groupedOpIndices?: number[];
  localOpIndex?: number;
  formXObjectName?: string;
  text: string;
  originalText: string;
  /** Baseline origin X in PDF points (unrotated MediaBox space, bottom-left origin) */
  x: number;
  /** Baseline origin Y in PDF points (bottom-left origin) */
  y: number;
  width: number;
  height: number;
  fontKey: string;
  fontFamily: string;
  fontSize: number;
  color: RgbColor;
  alignment: TextAlignment;
  charSpacing: number;
  wordSpacing: number;
  isEdited: boolean;
  isDeleted: boolean;
  isSubstitutedFont: boolean;
  substitutionReason?: string;
}

export interface PdfAddedText {
  id: string;
  pageIndex: number;
  text: string;
  x: number;
  y: number;
  fontFamily: Exclude<StandardFontChoice, 'Original'>;
  fontSize: number;
  color: RgbColor;
  alignment: TextAlignment;
  width: number;
}

export interface PdfImageElement {
  id: string;
  pageIndex: number;
  opIndex: number;
  xObjectName: string;
  x: number;
  y: number;
  width: number;
  height: number;
  isRemoved: boolean;
}

export interface PdfAddedImage {
  id: string;
  pageIndex: number;
  dataUrl: string;
  bytes: Uint8Array;
  mimeType: 'image/png' | 'image/jpeg';
  x: number;
  y: number;
  width: number;
  height: number;
}

export type AnnotationKind = 'highlight' | 'rect' | 'redact' | 'note' | 'ink' | 'signature';

export interface PdfAnnotationItem {
  id: string;
  pageIndex: number;
  kind: AnnotationKind;
  x: number;
  y: number;
  width: number;
  height: number;
  color: RgbColor;
  opacity: number;
  text?: string;
  /** Normalized points in PDF user space for ink/signature strokes */
  paths?: Array<Array<{ x: number; y: number }>>;
  /** Optional PNG dataUrl for image-based signatures */
  imageDataUrl?: string;
  imageBytes?: Uint8Array;
}

export interface PdfPageInfo {
  pageIndex: number;
  width: number;
  height: number;
  rotation: number;
  isScanned: boolean;
  textRunCount: number;
  imageCount: number;
}

export interface PdfMetadata {
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string;
  creator?: string;
  producer?: string;
  creationDate?: string;
  modDate?: string;
  language?: string;
}

export interface StandardPdfMetadata extends PdfMetadata {
  pdfVersion: string;
  pageCount: number;
  permissions: string;
}

export interface XmpMetadataInfo {
  present: boolean;
  rawXml?: string;
  dcTitle?: string;
  dcCreator?: string;
  dcDescription?: string;
  dcSubject?: string;
  xmpCreateDate?: string;
  xmpModifyDate?: string;
  xmpMetadataDate?: string;
  xmpCreatorTool?: string;
  pdfProducer?: string;
  pdfKeywords?: string;
  documentId?: string;
  instanceId?: string;
  historyCount: number;
  consistencyIssues: string[];
}

export interface SignatureDetail {
  fieldName: string;
  signerName?: string;
  reason?: string;
  location?: string;
  signDate?: string;
  subFilter?: string;
  byteRange?: number[];
  coversWholeFile?: boolean;
  hasPkcs7Contents: boolean;
  status: 'present-unverified' | 'invalidated-by-edits';
}

export interface PdfStructureInfo {
  pdfVersion: string;
  fileSizeBytes: number;
  eofCount: number;
  hasIncrementalUpdates: boolean;
  xrefType: 'table' | 'stream' | 'hybrid' | 'unknown';
  hasObjectStreams: boolean;
  indirectObjectCount: number;
  catalogKeys: string[];
  embeddedFilesCount: number;
  annotationCount: number;
  formFieldCount: number;
  signatures: SignatureDetail[];
}

export interface MetadataInspectionResult {
  standard: StandardPdfMetadata;
  xmp: XmpMetadataInfo;
  structure: PdfStructureInfo;
  piiWarnings: string[];
}

export interface PdfOutlineItem {
  title: string;
  pageIndex: number | null;
  children: PdfOutlineItem[];
}

export interface PdfSecurityInfo {
  isEncrypted: boolean;
  hasDigitalSignatures: boolean;
  signatureCount: number;
  signatureFields: string[];
}

export interface TextRunPatch {
  text?: string;
  fontFamily?: StandardFontChoice;
  fontSize?: number;
  color?: RgbColor;
  alignment?: TextAlignment;
  dx?: number;
  dy?: number;
  deleted?: boolean;
}

export interface FindMatch {
  pageIndex: number;
  runId: string;
  text: string;
  matchStart: number;
  matchEnd: number;
}

export interface FontSubstitutionNotice {
  pageIndex: number;
  runId: string;
  originalFont: string;
  substitutedFont: string;
  reason: string;
}
