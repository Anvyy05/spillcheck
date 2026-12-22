'use strict';

const part = '(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
const V4 = new RegExp(`^${part}(\\.${part}){3}$`);

/** The browser's own URL parser knows every valid way to write an IPv6 address. */
function isIPv6(v) {
  if (!/^[\da-f:.]+$/i.test(v) || !v.includes(':')) return false;
  try {
    return Boolean(new URL(`http://[${v}]/`));
  } catch {
    return false;
  }
}

module.exports = { isIPv4: (v) => V4.test(v), isIPv6 };
