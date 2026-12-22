'use strict';

const zlib = require('node:zlib');
const { withHeader } = require('./text');

const MAX_PART = 200 * 1024 * 1024;

/** Reads the parts of a ZIP file we ask for. Sizes are capped, so a "zip bomb" fails instead of filling memory. */
function openZip(buffer) {
  let end = buffer.length - 22;
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a valid ZIP file');
  const entries = new Map();
  let p = buffer.readUInt32LE(end + 16);
  for (let n = buffer.readUInt16LE(end + 10); n > 0; n--) {
    const nameLength = buffer.readUInt16LE(p + 28);
    entries.set(buffer.toString('utf8', p + 46, p + 46 + nameLength), {
      method: buffer.readUInt16LE(p + 10),
      size: buffer.readUInt32LE(p + 20),
      offset: buffer.readUInt32LE(p + 42),
    });
    p += 46 + nameLength + buffer.readUInt16LE(p + 30) + buffer.readUInt16LE(p + 32);
  }
  return (name) => {
    const e = entries.get(name);
    if (!e) return null;
    const start = e.offset + 30 + buffer.readUInt16LE(e.offset + 26) + buffer.readUInt16LE(e.offset + 28);
    const data = buffer.subarray(start, start + e.size);
    if (e.method === 0) return data.toString('utf8');
    return zlib.inflateRawSync(data, { maxOutputLength: MAX_PART }).toString('utf8');
  };
}

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unescapeXml = (s) =>
  s.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex, dec, name) => {
    const code = hex ? parseInt(hex, 16) : Number(dec);
    if (name) return ENTITIES[name] ?? all;
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
const attribute = (tag, name) => tag.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`))?.[1];
const text = (xml) => unescapeXml([...xml.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => m[1]).join(''));

function columnIndex(reference) {
  let n = 0;
  for (const c of reference.match(/^[A-Z]{1,3}/)?.[0] ?? 'A') n = n * 26 + c.charCodeAt(0) - 64;
  return n - 1;
}

function readXlsx(buffer, { maxRows }) {
  const part = openZip(buffer);
  const workbook = part('xl/workbook.xml');
  if (!workbook) throw new Error('not an Excel workbook');
  const targets = new Map(
    [...(part('xl/_rels/workbook.xml.rels') ?? '').matchAll(/<Relationship\s([^>]*)>/g)].map((m) => [
      attribute(m[1], 'Id'),
      attribute(m[1], 'Target'),
    ]),
  );
  const shared = [...(part('xl/sharedStrings.xml') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => text(m[1]));

  return [...workbook.matchAll(/<sheet\s([^>]*)>/g)].flatMap((m) => {
    const target = targets.get(attribute(m[1], 'r:id')) ?? '';
    const xml = part(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    if (!xml) return [];
    const rows = [];
    let total = 0;
    for (const [, body] of xml.matchAll(/<row(?:\s[^>]*[^/])?>([\s\S]*?)<\/row>/g)) {
      const row = [];
      for (const [, attrs, inner] of body.matchAll(/<c\s([^>]*[^/])>([\s\S]*?)<\/c>/g)) {
        const type = attribute(attrs, 't');
        const value = inner.match(/<v>([^<]*)<\/v>/)?.[1];
        const index = columnIndex(attribute(attrs, 'r') ?? 'A');
        if (type === 's') row[index] = shared[Number(value)];
        else if (type === 'inlineStr') row[index] = text(inner);
        else if (value !== undefined) row[index] = unescapeXml(value);
      }
      if (!row.length) continue;
      total += 1;
      if (rows.length <= maxRows) rows.push(Array.from(row));
    }
    return withHeader(unescapeXml(attribute(m[1], 'name') ?? ''), rows, total);
  });
}

module.exports = { readXlsx };
