'use strict';

const { Inflate, Gunzip } = require('fflate');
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

/** Unpacks a gzip file in steps, stopping when it would grow past maxOutputLength. */
function gunzipSync(data, { maxOutputLength }) {
  const parts = [];
  let size = 0;
  const gunzip = new Gunzip((chunk) => {
    size += chunk.length;
    if (size > maxOutputLength) throw new Error('too large when unpacked');
    parts.push(chunk);
  });
  const STEP = 65536;
  for (let i = 0; i < data.length; i += STEP) gunzip.push(data.subarray(i, i + STEP), i + STEP >= data.length);
  return Buffer.concat(parts);
}

module.exports = { inflateRawSync, gunzipSync };
