import '../polyfills';
import * as pdfjsLib from 'pdfjs-dist';

// Pre-register pdf.js's in-thread worker handler on globalThis.pdfjsWorker so
// disableWorker: true works on Web and React Native without fetching an external
// worker <script> (which otherwise falls back to loading the app bundle URL and fails).
try {
  const g = globalThis as Record<string, unknown>;
  const existing = g.pdfjsWorker as { WorkerMessageHandler?: unknown } | undefined;
  if (!existing?.WorkerMessageHandler) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const worker = require('pdfjs-dist/build/pdf.worker.js') as {
      WorkerMessageHandler?: unknown;
    };
    if (worker?.WorkerMessageHandler) {
      g.pdfjsWorker = worker;
    }
  }
} catch {
  // Best-effort guard if the runtime disallows loading the worker bundle.
}

export { pdfjsLib };
