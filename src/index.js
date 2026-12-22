'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { detectTable } = require('./detect');
const { isCandidate, isSqlite, readData } = require('./files');
const { Git } = require('./git');

const IGNORE_FILE = '.spillcheckignore';
const DEFAULTS = { history: true, maxRows: 10000, maxFileMb: 100 };

function globToRegExp(glob) {
  const pattern = glob.replace(/^\//, '').replace(/\/$/, '/**');
  const body = pattern.replace(/\*\*\/|\*\*|\*|\?|[.+^${}()|[\]\\]/g, (m) =>
    ({ '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' })[m] ?? `\\${m}`,
  );
  // Like .gitignore, a pattern without a slash matches at any depth.
  return new RegExp(`^${glob.replace(/\/$/, '').includes('/') ? '' : '(?:.*/)?'}${body}$`);
}

function loadIgnore(root) {
  let text = '';
  try {
    text = fs.readFileSync(path.join(root, IGNORE_FILE), 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const patterns = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map(globToRegExp);
  return (file) => patterns.some((p) => p.test(file));
}

function walk(root) {
  return fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.relative(root, path.join(e.parentPath, e.name)).split(path.sep).join('/'))
    .filter((f) => !/(^|\/)(node_modules|\.git)\//.test(f));
}

/** Reads only the first bytes, to spot SQLite files whatever they are called. */
function startsLikeSqlite(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const head = Buffer.alloc(100);
    return fs.readSync(fd, head, 0, 100, 0) === 100 && isSqlite(head);
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Scans a folder or Git repository. Results describe where personal data is, and never contain the data itself.
 */
function scan(target, options = {}) {
  const settings = { ...DEFAULTS, ...options };
  const maxBytes = settings.maxFileMb * 1024 * 1024;
  const start = path.resolve(target);
  if (!fs.statSync(start).isDirectory()) throw new Error(`${target} is not a folder.`);

  const git = Git.open(start);
  const root = git ? git.cwd : start;
  const ignored = loadIgnore(root);
  const report = { root, git: git !== null, filesChecked: 0, ignored: 0, historyChecked: false, files: [], notChecked: [] };
  const current = new Set();

  const inspect = (file, buffer, where) => {
    const result = readData(file, buffer, settings);
    if (!result) return;
    if (result.skipped) {
      report.notChecked.push({ path: file, ...where, reason: result.skipped });
      return;
    }
    report.filesChecked += 1;
    const findings = result.finding ? [result.finding] : result.tables.flatMap(detectTable);
    if (findings.length) {
      report.files.push({ path: file, ...where, rows: result.tables?.reduce((n, t) => n + t.total, 0) ?? null, findings });
    }
    for (const t of result.tables ?? []) {
      if (t.total > t.rows.length) {
        report.notChecked.push({ path: file, ...where, reason: `only the first ${t.rows.length} of ${t.total} rows${t.name ? ` in ${t.name}` : ''} were checked` });
      }
    }
  };

  for (const file of git ? git.workingFiles() : walk(root)) {
    const full = path.join(root, file);
    const stat = fs.lstatSync(full, { throwIfNoEntry: false });
    if (!stat?.isFile()) continue;
    if (!isCandidate(file) && !startsLikeSqlite(full)) continue;
    if (ignored(file)) {
      report.ignored += 1;
      continue;
    }
    if (stat.size > maxBytes) {
      report.notChecked.push({ path: file, in: 'files', reason: `larger than ${settings.maxFileMb} MB` });
      continue;
    }
    const buffer = fs.readFileSync(full);
    // On Windows, Git may store text with different line endings from the file on disk.
    const versions = buffer.includes(0) ? [buffer] : [buffer, Buffer.from(buffer.toString('latin1').replaceAll('\r\n', '\n'), 'latin1')];
    for (const v of versions) current.add(Git.blobId(v)).add(Git.blobId(v, 64));
    inspect(file, buffer, { in: 'files' });
  }

  if (git && settings.history) {
    for (const blob of git.historyBlobs(isCandidate)) {
      if (current.has(blob.oid)) continue;
      if (ignored(blob.path)) {
        report.ignored += 1;
        continue;
      }
      if (blob.size > maxBytes) {
        report.notChecked.push({ path: blob.path, in: 'history', reason: `larger than ${settings.maxFileMb} MB` });
        continue;
      }
      const before = report.files.length;
      inspect(blob.path, git.readBlob(blob.oid), { in: 'history', blob: blob.oid });
      if (report.files.length > before) report.files.at(-1).commit = git.commitFor(blob.oid);
    }
    report.historyChecked = true;
    if (git.isShallow()) {
      report.notChecked.push({ path: '(older commits)', in: 'history', reason: 'this is a shallow clone; run "git fetch --unshallow" to check them' });
    }
  }
  return report;
}

module.exports = { scan };
