import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { buildSanitizedCloudSave, isGmDevEmail, sanitizeDisplayName } from './multiplayer';
import type { AuthUserSummary, PlayerState } from './types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export function toAuthSummary(user: User | null): AuthUserSummary | null {
  if (!user) return null;
  const email = user.email || '';
  const emailVerified = Boolean(user.emailVerified);
  return {
    uid: user.uid,
    displayName: sanitizeDisplayName(user.displayName || email.split('@')[0] || 'นักผจญภัย'),
    email,
    photoURL: (user.photoURL || '').slice(0, 500),
    emailVerified,
    isGm: isGmDevEmail(email, emailVerified),
  };
}

export function subscribeAuth(cb: (user: AuthUserSummary | null) => void): () => void {
  return onAuthStateChanged(auth, (u) => cb(toAuthSummary(u)));
}

export async function signInWithGoogle(): Promise<AuthUserSummary> {
  const cred = await signInWithPopup(auth, googleProvider);
  const summary = toAuthSummary(cred.user);
  if (!summary) {
    throw new Error('ไม่สามารถเข้าสู่ระบบด้วย Google ได้');
  }
  await upsertUserProfile(summary);
  return summary;
}

export async function signOutGoogle(): Promise<void> {
  await signOut(auth);
}

export async function getAuthIdToken(): Promise<string | null> {
  if (!auth.currentUser) return null;
  try {
    return await auth.currentUser.getIdToken();
  } catch {
    return null;
  }
}

export async function upsertUserProfile(user: AuthUserSummary): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName: sanitizeDisplayName(user.displayName),
        email: user.email.slice(0, 120),
        photoURL: user.photoURL.slice(0, 500),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: sanitizeDisplayName(user.displayName),
        photoURL: user.photoURL.slice(0, 500),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadCloudPlayerSave(uid: string): Promise<Partial<PlayerState> | null> {
  const path = `saves/${uid}`;
  const ref = doc(db, 'saves', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    return snap.data() as Partial<PlayerState>;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveCloudPlayerSave(
  uid: string,
  displayName: string,
  player: PlayerState
): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const path = `saves/${uid}`;
  const ref = doc(db, 'saves', uid);
  const payload = buildSanitizedCloudSave(uid, displayName, player);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const { uid: _omitUid, ...mutableFields } = payload;
      void _omitUid;
      await updateDoc(ref, {
        ...mutableFields,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
