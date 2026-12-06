export type BackupFrequency = 'daily' | 'weekly' | 'manual';

const DAY = 86_400_000;
export const INTERVAL_MS: Record<BackupFrequency, number | null> = { daily: DAY, weekly: 7 * DAY, manual: null };
/** After a failed automatic backup, wait this long before trying again by itself. */
export const RETRY_AFTER_MS = 3_600_000;

export type ScheduleInput = {
  frequency: BackupFrequency;
  lastBackupAt: string | null;
  lastFailedAt: number | null;
  wifiOnly: boolean;
  /** null when the connection type is unknown. */
  onWifi: boolean | null;
  online: boolean | null;
  now: number;
};

/** Why an automatic backup should not run now, or null when it should. */
export function autoBackupBlocker(s: ScheduleInput): 'manual' | 'not-due' | 'retry-later' | 'offline' | 'wifi-only' | null {
  const every = INTERVAL_MS[s.frequency];
  if (every == null) return 'manual';
  const last = s.lastBackupAt ? Date.parse(s.lastBackupAt) : 0;
  // A clock moved backwards (last backup "in the future") counts as due.
  if (last && last <= s.now && s.now - last < every) return 'not-due';
  if (s.lastFailedAt && s.now - s.lastFailedAt < RETRY_AFTER_MS) return 'retry-later';
  if (s.online === false) return 'offline';
  if (s.wifiOnly && s.onWifi === false) return 'wifi-only';
  return null;
}

/** When the next automatic backup is due (ISO), or null for manual. */
export function nextBackupAt(frequency: BackupFrequency, lastBackupAt: string | null, now: number): string | null {
  const every = INTERVAL_MS[frequency];
  if (every == null) return null;
  const last = lastBackupAt ? Date.parse(lastBackupAt) : 0;
  return new Date(Math.max(now, last + every)).toISOString();
}

/** "1.2 MB" */
export function formatBytes(n: number | null | undefined): string {
  if (!n || n < 0) return '0 KB';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}
