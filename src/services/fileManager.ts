/**
 * fileManager.ts — picking, inspecting, saving, sharing and managing files.
 *
 * All converted output lives in <documentDirectory>SmartConverter/ (see
 * pdfIo.ensureOutputDir). Recent Files lists that directory, newest first.
 * Sharing/opening uses expo-sharing; saving a copy to the public Downloads
 * folder on Android uses the Storage Access Framework (the user picks the
 * folder once, the app never writes outside what the user granted).
 */
import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { PDFDocument } from 'pdf-lib';
import { ConversionError } from './errors';
import { base64ToUint8Array, deleteWebOutputFile, ensureOutputDir, getFileSize, getOutputDir, listWebOutputFiles, readFileAsBytes, renameWebOutputFile, uint8ArrayToBase64 } from './pdfIo';
import { formatBytes } from '../utils/format';

export { formatBytes };
export { ensureOutputDir };

export interface PickedFile {
  uri: string;
  name: string;
  size: number | null;
  mimeType: string | null;
}

export interface FileInfo {
  uri: string;
  name: string;
  size: number | null;
  mimeType: string | null;
  pageCount: number | null;
  modifiedAt: number | null;
}

export interface RecentFile {
  uri: string;
  name: string;
  size: number;
  modifiedAt: number;
  extension: string;
}

function toPickedFile(asset: DocumentPicker.DocumentPickerAsset): PickedFile {
  return {
    uri: asset.uri,
    name: asset.name,
    size: asset.size ?? null,
    mimeType: asset.mimeType ?? null,
  };
}

function mimeTypeForName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.docx'))
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (lower.endsWith('.xlsx'))
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (lower.endsWith('.pptx'))
    return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  if (lower.endsWith('.txt')) return 'text/plain';
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'application/octet-stream';
}

/** Pick one or more PDFs with the Android system file picker. */
export async function pickPdf(multiple = false): Promise<PickedFile[]> {
  const result = await DocumentPicker.getDocumentAsync({
    type: 'application/pdf',
    multiple,
    copyToCacheDirectory: true,
  });
  if (result.canceled) return [];
  return result.assets.map(toPickedFile);
}

/** Pick one or more images (JPG/PNG) for Image→PDF or OCR. */
export async function pickImages(multiple = false): Promise<PickedFile[]> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['image/jpeg', 'image/png', 'image/webp'],
    multiple,
    copyToCacheDirectory: true,
  });
  if (result.canceled) return [];
  return result.assets.map(toPickedFile);
}

/** Pick Word / PowerPoint / Excel / text files (for Word→PDF etc.). */
export async function pickOfficeFile(): Promise<PickedFile | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.ms-powerpoint',
      'text/plain',
    ],
    multiple: false,
    copyToCacheDirectory: true,
  });
  if (result.canceled || result.assets.length === 0) return null;
  return toPickedFile(result.assets[0]);
}

/** Pick any single file (used by generic tools). */
export async function pickAny(): Promise<PickedFile | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    multiple: false,
    copyToCacheDirectory: true,
  });
  if (result.canceled || result.assets.length === 0) return null;
  return toPickedFile(result.assets[0]);
}

/**
 * Real file info: size from the filesystem, page count by actually loading
 * the PDF with pdf-lib (null for non-PDFs or unreadable files — never a
 * guessed count).
 */
export async function getFileInfo(uri: string): Promise<FileInfo> {
  const name = decodeURIComponent(uri.split('/').pop() ?? 'file');
  if (Platform.OS === 'web' || uri.startsWith('blob:') || uri.startsWith('data:') || uri.startsWith('webmem://')) {
    const size = await getFileSize(uri);
    let pageCount: number | null = null;
    if (size != null) {
      try {
        const bytes = await readFileAsBytes(uri);
        const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
        pageCount = doc.getPageCount();
      } catch {
        pageCount = null;
      }
    }
    return {
      uri,
      name,
      size,
      mimeType: mimeTypeForName(name),
      pageCount,
      modifiedAt: Date.now(),
    };
  }
  const info = await FileSystem.getInfoAsync(uri, { size: true });
  let pageCount: number | null = null;
  if (name.toLowerCase().endsWith('.pdf') && info.exists) {
    try {
      const bytes = await readFileAsBytes(uri);
      const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
      pageCount = doc.getPageCount();
    } catch {
      pageCount = null;
    }
  }
  return {
    uri,
    name,
    size: info.exists && typeof info.size === 'number' ? info.size : null,
    mimeType: mimeTypeForName(name),
    pageCount,
    modifiedAt:
      info.exists && typeof info.modificationTime === 'number'
        ? info.modificationTime * 1000
        : null,
  };
}

