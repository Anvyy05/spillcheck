'use strict';

const { detectColumn } = require('../detect');

function decode(buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return buffer.toString('utf16le').slice(1);
  if (buffer[0] === 0xfe && buffer[1] === 0xff) {
    // Big-endian: swap each pair of bytes, then read it as little-endian.
    const swapped = Buffer.from(buffer.subarray(0, buffer.length & ~1)).swap16();
    return swapped.toString('utf16le').slice(1);
  }
  return buffer.toString('utf8').replace(/^\uFEFF/, '');
}

function guessDelimiter(text) {
  const line = text.slice(0, 5000).split(/\r?\n/, 1)[0];
  return [',', ';', '\t', '|'].map((d) => [line.split(d).length, d]).sort((a, b) => b[0] - a[0])[0][1];
}

function parseDelimited(text, delimiter, maxRows) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let total = 0;
  const endRow = () => {
    row.push(cell);
    if (row.length > 1 || cell !== '') {
      total += 1;
      if (rows.length <= maxRows) rows.push(row);
    }
    row = [];
    cell = '';
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === delimiter) {
      row.push(cell);
      cell = '';
    } else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
  }
  if (cell !== '' || row.length) endRow();
  return { rows, total };
}

/** Turns raw rows into a table, coping with files that have no header line. */
function withHeader(name, rows, total) {
  if (!rows.length) return [];
  const width = rows.reduce((max, r) => Math.max(max, r.length), 0);
  const first = rows[0];
  const headerIsData = first.some((v) => detectColumn('', [v]) !== null);
  const columns = Array.from({ length: width }, (_, i) =>
    headerIsData || !String(first[i] ?? '').trim() ? `column ${i + 1}` : String(first[i]).trim(),
  );
  return [{ name, columns, rows: headerIsData ? rows : rows.slice(1), total: headerIsData ? total : total - 1 }];
}

function readCsv(buffer, { maxRows }) {
  const text = decode(buffer);
  const { rows, total } = parseDelimited(text, guessDelimiter(text), maxRows);
  return withHeader('', rows, total);
}

function flatten(value, prefix, out, depth) {
  for (const [key, v] of Object.entries(value)) {
    const name = prefix ? `${prefix}.${key}` : key;
    if (v && typeof v === 'object' && !Array.isArray(v) && depth < 4) flatten(v, name, out, depth + 1);
    else out[name] = Array.isArray(v) ? null : v;
  }
  return out;
}

function recordsToTable(name, records, maxRows) {
  const flat = records.slice(0, maxRows).map((r) => flatten(r, '', {}, 0));
  const columns = [...new Set(flat.flatMap((r) => Object.keys(r)))];
  return { name, columns, rows: flat.map((r) => columns.map((c) => r[c])), total: records.length };
}

const isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function readJson(buffer, { maxRows }) {
  const text = decode(buffer);
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    // JSON Lines: one record per line.
    const lines = text.split('\n').filter((l) => l.trim());
    if (lines.length < 2) throw error;
    data = lines.map((l) => JSON.parse(l));
  }

  const tables = [];
  const visit = (value, name, depth) => {
    if (depth > 6) return;
    if (Array.isArray(value)) {
      const records = value.filter(isRecord);
      if (records.length) tables.push(recordsToTable(name, records, maxRows));
      for (const r of records.slice(0, maxRows)) {
        for (const [k, v] of Object.entries(r)) if (Array.isArray(v)) visit(v, name ? `${name}.${k}` : k, depth + 1);
      }
    } else if (isRecord(value)) {
      const children = Object.values(value);
      // A map of records, such as { "123": { "email": … }, "456": { … } }.
      if (children.length > 1 && children.every(isRecord)) tables.push(recordsToTable(name, children, maxRows));
      else for (const [k, v] of Object.entries(value)) visit(v, name ? `${name}.${k}` : k, depth + 1);
    }
  };
  visit(data, '', 0);
  return mergeTables(tables, maxRows);
}

/** Joins tables with the same name, such as the "orders" list inside each customer. */
function mergeTables(tables, maxRows) {
  const byName = new Map();
  for (const t of tables) {
    const existing = byName.get(t.name);
    if (!existing) {
      byName.set(t.name, t);
      continue;
    }
    const columns = [...new Set([...existing.columns, ...t.columns])];
    const reorder = (table) => {
      const index = columns.map((c) => table.columns.indexOf(c));
      return table.rows.map((r) => index.map((i) => (i < 0 ? null : r[i])));
    };
    existing.rows = [...reorder(existing), ...reorder(t)].slice(0, maxRows);
    existing.columns = columns;
    existing.total += t.total;
  }
  return [...byName.values()];
}

