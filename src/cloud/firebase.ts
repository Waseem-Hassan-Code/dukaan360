import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import * as FirebaseAuth from 'firebase/auth';
import {
  GoogleAuthProvider,
  deleteUser,
  getAuth,
  initializeAuth,
  reauthenticateWithCredential,
  signInWithCredential,
  signOut as fbSignOut,
  type Auth,
} from 'firebase/auth';
import { deleteDoc, doc, getFirestore, setDoc, type Firestore } from 'firebase/firestore';
import Storage from 'expo-sqlite/kv-store';
import { cloudConfigured, firebaseConfig } from './config';

/**
 * Optional. The backups themselves live in the shopkeeper's Google Drive;
 * Firebase only keeps a short note about them at users/{uid} (when the last
 * backup was made, its size, which phone), so the owner of the app can see
 * that backups are working. Signing in uses the same Google account, so
 * there is no separate password.
 */
let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let firestore: Firestore | null = null;

function ensure(): { auth: Auth; db: Firestore } {
  if (!cloudConfigured()) throw new Error('Firebase is not set up in this build.');
  if (!app) {
    app = getApps().length ? getApp() : initializeApp(firebaseConfig);
    // Keep the user signed in between app launches (stored with expo-sqlite, like the rest of the app).
    const rnPersistence = (FirebaseAuth as unknown as { getReactNativePersistence?: (s: unknown) => FirebaseAuth.Persistence }).getReactNativePersistence;
    try {
      auth = rnPersistence ? initializeAuth(app, { persistence: rnPersistence(Storage) }) : getAuth(app);
    } catch {
      auth = getAuth(app);
    }
    firestore = getFirestore(app);
  }
  return { auth: auth as Auth, db: firestore as Firestore };
}

/** Signs in to Firebase with the Google account. Returns the Firebase user id. */
export async function linkFirebase(googleIdToken: string): Promise<string> {
  const cred = await signInWithCredential(ensure().auth, GoogleAuthProvider.credential(googleIdToken));
  return cred.user.uid;
}

export function firebaseUid(): string | null {
  if (!cloudConfigured()) return null;
  try {
    return ensure().auth.currentUser?.uid ?? null;
  } catch {
    return null;
  }
}

export type BackupNote = {
  email: string;
  businessName: string | null;
  lastBackupAt: string;
  lastBackupBytes: number;
  lastBackupName: string;
  backupsKept: number;
  device: string | null;
  appVersion: string | null;
};

/** Saves the short note about the latest backup. Never the backup itself. */
export async function saveBackupNote(note: BackupNote): Promise<void> {
  const { auth: a, db } = ensure();
  const u = a.currentUser;
  if (!u) return;
  await setDoc(doc(db, 'users', u.uid), { ...note, updatedAt: new Date().toISOString() }, { merge: true });
}

export async function signOutFirebase(): Promise<void> {
  if (!cloudConfigured()) return;
  await fbSignOut(ensure().auth).catch(() => undefined);
}

/** Removes the note and the Firebase sign-in. Needs a fresh Google ID token. */
export async function deleteFirebaseAccount(googleIdToken: string | null): Promise<void> {
  if (!cloudConfigured()) return;
  const { auth: a, db } = ensure();
  let u = a.currentUser;
  if (!u && googleIdToken) {
    await linkFirebase(googleIdToken);
    u = a.currentUser;
  }
  if (!u) return;
  await deleteDoc(doc(db, 'users', u.uid)).catch(() => undefined);
  if (googleIdToken) await reauthenticateWithCredential(u, GoogleAuthProvider.credential(googleIdToken)).catch(() => undefined);
  await deleteUser(u);
}
