/**
 * Shared types for PDF to Word – Smart Document Converter.
 * Single source of truth for tools, conversion options, picked files,
 * conversion history and real (determinate) conversion progress.
 */

/** Every conversion / PDF tool the app offers. */
export type ToolId =
  | 'pdf-to-word'
  | 'word-to-pdf'
  | 'pdf-to-excel'
  | 'pdf-to-jpg'
  | 'jpg-to-pdf'
  | 'pdf-to-png'
  | 'png-to-pdf'
  | 'pdf-to-pptx'
  | 'pptx-to-pdf'
  | 'pdf-to-text'
  | 'merge'
  | 'merge-pdf'
  | 'split'
  | 'split-pdf'
  | 'compress'
  | 'compress-pdf'
  | 'rotate'
  | 'rotate-pdf'
  | 'extract'
  | 'extract-pages'
  | 'delete-pages'
  | 'reorder'
  | 'reorder-pages'
  | 'protect'
  | 'protect-pdf'
  | 'unlock'
  | 'unlock-pdf'
  | 'watermark'
  | 'watermark-pdf'
  | 'edit-pdf'
  | 'ocr'
  | 'ocr-scanner'
  | 'image-to-pdf'
  | 'all-tools'; // pseudo-tool: Home grid entry that opens the All Tools screen

/** How a PDF-to-Word conversion should treat the source document. */
export type ConversionMode = 'editable' | 'layout' | 'ocr';

/** OCR / conversion language. Urdu and Arabic are right-to-left. */
export type ConversionLanguage = 'en' | 'ur' | 'ar';

export interface ConversionSettings {
  /** Editable text (reflowable) vs layout preservation vs OCR for scans. */
  mode: ConversionMode;
  /** Page selection, e.g. "1-3,5" or "all". Undefined means all pages. */
  pages?: string;
  /** Output file name without extension. Undefined means derived from input. */
  outputName?: string;
  /** OCR language. Defaults to 'en'. */
  language?: ConversionLanguage;
}

/** A file the user picked with the Android document picker. */
export interface PickedFile {
  uri: string;
  name: string;
  /** Size in bytes. */
  size: number;
  mimeType?: string;
  /** Page count when the file is a PDF and it could be read. */
  pageCount?: number;
}

/** One finished (or failed) conversion, stored in conversion history. */
export interface HistoryItem {
  id: string;
  sourceName: string;
  outputName: string;
  /** Local URI of the converted output file (empty when failed). */
  outputUri: string;
  tool: ToolId;
  mode: ConversionMode;
  /** Output file size in bytes. */
  size: number;
  /** Epoch milliseconds. */
  createdAt: number;
  status: 'completed' | 'failed';
}

/**
 * Real, determinate conversion progress. `percent` must come from the
 * conversion engine (bytes/pages processed), never from a timer — the app
 * must not show fake progress percentages.
 */
export interface ConversionProgress {
  phase: 'validating' | 'uploading' | 'converting' | 'saving' | 'done' | 'error';
  /** 0–100, derived from actual work completed. */
  percent: number;
  message: string;
}

/** Human-readable file size, e.g. 1.5 MB. Pure helper, no formatting deps. */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[unitIndex]}`;
}

/** Normalized (0..1) text annotation placed directly on a PDF page. */
export interface PdfTextEdit {
  id: string;
  kind: 'text';
  page: number; // 1-based
  x: number;
  y: number;
  /** Optional normalized (0..1) max box width for wrapping & inline adjustment. */
  width?: number;
  /** Optional background cover color (e.g. '#FFFFFF' to replace existing PDF text). */
  backgroundColor?: string;
  /** Optional normalized cover rectangle dimensions captured from original PDF text. */
  coverWidth?: number;
  coverHeight?: number;
  text: string;
  fontSize: number;
  color: string;
  bold?: boolean;
  italic?: boolean;
}

/** Normalized (0..1) highlight rectangle placed on a PDF page. */
export interface PdfHighlightEdit {
  id: string;
  kind: 'highlight';
  page: number; // 1-based
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  opacity?: number;
}

/** Normalized (0..1) freehand pen / signature stroke on a PDF page. */
export interface PdfStrokeEdit {
  id: string;
  kind: 'draw';
  page: number; // 1-based
  points: Array<{ x: number; y: number }>;
  color: string;
  strokeWidth: number;
}

export type PdfEditItem = PdfTextEdit | PdfHighlightEdit | PdfStrokeEdit;

/** Normalize a HistoryItem (or legacy entry) into a PickedFile for FileRow and file actions. */
export function historyItemToFile(
  item: (Partial<HistoryItem> & {
    uri?: string;
    path?: string;
    name?: string;
    pageCount?: number;
  }) | null | undefined,
): PickedFile {
  return {
    uri: item?.outputUri ?? item?.uri ?? item?.path ?? '',
    name: item?.outputName ?? item?.name ?? item?.sourceName ?? 'Converted file',
    size: typeof item?.size === 'number' && Number.isFinite(item.size) ? item.size : 0,
    pageCount: item?.pageCount,
  };
}
