'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readData } = require('../src/files');
const { EMAIL, sqliteBytes, zip } = require('./helpers');

const read = (name, data, maxRows = 100) => readData(name, Buffer.from(data), { maxRows });

test('CSV: quotes, line breaks in cells, semicolons and byte order marks', () => {
  const [t] = read('a.csv', '\uFEFFname;note\r\n"Noor; A";"said ""hi""\nthere"\r\n').tables;
  assert.deepEqual(t.columns, ['name', 'note']);
  assert.deepEqual(t.rows, [['Noor; A', 'said "hi"\nthere']]);
});

test('CSV: UTF-16 big-endian files are decoded', () => {
  const littleEndian = Buffer.from(`\uFEFFname,email\nNoor,${EMAIL}\n`, 'utf16le');
  const bigEndian = Buffer.alloc(littleEndian.length);
  for (let i = 0; i < littleEndian.length; i += 2) {
    bigEndian[i] = littleEndian[i + 1];
    bigEndian[i + 1] = littleEndian[i];
  }
  const [t] = readData('a.csv', bigEndian, { maxRows: 100 }).tables;
  assert.deepEqual(t.columns, ['name', 'email']);
  assert.deepEqual(t.rows, [['Noor', EMAIL]]);
});

test('CSV: a file without a header keeps its first row', () => {
  const [t] = read('a.csv', `1,${EMAIL}\n2,b@fictional-people.dev\n`).tables;
  assert.deepEqual(t.columns, ['column 1', 'column 2']);
  assert.equal(t.rows.length, 2);
});

test('CSV: reports the true row count when the limit is reached', () => {
  const [t] = read('a.csv', `n\n${'1\n'.repeat(50)}`, 10).tables;
  assert.equal(t.rows.length, 10);
  assert.equal(t.total, 50);
});

test('JSON: lists, nested records, maps of records and JSON Lines', () => {
  assert.deepEqual(read('a.json', JSON.stringify([{ user: { email: EMAIL } }])).tables[0].columns, ['user.email']);
  const nested = read('a.json', JSON.stringify([{ orders: [{ phone: '1' }] }, { orders: [{ phone: '2' }] }])).tables;
  assert.equal(nested.find((t) => t.name === 'orders').rows.length, 2);
  assert.equal(read('a.json', JSON.stringify({ u1: { email: 'a' }, u2: { email: 'b' } })).tables[0].rows.length, 2);
  assert.equal(read('a.jsonl', '{"a":1}\n{"a":2}\n').tables[0].rows.length, 2);
});

test('SQL: INSERT with escaped quotes, and column names taken from CREATE TABLE', () => {
  const sql = `CREATE TABLE \`people\` (\n  \`id\` int,\n  \`email\` varchar(99),\n  PRIMARY KEY (\`id\`)\n) ENGINE=InnoDB;
INSERT INTO \`people\` VALUES (1,'O''Neil, (A); x'),(2,NULL);\nINSERT INTO public.other (id, phone) VALUES (3, '55');`;
  const [people, other] = read('dump.sql', sql).tables;
  assert.deepEqual(people.columns, ['id', 'email']);
  assert.deepEqual(people.rows, [['1', "O'Neil, (A); x"], ['2', null]]);
  assert.deepEqual(other.rows, [['3', '55']]);
});

test('SQL: other ways to write INSERT are not silently skipped', () => {
  for (const start of ['INSERT IGNORE INTO', 'INSERT OR REPLACE INTO', 'INSERT LOW_PRIORITY IGNORE INTO', 'REPLACE INTO', 'insert  into']) {
    const [t] = read('dump.sql', `${start} users (id, email) VALUES (1, '${EMAIL}');`).tables;
    assert.deepEqual(t, { name: 'users', columns: ['id', 'email'], rows: [['1', EMAIL]], total: 1 }, start);
  }
});

