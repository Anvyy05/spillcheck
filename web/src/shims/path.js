'use strict';

module.exports = { posix: { basename: (p) => p.split('/').at(-1) } };
