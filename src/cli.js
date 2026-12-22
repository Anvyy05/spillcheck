'use strict';

const { parseArgs, styleText } = require('node:util');
const { version } = require('../package.json');
const { scan } = require('./index');

const HELP = `spillcheck ${version}
Finds personal data inside databases, spreadsheets and exports in a Git repository.

Usage: spillcheck [folder] [options]

  --no-history         Check current files only, not past commits
  --fail-on <level>    medium (default), high or never
  --json               Print the results as JSON
  --max-file-mb <n>    Skip files larger than this (default 100)
  --max-rows <n>       Rows to check in each table (default 10000)
  -h, --help           Show this help
  -v, --version        Show the version

List files to leave out in .spillcheckignore, using .gitignore-style patterns.
Exit codes: 0 nothing found, 1 personal data found, 2 the check could not run.`;

function positive(name, value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new Error(`--${name} must be a whole number above 0.`);
  return n;
}

/** File and column names come from the repository, so stop them from controlling the terminal. */
const safe = (s) => String(s).replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, '?');
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

function format(report, colour) {
  const paint = (style, s) => (colour ? styleText(style, s, { validateStream: false }) : s);
  const out = [];
  const section = (title, files) => {
    if (!files.length) return;
    out.push(paint('bold', title), '');
    for (const f of files) {
      const commit = f.commit ? ` (commit ${f.commit})` : '';
      out.push(`  ${paint('cyan', safe(f.path))}${commit}${f.rows === null ? '' : `, ${plural(f.rows, 'row')}`}`);
      for (const x of f.findings) {
        const where = x.column ? `${x.table ? `${safe(x.table)}.` : ''}${safe(x.column)}: ` : '';
        out.push(`    ${paint(x.severity === 'high' ? 'red' : 'yellow', x.severity.padEnd(6))} ${where}${x.label} (${x.matches.toLocaleString('en')})`);
      }
      out.push('');
    }
  };
  const now = report.files.filter((f) => f.in === 'files');
  const past = report.files.filter((f) => f.in === 'history');
  section('Personal data in your current files', now);
  section('Personal data still in your Git history', past);

  if (report.notChecked.length) {
    out.push(paint('bold', 'Not fully checked'), '');
    for (const f of report.notChecked.slice(0, 20)) out.push(`  ${safe(f.path)}${f.in === 'history' ? ' (history)' : ''}: ${safe(f.reason)}`);
    if (report.notChecked.length > 20) out.push(`  … and ${report.notChecked.length - 20} more. Use --json to see all.`);
    out.push('');
  }

  if (report.files.length) {
    out.push(paint('bold', 'What to do'), '');
    out.push('  If this repository is public, make it private now and treat the data as already copied.');
    if (now.length) out.push('  For current files: run "git rm --cached <file>", add the file to .gitignore and commit.');
    out.push('  Deleting a file does not remove it from past commits. To rewrite history, see:');
    out.push('  https://docs.github.com/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository');
    out.push('  Test data or a false alarm? Add the path to .spillcheckignore.', '');
  }

  const scope = report.historyChecked ? 'current files and Git history' : 'current files only';
  const summary = `Checked ${plural(report.filesChecked, 'data file')} in ${scope}${report.ignored ? `, ${report.ignored} ignored` : ''}.`;
  out.push(
    report.files.length
      ? paint('red', `Personal data found in ${plural(report.files.length, 'file')}. ${summary}`)
      : `${paint('green', 'No personal data found.')} ${summary} This is a helpful check, not a guarantee.`,
  );
  return out.join('\n');
}

function shouldFail(report, level) {
  return level !== 'never' && report.files.some((f) => f.findings.some((x) => level === 'medium' || x.severity === 'high'));
}

function main(argv, { stdout = process.stdout, stderr = process.stderr } = {}) {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        'no-history': { type: 'boolean' },
        'fail-on': { type: 'string', default: 'medium' },
        json: { type: 'boolean' },
        'max-file-mb': { type: 'string', default: '100' },
        'max-rows': { type: 'string', default: '10000' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
    });
    if (values.help) return stdout.write(`${HELP}\n`), 0;
    if (values.version) return stdout.write(`${version}\n`), 0;
    if (positionals.length > 1) throw new Error('Give one folder at a time.');
    if (!['medium', 'high', 'never'].includes(values['fail-on'])) throw new Error('--fail-on must be medium, high or never.');

    const report = scan(positionals[0] ?? '.', {
      history: !values['no-history'],
      maxFileMb: positive('max-file-mb', values['max-file-mb']),
      maxRows: positive('max-rows', values['max-rows']),
    });
    const colour = Boolean(stdout.isTTY) && !process.env.NO_COLOR;
    stdout.write(`${values.json ? JSON.stringify(report, null, 2) : format(report, colour)}\n`);
    return shouldFail(report, values['fail-on']) ? 1 : 0;
  } catch (error) {
    stderr.write(`spillcheck: ${safe(error.message)}\n`);
    return 2;
  }
}

module.exports = { main };
