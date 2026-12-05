import { notifyChange } from './changes';
import type { Db, LedgerEntry, LedgerType, Party, PartyInput, PartyKind, PaymentMethod, SqlValue } from './types';
import { nowIso } from '../lib/dates';
import type { Money } from '../lib/money';

type PartyRow = {
  id: number;
  name: string;
  phone: string | null;
  address: string | null;
  area: string | null;
  kind: PartyKind;
  price_tier: 'retail' | 'wholesale';
  credit_limit: number | null;
  note: string | null;
  active: number;
  created_at: string;
  balance: number;
  last_activity: string | null;
};

const SELECT = `
  SELECT p.*,
         COALESCE((SELECT SUM(l.amount) FROM party_ledger l WHERE l.party_id = p.id), 0) AS balance,
         (SELECT MAX(l.created_at) FROM party_ledger l WHERE l.party_id = p.id) AS last_activity
    FROM parties p`;

const mapParty = (r: PartyRow): Party => ({
  id: r.id,
  name: r.name,
  phone: r.phone,
  address: r.address,
  area: r.area ?? null,
  kind: r.kind,
  priceTier: r.price_tier,
  creditLimit: r.credit_limit,
  note: r.note,
  active: r.active === 1,
  createdAt: r.created_at,
  balance: r.balance,
  lastActivity: r.last_activity,
});

export type PartyFilter = 'customers' | 'suppliers' | 'all';

export async function listParties(
  db: Db,
  q: { filter?: PartyFilter; search?: string; area?: string | null; includeInactive?: boolean; limit?: number } = {},
): Promise<Party[]> {
  const where: string[] = [];
  const params: SqlValue[] = [];
  if (q.area) {
    where.push('p.area = ? COLLATE NOCASE');
    params.push(q.area);
  }
  if (!q.includeInactive) where.push('p.active = 1');
  if (q.filter === 'customers') where.push("p.kind IN ('customer','both')");
  if (q.filter === 'suppliers') where.push("p.kind IN ('supplier','both')");
  const s = q.search?.trim();
  if (s) {
    where.push('(p.name LIKE ? OR p.phone LIKE ? OR p.area LIKE ?)');
    params.push(`%${s}%`, `%${s}%`, `%${s}%`);
  }
  params.push(q.limit ?? 1000);
  const rows = await db.getAllAsync<PartyRow>(
    `${SELECT}${where.length ? ` WHERE ${where.join(' AND ')}` : ''}
     ORDER BY CASE WHEN balance = 0 THEN 1 ELSE 0 END, ABS(balance) DESC, p.name COLLATE NOCASE
     LIMIT ?`,
    params,
  );
  return rows.map(mapParty);
}

export async function getParty(db: Db, id: number): Promise<Party | null> {
  const row = await db.getFirstAsync<PartyRow>(`${SELECT} WHERE p.id = ?`, [id]);
  return row ? mapParty(row) : null;
}

export async function partyBalance(db: Db, id: number): Promise<Money> {
  const row = await db.getFirstAsync<{ b: number }>('SELECT COALESCE(SUM(amount), 0) AS b FROM party_ledger WHERE party_id = ?', [id]);
  return row?.b ?? 0;
}

function clean(input: PartyInput): PartyInput {
  const name = input.name.trim();
  if (!name) throw new Error('Name is required');
  return {
    ...input,
    name,
    phone: input.phone?.trim() || null,
    address: input.address?.trim() || null,
    area: input.area?.trim() || null,
    note: input.note?.trim() || null,
    creditLimit: input.creditLimit != null && input.creditLimit >= 0 ? input.creditLimit : null,
  };
}

/**
 * Creates a customer or supplier. `opening` is the balance carried over from
 * before (signed: > 0 they owe us, < 0 we owe them).
 */
