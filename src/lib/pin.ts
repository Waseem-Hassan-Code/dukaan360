import { sha256Hex } from './sha256';

/**
 * Staff PINs are stored only as salted, stretched hashes. A 4 to 6 digit PIN
 * can't be made strong; the lockout after wrong tries (see db/staff.ts) is
 * what really protects it. The goal is that the database or a backup file
 * never shows anyone's PIN.
 */
export const PIN_MIN = 4;
export const PIN_MAX = 6;
const ROUNDS = 1500;

/** Random hex. Uses the platform's secure random when it exists. */
export function randomHex(bytes = 16): string {
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  const a = new Uint8Array(bytes);
  if (c?.getRandomValues) c.getRandomValues(a);
  else for (let i = 0; i < bytes; i++) a[i] = Math.floor(Math.random() * 256);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function hashPin(pin: string, salt: string): string {
  let h = sha256Hex(`${salt}:${pin}`);
  for (let i = 1; i < ROUNDS; i++) h = sha256Hex(`${salt}${h}${pin}`);
  return h;
}

/** Compares without stopping at the first different character. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function verifyPin(pin: string, salt: string, hash: string): boolean {
  return safeEqual(hashPin(pin, salt), hash);
}

/** Why a PIN can't be used, or null if it's fine. */
export function pinProblem(pin: string): string | null {
  if (!/^\d+$/.test(pin)) return 'Use digits only';
  if (pin.length < PIN_MIN || pin.length > PIN_MAX) return `Use ${PIN_MIN} to ${PIN_MAX} digits`;
  if (/^(\d)\1+$/.test(pin)) return 'Avoid the same digit repeated';
  if ('0123456789'.includes(pin) || '9876543210'.includes(pin)) return 'Avoid a simple run like 1234';
  return null;
}

/**
 * Seconds a staff member must wait after `failed` wrong PINs in a row:
 * nothing for the first 4, then 30 s doubling up to 15 minutes.
 */
export function lockoutSeconds(failed: number): number {
  if (failed < 5) return 0;
  return Math.min(900, 30 * 2 ** (failed - 5));
}

/** Owner recovery code, e.g. "K7Q4-9XMP": letters and digits that can't be confused (no 0/O, 1/I/L). */
export function newRecoveryCode(): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const hex = randomHex(8);
  let code = '';
  for (let i = 0; i < 8; i++) code += alphabet[parseInt(hex.slice(i * 2, i * 2 + 2), 16) % alphabet.length];
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export function normaliseRecoveryCode(input: string): string {
  const s = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4)}` : s;
}
