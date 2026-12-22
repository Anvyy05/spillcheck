'use strict';

const { Inflate } = require('fflate');
const { Buffer } = require('buffer/');

/** Unpacks in steps, so a "zip bomb" is stopped before it fills memory. */
function inflateRawSync(data, { maxOutputLength }) {
  const parts = [];
  let size = 0;
  const inflate = new Inflate((chunk) => {
    size += chunk.length;
    if (size > maxOutputLength) throw new Error('too large when unpacked');
    parts.push(chunk);
  });
  const STEP = 65536;
  for (let i = 0; i < data.length; i += STEP) inflate.push(data.subarray(i, i + STEP), i + STEP >= data.length);
  return Buffer.concat(parts);
}

module.exports = { inflateRawSync };
