/**
 * historyStore.ts — conversion history.
 *
 * Primary store: expo-sqlite (table `history`). Fallback chain when SQLite
 * is unavailable: @react-native-async-storage/async-storage, then a JSON
 * file in the app Documents folder. The fallback is real persistence, not
 * an in-memory list that vanishes on restart.
 *
 * HistoryItem shape (kept compatible with src/types.ts — the canonical
 * type is imported from there and extended with optional extras):
 *   { id, sourceName, outputName, outputUri, tool: ToolId,
 *     mode: ConversionMode, size, createdAt (ms epoch), status,
 *     fileType?, pageCount?, errorCode?, inputUri? }
 */
import * as FileSystem from 'expo-file-system';
import { ConversionError } from './errors';
import type { ConversionMode, HistoryItem as CanonicalHistoryItem, ToolId } from '../types';

export type HistoryFileType = 'docx' | 'pdf' | 'xlsx' | 'csv' | 'txt' | 'png' | 'jpg' | 'pptx';

/**
 * Canonical shape from src/types.ts (single source of truth), plus
 * optional extras this store persists (file type, page count, error code,
 * source URI). `sourceName` is the picked file's name, `size` is the
 * output file size in bytes, `mode` is the conversion mode used.
 */
export interface HistoryItem extends CanonicalHistoryItem {
  fileType?: HistoryFileType;
  pageCount?: number;
  errorCode?: string;
  inputUri?: string;
}

export type { ToolId, ConversionMode };

export type NewHistoryItem = Omit<HistoryItem, 'id' | 'createdAt'> & {
  id?: string;
  createdAt?: number;
};

const DB_NAME = 'smart-converter.db';
const TABLE = 'history';
const FALLBACK_FILE = 'history.json';
const ASYNC_KEY = '@smart-converter/history';

/* ------------------------------------------------------------------ */
/* SQLite adapter (supports expo-sqlite v14 sync/async APIs)           */
/* ------------------------------------------------------------------ */

type SqliteDb = {
  execAsync?: (sql: string) => Promise<void>;
  runAsync?: (sql: string, params?: unknown[]) => Promise<{ lastInsertRowId?: number; changes?: number }>;
  getAllAsync?: <T>(sql: string, params?: unknown[]) => Promise<T[]>;
  getFirstAsync?: <T>(sql: string, params?: unknown[]) => Promise<T | null>;
  transaction?: (
    fn: (tx: {
      executeSql: (
        sql: string,
        params: unknown[],
        success: (tx: unknown, res: { rows: { _array: unknown[] } }) => void,
        error: (tx: unknown, err: Error) => boolean,
      ) => void;
    }) => void,
  ) => void;
};

let sqliteDb: SqliteDb | null = null;
let sqliteTried = false;

async function getSqliteDb(): Promise<SqliteDb | null> {
  if (sqliteTried) return sqliteDb;
  sqliteTried = true;
  try {
    const SQLite = await import('expo-sqlite');
    const mod = SQLite as unknown as {
      openDatabaseAsync?: (name: string) => Promise<SqliteDb>;
      openDatabase?: (name: string) => SqliteDb;
    };
    if (typeof mod.openDatabaseAsync === 'function') {
      sqliteDb = await mod.openDatabaseAsync(DB_NAME);
    } else if (typeof mod.openDatabase === 'function') {
      sqliteDb = mod.openDatabase(DB_NAME);
    }
    if (sqliteDb) await initSqlite(sqliteDb);
  } catch {
    sqliteDb = null;
  }
  return sqliteDb;
}

async function initSqlite(db: SqliteDb): Promise<void> {
  const sql = `CREATE TABLE IF NOT EXISTS ${TABLE} (
    id TEXT PRIMARY KEY NOT NULL,
    sourceName TEXT NOT NULL,
    outputName TEXT NOT NULL,
    outputUri TEXT NOT NULL,
    tool TEXT NOT NULL,
    mode TEXT NOT NULL,
    size INTEGER NOT NULL,
    fileType TEXT,
    pageCount INTEGER,
    inputUri TEXT,
    createdAt INTEGER NOT NULL,
    status TEXT NOT NULL,
    errorCode TEXT
  );`;
  if (db.execAsync) {
    await db.execAsync(sql);
  } else if (db.transaction) {
    await new Promise<void>((resolve, reject) => {
      db.transaction!((tx) => {
        tx.executeSql(
          sql,
          [],
          () => resolve(),
          (_tx, err) => {
            reject(err);
            return false;
          },
        );
      });
    });
  }
}

