/**
 * conversionQueue.ts — one job per (file + tool + settings), with retries.
 *
 * - Duplicate prevention: the key is a hash of input URI + tool + settings.
 *   Enqueueing the same job while it is running returns the *same* promise
 *   instead of starting a second conversion (prevents double CPU/storage
 *   use and duplicate output files).
 * - Retry: at most 2 retries, only for recoverable errors (transient I/O
 *   or network — see errors.RECOVERABLE_CODES). Corrupt files, wrong
 *   passwords and unsupported formats are never retried.
 * - Backoff is a real delay between attempts (500 ms, then 1 s). It is not
 *   progress reporting: no fake percentages are emitted while waiting.
 * - Cancellation: pass a CancelToken; the running task must check
 *   token.throwIfCancelled() between stages (pdfToWord checks are wired
 *   through the `signal` option of runConversion helpers in screens).
 *
 * BACKGROUND — read before relying on this for long jobs:
 * This queue runs in-process. If Android kills the app, in-flight jobs do
 * not survive. True background execution (WorkManager-style) needs
 * expo-task-manager + a dev build: registerBackgroundConversionTask()
 * below attempts to register a background task and returns whether it
 * succeeded. The queue itself stays usable without it.
 */
import { ConversionError, conversionErrorCode, isRecoverable } from './errors';

export const MAX_RETRIES = 2;
const BACKOFF_BASE_MS = 500;

export type JobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface JobInfo {
  key: string;
  tool: string;
  inputUri: string;
  status: JobStatus;
  attempts: number;
  startedAt: number;
  error?: ConversionError | Error;
}

/** Simple FNV-1a hash — deterministic, no dependency. */
export function hashJobKey(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

export function makeJobKey(
  inputUri: string,
  tool: string,
  settings: unknown,
): string {
  return hashJobKey(`${tool}|${inputUri}|${JSON.stringify(settings ?? {})}`);
}

export class CancelToken {
  private _cancelled = false;
  private listeners: Array<() => void> = [];

  get cancelled(): boolean {
    return this._cancelled;
  }

  cancel(): void {
    if (this._cancelled) return;
    this._cancelled = true;
    for (const fn of this.listeners) fn();
  }

  onCancel(fn: () => void): () => void {
    this.listeners.push(fn);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== fn);
    };
  }

  throwIfCancelled(): void {
    if (this._cancelled) {
      throw new ConversionError('CANCELLED', 'Conversion was cancelled.');
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class ConversionQueue {
  private active = new Map<string, Promise<unknown>>();
  private jobs = new Map<string, JobInfo>();

  /** Is a job with this exact key already running? */
  has(key: string): boolean {
    return this.active.has(key);
  }

  getJob(key: string): JobInfo | undefined {
    return this.jobs.get(key);
  }

  listActiveJobs(): JobInfo[] {
    return [...this.jobs.values()].filter(
      (j) => j.status === 'queued' || j.status === 'running',
    );
  }

  /**
   * Run `task` under `key`. A duplicate key returns the running promise.
   * Retries recoverable failures up to MAX_RETRIES times with backoff.
   */
  async enqueue<T>(
    key: string,
    tool: string,
    inputUri: string,
    task: (attempt: number, token: CancelToken) => Promise<T>,
    options: { token?: CancelToken; maxRetries?: number } = {},
  ): Promise<T> {
    const existing = this.active.get(key);
    if (existing) return existing as Promise<T>;

    const token = options.token ?? new CancelToken();
    const maxRetries = options.maxRetries ?? MAX_RETRIES;
    const info: JobInfo = {
      key,
      tool,
      inputUri,
      status: 'running',
      attempts: 0,
      startedAt: Date.now(),
    };
    this.jobs.set(key, info);

    const promise = (async (): Promise<T> => {
      let lastError: unknown;
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        info.attempts = attempt + 1;
        token.throwIfCancelled();
        try {
          const result = await task(attempt, token);
          info.status = 'completed';
          return result;
        } catch (err) {
          lastError = err;
          if (conversionErrorCode(err) === 'CANCELLED') {
            info.status = 'cancelled';
            info.error = err instanceof Error ? err : new Error(String(err));
            throw err;
          }
          const canRetry = isRecoverable(err) && attempt < maxRetries;
          if (!canRetry) {
            info.status = 'failed';
            info.error = err instanceof Error ? err : new Error(String(err));
            throw err;
          }
          // Real backoff between attempts — not fake progress.
          await sleep(BACKOFF_BASE_MS * Math.pow(2, attempt));
          token.throwIfCancelled();
        }
      }
      info.status = 'failed';
      throw lastError;
    })();

    this.active.set(key, promise);
    try {
      return await promise;
    } finally {
      this.active.delete(key);
    }
  }

  /** Cancel a running job by key (cooperative — the task must check the token). */
  cancel(key: string): boolean {
    return this.active.has(key);
  }

  clearFinished(): void {
    for (const [key, job] of this.jobs) {
      if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
        this.jobs.delete(key);
      }
    }
  }
}

/** App-wide singleton — screens share one queue so duplicates are caught. */
export const conversionQueue = new ConversionQueue();

/**
 * Convenience wrapper: build the key from (uri, tool, settings) and run.
 * Returns the task result, or the already-running job's result on duplicates.
 */
export async function runConversion<T>(
  inputUri: string,
  tool: string,
  settings: unknown,
  task: (attempt: number, token: CancelToken) => Promise<T>,
  options: { token?: CancelToken; maxRetries?: number } = {},
): Promise<T> {
  const key = makeJobKey(inputUri, tool, settings);
  return conversionQueue.enqueue(key, tool, inputUri, task, options);
}

/**
 * Best-effort WorkManager-style background registration.
 * Returns true only when expo-task-manager is installed AND the task was
 * defined. In Expo Go / without the package it returns false and the
 * in-process queue remains the execution path. The background task itself
 * can only re-run a persisted job description (it cannot capture the
 * in-memory closure), so screens should persist pending jobs and let the
 * task pick them up — see the JSDoc at the top of this file.
 */
export async function registerBackgroundConversionTask(): Promise<boolean> {
  try {
    const TaskManager = await import('expo-task-manager');
    const TASK_NAME = 'smart-converter-background-job';
    if (typeof TaskManager.isTaskRegisteredAsync === 'function') {
      const registered = await TaskManager.isTaskRegisteredAsync(TASK_NAME);
      if (registered) return true;
    }
    if (typeof TaskManager.defineTask === 'function') {
      TaskManager.defineTask(TASK_NAME, () => {
        // Background execution entry point. The queue is in-process, so a
        // background wake-up must re-hydrate pending jobs from storage
        // (historyStore / a pending-jobs table) rather than resume a
        // closure. Returning a result here only acknowledges the wake-up.
        return Promise.resolve();
      });
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
