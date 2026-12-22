'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { main } = require('../src/cli');
const { scan } = require('../src');
const { EMAIL, repo, sqliteBytes, tempDir } = require('./helpers');

const CSV = `email\n${EMAIL}\n`;

function run(...args) {
  let out = '';
  let err = '';
  const code = main(args, { stdout: { write: (s) => (out += s) }, stderr: { write: (s) => (err += s) } });
  return { code, out, err };
}

test('finds a database that was committed and later deleted', (t) => {
  const r = repo(t);
  r.write('live.db', sqliteBytes(t, `CREATE TABLE users (email TEXT); INSERT INTO users VALUES ('${EMAIL}');`));
  r.commit();
  fs.rmSync(path.join(r.dir, 'live.db'));
  r.write('README.md', 'hi');
  r.commit();

  const report = scan(r.dir);
  assert.equal(report.files.length, 1);
  assert.equal(report.files[0].in, 'history');
  assert.ok(report.files[0].commit);
  assert.equal(report.files[0].findings[0].table, 'users');
  assert.equal(scan(r.dir, { history: false }).files.length, 0);
});

test('finds data on other branches, and lists unchanged files once', (t) => {
  const r = repo(t);
  r.write('now.csv', CSV);
  r.commit();
  r.git('checkout', '-qb', 'old');
  r.write('dir with space/branch.csv', `phone\n+97455123456\n`);
  r.commit();
  r.git('checkout', '-q', '-');
  const found = scan(r.dir).files.map((f) => `${f.in}:${f.path}`);
  assert.deepEqual(found, ['files:now.csv', 'history:dir with space/branch.csv']);
});

test('Windows line endings do not make a current file look like history', (t) => {
  const r = repo(t);
  r.write('a.csv', CSV);
  r.commit();
  r.write('a.csv', CSV.replaceAll('\n', '\r\n'));
  assert.deepEqual(scan(r.dir).files.map((f) => f.in), ['files']);
});

test('checks new files, but not files Git ignores', (t) => {
  const r = repo(t);
  r.write('.gitignore', 'private/\n');
  r.write('private/a.csv', CSV);
  r.write('new.csv', CSV);
  assert.deepEqual(scan(r.dir).files.map((f) => f.path), ['new.csv']);
});

test('scanning a subfolder covers the whole repository', (t) => {
  const r = repo(t);
  r.write('a.csv', CSV);
  r.write('sub/readme.txt', '');
  assert.equal(scan(path.join(r.dir, 'sub')).files[0].path, 'a.csv');
});

test('a repository with no commits and a plain folder both work', (t) => {
  assert.equal(scan(repo(t).dir).files.length, 0);
  const dir = tempDir(t);
  fs.writeFileSync(path.join(dir, 'a.csv'), CSV);
  const report = scan(dir);
  assert.equal(report.git, false);
  assert.equal(report.files.length, 1);
});

test('.spillcheckignore patterns', (t) => {
  const r = repo(t);
  r.write('.spillcheckignore', '# fixtures\ntest/\n*.jsonl\n/top.csv\n');
  for (const f of ['test/a.csv', 'src/test/b.csv', 'top.csv', 'sub/top.csv']) r.write(f, CSV);
  r.write('deep/x.jsonl', `{"email":"${EMAIL}"}\n{}\n`);
  const report = scan(r.dir);
  assert.deepEqual(report.files.map((f) => f.path).sort(), ['sub/top.csv']);
  assert.equal(report.ignored, 4);
});

test('exit codes, and personal data never appears in the output', (t) => {
  const r = repo(t);
  assert.equal(run(r.dir).code, 0);
  r.write('a.csv', `first_name\nAmina\n`);
  assert.equal(run(r.dir).code, 1);
  assert.equal(run(r.dir, '--fail-on', 'high').code, 0);
  r.write('b.csv', CSV);
  assert.equal(run(r.dir, '--fail-on', 'high').code, 1);
  assert.equal(run(r.dir, '--fail-on', 'never').code, 0);
  for (const out of [run(r.dir).out, run(r.dir, '--json').out]) {
    assert.ok(!out.includes(EMAIL) && !out.includes('Amina'));
  }
});

test('mistakes give a clear message and exit code 2', () => {
  assert.equal(run('--nope').code, 2);
  assert.equal(run('--max-rows', '0').code, 2);
  assert.match(run('/no/such/folder').err, /no such file/i);
});

test('column names cannot send control codes to the terminal', (t) => {
  const r = repo(t);
  r.write('a.csv', `\u001b[2J\u202Email,n\n${EMAIL},1\n`);
  const { out } = run(r.dir);
  assert.ok(!out.includes('\u001b') && !out.includes('\u202e'));
});
