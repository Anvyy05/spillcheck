'use strict';

const { Buffer } = require('buffer/');
const { detectColumn } = require('../../src/detect');
const { readData } = require('../../src/files');
const { useSqlite } = require('./sqlite');

/** Checks one file. Like the command line tool, the result never contains the data itself. */
function check(name, bytes, { maxRows = 10000 } = {}) {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const result = readData(name, buffer, { maxRows });
  if (!result) return { status: 'nothing' };
  if (result.skipped) return { status: 'unreadable', reason: result.skipped };
  if (result.finding) return { status: 'secret', finding: result.finding };
  return {
    status: 'checked',
    tables: result.tables.map((t) => ({
      name: t.name,
      total: t.total,
      checked: t.rows.length,
      columns: t.columns.map((c, i) => ({ name: c, finding: detectColumn(c, t.rows.map((r) => r[i])) })),
    })),
  };
}

module.exports = { check, useSqlite };
