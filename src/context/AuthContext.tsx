import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  collection,
  query,
  where,
  getDocs,
  onSnapshot,
} from 'firebase/firestore';
import {
  auth,
  db,
  isFirebaseConfigured,
  testConnection,
  reconnectFirestoreNetwork,
  provisionFirebaseAuthAccount,
  provisionFirebaseAuthAccountWithRollback,
} from '../firebase';
import { UserRole, StaffAuthority } from '../types';
import {
  hasAdminBadge,
  evaluateInstitutionAccess,
  evaluateUserAccountAccess,
  buildFirestoreUserPayload,
  INSTITUTION_DEACTIVATED_LOGIN_ERROR,
  INSTITUTION_DEACTIVATED_KICKOUT_NOTICE,
  USER_ACCOUNT_DEACTIVATED_ERROR,
  USER_ACCOUNT_KICKOUT_NOTICE,
} from '../utils/rbac';
import {
  MIN_PASSWORD_LENGTH,
  validatePasswordStrength,
  generateSecureTempPassword,
  generateReadablePassword,
} from '../utils/passwordPolicy';

export {
  MIN_PASSWORD_LENGTH,
  validatePasswordStrength,
  generateSecureTempPassword,
  generateReadablePassword,
};

const env = (import.meta as unknown as { env?: Record<string, string | boolean | undefined> }).env || {};
const IS_DEV_MODE = Boolean(env.DEV);

export const SUPER_ADMIN_CONFIG = {
  uid: String(env.VITE_SUPER_ADMIN_UID || 'E340GgABlDOPUzMmIuylwwTYZGL2'),
  email: String(env.VITE_SUPER_ADMIN_EMAIL || 'fkid.hnd11@gmail.com'),
  displayName: 'Super Admin',
  role: 'super_admin' as UserRole,
};

const PBKDF2_ITERATIONS = 600_000;

function getRandomUint32(): number {
  const arr = new Uint32Array(1);
  globalThis.crypto.getRandomValues(arr);
  return arr[0];
}

export function generateStudentAccessCode(): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += alphabet[getRandomUint32() % alphabet.length];
  }
  return out;
}

