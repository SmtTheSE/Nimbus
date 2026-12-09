import { Worker } from 'node:worker_threads';

export const PDF_MAX_PAGES_PER_READ = 12;
const MAX_PARALLEL_READS = 2;
let activeReads = 0;

/** Parse local text PDFs off the MCP thread with bounded memory and time. */
export async function readPdfText(filePath, { startPage = 1, pages = PDF_MAX_PAGES_PER_READ } = {}) {
  if (activeReads >= MAX_PARALLEL_READS) throw new Error('Wait for the other PDF reads to finish.');
  activeReads++;
  try {
    const worker = new Worker(new URL('./pdf-text-worker.mjs', import.meta.url), {
      workerData: { filePath, startPage, pages },
      resourceLimits: { maxOldGenerationSizeMb: 128 },
      execArgv: [],
      stdout: true,
      stderr: true,
    });
    // Keep the PDF parser's diagnostic output out of the MCP JSON transport.
    worker.stdout.resume();
    worker.stderr.resume();
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Reading this PDF took too long. Try a smaller file.')), 15_000);
        worker.once('message', (result) => result.error ? reject(new Error(result.error)) : resolve(result.value));
        worker.once('error', () => reject(new Error('Could not read this PDF within the parser limits.')));
        worker.once('exit', () => reject(new Error('The PDF reader stopped before returning the pages.')));
      });
    } finally {
      clearTimeout(timer);
      await worker.terminate();
    }
  } finally {
    activeReads--;
  }
}
