import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import Constants from 'expo-constants';
import { useDb } from '@/db/hooks';
import { createBackup } from '@/db/backup';
import { cloudConfigured } from '@/cloud/config';
import {
  confirmPassword,
  deleteAccount as fbDeleteAccount,
  firestoreStore,
  refreshUser,
  resendVerification,
  resetPassword,
  signIn as fbSignIn,
  signOut as fbSignOut,
  signUp as fbSignUp,
  watchUser,
  type CloudUser,
} from '@/cloud/firebase';
import { downloadCloudBackup, listCloudBackups, uploadCloudBackup, type CloudBackupMeta } from '@/cloud/backupService';
import { useSettings } from './settings';
import { t } from '@/i18n';

const DAY = 86_400_000;

type AccountApi = {
  /** The build has Firebase settings (.env). */
  configured: boolean;
  /** Firebase has told us whether someone is signed in. */
  ready: boolean;
  user: CloudUser | null;
  busy: 'backup' | 'download' | null;
  /** Upload progress, 0 to 1, while backing up or downloading. */
  progress: number;
  signUp: (email: string, password: string, name: string) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  refresh: () => Promise<void>;
  confirmPassword: (password: string) => Promise<void>;
  deleteAccount: (password: string) => Promise<void>;
  backupNow: () => Promise<CloudBackupMeta>;
  listBackups: () => Promise<CloudBackupMeta[]>;
  /** The backup file's text, checked; restore it with useRestore. */
  download: (meta: CloudBackupMeta) => Promise<string>;
};

const AccountContext = createContext<AccountApi | null>(null);

export function AccountProvider({ children }: { children: ReactNode }) {
  const db = useDb();
  const { settings, update } = useSettings();
  const configured = cloudConfigured();
  const [user, setUser] = useState<CloudUser | null>(null);
  const [ready, setReady] = useState(!configured);
  const [busy, setBusy] = useState<AccountApi['busy']>(null);
  const [progress, setProgress] = useState(0);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const busyRef = useRef(false);

  useEffect(() => {
    if (!configured) return;
    try {
      return watchUser((u) => {
        setUser(u);
        setReady(true);
      });
    } catch {
      setReady(true);
      return undefined;
    }
  }, [configured]);

  const backupNow = useCallback(async () => {
    if (!user) throw new Error(t('Sign in to back up to the cloud.'));
    if (busyRef.current) throw new Error(t('A backup is already running.'));
    busyRef.current = true;
    setBusy('backup');
    setProgress(0);
    try {
      const s = settingsRef.current;
      const backup = await createBackup(db, { settings: s as unknown as Record<string, unknown>, appVersion: Constants.expoConfig?.version ?? null });
      const meta = await uploadCloudBackup(firestoreStore, user.uid, backup, {
        deviceName: Constants.deviceName ?? null,
        onProgress: (d, total) => setProgress(d / total),
      });
      update({ lastCloudBackupAt: meta.createdAt });
      return meta;
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }, [db, user, update]);

  // Daily automatic backup while signed in: shortly after opening the app and when it comes back to the front.
  useEffect(() => {
    if (!user) return;
    const maybe = () => {
      const s = settingsRef.current;
      if (!s.autoCloudBackup || busyRef.current) return;
      const last = s.lastCloudBackupAt ? new Date(s.lastCloudBackupAt).getTime() : 0;
      if (Date.now() - last < DAY) return;
      backupNow().catch(() => undefined);
    };
    const timer = setTimeout(maybe, 15_000);
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') setTimeout(maybe, 5_000);
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [user, backupNow]);

  const api = useMemo<AccountApi>(
    () => ({
      configured,
      ready,
      user,
      busy,
      progress,
      signUp: async (email, password, name) => {
        setUser(await fbSignUp(email, password, name, settingsRef.current.businessName));
      },
      signIn: async (email, password) => {
        setUser(await fbSignIn(email, password));
      },
      signOut: async () => {
        await fbSignOut();
        setUser(null);
      },
      resetPassword,
      resendVerification,
      refresh: async () => {
        setUser(await refreshUser());
      },
      confirmPassword,
      deleteAccount: async (password) => {
        await fbDeleteAccount(password);
        setUser(null);
        update({ lastCloudBackupAt: null });
      },
      backupNow,
      listBackups: async () => {
        if (!user) return [];
        return listCloudBackups(firestoreStore, user.uid);
      },
      download: async (meta) => {
        if (!user) throw new Error(t('Sign in first.'));
        setBusy('download');
        setProgress(0);
        try {
          return await downloadCloudBackup(firestoreStore, user.uid, meta, (d, value) => setProgress(d / value));
        } finally {
          setBusy(null);
        }
      },
    }),
    [configured, ready, user, busy, progress, backupNow, update],
  );

  return <AccountContext.Provider value={api}>{children}</AccountContext.Provider>;
}

export function useAccount(): AccountApi {
  const v = useContext(AccountContext);
  if (!v) throw new Error('useAccount outside AccountProvider');
  return v;
}