const NAME = String.raw`((?:["\x60\[]?[\w$ ]+["\x60\]]?\.)?["\x60\[]?[\w$]+["\x60\]]?)`;
const bare = (name) => name.split('.').at(-1).replace(/["`[\]]/g, '').trim();

const MYSQL = /`|\bENGINE\s*=|(MySQL|MariaDB) dump/i;

/** Reads the VALUES part of an INSERT, starting just after the keyword. */
function parseValues(sql, start, mysql, onRow) {
  let i = start;
  let row = null;
  let cell = '';
  let wasQuoted = false;
  const endCell = () => {
    row.push(!wasQuoted && /^\s*null\s*$/i.test(cell) ? null : wasQuoted ? cell : cell.trim());
    cell = '';
    wasQuoted = false;
  };
  for (; i < sql.length; i++) {
    const c = sql[i];
    if (c === "'") {
      wasQuoted = true;
      cell = '';
      for (i++; i < sql.length; i++) {
        // MySQL writes a quote as \'. Elsewhere a backslash is plain text, so 'C:\' is a complete value.
        const endsValue = !mysql && sql[i + 1] === "'" && /^\s*[,)]/.test(sql.slice(i + 2, i + 20));
        if (sql[i] === '\\' && i + 1 < sql.length && !endsValue) cell += sql[++i];
        else if (sql[i] !== "'") cell += sql[i];
        else if (sql[i + 1] === "'") cell += sql[++i];
        else break;
      }
    } else if (row === null) {
      if (c === '(') row = [];
      else if (c === ';') break;
      else if (!/[\s,]/.test(c)) break;
    } else if (c === ',') endCell();
    else if (c === ')') {
      endCell();
      onRow(row);
      row = null;
    } else if (!wasQuoted) cell += c;
  }
  return i;
}

function readSql(buffer, { maxRows }) {
  const sql = decode(buffer);
  const mysql = MYSQL.test(sql);
  const tables = new Map();
  const schema = new Map();
  const add = (name, columns, row) => {
    if (!tables.has(name)) tables.set(name, { name, columns, rows: [], total: 0 });
    const t = tables.get(name);
    t.total += 1;
    if (t.rows.length < maxRows) t.rows.push(row);
    while (t.columns.length < row.length) t.columns.push(`column ${t.columns.length + 1}`);
  };

  for (const m of sql.matchAll(new RegExp(String.raw`CREATE TABLE (?:IF NOT EXISTS )?${NAME}\s*\(([\s\S]*?)\n?\)\s*[^,()\n]*;`, 'gi'))) {
    const columns = m[2]
      .split(/,\s*\n|\n/)
      .map((l) => l.trim().match(/^["`[]?([\w$]+)/)?.[1])
      .filter((c) => c && !/^(primary|unique|key|constraint|foreign|check|index)$/i.test(c));
    schema.set(bare(m[1]), columns);
  }

  const insert = new RegExp(String.raw`(?:INSERT(?:\s+OR\s+\w+)?(?:\s+(?:LOW_PRIORITY|DELAYED|HIGH_PRIORITY))?(?:\s+IGNORE)?|REPLACE(?:\s+(?:LOW_PRIORITY|DELAYED))?)\s+INTO\s+${NAME}\s*(?:\(([^)]*)\))?\s*VALUES`, 'gi');
  for (let m; (m = insert.exec(sql)); ) {
    const name = bare(m[1]);
    const columns = m[2] ? m[2].split(',').map(bare) : [...(schema.get(name) ?? [])];
    insert.lastIndex = parseValues(sql, insert.lastIndex, mysql, (row) => add(name, columns, row));
  }

  // PostgreSQL dumps: COPY table (a, b) FROM stdin; followed by tab-separated rows and "\."
  for (const m of sql.matchAll(new RegExp(String.raw`COPY ${NAME}\s*\(([^)]*)\) FROM stdin;\r?\n([\s\S]*?)\n?\\\.`, 'gi'))) {
    const columns = m[2].split(',').map(bare);
    for (const line of m[3].split(/\r?\n/)) {
      if (line) add(bare(m[1]), columns, line.split('\t').map((v) => (v === '\\N' ? null : v)));
    }
  }
  return [...tables.values()];
}

module.exports = { readCsv, readJson, readSql, withHeader };
