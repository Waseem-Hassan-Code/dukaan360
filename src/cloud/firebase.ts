import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import * as FirebaseAuth from 'firebase/auth';
import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  deleteUser,
  getAuth,
  initializeAuth,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
  updateProfile,
  type Auth,
  type User,
} from 'firebase/auth';
import { collection, deleteDoc, doc, getDoc, getDocs, getFirestore, query, setDoc, where, writeBatch, type Firestore } from 'firebase/firestore';
import Storage from 'expo-sqlite/kv-store';
import { cloudConfigured, firebaseConfig } from './config';
import { deleteAllCloudBackups, type CloudBackupMeta, type CloudBackupStore } from './backupService';

export type CloudUser = { uid: string; email: string; name: string | null; verified: boolean };

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let firestore: Firestore | null = null;

function ensure(): { auth: Auth; db: Firestore } {
  if (!cloudConfigured()) throw new Error('Cloud account is not set up in this build yet.');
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

const toUser = (u: User | null): CloudUser | null =>
  u ? { uid: u.uid, email: u.email ?? '', name: u.displayName ?? null, verified: u.emailVerified } : null;

export function watchUser(cb: (u: CloudUser | null) => void): () => void {
  if (!cloudConfigured()) {
    cb(null);
    return () => undefined;
  }
  return onAuthStateChanged(ensure().auth, (u) => cb(toUser(u)));
}

export async function signUp(email: string, password: string, name: string, businessName: string): Promise<CloudUser> {
  const { auth: a, db } = ensure();
  const cred = await createUserWithEmailAndPassword(a, email.trim(), password);
  if (name.trim()) await updateProfile(cred.user, { displayName: name.trim() });
  await sendEmailVerification(cred.user).catch(() => undefined);
  await setDoc(doc(db, 'users', cred.user.uid), { email: cred.user.email, name: name.trim() || null, businessName: businessName || null, createdAt: new Date().toISOString() });
  return toUser(cred.user) as CloudUser;
}

export async function signIn(email: string, password: string): Promise<CloudUser> {
  const cred = await signInWithEmailAndPassword(ensure().auth, email.trim(), password);
  return toUser(cred.user) as CloudUser;
}

export async function signOut(): Promise<void> {
  await fbSignOut(ensure().auth);
}

export async function resetPassword(email: string): Promise<void> {
  await sendPasswordResetEmail(ensure().auth, email.trim());
}

export async function resendVerification(): Promise<void> {
  const u = ensure().auth.currentUser;
  if (u) await sendEmailVerification(u);
}

/** Re-reads the user from Firebase (after they tap the link in the verification email). */
export async function refreshUser(): Promise<CloudUser | null> {
  const u = ensure().auth.currentUser;
  if (!u) return null;
  await reload(u);
  return toUser(ensure().auth.currentUser);
}

/** Checks the password again; Firebase requires this before deleting an account. */
export async function confirmPassword(password: string): Promise<void> {
  const u = ensure().auth.currentUser;
  if (!u?.email) throw new Error('Please sign in again.');
  await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, password));
}

/**
 * Permanently deletes the account: every cloud backup, the profile, then the
 * sign-in itself. Data on this phone is not touched.
 */
export async function deleteAccount(password: string): Promise<void> {
  const { auth: a, db } = ensure();
  const u = a.currentUser;
  if (!u) throw new Error('Please sign in again.');
  await confirmPassword(password);
  await deleteAllCloudBackups(firestoreStore, u.uid);
  await deleteDoc(doc(db, 'users', u.uid)).catch(() => undefined);
  await deleteUser(u);
}

const pad = (i: number) => String(i).padStart(4, '0');

/** Backups at users/{uid}/backups/{id}, their pieces at …/{id}/chunks/{0000…}. */
export const firestoreStore: CloudBackupStore = {
  async putChunk(uid, backupId, index, data) {
    await setDoc(doc(ensure().db, 'users', uid, 'backups', backupId, 'chunks', pad(index)), { i: index, data });
  },
  async putMeta(uid, meta) {
    const { db } = ensure();
    await setDoc(doc(db, 'users', uid, 'backups', meta.id), { ...meta, complete: true });
    await setDoc(doc(db, 'users', uid), { lastBackupAt: meta.createdAt, businessName: meta.businessName }, { merge: true });
  },
  async listMeta(uid) {
    const snap = await getDocs(query(collection(ensure().db, 'users', uid, 'backups'), where('complete', '==', true)));
    return snap.docs.map((d) => {
      const x = d.data() as CloudBackupMeta & { complete?: boolean };
      return { ...x, id: d.id };
    });
  },
  async getChunk(uid, backupId, index) {
    const s = await getDoc(doc(ensure().db, 'users', uid, 'backups', backupId, 'chunks', pad(index)));
    return s.exists() ? ((s.data() as { data?: string }).data ?? null) : null;
  },
  async deleteBackup(uid, backupId, chunks) {
    const { db } = ensure();
    // Meta first, so a half-deleted backup is never listed.
    await deleteDoc(doc(db, 'users', uid, 'backups', backupId));
    for (let start = 0; start < chunks; start += 400) {
      const batch = writeBatch(db);
      for (let i = start; i < Math.min(chunks, start + 400); i++) batch.delete(doc(db, 'users', uid, 'backups', backupId, 'chunks', pad(i)));
      await batch.commit();
    }
  },
};
