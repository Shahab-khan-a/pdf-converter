/**
 * backendClient.ts — optional FastAPI cloud-conversion client.
 *
 * RULES (privacy, enforced in code — not just in the UI):
 * - Never uploads a document unless the caller passes `consent: true`
 *   (the Settings opt-in). Without it the call throws CONSENT_REQUIRED.
 * - HTTPS only. Plain http is rejected, except http://localhost /
 *   http://127.0.0.1 for local development.
 * - The base URL comes from EXPO_PUBLIC_CONVERTER_API_URL; when it is not
 *   set, the backend is "not configured" and cloud features throw
 *   BACKEND_UNAVAILABLE instead of silently falling back to anything.
 * - Retention: the server is expected to delete uploaded files after the
 *   conversion finishes and in all cases within 24 hours. The exact
 *   policy is fetched from GET /policy when available; the documented
 *   default below is what the app shows the user before they consent.
 *
 * Expected FastAPI endpoints (see backend/ in this repo):
 *   POST /convert/pdf-to-word   multipart { file, mode?, pages? } -> .docx
 *   POST /convert/pdf-to-pptx   multipart { file }                -> .pptx
 *   POST /convert/word-to-pdf   multipart { file }                -> .pdf
 *   POST /pdf/protect           multipart { file, password }      -> .pdf
 *   POST /ocr/pdf-to-word       multipart { file, language }      -> .docx
 *   GET  /health, GET /policy
 */
import { Platform } from 'react-native';
import { ConversionError } from './errors';
import {
  ensureOutputDir,
  outputPath,
  readFileAsBytes,
  uniqueOutputName,
  validateOutputFile,
  writeBytes,
} from './pdfIo';

export const DEFAULT_RETENTION_POLICY =
  'Uploaded files are used only for the requested conversion, are deleted from the server as soon as the conversion finishes, and in all cases within 24 hours. Files are never used for advertising and are never shared with third parties.';

export function getApiBaseUrl(): string | null {
  const raw = process.env.EXPO_PUBLIC_CONVERTER_API_URL?.trim() ?? '';
  if (!raw) return null;
  return raw.replace(/\/+$/, '');
}

export function isBackendConfigured(): boolean {
  return getApiBaseUrl() !== null;
}

/** Throws unless the URL is https (or localhost http for dev). */
export function assertHttps(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ConversionError('BACKEND_UNAVAILABLE', 'The converter server URL is invalid.');
  }
  const isLocalhost =
    parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalhost)) {
    throw new ConversionError(
      'BACKEND_UNAVAILABLE',
      'Cloud conversion requires an HTTPS server URL. Plain HTTP is not allowed.',
    );
  }
}

export function requireCloudConsent(consent: boolean | undefined): void {
  if (consent !== true) {
    throw new ConversionError(
      'CONSENT_REQUIRED',
      'Cloud conversion is off. Enable "Cloud conversion" in Settings to upload this file.',
      'On-device conversion stays available without uploading anything.',
    );
  }
}

export async function healthCheck(): Promise<{ ok: boolean; version?: string }> {
  const base = getApiBaseUrl();
  if (!base) return { ok: false };
  assertHttps(base);
  try {
    const res = await fetch(`${base}/health`, { method: 'GET' });
    if (!res.ok) return { ok: false };
    const json = (await res.json().catch(() => ({}))) as { version?: string };
    return { ok: true, version: json.version };
  } catch {
    return { ok: false };
  }
}

/** Fetch the server's retention policy; fall back to the documented default. */
export async function fetchRetentionPolicy(): Promise<string> {
  const base = getApiBaseUrl();
  if (!base) return DEFAULT_RETENTION_POLICY;
  try {
    assertHttps(base);
    const res = await fetch(`${base}/policy`);
    if (!res.ok) return DEFAULT_RETENTION_POLICY;
    const json = (await res.json().catch(() => ({}))) as { retention?: string; policy?: string };
    return json.retention ?? json.policy ?? DEFAULT_RETENTION_POLICY;
  } catch {
    return DEFAULT_RETENTION_POLICY;
  }
}

export interface BackendConvertOptions {
  /** Required: the user opted into cloud conversion in Settings. */
  consent: boolean;
  outputName?: string;
  /** Extra form fields sent to the endpoint (mode, pages, language…). */
  fields?: Record<string, string>;
  onProgress?: (progress: number, stage: string) => void;
}

type OutputKind = 'docx' | 'xlsx' | 'pdf' | 'pptx' | 'txt';

/**
 * Generic authenticated-by-consent multipart conversion call.
 * Returns the validated output URI in SmartConverter/.
 */
