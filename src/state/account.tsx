import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import Constants from 'expo-constants';
import { useDb } from '@/db/hooks';
import { makeSnapshot } from '@/db/snapshot';
import { cloudConfigured } from '@/cloud/config';
import { downloadBackup, listBackups, removeAll, uploadBackup, KEEP_BACKUPS, type DriveBackup } from '@/cloud/drive';
import { cacheFile, connection, deviceDrive, toPath } from '@/cloud/driveDevice';
import { googleAvailable, googleRevoke, googleSignIn, googleSignOut, googleSilent, type GoogleUser } from '@/cloud/google';
import { deleteFirebaseAccount, firebaseUid, linkFirebase, saveBackupNote, signOutFirebase } from '@/cloud/firebase';
import { gunzip, gzip, isSqlite } from '@/lib/compress';
import { autoBackupBlocker } from '@/lib/backupSchedule';
import { friendlyError } from '@/lib/authErrors';
import { useSettings } from './settings';
import { t } from '@/i18n';

type Busy = 'connect' | 'backup' | 'download' | 'delete' | null;
type Stage = 'preparing' | 'uploading' | 'downloading' | 'checking' | null;

type AccountApi = {
  /** This build can use Google sign-in (the APK with a web client ID, not Expo Go). */
  available: boolean;
  /** Firebase is set up (.env); it only keeps a short note about the latest backup. */
  firebase: boolean;
  /** We know whether a Google account is connected. */
  ready: boolean;
  user: GoogleUser | null;
  busy: Busy;
  stage: Stage;
  /** 0 to 1 while uploading or downloading. */
  progress: number;
  /** The last automatic backup failed: the reason, shown on the Backup screen. */
  autoError: string | null;
  connect: () => Promise<GoogleUser>;
  disconnect: () => Promise<void>;
  /** Deletes every backup in Drive, the Firebase note and sign-in, and disconnects Google. Returns how many backups were deleted. */
  deleteEverything: () => Promise<number>;
  /** Asks Google again and checks it's the account this shop backs up to (owner PIN reset). */
  confirmOwner: () => Promise<void>;
  backupNow: () => Promise<DriveBackup>;
  /** No products, sales or customers on this phone yet (a new phone before restoring). */
  shopIsEmpty: () => Promise<boolean>;
  listBackups: () => Promise<DriveBackup[]>;
  /** Downloads and unpacks a backup; returns the local database path to restore with useRestoreSnapshot. */
  downloadForRestore: (b: DriveBackup) => Promise<string>;
};

const AccountContext = createContext<AccountApi | null>(null);

async function isEmpty(db: ReturnType<typeof useDb>): Promise<boolean> {
  const r = await db.getFirstAsync<{ n: number }>(
    'SELECT (SELECT COUNT(*) FROM products) + (SELECT COUNT(*) FROM sales) + (SELECT COUNT(*) FROM parties) AS n',
    [],
  );
  return (r?.n ?? 0) === 0;
}

