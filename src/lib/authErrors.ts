import { t } from '../i18n/core';

/**
 * Plain-language messages for Google sign-in, Google Drive and Firebase
 * errors. Works on the error objects themselves (no imports of the native
 * modules), so it is safe everywhere and easy to test.
 */
const GOOGLE: Record<string, string> = {
  unavailable: 'Google sign-in works in the installed app, not in Expo Go.',
  cancelled: 'Google sign-in was cancelled.',
  'in-progress': 'Google sign-in is already open.',
  'play-services': 'Update Google Play services on this phone, then try again.',
  'not-signed-in': 'Connect your Google account again.',
  'no-drive-permission': 'Allow Dukaan360 to keep its backups in your Google Drive (tick the box on the Google screen).',
  setup: 'Google sign-in is not set up for this app yet (SHA-1 or web client ID). See the README.',
  network: 'No internet connection. Check it and try again.',
};

const DRIVE: Record<string, string> = {
  storageQuotaExceeded: 'Your Google Drive is full. Free up space or buy more storage, then back up again.',
  quotaExceeded: 'Your Google Drive is full. Free up space or buy more storage, then back up again.',
  insufficientPermissions: 'Allow Dukaan360 to keep its backups in your Google Drive (tick the box on the Google screen).',
  ACCESS_TOKEN_SCOPE_INSUFFICIENT: 'Allow Dukaan360 to keep its backups in your Google Drive (tick the box on the Google screen).',
  accessNotConfigured: 'The Google Drive API is not turned on in the Google Cloud project. See the README.',
  SERVICE_DISABLED: 'The Google Drive API is not turned on in the Google Cloud project. See the README.',
  userRateLimitExceeded: 'Google Drive is busy. Try again in a minute.',
  rateLimitExceeded: 'Google Drive is busy. Try again in a minute.',
  notFound: 'This backup is no longer in Google Drive.',
  checksum: 'The backup was damaged on the way. Try again.',
  UNAUTHENTICATED: 'Connect your Google account again.',
};

const FIREBASE: Record<string, string> = {
  'auth/network-request-failed': 'No internet connection. Check it and try again.',
  'auth/too-many-requests': 'Too many tries. Wait a few minutes and try again.',
  'auth/user-disabled': 'This account has been turned off. Contact support.',
  'auth/operation-not-allowed': 'Google sign-in is not turned on in the Firebase project yet.',
  'auth/invalid-api-key': 'The Firebase settings in this app are wrong. Check the .env file.',
  'auth/app-not-authorized': 'This app isn’t allowed to use the Firebase project. Check the .env file.',
  'auth/invalid-credential': 'Google sign-in did not work. Try again.',
  'permission-denied': 'The cloud refused this. Check the Firestore security rules.',
  unavailable: 'The cloud can’t be reached right now. Check your internet and try again.',
};

export function friendlyError(e: unknown, fallback = 'Something went wrong. Try again.'): string {
  const err = e as { name?: unknown; code?: unknown; reason?: unknown; status?: unknown } | null;
  const name = typeof err?.name === 'string' ? err.name : '';
  if (name === 'GoogleError' && typeof err?.code === 'string' && GOOGLE[err.code]) return t(GOOGLE[err.code]);
  if (name === 'DriveError') {
    if (typeof err?.reason === 'string' && DRIVE[err.reason]) return t(DRIVE[err.reason]);
    if (err?.status === 401) return t(DRIVE.UNAUTHENTICATED);
    if (typeof err?.status === 'number' && err.status >= 500) return t('Google Drive is busy. Try again in a minute.');
  }
  if (typeof err?.code === 'string') {
    const key = err.code.replace(/^firestore\//, '');
    if (FIREBASE[key]) return t(FIREBASE[key]);
  }
  const msg = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  const inMsg = /\((auth\/[a-z-.]+)\)/.exec(msg)?.[1];
  if (inMsg && FIREBASE[inMsg]) return t(FIREBASE[inMsg]);
  if (/network request failed|failed to fetch|unable to resolve host|timeout/i.test(msg)) return t('No internet connection. Check it and try again.');
  return msg && !/^(Firebase:|Google Drive error)/i.test(msg) ? t(msg) : t(fallback);
}
