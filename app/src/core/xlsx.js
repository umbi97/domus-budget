// The cells of an Excel workbook (.xlsx): a zip of XML files. Browsers unpack a
// zip by themselves, and a table needs little of the XML, so there is no library
// here, which would be larger than the rest of the app.

import { Unreadable } from './unreadable.js';

// No bank statement comes near these. A file can unpack to far more than it
// weighs, and past this it would only stop the phone.
const MAX_UNPACKED = 64 * 1024 * 1024;
const MAX_COLUMNS = 200;

/* --- the zip -------------------------------------------------------------- */

const damaged = () => new Unreadable('damaged');

// Where each file in the zip starts. The list is at the end, after a mark that
// only a comment can follow.
function contents(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw damaged();
  const files = new Map();
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left -= 1) {
    if (view.getUint32(at, true) !== 0x02014b50) throw damaged();
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    const start = view.getUint32(at + 42, true);
    files.set(name.replace(/^\//, ''), {
      packed: view.getUint16(at + 10, true),
      // The lengths beside the file itself can be missing; these are not.
      from: start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true),
      length: view.getUint32(at + 20, true),
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return files;
}

async function unpack(bytes, { packed, from, length }, room) {
  const data = bytes.subarray(from, from + length);
  if (packed === 0) return new TextDecoder().decode(data);
  if (packed !== 8) throw damaged();
  if (typeof DecompressionStream === 'undefined') throw new Unreadable('browser');
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const decoder = new TextDecoder();
  const reader = stream.getReader();
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    room.left -= value.length;
    if (room.left < 0) {
      await reader.cancel();
      throw new Unreadable('tooLarge');
    }
    text += decoder.decode(value, { stream: true });
  }
}

/* --- the XML -------------------------------------------------------------- */

const PIECES = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<(\/?)([^\s/>]+)((?:"[^"]*"|'[^']*'|[^"'>])*?)(\/?)>|([^<]+)/g;
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const plain = (text) => (text.includes('&') ? text.replace(/&(#x?)?(\w+);/g, (whole, code, name) => {
  if (!code) return NAMED[name] ?? whole;
  const point = parseInt(name, code === '#' ? 10 : 16);
  return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : '';
}) : text);

// Some programs write <x:row> for <row>.
const local = (name) => name.slice(name.indexOf(':') + 1);

// Asked for three times in every cell, so each is worked out once.
const patterns = new Map();
function patternOf(attribute) {
  if (!patterns.has(attribute)) {
    patterns.set(attribute, new RegExp(`(?:^|\\s)(?:\\w+:)?${attribute}\\s*=\\s*("[^"]*"|'[^']*')`));
  }
  return patterns.get(attribute);
}

// Goes through it once, telling what starts, what ends and the text between.
function walk(xml, { open = () => {}, close = () => {}, text = () => {} }) {
  for (const [, raw, slash, name, attributes, empty, said] of xml.matchAll(PIECES)) {
    if (raw !== undefined) text(raw);
    else if (said !== undefined) text(plain(said));
    else if (name === undefined) continue;
    else if (slash) close(local(name));
    else {
      open(local(name), (wanted) => {
        const found = patternOf(wanted).exec(attributes);
        return found ? plain(found[1].slice(1, -1)) : undefined;
      });
      if (empty) close(local(name));
    }
  }
}

/* --- the workbook --------------------------------------------------------- */

// Texts are kept once, in a list, and the cells say which one. How a word is
// pronounced (rPh, in Japanese files) is not part of it.
function sharedTexts(xml) {
  const texts = [];
  let inside = false;
  let aside = false;
  walk(xml, {
    open: (name) => {
      if (name === 'si') texts.push('');
      if (name === 't') inside = !aside;
      if (name === 'rPh') aside = true;
    },
    close: (name) => {
      if (name === 't') inside = false;
      if (name === 'rPh') aside = false;
    },
    text: (said) => { if (inside && texts.length) texts[texts.length - 1] += said; },
  });
  return texts;
}

// A date is a number that is only shown as one. These are the formats that do it,
// of those every workbook has, and the letters that give away the others.
const DAY_FORMATS = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 36, 50, 51, 52, 53, 54, 57, 58]);
const showsDay = (code) => /[dy]/i.test(code.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, ''));

