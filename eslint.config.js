'use strict';

const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['web/dist/'] },
  js.configs.recommended,
  { languageOptions: { sourceType: 'commonjs', globals: globals.node } },
  { files: ['web/app.js'], languageOptions: { sourceType: 'module', globals: globals.browser } },
  { files: ['web/src/worker.js', 'web/src/shims/buffer.js'], languageOptions: { sourceType: 'module', globals: globals.worker } },
];
