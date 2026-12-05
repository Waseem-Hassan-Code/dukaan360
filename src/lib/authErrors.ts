import { t } from '../i18n/core';
/** Plain-language messages for Firebase Auth and Firestore error codes. */
const MESSAGES: Record<string, string> = {
  'auth/invalid-email': 'That email address doesn’t look right.',
  'auth/missing-email': 'Enter your email address.',
  'auth/missing-password': 'Enter your password.',
  'auth/user-disabled': 'This account has been turned off. Contact support.',
  'auth/user-not-found': 'Email or password is wrong.',
  'auth/wrong-password': 'Email or password is wrong.',
  'auth/invalid-credential': 'Email or password is wrong.',
  'auth/invalid-login-credentials': 'Email or password is wrong.',
  'auth/email-already-in-use': 'An account with this email already exists. Sign in instead.',
  'auth/weak-password': 'Choose a longer password: at least 8 characters.',
  'auth/password-does-not-meet-requirements': 'Choose a stronger password: at least 8 characters with letters and numbers.',
  'auth/too-many-requests': 'Too many tries. Wait a few minutes and try again.',
  'auth/network-request-failed': 'No internet connection. Check it and try again.',
  'auth/requires-recent-login': 'For your safety, enter your password again first.',
  'auth/operation-not-allowed': 'Email sign-in is not turned on in the Firebase project yet.',
  'auth/invalid-api-key': 'The Firebase settings in this app are wrong. Check the .env file.',
  'auth/api-key-not-valid.-please-pass-a-valid-api-key.': 'The Firebase settings in this app are wrong. Check the .env file.',
  'auth/app-not-authorized': 'This app isn’t allowed to use the Firebase project. Check the .env file.',
  'auth/expired-action-code': 'That link has expired. Ask for a new one.',
  'permission-denied': 'The cloud refused this. Check the Firestore security rules.',
  unavailable: 'The cloud can’t be reached right now. Check your internet and try again.',
  'deadline-exceeded': 'The cloud took too long to answer. Try again.',
  'resource-exhausted': 'Cloud storage limit reached for today. Try again tomorrow.',
  unauthenticated: 'Please sign in again.',
};

export function friendlyError(e: unknown, fallback = 'Something went wrong. Try again.'): string {
  const code = (e as { code?: unknown })?.code;
  if (typeof code === 'string') {
    const key = code.replace(/^firestore\//, '');
    if (MESSAGES[key]) return t(MESSAGES[key]);
  }
  const msg = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
  const inMsg = /\((auth\/[a-z-.]+)\)/.exec(msg)?.[1];
  if (inMsg && MESSAGES[inMsg]) return t(MESSAGES[inMsg]);
  return msg && !/^Firebase:/i.test(msg) ? t(msg) : t(fallback);
}

/** Firebase asks for 6+ characters; we ask for 8 with a letter and a digit. */
export function passwordProblem(pw: string): string | null {
  if (pw.length < 8) return 'At least 8 characters';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Use letters and numbers';
  return null;
}

export function emailProblem(email: string): string | null {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim()) ? null : 'Enter a valid email';
}
