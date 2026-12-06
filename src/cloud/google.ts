import { NativeModules, TurboModuleRegistry } from 'react-native';
import { DRIVE_SCOPE } from './drive';
import { googleWebClientId } from './config';

/**
 * Google sign-in for Drive backups (@react-native-google-signin/google-signin).
 * It is a native module, so it works in the installed APK (or a development
 * build) but not in Expo Go; there `googleAvailable()` is false and the
 * Backup screen explains why.
 */
export type GoogleUser = { id: string; email: string; name: string | null; photo: string | null };

type NativeUser = { idToken?: string | null; scopes?: string[]; user: { id: string; email: string; name?: string | null; photo?: string | null } };
type Wrapped = { type: string; data: NativeUser | null };
type GoogleSigninModule = {
  configure(o: { webClientId?: string; scopes?: string[]; offlineAccess?: boolean }): void;
  hasPlayServices(o?: { showPlayServicesUpdateDialog?: boolean }): Promise<boolean>;
  signIn(): Promise<NativeUser | Wrapped>;
  signInSilently(): Promise<NativeUser | Wrapped>;
  addScopes?(o: { scopes: string[] }): Promise<NativeUser | Wrapped | null>;
  getTokens(): Promise<{ accessToken: string; idToken: string }>;
  clearCachedAccessToken(token: string): Promise<null>;
  getCurrentUser(): NativeUser | null | Promise<NativeUser | null>;
  signOut(): Promise<null>;
  revokeAccess(): Promise<null>;
};
type Native = { GoogleSignin: GoogleSigninModule; statusCodes: Record<string, string> };

let native: Native | null | undefined;
let configured = false;
let lastToken: string | null = null;

/** The native half of the package, without loading the JS half (which throws when it's missing). */
function nativeInstalled(): boolean {
  try {
    return !!(TurboModuleRegistry.get?.('RNGoogleSignin') ?? (NativeModules as Record<string, unknown>).RNGoogleSignin);
  } catch {
    return false;
  }
}

function load(): Native | null {
  if (native !== undefined) return native;
  // Expo Go has no Google sign-in native code. Requiring the package there reports a red-screen
  // error even inside try/catch (React Native reports errors thrown while a module loads), so check first.
  if (!nativeInstalled()) {
    native = null;
    return null;
  }
  try {
    // Loaded lazily: requiring it in Expo Go throws because the native code is missing.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    native = require('@react-native-google-signin/google-signin') as Native;
    if (!native?.GoogleSignin?.signIn) native = null;
  } catch {
    native = null;
  }
  return native;
}

/** True when this build has Google sign-in (the APK, not Expo Go) and a web client ID in .env. */
export function googleAvailable(): boolean {
  return !!googleWebClientId() && !!load();
}

function lib(): GoogleSigninModule {
  const n = load();
  if (!n) throw new GoogleError('unavailable');
  if (!configured) {
    n.GoogleSignin.configure({ webClientId: googleWebClientId(), scopes: [DRIVE_SCOPE], offlineAccess: false });
    configured = true;
  }
  return n.GoogleSignin;
}

export class GoogleError extends Error {
  constructor(readonly code: 'unavailable' | 'cancelled' | 'in-progress' | 'play-services' | 'not-signed-in' | 'no-drive-permission' | 'setup' | 'network' | 'other', message?: string) {
    super(message ?? code);
    this.name = 'GoogleError';
  }
}