export function AccountProvider({ children }: { children: ReactNode }) {
  const db = useDb();
  const { settings, update } = useSettings();
  const available = useMemo(() => googleAvailable(), []);
  const firebase = cloudConfigured();
  const [user, setUser] = useState<GoogleUser | null>(null);
  const [ready, setReady] = useState(!available);
  const [busy, setBusyState] = useState<Busy>(null);
  const [stage, setStage] = useState<Stage>(null);
  const [progress, setProgress] = useState(0);
  const [autoError, setAutoError] = useState<string | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const userRef = useRef(user);
  userRef.current = user;
  const busyRef = useRef<Busy>(null);
  const lastFailedRef = useRef<number | null>(null);

  const run = useCallback(async <T,>(kind: Exclude<Busy, null>, work: () => Promise<T>): Promise<T> => {
    if (busyRef.current) throw new Error(t('Please wait: a backup or restore is already running.'));
    busyRef.current = kind;
    setBusyState(kind);
    setProgress(0);
    try {
      return await work();
    } finally {
      busyRef.current = null;
      setBusyState(null);
      setStage(null);
    }
  }, []);

  // The Google account connected last time, without showing anything.
  useEffect(() => {
    if (!available) return;
    let alive = true;
    googleSilent()
      .then((u) => alive && setUser(u))
      .finally(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, [available]);

  const backupNow = useCallback(
    () =>
      run('backup', async () => {
        if (!userRef.current) throw new Error(t('Connect your Google account to back up.'));
        setStage('preparing');
        const s = settingsRef.current;
        const raw = cacheFile('dukaan360-backup.db');
        const packed = cacheFile('dukaan360-backup.db.gz');
        try {
          const info = await makeSnapshot(db, toPath(raw.uri), {
            settings: s as unknown as Record<string, unknown>,
            appVersion: Constants.expoConfig?.version ?? null,
          });
          const bytes = await raw.bytes();
          packed.create();
          await packed.write(gzip(bytes));
          raw.delete();
          setStage('uploading');
          const saved = await uploadBackup(
            deviceDrive,
            packed.uri,
            {
              createdAt: info.createdAt,
              schemaVersion: info.schemaVersion,
              appVersion: info.appVersion,
              device: Constants.deviceName ?? null,
              businessName: info.businessName,
              rawBytes: bytes.length,
              counts: info.counts,
            },
            { onProgress: setProgress },
          );
          update({ lastCloudBackupAt: info.createdAt, lastCloudBackupBytes: saved.bytes || null });
          setAutoError(null);
          lastFailedRef.current = null;
          if (firebase && firebaseUid() && userRef.current) {
            saveBackupNote({
              email: userRef.current.email,
              businessName: info.businessName,
              lastBackupAt: info.createdAt,
              lastBackupBytes: saved.bytes,
              lastBackupName: saved.name,
              backupsKept: KEEP_BACKUPS,
              device: Constants.deviceName ?? null,
              appVersion: info.appVersion,
            }).catch(() => undefined);
          }
          return saved;
        } finally {
          if (raw.exists) raw.delete();
          if (packed.exists) packed.delete();
        }
      }),
    [db, run, update, firebase],
  );

  // Automatic backups: shortly after the app opens and whenever it comes back to the front, if one is due.
  useEffect(() => {
    if (!user) return;
    const maybe = async () => {
      const s = settingsRef.current;
      if (!s.backupAsked || busyRef.current) return;
      const net = await connection();
      const blocker = autoBackupBlocker({
        frequency: s.backupFrequency,
        lastBackupAt: s.lastCloudBackupAt,
        lastFailedAt: lastFailedRef.current,
        wifiOnly: s.backupWifiOnly,
        onWifi: net.onWifi,
        online: net.online,
        now: Date.now(),
      });
      if (blocker) return;
      // A new phone that hasn't restored yet: an empty backup would push out a real one.
      if (await isEmpty(db)) return;
      try {
        await backupNow();
      } catch (e) {
        lastFailedRef.current = Date.now();
        setAutoError(friendlyError(e));
      }
    };
    const timer = setTimeout(maybe, 15_000);
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') setTimeout(maybe, 5_000);
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [user, backupNow, db]);

  const api = useMemo<AccountApi>(
    () => ({
      available,
      firebase,
      ready,
      user,
      busy,
      stage,
      progress,
      autoError,
      connect: () =>
        run('connect', async () => {
          const { user: u, idToken } = await googleSignIn();
          setUser(u);
          setAutoError(null);
          lastFailedRef.current = null;
          if (firebase && idToken) await linkFirebase(idToken).catch(() => undefined);
          return u;
        }),
      disconnect: async () => {
        await googleSignOut();
        await signOutFirebase();
        setUser(null);
        setAutoError(null);
      },
      deleteEverything: () =>
        run('delete', async () => {
          const n = await removeAll(deviceDrive);
          if (firebase) {
            // Firebase wants a fresh sign-in before an account is deleted.
            const fresh = await googleSignIn().catch(() => null);
            await deleteFirebaseAccount(fresh?.idToken ?? null).catch(() => undefined);
          }
          await googleRevoke();
          setUser(null);
          setAutoError(null);
          update({ lastCloudBackupAt: null, lastCloudBackupBytes: null });
          return n;
        }),
      confirmOwner: async () => {
        const expected = userRef.current?.email;
        if (!expected) throw new Error(t('Connect your Google account first.'));
        const { user: u } = await googleSignIn();
        if (u.email.toLowerCase() !== expected.toLowerCase()) {
          throw new Error(t('Choose the Google account this shop backs up to: {email}', { email: expected }));
        }
      },
      backupNow,
      shopIsEmpty: () => isEmpty(db),
      listBackups: async () => (userRef.current ? listBackups(deviceDrive) : []),
      downloadForRestore: (b) =>
        run('download', async () => {
          const packed = cacheFile('dukaan360-restore.db.gz');
          const plain = cacheFile('dukaan360-restore.db');
          try {
            setStage('downloading');
            await downloadBackup(deviceDrive, b, packed.uri, setProgress);
            setStage('checking');
            const data = gunzip(await packed.bytes());
            if (!isSqlite(data)) throw new Error(t('This file is not a Dukaan360 backup.'));
            plain.create();
            await plain.write(data);
            return toPath(plain.uri);
          } finally {
            if (packed.exists) packed.delete();
          }
        }),
    }),
    [available, firebase, ready, user, busy, stage, progress, autoError, run, backupNow, update, db],
  );

  return <AccountContext.Provider value={api}>{children}</AccountContext.Provider>;
}

export function useAccount(): AccountApi {
  const v = useContext(AccountContext);
  if (!v) throw new Error('useAccount outside AccountProvider');
  return v;
}
