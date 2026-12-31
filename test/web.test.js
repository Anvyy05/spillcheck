'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
const zlib = require('node:zlib');
const initSqlJs = require('sql.js');
const { detectTable } = require('../src/detect');
const { readData } = require('../src/files');
const { buildEngine } = require('../web/build');
const { EMAIL, sqliteBytes, tempDir, zip } = require('./helpers');

let engine;
before(async (t) => {
  const file = path.join(tempDir(t), 'engine.js');
  await buildEngine(file);
  engine = require(file);
  engine.useSqlite(await initSqlJs());
});

/** The website must report exactly what the command line tool reports. */
function same(name, data) {
  const buffer = Buffer.from(data);
  const web = engine.check(name, new Uint8Array(buffer));
  const cli = readData(name, buffer, { maxRows: 10000 }).tables;
  assert.equal(web.status, 'checked');
  assert.deepEqual(web.tables.map((t) => [t.name, t.total, t.columns.map((c) => c.name)]), cli.map((t) => [t.name, t.total, t.columns]));
  const findings = web.tables.flatMap((t) => t.columns.filter((c) => c.finding).map((c) => ({ table: t.name, column: c.name, ...c.finding })));
  assert.deepEqual(findings, cli.flatMap(detectTable));
  assert.ok(findings.length > 0);
  assert.ok(!JSON.stringify(web).includes(EMAIL), 'values must not leave the checker');
}

test('website: CSV, JSON and SQL match the command line tool', () => {
  same('a.csv', `email,last_ip,price\n${EMAIL},8.8.8.8,3\n${EMAIL},2606:4700::1111,4\n${EMAIL},999.1.1.1,4\n`);
  same('a.json', JSON.stringify([{ user: { email: EMAIL } }]));
  same('a.sql', `INSERT INTO users (id, email) VALUES (1, '${EMAIL}');`);
});

test('website: SQLite matches the command line tool', (t) => {
  const sql = `CREATE TABLE "odd ""name" (id INTEGER PRIMARY KEY, email TEXT, big INTEGER); INSERT INTO "odd ""name" VALUES (1, '${EMAIL}', 9007199254740993); CREATE TABLE empty (a);`;
  for (const wal of [false, true]) same('a.db', sqliteBytes(t, sql, { wal }));
});

test('website: Excel matches the command line tool', () => {
  same('a.xlsx', zip({
    'xl/workbook.xml': '<workbook><sheets><sheet name="People" r:id="r1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': `<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Email</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>${EMAIL}</t></is></c></row></sheetData>`,
  }));
});

test('website: unpacks compressed parts, and stops ones that are too large', () => {
  const { inflateRawSync } = require('../web/src/shims/zlib');
  const text = Buffer.from('column,'.repeat(50000));
  const packed = zlib.deflateRawSync(text);
  assert.ok(text.equals(inflateRawSync(packed, { maxOutputLength: 1e6 })));
  assert.throws(() => inflateRawSync(packed, { maxOutputLength: 1000 }), /too large/);
});

test('website: files it cannot check are never called clean', () => {
  assert.equal(engine.check('a.parquet', new Uint8Array(9)).status, 'unreadable');
  assert.equal(engine.check('photo.png', new Uint8Array(9)).status, 'nothing');
  assert.equal(engine.check('.env', new TextEncoder().encode('API_KEY=abcdef123456')).status, 'secret');
});

test('website: unpacks gzip files, and stops ones that are too large', () => {
  const { gunzipSync } = require('../web/src/shims/zlib');
  const text = Buffer.from('column,'.repeat(50000));
  const packed = zlib.gzipSync(text);
  assert.ok(text.equals(gunzipSync(packed, { maxOutputLength: 1e6 })));
  assert.throws(() => gunzipSync(packed, { maxOutputLength: 1000 }), /too large/);
});

function lowCompressibilityCsv() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let seed = 123456789;
  let csv = 'name,value\n';
  while (csv.length < 160000) {
    let value = '';
    for (let i = 0; i < 40; i++) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      value += chars[(seed >>> 0) % chars.length];
    }
    csv += `row,${value}\n`;
  }
  return Buffer.from(csv);
}

test('website: unpacks a full gzip file larger than 64 KB', () => {
  const { gunzipSync } = require('../web/src/shims/zlib');
  const text = lowCompressibilityCsv();
  const packed = zlib.gzipSync(text, { level: 1 });
  assert.ok(packed.length > 65536);
  assert.ok(text.equals(gunzipSync(new Uint8Array(packed), { maxOutputLength: 1e6 })));
});

test('website: rejects a gzip file cut off after the first 64 KB', () => {
  const { gunzipSync } = require('../web/src/shims/zlib');
  // At this compression level, fflate returns partial output from the truncated file.
  const packed = zlib.gzipSync(lowCompressibilityCsv(), { level: 1 });
  assert.ok(packed.length > 65536);
  assert.throws(() => gunzipSync(packed.subarray(0, 65536), { maxOutputLength: 1e6 }), /unexpected end of file/);
});