function wrapError(e: unknown): GoogleError {
  if (e instanceof GoogleError) return e;
  const codes = load()?.statusCodes ?? {};
  const code = String((e as { code?: unknown })?.code ?? '');
  const msg = e instanceof Error ? e.message : String(e);
  if (code && code === codes.SIGN_IN_CANCELLED) return new GoogleError('cancelled', msg);
  if (code && code === codes.IN_PROGRESS) return new GoogleError('in-progress', msg);
  if (code && code === codes.PLAY_SERVICES_NOT_AVAILABLE) return new GoogleError('play-services', msg);
  if (code && code === codes.SIGN_IN_REQUIRED) return new GoogleError('not-signed-in', msg);
  // 10 = DEVELOPER_ERROR: the APK's SHA-1 or the web client ID doesn't match the Google Cloud project.
  if (code === '10' || /DEVELOPER_ERROR/i.test(msg)) return new GoogleError('setup', msg);
  if (code === '7' || /NETWORK_ERROR|network/i.test(msg)) return new GoogleError('network', msg);
  if (code === '12501') return new GoogleError('cancelled', msg);
  return new GoogleError('other', msg);
}

/** Newer versions return { type, data }; older ones return the user or throw. */
function unwrap(r: NativeUser | Wrapped | null): NativeUser | null {
  if (!r) return null;
  if ('type' in r && 'data' in r && !('user' in r)) {
    if (r.type === 'cancelled') throw new GoogleError('cancelled');
    return r.data;
  }
  return r as NativeUser;
}

const toUser = (u: NativeUser): GoogleUser => ({ id: u.user.id, email: u.user.email, name: u.user.name ?? null, photo: u.user.photo ?? null });

async function ensureDriveScope(g: GoogleSigninModule, u: NativeUser): Promise<NativeUser> {
  if (!u.scopes || u.scopes.includes(DRIVE_SCOPE)) return u;
  if (!g.addScopes) return u;
  const again = unwrap(await g.addScopes({ scopes: [DRIVE_SCOPE] }));
  if (!again || (again.scopes && !again.scopes.includes(DRIVE_SCOPE))) throw new GoogleError('no-drive-permission');
  return again;
}

/** Shows Google's account picker. Returns the user and an ID token (for linking Firebase). */
export async function googleSignIn(): Promise<{ user: GoogleUser; idToken: string | null }> {
  const g = lib();
  try {
    await g.hasPlayServices({ showPlayServicesUpdateDialog: true });
    let u = unwrap(await g.signIn());
    if (!u) throw new GoogleError('cancelled');
    u = await ensureDriveScope(g, u);
    // Prove Drive access now, so a missing permission shows up here and not at the first backup.
    await googleAccessToken(false);
    return { user: toUser(u), idToken: u.idToken ?? null };
  } catch (e) {
    throw wrapError(e);
  }
}

/** The account signed in last time, without showing anything; null if none. */
export async function googleSilent(): Promise<GoogleUser | null> {
  if (!googleAvailable()) return null;
  const g = lib();
  try {
    const u = unwrap(await g.signInSilently());
    return u?.user ? toUser(u) : null;
  } catch {
    return null;
  }
}

/** A Google access token for Drive. `fresh` drops the cached one first (after a 401). */
export async function googleAccessToken(fresh: boolean): Promise<string> {
  const g = lib();
  try {
    if (fresh && lastToken) await g.clearCachedAccessToken(lastToken).catch(() => null);
    let tokens: { accessToken: string };
    try {
      tokens = await g.getTokens();
    } catch {
      // After an app restart the native side may need a silent sign-in first.
      const u = unwrap(await g.signInSilently());
      if (!u) throw new GoogleError('not-signed-in');
      tokens = await g.getTokens();
    }
    lastToken = tokens.accessToken;
    return tokens.accessToken;
  } catch (e) {
    throw wrapError(e);
  }
}

/** A fresh ID token for the signed-in account (used to prove it's the owner). */
export async function googleFreshIdToken(): Promise<{ user: GoogleUser; idToken: string | null }> {
  return googleSignIn();
}

export async function googleSignOut(): Promise<void> {
  const n = load();
  if (!n) return;
  lastToken = null;
  await lib().signOut().catch(() => null);
}

/** Removes Dukaan360's access to the Google account. Delete the backups first if they should go too. */
export async function googleRevoke(): Promise<void> {
  const n = load();
  if (!n) return;
  lastToken = null;
  await lib().revokeAccess().catch(() => null);
  await lib().signOut().catch(() => null);
}