test('SQL: a backslash at the end of a value does not hide what follows', () => {
  const [plain] = read('dump.sql', `INSERT INTO files (path, email) VALUES ('C:\\', '${EMAIL}'), ('it\\'s', '${EMAIL}');`).tables;
  assert.deepEqual(plain.rows, [['C:\\', EMAIL], ["it's", EMAIL]]);
  const [mysql] = read('dump.sql', `INSERT INTO \`notes\` (note, email) VALUES ('say \\', ok', '${EMAIL}');`).tables;
  assert.deepEqual(mysql.rows, [["say ', ok", EMAIL]]);
});

test('SQL: PostgreSQL COPY blocks', () => {
  const [t] = read('dump.sql', `COPY public.users (id, email) FROM stdin;\n1\t${EMAIL}\n2\t\\N\n\\.\n`).tables;
  assert.deepEqual(t.rows, [['1', EMAIL], ['2', null]]);
});

test('SQLite: normal and write-ahead-log files, under any file name', (t) => {
  const sql = `CREATE TABLE "odd ""name" (email TEXT); INSERT INTO "odd ""name" VALUES ('${EMAIL}');`;
  for (const wal of [false, true]) {
    const [table] = readData('data.bin', sqliteBytes(t, sql, { wal }), { maxRows: 10 }).tables;
    assert.equal(table.name, 'odd "name');
    assert.deepEqual(table.rows, [[EMAIL]]);
  }
});

test('Excel: shared strings, inline strings, gaps and escaped text', () => {
  const book = zip({
    'xl/workbook.xml': '<workbook><sheets><sheet name="R&amp;D" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>Email</t></si><si><r><t>Na</t></r><r><t>me</t></r></si></sst>',
    'xl/worksheets/sheet1.xml': `<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>${EMAIL}</t></is></c><c r="B2"/><c r="C2" t="str"><v>A &lt; B</v></c></row></sheetData>`,
  });
  const [t] = readData('a.xlsx', book, { maxRows: 10 }).tables;
  assert.equal(t.name, 'R&D');
  assert.deepEqual(t.columns, ['Email', 'column 2', 'Name']);
  assert.deepEqual(t.rows, [[EMAIL, undefined, 'A < B']]);
});

test('files that cannot be read are reported, not silently passed', () => {
  assert.match(read('a.db', 'encrypted or something else').skipped, /encrypted/);
  assert.match(read('a.xlsx', 'nope').skipped, /could not be read/);
  assert.match(read('a.json', '{oops').skipped, /could not be read/);
  assert.match(read('a.parquet', 'x').skipped, /not supported/);
  assert.match(read('users.sql.gz', 'x').skipped, /not supported/);
});

test('settings and key files: real values are flagged, templates are not', () => {
  assert.equal(read('.env', 'API_KEY=abcdef123456').finding.kind, 'env-file');
  assert.equal(read('.env', 'API_KEY=\nPORT=3000'), null);
  assert.equal(read('.env.example', 'API_KEY=abcdef123456'), null);
  assert.equal(read('server.pem', '-----BEGIN CERTIFICATE-----'), null);
  assert.equal(read('server.pem', ['-----BEGIN', 'PRIVATE KEY-----'].join(' ')).finding.kind, 'private-key');
});

test('CSV.GZ: a gzipped CSV reads like the plain file, and a huge one is not checked', () => {
  const zlib = require('node:zlib');
  const { isCandidate } = require('../src/files');
  const csv = `name,email\nNoor,${EMAIL}\n`;
  assert.equal(isCandidate('exports/customers.csv.gz'), true);
  assert.deepEqual(readData('customers.csv.gz', zlib.gzipSync(csv), { maxRows: 100 }), read('customers.csv', csv));
  assert.match(readData('customers.csv.gz', zlib.gzipSync(Buffer.alloc(201 * 1024 * 1024, 97)), { maxRows: 100 }).skipped, /could not be read/);
  assert.match(read('customers.csv.gz', 'not gzip').skipped, /could not be read/);
  assert.match(read('customers.csv.zip', 'x').skipped, /not supported/);
});
