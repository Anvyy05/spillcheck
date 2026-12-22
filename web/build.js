'use strict';

const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');

const here = (...p) => path.join(__dirname, ...p);

/** Lets the browser run the same code as the command line tool, by replacing the few Node.js parts it uses. */
const useShims = {
  name: 'shims',
  setup(build) {
    build.onResolve({ filter: /^node:(net|path|zlib)$/ }, (a) => ({ path: here('src/shims', `${a.path.slice(5)}.js`) }));
    build.onResolve({ filter: /^\.\/readers\/sqlite$/ }, () => ({ path: here('src/sqlite.js') }));
  },
};
const options = { bundle: true, plugins: [useShims], inject: [here('src/shims/buffer.js')], logLevel: 'warning' };

/** Builds the website into a folder. */
async function buildSite(out = here('dist')) {
  fs.mkdirSync(out, { recursive: true });
  await esbuild.build({ ...options, entryPoints: [here('src/worker.js')], outfile: path.join(out, 'worker.js'), minify: true, target: 'es2022' });
  for (const f of ['index.html', 'style.css', 'app.js', 'icon.svg']) fs.copyFileSync(here(f), path.join(out, f));
  fs.copyFileSync(require.resolve('sql.js/dist/sql-wasm-browser.wasm'), path.join(out, 'sql-wasm.wasm'));

  // The site includes code from these packages, and their licences ask for this notice.
  const notices = ['sql.js', 'fflate', 'buffer', 'base64-js', 'ieee754'].map((name) => {
    const dir = path.join(__dirname, '../node_modules', name);
    const file = fs.readdirSync(dir).find((f) => /^licen[cs]e/i.test(f));
    return `${name}\n\n${fs.readFileSync(path.join(dir, file), 'utf8').trim()}\n`;
  });
  fs.writeFileSync(path.join(out, 'licences.txt'), notices.join('\n---\n\n'));
}

/** Builds only the checking code, for tests. */
const buildEngine = (outfile) => esbuild.build({ ...options, entryPoints: [here('src/engine.js')], outfile, format: 'cjs', platform: 'browser' });

module.exports = { buildEngine, buildSite };
if (require.main === module) buildSite();