function rowToItem(row: Record<string, unknown>): HistoryItem {
  return {
    id: String(row.id),
    sourceName: String(row.sourceName),
    outputName: String(row.outputName),
    outputUri: String(row.outputUri),
    tool: row.tool as ToolId,
    mode: (row.mode as ConversionMode) ?? 'editable',
    size: Number(row.size),
    fileType: (row.fileType as HistoryFileType | null) ?? undefined,
    pageCount: row.pageCount === null || row.pageCount === undefined ? undefined : Number(row.pageCount),
    inputUri: (row.inputUri as string | null) ?? undefined,
    createdAt: Number(row.createdAt),
    status: row.status as 'completed' | 'failed',
    errorCode: (row.errorCode as string | null) ?? undefined,
  };
}

async function sqliteList(limit: number): Promise<HistoryItem[] | null> {
  const db = await getSqliteDb();
  if (!db) return null;
  if (db.getAllAsync) {
    const rows = await db.getAllAsync<Record<string, unknown>>(
      `SELECT * FROM ${TABLE} ORDER BY createdAt DESC LIMIT ?`,
      [limit],
    );
    return rows.map(rowToItem);
  }
  if (db.transaction) {
    return new Promise<HistoryItem[]>((resolve, reject) => {
      db.transaction!((tx) => {
        tx.executeSql(
          `SELECT * FROM ${TABLE} ORDER BY createdAt DESC LIMIT ?`,
          [limit],
          (_tx, res) => resolve(res.rows._array.map((r) => rowToItem(r as Record<string, unknown>))),
          (_tx, err) => {
            reject(err);
            return false;
          },
        );
      });
    });
  }
  return null;
}

async function sqliteSave(item: HistoryItem): Promise<boolean> {
  const db = await getSqliteDb();
  if (!db) return false;
  const params = [
    item.id,
    item.sourceName,
    item.outputName,
    item.outputUri,
    item.tool,
    item.mode,
    item.size,
    item.fileType ?? null,
    item.pageCount ?? null,
    item.inputUri ?? null,
    item.createdAt,
    item.status,
    item.errorCode ?? null,
  ];
  if (db.runAsync) {
    await db.runAsync(
      `INSERT OR REPLACE INTO ${TABLE}
       (id, sourceName, outputName, outputUri, tool, mode, size, fileType, pageCount, inputUri, createdAt, status, errorCode)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params,
    );
    return true;
  }
  if (db.transaction) {
    await new Promise<void>((resolve, reject) => {
      db.transaction!((tx) => {
        tx.executeSql(
          `INSERT OR REPLACE INTO ${TABLE}
           (id, sourceName, outputName, outputUri, tool, mode, size, fileType, pageCount, inputUri, createdAt, status, errorCode)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          params,
          () => resolve(),
          (_tx, err) => {
            reject(err);
            return false;
          },
        );
      });
    });
    return true;
  }
  return false;
}

async function sqliteDelete(id: string): Promise<boolean> {
  const db = await getSqliteDb();
  if (!db) return false;
  if (db.runAsync) {
    await db.runAsync(`DELETE FROM ${TABLE} WHERE id = ?`, [id]);
    return true;
  }
  return false;
}

async function sqliteClear(): Promise<boolean> {
  const db = await getSqliteDb();
  if (!db) return false;
  if (db.execAsync) {
    await db.execAsync(`DELETE FROM ${TABLE};`);
    return true;
  }
  if (db.runAsync) {
    await db.runAsync(`DELETE FROM ${TABLE}`);
    return true;
  }
  return false;
}

