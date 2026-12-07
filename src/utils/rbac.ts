import { UserRole } from '../types';

export type ModuleId =
  | 'super_admin'
  | 'institutions'
  | 'dashboard'
  | 'classes'
  | 'students'
  | 'staff'
  | 'timetable'
  | 'attendance'
  | 'attendance_reports'
  | 'fees'
  | 'exams'
  | 'holidays_closures'
  | 'institution_profile'
  | 'document_designer'
  | 'audit_trail'
  | 'portal';

export interface RBACContext {
  role: UserRole;
  authorities?: ('admin' | 'teacher' | 'staff')[];
}

const STAFF_ROLES: ReadonlySet<string> = new Set<UserRole>([
  'super_admin',
  'institution_admin',
  'registrar',
  'teacher',
  'finance_officer',
]);

const BASE_ROLE_MODULES: Record<UserRole, ModuleId[]> = {
  super_admin: ['super_admin', 'institutions', 'audit_trail'],
  institution_admin: [
    'dashboard',
    'classes',
    'students',
    'staff',
    'timetable',
    'attendance',
    'attendance_reports',
    'fees',
    'exams',
    'holidays_closures',
    'institution_profile',
    'document_designer',
    'audit_trail',
  ],
  registrar: ['students', 'attendance', 'attendance_reports', 'timetable', 'audit_trail'],
  teacher: ['attendance', 'attendance_reports', 'students', 'timetable', 'exams'],
  finance_officer: ['fees', 'attendance', 'students', 'audit_trail'],
  student: ['portal', 'timetable', 'exams', 'fees'],
  parent: ['portal', 'timetable', 'exams', 'fees'],
};

/**
 * Only verified staff roles can hold or exercise an administrative badge.
 * Students, parents, and unknown roles NEVER receive admin authority even if `authorities` contains 'admin'.
 */
export function hasAdminBadge(ctx: RBACContext | null | undefined): boolean {
  if (!ctx || typeof ctx !== 'object' || typeof ctx.role !== 'string') {
    return false;
  }
  if (!STAFF_ROLES.has(ctx.role)) {
    return false;
  }
  return (
    ctx.role === 'super_admin' ||
    ctx.role === 'institution_admin' ||
    Boolean(Array.isArray(ctx.authorities) && ctx.authorities.includes('admin'))
  );
}

export function getAllowedModulesForUser(ctx: RBACContext | null | undefined): ModuleId[] {
  if (!ctx || typeof ctx !== 'object' || typeof ctx.role !== 'string') {
    return ['portal'];
  }
  const isKnownRole = Object.prototype.hasOwnProperty.call(BASE_ROLE_MODULES, ctx.role);
  if (!isKnownRole) {
    // Unknown roles fail closed to least-privilege personal portal with zero authority elevation
    return ['portal'];
  }

  const allowed = new Set<ModuleId>(BASE_ROLE_MODULES[ctx.role]);

  // Dual-authority staff with the 'admin' badge gain access to campus classes, fees & dashboard
  if (
    STAFF_ROLES.has(ctx.role) &&
    ctx.role !== 'super_admin' &&
    Array.isArray(ctx.authorities) &&
    ctx.authorities.includes('admin')
  ) {
    allowed.add('classes');
    allowed.add('fees');
    allowed.add('dashboard');
    allowed.add('attendance_reports');
  }

  return Array.from(allowed);
}

export function canAccessModule(moduleId: string, ctx: RBACContext | null | undefined): boolean {
  if (typeof moduleId !== 'string' || !moduleId) {
    return false;
  }
  const allowed = getAllowedModulesForUser(ctx);
  return allowed.includes(moduleId as ModuleId);
}

export function getDefaultModuleForRole(role: UserRole | null | undefined): ModuleId {
  if (typeof role !== 'string') {
    return 'portal';
  }
  switch (role) {
    case 'super_admin':
      return 'super_admin';
    case 'institution_admin':
      return 'dashboard';
    case 'finance_officer':
      return 'fees';
    case 'teacher':
      return 'attendance';
    case 'registrar':
      return 'students';
    case 'student':
    case 'parent':
    default:
      // Fail closed to least-privilege portal for unknown roles
      return 'portal';
  }
}

