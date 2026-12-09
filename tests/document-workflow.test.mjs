import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readPdfText } from '../mcp-server/pdf-text.mjs';
import { makeReviewCsv } from '../mcp-server/csv-file.mjs';
import { classifyMcpCall } from '../mcp-server/permissions.mjs';

const invoice = fileURLToPath(new URL('./fixtures/invoice-text.pdf', import.meta.url));

test('the invoice review path reads the PDF page and writes a spreadsheet-ready row', async () => {
  const parsed = await readPdfText(invoice);
  assert.equal(parsed.totalPages, 1);
  assert.equal(parsed.hasText, true);
  assert.equal(parsed.nextPage, null);
  const [{ page, text, truncated }] = parsed.pages;
  assert.equal(page, 1);
  assert.equal(truncated, false);
  assert.match(text, /Invoice INV-1001/);
  const vendor = /^Vendor: (.+)$/m.exec(text)?.[1];
  const amount = /^Amount due: USD (\d+\.\d{2})$/m.exec(text)?.[1];
  assert.equal(vendor, 'Northwind Paper');
  assert.equal(amount, '125.50');
  assert.equal(makeReviewCsv(['Vendor', 'Page', 'Amount due'], [[vendor, String(page), amount]]),
    '\ufeff"Vendor","Page","Amount due"\r\n"Northwind Paper","1","125.50"\r\n');
  await assert.rejects(readPdfText(invoice, { startPage: 2 }), /only 1 pages/);
});

test('CSV strings preserve separators and formula-like values stay literal', () => {
  assert.equal(makeReviewCsv(['Vendor', 'Total'], [['  =1+1', '-12.50'], ['A, "B"', null]]),
    '\ufeff"Vendor","Total"\r\n"Text:   =1+1","-12.50"\r\n"A, ""B""",""\r\n');
  assert.throws(() => makeReviewCsv(['Vendor', 'Total'], [['A']]), /same number/);
});

test('PDF reads and CSV writes use the existing file permissions', () => {
  assert.equal(classifyMcpCall('nimbus-os-control', 'os_pdf_text', { filePath: invoice })[0].key, 'files.read');
  assert.equal(classifyMcpCall('nimbus-os-control', 'os_fs_write_csv', { filePath: invoice + '.csv' })[0].key, 'files.change');
});
