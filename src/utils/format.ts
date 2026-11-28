/**
 * format.ts — small, pure formatting helpers shared by screens and services.
 * No dependencies, no I/O, safe to use anywhere (UI, services, tests).
 */

/** Human-readable byte size, e.g. 0 B, 1.5 KB, 46.2 MB, 1.2 GB. */
export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, i);
  const rounded = value >= 100 || i === 0 ? Math.round(value).toString() : value.toFixed(decimals);
  return `${rounded} ${units[i]}`;
}

/** Short, locale-aware date/time, e.g. "27 Nov 2026, 11:45 pm". */
export function formatDate(value: number | string | Date, locale?: string): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value ?? '');
  try {
    return new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(d);
  } catch {
    return d.toLocaleString();
  }
}

/** Relative time, e.g. "just now", "5 min ago", "2 hours ago", "3 days ago". */
export function formatRelativeTime(value: number | string | Date, now = Date.now()): string {
  const t = value instanceof Date ? value.getTime() : new Date(value).getTime();
  if (Number.isNaN(t)) return '';
  const diff = now - t;
  if (diff < 0) return formatDate(t);
  const minute = 60_000;
  const hour = 3_600_000;
  const day = 86_400_000;
  if (diff < minute) return 'just now';
  if (diff < hour) {
    const m = Math.floor(diff / minute);
    return `${m} min ago`;
  }
  if (diff < day) {
    const h = Math.floor(diff / hour);
    return `${h} hour${h === 1 ? '' : 's'} ago`;
  }
  const d = Math.floor(diff / day);
  if (d < 7) return `${d} day${d === 1 ? '' : 's'} ago`;
  return formatDate(t);
}

/**
 * Truncate a file name, keeping the extension visible.
 * "very-long-document-name.pdf" (max 24) -> "very-long-documen….pdf"
 */
export function truncateName(name: string, maxLength = 28): string {
  if (!name || name.length <= maxLength) return name;
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot) : '';
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const keep = Math.max(4, maxLength - ext.length - 1);
  return `${stem.slice(0, keep)}…${ext}`;
}

/** "mm:ss" duration, e.g. 90 -> "1:30". */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** Strip characters illegal in file names on Android/Windows and trim. */
export function sanitizeFileName(name: string, fallback = 'document'): string {
  const cleaned = (name || '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, '');
  return cleaned || fallback;
}
