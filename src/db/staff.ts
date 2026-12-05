import { notifyChange } from './changes';
import type { Db } from './types';
import { nowIso } from '../lib/dates';
import { hashPin, lockoutSeconds, pinProblem, randomHex, verifyPin } from '../lib/pin';
import type { Role } from '../lib/permissions';

export type Staff = {
  id: number;
  name: string;
  role: Role;
  color: string | null;
  active: boolean;
  lastLoginAt: string | null;
  createdAt: string;
};

type Row = {
  id: number;
  name: string;
  role: Role;
  pin_hash: string;
  pin_salt: string;
  color: string | null;
  active: number;
  failed_attempts: number;
  locked_until: string | null;
  last_login_at: string | null;
  created_at: string;
};

const map = (r: Row): Staff => ({
  id: r.id,
  name: r.name,
  role: r.role,
  color: r.color,
  active: r.active === 1,
  lastLoginAt: r.last_login_at,
  createdAt: r.created_at,
});

export const STAFF_COLORS = ['#E8673A', '#2F7D74', '#6B5BD2', '#3E7CC9', '#C2412D', '#B7791F', '#2E8B57', '#A0527A'];

export async function listStaff(db: Db, includeInactive = false): Promise<Staff[]> {
  const rows = await db.getAllAsync<Row>(
    `SELECT * FROM staff${includeInactive ? '' : ' WHERE active = 1'}
      ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END, name COLLATE NOCASE`,
    [],
  );
  return rows.map(map);
}

export async function getStaff(db: Db, id: number): Promise<Staff | null> {
  const r = await db.getFirstAsync<Row>('SELECT * FROM staff WHERE id = ?', [id]);
  return r ? map(r) : null;
}

export async function staffCount(db: Db): Promise<number> {
  const r = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM staff WHERE active = 1', []);
  return r?.n ?? 0;
}

