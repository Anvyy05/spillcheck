import initSqlJs from 'sql.js/dist/sql-wasm-browser.js';
import { check, useSqlite } from './engine.js';

// Loaded straight away, so the page keeps working if you go offline before choosing a file.
const ready = fetch('sql-wasm.wasm')
  .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
  .then((wasmBinary) => initSqlJs({ wasmBinary }))
  .then(useSqlite)
  .catch(() => {}); // Other file types still work. SQLite files say the reader did not load.

self.onmessage = async ({ data: { id, file } }) => {
  await ready;
  let result;
  try {
    result = check(file.name, new Uint8Array(await file.arrayBuffer()));
  } catch (error) {
    result = { status: 'unreadable', reason: `could not be read (${error.message})` };
  }
  self.postMessage({ id, result });
};