// For each style of cell, whether it shows a day.
function dayStyles(xml) {
  const own = new Map();
  const styles = [];
  let inside = false;
  walk(xml, {
    open: (name, attribute) => {
      if (name === 'numFmt') own.set(Number(attribute('numFmtId')), attribute('formatCode') ?? '');
      if (name === 'cellXfs') inside = true;
      if (name === 'xf' && inside) {
        const id = Number(attribute('numFmtId'));
        styles.push(own.has(id) ? showsDay(own.get(id)) : DAY_FORMATS.has(id));
      }
    },
    close: (name) => { if (name === 'cellXfs') inside = false; },
  });
  return styles;
}

// Days are counted from the end of 1899 or, in files from an old Mac, of 1903.
function dayFrom(count, since1904) {
  const days = Math.floor(count) + (since1904 ? 1462 : 0);
  const time = Date.UTC(1899, 11, 30) + days * 864e5;
  return Math.abs(time) < 8e15 ? new Date(time).toISOString().slice(0, 10) : '';
}

const columnOf = (reference) => [...(/^[A-Z]+/.exec(reference)?.[0] ?? '')]
  .reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;

function cellsOf(xml, { texts, days, since1904 }) {
  const rows = [];
  let row = null;
  let cell = null;
  let inside = false;
  const valueOf = ({ type, style, said }) => {
    if (type === 's') return (texts[Number(said)] ?? '').trim();
    if (type === 'd') return said.slice(0, 10);
    if (type === 'e' || type === 'b' || said === '') return '';
    if (type !== 'n') return said.trim();
    const number = Number(said);
    if (!Number.isFinite(number)) return '';
    return days[style] ? dayFrom(number, since1904) : number;
  };
  walk(xml, {
    open: (name, attribute) => {
      if (name === 'row') row = [];
      else if (name === 'c' && row) {
        const reference = attribute('r');
        cell = {
          at: reference ? columnOf(reference) : row.length,
          type: attribute('t') ?? 'n',
          style: Number(attribute('s') ?? 0),
          said: '',
        };
      } else if (name === 'v' || name === 't') inside = !!cell;
    },
    close: (name) => {
      if (name === 'v' || name === 't') inside = false;
      else if (name === 'c' && cell) {
        if (cell.at >= 0 && cell.at < MAX_COLUMNS) {
          while (row.length < cell.at) row.push('');
          row[cell.at] = valueOf(cell);
        }
        cell = null;
      } else if (name === 'row' && row) {
        if (row.some((one) => one !== '')) rows.push(row);
        row = null;
      }
    },
    text: (said) => { if (inside) cell.said += said; },
  });
  return rows;
}

/**
 * The sheets that can be seen in a workbook. A date comes out as 2026-12-31, a
 * number as a number, anything else as it is written.
 * @param {Uint8Array} bytes
 * @returns {Promise<(string | number)[][][]>}
 */
export async function readXlsx(bytes) {
  let files;
  try {
    files = contents(bytes);
  } catch {
    throw damaged();
  }
  if (!files.has('xl/workbook.xml')) throw new Unreadable('notTable');
  const room = { left: MAX_UNPACKED };
  const read = async (name) => {
    if (!files.has(name)) return '';
    try {
      return await unpack(bytes, files.get(name), room);
    } catch (error) {
      throw error instanceof Unreadable ? error : damaged();
    }
  };

  const sheets = [];
  let since1904 = false;
  walk(await read('xl/workbook.xml'), {
    open: (name, attribute) => {
      if (name === 'sheet' && !/hidden/i.test(attribute('state') ?? '')) sheets.push(attribute('id'));
      if (name === 'workbookPr') since1904 = /^(1|true)$/.test(attribute('date1904') ?? '');
    },
  });
  const places = new Map();
  walk(await read('xl/_rels/workbook.xml.rels'), {
    open: (name, attribute) => {
      if (name !== 'Relationship') return;
      const target = attribute('Target') ?? '';
      places.set(attribute('Id'), target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    },
  });
  const texts = sharedTexts(await read('xl/sharedStrings.xml'));
  const days = dayStyles(await read('xl/styles.xml'));
  const tables = [];
  for (const id of sheets) {
    tables.push(cellsOf(await read(places.get(id)), { texts, days, since1904 }));
  }
  return tables;
}
