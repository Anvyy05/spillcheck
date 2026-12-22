'use strict';

const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');

class Git {
  constructor(cwd) {
    this.cwd = cwd;
  }

  /** Finds the repository containing dir, or returns null. */
  static open(dir) {
    const probe = new Git(dir);
    const result = probe.#spawn(['rev-parse', '--show-toplevel']);
    if (result.error?.code === 'ENOENT') throw new Error('Git is not installed or not on your PATH.');
    if (result.status === 0) return new Git(result.stdout.toString('utf8').replace(/\r?\n$/, ''));
    const message = result.stderr.toString('utf8');
    if (/not a git repository/i.test(message)) return null;
    throw new Error(message.trim());
  }

  #spawn(args, input) {
    return spawnSync('git', ['-c', 'core.fsmonitor=false', ...args], {
      cwd: this.cwd,
      input,
      maxBuffer: 1024 ** 3,
      env: { ...process.env, LC_ALL: 'C', GIT_NO_REPLACE_OBJECTS: '1' },
    });
  }

  #run(args, input) {
    const result = this.#spawn(args, input);
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`git ${args[0]} failed: ${result.stderr.toString('utf8').trim()}`);
    return result.stdout;
  }

  #text(args, input) {
    return this.#run(args, input).toString('utf8');
  }

  /** Files Git tracks, plus new files it does not ignore. */
  workingFiles() {
    return [...new Set(this.#text(['ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0').filter(Boolean))];
  }

  isShallow() {
    return this.#text(['rev-parse', '--is-shallow-repository']).trim() === 'true';
  }

  /** Every blob reachable from any branch, tag or stash, with one path it was stored under. */
  historyBlobs(accept) {
    const paths = new Map();
    for (const line of this.#text(['-c', 'core.quotePath=false', 'rev-list', '--objects', '--all']).split('\n')) {
      const space = line.indexOf(' ');
      if (space > 0 && accept(line.slice(space + 1))) paths.set(line.slice(0, space), line.slice(space + 1));
    }
    if (!paths.size) return [];
    return this.#text(['cat-file', '--batch-check=%(objectname) %(objecttype) %(objectsize)'], `${[...paths.keys()].join('\n')}\n`)
      .split('\n')
      .map((line) => line.split(' '))
      .filter(([, type]) => type === 'blob')
      .map(([oid, , size]) => ({ oid, path: paths.get(oid), size: Number(size) }));
  }

  readBlob(oid) {
    return this.#run(['cat-file', 'blob', oid]);
  }

  /** The most recent commit that added or removed this exact file content. */
  commitFor(oid) {
    return this.#text(['log', '--all', '-n', '1', '--format=%h', `--find-object=${oid}`]).trim() || null;
  }

  static blobId(buffer, oidLength = 40) {
    return crypto
      .createHash(oidLength === 64 ? 'sha256' : 'sha1')
      .update(`blob ${buffer.length}\0`)
      .update(buffer)
      .digest('hex');
  }
}

module.exports = { Git };
