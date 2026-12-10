// RFC 4180 reader/writer. Pure: no logging, no DOM. Cell contents are secrets and must never reach the console.
export class CsvError extends Error {}

/** Rows of cells. Accepts a BOM, CRLF/LF/CR, quoted cells with "" and line breaks; blank lines are skipped. */
export function parseCsv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false; // inside "..."
  let seen = false; // the current row has content (a cell, a quote or a comma)
  const endCell = () => { row.push(cell); cell = ''; };
  const endRow = () => {
    if (seen) { endCell(); rows.push(row); }
    row = [];
    seen = false;
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && cell === '') {
      quoted = true;
      seen = true;
    } else if (c === ',') {
      endCell();
      seen = true;
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      endRow();
    } else {
      cell += c;
      seen = true;
    }
  }
  if (quoted) throw new CsvError('unterminated quote');
  endRow();
  return rows;
}

const needsQuotes = /[",\r\n]/;
export function writeCsv(rows: readonly (readonly string[])[]): string {
  const cell = (s: string) => (needsQuotes.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
