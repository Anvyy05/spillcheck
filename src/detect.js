'use strict';

const net = require('node:net');

const PLACEHOLDER = /^(|-|n\/?a|none|null|undefined|unknown|test|example|sample|x+|\*+|\[?redacted\]?|changeme|your[_ -].*)$/i;
const RESERVED_EMAIL = /@(.+\.)?(example\.(com|net|org)|example|test|invalid|localhost)$|@users\.noreply\.github\.com$/i;
const TEST_CARDS = new Set(['4242424242424242', '4111111111111111', '5555555555554444', '378282246310005', '4000056655665556']);

const digits = (v) => v.replace(/\D/g, '');

function luhn(number) {
  let sum = 0;
  for (let i = 0; i < number.length; i++) {
    let d = Number(number[number.length - 1 - i]);
    if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
}

function isCard(v) {
  if (!/^[\d -]{13,23}$/.test(v)) return false;
  const n = digits(v);
  return /^(4\d{12}(\d{3})?|5[1-5]\d{14}|2[2-7]\d{14}|3[47]\d{13}|6(011|5\d\d)\d{12})$/.test(n) && !TEST_CARDS.has(n) && luhn(n);
}

function isIban(v) {
  const iban = v.replace(/ /g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const expanded = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (c) => c.charCodeAt(0) - 55);
  let rest = 0;
  for (const d of expanded) rest = (rest * 10 + Number(d)) % 97;
  return rest === 1;
}

function isPublicIp(v) {
  if (net.isIPv4(v)) return !/^(0|10|127|169\.254|192\.168|192\.0\.2|198\.51\.100|203\.0\.113|255|172\.(1[6-9]|2\d|3[01]))\./.test(v);
  return net.isIPv6(v) && !/^(::1?$|f[cd]|fe80|2001:db8)/i.test(v);
}

const isPhone = (v) => /^\+?[\d ().-]{7,24}$/.test(v) && digits(v).length >= 7 && digits(v).length <= 15;
const isEmail = (v) => /^[^\s@<>"]{1,64}@[^\s@<>"]+\.[a-z]{2,24}$/i.test(v) && !RESERVED_EMAIL.test(v);
const isHash = (v) => /^\$(2[aby]|argon2(id|i|d)|scrypt|6|5|1)\$/.test(v);
const isToken = (v) =>
  /^(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\w{40,}|AKIA[A-Z0-9]{16}|AIza[\w-]{35}|sk_live_\w{16,}|xox[abprs]-[\w-]{10,}|eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]+|[MNO][\w-]{23,27}\.[\w-]{6}\.[\w-]{27,})$/.test(v);
const isText = (v) => /\p{L}{2}/u.test(v) && v.length <= 200;

/**
 * Every rule is tried against every column.
 *   column: the column name must match (names are compared in snake_case)
 *   value:  a value counts only if this returns true
 *   byValue: true when the values alone are proof enough, whatever the column is called
 */