/** All converted files in SmartConverter/, newest first. */
export async function listRecentFiles(): Promise<RecentFile[]> {
  if (Platform.OS === 'web') {
    return listWebOutputFiles()
      .map((f) => ({
        ...f,
        extension: f.name.includes('.') ? f.name.split('.').pop()!.toLowerCase() : '',
      }))
      .sort((a, b) => b.modifiedAt - a.modifiedAt);
  }
  const dir = await ensureOutputDir();
  let names: string[];
  try {
    names = await FileSystem.readDirectoryAsync(dir);
  } catch {
    return [];
  }
  const files: RecentFile[] = [];
  for (const name of names) {
    const uri = `${dir}${name}`;
    const info = await FileSystem.getInfoAsync(uri, { size: true });
    if (!info.exists || info.isDirectory) continue;
    files.push({
      uri,
      name,
      size: typeof info.size === 'number' ? info.size : 0,
      modifiedAt:
        typeof info.modificationTime === 'number' ? info.modificationTime * 1000 : 0,
      extension: name.includes('.') ? name.split('.').pop()!.toLowerCase() : '',
    });
  }
  return files.sort((a, b) => b.modifiedAt - a.modifiedAt);
}

/**
 * Save a copy of a converted file to the public Downloads folder.
 * Android: Storage Access Framework — the user grants a folder once, the
 * app writes only the chosen file there. Other platforms: the file already
 * lives in the app's Documents folder, which is visible in Files.
 * Returns the URI of the saved copy.
 */
function bytesToExactBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function triggerWebDownload(uri: string, fileName: string): Promise<void> {
  const bytes = await readFileAsBytes(uri);
  const safeName = fileName.trim() || 'converted-file';
  const blob = new Blob([bytesToExactBuffer(bytes)], { type: mimeTypeForName(safeName) });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Keep blob URL alive long enough for browser Save-As dialogs and Safe Browsing checks.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Open a browser-viewable file (PDF, image, text) in a new preview tab. */
async function triggerWebPreviewTab(uri: string, fileName: string): Promise<boolean> {
  const bytes = await readFileAsBytes(uri);
  const safeName = fileName.trim() || 'file';
  const blob = new Blob([bytesToExactBuffer(bytes)], { type: mimeTypeForName(safeName) });
  const url = URL.createObjectURL(blob);
  const opened = typeof window !== 'undefined' ? window.open(url, '_blank', 'noopener,noreferrer') : null;
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return Boolean(opened);
}

export interface DocxPreviewContent {
  paragraphs: string[];
  images: string[];
}

async function inflateZipEntry(data: Uint8Array, method: number): Promise<Uint8Array | null> {
  if (method === 0) return data;
  if (method === 8 && typeof DecompressionStream !== 'undefined') {
    try {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      const copy = bytesToExactBuffer(data);
      await writer.write(new Uint8Array(copy));
      await writer.close();
      const buf = await new Response(ds.readable).arrayBuffer();
      return new Uint8Array(buf);
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Lightweight browser-safe DOCX reader using Central Directory headers +
 * DecompressionStream('deflate-raw') so "Open in Word" can preview DOCX
 * text and embedded images directly on Web instead of duplicating "Save".
 */
export async function extractDocxPreview(uri: string): Promise<DocxPreviewContent> {
  const bytes = await readFileAsBytes(uri);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Locate End of Central Directory (PK\x05\x06).
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return { paragraphs: [], images: [] };

  const cdCount = view.getUint16(eocdOffset + 10, true);
  let cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8');
  let documentXml = '';
  const images: string[] = [];

  for (let i = 0; i < cdCount && cdOffset + 46 <= bytes.length; i++) {
    if (
      bytes[cdOffset] !== 0x50 ||
      bytes[cdOffset + 1] !== 0x4b ||
      bytes[cdOffset + 2] !== 0x01 ||
      bytes[cdOffset + 3] !== 0x02
    ) {
      break;
    }
    const method = view.getUint16(cdOffset + 10, true);
    const compressedSize = view.getUint32(cdOffset + 20, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localHeaderOffset = view.getUint32(cdOffset + 42, true);
    const entryName = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (entryName !== 'word/document.xml' && !entryName.startsWith('word/media/')) {
      continue;
    }
    if (localHeaderOffset + 30 > bytes.length) continue;
    const lhNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lhExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const compressed = bytes.subarray(dataStart, dataStart + compressedSize);
    const inflated = await inflateZipEntry(compressed, method);
    if (!inflated) continue;

    if (entryName === 'word/document.xml') {
      documentXml = decoder.decode(inflated);
    } else if (entryName.startsWith('word/media/')) {
      const lower = entryName.toLowerCase();
      const mime = lower.endsWith('.jpg') || lower.endsWith('.jpeg') ? 'image/jpeg' : 'image/png';
      images.push(`data:${mime};base64,${uint8ArrayToBase64(inflated)}`);
    }
  }

  const paragraphs: string[] = [];
  if (documentXml) {
    const pMatches = documentXml.match(/<w:p[\s>][\s\S]*?<\/w:p>/g) ?? [];
    for (const pXml of pMatches) {
      const texts: string[] = [];
      const tRegex = /<w:t[^>]*>([\s\S]*?)<\/w:t>/g;
      let m: RegExpExecArray | null;
      while ((m = tRegex.exec(pXml)) !== null) {
        texts.push(
          m[1]
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'"),
        );
      }
      const line = texts.join('').trim();
      if (line) paragraphs.push(line);
    }
  }

  return { paragraphs, images };
}

export async function saveToDownloads(uri: string, fileName: string): Promise<string> {
  if (Platform.OS === 'web') {
    const picker =
      typeof window !== 'undefined'
        ? (window as unknown as {
            showSaveFilePicker?: (opts: unknown) => Promise<{
              createWritable: () => Promise<{
                write: (data: Blob) => Promise<void>;
                close: () => Promise<void>;
              }>;
              name?: string;
            }>;
          }).showSaveFilePicker
        : undefined;
    if (typeof picker === 'function') {
      try {
        const bytes = await readFileAsBytes(uri);
        const ext = fileName.includes('.') ? `.${fileName.split('.').pop()}` : '';
        const handle = await picker({
          suggestedName: fileName,
          types: ext
            ? [{ description: 'Document', accept: { [mimeTypeForName(fileName)]: [ext] } }]
            : undefined,
        });
        const writable = await handle.createWritable();
        await writable.write(new Blob([bytesToExactBuffer(bytes)], { type: mimeTypeForName(fileName) }));
        await writable.close();
        return handle.name ?? fileName;
      } catch (err: any) {
        if (err?.name === 'AbortError') return '';
        // Fall through to standard browser download if File System Access fails.
      }
    }
    await triggerWebDownload(uri, fileName);
    return fileName;
  }
  const dir = getOutputDir();
  void dir;
  const SAF = FileSystem.StorageAccessFramework;
  if (SAF) {
    const perms = await SAF.requestDirectoryPermissionsAsync();
    if (!perms.granted) {
      throw new ConversionError(
        'INVALID_INPUT',
        'Downloads access was not granted.',
        'Grant folder access to save the file to Downloads.',
      );
    }
    const base64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    const destUri = await SAF.createFileAsync(
      perms.directoryUri,
      fileName,
      mimeTypeForName(fileName),
    );
    await FileSystem.writeAsStringAsync(destUri, base64, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return destUri;
  }
  // iOS / other: documentDirectory files are already user-visible in Files.
  return uri;
}

/**
 * Save multiple converted files at once (e.g. all pages of PDF → JPG/PNG or Split PDF).
 * On web, triggers direct downloads sequentially so the user doesn't get N Save-As dialogs.
 * On Android, prompts for the target folder once via SAF and saves every file there.
 */
export async function saveMultipleToDownloads(
  items: Array<{ uri: string; fileName: string }>,
): Promise<number> {
  if (items.length === 0) return 0;
  if (items.length === 1) {
    const saved = await saveToDownloads(items[0].uri, items[0].fileName);
    return saved === '' ? 0 : 1;
  }
  if (Platform.OS === 'web') {
    let saved = 0;
    for (let i = 0; i < items.length; i++) {
      await triggerWebDownload(items[i].uri, items[i].fileName);
      saved += 1;
      if (i < items.length - 1) {
        await new Promise((r) => setTimeout(r, 180));
      }
    }
    return saved;
  }
  const SAF = FileSystem.StorageAccessFramework;
  if (SAF) {
    const perms = await SAF.requestDirectoryPermissionsAsync();
    if (!perms.granted) {
      throw new ConversionError(
        'INVALID_INPUT',
        'Downloads access was not granted.',
        'Grant folder access to save the files to Downloads.',
      );
    }
    let saved = 0;
    for (const item of items) {
      const base64 = await FileSystem.readAsStringAsync(item.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const destUri = await SAF.createFileAsync(
        perms.directoryUri,
        item.fileName,
        mimeTypeForName(item.fileName),
      );
      await FileSystem.writeAsStringAsync(destUri, base64, {
        encoding: FileSystem.EncodingType.Base64,
      });
      saved += 1;
    }
    return saved;
  }
  return items.length;
}

export type WebShareResult = 'shared' | 'cancelled' | 'unsupported';

/** Share a file (WhatsApp, Gmail, Drive…). Uses Web Share API on Web when supported. */
export async function shareFile(
  uri: string,
  mimeTypeOrName?: string,
  dialogTitle = 'Share file',
): Promise<WebShareResult | void> {
  const isMime = Boolean(mimeTypeOrName && mimeTypeOrName.includes('/'));
  if (Platform.OS === 'web') {
    const fileName =
      !isMime && mimeTypeOrName
        ? mimeTypeOrName
        : decodeURIComponent(uri.split('/').pop() ?? 'converted-file');
    const mime = isMime ? mimeTypeOrName! : mimeTypeForName(fileName);
    const bytes = await readFileAsBytes(uri);
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    if (nav && typeof nav.share === 'function' && typeof File !== 'undefined') {
      try {
        const fileObj = new File([bytesToExactBuffer(bytes)], fileName, { type: mime });
        if (!nav.canShare || nav.canShare({ files: [fileObj] })) {
          await nav.share({ files: [fileObj], title: fileName });
          return 'shared';
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return 'cancelled';
      }
    }
    return 'unsupported';
  }
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new ConversionError('UNSUPPORTED', 'Sharing is not available on this device.');
  }
  const resolvedMime = isMime ? mimeTypeOrName : mimeTypeForName(mimeTypeOrName || uri);
  await Sharing.shareAsync(uri, {
    mimeType: resolvedMime,
    dialogTitle,
    UTI: resolvedMime === 'application/pdf' ? 'com.adobe.pdf' : undefined,
  });
}

/**
 * Open a file for viewing:
 * - On Web: opens PDF/image/text in a new browser preview tab; returns 'preview-docx'
 *   for Office files so the UI can show an in-app preview instead of downloading.
 * - On Native: presents the system "Open with" app chooser.
 */
export async function openFile(
  uri: string,
  fileName?: string,
): Promise<'opened' | 'preview-docx' | void> {
  if (Platform.OS === 'web') {
    const name = fileName || decodeURIComponent(uri.split('/').pop() ?? 'converted-file');
    const lower = name.toLowerCase();
    if (
      lower.endsWith('.pdf') ||
      lower.endsWith('.png') ||
      lower.endsWith('.jpg') ||
      lower.endsWith('.jpeg') ||
      lower.endsWith('.txt') ||
      lower.endsWith('.csv')
    ) {
      const ok = await triggerWebPreviewTab(uri, name);
      if (ok) return 'opened';
      await triggerWebDownload(uri, name);
      return 'opened';
    }
    return 'preview-docx';
  }
  const resolvedName = fileName || uri;
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new ConversionError('UNSUPPORTED', 'Opening files is not available on this device.');
  }
  const mime = mimeTypeForName(resolvedName);
  await Sharing.shareAsync(uri, {
    mimeType: mime,
    dialogTitle: 'Open with',
    UTI: mime === 'application/pdf' ? 'com.adobe.pdf' : undefined,
  });
}

export async function renameFile(uri: string, newName: string): Promise<string> {
  const clean = newName.replace(/[\\/]/g, '_').trim();
  if (!clean) throw new ConversionError('INVALID_INPUT', 'Enter a new file name.');
  if (Platform.OS === 'web' || uri.startsWith('webmem://')) {
    return renameWebOutputFile(uri, clean);
  }
  const dir = uri.slice(0, uri.lastIndexOf('/') + 1);
  const dest = `${dir}${clean}`;
  const existing = await FileSystem.getInfoAsync(dest);
  if (existing.exists) {
    throw new ConversionError('INVALID_INPUT', `A file named "${clean}" already exists.`);
  }
  await FileSystem.moveAsync({ from: uri, to: dest });
  return dest;
}

export async function deleteFile(uri: string): Promise<void> {
  if (Platform.OS === 'web' || uri.startsWith('webmem://')) {
    deleteWebOutputFile(uri);
    return;
  }
  const info = await FileSystem.getInfoAsync(uri);
  if (info.exists) await FileSystem.deleteAsync(uri, { idempotent: true });
}

/**
 * Delete temporary files: the cache copy DocumentPicker makes, and any
 * *.tmp / *.part files in the app cache. Converted files in
 * SmartConverter/ are never touched.
 */
export async function cleanupTemp(): Promise<number> {
  const cacheDir = FileSystem.cacheDirectory;
  if (!cacheDir) return 0;
  let removed = 0;
  try {
    const names = await FileSystem.readDirectoryAsync(cacheDir);
    for (const name of names) {
      if (/\.(tmp|part)$/i.test(name) || name.startsWith('DocumentPicker')) {
        try {
          await FileSystem.deleteAsync(`${cacheDir}${name}`, { idempotent: true });
          removed += 1;
        } catch {
          // One undeletable temp file must not fail cleanup.
        }
      }
    }
  } catch {
    return removed;
  }
  return removed;
}

/** Total size of all converted files (for the storage indicator). */
export async function getConvertedFilesSize(): Promise<number> {
  const files = await listRecentFiles();
  return files.reduce((sum, f) => sum + f.size, 0);
}

/* Aliases used by FilePickerScreen — accept boolean or { multiple } */
type MultiOpt = boolean | { multiple?: boolean };
function asMulti(o?: MultiOpt): boolean { return typeof o === 'boolean' ? o : !!o?.multiple; }
export async function pickPdfFiles(o?: MultiOpt): Promise<PickedFile[]> { return pickPdf(asMulti(o)); }
export async function pickImageFiles(o?: MultiOpt): Promise<PickedFile[]> { return pickImages(asMulti(o)); }
export async function pickFiles(o?: MultiOpt): Promise<PickedFile[]> { return pickPdf(asMulti(o)); }
export async function pickWordFiles(o?: MultiOpt): Promise<PickedFile[]> {
  const r = await DocumentPicker.getDocumentAsync({ type: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/msword'], multiple: asMulti(o), copyToCacheDirectory: true });
  if (r.canceled) return []; return r.assets.map(toPickedFile);
}
export async function pickPptFiles(o?: MultiOpt): Promise<PickedFile[]> {
  const r = await DocumentPicker.getDocumentAsync({ type: ['application/vnd.openxmlformats-officedocument.presentationml.presentation','application/vnd.ms-powerpoint'], multiple: asMulti(o), copyToCacheDirectory: true });
  if (r.canceled) return []; return r.assets.map(toPickedFile);
}
export async function pickSaveDirectory(): Promise<string | null> { return null; }
