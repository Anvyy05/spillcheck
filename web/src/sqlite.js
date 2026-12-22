'use strict';

let SQL = null;

const quote = (name) => `"${name.replaceAll('"', '""')}"`;

/** Same result as src/readers/sqlite.js, using SQLite compiled for the browser. The file stays in memory. */
function readSqlite(buffer, { maxRows }) {
  if (!SQL) throw new Error('the SQLite reader did not load');
  const copy = new Uint8Array(buffer);
  // See src/readers/sqlite.js: a write-ahead-log file needs the plain setting to open without its log.
  if (copy[18] === 2) copy[18] = copy[19] = 1;
  const db = new SQL.Database(copy);
  const all = (sql) => db.exec(sql)[0]?.values ?? [];
  try {
    db.run('PRAGMA trusted_schema = OFF');
    return all("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND sql NOT LIKE 'CREATE VIRTUAL%'").map(([name]) => {
      const columns = all(`PRAGMA table_info(${quote(name)})`).map((c) => c[1]);
      const list = columns.map((c) => `CAST(${quote(c)} AS TEXT)`).join(', ');
      const [[total]] = all(`SELECT COUNT(*) FROM ${quote(name)}`);
      return { name, columns, rows: all(`SELECT ${list} FROM ${quote(name)} LIMIT ${Number(maxRows)}`), total };
    });
  } finally {
    db.close();
  }
}

module.exports = { readSqlite, useSqlite: (sql) => (SQL = sql) };
