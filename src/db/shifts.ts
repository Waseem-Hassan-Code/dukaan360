import { notifyChange } from './changes';
import { flowsByMethod, flowIn, flowOut, methodTotals, type FlowBreakdown, type MethodFlow } from './cashflow';
import type { Db } from './types';
import { nowIso } from '../lib/dates';
import type { Money } from '../lib/money';

export type ShiftStatus = 'open' | 'closed';

export type Shift = {
  id: number;
  number: string;
  status: ShiftStatus;
  openingCash: Money;
  expectedCash: Money | null;
  countedCash: Money | null;
  /** counted − expected: negative = cash short. */
  difference: Money | null;
  note: string | null;
  openedAt: string;
  closedAt: string | null;
  /** Figures frozen when the shift was closed. */
  snapshot: ShiftSnapshot | null;
};

type ShiftSnapshot = { cash: FlowBreakdown; methods: MethodFlow[]; sales: ShiftReport['sales'] };

export type CashMove = { id: number; direction: 'in' | 'out'; amount: Money; reason: string | null; createdAt: string };

/** What a drawer should hold and why, plus every other payment method for the Z report. */
export type ShiftReport = {
  shift: Shift;
  cash: FlowBreakdown;
  /** Opening cash + cash in − cash out. */
  expectedCash: Money;
  methods: MethodFlow[];
  sales: { count: number; total: Money; onCredit: Money };
  moves: CashMove[];
};

type Row = {
  id: number;
  number: string;
  status: ShiftStatus;
  opening_cash: number;
  expected_cash: number | null;
  counted_cash: number | null;
  difference: number | null;
  note: string | null;
  opened_at: string;
  closed_at: string | null;
  summary: string | null;
};

function parseSnapshot(raw: string | null): ShiftSnapshot | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ShiftSnapshot;
  } catch {
    return null;
  }
}

const map = (r: Row): Shift => ({
  id: r.id,
  number: r.number,
  status: r.status,
  openingCash: r.opening_cash,
  expectedCash: r.expected_cash,
  countedCash: r.counted_cash,
  difference: r.difference,
  note: r.note,
  openedAt: r.opened_at,
  closedAt: r.closed_at,
  snapshot: parseSnapshot(r.summary),
});

export async function currentShift(db: Db): Promise<Shift | null> {
  const r = await db.getFirstAsync<Row>(`SELECT * FROM shifts WHERE status = 'open' LIMIT 1`, []);
  return r ? map(r) : null;
}

export async function getShift(db: Db, id: number): Promise<Shift | null> {
  const r = await db.getFirstAsync<Row>('SELECT * FROM shifts WHERE id = ?', [id]);
  return r ? map(r) : null;
}

export async function listShifts(db: Db, limit = 60): Promise<Shift[]> {
  const rows = await db.getAllAsync<Row>(`SELECT * FROM shifts ORDER BY status = 'open' DESC, opened_at DESC LIMIT ?`, [limit]);
  return rows.map(map);
}

/** Opens the drawer with the cash already in it (the float). Only one shift can be open. */
export async function openShift(db: Db, input: { openingCash: Money; note?: string; prefix?: string }): Promise<number> {
  if (input.openingCash < 0) throw new Error('Opening cash cannot be negative');
  if (await currentShift(db)) throw new Error('A shift is already open. Close it first.');
  const seq = await db.getFirstAsync<{ n: number }>('SELECT COALESCE(MAX(id), 0) + 1 AS n FROM shifts', []);
  const number = `${input.prefix ?? 'SH-'}${String(seq?.n ?? 1).padStart(5, '0')}`;
  const res = await db.runAsync(`INSERT INTO shifts (number, status, opening_cash, note, opened_at) VALUES (?, 'open', ?, ?, ?)`, [
    number,
    input.openingCash,
    input.note?.trim() || null,
    nowIso(),
  ]);
  notifyChange('shifts');
  return res.lastInsertRowId;
}

