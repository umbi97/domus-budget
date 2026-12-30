// A table as an Excel workbook (.xlsx). In a CSV everything is text, and whether
// a program sees amounts and dates in it depends on how it is set up. Here they
// are amounts and dates everywhere. The cells of somebody else's are read in
// xlsx.js.

/**
 * @typedef {string | number | { cents: number } | { day: string }} Cell
 *   A day is yyyy-mm-dd, or empty.
 */

/* --- the zip -------------------------------------------------------------- */

const CRC = Uint32Array.from({ length: 256 }, (_, i) => {
  let sum = i;
  for (let bit = 0; bit < 8; bit += 1) sum = sum & 1 ? (sum >>> 1) ^ 0xedb88320 : sum >>> 1;
  return sum;
});

function crc32(bytes) {
  let sum = 0xffffffff;
  for (const byte of bytes) sum = CRC[(sum ^ byte) & 255] ^ (sum >>> 8);
  return (sum ^ 0xffffffff) >>> 0;
}

async function deflated(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Numbers of two and four bytes, the lowest first.
const bytesOf = (...fields) => new Uint8Array(fields.flatMap(([size, value]) => (
  Array.from({ length: size }, (_, i) => (value >>> (8 * i)) & 255))));

// The first of January 1980: a zip has no way to say there is no date.
const NO_DATE = [[2, 0], [2, 0x21]];

async function zip(files) {
  const packs = typeof CompressionStream !== 'undefined';
  const parts = [];
  const index = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const title = new TextEncoder().encode(name);
    const bytes = new TextEncoder().encode(text);
    const data = packs ? await deflated(bytes) : bytes;
    const about = [
      [2, 20], [2, 0], [2, packs ? 8 : 0], ...NO_DATE,
      [4, crc32(bytes)], [4, data.length], [4, bytes.length], [2, title.length], [2, 0],
    ];
    const head = bytesOf([4, 0x04034b50], ...about);
    parts.push(head, title, data);
    index.push(bytesOf([4, 0x02014b50], [2, 20], ...about, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]), title);
    at += head.length + title.length + data.length;
  }
  const size = index.reduce((sum, one) => sum + one.length, 0);
  const count = index.length / 2;
  return new Blob([...parts, ...index, bytesOf(
    [4, 0x06054b50], [2, 0], [2, 0], [2, count], [2, count], [4, size], [4, at], [2, 0],
  )]).arrayBuffer().then((buffer) => new Uint8Array(buffer));
}

/* --- the sheet ------------------------------------------------------------ */

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const DOC = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const KIND = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
// Without what XML has no way to write at all.
const textOf = (text) => text.replace(/[\0-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '')
  .replace(/[&<>"]/g, (one) => ENTITIES[one]);

// The styles below, by their place.
const [PLAIN, MONEY, DAY, TITLE] = [0, 1, 2, 3];
// Both are written the way of whoever opens the file: 1.234,56 or 1,234.56.
const STYLES = `${XML}<styleSheet xmlns="${MAIN}">`
  + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>'
  + '<font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
  + '<fills count="2"><fill><patternFill patternType="none"/></fill>'
  + '<fill><patternFill patternType="gray125"/></fill></fills>'
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + '<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
  + '<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
  + '<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
  + '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>'
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
  + '</styleSheet>';

// Days since the last of 1899, but for the first two months of 1900.
const serial = (day) => Date.parse(`${day}T00:00:00Z`) / 864e5 + 25569;
const FIRST_DAY = '1900-03-01';

function cellOf(cell, place, titled) {
  const number = (value, style) => `<c r="${place}" s="${style}"><v>${value}</v></c>`;
  if (typeof cell === 'number') return number(cell, PLAIN);
  if (typeof cell === 'object' && 'cents' in cell) return number(cell.cents / 100, MONEY);
  const text = typeof cell === 'object' ? cell.day : cell;
  if (!text) return '';
  if (typeof cell === 'object' && text >= FIRST_DAY) return number(serial(text), DAY);
  return `<c r="${place}" s="${titled ? TITLE : PLAIN}" t="inlineStr"><is>`
    + `<t xml:space="preserve">${textOf(text)}</t></is></c>`;
}

const WIDEST = 48;
const letters = (index) => (index < 26 ? '' : letters(Math.trunc(index / 26) - 1))
  + String.fromCharCode(65 + (index % 26));

const sizeOf = (cell) => {
  if (typeof cell === 'object') return 'cents' in cell ? String(cell.cents).length + 3 : 10;
  return String(cell).length;
};

/**
 * One sheet, with the titles in the first row.
 * @param {string} name  What the sheet is called.
 * @param {Cell[][]} rows
 * @returns {Promise<Uint8Array>}
 */
export function writeXlsx(name, rows) {
  const columns = rows[0].map((_, i) => letters(i));
  const widths = columns.map((_, i) => Math.min(WIDEST,
    rows.reduce((most, row) => Math.max(most, sizeOf(row[i])), 8)) + 2);
  const sheet = `${XML}<worksheet xmlns="${MAIN}">`
    // The titles stay in sight.
    + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2"'
    + ' activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    + `<cols>${widths.map((width, i) => (
      `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`)).join('')}</cols>`
    + `<sheetData>${rows.map((row, i) => `<row r="${i + 1}">${
      row.map((cell, j) => cellOf(cell, `${columns[j]}${i + 1}`, i === 0)).join('')}</row>`).join('')}</sheetData>`
    + `<autoFilter ref="A1:${columns.at(-1)}${rows.length}"/></worksheet>`;
  return zip({
    '[Content_Types].xml': `${XML}<Types xmlns="${PACKAGE}/content-types">`
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + `<Override PartName="/xl/workbook.xml" ContentType="${KIND}.sheet.main+xml"/>`
      + `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${KIND}.worksheet+xml"/>`
      + `<Override PartName="/xl/styles.xml" ContentType="${KIND}.styles+xml"/></Types>`,
    '_rels/.rels': `${XML}<Relationships xmlns="${PACKAGE}/relationships">`
      + `<Relationship Id="rId1" Type="${DOC}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${XML}<workbook xmlns="${MAIN}" xmlns:r="${DOC}">`
      + `<sheets><sheet name="${textOf(name)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${XML}<Relationships xmlns="${PACKAGE}/relationships">`
      + `<Relationship Id="rId1" Type="${DOC}/worksheet" Target="worksheets/sheet1.xml"/>`
      + `<Relationship Id="rId2" Type="${DOC}/styles" Target="styles.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': sheet,
    'xl/styles.xml': STYLES,
  });
}
