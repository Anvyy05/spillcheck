'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { detectColumn } = require('../src/detect');
const { EMAIL } = require('./helpers');

const kind = (name, ...values) => detectColumn(name, values)?.kind ?? null;

test('finds personal data by its values, whatever the column is called', () => {
  assert.equal(kind('a', EMAIL), 'email');
  assert.equal(kind('a', 'GB82 WEST 1234 5698 7654 32'), 'iban');
  assert.equal(kind('a', '+974 5512 3456'), 'phone');
  assert.equal(kind('a', `$2b$10$${'a'.repeat(53)}`), 'password');
});

test('uses the column name when values alone are ambiguous', () => {
  assert.equal(kind('phoneNumber', '55123456'), 'phone');
  assert.equal(kind('quantity', '55123456'), null);
  assert.equal(kind('First Name', 'Amina'), 'name');
  assert.equal(kind('customer.fullName', 'Amina Noor'), 'name');
  assert.equal(kind('product_name', 'Desk lamp'), null);
  assert.equal(kind('discord_user_id', '123456789012345678'), 'account-id');
  assert.equal(kind('id', '123456789012345678'), null);
});

test('ignores placeholders, reserved domains, private addresses and test cards', () => {
  assert.equal(kind('email', 'jane@example.com', 'a@mail.example.org', 'x@users.noreply.github.com'), null);
  assert.equal(kind('password', 'changeme', '***', '', null), null);
  assert.equal(kind('ip', '127.0.0.1', '10.0.0.8', '192.168.1.1', '::1'), null);
  assert.equal(kind('ip', '8.8.4.4'), 'ip');
  assert.equal(kind('card_number', '4242 4242 4242 4242'), null);
});

test('one lucky number is not reported as a payment card', () => {
  assert.equal(kind('reference', '4539578763621486'), null);
  assert.equal(kind('card_number', '4539578763621486'), 'card');
});

test('results hold counts, never the values', () => {
  const result = detectColumn('email', [EMAIL, EMAIL]);
  assert.equal(result.matches, 2);
  assert.ok(!JSON.stringify(result).includes(EMAIL));
});

test('finds local phone numbers in other phone column names', () => {
  for (const name of ['contact_number', 'contactNumber', 'emergency_contact', 'msisdn', 'fax', 'fax_number', 'customer.contact_number']) {
    assert.equal(kind(name, '98765 43210'), 'phone', name);
  }
  assert.equal(kind('phone', '98765 43210'), 'phone');
  assert.equal(kind('contact_count', '98765 43210'), null);
  assert.equal(kind('contact', '98765 43210'), null);
  assert.equal(kind('fax', 'not a number'), null);
});

test('finds GitLab, npm and Stripe restricted tokens by their shape', () => {
  const formats = [
    ['glpat-', 20],
    ['npm_', 36],
    ['rk_live_', 16],
  ];
  for (const [prefix, length] of formats) {
    const fake = prefix + 'a'.repeat(length);
    assert.equal(kind('value', fake), 'token');
    assert.equal(kind('value', prefix), null);
    assert.equal(kind('value', prefix + 'a'.repeat(length - 1)), null);
    assert.equal(kind('value', 'before ' + fake), null);
    assert.equal(kind('value', fake + ' after'), null);
    assert.equal(kind('value', fake + '!'), null);
  }
  assert.equal(kind('value', 'glpat-' + 'a_-'.repeat(7)), 'token');
  assert.equal(kind('value', 'npm_' + 'a'.repeat(37)), null);
  assert.equal(kind('value', 'npm_' + 'é'.repeat(36)), null);
  assert.equal(kind('value', null, undefined), null);
  assert.equal(kind('value', 'sk_live_' + 'a'.repeat(16)), 'token');
});
