'use strict';

const path = require('node:path');
const { readCsv, readJson, readSql } = require('./readers/text');
const { readSqlite } = require('./readers/sqlite');
const { readXlsx } = require('./readers/xlsx');
const zlib = require('node:zlib');

// Same cap as the XLSX reader, so a gzip bomb fails instead of filling memory.
const MAX_UNPACKED = 200 * 1024 * 1024;

const SQLITE_MAGIC = Buffer.from('SQLite format 3\0');
// Also matches copies such as "users.db.tmp", "users.db.bak" and "users.csv.old".
const EXTENSION = /\.(db3?|sqlite3?|csv|tsv|jsonl?|ndjson|sql|xlsx|xlsm)(\.(tmp|bak|backup|old|orig|copy|\d+))?$/i;
const UNSUPPORTED = /\.(mdb|accdb|parquet|xls|numbers|ods|dump|rdb|bson|pst|(db|sqlite3?|sql|jsonl?)\.(gz|zip|bz2|xz|7z|zst)|csv\.(zip|bz2|xz|7z|zst))$/i;
const GZIP_CSV = /\.csv\.gz$/i;
const SQLITE_SIDECAR = /\.(db3?|sqlite3?)-(wal|journal)$/i;
const NOT_DATA =
  /^(package(-lock)?|composer|tsconfig.*|jsconfig|deno|biome|turbo|nx|lerna|vercel|manifest|\.?eslintrc|\.?prettierrc|\.all-contributorsrc|npm-shrinkwrap)\.json$/i;

const isSqlite = (buffer) => buffer.length >= 100 && buffer.subarray(0, 16).equals(SQLITE_MAGIC);

/** Could this path hold data we should look at? Used to choose files from history without reading everything. */
function isCandidate(file) {
  const name = path.posix.basename(file);
  return !NOT_DATA.test(name) && (EXTENSION.test(name) || UNSUPPORTED.test(name) || GZIP_CSV.test(name) || SQLITE_SIDECAR.test(name) || secretFile(name) !== null);
}

function secretFile(name) {
  if (/^\.env(\..+)?$/i.test(name) && !/\.(example|sample|template|dist|defaults?)$/i.test(name)) return 'env';
  if (/^id_(rsa|dsa|ecdsa|ed25519)$|\.(pem|key|ppk)$/i.test(name)) return 'key';
  return null;
}

/**
 * Reads one file's bytes.
 * Returns { tables }, { finding } for a file that is itself a secret, { skipped: reason }, or null if it is not data.
 */
function readData(file, buffer, options) {
  const name = path.posix.basename(file);
  const secret = secretFile(name);
  if (secret === 'env') {
    const filled = buffer.toString('utf8').match(/^[ \t]*(?:export[ \t]+)?\w*(KEY|TOKEN|SECRET|PASSWORD|PASS|PWD|DSN|DATABASE_URL)\w*[ \t]*=[ \t]*["']?[^\s"'#]{6,}/gim);
    return filled
      ? { finding: { kind: 'env-file', label: 'settings that look like passwords or keys', severity: 'high', matches: filled.length } }
      : null;
  }
  if (secret === 'key') {
    return /-----BEGIN [A-Z ]*PRIVATE KEY|PuTTY-User-Key-File/.test(buffer.toString('latin1'))
      ? { finding: { kind: 'private-key', label: 'a private key', severity: 'high', matches: 1 } }
      : null;
  }

  const extension = name.match(EXTENSION)?.[1].toLowerCase();
  if (NOT_DATA.test(name)) return null;
  if (SQLITE_SIDECAR.test(name)) return buffer.length ? { skipped: 'SQLite log file; it can hold deleted or recent rows' } : null;
  if (UNSUPPORTED.test(name)) return { skipped: 'this file type is not supported yet' };
  if (GZIP_CSV.test(name)) {
    try {
      if (!buffer.length) return null;
      return { tables: readCsv(zlib.gunzipSync(buffer, { maxOutputLength: MAX_UNPACKED }), options) };
    } catch (error) {
      return { skipped: `could not be read (${error.message.split('\n')[0].slice(0, 80)})` };
    }
  }
  try {
    if (isSqlite(buffer)) return { tables: readSqlite(buffer, options) };
    if (!extension || !buffer.length) return null;
    if (/^(db3?|sqlite3?)$/.test(extension)) {
      // Thumbs.db and other formats share these extensions.
      return /^thumbs\.db$/i.test(name) ? null : { skipped: 'not a readable SQLite file; it may be encrypted or another format' };
    }
    if (/^xls[xm]$/.test(extension)) return { tables: readXlsx(buffer, options) };
    if (/^(csv|tsv)$/.test(extension)) return { tables: readCsv(buffer, options) };
    if (extension === 'sql') return { tables: readSql(buffer, options) };
    return { tables: readJson(buffer, options) };
  } catch (error) {
    return { skipped: `could not be read (${error.message.split('\n')[0].slice(0, 80)})` };
  }
}

module.exports = { isCandidate, readData, isSqlite };
