import { convertFileSrc } from '@tauri-apps/api/core';
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;

// pdf.js's `getTextContent` reads a ReadableStream with `for await`, which
// WebKit (the macOS webview) doesn't support yet: without this, every text
// extraction (search in a PDF, RAG indexing) throws "undefined is not a function".
if (!(Symbol.asyncIterator in ReadableStream.prototype)) {
  Object.defineProperty(ReadableStream.prototype, Symbol.asyncIterator, {
    configurable: true,
    writable: true,
    value: async function* streamChunks<T>(this: ReadableStream<T>): AsyncGenerator<T> {
      const reader = this.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return;
          yield value;
        }
      } finally {
        reader.releaseLock();
      }
    },
  });
}

export function loadPdfDocument(path: string) {
  return getDocument({ url: convertFileSrc(path) });
}
