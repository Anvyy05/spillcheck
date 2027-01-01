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

test('finds Indian PAN numbers by shape in a pan column, and still reports cards there', () => {
  assert.equal(kind('pan', 'ABCDE1234F'), 'government-id');
  assert.equal(kind('pan_number', 'abcde1234f'), 'government-id');
  assert.equal(kind('PAN Number', 'ABCDE1234F'), 'government-id');
  assert.equal(kind('pan', '4539578763621486'), 'card');
  assert.equal(kind('pan', 'ABCDE1234'), null);
  assert.equal(kind('pan', 'ABCD1234F'), null);
  assert.equal(kind('pan', 'ABCDE1234FG'), null);
  assert.equal(kind('notes', 'ABCDE1234F'), null);
  assert.equal(kind('company', 'ABCDE1234F'), null);
});
