// Tables written as text. Every bank and every spreadsheet can write one, and
// each does it its own way: what stands between two cells depends on the country,
// the program and sometimes the year.

/** What can stand between two cells. */
export const SEPARATORS = [';', '\t', ',', '|'];

// The bytes that say how a text is written, at the start of it.
const MARKS = [
  { bytes: [0xef, 0xbb, 0xbf], encoding: 'utf-8' },
  { bytes: [0xff, 0xfe], encoding: 'utf-16le' },
  { bytes: [0xfe, 0xff], encoding: 'utf-16be' },
];

/**
 * The text of a file. Without a mark it is taken for what most programs write,
 * and when it cannot be that, for what Excel on Windows writes.
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function textOf(bytes) {
  const mark = MARKS.find((one) => one.bytes.every((byte, i) => bytes[i] === byte));
  if (mark) return new TextDecoder(mark.encoding).decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

// A cell in quotes can hold the separator, a new line, and quotes written twice.
// Quotes anywhere else are only characters: Bar "da Gino". Null when a quoted
// cell never ends, which means they were not meant that way.
function cut(text, separator, quoting) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const endCell = () => { row.push(cell.trim()); cell = ''; };
  const endRow = () => { endCell(); rows.push(row); row = []; };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
    } else if (ch === '"' && quoting && !cell.trim()) {
      cell = '';
      quoted = true;
    } else if (ch === separator) endCell();
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      endRow();
    } else cell += ch;
  }
  if (quoted) return null;
  if (cell || row.length) endRow();
  return rows;
}

// Where writeCsv put an apostrophe before a text, below.
const GUARDED = /^'(?=\s*[=+\-@])/;

/**
 * The rows of a text, cut at one separator. Empty rows are left out.
 * @param {string} text
 * @param {string} separator
 * @returns {string[][]}
 */
export function readCsv(text, separator) {
  // "sep=;" on the first line is a note to Excel.
  const body = text.replace(/^sep=.\r?\n/i, '');
  return (cut(body, separator, true) ?? cut(body, separator, false))
    .filter((row) => row.some(Boolean))
    .map((row) => row.map((cell) => cell.replace(GUARDED, '')));
}

const NUMBER = /^[+-]?\d+([.,]\d+)?$/;

// A spreadsheet takes a text that starts with one of these for a formula and
// works it out. The reason of a bank transfer is written by whoever sent it, so
// it could be one on purpose. After an apostrophe it stays a text.
const guarded = (cell) => (/^\s*[=+\-@]/.test(cell) && !NUMBER.test(cell) ? `'${cell}` : cell);

/**
 * A file that Excel opens as a table. The mark at the start is what makes it read
 * the accents right.
 * @param {string[][]} rows
 * @param {string} separator
 * @returns {string}
 */
export function writeCsv(rows, separator) {
  const special = new RegExp(`["\\r\\n${separator}]`);
  const lines = rows.map((row) => row.map(guarded)
    .map((cell) => (special.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell))
    .join(separator));
  return `\ufeff${lines.join('\r\n')}\r\n`;
}