export const INSTITUTION_DEACTIVATED_LOGIN_ERROR =
  'This institution has been deactivated by the Super Admin. Please contact support to restore access.';

export const INSTITUTION_DEACTIVATED_KICKOUT_NOTICE =
  'Your institution has been deactivated by the Super Admin. You have been signed out.';

export interface InstitutionAccessCheckInput {
  role: UserRole | string | null | undefined;
  institutionId?: string | null;
  institutionStatus?: string | null;
}

/**
 * Evaluates whether a user is allowed to access the system given their institution's status.
 * Super Admins retain unrestricted access so they can inspect and reactivate deactivated campuses.
 * Every non-super_admin role is blocked whenever their institution status is not 'active'.
 */
export function evaluateInstitutionAccess(
  input: InstitutionAccessCheckInput
): { allowed: boolean; error?: string } {
  if (input.role === 'super_admin') {
    return { allowed: true };
  }
  if (!input.institutionId) {
    return { allowed: true };
  }
  const status = typeof input.institutionStatus === 'string' ? input.institutionStatus.trim().toLowerCase() : '';
  if (status && status !== 'active') {
    return {
      allowed: false,
      error: INSTITUTION_DEACTIVATED_LOGIN_ERROR,
    };
  }
  return { allowed: true };
}

export const USER_ACCOUNT_DEACTIVATED_ERROR =
  'Your account has been deactivated by the Super Admin.';

export const USER_ACCOUNT_KICKOUT_NOTICE =
  'Your account has been deactivated or removed by the Super Admin. You have been signed out.';

export interface UserAccountAccessCheckInput {
  role: UserRole | string | null | undefined;
  status?: 'active' | 'deactivated' | string | null;
}

/**
 * Evaluates whether a user account itself is permitted to sign in or stay signed in.
 * Super Admin accounts are exempt; any non-super_admin account with status === 'deactivated' is blocked.
 */
export function evaluateUserAccountAccess(
  input: UserAccountAccessCheckInput
): { allowed: boolean; error?: string } {
  if (input.role === 'super_admin') {
    return { allowed: true };
  }
  const status = typeof input.status === 'string' ? input.status.trim().toLowerCase() : 'active';
  if (status === 'deactivated') {
    return {
      allowed: false,
      error: USER_ACCOUNT_DEACTIVATED_ERROR,
    };
  }
  return { allowed: true };
}

/**
 * Filters out students with enrollmentStatus === 'Archived' so Fee & Financial Management
 * excludes archived students from ledgers, KPI totals, class counts, and bulk challan generation.
 */
export function filterActiveStudentsForBilling<T extends { enrollmentStatus?: string }>(
  students: T[]
): T[] {
  return students.filter(s => s.enrollmentStatus !== 'Archived');
}

export const AUDIT_LOG_ALLOWED_ROLES: ReadonlySet<UserRole> = new Set<UserRole>([
  'super_admin',
  'institution_admin',
  'registrar',
  'teacher',
  'finance_officer',
]);

export interface BuildAuditLogInput {
  id: string;
  timestamp: string;
  authoritativeRole?: UserRole | null;
  fallbackRole: UserRole;
  actionType: 'CREATE' | 'UPDATE' | 'DELETE' | 'PAYMENT' | 'ATTENDANCE' | 'MARKS' | 'ARCHIVE';
  module: string;
  targetRecord: string;
  details: string;
  targetInstitutionId?: string;
  userInstitutionId?: string;
  currentInstitutionId?: string;
}

export interface ValidatedAuditLogPayload {
  id: string;
  institutionId: string;
  timestamp: string;
  role: UserRole;
  actionType: 'CREATE' | 'UPDATE' | 'DELETE' | 'PAYMENT' | 'ATTENDANCE' | 'MARKS' | 'ARCHIVE';
  module: string;
  targetRecord: string;
  details: string;
}

/**
 * Constructs a Firestore-rule-compliant audit log payload using the caller's authoritative
 * profile role and tenant institutionId (never a UI view-switcher role or empty tenant ID).
 * Returns null for non-staff roles or when no valid institutionId can be resolved.
 */
