'use strict';

// Node prints a notice the first time its built-in SQLite is used. It means nothing to people running this tool.
const emitWarning = process.emitWarning;
process.emitWarning = function (warning, ...args) {
  if (!/SQLite is an experimental feature/.test(String(warning?.message ?? warning))) emitWarning.call(this, warning, ...args);
};
