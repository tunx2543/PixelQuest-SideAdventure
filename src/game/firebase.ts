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
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { buildSanitizedCloudSave, clampNumber, isGmDevEmail, isValidJobId, sanitizeDisplayName } from './multiplayer';
import { computePowerScore } from './progression';
import type { AuthUserSummary, LeaderboardEntry, PlayerState } from './types';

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

const saveWriteQueues = new Map<string, Promise<void>>();

export async function upsertUserProfile(user: AuthUserSummary): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== user.uid || !auth.currentUser.emailVerified) return;
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  let op = OperationType.WRITE;
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      op = OperationType.CREATE;
      await setDoc(ref, {
        uid: user.uid,
        displayName: sanitizeDisplayName(user.displayName),
        email: user.email.slice(0, 120),
        photoURL: user.photoURL.slice(0, 500),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      op = OperationType.UPDATE;
      await updateDoc(ref, {
        displayName: sanitizeDisplayName(user.displayName),
        photoURL: user.photoURL.slice(0, 500),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, op, path);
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
  if (!auth.currentUser || auth.currentUser.uid !== uid || !auth.currentUser.emailVerified) return;
  const path = `saves/${uid}`;
  const ref = doc(db, 'saves', uid);
  const payload = buildSanitizedCloudSave(uid, displayName, player);

  const prev = saveWriteQueues.get(uid) ?? Promise.resolve();
  const next = prev
    .catch(() => undefined)
    .then(async () => {
      if (!auth.currentUser || auth.currentUser.uid !== uid || !auth.currentUser.emailVerified) return;
      let op = OperationType.WRITE;
      try {
        const snap = await getDoc(ref);
        if (!snap.exists()) {
          op = OperationType.CREATE;
          try {
            await setDoc(ref, {
              ...payload,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } catch (createErr) {
            const retrySnap = await getDoc(ref).catch(() => null);
            if (retrySnap?.exists()) {
              op = OperationType.UPDATE;
              const { uid: _omitUid, ...mutableFields } = payload;
              void _omitUid;
              await updateDoc(ref, {
                ...mutableFields,
                updatedAt: serverTimestamp(),
              });
            } else {
              throw createErr;
            }
          }
        } else {
          op = OperationType.UPDATE;
          const { uid: _omitUid, ...mutableFields } = payload;
          void _omitUid;
          await updateDoc(ref, {
            ...mutableFields,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, op, path);
      }
    });

  saveWriteQueues.set(uid, next);
  try {
    await next;
  } finally {
    if (saveWriteQueues.get(uid) === next) {
      saveWriteQueues.delete(uid);
    }
  }
}

export async function upsertLeaderboardEntry(
  uid: string,
  displayName: string,
  player: PlayerState,
  isGm: boolean
): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid || !auth.currentUser.emailVerified) return;
  const path = `leaderboards/${uid}`;
  const ref = doc(db, 'leaderboards', uid);
  const safeGm = Boolean(isGm && isGmDevEmail(auth.currentUser.email, auth.currentUser.emailVerified));
  const payload = {
    uid: uid.slice(0, 128),
    displayName: sanitizeDisplayName(displayName),
    job: isValidJobId(player.job) ? player.job : 'beginner',
    lv: Math.round(clampNumber(player.lv, 1, 999, 1)),
    powerScore: Math.round(clampNumber(computePowerScore(player), 0, 10000000, 100)),
    bossKills: Math.round(clampNumber(player.bossKills, 0, 1000000, 0)),
    bestArenaWave: Math.round(clampNumber(player.bestArenaWave, 0, 10, 0)),
    activeTitle: player.activeTitle ? player.activeTitle.slice(0, 40) : null,
    isGm: safeGm,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchTopLeaderboard(maxRows = 20): Promise<LeaderboardEntry[]> {
  try {
    const q = query(collection(db, 'leaderboards'), orderBy('powerScore', 'desc'), limit(maxRows));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        uid: typeof data.uid === 'string' ? data.uid : d.id,
        displayName: sanitizeDisplayName(data.displayName),
        job: isValidJobId(data.job) ? data.job : 'beginner',
        lv: typeof data.lv === 'number' ? data.lv : 1,
        powerScore: typeof data.powerScore === 'number' ? data.powerScore : 0,
        bossKills: typeof data.bossKills === 'number' ? data.bossKills : 0,
        bestArenaWave: typeof data.bestArenaWave === 'number' ? data.bestArenaWave : 0,
        activeTitle: typeof data.activeTitle === 'string' ? data.activeTitle : null,
        isGm: Boolean(data.isGm),
        online: false,
      };
    });
  } catch {
    return [];
  }
}