async function activeOwners(db: Db, exceptId = -1): Promise<number> {
  const r = await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM staff WHERE role = 'owner' AND active = 1 AND id != ?`, [exceptId]);
  return r?.n ?? 0;
}

/** A PIN no other active staff member uses, so a PIN alone tells who is signing in. */
async function pinInUse(db: Db, pin: string, exceptId = -1): Promise<boolean> {
  const rows = await db.getAllAsync<{ id: number; pin_hash: string; pin_salt: string }>(
    'SELECT id, pin_hash, pin_salt FROM staff WHERE active = 1 AND id != ?',
    [exceptId],
  );
  return rows.some((r) => verifyPin(pin, r.pin_salt, r.pin_hash));
}

export async function createStaff(db: Db, input: { name: string; role: Role; pin: string; color?: string | null }): Promise<number> {
  const name = input.name.trim();
  if (!name) throw new Error('Enter a name');
  const problem = pinProblem(input.pin);
  if (problem) throw new Error(problem);
  if (await pinInUse(db, input.pin)) throw new Error('Someone else already uses this PIN. Choose another.');
  const salt = randomHex();
  const n = await staffCount(db);
  const res = await db.runAsync(
    `INSERT INTO staff (name, role, pin_hash, pin_salt, color, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)`,
    [name, input.role, hashPin(input.pin, salt), salt, input.color ?? STAFF_COLORS[n % STAFF_COLORS.length], nowIso()],
  );
  await audit(db, 'staff.add', `${name} (${input.role})`);
  notifyChange('staff');
  return res.lastInsertRowId;
}

export async function updateStaff(db: Db, id: number, patch: { name: string; role: Role; color?: string | null }): Promise<void> {
  const name = patch.name.trim();
  if (!name) throw new Error('Enter a name');
  const current = await getStaff(db, id);
  if (!current) throw new Error('Staff member not found');
  if (current.role === 'owner' && patch.role !== 'owner' && (await activeOwners(db, id)) === 0) {
    throw new Error('Keep at least one owner');
  }
  await db.runAsync('UPDATE staff SET name = ?, role = ?, color = COALESCE(?, color) WHERE id = ?', [name, patch.role, patch.color ?? null, id]);
  if (current.role !== patch.role) await audit(db, 'staff.role', `${name}: ${current.role} → ${patch.role}`);
  notifyChange('staff');
}

export async function changePin(db: Db, id: number, pin: string): Promise<void> {
  const problem = pinProblem(pin);
  if (problem) throw new Error(problem);
  if (await pinInUse(db, pin, id)) throw new Error('Someone else already uses this PIN. Choose another.');
  const salt = randomHex();
  await db.runAsync('UPDATE staff SET pin_hash = ?, pin_salt = ?, failed_attempts = 0, locked_until = NULL WHERE id = ?', [
    hashPin(pin, salt),
    salt,
    id,
  ]);
  const s = await getStaff(db, id);
  await audit(db, 'staff.pin', `PIN changed for ${s?.name ?? id}`);
  notifyChange('staff');
}

/** Archives (turns off) a staff member; their past sales keep their name. Can't remove the last owner. */
export async function deactivateStaff(db: Db, id: number): Promise<void> {
  const s = await getStaff(db, id);
  if (!s) return;
  if (s.role === 'owner' && (await activeOwners(db, id)) === 0) throw new Error('Keep at least one owner');
  await db.runAsync('UPDATE staff SET active = 0 WHERE id = ?', [id]);
  await audit(db, 'staff.remove', s.name);
  notifyChange('staff');
}

export async function reactivateStaff(db: Db, id: number): Promise<void> {
  await db.runAsync('UPDATE staff SET active = 1, failed_attempts = 0, locked_until = NULL WHERE id = ?', [id]);
  notifyChange('staff');
}

export type PinCheck = { ok: true; staff: Staff } | { ok: false; reason: 'wrong' | 'locked'; waitSeconds: number; triesLeft: number };

/**
 * Checks one staff member's PIN, counting wrong tries. After 5 wrong tries
 * they must wait (30 s, doubling, up to 15 min).
 */
export async function checkPin(db: Db, id: number, pin: string, now: Date = new Date()): Promise<PinCheck> {
  const r = await db.getFirstAsync<Row>('SELECT * FROM staff WHERE id = ? AND active = 1', [id]);
  if (!r) return { ok: false, reason: 'wrong', waitSeconds: 0, triesLeft: 0 };
  if (r.locked_until && new Date(r.locked_until) > now) {
    return { ok: false, reason: 'locked', waitSeconds: Math.ceil((new Date(r.locked_until).getTime() - now.getTime()) / 1000), triesLeft: 0 };
  }
  if (verifyPin(pin, r.pin_salt, r.pin_hash)) {
    await db.runAsync('UPDATE staff SET failed_attempts = 0, locked_until = NULL, last_login_at = ? WHERE id = ?', [now.toISOString(), id]);
    return { ok: true, staff: map(r) };
  }
  const failed = r.failed_attempts + 1;
  const wait = lockoutSeconds(failed);
  await db.runAsync('UPDATE staff SET failed_attempts = ?, locked_until = ? WHERE id = ?', [
    failed,
    wait > 0 ? new Date(now.getTime() + wait * 1000).toISOString() : null,
    id,
  ]);
  if (wait > 0) await audit(db, 'pin.locked', `${r.name}: ${failed} wrong PINs`);
  return { ok: false, reason: wait > 0 ? 'locked' : 'wrong', waitSeconds: wait, triesLeft: Math.max(0, 5 - failed) };
}

/** Finds who a PIN belongs to among staff allowed by `filter` (for manager approval). Wrong tries aren't counted here. */
export async function findByPin(db: Db, pin: string, filter: (s: Staff) => boolean): Promise<Staff | null> {
  const rows = await db.getAllAsync<Row>('SELECT * FROM staff WHERE active = 1', []);
  const now = new Date();
  for (const r of rows) {
    if (r.locked_until && new Date(r.locked_until) > now) continue;
    const s = map(r);
    if (filter(s) && verifyPin(pin, r.pin_salt, r.pin_hash)) return s;
  }
  return null;
}

/** Who is signed in on this device: recorded on every sale, payment, expense… by database triggers. */
export async function setActor(db: Db, staffId: number | null): Promise<void> {
  if (staffId == null) await db.runAsync(`DELETE FROM app_session WHERE key = 'staff_id'`, []);
  else await db.runAsync(`INSERT OR REPLACE INTO app_session (key, value) VALUES ('staff_id', ?)`, [String(staffId)]);
}

export async function getActor(db: Db): Promise<number | null> {
  const r = await db.getFirstAsync<{ value: string | null }>(`SELECT value FROM app_session WHERE key = 'staff_id'`, []);
  return r?.value ? Number(r.value) : null;
}

export async function audit(db: Db, action: string, detail?: string | null, approvedBy?: number | null): Promise<void> {
  const actor = await getActor(db);
  await db.runAsync('INSERT INTO audit_log (staff_id, action, detail, approved_by, created_at) VALUES (?, ?, ?, ?, ?)', [
    actor,
    action,
    detail ?? null,
    approvedBy ?? null,
    nowIso(),
  ]);
}

export type AuditEntry = { id: number; staffName: string | null; action: string; detail: string | null; approvedByName: string | null; createdAt: string };

export async function listAudit(db: Db, limit = 100): Promise<AuditEntry[]> {
  const rows = await db.getAllAsync<{ id: number; staff_name: string | null; action: string; detail: string | null; approved_name: string | null; created_at: string }>(
    `SELECT a.id, s.name AS staff_name, a.action, a.detail, ap.name AS approved_name, a.created_at
       FROM audit_log a LEFT JOIN staff s ON s.id = a.staff_id LEFT JOIN staff ap ON ap.id = a.approved_by
      ORDER BY a.created_at DESC, a.id DESC LIMIT ?`,
    [limit],
  );
  return rows.map((r) => ({ id: r.id, staffName: r.staff_name, action: r.action, detail: r.detail, approvedByName: r.approved_name, createdAt: r.created_at }));
}

export const AUDIT_LABELS: Record<string, string> = {
  'staff.add': 'Staff added',
  'staff.role': 'Role changed',
  'staff.pin': 'PIN changed',
  'staff.remove': 'Staff removed',
  'staff.on': 'Staff & PIN lock turned on',
  'staff.off': 'Staff & PIN lock turned off',
  'pin.locked': 'Locked after wrong PINs',
  'pin.reset': 'Owner PIN reset',
  approval: 'Approved by PIN',
  'backup.restore': 'Backup restored',
  'account.delete': 'Account deleted',
};
