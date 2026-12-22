#!/usr/bin/env node
'use strict';

require('../src/quiet');
process.exitCode = require('../src/cli').main(process.argv.slice(2));
