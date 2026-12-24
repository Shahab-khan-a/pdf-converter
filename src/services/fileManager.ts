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
import {
  deleteWebOutputFile,
  ensureOutputDir,
  getFileSize,
  getOutputDir,
  listWebOutputFiles,
  readFileAsBytes,
  renameWebOutputFile,
} from './pdfIo';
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
async function triggerWebDownload(uri: string, fileName: string): Promise<void> {
  const bytes = await readFileAsBytes(uri);
  // Copy into a dedicated Uint8Array so Blob gets exact byte bounds (not a larger backing buffer).
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const safeName = fileName.trim() || 'converted-file';
  const blob = new Blob([copy.buffer], { type: mimeTypeForName(safeName) });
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

export async function saveToDownloads(uri: string, fileName: string): Promise<string> {
  if (Platform.OS === 'web') {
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

/** Share a file (WhatsApp, Gmail, Drive…). Throws if sharing is unavailable. */
export async function shareFile(
  uri: string,
  mimeTypeOrName?: string,
  dialogTitle = 'Share file',
): Promise<void> {
  const isMime = Boolean(mimeTypeOrName && mimeTypeOrName.includes('/'));
  if (Platform.OS === 'web') {
    const fileName =
      !isMime && mimeTypeOrName
        ? mimeTypeOrName
        : decodeURIComponent(uri.split('/').pop() ?? 'converted-file');
    await triggerWebDownload(uri, fileName);
    return;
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
 * Open a file with the system chooser (Word, Drive, Files…).
 * Expo has no separate "open" API; shareAsync with the right MIME type
 * presents the same app chooser, which is how users open the result.
 */
export async function openFile(uri: string): Promise<void> {
  await shareFile(uri, mimeTypeForName(uri), 'Open with');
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
