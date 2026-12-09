const MAX_CSV_BYTES = 1024 * 1024;

function cell(value) {
  const text = String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ');
  const first = text.replace(/^[\p{White_Space}\p{Cf}]+/u, '');
  const numeric = /^-?\d+(?:\.\d+)?$/.test(text);
  // A visible text prefix survives CSV saves and avoids handing a spreadsheet a formula.
  const literal = !numeric && /^[=+@\-＝＋＠－\t\r\n]/u.test(first) ? `Text: ${text}` : text;
  return `"${literal.replaceAll('"', '""')}"`;
}

export function makeReviewCsv(columns, rows) {
  if (rows.some((row) => row.length !== columns.length)) throw new Error('Every CSV row must have the same number of cells as the header.');
  const content = '\ufeff' + [columns, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
  if (Buffer.byteLength(content, 'utf8') > MAX_CSV_BYTES) throw new Error('Split the CSV into files smaller than 1 MB.');
  return content;
}
