// Builds an Excel workbook small enough to read, for the tests of what reads one.

import { deflateRawSync } from 'node:zlib';

/** A zip of these files, `{ name: text }`. The checksums are left at zero:
    nothing here looks at them. */
export function zip(files, { method = 8 } = {}) {
  const parts = [];
  const list = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const title = Buffer.from(name);
    const data = method === 8 ? deflateRawSync(Buffer.from(text)) : Buffer.from(text);
    // Lengths unknown when the file was written: many programs do this.
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(8, 6);
    head.writeUInt16LE(method, 8);
    head.writeUInt16LE(title.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(Buffer.byteLength(text), 24);
    entry.writeUInt16LE(title.length, 28);
    entry.writeUInt32LE(at, 42);
    parts.push(head, title, data);
    list.push(entry, title);
    at += head.length + title.length + data.length;
  }
  const index = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(list.length / 2, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, index, end]));
}

const escaped = (text) => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;');
const letters = (index) => (index < 26 ? '' : letters(Math.floor(index / 26) - 1))
  + String.fromCharCode(65 + (index % 26));

/** Style 1 is a date Excel has always had, 2 one written out, 3 an amount. */
export const STYLES = `<?xml version="1.0"?><styleSheet>
  <numFmts count="2"><numFmt numFmtId="164" formatCode="[$-410]d\\ mmm\\ yyyy;@"/>
    <numFmt numFmtId="165" formatCode="#,##0.00\\ &quot;day&quot;;[Red]\\-#,##0.00"/></numFmts>
  <cellStyleXfs count="1"><xf numFmtId="14"/></cellStyleXfs>
  <cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs>
</styleSheet>`;

/**
 * Each sheet is `{ name, state, rows }`, and each cell a text, a number, or
 * `{ value, style }`. Empty cells are left out of the file, as Excel does.
 */
export function workbook(sheets, { inline = false, since1904 = false, method, prefix = '' } = {}) {
  const texts = [];
  const cell = (value, at) => {
    if (value === null || value === '') return '';
    if (typeof value === 'object') return `<${prefix}c r="${at}" s="${value.style}"><${prefix}v>${value.value}</${prefix}v></${prefix}c>`;
    if (typeof value === 'number') return `<${prefix}c r="${at}"><${prefix}v>${value}</${prefix}v></${prefix}c>`;
    if (inline) return `<${prefix}c r="${at}" t="inlineStr"><${prefix}is><${prefix}t xml:space="preserve">${escaped(value)}</${prefix}t></${prefix}is></${prefix}c>`;
    texts.push(value);
    return `<${prefix}c r="${at}" t="s"><${prefix}v>${texts.length - 1}</${prefix}v></${prefix}c>`;
  };
  const drawn = sheets.map(({ rows }) => `<?xml version="1.0" encoding="UTF-8"?><${prefix}worksheet><${prefix}sheetData>${
    rows.map((row, y) => `<${prefix}row r="${y + 1}">${
      row.map((value, x) => cell(value, `${letters(x)}${y + 1}`)).join('')}</${prefix}row>`).join('')
  }</${prefix}sheetData></${prefix}worksheet>`);
  return zip({
    '[Content_Types].xml': '<Types/>',
    'xl/workbook.xml': `<workbook xmlns:r="r"><workbookPr${since1904 ? ' date1904="1"' : ''}/><sheets>${
      sheets.map(({ name, state }, i) => `<sheet name="${name ?? i}" sheetId="${i + 7}"${
        state ? ` state="${state}"` : ''} r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships>${sheets.map((_, i) => (
      `<Relationship Id="rId${i + 1}" Target="${i % 2 ? '/xl/' : ''}worksheets/sheet${i + 1}.xml"/>`)).join('')}</Relationships>`,
    'xl/styles.xml': STYLES,
    'xl/sharedStrings.xml': `<sst>${texts.map((text, i) => (i % 2
      // Written in two pieces, as when one word of a cell is in bold.
      ? `<si><r><t>${escaped(text.slice(0, 2))}</t></r><r><rPr><b/></rPr><t>${escaped(text.slice(2))}</t></r></si>`
      : `<si><t>${escaped(text)}</t></si>`)).join('')}</sst>`,
    ...Object.fromEntries(drawn.map((xml, i) => [`xl/worksheets/sheet${i + 1}.xml`, xml])),
  }, { method });
}
