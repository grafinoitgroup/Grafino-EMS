import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  createUserWithEmailAndPassword,
  deleteUser,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  enableNetwork,
  setLogLevel,
  doc,
  getDocFromServer,
  Firestore,
} from 'firebase/firestore';

// Suppress noisy internal @firebase/firestore WebChannel timeout logs in preview/offline mode
try {
  setLogLevel('error');
} catch {}

// Public Firebase Web App configuration: prefers Vite env vars when provided,
// with public Web App config fallback for static builds (e.g. Netlify Drop).
// Contains only public Firebase client identifiers (no passwords or private secrets).
const readEnv = (value: string | undefined): string =>
  typeof value === 'string' ? value.trim() : '';

export const firebaseConfig = {
  apiKey:
    readEnv(import.meta.env && import.meta.env.VITE_FIREBASE_API_KEY) ||
    'AIzaSyCvi2cIgg6ROcs-uu2f1xN_YzBjAJ2q2PU',
  authDomain:
    readEnv(import.meta.env && import.meta.env.VITE_FIREBASE_AUTH_DOMAIN) ||
    'grafino-ems.firebaseapp.com',
  projectId:
    readEnv(import.meta.env && import.meta.env.VITE_FIREBASE_PROJECT_ID) ||
    'grafino-ems',
  storageBucket:
    readEnv(import.meta.env && import.meta.env.VITE_FIREBASE_STORAGE_BUCKET) ||
    'grafino-ems.firebasestorage.app',
  messagingSenderId:
    readEnv(import.meta.env && import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID) ||
    '1065703374382',
  appId:
    readEnv(import.meta.env && import.meta.env.VITE_FIREBASE_APP_ID) ||
    '1:1065703374382:web:dbb024ed002d517f0029bf',
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId
);

// Initialize Firebase safely even when env keys are not yet configured in local sandbox
const safeConfig = isFirebaseConfigured
  ? firebaseConfig
  : {
      ...firebaseConfig,
      apiKey: 'demo-local-offline-key',
      appId: '1:000000000000:web:localdemo',
    };

function createFirestoreInstance(firebaseApp: FirebaseApp): Firestore {
  if (typeof window === 'undefined') {
    return getFirestore(firebaseApp);
  }
  // Force HTTP long-polling to avoid WebChannel streaming failures ([code=unavailable])
  // behind proxies, corporate firewalls, mobile carriers, and sandboxed preview iframes.
  try {
    return initializeFirestore(firebaseApp, {
      experimentalForceLongPolling: true,
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    // Fallback to memory cache with long-polling if IndexedDB is blocked in iframe/private mode
    try {
      return initializeFirestore(firebaseApp, {
        experimentalForceLongPolling: true,
      });
    } catch {
      return getFirestore(firebaseApp);
    }
  }
}

export const app = getApps().length > 0 ? getApp() : initializeApp(safeConfig);
export const auth = getAuth(app);
export const db = createFirestoreInstance(app);

const PROVISIONING_APP_NAME = 'ems-auth-provisioning-worker';

function getProvisioningApp(): FirebaseApp {
  const existing = getApps().find(a => a.name === PROVISIONING_APP_NAME);
  return existing || initializeApp(safeConfig, PROVISIONING_APP_NAME);
}

/**
 * Provisions a real Firebase Authentication email/password user via an isolated secondary
 * Firebase App instance so the currently signed-in administrator session is never displaced.
 */
export async function provisionFirebaseAuthAccount(
  email: string,
  password: string
): Promise<{ uid: string }> {
  if (!isFirebaseConfigured) {
    throw new Error('Firebase Auth is not configured in this environment.');
  }
  const secondaryApp = getProvisioningApp();
  const secondaryAuth = getAuth(secondaryApp);
  try {
    const credential = await createUserWithEmailAndPassword(
      secondaryAuth,
      email.trim(),
      password
    );
    return { uid: credential.user.uid };
  } finally {
    await firebaseSignOut(secondaryAuth).catch(() => {});
  }
}

/**
 * Provisions a Firebase Auth user on the isolated secondary app and executes `onUserCreated(uid)`.
 * If `onUserCreated` throws (e.g., Firestore profile `setDoc` fails), automatically deletes the
 * newly created Firebase Auth user before signing out so retries never hit `auth/email-already-in-use`.
 */
export async function provisionFirebaseAuthAccountWithRollback(
  email: string,
  password: string,
  onUserCreated: (uid: string) => Promise<void>
): Promise<{ uid: string }> {
  if (!isFirebaseConfigured) {
    throw new Error('Firebase Auth is not configured in this environment.');
  }
  const secondaryApp = getProvisioningApp();
  const secondaryAuth = getAuth(secondaryApp);
  let createdUser: Awaited<ReturnType<typeof createUserWithEmailAndPassword>>['user'] | null = null;
  try {
    const credential = await createUserWithEmailAndPassword(
      secondaryAuth,
      email.trim(),
      password
    );
    createdUser = credential.user;
    try {
      await onUserCreated(createdUser.uid);
    } catch (persistErr) {
      await deleteUser(createdUser).catch(() => {});
      throw persistErr;
    }
    return { uid: createdUser.uid };
  } finally {
    await firebaseSignOut(secondaryAuth).catch(() => {});
  }
}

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
  authState: {
    isAuthenticated: boolean;
    emailVerified: boolean;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const safeMsg = code || (error instanceof Error ? error.message.slice(0, 160) : 'Firestore operation failed');
  const errInfo: FirestoreErrorInfo = {
    error: safeMsg,
    operationType,
    path,
    authState: {
      isAuthenticated: Boolean(auth.currentUser),
      emailVerified: Boolean(auth.currentUser?.emailVerified),
    },
  };
  throw new Error(JSON.stringify(errInfo));
}

export async function reconnectFirestoreNetwork(): Promise<void> {
  if (!isFirebaseConfigured) return;
  try {
    await enableNetwork(db);
  } catch {
    // Non-fatal: Firestore SDK will retry automatically once connectivity stabilizes
  }
}

export async function testConnection(): Promise<{ connected: boolean; message: string }> {
  if (!isFirebaseConfigured) {
    return {
      connected: false,
      message: 'Local workspace mode active (configure VITE_FIREBASE_* env vars for live Firestore sync).',
    };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      connected: false,
      message: 'Device is offline. Changes will sync automatically once connected.',
    };
  }

  const probeOnce = async () => {
    await getDocFromServer(doc(db, 'test', 'connection'));
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await probeOnce();
      return {
        connected: true,
        message: 'Connected to Firestore backend.',
      };
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      const msg = err instanceof Error ? err.message : 'Unable to reach Firestore server';

      // A permission-denied response proves the Cloud Firestore backend was reached
      if (code === 'permission-denied') {
        return {
          connected: true,
          message: 'Connected to Firestore backend.',
        };
      }

      const isTransientOffline =
        code === 'unavailable' ||
        msg.includes('client is offline') ||
        msg.includes('Failed to get document') ||
        msg.includes('unavailable');

      if (isTransientOffline && attempt === 0) {
        await new Promise(resolve => setTimeout(resolve, 1200));
        continue;
      }

      if (isTransientOffline) {
        return {
          connected: false,
          message: 'Firestore offline or unreachable. Operating with local cache until reconnected.',
        };
      }
      return {
        connected: false,
        message: 'Firestore connection check failed. Verify project config and rules.',
      };
    }
  }

  return {
    connected: false,
    message: 'Firestore offline or unreachable. Operating with local cache until reconnected.',
  };
}