async function sqliteRename(id: string, newName: string): Promise<boolean> {
  const db = await getSqliteDb();
  if (!db) return false;
  if (db.runAsync) {
    await db.runAsync(`UPDATE ${TABLE} SET outputName = ? WHERE id = ?`, [newName, id]);
    return true;
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Fallback stores                                                     */
/* ------------------------------------------------------------------ */

async function fallbackFilePath(): Promise<string> {
  const base = FileSystem.documentDirectory;
  if (!base) throw new ConversionError('WRITE_FAILED', 'App document directory is not available.');
  return `${base}${FALLBACK_FILE}`;
}

async function readFallbackList(): Promise<HistoryItem[]> {
  // 1) AsyncStorage, when installed.
  try {
    const mod = await import('@react-native-async-storage/async-storage');
    const AsyncStorage = mod.default;
    const raw = await AsyncStorage.getItem(ASYNC_KEY);
    if (raw) return JSON.parse(raw) as HistoryItem[];
  } catch {
    // Not installed — fall through to the JSON file.
  }
  // 2) JSON file in Documents.
  try {
    const path = await fallbackFilePath();
    const info = await FileSystem.getInfoAsync(path);
    if (!info.exists) return [];
    const raw = await FileSystem.readAsStringAsync(path, {
      encoding: FileSystem.EncodingType.UTF8,
    });
    return JSON.parse(raw) as HistoryItem[];
  } catch {
    return [];
  }
}

async function writeFallbackList(items: HistoryItem[]): Promise<void> {
  try {
    const mod = await import('@react-native-async-storage/async-storage');
    await mod.default.setItem(ASYNC_KEY, JSON.stringify(items));
    return;
  } catch {
    // Not installed — write the JSON file instead.
  }
  const path = await fallbackFilePath();
  await FileSystem.writeAsStringAsync(path, JSON.stringify(items), {
    encoding: FileSystem.EncodingType.UTF8,
  });
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

function makeId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function saveHistoryItem(item: NewHistoryItem): Promise<HistoryItem> {
  const full: HistoryItem = {
    ...item,
    id: item.id ?? makeId(),
    createdAt: item.createdAt ?? Date.now(),
  };
  if (await sqliteSave(full)) return full;
  const list = await readFallbackList();
  const existing = list.findIndex((i) => i.id === full.id);
  if (existing >= 0) list[existing] = full;
  else list.unshift(full);
  await writeFallbackList(list);
  return full;
}

export async function listHistory(limit = 100): Promise<HistoryItem[]> {
  const fromSqlite = await sqliteList(limit);
  if (fromSqlite !== null) return fromSqlite;
  const list = await readFallbackList();
  return list
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, limit);
}

export async function getHistoryItem(id: string): Promise<HistoryItem | null> {
  const list = await listHistory(1000);
  return list.find((i) => i.id === id) ?? null;
}

export async function deleteHistory(id: string): Promise<void> {
  if (await sqliteDelete(id)) {
    // Also drop it from a stale fallback copy, if one exists.
    const list = await readFallbackList();
    if (list.some((i) => i.id === id)) {
      await writeFallbackList(list.filter((i) => i.id !== id));
    }
    return;
  }
  const list = await readFallbackList();
  await writeFallbackList(list.filter((i) => i.id !== id));
  // Also delete the output file itself when it still exists.
  const item = list.find((i) => i.id === id);
  if (item) {
    try {
      const info = await FileSystem.getInfoAsync(item.outputUri);
      if (info.exists) await FileSystem.deleteAsync(item.outputUri, { idempotent: true });
    } catch {
      // History entry is gone either way.
    }
  }
}

export async function clearHistory(): Promise<void> {
  if (await sqliteClear()) {
    await writeFallbackList([]);
    return;
  }
  await writeFallbackList([]);
}

export async function renameHistory(id: string, newName: string): Promise<HistoryItem | null> {
  const clean = newName.replace(/[\\/]/g, '_').trim();
  if (!clean) throw new ConversionError('INVALID_INPUT', 'Enter a new file name.');
  if (await sqliteRename(id, clean)) {
    return getHistoryItem(id);
  }
  const list = await readFallbackList();
  const item = list.find((i) => i.id === id);
  if (!item) return null;
  item.outputName = clean;
  await writeFallbackList(list);
  return item;
}
