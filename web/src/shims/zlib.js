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

// CRC-32, as stored in each gzip member's trailer.
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/** Unpacks a gzip file in steps, stopping when it would grow past maxOutputLength. */
function gunzipSync(data, { maxOutputLength }) {
  const parts = [];
  let size = 0;
  let memberStart = 0;
  let memberSize = 0;
  let crc = -1;
  const incomplete = () => new Error('unexpected end of file');
  const gunzip = new Gunzip((chunk) => {
    size += chunk.length;
    if (size > maxOutputLength) throw new Error('too large when unpacked');
    parts.push(chunk);
    memberSize += chunk.length;
    for (let i = 0; i < chunk.length; i++) crc = CRC_TABLE[(crc ^ chunk[i]) & 255] ^ (crc >>> 8);
  });

  // fflate can return partial output without an error, so check the trailer of every member.
  function checkTrailer(end) {
    if (end - memberStart < 18) throw incomplete();
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    if (view.getUint32(end - 8, true) !== (~crc >>> 0) || view.getUint32(end - 4, true) !== (memberSize >>> 0)) {
      throw incomplete();
    }
  }
  gunzip.onmember = (offset) => {
    checkTrailer(offset);
    memberStart = offset;
    memberSize = 0;
    crc = -1;
  };

  const STEP = 65536;
  for (let i = 0; i < data.length; i += STEP) gunzip.push(data.subarray(i, i + STEP), i + STEP >= data.length);
  checkTrailer(data.length);
  return Buffer.concat(parts);
}

module.exports = { inflateRawSync, gunzipSync };
