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

test('finds personal data in French column names', () => {
  const cases = [
    ['prenom', 'Fictionnelle', 'name'],
    ['prénom', 'Fictionnelle', 'name'],
    ['nom_complet', 'Fictionnelle Imaginaire', 'name'],
    ['nom_de_famille', 'Imaginaire', 'name'],
    ['adresse', '99 Rue Imaginaire', 'address'],
    ['date_naissance', '2001-01-01', 'birth-date'],
    ['mot_de_passe', 'FictionalPass42!', 'password'],
  ];
  for (const [name, value, expected] of cases) {
    assert.equal(kind(name, value), expected, name);
  }
  assert.equal(kind('client.Prénom', 'Fictionnelle'), 'name');
  assert.equal(kind('nom', 'Produit fictif'), null);
  assert.equal(kind('date', '2001-01-01'), null);
  assert.equal(kind('nom_produit', 'Produit fictif'), null);
  assert.equal(kind('prénom', '123'), null);
  assert.equal(kind('adresse', '123'), null);
  assert.equal(kind('date_naissance', 'inconnue'), null);
  assert.equal(kind('mot_de_passe', '***'), null);
});