/** Cash put in (more change) or taken out (to the bank, owner drawings) during an open shift. */
export async function addCashMove(db: Db, input: { direction: 'in' | 'out'; amount: Money; reason?: string }): Promise<void> {
  if (!(input.amount > 0)) throw new Error('Enter the amount');
  const shift = await currentShift(db);
  if (!shift) throw new Error('Open the cash drawer first');
  await db.runAsync('INSERT INTO cash_moves (shift_id, direction, amount, reason, created_at) VALUES (?, ?, ?, ?, ?)', [
    shift.id,
    input.direction,
    input.amount,
    input.reason?.trim() || null,
    nowIso(),
  ]);
  notifyChange('shifts');
}

export async function shiftReport(db: Db, shift: Shift, now: string = nowIso()): Promise<ShiftReport> {
  const moveRows = await db.getAllAsync<{ id: number; direction: 'in' | 'out'; amount: number; reason: string | null; created_at: string }>(
    'SELECT * FROM cash_moves WHERE shift_id = ? ORDER BY created_at',
    [shift.id],
  );
  const movesList = moveRows.map((m) => ({ id: m.id, direction: m.direction, amount: m.amount, reason: m.reason, createdAt: m.created_at }));
  // A closed shift reports what was counted at closing, whatever is recorded later.
  if (shift.status === 'closed' && shift.snapshot && shift.expectedCash != null) {
    return { shift, ...shift.snapshot, expectedCash: shift.expectedCash, moves: movesList };
  }
  const to = shift.closedAt ?? now;
  // A moment past "now" so payments recorded this very millisecond are included.
  const end = shift.closedAt ?? new Date(new Date(to).getTime() + 1).toISOString();
  const flows = await flowsByMethod(db, shift.openedAt, end);
  const cash = flows.cash;
  const sales = await db.getFirstAsync<{ n: number; total: number; credit: number }>(
    `SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS total,
            COALESCE(SUM(CASE WHEN party_id IS NOT NULL THEN MAX(total - paid, 0) ELSE 0 END), 0) AS credit
       FROM sales WHERE status = 'completed' AND created_at >= ? AND created_at < ?`,
    [shift.openedAt, end],
  );
  return {
    shift,
    cash,
    expectedCash: shift.openingCash + flowIn(cash) - flowOut(cash),
    methods: methodTotals(flows),
    sales: { count: sales?.n ?? 0, total: sales?.total ?? 0, onCredit: sales?.credit ?? 0 },
    moves: movesList,
  };
}

/** Closes the drawer with the cash counted; keeps expected, counted and the difference. */
export async function closeShift(db: Db, id: number, input: { countedCash: Money; note?: string }): Promise<ShiftReport> {
  if (input.countedCash < 0) throw new Error('Counted cash cannot be negative');
  const shift = await getShift(db, id);
  if (!shift) throw new Error('Shift not found');
  if (shift.status !== 'open') throw new Error('This shift is already closed');
  const closedAt = new Date(Date.now() + 1).toISOString();
  const report = await shiftReport(db, { ...shift, closedAt });
  const difference = input.countedCash - report.expectedCash;
  await db.runAsync(
    `UPDATE shifts SET status = 'closed', closed_at = ?, expected_cash = ?, counted_cash = ?, difference = ?,
            note = COALESCE(?, note), summary = ?,
            closed_by = (SELECT CAST(value AS INTEGER) FROM app_session WHERE key = 'staff_id') WHERE id = ?`,
    [
      closedAt,
      report.expectedCash,
      input.countedCash,
      difference,
      input.note?.trim() || null,
      JSON.stringify({ cash: report.cash, methods: report.methods, sales: report.sales }),
      id,
    ],
  );
  notifyChange('shifts');
  const closed = (await getShift(db, id)) as Shift;
  return { ...report, shift: closed };
}