export function buildValidatedAuditLogPayload(
  input: BuildAuditLogInput
): ValidatedAuditLogPayload | null {
  const effectiveRole: UserRole = input.authoritativeRole || input.fallbackRole;
  if (!AUDIT_LOG_ALLOWED_ROLES.has(effectiveRole)) {
    return null;
  }

  const rawInstitutionId =
    effectiveRole === 'super_admin'
      ? (input.targetInstitutionId || input.currentInstitutionId || input.userInstitutionId || 'platform')
      : (input.userInstitutionId || input.targetInstitutionId || input.currentInstitutionId || '');

  const institutionId = rawInstitutionId.trim().slice(0, 128);
  const id = input.id.trim().slice(0, 128);
  if (!id || !institutionId) {
    return null;
  }

  return {
    id,
    institutionId,
    timestamp: input.timestamp.trim().slice(0, 64),
    role: effectiveRole,
    actionType: input.actionType,
    module: input.module.trim().slice(0, 80),
    targetRecord: input.targetRecord.trim().slice(0, 150),
    details: input.details.trim().slice(0, 1000),
  };
}

const VALID_FIRESTORE_USER_KEYS: ReadonlySet<string> = new Set([
  'uid',
  'email',
  'displayName',
  'role',
  'status',
  'institutionId',
  'institutionName',
  'studentId',
  'studentRollId',
  'linkedStudentIds',
  'staffId',
  'loginId',
  'authorities',
  'photoURL',
  'createdAt',
  'updatedAt',
]);

const VALID_STAFF_AUTHORITIES: ReadonlySet<string> = new Set(['admin', 'teacher', 'staff']);

/**
 * Serializes a user profile for Firestore `/users/{uid}` writes.
 * - Strips all client-only secret fields (`password`, `passwordHash`, `passwordSalt`) and unknown keys.
 * - Omits default `status: 'active'` unless `includeActiveStatus` is explicitly true so profile
 *   creation remains compatible with both legacy deployed Firestore rules (before `status` was added
 *   to `hasOnly`) and updated rules where an omitted `status` means active.
 */
export function buildFirestoreUserPayload(
  profile: Record<string, unknown>,
  options?: { includeActiveStatus?: boolean }
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, rawValue] of Object.entries(profile)) {
    if (rawValue === undefined || !VALID_FIRESTORE_USER_KEYS.has(key)) continue;

    if (key === 'status') {
      if (rawValue === 'active' && !options?.includeActiveStatus) {
        continue;
      }
      if (rawValue === 'active' || rawValue === 'deactivated') {
        out.status = rawValue;
      }
      continue;
    }

    if (key === 'uid' && typeof rawValue === 'string') {
      out.uid = rawValue.trim().slice(0, 128);
      continue;
    }
    if (key === 'email' && typeof rawValue === 'string') {
      out.email = rawValue.trim().slice(0, 256);
      continue;
    }
    if (key === 'displayName' && typeof rawValue === 'string') {
      out.displayName = rawValue.trim().slice(0, 120) || 'User';
      continue;
    }
    if (key === 'institutionId' && typeof rawValue === 'string') {
      const trimmed = rawValue.trim().slice(0, 128);
      if (trimmed) out.institutionId = trimmed;
      continue;
    }
    if (key === 'authorities' && Array.isArray(rawValue)) {
      const cleaned = rawValue
        .filter((item): item is string => typeof item === 'string' && VALID_STAFF_AUTHORITIES.has(item))
        .slice(0, 5);
      if (cleaned.length > 0) {
        out.authorities = cleaned;
      }
      continue;
    }
    if (key === 'linkedStudentIds' && Array.isArray(rawValue)) {
      out.linkedStudentIds = rawValue
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .slice(0, 10);
      continue;
    }
    if (key === 'photoURL' && typeof rawValue === 'string') {
      const trimmed = rawValue.trim();
      if (trimmed && trimmed.length <= 1024) {
        out.photoURL = trimmed;
      }
      continue;
    }

    out[key] = rawValue;
  }
  return out;
}