export async function convertViaBackend(
  endpoint: string,
  inputUri: string,
  inputName: string,
  mimeType: string,
  outputExt: string,
  outputKind: OutputKind,
  options: BackendConvertOptions,
): Promise<string> {
  requireCloudConsent(options.consent);
  const base = getApiBaseUrl();
  if (!base) {
    throw new ConversionError(
      'BACKEND_UNAVAILABLE',
      'Cloud conversion is not configured (no server URL).',
      'Use the on-device tools, or ask the app owner to configure a conversion server.',
    );
  }
  assertHttps(base);
  options.onProgress?.(5, 'Uploading file');

  const bytes = await readFileAsBytes(inputUri);
  const form = new FormData();
  if (Platform.OS === 'web') {
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const blob = new Blob([ab], { type: mimeType });
    form.append('file', blob, inputName);
  } else {
    // React Native FormData file part.
    form.append('file', {
      uri: inputUri,
      name: inputName,
      type: mimeType,
      // @ts-ignore - RN FormData file shape
    } as unknown as Blob);
  }
  for (const [key, value] of Object.entries(options.fields ?? {})) {
    form.append(key, value);
  }

  let res: Response;
  try {
    res = await fetch(`${base}${endpoint}`, { method: 'POST', body: form });
  } catch (err) {
    throw new ConversionError(
      'NETWORK_ERROR',
      'Could not reach the conversion server. Check your connection and try again.',
      undefined,
      err,
    );
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    if (res.status === 413) {
      throw new ConversionError('TOO_LARGE', 'The server rejected this file as too large.', detail || undefined);
    }
    if (res.status === 422) {
      throw new ConversionError('UNSUPPORTED', 'The server could not process this file.', detail || undefined);
    }
    throw new ConversionError(
      'BACKEND_UNAVAILABLE',
      `Conversion server returned ${res.status}.`,
      detail || 'Try again later, or use on-device conversion.',
    );
  }

  options.onProgress?.(80, 'Downloading result');
  const arrayBuffer = await res.arrayBuffer();
  const outBytes = new Uint8Array(arrayBuffer);
  if (outBytes.length === 0) {
    throw new ConversionError('BACKEND_UNAVAILABLE', 'The server returned an empty file.');
  }
  const baseName = (options.outputName ?? inputName.replace(/\.[^.]+$/, '')).trim() || 'document';
  const fileName = await uniqueOutputName(baseName, outputExt);
  await ensureOutputDir();
  const outUri = outputPath(fileName);
  await writeBytes(outUri, outBytes);
  await validateOutputFile(outUri, outputKind);
  options.onProgress?.(100, 'Done');
  return outUri;
}

/** Cloud PDF → Word (only when the user consented in Settings). */
export async function convertPdfToWordViaBackend(
  inputUri: string,
  inputName: string,
  options: BackendConvertOptions & { mode?: 'editable' | 'layout'; pages?: string },
): Promise<string> {
  return convertViaBackend(
    '/convert/pdf-to-word',
    inputUri,
    inputName,
    'application/pdf',
    '.docx',
    'docx',
    {
      ...options,
      fields: {
        ...(options.mode ? { mode: options.mode } : {}),
        ...(options.pages ? { pages: options.pages } : {}),
        ...(options.fields ?? {}),
      },
    },
  );
}

/** Cloud PDF → PowerPoint. */
export async function convertPdfToPptxViaBackend(
  inputUri: string,
  inputName: string,
  options: BackendConvertOptions,
): Promise<string> {
  return convertViaBackend(
    '/convert/pdf-to-pptx',
    inputUri,
    inputName,
    'application/pdf',
    '.pptx',
    'pptx',
    options,
  );
}

/** Cloud Word → PDF (LibreOffice on the server). */
export async function convertWordToPdfViaBackend(
  inputUri: string,
  inputName: string,
  options: BackendConvertOptions,
): Promise<string> {
  return convertViaBackend(
    '/convert/word-to-pdf',
    inputUri,
    inputName,
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.pdf',
    'pdf',
    options,
  );
}

/** Cloud password-protect a PDF (pdf-lib has no encryption — see pdfTools). */
export async function protectPdfViaBackend(
  inputUri: string,
  inputName: string,
  password: string,
  options: BackendConvertOptions,
): Promise<string> {
  return convertViaBackend('/pdf/protect', inputUri, inputName, 'application/pdf', '.pdf', 'pdf', {
    ...options,
    fields: { password, ...(options.fields ?? {}) },
  });
}

/** Cloud OCR of a scanned PDF → Word. */
export async function ocrPdfViaBackend(
  inputUri: string,
  inputName: string,
  language: 'en' | 'ur' | 'ar',
  options: BackendConvertOptions,
): Promise<string> {
  return convertViaBackend('/ocr/pdf-to-word', inputUri, inputName, 'application/pdf', '.docx', 'docx', {
    ...options,
    fields: { language, ...(options.fields ?? {}) },
  });
}
