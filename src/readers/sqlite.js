'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const quote = (name) => `"${name.replaceAll('"', '""')}"`;

/** SQLite can only open files, so the bytes go to a private temporary folder that is always removed. */
function readSqlite(buffer, { maxRows }) {
  const { DatabaseSync } = require('node:sqlite');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spillcheck-'));
  const file = path.join(dir, 'copy.db');
  let db;
  try {
    // Bytes 18-19 say "write-ahead log". Without the log file, SQLite needs the plain setting to open it.
    const copy = Buffer.from(buffer);
    if (copy[18] === 2) copy[18] = copy[19] = 1;
    fs.writeFileSync(file, copy, { mode: 0o600 });
    db = new DatabaseSync(file, { readOnly: true });
    db.exec('PRAGMA trusted_schema = OFF');
    // Views and virtual tables are skipped because reading them can run code chosen by the file.
    const tables = db
      .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND sql NOT LIKE 'CREATE VIRTUAL%'")
      .all();
    return tables.map(({ name }) => {
      const columns = db.prepare(`PRAGMA table_info(${quote(name)})`).all().map((c) => c.name);
      const list = columns.map((c, i) => `CAST(${quote(c)} AS TEXT) AS c${i}`).join(', ');
      const total = db.prepare(`SELECT COUNT(*) AS n FROM ${quote(name)}`).get().n;
      const rows = db.prepare(`SELECT ${list} FROM ${quote(name)} LIMIT ?`).all(maxRows).map((r) => Object.values(r));
      return { name, columns, rows, total };
    });
  } finally {
    db?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { readSqlite };
