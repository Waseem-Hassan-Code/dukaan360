import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sha256Hex } from '../sha256';
import { hashPin, lockoutSeconds, newRecoveryCode, normaliseRecoveryCode, pinProblem, randomHex, verifyPin } from '../pin';
import { can, permissionsOf } from '../permissions';
import { friendlyError } from '../authErrors';
import { DriveError } from '../../cloud/drive';
import { autoBackupBlocker, formatBytes, nextBackupAt } from '../backupSchedule';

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

test('friendly errors for Google, Drive and Firebase', () => {
  const google = (code: string) => Object.assign(new Error(code), { name: 'GoogleError', code });
  assert.match(friendlyError(google('cancelled')), /cancelled/);
  assert.match(friendlyError(google('setup')), /SHA-1/);
  assert.match(friendlyError(new DriveError('The user has exceeded their Drive storage quota', 403, 'storageQuotaExceeded')), /Drive is full/);
  assert.match(friendlyError(new DriveError('Invalid Credentials', 401, null)), /Connect your Google account/);
  assert.match(friendlyError(new DriveError('Backend Error', 503, null)), /busy/);
  assert.match(friendlyError({ code: 'firestore/permission-denied' }), /security rules/);
  assert.match(friendlyError(new Error('Firebase: Error (auth/network-request-failed).')), /internet/);
  assert.match(friendlyError(new TypeError('Network request failed')), /internet/);
  assert.equal(friendlyError(new Error('Firebase: Error (auth/something-new).'), 'Try again'), 'Try again');
  assert.equal(friendlyError(new Error('Plain message')), 'Plain message');
});

test('automatic backups: when they run, and when they wait', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const base = { frequency: 'daily' as const, lastBackupAt: '2026-12-09T11:00:00Z', lastFailedAt: null, wifiOnly: false, onWifi: false, online: true, now };
  assert.equal(autoBackupBlocker(base), null);
  assert.equal(autoBackupBlocker({ ...base, lastBackupAt: '2026-12-10T08:00:00Z' }), 'not-due');
  assert.equal(autoBackupBlocker({ ...base, lastBackupAt: null }), null);
  assert.equal(autoBackupBlocker({ ...base, lastBackupAt: '2027-01-01T00:00:00Z' }), null, 'a wrong clock never blocks backups forever');
  assert.equal(autoBackupBlocker({ ...base, frequency: 'weekly' }), 'not-due');
  assert.equal(autoBackupBlocker({ ...base, frequency: 'weekly', lastBackupAt: '2026-12-02T11:00:00Z' }), null);
  assert.equal(autoBackupBlocker({ ...base, frequency: 'manual', lastBackupAt: null }), 'manual');
  assert.equal(autoBackupBlocker({ ...base, wifiOnly: true }), 'wifi-only');
  assert.equal(autoBackupBlocker({ ...base, wifiOnly: true, onWifi: null }), null, 'unknown connection type does not block');
  assert.equal(autoBackupBlocker({ ...base, online: false }), 'offline');
  assert.equal(autoBackupBlocker({ ...base, lastFailedAt: now - 10 * 60_000 }), 'retry-later');
  assert.equal(autoBackupBlocker({ ...base, lastFailedAt: now - 2 * 3_600_000 }), null);
  assert.equal(nextBackupAt('daily', '2026-12-10T08:00:00.000Z', now), '2026-12-11T08:00:00.000Z');
  assert.equal(nextBackupAt('manual', null, now), null);
  assert.equal(formatBytes(512), '1 KB');
  assert.equal(formatBytes(3 * 1024 * 1024 + 200_000), '3.2 MB');
});