export async function createParty(db: Db, input: PartyInput, opening: Money = 0): Promise<number> {
  const p = clean(input);
  const now = nowIso();
  let id = 0;
  await db.withTransactionAsync(async () => {
    const res = await db.runAsync(
      `INSERT INTO parties (name, phone, address, area, kind, price_tier, credit_limit, note, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      [p.name, p.phone, p.address, p.area ?? null, p.kind, p.priceTier, p.creditLimit, p.note, now, now],
    );
    id = res.lastInsertRowId;
    if (opening !== 0) {
      await db.runAsync(
        `INSERT INTO party_ledger (party_id, type, amount, note, created_at) VALUES (?, 'opening', ?, 'Opening balance', ?)`,
        [id, opening, now],
      );
    }
  });
  notifyChange('parties');
  return id;
}

export async function updateParty(db: Db, id: number, input: PartyInput): Promise<void> {
  const p = clean(input);
  await db.runAsync(
    `UPDATE parties SET name = ?, phone = ?, address = ?, area = ?, kind = ?, price_tier = ?, credit_limit = ?, note = ?, updated_at = ?
      WHERE id = ?`,
    [p.name, p.phone, p.address, p.area ?? null, p.kind, p.priceTier, p.creditLimit, p.note, nowIso(), id],
  );
  notifyChange('parties', 'sales');
}

/**
 * Parties with any history are archived (their bills keep pointing at them);
 * parties with no history are deleted. A party with an open balance can't be removed.
 */
export async function removeParty(db: Db, id: number): Promise<'archived' | 'deleted'> {
  const balance = await partyBalance(db, id);
  if (balance !== 0) throw new Error('Settle the balance before removing this account');
  const used = await db.getFirstAsync<{ n: number }>(
    `SELECT (SELECT COUNT(*) FROM party_ledger WHERE party_id = ?) +
            (SELECT COUNT(*) FROM sales WHERE party_id = ?) +
            (SELECT COUNT(*) FROM purchases WHERE party_id = ?) AS n`,
    [id, id, id],
  );
  if ((used?.n ?? 0) > 0) {
    await db.runAsync('UPDATE parties SET active = 0, updated_at = ? WHERE id = ?', [nowIso(), id]);
    notifyChange('parties');
    return 'archived';
  }
  await db.runAsync('DELETE FROM parties WHERE id = ?', [id]);
  notifyChange('parties');
  return 'deleted';
}

export type PaymentDirection = 'in' | 'out';

/**
 * Money received from (in) or paid to (out) a party, outside a bill.
 * Returns the ledger entry id.
 */
export async function recordPayment(
  db: Db,
  p: { partyId: number; direction: PaymentDirection; amount: Money; method: PaymentMethod; note?: string },
): Promise<number> {
  if (!(p.amount > 0)) throw new Error('Enter an amount');
  const res = await db.runAsync(
    `INSERT INTO party_ledger (party_id, type, amount, method, note, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    [p.partyId, p.direction === 'in' ? 'payment_in' : 'payment_out', p.direction === 'in' ? -p.amount : p.amount, p.method, p.note?.trim() || null, nowIso()],
  );
  notifyChange('parties', 'payments');
  return res.lastInsertRowId;
}

/** Corrects a balance without money changing hands (write-off, mistake). */
export async function recordAdjustment(db: Db, partyId: number, amount: Money, note: string): Promise<void> {
  if (amount === 0) return;
  await db.runAsync(`INSERT INTO party_ledger (party_id, type, amount, note, created_at) VALUES (?, 'adjustment', ?, ?, ?)`, [
    partyId,
    amount,
    note.trim() || 'Balance adjustment',
    nowIso(),
  ]);
  notifyChange('parties', 'payments');
}

/** Only standalone payments and adjustments can be deleted; bills keep their entries. */
export async function deleteLedgerEntry(db: Db, entryId: number): Promise<void> {
  const row = await db.getFirstAsync<{ type: LedgerType; ref_type: string | null }>(
    'SELECT type, ref_type FROM party_ledger WHERE id = ?',
    [entryId],
  );
  if (!row) return;
  if (row.ref_type != null || !['payment_in', 'payment_out', 'adjustment', 'opening'].includes(row.type)) {
    throw new Error('Entries that belong to a bill cannot be deleted');
  }
  await db.runAsync('DELETE FROM party_ledger WHERE id = ?', [entryId]);
  notifyChange('parties', 'payments');
}

type LedgerRow = {
  id: number;
  party_id: number;
  type: LedgerType;
  amount: number;
  method: PaymentMethod | null;
  ref_type: 'sale' | 'purchase' | 'return' | null;
  ref_id: number | null;
  note: string | null;
  created_at: string;
  ref_number: string | null;
};

/** The party's statement, newest first, each row with the balance after it. */
export async function listLedger(db: Db, partyId: number): Promise<LedgerEntry[]> {
  const rows = await db.getAllAsync<LedgerRow>(
    `SELECT l.*,
            CASE l.ref_type WHEN 'sale' THEN (SELECT number FROM sales WHERE id = l.ref_id)
                            WHEN 'purchase' THEN (SELECT number FROM purchases WHERE id = l.ref_id)
                            WHEN 'return' THEN (SELECT number FROM returns WHERE id = l.ref_id) END AS ref_number
       FROM party_ledger l
      WHERE l.party_id = ?
      ORDER BY l.created_at, l.id`,
    [partyId],
  );
  let running = 0;
  const out: LedgerEntry[] = rows.map((r) => {
    running += r.amount;
    return {
      id: r.id,
      partyId: r.party_id,
      type: r.type,
      amount: r.amount,
      method: r.method,
      refType: r.ref_type,
      refId: r.ref_id,
      refNumber: r.ref_number,
      note: r.note,
      createdAt: r.created_at,
      runningBalance: running,
    };
  });
  return out.reverse();
}

export type BalanceTotals = { toReceive: Money; toPay: Money; receiveCount: number; payCount: number };

export async function balanceTotals(db: Db): Promise<BalanceTotals> {
  const row = await db.getFirstAsync<{ r: number; p: number; rc: number; pc: number }>(
    `SELECT COALESCE(SUM(CASE WHEN b > 0 THEN b END), 0) AS r,
            COALESCE(SUM(CASE WHEN b < 0 THEN -b END), 0) AS p,
            COALESCE(SUM(CASE WHEN b > 0 THEN 1 ELSE 0 END), 0) AS rc,
            COALESCE(SUM(CASE WHEN b < 0 THEN 1 ELSE 0 END), 0) AS pc
       FROM (SELECT SUM(amount) AS b FROM party_ledger GROUP BY party_id)`,
    [],
  );
  return { toReceive: row?.r ?? 0, toPay: row?.p ?? 0, receiveCount: row?.rc ?? 0, payCount: row?.pc ?? 0 };
}

export type PaymentRow = {
  id: number;
  partyId: number;
  partyName: string;
  direction: PaymentDirection;
  amount: Money;
  method: PaymentMethod | null;
  refType: 'sale' | 'purchase' | 'return' | null;
  refId: number | null;
  refNumber: string | null;
  note: string | null;
  createdAt: string;
};

/** All money in and out of credit accounts (with bills or on their own). */
export async function listPayments(db: Db, q: { from?: string | null; to?: string | null; limit?: number } = {}): Promise<PaymentRow[]> {
  const where = ["l.type IN ('payment_in','payment_out')"];
  const params: SqlValue[] = [];
  if (q.from) {
    where.push('l.created_at >= ?');
    params.push(q.from);
  }
  if (q.to) {
    where.push('l.created_at < ?');
    params.push(q.to);
  }
  params.push(q.limit ?? 500);
  const rows = await db.getAllAsync<LedgerRow & { party_name: string }>(
    `SELECT l.*, p.name AS party_name,
            CASE l.ref_type WHEN 'sale' THEN (SELECT number FROM sales WHERE id = l.ref_id)
                            WHEN 'purchase' THEN (SELECT number FROM purchases WHERE id = l.ref_id)
                            WHEN 'return' THEN (SELECT number FROM returns WHERE id = l.ref_id) END AS ref_number
       FROM party_ledger l JOIN parties p ON p.id = l.party_id
      WHERE ${where.join(' AND ')}
      ORDER BY l.created_at DESC, l.id DESC
      LIMIT ?`,
    params,
  );
  return rows.map((r) => ({
    id: r.id,
    partyId: r.party_id,
    partyName: r.party_name,
    direction: r.type === 'payment_in' ? 'in' : 'out',
    amount: Math.abs(r.amount),
    method: r.method,
    refType: r.ref_type,
    refId: r.ref_id,
    refNumber: r.ref_number,
    note: r.note,
    createdAt: r.created_at,
  }));
}

/** Areas/routes in use, for filters. */
export async function listAreas(db: Db): Promise<string[]> {
  const rows = await db.getAllAsync<{ area: string }>(
    `SELECT DISTINCT area FROM parties WHERE active = 1 AND area IS NOT NULL AND area <> '' ORDER BY area COLLATE NOCASE`,
    [],
  );
  return rows.map((r) => r.area);
}