function generateSaltHex(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqualStrings(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Cryptographic PBKDF2-HMAC-SHA256 (600,000 iterations, 256-bit key) via Web Crypto API.
 * Used strictly in local/dev offline mode when Firebase Auth is not configured.
 */
async function computePbkdf2Hash(secret: string, saltHex: string): Promise<string> {
  const encoder = new TextEncoder();
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const saltBytes = hexToBytes(saltHex);
  const derivedBits = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes.buffer as ArrayBuffer,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToHex(new Uint8Array(derivedBits))}`;
}

async function verifySecret(secret: string, saltHex?: string, storedHash?: string): Promise<boolean> {
  if (!secret || !saltHex || !storedHash) return false;
  if (!storedHash.startsWith('pbkdf2_sha256$')) {
    return false;
  }
  try {
    const computed = await computePbkdf2Hash(secret, saltHex);
    return timingSafeEqualStrings(computed, storedHash);
  } catch {
    return false;
  }
}


export interface UserProfile {
  uid: string;
  email: string;
  loginId?: string;
  staffId?: string;
  authorities?: ('admin' | 'teacher' | 'staff')[];
  displayName: string;
  role: UserRole;
  status?: 'active' | 'deactivated';
  institutionId?: string;
  institutionName?: string;
  studentId?: string;
  studentRollId?: string;
  linkedStudentIds?: string[];
  passwordHash?: string;
  passwordSalt?: string;
  photoURL?: string;
  createdAt?: string;
  updatedAt?: string;
}

function sanitizeStoredProfile(raw: Record<string, unknown>): UserProfile {
  const copy: Record<string, unknown> = { ...raw };
  // Never preserve plaintext passwords or weak legacy non-PBKDF2 hashes
  delete copy.password;
  if (typeof copy.passwordHash === 'string' && !copy.passwordHash.startsWith('pbkdf2_sha256$')) {
    delete copy.passwordHash;
    delete copy.passwordSalt;
  }
  return copy as unknown as UserProfile;
}

function stripSecretsForSession(profile: UserProfile): UserProfile {
  const { passwordHash: _h, passwordSalt: _s, ...safe } = profile;
  return safe;
}

function toFirestoreUserPayload(
  profile: UserProfile,
  options?: { includeActiveStatus?: boolean }
): Record<string, unknown> {
  return buildFirestoreUserPayload(
    stripSecretsForSession(profile) as unknown as Record<string, unknown>,
    options
  );
}

function extractFirestoreErrorDetails(err: unknown): { code: string; message: string } {
  const errObj = err as { code?: unknown; message?: unknown } | null;
  const code = typeof errObj?.code === 'string' ? errObj.code : 'unknown';
  const message =
    typeof errObj?.message === 'string' && errObj.message.trim()
      ? errObj.message.trim()
      : err instanceof Error
        ? err.message
        : 'Unexpected Firestore error';
  return { code, message };
}

interface AuthContextType {
  user: User | null;
  userProfile: UserProfile | null;
  loading: boolean;
  authError: string | null;
  setAuthError: (error: string | null) => void;
  suspensionNotice: string | null;
  setSuspensionNotice: (notice: string | null) => void;
  isAuthModalOpen: boolean;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  isChangePasswordModalOpen: boolean;
  openChangePasswordModal: () => void;
  closeChangePasswordModal: () => void;
  needsSuperAdminBootstrap: boolean;
  bootstrapSuperAdminPassword: (newPassword: string) => Promise<{ success: boolean; error?: string }>;
  signIn: (identifier: string, pass?: string) => Promise<{ success: boolean; error?: string }>;
  logOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<{ success: boolean; message?: string; error?: string }>;
  changePassword: (params: {
    identifier?: string;
    currentPassword: string;
    newPassword: string;
  }) => Promise<{ success: boolean; message?: string; error?: string }>;
  createInstitutionalAdmin: (params: {
    name: string;
    email: string;
    loginId?: string;
    staffId?: string;
    authorities?: ('admin' | 'teacher' | 'staff')[];
    password?: string;
    institutionId: string;
    institutionName: string;
  }) => Promise<{ success: boolean; user?: UserProfile; temporaryPassword?: string; error?: string }>;
  createStaffUser: (params: {
    name: string;
    email: string;
    loginId?: string;
    staffId?: string;
    authorities?: ('admin' | 'teacher' | 'staff')[];
    role: 'teacher' | 'institution_admin' | 'registrar' | 'finance_officer' | UserRole;
    institutionId: string;
    institutionName?: string;
    password?: string;
  }) => Promise<{ success: boolean; user?: UserProfile; temporaryPassword?: string; error?: string }>;
  upsertStaffUser: (params: {
    name: string;
    email: string;
    loginId?: string;
    staffId?: string;
    authorities: ('admin' | 'teacher' | 'staff')[];
    role: UserRole;
    institutionId: string;
    institutionName?: string;
    password?: string;
  }) => Promise<{
    success: boolean;
    user?: UserProfile;
    temporaryPassword?: string;
    notice?: string;
    passwordResetSent?: boolean;
    error?: string;
  }>;
  createStudentUser: (params: {
    fullName: string;
    rollId: string;
    institutionId: string;
    email?: string;
    accessCode?: string;
    password?: string;
  }) => Promise<{ success: boolean; user?: UserProfile; uniqueId: string; accessCode?: string; error?: string }>;
  toggleUserStatus: (uid: string) => Promise<{ success: boolean; status?: 'active' | 'deactivated'; error?: string }>;
  deleteUserAccount: (uid: string) => Promise<{ success: boolean; error?: string }>;
  deleteUserAccountByMatch: (match: {
    email?: string;
    staffId?: string;
    loginId?: string;
    studentId?: string;
    rollId?: string;
    institutionId?: string;
  }) => Promise<{ success: boolean; deletedUids: string[]; error?: string }>;
  sendPasswordResetToUser: (email: string) => Promise<{ success: boolean; message?: string; error?: string }>;
  institutionalAdmins: UserProfile[];
  usersRegistry: UserProfile[];
  firestoreConnected: boolean;
  firestoreStatusMsg: string;
  checkFirestoreConnection: () => Promise<void>;
  isRulesModalOpen: boolean;
  setIsRulesModalOpen: (open: boolean) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  // When Firebase Auth is configured, NEVER hydrate an unsigned session from localStorage
  const [userProfile, setUserProfile] = useState<UserProfile | null>(() => {
    if (isFirebaseConfigured) return null;
    try {
      const stored = localStorage.getItem('grafino_auth_profile');
      if (!stored) return null;
      const parsed = JSON.parse(stored);
      return parsed ? stripSecretsForSession(sanitizeStoredProfile(parsed)) : null;
    } catch {
      return null;
    }
  });

  const [usersRegistry, setUsersRegistry] = useState<UserProfile[]>(() => {
    if (isFirebaseConfigured) {
      return [];
    }
    try {
      const saved = localStorage.getItem('grafino_users_registry');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.map(item => sanitizeStoredProfile(item));
        }
      }
    } catch {}
    return [
      {
        uid: SUPER_ADMIN_CONFIG.uid,
        email: SUPER_ADMIN_CONFIG.email,
        displayName: SUPER_ADMIN_CONFIG.displayName,
        role: SUPER_ADMIN_CONFIG.role,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];
  });

  const [loading, setLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [suspensionNotice, setSuspensionNotice] = useState<string | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  const [isChangePasswordModalOpen, setIsChangePasswordModalOpen] = useState<boolean>(false);
  const [firestoreConnected, setFirestoreConnected] = useState<boolean>(false);
  const [firestoreStatusMsg, setFirestoreStatusMsg] = useState<string>('Checking Firestore status...');
  const [isRulesModalOpen, setIsRulesModalOpen] = useState<boolean>(false);
  const isSigningInRef = useRef<boolean>(false);

  // Strip any legacy plaintext passwords stored inside grafino_clean_v1_staff on boot
  useEffect(() => {
    try {
      const rawStaff = localStorage.getItem('grafino_clean_v1_staff');
      if (rawStaff) {
        const parsed = JSON.parse(rawStaff);
        if (Array.isArray(parsed) && parsed.some((s: Record<string, unknown>) => 'password' in s)) {
          const cleaned = parsed.map((st: Record<string, unknown>) => {
            const { password: _removed, ...rest } = st;
            return rest;
          });
          localStorage.setItem('grafino_clean_v1_staff', JSON.stringify(cleaned));
        }
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (isFirebaseConfigured) return;
    try {
      localStorage.setItem('grafino_users_registry', JSON.stringify(usersRegistry));
    } catch {}
  }, [usersRegistry]);

  useEffect(() => {
    if (isFirebaseConfigured) return;
    try {
      if (userProfile) {
        localStorage.setItem('grafino_auth_profile', JSON.stringify(stripSecretsForSession(userProfile)));
      } else {
        localStorage.removeItem('grafino_auth_profile');
      }
    } catch {}
  }, [userProfile]);

  const checkFirestoreConnection = useCallback(async () => {
    try {
      const res = await testConnection();
      setFirestoreConnected(res.connected);
      setFirestoreStatusMsg(res.message);
    } catch {
      setFirestoreConnected(false);
      setFirestoreStatusMsg('Unable to connect to Firestore backend.');
    }
  }, []);

  useEffect(() => {
    checkFirestoreConnection();
    if (typeof window === 'undefined') return;
    const handleOnline = () => {
      void reconnectFirestoreNetwork().then(() => checkFirestoreConnection());
    };
    const handleOffline = () => {
      setFirestoreConnected(false);
      setFirestoreStatusMsg('Device is offline. Changes will sync automatically once connected.');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [checkFirestoreConnection]);

  const checkInstitutionIsActive = useCallback(
    async (institutionId?: string): Promise<{ active: boolean; institutionName?: string }> => {
      if (!institutionId) {
        return { active: true };
      }

      if (isFirebaseConfigured) {
        try {
          const instSnap = await getDoc(doc(db, 'institutions', institutionId));
          if (instSnap.exists()) {
            const data = instSnap.data() as { status?: unknown; name?: unknown };
            const status = typeof data.status === 'string' ? data.status : undefined;
            const institutionName = typeof data.name === 'string' ? data.name : undefined;
            const access = evaluateInstitutionAccess({
              role: 'institution_admin',
              institutionId,
              institutionStatus: status,
            });
            return { active: access.allowed, institutionName };
          }
        } catch (err) {
          const { code, message } = extractFirestoreErrorDetails(err);
          console.error('[AuthContext] Institution status check failed:', code, message);
          if (code === 'permission-denied') {
            return { active: false };
          }
        }
        return { active: true };
      }

      try {
        const raw = localStorage.getItem('grafino_institutions');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const match = parsed.find(
              (item: { id?: unknown }) => item && typeof item.id === 'string' && item.id === institutionId
            ) as { status?: unknown; name?: unknown } | undefined;
            if (match) {
              const status = typeof match.status === 'string' ? match.status : undefined;
              const institutionName = typeof match.name === 'string' ? match.name : undefined;
              const access = evaluateInstitutionAccess({
                role: 'institution_admin',
                institutionId,
                institutionStatus: status,
              });
              return { active: access.allowed, institutionName };
            }
          }
        }
      } catch {}

      return { active: true };
    },
    []
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async currentUser => {
      setUser(currentUser);
      if (isSigningInRef.current) {
        // signIn() owns profile hydration and institution status verification to avoid races
        setLoading(false);
        return;
      }
      if (currentUser) {
        if (
          currentUser.uid === SUPER_ADMIN_CONFIG.uid ||
          (currentUser.email === SUPER_ADMIN_CONFIG.email && currentUser.emailVerified)
        ) {
          setSuspensionNotice(null);
          setUserProfile({
            uid: SUPER_ADMIN_CONFIG.uid,
            email: SUPER_ADMIN_CONFIG.email,
            displayName: SUPER_ADMIN_CONFIG.displayName,
            role: 'super_admin',
          });
        } else if (isFirebaseConfigured) {
          // Authoritative Firestore profile lookup
          try {
            const snap = await getDoc(doc(db, 'users', currentUser.uid));
            if (snap.exists()) {
              const remoteProfile = sanitizeStoredProfile(snap.data() as Record<string, unknown>);
              const accountAccess = evaluateUserAccountAccess({
                role: remoteProfile.role,
                status: remoteProfile.status,
              });
              if (!accountAccess.allowed) {
                await signOut(auth).catch(() => {});
                setUser(null);
                setUserProfile(null);
                try {
                  localStorage.removeItem('grafino_auth_profile');
                } catch {}
                setSuspensionNotice(USER_ACCOUNT_DEACTIVATED_ERROR);
                setLoading(false);
                return;
              }
              if (remoteProfile.role !== 'super_admin' && remoteProfile.institutionId) {
                const instCheck = await checkInstitutionIsActive(remoteProfile.institutionId);
                if (!instCheck.active) {
                  await signOut(auth).catch(() => {});
                  setUser(null);
                  setUserProfile(null);
                  try {
                    localStorage.removeItem('grafino_auth_profile');
                  } catch {}
                  setSuspensionNotice(INSTITUTION_DEACTIVATED_LOGIN_ERROR);
                  setLoading(false);
                  return;
                }
              }
              setUserProfile(stripSecretsForSession(remoteProfile));
            } else {
              setUserProfile(null);
            }
          } catch {
            setUserProfile(null);
          }
        }
      } else if (isFirebaseConfigured) {
        setUserProfile(null);
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, [checkInstitutionIsActive]);

  const activeUserUid = user?.uid || null;
  const activeProfileRole = userProfile?.role || null;
  const activeProfileInstitutionId = userProfile?.institutionId || '';
  const activeProfileAuthoritiesKey = Array.isArray(userProfile?.authorities)
    ? userProfile.authorities.join(',')
    : '';

  // Real-time institution deactivation kickout for already-logged-in non-super_admin users
  useEffect(() => {
    if (!activeProfileRole || activeProfileRole === 'super_admin' || !activeProfileInstitutionId) {
      return;
    }

    const targetInstitutionId = activeProfileInstitutionId;
    let isCancelled = false;

    const triggerDeactivatedKickout = async () => {
      if (isCancelled) return;
      try {
        await signOut(auth);
      } catch {}
      setUser(null);
      setUserProfile(null);
      try {
        localStorage.removeItem('grafino_auth_profile');
      } catch {}
      setSuspensionNotice(INSTITUTION_DEACTIVATED_KICKOUT_NOTICE);
      setAuthError(null);
      setIsAuthModalOpen(true);
    };

    if (isFirebaseConfigured && auth.currentUser) {
      const unsubscribe = onSnapshot(
        doc(db, 'institutions', targetInstitutionId),
        snap => {
          if (isCancelled || !snap.exists()) return;
          const data = snap.data() as { status?: unknown };
          const status = typeof data.status === 'string' ? data.status : undefined;
          const access = evaluateInstitutionAccess({
            role: activeProfileRole,
            institutionId: targetInstitutionId,
            institutionStatus: status,
          });
          if (!access.allowed) {
            void triggerDeactivatedKickout();
          }
        },
        err => {
          const { code, message } = extractFirestoreErrorDetails(err);
          console.error('[AuthContext] Institution status listener error:', code, message);
        }
      );

      return () => {
        isCancelled = true;
        unsubscribe();
      };
    }

    if (!isFirebaseConfigured) {
      const checkLocalStatus = async () => {
        const res = await checkInstitutionIsActive(targetInstitutionId);
        if (!isCancelled && !res.active) {
          await triggerDeactivatedKickout();
        }
      };

      void checkLocalStatus();

      const handleStorage = (e: StorageEvent) => {
        if (!e.key || e.key === 'grafino_institutions') {
          void checkLocalStatus();
        }
      };

      const handleLocalInstitutionEvent = () => {
        void checkLocalStatus();
      };

      window.addEventListener('storage', handleStorage);
      window.addEventListener('grafino:institutions-updated', handleLocalInstitutionEvent);

      return () => {
        isCancelled = true;
        window.removeEventListener('storage', handleStorage);
        window.removeEventListener('grafino:institutions-updated', handleLocalInstitutionEvent);
      };
    }
  }, [activeUserUid, activeProfileRole, activeProfileInstitutionId, checkInstitutionIsActive]);

  // Real-time individual user account deactivation/deletion kickout for non-super_admin users
  const activeProfileUid = userProfile?.uid || null;
  useEffect(() => {
    if (!activeProfileRole || activeProfileRole === 'super_admin') {
      return;
    }

    const targetUid = activeUserUid || activeProfileUid;
    if (!targetUid) return;

    let isCancelled = false;

    const triggerAccountKickout = async (notice: string) => {
      if (isCancelled) return;
      try {
        await signOut(auth);
      } catch {}
      setUser(null);
      setUserProfile(null);
      try {
        localStorage.removeItem('grafino_auth_profile');
      } catch {}
      setSuspensionNotice(notice);
      setAuthError(null);
      setIsAuthModalOpen(true);
    };

    if (isFirebaseConfigured && auth.currentUser) {
      const unsubscribe = onSnapshot(
        doc(db, 'users', targetUid),
        snap => {
          if (isCancelled) return;
          if (!snap.exists()) {
            if (!snap.metadata.fromCache) {
              void triggerAccountKickout(USER_ACCOUNT_KICKOUT_NOTICE);
            }
            return;
          }
          const data = snap.data() as { status?: unknown; role?: unknown };
          const status = typeof data.status === 'string' ? data.status : undefined;
          const role = typeof data.role === 'string' ? data.role : activeProfileRole;
          const access = evaluateUserAccountAccess({ role, status });
          if (!access.allowed) {
            void triggerAccountKickout(USER_ACCOUNT_DEACTIVATED_ERROR);
          }
        },
        err => {
          const { code, message } = extractFirestoreErrorDetails(err);
          console.error('[AuthContext] User account status listener error:', code, message);
        }
      );

      return () => {
        isCancelled = true;
        unsubscribe();
      };
    }

    if (!isFirebaseConfigured) {
      const checkLocalUser = () => {
        if (isCancelled) return;
        try {
          const raw = localStorage.getItem('grafino_users_registry');
          if (!raw) return;
          const parsed = JSON.parse(raw);
          if (!Array.isArray(parsed)) return;
          const match = parsed.find((u: { uid?: string }) => u && u.uid === targetUid) as UserProfile | undefined;
          if (!match) {
            void triggerAccountKickout(USER_ACCOUNT_KICKOUT_NOTICE);
            return;
          }
          const access = evaluateUserAccountAccess({ role: match.role, status: match.status });
          if (!access.allowed) {
            void triggerAccountKickout(USER_ACCOUNT_DEACTIVATED_ERROR);
          }
        } catch {}
      };

      const handleLocalUserEvent = () => checkLocalUser();
      window.addEventListener('grafino:users-updated', handleLocalUserEvent);
      return () => {
        isCancelled = true;
        window.removeEventListener('grafino:users-updated', handleLocalUserEvent);
      };
    }
  }, [activeUserUid, activeProfileUid, activeProfileRole]);

  // Sync usersRegistry live from Firestore /users for Super Admin and Campus Admins
  useEffect(() => {
    if (!isFirebaseConfigured) return;
    if (!activeUserUid || !activeProfileRole) {
      setUsersRegistry(prev => (prev.length === 0 ? prev : []));
      return;
    }

    const parsedAuthorities = activeProfileAuthoritiesKey
      ? (activeProfileAuthoritiesKey.split(',') as StaffAuthority[])
      : undefined;
    const isSuper = activeProfileRole === 'super_admin';
    const isCampusAdminUser =
      activeProfileRole === 'institution_admin' ||
      hasAdminBadge({ role: activeProfileRole, authorities: parsedAuthorities });

    if (!isSuper && (!isCampusAdminUser || !activeProfileInstitutionId)) {
      return;
    }

    const usersQuery = isSuper
      ? collection(db, 'users')
      : query(collection(db, 'users'), where('institutionId', '==', activeProfileInstitutionId));

    const unsubscribe = onSnapshot(
      usersQuery,
      snap => {
        if (!snap.metadata.fromCache || !snap.empty) {
          const liveUsers = snap.docs.map(d =>
            sanitizeStoredProfile({
              ...(d.data() as Record<string, unknown>),
              uid: d.id,
            })
          );
          setUsersRegistry(liveUsers);
        }
      },
      err => {
        const { code, message } = extractFirestoreErrorDetails(err);
        console.error('[AuthContext] Live /users sync error:', code, message);
      }
    );

    return () => unsubscribe();
  }, [activeUserUid, activeProfileRole, activeProfileInstitutionId, activeProfileAuthoritiesKey]);

  // Gate unauthenticated first-time bootstrap strictly behind local offline dev mode on localhost (never production builds)
  const needsSuperAdminBootstrap = useMemo(() => {
    const isLocalHost =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    if (isFirebaseConfigured || !IS_DEV_MODE || !isLocalHost) {
      return false;
    }
    const superEntry = usersRegistry.find(
      u => u.uid === SUPER_ADMIN_CONFIG.uid || u.email.toLowerCase() === SUPER_ADMIN_CONFIG.email.toLowerCase()
    );
    return !superEntry?.passwordHash;
  }, [usersRegistry]);

  const bootstrapSuperAdminPassword = useCallback(
    async (newPassword: string): Promise<{ success: boolean; error?: string }> => {
      setAuthError(null);
      if (!needsSuperAdminBootstrap) {
        const msg = 'Super Admin password is already initialized or managed by Firebase Auth.';
        setAuthError(msg);
        return { success: false, error: msg };
      }
      const strengthError = validatePasswordStrength(newPassword);
      if (strengthError) {
        setAuthError(strengthError);
        return { success: false, error: strengthError };
      }

      const salt = generateSaltHex();
      const hash = await computePbkdf2Hash(newPassword.trim(), salt);
      const updatedSuper: UserProfile = {
        uid: SUPER_ADMIN_CONFIG.uid,
        email: SUPER_ADMIN_CONFIG.email,
        displayName: SUPER_ADMIN_CONFIG.displayName,
        role: 'super_admin',
        passwordSalt: salt,
        passwordHash: hash,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      setUsersRegistry(prev => [
        updatedSuper,
        ...prev.filter(
          u =>
            u.uid !== SUPER_ADMIN_CONFIG.uid &&
            u.email.toLowerCase() !== SUPER_ADMIN_CONFIG.email.toLowerCase()
        ),
      ]);
      setUserProfile(stripSecretsForSession(updatedSuper));
      setIsAuthModalOpen(false);
      return { success: true };
    },
    [needsSuperAdminBootstrap]
  );

  const openAuthModal = useCallback(() => {
    setAuthError(null);
    setIsAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setIsAuthModalOpen(false);
    setAuthError(null);
  }, []);

  const openChangePasswordModal = useCallback(() => {
    setAuthError(null);
    setIsChangePasswordModalOpen(true);
  }, []);

  const closeChangePasswordModal = useCallback(() => {
    setIsChangePasswordModalOpen(false);
    setAuthError(null);
  }, []);

  // Helper to verify caller has admin authority for target institution
  const verifyProvisioningCaller = useCallback(
    (targetInstitutionId: string, allowRegistrar = false): string | null => {
      if (!userProfile) {
        return 'Authentication required to provision accounts.';
      }
      if (userProfile.role === 'super_admin') {
        return null;
      }
      const isAuthorizedRole =
        hasAdminBadge({ role: userProfile.role, authorities: userProfile.authorities }) ||
        (allowRegistrar && userProfile.role === 'registrar');
      if (!isAuthorizedRole) {
        return 'Administrator authority is required to provision accounts.';
      }
      if (!userProfile.institutionId || userProfile.institutionId !== targetInstitutionId) {
        return 'Cannot provision or modify accounts outside your assigned institution.';
      }
      return null;
    },
    [userProfile]
  );

  const signIn = useCallback(
    async (identifier: string, pass = ''): Promise<{ success: boolean; error?: string }> => {
      setAuthError(null);
      setSuspensionNotice(null);
      const cleanId = identifier.trim();
      const lowerId = cleanId.toLowerCase();
      const cleanPass = pass.trim();
      const GENERIC_ERR = 'Invalid Login ID / Email or password.';

      if (!cleanId || !cleanPass) {
        const msg = 'Please enter your Login ID / Email and password or access code.';
        setAuthError(msg);
        return { success: false, error: msg };
      }

      // 1. Firebase Auth FIRST whenever configured (authoritative production path)
      if (isFirebaseConfigured) {
        const isStudentRollId = /^STU-/i.test(cleanId) && !cleanId.includes('@');
        if (!cleanId.includes('@') && !isStudentRollId) {
          const msg =
            'Staff and administrators must sign in with their registered email address. Students may sign in with their Roll ID (e.g. STU-101) and Access Code.';
          setAuthError(msg);
          return { success: false, error: msg };
        }

        const authEmail = isStudentRollId ? `${cleanId.toLowerCase()}@student.ems` : cleanId;

        isSigningInRef.current = true;
        try {
          const cred = await signInWithEmailAndPassword(auth, authEmail, cleanPass);
          const isMatchedSuperAdmin =
            cred.user.uid === SUPER_ADMIN_CONFIG.uid ||
            (Boolean(cred.user.email) &&
              cred.user.email!.toLowerCase() === SUPER_ADMIN_CONFIG.email.toLowerCase() &&
              cred.user.emailVerified);

          let resolved: UserProfile | null = null;
          let profileLookupError: { code: string; message: string } | null = null;
          try {
            const snap = await getDoc(doc(db, 'users', cred.user.uid));
            if (snap.exists()) {
              resolved = stripSecretsForSession(
                sanitizeStoredProfile({ ...(snap.data() as Record<string, unknown>), uid: snap.id })
              );
            }
          } catch (lookupErr) {
            profileLookupError = extractFirestoreErrorDetails(lookupErr);
            console.error(
              '[AuthContext] Firestore /users profile lookup failed:',
              profileLookupError.code,
              profileLookupError.message
            );
          }

          if (!resolved && isMatchedSuperAdmin) {
            setSuspensionNotice(null);
            setUserProfile({
              uid: cred.user.uid,
              email: cred.user.email || SUPER_ADMIN_CONFIG.email,
              displayName: SUPER_ADMIN_CONFIG.displayName,
              role: 'super_admin',
            });
            closeAuthModal();
            return { success: true };
          }

          if (!resolved) {
            await signOut(auth).catch(() => {});
            const msg = profileLookupError
              ? `Signed in, but reading your Firestore profile failed (${profileLookupError.code}). Verify Firestore security rules.`
              : 'Your Firebase Auth account is missing its Firestore /users/{uid} profile or uses a legacy synthetic ID. Ask your administrator to re-provision your profile.';
            setAuthError(msg);
            return { success: false, error: msg };
          }

          const accountAccess = evaluateUserAccountAccess({
            role: resolved.role,
            status: resolved.status,
          });
          if (!accountAccess.allowed) {
            await signOut(auth).catch(() => {});
            setUser(null);
            setUserProfile(null);
            setSuspensionNotice(USER_ACCOUNT_DEACTIVATED_ERROR);
            return { success: false, error: USER_ACCOUNT_DEACTIVATED_ERROR };
          }

          if (resolved.role !== 'super_admin' && resolved.institutionId) {
            const instCheck = await checkInstitutionIsActive(resolved.institutionId);
            if (!instCheck.active) {
              await signOut(auth).catch(() => {});
              setUser(null);
              setUserProfile(null);
              setSuspensionNotice(INSTITUTION_DEACTIVATED_LOGIN_ERROR);
              return { success: false, error: INSTITUTION_DEACTIVATED_LOGIN_ERROR };
            }
          }

          setSuspensionNotice(null);
          setUserProfile(resolved);
          closeAuthModal();
          return { success: true };
        } catch (err: unknown) {
          const { code } = extractFirestoreErrorDetails(err);
          const message =
            code === 'auth/too-many-requests'
              ? 'Too many attempts. Please try again shortly.'
              : code === 'auth/invalid-email'
                ? 'Please enter a valid registered email address or Student Roll ID (e.g. STU-101).'
                : GENERIC_ERR;
          setAuthError(message);
          return { success: false, error: message };
        } finally {
          isSigningInRef.current = false;
        }
      }

      // 2. Local Offline/Dev Mode — Student Account Verification (PBKDF2 Access Code ONLY — never guardian phone digits)
      const studentFromRegistry = usersRegistry.find(
        u =>
          u.role === 'student' &&
          (u.studentId?.toLowerCase() === lowerId ||
            u.studentRollId?.toLowerCase() === lowerId ||
            u.loginId?.toLowerCase() === lowerId ||
            u.email?.toLowerCase() === lowerId ||
            u.uid.toLowerCase() === lowerId)
      );

      if (studentFromRegistry) {
        if (!studentFromRegistry.passwordHash) {
          const msg = 'Student portal access code has not been provisioned yet. Contact your campus registrar.';
          setAuthError(msg);
          return { success: false, error: msg };
        }
        const hashMatch = await verifySecret(
          cleanPass,
          studentFromRegistry.passwordSalt,
          studentFromRegistry.passwordHash
        );
        if (!hashMatch) {
          setAuthError(GENERIC_ERR);
          return { success: false, error: GENERIC_ERR };
        }
        const stuAccountAccess = evaluateUserAccountAccess({
          role: studentFromRegistry.role,
          status: studentFromRegistry.status,
        });
        if (!stuAccountAccess.allowed) {
          setSuspensionNotice(USER_ACCOUNT_DEACTIVATED_ERROR);
          return { success: false, error: USER_ACCOUNT_DEACTIVATED_ERROR };
        }
        if (studentFromRegistry.institutionId) {
          const instCheck = await checkInstitutionIsActive(studentFromRegistry.institutionId);
          if (!instCheck.active) {
            setSuspensionNotice(INSTITUTION_DEACTIVATED_LOGIN_ERROR);
            return { success: false, error: INSTITUTION_DEACTIVATED_LOGIN_ERROR };
          }
        }
        setSuspensionNotice(null);
        setUserProfile({
          ...stripSecretsForSession(studentFromRegistry),
          role: 'student',
          authorities: [],
        });
        closeAuthModal();
        return { success: true };
      }

      // 3. Super Admin Local Check
      if (
        lowerId === SUPER_ADMIN_CONFIG.email.toLowerCase() ||
        cleanId === SUPER_ADMIN_CONFIG.uid
      ) {
        const superAccount = usersRegistry.find(
          u =>
            u.uid === SUPER_ADMIN_CONFIG.uid ||
            u.email.toLowerCase() === SUPER_ADMIN_CONFIG.email.toLowerCase()
        );
        if (
          superAccount?.passwordHash &&
          (await verifySecret(cleanPass, superAccount.passwordSalt, superAccount.passwordHash))
        ) {
          setSuspensionNotice(null);
          setUserProfile({
            uid: SUPER_ADMIN_CONFIG.uid,
            email: SUPER_ADMIN_CONFIG.email,
            displayName: SUPER_ADMIN_CONFIG.displayName,
            role: 'super_admin',
          });
          closeAuthModal();
          return { success: true };
        }
        setAuthError(GENERIC_ERR);
        return { success: false, error: GENERIC_ERR };
      }

      // 4. Local Staff / Admin Registry Lookup (PBKDF2-SHA256 verification only)
      const registryAccount = usersRegistry.find(
        u =>
          u.role !== 'student' &&
          (u.email?.toLowerCase() === lowerId ||
            u.loginId?.toLowerCase() === lowerId ||
            u.staffId?.toLowerCase() === lowerId ||
            u.uid.toLowerCase() === lowerId)
      );

      if (
        registryAccount?.passwordHash &&
        (await verifySecret(cleanPass, registryAccount.passwordSalt, registryAccount.passwordHash))
      ) {
        const acctAccess = evaluateUserAccountAccess({
          role: registryAccount.role,
          status: registryAccount.status,
        });
        if (!acctAccess.allowed) {
          setSuspensionNotice(USER_ACCOUNT_DEACTIVATED_ERROR);
          return { success: false, error: USER_ACCOUNT_DEACTIVATED_ERROR };
        }
        if (registryAccount.role !== 'super_admin' && registryAccount.institutionId) {
          const instCheck = await checkInstitutionIsActive(registryAccount.institutionId);
          if (!instCheck.active) {
            setSuspensionNotice(INSTITUTION_DEACTIVATED_LOGIN_ERROR);
            return { success: false, error: INSTITUTION_DEACTIVATED_LOGIN_ERROR };
          }
        }
        setSuspensionNotice(null);
        setUserProfile(stripSecretsForSession(registryAccount));
        closeAuthModal();
        return { success: true };
      }

      setAuthError(GENERIC_ERR);
      return { success: false, error: GENERIC_ERR };
    },
    [usersRegistry, closeAuthModal, checkInstitutionIsActive]
  );

  const logOut = useCallback(async () => {
    try {
      await signOut(auth);
    } catch {}
    setUser(null);
    setUserProfile(null);
    setSuspensionNotice(null);
    try {
      localStorage.removeItem('grafino_auth_profile');
    } catch {}
  }, []);

  const resetPassword = useCallback(
    async (email: string): Promise<{ success: boolean; message?: string; error?: string }> => {
      setAuthError(null);
      if (!isFirebaseConfigured) {
        const msg = 'Password recovery emails require live Firebase Auth configuration. Contact your Campus Admin.';
        setAuthError(msg);
        return { success: false, error: msg };
      }
      try {
        await sendPasswordResetEmail(auth, email.trim());
        return {
          success: true,
          message: 'If an account matches that email, a password reset link has been sent.',
        };
      } catch {
        const msg = 'Unable to send password reset email right now.';
        setAuthError(msg);
        return { success: false, error: msg };
      }
    },
    []
  );

  // Hardened Change Password: updates real Firebase Auth credentials when configured, plus PBKDF2 local registry
  const changePassword = useCallback(
    async (params: {
      identifier?: string;
      currentPassword: string;
      newPassword: string;
    }): Promise<{ success: boolean; message?: string; error?: string }> => {
      setAuthError(null);

      if (!userProfile) {
        const msg = 'You must be signed in to change your password.';
        setAuthError(msg);
        return { success: false, error: msg };
      }

      if (userProfile.role === 'student') {
        const msg = 'Student portal access codes are managed by your campus registrar.';
        setAuthError(msg);
        return { success: false, error: msg };
      }

      const strengthError = validatePasswordStrength(params.newPassword);
      if (strengthError) {
        setAuthError(strengthError);
        return { success: false, error: strengthError };
      }

      const trimmedCurrent = params.currentPassword.trim();
      const trimmedNew = params.newPassword.trim();

      // Live Firebase Auth password change (reauthenticate + updatePassword)
      if (isFirebaseConfigured && auth.currentUser && auth.currentUser.email) {
        try {
          const credential = EmailAuthProvider.credential(auth.currentUser.email, trimmedCurrent);
          await reauthenticateWithCredential(auth.currentUser, credential);
          await updatePassword(auth.currentUser, trimmedNew);
          return { success: true, message: 'Your Firebase account password has been updated securely.' };
        } catch (err: unknown) {
          const errObj = err as { code?: string };
          const msg =
            errObj.code === 'auth/wrong-password' || errObj.code === 'auth/invalid-credential'
              ? 'Current password is incorrect.'
              : 'Unable to update password right now. Please sign in again and retry.';
          setAuthError(msg);
          return { success: false, error: msg };
        }
      }

      const targetAccount = usersRegistry.find(
        u => u.uid === userProfile.uid || u.email?.toLowerCase() === userProfile.email?.toLowerCase()
      );

      if (!targetAccount) {
        const msg = 'Active account record could not be verified.';
        setAuthError(msg);
        return { success: false, error: msg };
      }

      const validCurrent = await verifySecret(
        trimmedCurrent,
        targetAccount.passwordSalt,
        targetAccount.passwordHash
      );
      if (!validCurrent) {
        const msg = 'Current password is incorrect.';
        setAuthError(msg);
        return { success: false, error: msg };
      }

      const newSalt = generateSaltHex();
      const newHash = await computePbkdf2Hash(trimmedNew, newSalt);
      const updatedAccount: UserProfile = {
        ...targetAccount,
        passwordSalt: newSalt,
        passwordHash: newHash,
        updatedAt: new Date().toISOString(),
      };

      setUsersRegistry(prev => prev.map(u => (u.uid === targetAccount.uid ? updatedAccount : u)));
      setUserProfile(stripSecretsForSession(updatedAccount));

      return { success: true, message: 'Your password has been updated securely.' };
    },
    [userProfile, usersRegistry]
  );

  const createInstitutionalAdmin = useCallback(
    async (params: {
      name: string;
      email: string;
      loginId?: string;
      staffId?: string;
      authorities?: ('admin' | 'teacher' | 'staff')[];
      password?: string;
      institutionId: string;
      institutionName: string;
    }): Promise<{ success: boolean; user?: UserProfile; temporaryPassword?: string; error?: string }> => {
      const authzErr = verifyProvisioningCaller(params.institutionId, false);
      if (authzErr) {
        return { success: false, error: authzErr };
      }

      const rawPassword =
        params.password?.trim() || generateSecureTempPassword(params.name || params.institutionName);
      const strengthError = validatePasswordStrength(rawPassword);
      if (strengthError) {
        return { success: false, error: strengthError };
      }

      const cleanEmail = params.email.trim();
      const salt = generateSaltHex();
      const hash = await computePbkdf2Hash(rawPassword, salt);
      const nowIso = new Date().toISOString();
      const baseAdmin: Omit<UserProfile, 'uid'> = {
        email: cleanEmail,
        loginId: params.loginId?.trim() || params.staffId?.trim(),
        staffId: params.staffId?.trim() || params.loginId?.trim(),
        authorities: params.authorities && params.authorities.length > 0 ? params.authorities : ['admin'],
        displayName: params.name.trim(),
        role: 'institution_admin',
        status: 'active',
        institutionId: params.institutionId,
        institutionName: params.institutionName,
        passwordSalt: salt,
        passwordHash: hash,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      let adminUid = 'inst-adm-' + Date.now();
      let newAdmin: UserProfile = { uid: adminUid, ...baseAdmin };

      if (isFirebaseConfigured) {
        let authStepFailed = false;
        try {
          const provisioned = await provisionFirebaseAuthAccountWithRollback(
            cleanEmail,
            rawPassword,
            async uid => {
              const docProfile: UserProfile = { uid, ...baseAdmin };
              try {
                await setDoc(doc(db, 'users', uid), toFirestoreUserPayload(docProfile));
              } catch (setDocErr) {
                (setDocErr as { __stage?: string }).__stage = 'firestore';
                throw setDocErr;
              }
            }
          );
          adminUid = provisioned.uid;
          newAdmin = { uid: adminUid, ...baseAdmin };
        } catch (err: unknown) {
          const stage = (err as { __stage?: string })?.__stage;
          const { code, message } = extractFirestoreErrorDetails(err);
          authStepFailed = stage !== 'firestore';
          if (authStepFailed) {
            const msg =
              code === 'auth/email-already-in-use'
                ? 'An account with this email already exists in Firebase Authentication.'
                : 'Failed to provision Firebase Auth account for this administrator.';
            return { success: false, error: msg };
          }
          console.warn('[AuthContext] createInstitutionalAdmin setDoc failed (Auth account rolled back):', code, message);
          return {
            success: false,
            error: `Saving the Firestore profile failed (${code}: ${message}). Publish the latest Firestore Rules in your Firebase Console and retry.`,
          };
        }
      }

      setUsersRegistry(prev => [
        newAdmin,
        ...prev.filter(
          u =>
            u.email.toLowerCase() !== newAdmin.email.toLowerCase() &&
            (!newAdmin.loginId || u.loginId?.toLowerCase() !== newAdmin.loginId.toLowerCase())
        ),
      ]);

      return { success: true, user: stripSecretsForSession(newAdmin), temporaryPassword: rawPassword };
    },
    [verifyProvisioningCaller]
  );

  const createStaffUser = useCallback(
    async (params: {
      name: string;
      email: string;
      loginId?: string;
      staffId?: string;
      authorities?: ('admin' | 'teacher' | 'staff')[];
      role: 'teacher' | 'institution_admin' | 'registrar' | 'finance_officer' | UserRole;
      institutionId: string;
      institutionName?: string;
      password?: string;
    }): Promise<{ success: boolean; user?: UserProfile; temporaryPassword?: string; error?: string }> => {
      const authzErr = verifyProvisioningCaller(params.institutionId, false);
      if (authzErr) {
        return { success: false, error: authzErr };
      }

      if (params.role === 'super_admin') {
        return { success: false, error: 'Cannot provision super_admin accounts via staff provisioning.' };
      }

      const rawPassword = params.password?.trim() || generateSecureTempPassword(params.name);
      const strengthError = validatePasswordStrength(rawPassword);
      if (strengthError) {
        return { success: false, error: strengthError };
      }

      const cleanEmail = params.email.trim();
      const hasAdminAuth = params.authorities?.includes('admin') || params.role === 'institution_admin';
      const resolvedRole: UserRole = hasAdminAuth ? 'institution_admin' : params.role;
      const salt = generateSaltHex();
      const hash = await computePbkdf2Hash(rawPassword, salt);
      const nowIso = new Date().toISOString();

      const baseStaff: Omit<UserProfile, 'uid'> = {
        email: cleanEmail,
        loginId: params.loginId?.trim() || params.staffId?.trim(),
        staffId: params.staffId?.trim() || params.loginId?.trim(),
        authorities:
          params.authorities && params.authorities.length > 0
            ? params.authorities
            : resolvedRole === 'institution_admin'
              ? ['admin']
              : resolvedRole === 'teacher'
                ? ['teacher']
                : ['staff'],
        displayName: params.name.trim(),
        role: resolvedRole,
        status: 'active',
        institutionId: params.institutionId,
        institutionName: params.institutionName,
        passwordSalt: salt,
        passwordHash: hash,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      let staffUid = 'stf-' + Date.now();
      let newStaff: UserProfile = { uid: staffUid, ...baseStaff };

      if (isFirebaseConfigured) {
        try {
          const provisioned = await provisionFirebaseAuthAccountWithRollback(
            cleanEmail,
            rawPassword,
            async uid => {
              const docProfile: UserProfile = { uid, ...baseStaff };
              try {
                await setDoc(doc(db, 'users', uid), toFirestoreUserPayload(docProfile));
              } catch (setDocErr) {
                (setDocErr as { __stage?: string }).__stage = 'firestore';
                throw setDocErr;
              }
            }
          );
          staffUid = provisioned.uid;
          newStaff = { uid: staffUid, ...baseStaff };
        } catch (err: unknown) {
          const stage = (err as { __stage?: string })?.__stage;
          const { code, message } = extractFirestoreErrorDetails(err);
          if (stage !== 'firestore') {
            const msg =
              code === 'auth/email-already-in-use'
                ? 'An account with this email already exists in Firebase Authentication.'
                : 'Failed to provision Firebase Auth account for this staff member.';
            return { success: false, error: msg };
          }
          console.warn('[AuthContext] createStaffUser setDoc failed (Auth account rolled back):', code, message);
          return {
            success: false,
            error: `Failed to persist staff profile to Firestore (${code}: ${message}). Publish the latest Firestore Rules and retry.`,
          };
        }
      }

      setUsersRegistry(prev => [
        newStaff,
        ...prev.filter(
          u =>
            u.email.toLowerCase() !== newStaff.email.toLowerCase() &&
            (!newStaff.loginId || u.loginId?.toLowerCase() !== newStaff.loginId.toLowerCase())
        ),
      ]);

      return { success: true, user: stripSecretsForSession(newStaff), temporaryPassword: rawPassword };
    },
    [verifyProvisioningCaller]
  );

  const upsertStaffUser = useCallback(
    async (params: {
      name: string;
      email: string;
      loginId?: string;
      staffId?: string;
      authorities: ('admin' | 'teacher' | 'staff')[];
      role: UserRole;
      institutionId: string;
      institutionName?: string;
      password?: string;
    }): Promise<{
      success: boolean;
      user?: UserProfile;
      temporaryPassword?: string;
      notice?: string;
      passwordResetSent?: boolean;
      error?: string;
    }> => {
      const authzErr = verifyProvisioningCaller(params.institutionId, false);
      if (authzErr) {
        return { success: false, error: authzErr };
      }

      if (params.role === 'super_admin') {
        return { success: false, error: 'Cannot assign super_admin role via staff directory.' };
      }

      const cleanEmail = params.email.trim();
      const cleanStaffId = params.staffId?.trim();
      const cleanLoginId = params.loginId?.trim();

      let existing = usersRegistry.find(
        u =>
          u.email?.toLowerCase() === cleanEmail.toLowerCase() ||
          (cleanStaffId && u.staffId?.toLowerCase() === cleanStaffId.toLowerCase()) ||
          (cleanLoginId && u.loginId?.toLowerCase() === cleanLoginId.toLowerCase())
      );

      // On fresh origins where local memory is not yet populated, query Firestore /users before provisioning
      if (!existing && isFirebaseConfigured) {
        try {
          const isSuper = userProfile?.role === 'super_admin';
          const byEmailQ = isSuper
            ? query(collection(db, 'users'), where('email', '==', cleanEmail))
            : query(
                collection(db, 'users'),
                where('institutionId', '==', params.institutionId),
                where('email', '==', cleanEmail)
              );
          const emailSnap = await getDocs(byEmailQ);
          if (!emailSnap.empty) {
            const firstDoc = emailSnap.docs[0];
            existing = sanitizeStoredProfile({
              ...(firstDoc.data() as Record<string, unknown>),
              uid: firstDoc.id,
            });
          } else if (cleanStaffId) {
            const byStaffIdQ = isSuper
              ? query(collection(db, 'users'), where('staffId', '==', cleanStaffId))
              : query(
                  collection(db, 'users'),
                  where('institutionId', '==', params.institutionId),
                  where('staffId', '==', cleanStaffId)
                );
            const staffSnap = await getDocs(byStaffIdQ);
            if (!staffSnap.empty) {
              const firstDoc = staffSnap.docs[0];
              existing = sanitizeStoredProfile({
                ...(firstDoc.data() as Record<string, unknown>),
                uid: firstDoc.id,
              });
            }
          }
        } catch (lookupErr) {
          const { code, message } = extractFirestoreErrorDetails(lookupErr);
          console.error('[AuthContext] upsertStaffUser Firestore lookup failed:', code, message);
        }
      }

      if (existing && existing.role === 'super_admin') {
        return { success: false, error: 'Cannot overwrite a super_admin account.' };
      }

      if (
        existing &&
        userProfile?.role !== 'super_admin' &&
        existing.institutionId &&
        existing.institutionId !== params.institutionId
      ) {
        return { success: false, error: 'Target account belongs to a different institution.' };
      }

      const explicitPass = params.password?.trim();
      if (explicitPass) {
        const strengthErr = validatePasswordStrength(explicitPass);
        if (strengthErr) {
          return { success: false, error: strengthErr };
        }
      }

      const hasAdminAuth = params.authorities.includes('admin');
      const resolvedRole: UserRole = hasAdminAuth
        ? 'institution_admin'
        : params.authorities.includes('teacher')
          ? 'teacher'
          : params.role || 'registrar';

      let passwordSalt = existing?.passwordSalt;
      let passwordHash = existing?.passwordHash;
      let generatedPass: string | undefined;
      let notice: string | undefined;
      let passwordResetSent = false;

      if (!isFirebaseConfigured) {
        if (explicitPass) {
          passwordSalt = generateSaltHex();
          passwordHash = await computePbkdf2Hash(explicitPass, passwordSalt);
          generatedPass = explicitPass;
        } else if (!passwordHash) {
          generatedPass = generateSecureTempPassword(params.name);
          passwordSalt = generateSaltHex();
          passwordHash = await computePbkdf2Hash(generatedPass, passwordSalt);
        }
      }

      let resolvedUid = existing?.uid || 'stf-' + Date.now();
      const existsInCloudUsers = Boolean(existing);

      // In live Firebase mode, only provision a new Firebase Auth account when no existing /users doc was found
      if (isFirebaseConfigured && !existsInCloudUsers) {
        const authPass = explicitPass || generateSecureTempPassword(params.name);
        try {
          const provisioned = await provisionFirebaseAuthAccount(cleanEmail, authPass);
          resolvedUid = provisioned.uid;
          generatedPass = authPass;
        } catch (err: unknown) {
          const { code, message } = extractFirestoreErrorDetails(err);
          console.error('[AuthContext] upsertStaffUser provision failed:', code, message);
          const msg =
            code === 'auth/email-already-in-use'
              ? 'An account with this email already exists in Firebase Authentication without a linked Firestore profile.'
              : `Failed to provision Firebase Auth account for this staff user (${code}).`;
          return { success: false, error: msg };
        }
      }

      const updatedUser: UserProfile = {
        uid: resolvedUid,
        email: cleanEmail,
        loginId: cleanLoginId || cleanStaffId || existing?.loginId,
        staffId: cleanStaffId || existing?.staffId,
        authorities: params.authorities,
        displayName: params.name.trim(),
        role: resolvedRole,
        status: existing?.status || 'active',
        institutionId: params.institutionId,
        institutionName: params.institutionName || existing?.institutionName,
        passwordSalt,
        passwordHash,
        createdAt: existing?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      if (isFirebaseConfigured) {
        try {
          await setDoc(doc(db, 'users', updatedUser.uid), toFirestoreUserPayload(updatedUser), { merge: true });
        } catch (err) {
          const { code, message } = extractFirestoreErrorDetails(err);
          console.error('[AuthContext] upsertStaffUser setDoc failed:', code, message);
          return {
            success: false,
            error: `Failed to save staff profile to Firestore (${code}: ${message}). Check Firestore security rules.`,
          };
        }

        // Client Firebase SDK cannot overwrite another user's Firebase Auth password; send reset email instead
        if (existsInCloudUsers && explicitPass) {
          try {
            await sendPasswordResetEmail(auth, cleanEmail);
            passwordResetSent = true;
            notice = `Profile updated in Firestore. Because Firebase Auth passwords cannot be overwritten directly from another browser, a password reset email was sent to ${cleanEmail}.`;
          } catch (resetErr) {
            const { code, message } = extractFirestoreErrorDetails(resetErr);
            console.error('[AuthContext] upsertStaffUser password reset email failed:', code, message);
            notice = `Profile updated in Firestore, but sending a password reset email to ${cleanEmail} failed (${code}). Ask the user to reset their password from the sign-in screen.`;
          }
        }
      }

      setUsersRegistry(prev => [
        updatedUser,
        ...prev.filter(
          u =>
            u.uid !== updatedUser.uid &&
            u.email.toLowerCase() !== updatedUser.email.toLowerCase() &&
            (!updatedUser.loginId || u.loginId?.toLowerCase() !== updatedUser.loginId.toLowerCase())
        ),
      ]);

      if (
        userProfile &&
        (userProfile.uid === updatedUser.uid ||
          userProfile.email.toLowerCase() === updatedUser.email.toLowerCase())
      ) {
        setUserProfile(stripSecretsForSession(updatedUser));
      }

      return {
        success: true,
        user: stripSecretsForSession(updatedUser),
        temporaryPassword: generatedPass,
        notice,
        passwordResetSent,
      };
    },
    [usersRegistry, userProfile, verifyProvisioningCaller]
  );

  const createStudentUser = useCallback(
    async (params: {
      fullName: string;
      rollId: string;
      institutionId: string;
      email?: string;
      accessCode?: string;
      password?: string;
    }): Promise<{ success: boolean; user?: UserProfile; uniqueId: string; accessCode?: string; error?: string }> => {
      const uniqueId = params.rollId.trim().toUpperCase();
      const authzErr = verifyProvisioningCaller(params.institutionId, true);
      if (authzErr) {
        return { success: false, uniqueId, error: authzErr };
      }

      const studentEmail = isFirebaseConfigured
        ? `${uniqueId.toLowerCase()}@student.ems`
        : params.email?.trim() || `${uniqueId.toLowerCase()}@student.ems`;
      const accessCode =
        params.accessCode?.trim() ||
        params.password?.trim() ||
        generateSecureTempPassword(params.fullName);

      const salt = generateSaltHex();
      const hash = await computePbkdf2Hash(accessCode, salt);
      const nowIso = new Date().toISOString();

      const baseStudent: Omit<UserProfile, 'uid'> = {
        studentId: uniqueId,
        studentRollId: uniqueId,
        loginId: uniqueId,
        email: studentEmail,
        displayName: params.fullName.trim(),
        role: 'student',
        status: 'active',
        authorities: [],
        institutionId: params.institutionId,
        passwordSalt: salt,
        passwordHash: hash,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      let studentUid = 'stu-' + Date.now();
      let newStudent: UserProfile = { uid: studentUid, ...baseStudent };

      if (isFirebaseConfigured) {
        try {
          const provisioned = await provisionFirebaseAuthAccountWithRollback(
            studentEmail,
            accessCode,
            async uid => {
              const docProfile: UserProfile = { uid, ...baseStudent };
              try {
                await setDoc(doc(db, 'users', uid), toFirestoreUserPayload(docProfile));
              } catch (setDocErr) {
                (setDocErr as { __stage?: string }).__stage = 'firestore';
                throw setDocErr;
              }
            }
          );
          studentUid = provisioned.uid;
          newStudent = { uid: studentUid, ...baseStudent };
        } catch (err: unknown) {
          const stage = (err as { __stage?: string })?.__stage;
          const { code, message } = extractFirestoreErrorDetails(err);
          if (stage !== 'firestore') {
            console.warn('[AuthContext] createStudentUser provision failed:', code, message);
            const msg =
              code === 'auth/email-already-in-use'
                ? 'A student account with this Roll ID already exists in Firebase Authentication.'
                : `Failed to provision Firebase Auth account for this student (${code}).`;
            return { success: false, uniqueId, error: msg };
          }
          console.warn('[AuthContext] createStudentUser setDoc failed (Auth account rolled back):', code, message);
          return {
            success: false,
            uniqueId,
            error: `Failed to save student user profile to Firestore (${code}: ${message}). Publish the latest Firestore Rules and retry.`,
          };
        }
      }

      setUsersRegistry(prev => [
        newStudent,
        ...prev.filter(
          u =>
            !(
              u.studentId?.toUpperCase() === uniqueId &&
              u.institutionId === params.institutionId
            )
        ),
      ]);

      return {
        success: true,
        user: stripSecretsForSession(newStudent),
        uniqueId,
        accessCode,
      };
    },
    [verifyProvisioningCaller]
  );

  const toggleUserStatus = useCallback(
    async (uid: string): Promise<{ success: boolean; status?: 'active' | 'deactivated'; error?: string }> => {
      if (!userProfile || userProfile.role !== 'super_admin') {
        return { success: false, error: 'Only Super Admin can activate or deactivate institutional admin accounts.' };
      }

      const target = usersRegistry.find(u => u.uid === uid);
      if (!target) {
        return { success: false, error: 'User account not found.' };
      }
      if (target.role === 'super_admin' || target.uid === SUPER_ADMIN_CONFIG.uid) {
        return { success: false, error: 'Super Admin accounts cannot be deactivated.' };
      }

      const nextStatus: 'active' | 'deactivated' =
        target.status === 'deactivated' ? 'active' : 'deactivated';
      const updatedUser: UserProfile = {
        ...target,
        status: nextStatus,
        updatedAt: new Date().toISOString(),
      };

      if (isFirebaseConfigured) {
        try {
          await setDoc(
            doc(db, 'users', uid),
            toFirestoreUserPayload(updatedUser, { includeActiveStatus: true }),
            { merge: true }
          );
        } catch (err) {
          const { code, message } = extractFirestoreErrorDetails(err);
          console.warn('[AuthContext] toggleUserStatus failed:', code, message);
          return {
            success: false,
            error:
              code === 'permission-denied'
                ? 'Permission denied updating account status. Open Firestore Rules and publish the latest rules in Firebase Console, then retry.'
                : `Failed to update user status in Firestore (${code}: ${message}).`,
          };
        }
      }

      setUsersRegistry(prev => prev.map(u => (u.uid === uid ? updatedUser : u)));
      try {
        window.dispatchEvent(new Event('grafino:users-updated'));
      } catch {}

      return { success: true, status: nextStatus };
    },
    [userProfile, usersRegistry]
  );

  const deleteUserAccount = useCallback(
    async (uid: string): Promise<{ success: boolean; error?: string }> => {
      if (!userProfile) {
        return { success: false, error: 'Authentication required.' };
      }
      const target = usersRegistry.find(u => u.uid === uid);
      const isSuper = userProfile.role === 'super_admin';
      const isCampusAdminCaller = hasAdminBadge({
        role: userProfile.role,
        authorities: userProfile.authorities,
      });

      if (!isSuper && !isCampusAdminCaller) {
        return { success: false, error: 'Administrator authority is required to delete user accounts.' };
      }
      if (uid === SUPER_ADMIN_CONFIG.uid || target?.role === 'super_admin') {
        return { success: false, error: 'Super Admin accounts cannot be deleted.' };
      }
      if (uid === userProfile.uid) {
        return { success: false, error: 'You cannot delete your own active account.' };
      }
      if (
        !isSuper &&
        target?.institutionId &&
        target.institutionId !== userProfile.institutionId
      ) {
        return { success: false, error: 'Cannot delete user accounts outside your institution.' };
      }

      if (isFirebaseConfigured) {
        try {
          await deleteDoc(doc(db, 'users', uid));
        } catch (err) {
          const { code, message } = extractFirestoreErrorDetails(err);
          console.error('[AuthContext] deleteUserAccount failed:', code, message);
          return { success: false, error: `Failed to delete user profile from Firestore (${code}: ${message}).` };
        }
      }

      setUsersRegistry(prev => prev.filter(u => u.uid !== uid));
      try {
        window.dispatchEvent(new Event('grafino:users-updated'));
      } catch {}

      return { success: true };
    },
    [userProfile, usersRegistry]
  );

  const deleteUserAccountByMatch = useCallback(
    async (match: {
      email?: string;
      staffId?: string;
      loginId?: string;
      studentId?: string;
      rollId?: string;
      institutionId?: string;
    }): Promise<{ success: boolean; deletedUids: string[]; error?: string }> => {
      if (!userProfile) {
        return { success: false, deletedUids: [], error: 'Authentication required.' };
      }
      const cleanEmail = match.email?.trim().toLowerCase();
      const cleanStaffId = match.staffId?.trim().toLowerCase();
      const cleanLoginId = match.loginId?.trim().toLowerCase();
      const cleanStudentId = match.studentId?.trim().toLowerCase();
      const cleanRollId = match.rollId?.trim().toLowerCase();

      const matchedUids = new Set<string>();
      usersRegistry.forEach(u => {
        if (u.role === 'super_admin' || u.uid === SUPER_ADMIN_CONFIG.uid || u.uid === userProfile.uid) {
          return;
        }
        if (match.institutionId && u.institutionId && u.institutionId !== match.institutionId) {
          return;
        }
        const hit =
          (cleanEmail && u.email?.toLowerCase() === cleanEmail) ||
          (cleanStaffId && u.staffId?.toLowerCase() === cleanStaffId) ||
          (cleanLoginId && u.loginId?.toLowerCase() === cleanLoginId) ||
          (cleanStudentId && (u.studentId?.toLowerCase() === cleanStudentId || u.uid.toLowerCase() === cleanStudentId)) ||
          (cleanRollId && (u.studentRollId?.toLowerCase() === cleanRollId || u.loginId?.toLowerCase() === cleanRollId));
        if (hit) {
          matchedUids.add(u.uid);
        }
      });

      if (matchedUids.size === 0 && isFirebaseConfigured && match.institutionId) {
        try {
          const isSuper = userProfile.role === 'super_admin';
          const q = isSuper
            ? query(collection(db, 'users'), where('institutionId', '==', match.institutionId))
            : query(collection(db, 'users'), where('institutionId', '==', userProfile.institutionId || match.institutionId));
          const snap = await getDocs(q);
          snap.docs.forEach(d => {
            const data = d.data() as Record<string, unknown>;
            if (data.role === 'super_admin' || d.id === SUPER_ADMIN_CONFIG.uid || d.id === userProfile.uid) {
              return;
            }
            const emailVal = typeof data.email === 'string' ? data.email.toLowerCase() : '';
            const staffIdVal = typeof data.staffId === 'string' ? data.staffId.toLowerCase() : '';
            const loginIdVal = typeof data.loginId === 'string' ? data.loginId.toLowerCase() : '';
            const studentIdVal = typeof data.studentId === 'string' ? data.studentId.toLowerCase() : '';
            const rollIdVal = typeof data.studentRollId === 'string' ? data.studentRollId.toLowerCase() : '';
            if (
              (cleanEmail && emailVal === cleanEmail) ||
              (cleanStaffId && staffIdVal === cleanStaffId) ||
              (cleanLoginId && loginIdVal === cleanLoginId) ||
              (cleanStudentId && (studentIdVal === cleanStudentId || d.id.toLowerCase() === cleanStudentId)) ||
              (cleanRollId && (rollIdVal === cleanRollId || loginIdVal === cleanRollId))
            ) {
              matchedUids.add(d.id);
            }
          });
        } catch (err) {
          const { code, message } = extractFirestoreErrorDetails(err);
          console.error('[AuthContext] deleteUserAccountByMatch lookup failed:', code, message);
        }
      }

      const deletedUids: string[] = [];
      for (const uid of matchedUids) {
        const res = await deleteUserAccount(uid);
        if (res.success) {
          deletedUids.push(uid);
        }
      }

      return { success: true, deletedUids };
    },
    [userProfile, usersRegistry, deleteUserAccount]
  );

  const sendPasswordResetToUser = useCallback(
    async (email: string): Promise<{ success: boolean; message?: string; error?: string }> => {
      const cleanEmail = email.trim();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        return { success: false, error: 'A valid email address is required to send a password reset link.' };
      }
      if (!isFirebaseConfigured) {
        return {
          success: false,
          error: 'Password reset emails require live Firebase Authentication configuration.',
        };
      }
      try {
        await sendPasswordResetEmail(auth, cleanEmail);
        return {
          success: true,
          message: `Password reset link sent to ${cleanEmail}`,
        };
      } catch (err) {
        const { code, message } = extractFirestoreErrorDetails(err);
        console.error('[AuthContext] sendPasswordResetToUser failed:', code, message);
        const friendly =
          code === 'auth/user-not-found'
            ? `No Firebase Auth account found for ${cleanEmail}.`
            : code === 'auth/invalid-email'
              ? `Invalid email address: ${cleanEmail}.`
              : `Unable to send password reset link to ${cleanEmail} (${code}).`;
        return { success: false, error: friendly };
      }
    },
    []
  );

  const institutionalAdmins = useMemo(
    () =>
      usersRegistry
        .filter(u => hasAdminBadge({ role: u.role, authorities: u.authorities }))
        .map(stripSecretsForSession),
    [usersRegistry]
  );

  const safeUsersRegistry = useMemo(() => usersRegistry.map(stripSecretsForSession), [usersRegistry]);

  const contextValue = useMemo<AuthContextType>(
    () => ({
      user,
      userProfile,
      loading,
      authError,
      setAuthError,
      suspensionNotice,
      setSuspensionNotice,
      isAuthModalOpen,
      openAuthModal,
      closeAuthModal,
      isChangePasswordModalOpen,
      openChangePasswordModal,
      closeChangePasswordModal,
      needsSuperAdminBootstrap,
      bootstrapSuperAdminPassword,
      signIn,
      logOut,
      resetPassword,
      changePassword,
      createInstitutionalAdmin,
      createStaffUser,
      upsertStaffUser,
      createStudentUser,
      toggleUserStatus,
      deleteUserAccount,
      deleteUserAccountByMatch,
      sendPasswordResetToUser,
      institutionalAdmins,
      usersRegistry: safeUsersRegistry,
      firestoreConnected,
      firestoreStatusMsg,
      checkFirestoreConnection,
      isRulesModalOpen,
      setIsRulesModalOpen,
    }),
    [
      user,
      userProfile,
      loading,
      authError,
      suspensionNotice,
      isAuthModalOpen,
      openAuthModal,
      closeAuthModal,
      isChangePasswordModalOpen,
      openChangePasswordModal,
      closeChangePasswordModal,
      needsSuperAdminBootstrap,
      bootstrapSuperAdminPassword,
      signIn,
      logOut,
      resetPassword,
      changePassword,
      createInstitutionalAdmin,
      createStaffUser,
      upsertStaffUser,
      createStudentUser,
      toggleUserStatus,
      deleteUserAccount,
      deleteUserAccountByMatch,
      sendPasswordResetToUser,
      institutionalAdmins,
      safeUsersRegistry,
      firestoreConnected,
      firestoreStatusMsg,
      checkFirestoreConnection,
      isRulesModalOpen,
    ]
  );

  return <AuthContext.Provider value={contextValue}>{children}</AuthContext.Provider>;
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