const RULES = [
  { kind: 'email', label: 'email addresses', severity: 'high', value: isEmail, byValue: true },
  { kind: 'password', label: 'password hashes', severity: 'high', value: isHash, byValue: true },
  { kind: 'token', label: 'access tokens', severity: 'high', value: isToken, byValue: true },
  { kind: 'iban', label: 'bank account numbers', severity: 'high', value: isIban, byValue: true },
  { kind: 'card', label: 'payment card numbers', severity: 'high', value: isCard, byValue: true, share: 0.8, atLeast: 3 },
  { kind: 'card', label: 'payment card numbers', severity: 'high', column: /(^|_)(card|cc|pan)(_?(no|num|number))?$/, value: isCard },
  { kind: 'password', label: 'passwords', severity: 'high', column: /(^|_)(password|passwd|pwd|passcode)(_?hash)?$/, value: (v) => v.length >= 4 },
  { kind: 'token', label: 'access tokens', severity: 'high', column: /(^|_)(token|secret|api_?key|private_key)$/, value: (v) => /^\S{16,}$/.test(v) },
  { kind: 'phone', label: 'phone numbers', severity: 'high', column: /(^|_)((phone|mobile|telephone|tel|whatsapp|cell|msisdn|fax)(_?(no|num|number))?|contact_?(no|num|number)|emergency_contact(_?(no|num|number))?)(_\d)?$/, value: isPhone },
  { kind: 'phone', label: 'phone numbers', severity: 'high', value: (v) => v.startsWith('+') && isPhone(v) && digits(v).length >= 9, byValue: true },
  { kind: 'government-id', label: 'government ID numbers', severity: 'high', column: /(^|_)(ssn|social_security(_number)?|passport(_?(no|num|number))?|national_id|aadhaar|tax_id|driving_licen[cs]e|qid)$/, value: (v) => /\d{4}/.test(v) },
  { kind: 'government-id', label: 'government ID numbers', severity: 'high', column: /(^|_)pan(_?(no|num|number))?$/, value: (v) => /^[A-Z]{5}\d{4}[A-Z]$/i.test(v) },
  { kind: 'birth-date', label: 'dates of birth', severity: 'high', column: /(^|_)(dob|birth_?da(te|y)|date_of_birth)$/, value: (v) => /\d/.test(v) },
  { kind: 'address', label: 'home or postal addresses', severity: 'high', column: /^((home|street|postal|mailing|billing|shipping|customer|user)_)?address(_?(line)?_?\d)?$|^street$/, value: (v) => isText(v) && /\s/.test(v) },
  { kind: 'health', label: 'health details', severity: 'high', column: /(^|_)(diagnosis|medical_(history|condition|notes)|blood_type|allergies|medication)$/, value: (v) => /\p{L}/u.test(v) },
  { kind: 'name', label: "people's names", severity: 'medium', column: /^((first|last|full|middle|given|family|legal|real|maiden|customer|employee|student|patient|contact|client|player|guest|parent|rp)_?name|surname)$/, value: isText },
  { kind: 'ip', label: 'public IP addresses', severity: 'medium', column: /(^|_)ip(_?addr(ess)?|v4|v6)?$/, value: isPublicIp },
  { kind: 'account-id', label: 'chat or social account IDs', severity: 'medium', column: /(^|_)(user|member|author|owner|player|discord|telegram|steam|executor|actor|staff|customer|created|reviewed)(_user)?_(id|by)$/, value: (v) => /^\d{17,20}$/.test(v) },
  { kind: 'account-id', label: 'chat or social usernames', severity: 'medium', column: /(^|_)(user_?name|user_tag|discord(_name|_tag)?|instagram|twitter|telegram)$/, value: (v) => /^\S.{1,63}$/.test(v) && /\p{L}/u.test(v) },
];

function snakeCase(name) {
  return String(name)
    .replace(/([a-z\d])([A-Z])/g, '$1_$2')
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_|_$/g, '')
    .toLowerCase();
}

/** Looks at one column and returns the best matching finding, or null. Never returns values. */
function detectColumn(name, values) {
  // For nested JSON, "customer.fullName" is tried as "customer_full_name" and as "full_name".
  const names = [snakeCase(name), snakeCase(String(name).split('.').at(-1))];
  const real = values
    .filter((v) => v !== null && v !== undefined && typeof v !== 'object')
    .map((v) => String(v).trim())
    .filter((v) => !PLACEHOLDER.test(v));
  if (!real.length) return null;

  for (const rule of RULES) {
    if (!rule.byValue && !names.some((n) => rule.column.test(n))) continue;
    const matches = real.filter(rule.value).length;
    if (matches >= (rule.atLeast ?? 1) && matches / real.length >= (rule.share ?? 0)) {
      return { kind: rule.kind, label: rule.label, severity: rule.severity, matches };
    }
  }
  return null;
}

/** @param {{name: string, columns: string[], rows: any[][]}} table */
function detectTable(table) {
  const findings = [];
  table.columns.forEach((column, i) => {
    const found = detectColumn(column, table.rows.map((row) => row[i]));
    if (found) findings.push({ table: table.name, column, ...found });
  });
  return findings;
}

module.exports = { detectColumn, detectTable, snakeCase };
