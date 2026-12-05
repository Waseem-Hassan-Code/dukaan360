import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { useDb } from '@/db/hooks';
import { audit, createStaff, getStaff, listStaff, setActor, type Staff } from '@/db/staff';
import { changeVersion, subscribeChanges } from '@/db/changes';
import { can as canDo, type Permission } from '@/lib/permissions';
import { hashPin, newRecoveryCode, randomHex } from '@/lib/pin';
import { useSettings } from './settings';

type ApprovalRequest = { perm: Permission; what: string; resolve: (ok: boolean) => void };

type StaffApi = {
  /** Staff & PIN lock is on. */
  enabled: boolean;
  /** Who is using the app; null when the feature is off or the app is locked. */
  current: Staff | null;
  locked: boolean;
  staff: Staff[];
  /** True when the current person may do this (always true with staff off). */
  can: (perm: Permission) => boolean;
  /**
   * For an action that needs a permission: resolves true straight away if the
   * current person has it, otherwise asks someone who has it for their PIN.
   */
  allow: (perm: Permission, what: string) => Promise<boolean>;
  lock: () => void;
  unlockAs: (s: Staff) => Promise<void>;
  /** Turns staff on with the first owner; returns the recovery code to write down. */
  enable: (owner: { name: string; pin: string }) => Promise<string>;
  disable: () => Promise<void>;
  /** A new recovery code (the old one stops working). */
  newRecovery: () => string;
  approval: ApprovalRequest | null;
  settleApproval: (approver: Staff | null) => void;
  /** After a restore: who is signed in no longer applies. */
  afterRestore: () => void;
};

const StaffContext = createContext<StaffApi | null>(null);

export function StaffProvider({ children }: { children: ReactNode }) {
  const db = useDb();
  const { settings, update } = useSettings();
  const enabled = settings.staffEnabled;
  const [staff, setStaff] = useState<Staff[]>([]);
  const [current, setCurrent] = useState<Staff | null>(null);
  const [locked, setLocked] = useState(enabled);
  const [approval, setApproval] = useState<ApprovalRequest | null>(null);
  const backgroundAt = useRef<number | null>(null);
  const opts = useMemo(
    () => ({ cashierCanDiscount: settings.cashierCanDiscount, cashierCanReturn: settings.cashierCanReturn }),
    [settings.cashierCanDiscount, settings.cashierCanReturn],
  );

  const reload = useCallback(async () => {
    const list = await listStaff(db);
    setStaff(list);
    return list;
  }, [db]);

  useEffect(() => {
    reload().then((list) => {
      // Staff turned on but nobody to sign in as (e.g. after restoring an old backup): turn it off.
      if (enabled && !list.some((s) => s.role === 'owner')) update({ staffEnabled: false });
    });
    let seen = changeVersion(['staff']);
    return subscribeChanges(() => {
      const v = changeVersion(['staff']);
      if (v !== seen) {
        seen = v;
        reload();
      }
    });
  }, [reload, enabled, update]);

  // Keep the signed-in person's details fresh (renamed, role changed, removed).
  useEffect(() => {
    if (!current) return;
    const fresh = staff.find((s) => s.id === current.id);
    if (!fresh) {
      setCurrent(null);
      setLocked(true);
      setActor(db, null).catch(() => undefined);
    } else if (fresh.name !== current.name || fresh.role !== current.role) setCurrent(fresh);
  }, [staff, current, db]);

  useEffect(() => {
    if (!enabled) {
      setLocked(false);
      setCurrent(null);
      setActor(db, null).catch(() => undefined);
    }
  }, [enabled, db]);

  const lock = useCallback(() => {
    if (!enabled) return;
    setLocked(true);
    setCurrent(null);
    setActor(db, null).catch(() => undefined);
  }, [enabled, db]);

  // Lock after the app has been away for the chosen time.
  useEffect(() => {
    if (!enabled) return;
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'background' || st === 'inactive') {
        if (backgroundAt.current == null) backgroundAt.current = Date.now();
        return;
      }
      if (st === 'active') {
        const away = backgroundAt.current != null ? Date.now() - backgroundAt.current : 0;
        backgroundAt.current = null;
        const limit = settings.lockAfterMinutes;
        if (limit >= 0 && away >= limit * 60_000) lock();
      }
    });
    return () => sub.remove();
  }, [enabled, settings.lockAfterMinutes, lock]);

  const unlockAs = useCallback(
    async (s: Staff) => {
      await setActor(db, s.id);
      setCurrent((await getStaff(db, s.id)) ?? s);
      setLocked(false);
    },
    [db],
  );

  const can = useCallback((perm: Permission) => !enabled || canDo(current?.role, perm, opts), [enabled, current, opts]);

  const allow = useCallback(
    (perm: Permission, what: string) => {
      if (!enabled || canDo(current?.role, perm, opts)) return Promise.resolve(true);
      return new Promise<boolean>((resolve) => setApproval({ perm, what, resolve }));
    },
    [enabled, current, opts],
  );

  const settleApproval = useCallback(
    (approver: Staff | null) => {
      setApproval((a) => {
        if (a) {
          if (approver) audit(db, 'approval', a.what, approver.id).catch(() => undefined);
          a.resolve(!!approver);
        }
        return null;
      });
    },
    [db],
  );

  const newRecovery = useCallback(() => {
    const code = newRecoveryCode();
    const salt = randomHex();
    update({ staffRecoveryHash: hashPin(code, salt), staffRecoverySalt: salt });
    return code;
  }, [update]);

  const enable = useCallback(
    async (owner: { name: string; pin: string }) => {
      const existing = (await listStaff(db)).find((s) => s.role === 'owner');
      const id = existing ? existing.id : await createStaff(db, { name: owner.name, role: 'owner', pin: owner.pin });
      const code = newRecovery();
      await setActor(db, id);
      await audit(db, 'staff.on');
      setCurrent(await getStaff(db, id));
      setLocked(false);
      update({ staffEnabled: true });
      await reload();
      return code;
    },
    [db, newRecovery, update, reload],
  );

  const disable = useCallback(async () => {
    await audit(db, 'staff.off');
    update({ staffEnabled: false });
  }, [db, update]);

  const afterRestore = useCallback(() => {
    reload();
    if (enabled) lock();
  }, [reload, enabled, lock]);

  const api = useMemo<StaffApi>(
    () => ({ enabled, current, locked: enabled && locked, staff, can, allow, lock, unlockAs, enable, disable, newRecovery, approval, settleApproval, afterRestore }),
    [enabled, current, locked, staff, can, allow, lock, unlockAs, enable, disable, newRecovery, approval, settleApproval, afterRestore],
  );
  return <StaffContext.Provider value={api}>{children}</StaffContext.Provider>;
}

export function useStaff(): StaffApi {
  const v = useContext(StaffContext);
  if (!v) throw new Error('useStaff outside StaffProvider');
  return v;
}
