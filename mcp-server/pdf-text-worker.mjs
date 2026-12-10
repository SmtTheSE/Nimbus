import { parentPort, workerData } from 'node:worker_threads';
import { open } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import 'pdfjs-dist/legacy/build/pdf.worker.mjs'; // loaded now, so it does not count as reading time

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_TEXT = 40_000;
const pdfjsDir = path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
// PDF.js requires a trailing forward slash and passes the path string to Node's fs.readFile.
const pdfAssetDir = (name) => path.join(pdfjsDir, name).split(path.sep).join('/') + '/';

async function readInput(filePath) {
  if (path.extname(filePath).toLowerCase() !== '.pdf') throw new Error('Choose a PDF file.');
  const file = await open(filePath, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0));
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > MAX_BYTES || info.size < 5) throw new Error('Choose a regular PDF smaller than 20 MB.');
    const data = new Uint8Array(info.size);
    let read = 0;
    while (read < data.length) {
      const { bytesRead } = await file.read(data, read, data.length - read, read);
      if (!bytesRead) throw new Error('This PDF changed during the read. Try again once it finishes downloading.');
      read += bytesRead;
    }
    if (!Buffer.from(data.subarray(0, 1024)).includes('%PDF-')) throw new Error('This file is not a readable PDF.');
    return data;
  } finally {
    await file.close();
  }
}

async function extract({ filePath, startPage, pages }) {
  const loading = getDocument({
    data: await readInput(filePath),
    cMapUrl: pdfAssetDir('cmaps'),
    standardFontDataUrl: pdfAssetDir('standard_fonts'),
    cMapPacked: true,
    useWorkerFetch: false,
    useSystemFonts: false,
    useWasm: false,
    isEvalSupported: false,
    stopAtErrors: true,
    verbosity: 0,
  });
  try {
    const pdf = await loading.promise;
    if (startPage > pdf.numPages) throw new Error(`This PDF has only ${pdf.numPages} pages.`);
    const result = [];
    let remaining = MAX_TEXT;
    const end = Math.min(pdf.numPages, startPage + pages - 1);
    for (let number = startPage; number <= end && remaining > 0; number++) {
      const page = await pdf.getPage(number);
      const { items } = await page.getTextContent();
      const text = items.filter((item) => typeof item.str === 'string')
        .map((item) => item.str + (item.hasEOL ? '\n' : ' ')).join('').trim();
      result.push({ page: number, text: text.slice(0, remaining), truncated: text.length > remaining });
      remaining -= text.length;
      page.cleanup();
    }
    const last = result.at(-1).page;
    return {
      totalPages: pdf.numPages,
      pages: result,
      nextPage: last < pdf.numPages ? last + 1 : null,
      hasText: result.some(({ text }) => Boolean(text)),
    };
  } finally {
    await loading.destroy();
  }
}

parentPort.postMessage({ ready: true });
try {
  parentPort.postMessage({ value: await extract(workerData) });
} catch (error) {
  const message = error?.name === 'PasswordException'
    ? 'This PDF is password protected. Use an unlocked copy.'
    : error?.name === 'InvalidPDFException' ? 'This PDF is damaged or unsupported.' : error?.message || 'Could not read this PDF.';
  parentPort.postMessage({ error: message });
}
