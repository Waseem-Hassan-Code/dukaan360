import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sha256Hex } from '../sha256';
import { hashPin, lockoutSeconds, newRecoveryCode, normaliseRecoveryCode, pinProblem, randomHex, verifyPin } from '../pin';
import { can, permissionsOf } from '../permissions';
import { checksum, splitByBytes, utf8Length } from '../chunks';
import { emailProblem, friendlyError, passwordProblem } from '../authErrors';

test('sha256 matches the standard for ASCII, Urdu and long text', () => {
  for (const s of ['', 'abc', 'دکان 360 چائے', 'x'.repeat(1000), '😀 emoji']) {
    assert.equal(sha256Hex(s), createHash('sha256').update(s, 'utf8').digest('hex'), s.slice(0, 10));
  }
});

test('PIN hashing: salted, verifiable, rules and lockout', () => {
  const salt = randomHex();
  assert.equal(salt.length, 32);
  const h = hashPin('4826', salt);
  assert.notEqual(h, hashPin('4826', randomHex()));
  assert.ok(verifyPin('4826', salt, h));
  assert.ok(!verifyPin('4827', salt, h));
  assert.equal(pinProblem('4826'), null);
  assert.equal(pinProblem('482611'), null);
  assert.match(pinProblem('123') ?? '', /4 to 6/);
  assert.match(pinProblem('1111') ?? '', /same digit/);
  assert.match(pinProblem('1234') ?? '', /simple run/);
  assert.match(pinProblem('4321') ?? '', /simple run/);
  assert.match(pinProblem('12a4') ?? '', /digits/);
  assert.deepEqual([4, 5, 6, 7, 20].map(lockoutSeconds), [0, 30, 60, 120, 900]);
});

test('recovery codes', () => {
  const c = newRecoveryCode();
  assert.match(c, /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  assert.equal(normaliseRecoveryCode(c.toLowerCase().replace('-', ' ')), c);
});

test('permissions by role, with the cashier switches', () => {
  const off = { cashierCanDiscount: false, cashierCanReturn: false };
  const on = { cashierCanDiscount: true, cashierCanReturn: true };
  assert.ok(can('owner', 'staff', off));
  assert.ok(can('manager', 'reports', off));
  assert.ok(!can('manager', 'staff', off));
  assert.ok(!can('manager', 'backup', off));
  assert.ok(!can('manager', 'settings', off));
  assert.ok(can('cashier', 'sell', off));
  assert.ok(!can('cashier', 'reports', off));
  assert.ok(!can('cashier', 'viewCost', off));
  assert.ok(!can('cashier', 'discount', off));
  assert.ok(can('cashier', 'discount', on));
  assert.ok(can('cashier', 'returns', on));
  assert.ok(!can(null, 'sell', on));
  assert.equal(permissionsOf('owner', off).length, 21);
  assert.deepEqual(permissionsOf('cashier', off), ['sell', 'orders', 'receivePayment', 'drawer', 'labels']);
});

test('chunks never exceed the byte limit and join back exactly', () => {
  const text = `{"a":"${'x'.repeat(50)}دکان${'😀'.repeat(20)}${'é'.repeat(33)}"}`;
  for (const max of [4, 7, 16, 100]) {
    const parts = splitByBytes(text, max);
    assert.equal(parts.join(''), text);
    for (const p of parts) assert.ok(utf8Length(p) <= max, `${max}: ${utf8Length(p)}`);
  }
  assert.deepEqual(splitByBytes('', 10), ['']);
  assert.equal(utf8Length('aé€😀'), 1 + 2 + 3 + 4);
  assert.equal(checksum('abc'), checksum('abc'));
  assert.notEqual(checksum('abc'), checksum('abd'));
});

test('friendly auth errors and input checks', () => {
  assert.match(friendlyError({ code: 'auth/invalid-credential' }), /wrong/);
  assert.match(friendlyError({ code: 'firestore/permission-denied' }), /security rules/);
  assert.match(friendlyError(new Error('Firebase: Error (auth/network-request-failed).')), /internet/);
  assert.equal(friendlyError(new Error('Firebase: Error (auth/something-new).'), 'Try again'), 'Try again');
  assert.equal(friendlyError(new Error('Plain message')), 'Plain message');
  assert.equal(passwordProblem('abc12345'), null);
  assert.ok(passwordProblem('abcdefgh'));
  assert.ok(passwordProblem('a1'));
  assert.equal(emailProblem('ali@shop.pk'), null);
  assert.ok(emailProblem('ali@shop'));
});
