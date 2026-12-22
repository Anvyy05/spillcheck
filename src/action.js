'use strict';

require('./quiet');
const { main } = require('./cli');

const input = (name, fallback) => process.env[`INPUT_${name.toUpperCase()}`]?.trim() || fallback;
const args = ['--fail-on', input('fail-on', 'medium')];
if (input('history', 'true') === 'false') args.push('--no-history');
process.exitCode = main([...args, '--', input('path', '.')]);
