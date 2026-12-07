import React, { createContext, useContext, useState, useMemo, useCallback, useEffect, useRef } from 'react';
import {
  UserRole,
  Institution,
  Student,
  Staff,
  ClassGroup,
  ClassSection,
  TimetableSlot,
  AttendanceRecord,
  CustomFine,
  FeeInvoice,
  FeePayment,
  ClassFeeStructure,
  FeeBillingMode,
  LateFineType,
  StudentDiscountType,
  StudentDiscountScope,
  Exam,
  ExamScore,
  Notice,
  AuditLogEntry,
  GradingPreset,
  GradingBoundary,
  ToastMessage,
  DocumentTemplate,
  SchoolHolidayRecord,
} from '../types/index.ts';
import {
  INITIAL_INSTITUTIONS,
  INITIAL_CLASSES,
  INITIAL_STAFF,
  INITIAL_STUDENTS,
  INITIAL_TIMETABLE,
  INITIAL_ATTENDANCE,
  INITIAL_FEE_INVOICES,
  INITIAL_PAYMENTS,
  INITIAL_EXAMS,
  INITIAL_EXAM_SCORES,
  INITIAL_NOTICES,
  INITIAL_AUDIT_LOGS,
} from '../data/mockData.ts';
import { addMonthsToIsoDate, toLocalIsoDate } from '../utils/campusSubscription';
import {
  DEFAULT_K12_BOUNDARIES,
  DEFAULT_UNIVERSITY_BOUNDARIES,
  detectTimetableConflicts,
  generateFeeInstallments,
  generateMonthlyFeeBreakdown,
  getAcademicMonthOptions,
  getCurrentMonthKey,
  getLocalISODate,
  resolveSessionStartYearForMonth,
  evaluateDueDateActivation,
  getInvoicePeriodMetrics,
  applyStudentFeeAdjustment,
  calculateLateFine,
  createDefaultSchoolHolidays,
  parseStudentCsv,
  formatPKR,
  getClassDefaultSubjects,
  getResolvedClassSubjects,
  getDefaultSectionStream,
  getSectionStreamMeta,
  resolveExamBooksFromSectionState,
} from '../utils/academicCalculations.ts';
import { useToastActions } from './ToastContext.tsx';
import { useAuth } from './AuthContext.tsx';
import { hasAdminBadge, buildValidatedAuditLogPayload } from '../utils/rbac.ts';
import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  writeBatch,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, db, isFirebaseConfigured, OperationType, handleFirestoreError } from '../firebase.ts';

const EMPTY_TOASTS: ToastMessage[] = [];

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map(item => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

interface EMSContextType {
  // Theme (Dark Mode)
  isDarkMode: boolean;
  toggleDarkMode: () => void;

  // Global Shell & RBAC
  currentRole: UserRole;
  setCurrentRole: (role: UserRole) => void;
  currentInstitution: Institution;
  institutions: Institution[];
  setCurrentInstitutionId: (id: string) => void;
  activeAcademicYear: string;
  activeTerm: string;

  // Grading Preset Configuration
  gradingPreset: GradingPreset;
  setGradingPreset: (preset: GradingPreset) => void;
  customBoundaries: GradingBoundary[];
  setCustomBoundaries: React.Dispatch<React.SetStateAction<GradingBoundary[]>>;

  // Data Collections
  students: Student[];
  staff: Staff[];
  classes: ClassGroup[];
  timetable: TimetableSlot[];
  attendance: AttendanceRecord[];
  feeInvoices: FeeInvoice[];
  feePayments: FeePayment[];
  classFeeStructures: ClassFeeStructure[];
  selectedFeeMonth: string;
  setSelectedFeeMonth: (monthKey: string) => void;
  sessionStartMonth: number;
  setSessionStartMonth: (month: number) => void;
  sessionStartYear: number;
  setSessionStartYear: (year: number) => void;
  exams: Exam[];
  examScores: ExamScore[];
  notices: Notice[];
  auditLogs: AuditLogEntry[];
  documentTemplates: DocumentTemplate[];
  schoolHolidays: SchoolHolidayRecord[];

  // Cross-Module Reactivity Actions
  enrollStudent: (studentData: Partial<Student> & { guardian: Student['guardian'] }) => { success: boolean; studentId: string; rollId: string };
  updateStudent: (studentId: string, updates: Partial<Student>) => void;
  archiveStudent: (studentId: string) => void;
  deleteStudent: (studentId: string) => { success: boolean; message: string };

  saveAttendanceRoster: (
    records: Omit<AttendanceRecord, 'id' | 'recordedAt'>[]
  ) => { success: boolean; message: string };

  recordPayment: (payment: {
    invoiceId: string;
    studentId: string;
    studentName: string;
    amount: number;
    paymentMethod: FeePayment['paymentMethod'];
    notes?: string;
    collectedBy?: string;
    transactionDate?: string;
    isAdvancePayment?: boolean;
    monthKey?: string;
    installmentNumber?: number;
    feeAdjustment?: {
      targetMonthKey?: string;
      waiveLateFine?: boolean;
      waiveFullFee?: boolean;
      discountType?: StudentDiscountType;
      discountValue?: number;
      discountScope?: StudentDiscountScope;
      reason?: string;
    };
  }) => { success: boolean; receiptId?: string; payment?: FeePayment; message: string };

  applyStudentFeeWaiverOrDiscount: (
    invoiceId: string,
    adjustment: {
      targetMonthKey?: string;
      waiveLateFine?: boolean;
      waiveFullFee?: boolean;
      discountType?: StudentDiscountType;
      discountValue?: number;
      discountScope?: StudentDiscountScope;
      reason?: string;
    }
  ) => { success: boolean; message: string; updatedInvoice?: FeeInvoice };

  addCustomFine: (
    invoiceId: string,
    fineData: {
      amount: number;
      reason: string;
      category?: string;
      monthKey?: string;
    }
  ) => { success: boolean; message: string; fine?: CustomFine };

  removeCustomFine: (
    invoiceId: string,
    fineId: string
  ) => { success: boolean; message: string };

  recordExamMarks: (
    examId: string,
    scores: { studentId: string; marks: number; remarks?: string; subject?: string; attendance?: 'P' | 'A' }[],
    targetSubject?: string
  ) => { success: boolean; message: string };
  deleteExamScore: (scoreId: string) => { success: boolean; message: string };
  deleteExam: (examId: string) => { success: boolean; message: string };

  addTimetableSlot: (
    slotData: Omit<TimetableSlot, 'id'>
  ) => { success: boolean; error?: string };

  deleteTimetableSlot: (slotId: string) => void;

  splitInvoiceInstallments: (invoiceId: string, count: number, startDueDate?: string) => void;
  setInvoiceBillingMode: (
    invoiceId: string,
    mode: FeeBillingMode,
    installmentCount?: number,
    specificDueDate?: string
  ) => void;
  saveClassFeeStructure: (
    structureData: {
      classId: string;
      className: string;
      billingMode: FeeBillingMode;
      monthlyTuitionFee: number;
      labFee?: number;
      examFee?: number;
      otherFee?: number;
      discount?: number;
      installmentCount?: number;
      specificDueDate: string;
      lateFineType?: LateFineType;
      lateFineAmount?: number;
      fineStartDay?: number;
      fineEndDay?: number;
      applyToStudents?: boolean;
    }
  ) => ClassFeeStructure;
  updateFeeDueDate: (options: {
    specificDueDate: string;
    monthKey?: string;
    className?: string;
    invoiceId?: string;
  }) => void;
  toggleAutoLateFine: (enabled: boolean, finePerDay?: number) => void;
  autoLateFineEnabled: boolean;
  lateFineRate: number;

  createInstitution: (inst: Omit<Institution, 'id' | 'totalStudents' | 'totalStaff'>) => Institution;
  updateInstitutionProfile: (
    institutionId: string,
    updates: Partial<Omit<Institution, 'id' | 'status' | 'totalStudents' | 'totalStaff'>>
  ) => { success: boolean; message: string };
  updateInstitutionSubscription: (
    institutionId: string,
    updates: {
      subscriptionPlan?: string;
      subscriptionMonthlyPrice?: number;
      subscriptionStartDate?: string;
      subscriptionExpiresAt?: string;
      recordExtension?: boolean;
      auditSummary?: string;
    }
  ) => { success: boolean; message: string };
  deleteInstitution: (id: string) => void;
  toggleInstitutionStatus: (id: string) => void;

  saveDocumentTemplate: (template: DocumentTemplate) => { success: boolean; template: DocumentTemplate };
  deleteDocumentTemplate: (templateId: string) => { success: boolean; message: string };
  duplicateDocumentTemplate: (templateId: string) => { success: boolean; template?: DocumentTemplate };

  saveSchoolHoliday: (
    record: Omit<SchoolHolidayRecord, 'id' | 'institutionId' | 'createdAt' | 'updatedAt' | 'createdBy'> & {
      id?: string;
      institutionId?: string;
      createdAt?: string;
    }
  ) => { success: boolean; record: SchoolHolidayRecord };
  deleteSchoolHoliday: (holidayId: string) => { success: boolean; message: string };

  addStaff: (staffData: Omit<Staff, 'id'>) => Staff;
  updateStaff: (staffId: string, updates: Partial<Staff>) => void;
  deleteStaff: (staffId: string) => { success: boolean; message: string };

  addClass: (classData: Omit<ClassGroup, 'id'>) => ClassGroup;
  updateClass: (classId: string, updates: Partial<ClassGroup>) => void;
  deleteClass: (classId: string) => void;
  assignClassInCharge: (classId: string, teacherId: string) => void;
  addSection: (classId: string, sectionData: Omit<ClassSection, 'id'>) => ClassSection;
  updateSection: (
    classId: string,
    sectionId: string,
    updates: Partial<ClassSection>,
    options?: { silent?: boolean }
  ) => void;
  deleteSection: (classId: string, sectionId: string) => void;

  createNotice: (notice: Omit<Notice, 'id' | 'publishedDate'>) => void;
  deleteNotice: (id: string) => void;

  createExam: (exam: Omit<Exam, 'id'>) => void;
  createBulkExams: (examsData: Omit<Exam, 'id'>[]) => Exam[];

  bulkImportStudents: (csvContent: string) => { count: number; errors: string[] };

  logAudit: (
    actionType: AuditLogEntry['actionType'],
    module: string,
    targetRecord: string,
    details: string,
    targetInstitutionId?: string
  ) => void;

  // Institution-Scoped Unique Code Generator (e.g. School 1 -> TCH-101..TCH-199, TCH-1100+; School 2 -> TCH-201..TCH-299, TCH-2100+)
  getInstitutionNumber: (targetInstitutionId?: string) => number;
  generateUniqueEntityId: (
    prefix: 'TCH' | 'ADM' | 'STF' | 'STU' | 'ADM-TCH',
    targetInstitutionId?: string
  ) => string;

  // Toast & Undo System
  toasts: ToastMessage[];
  addToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
}

const EMSContext = createContext<EMSContextType | undefined>(undefined);

export const EMSProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Dark Mode State
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('grafino_theme');
      if (stored) return stored === 'dark';
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  });

  useEffect(() => {
    if (typeof document !== 'undefined') {
      if (isDarkMode) {
        document.documentElement.classList.add('dark');
        localStorage.setItem('grafino_theme', 'dark');
      } else {
        document.documentElement.classList.remove('dark');
        localStorage.setItem('grafino_theme', 'light');
      }
    }
  }, [isDarkMode]);

  const toggleDarkMode = useCallback(() => {
    setIsDarkMode(prev => !prev);
  }, []);

  // RBAC & Institution State (least-privilege default: 'student' until AuthContext resolves role)
  const [currentRole, setCurrentRole] = useState<UserRole>('student');
  const [institutions, setInstitutions] = useState<Institution[]>(() => {
    try {
      const saved = localStorage.getItem('grafino_institutions');
      if (saved) {
        const parsed: Institution[] = JSON.parse(saved);
        // Filter out any legacy dummy institutions (inst-1, inst-2, inst-3)
        return parsed
          .filter(i => !['inst-1', 'inst-2', 'inst-3'].includes(i.id))
          .map(i => ({ ...i, totalStudents: 0, totalStaff: 0 }));
      }
      return INITIAL_INSTITUTIONS;
    } catch {
      return INITIAL_INSTITUTIONS;
    }
  });
  const [currentInstitutionId, setCurrentInstitutionId] = useState<string>(() => {
    return localStorage.getItem('grafino_current_inst_id') || '';
  });
  const [gradingPreset, setGradingPreset] = useState<GradingPreset>('k12_letter');
  const [customBoundaries, setCustomBoundaries] = useState<GradingBoundary[]>(DEFAULT_K12_BOUNDARIES);

  // Purge legacy dummy localStorage keys on mount
  useEffect(() => {
    try {
      [
        'grafino_students',
        'grafino_staff',
        'grafino_classes',
        'grafino_timetable',
        'grafino_attendance',
        'grafino_fee_invoices',
        'grafino_fee_payments',
        'grafino_exams',
        'grafino_exam_scores',
        'grafino_notices',
        'grafino_audit_logs',
      ].forEach(k => localStorage.removeItem(k));
    } catch {}
  }, []);

  // Entities loaded cleanly with localStorage persistence (zero dummy data)
  const [students, setStudents] = useState<Student[]>(() => {
    try {
      const saved = localStorage.getItem('grafino_clean_v1_students');
      return saved ? JSON.parse(saved) : INITIAL_STUDENTS;
    } catch {
      return INITIAL_STUDENTS;
    }
  });
  const [staff, setStaff] = useState<Staff[]>(() => {
    try {
      const saved = localStorage.getItem('grafino_clean_v1_staff');
      if (!saved) return INITIAL_STAFF;
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) return INITIAL_STAFF;
      // Strip any legacy plaintext password fields persisted in older versions
      return parsed.map((member: Staff & { password?: unknown }) => {
        if ('password' in member) {
          const { password: _removed, ...clean } = member;
          return clean as Staff;
        }
        return member;
      });
    } catch {
      return INITIAL_STAFF;
    }
  });
  const [classes, setClasses] = useState<ClassGroup[]>(() => {
    try {
      const saved = localStorage.getItem('grafino_clean_v1_classes');
      const parsed: ClassGroup[] = saved ? JSON.parse(saved) : INITIAL_CLASSES;
      return parsed.map(c => {
        const defaultStream = getDefaultSectionStream(c.name);
        const rawSections =
          c.sections && c.sections.length > 0
            ? c.sections
            : [
                {
                  id: `sec-default-${c.id}`,
                  name: 'Section A',
                  room: c.room || 'Room 101',
                  capacity: c.capacity || 40,
                  inChargeId: c.classTeacherId || undefined,
                  inChargeName: c.classTeacherName || undefined,
                  curriculumStream: defaultStream,
                },
              ];
        const normalizedSections = rawSections.map(sec => {
          const stream = sec.curriculumStream || defaultStream;
          const existingSecBooks = Array.isArray(sec.subjects)
            ? sec.subjects
            : Array.isArray(sec.customSubjects)
              ? sec.customSubjects
              : undefined;
          const resolvedBooks = getSectionStreamMeta(
            c.name,
            stream,
            undefined,
            existingSecBooks
          ).books;
          return {
            ...sec,
            curriculumStream: stream,
            subjects: resolvedBooks,
            customSubjects: resolvedBooks,
          };
        });
        return {
          ...c,
          subjects: getResolvedClassSubjects(c.name, c.subjects),
          sections: normalizedSections,
        };
      });
    } catch {
      return INITIAL_CLASSES;
    }
  });
  const [timetable, setTimetable] = useState<TimetableSlot[]>(() => {
    try {
      const saved = localStorage.getItem('grafino_clean_v1_timetable');
      return saved ? JSON.parse(saved) : INITIAL_TIMETABLE;
    } catch {
      return INITIAL_TIMETABLE;
    }
  });
  const [attendance, setAttendance] = useState<AttendanceRecord[]>(() => {
    try {
      const saved = localStorage.getItem('grafino_clean_v1_attendance');
      return saved ? JSON.parse(saved) : INITIAL_ATTENDANCE;
    } catch {
      return INITIAL_ATTENDANCE;
    }
  });
  const [feeInvoices, setFeeInvoices] = useState<FeeInvoice[]>(() => {
    try {
      const saved = localStorage.getItem('grafino_clean_v1_fee_invoices');
      return saved ? JSON.parse(saved) : INITIAL_FEE_INVOICES;
    } catch {
      return INITIAL_FEE_INVOICES;
    }
  });
  const [feePayments, setFeePayments] = useState<FeePayment[]>(() => {
    try {
      const saved = localStorage.getItem('grafino_clean_v1_fee_payments');
      return saved ? JSON.parse(saved) : INITIAL_PAYMENTS;
    } catch {
      return INITIAL_PAYMENTS;
    }
  });
  const [classFeeStructures, setClassFeeStructures] = useState<ClassFeeStructure[]>(() => {
    try {
      const saved = localStorage.getItem('grafino_clean_v1_class_fee_structures');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [sessionStartMonth, setSessionStartMonthState] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('grafino_session_start_month');
      const parsed = saved ? parseInt(saved, 10) : 4;
      return parsed >= 1 && parsed <= 12 ? parsed : 4;
    } catch {
      return 4;
    }
  });
  const [sessionStartYear, setSessionStartYearState] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('grafino_session_start_year');
      const parsed = saved ? parseInt(saved, 10) : NaN;
      if (Number.isFinite(parsed) && parsed >= 2020 && parsed <= 2035) return parsed;
      return resolveSessionStartYearForMonth(getCurrentMonthKey(), 4);
    } catch {
      return resolveSessionStartYearForMonth(getCurrentMonthKey(), 4);
    }
  });
  const [selectedFeeMonth, setSelectedFeeMonth] = useState<string>(() => getCurrentMonthKey());
  const [exams, setExams] = useState<Exam[]>(() => {
    try {
      const saved = localStorage.getItem('grafino_clean_v1_exams');
      return saved ? JSON.parse(saved) : INITIAL_EXAMS;
    } catch {
      return INITIAL_EXAMS;
    }
  });
  const [examScores, setExamScores] = useState<ExamScore[]>(() => {
    try {
      const saved = localStorage.getItem('grafino_clean_v1_exam_scores');
      return saved ? JSON.parse(saved) : INITIAL_EXAM_SCORES;
    } catch {
      return INITIAL_EXAM_SCORES;
    }
  });
  const [notices, setNotices] = useState<Notice[]>(() => {
    try {
      const saved = localStorage.getItem('grafino_clean_v1_notices');
      return saved ? JSON.parse(saved) : INITIAL_NOTICES;
    } catch {
      return INITIAL_NOTICES;
    }
  });
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(() => {
    try {
      const saved = localStorage.getItem('grafino_clean_v1_audit_logs');
      const parsed: AuditLogEntry[] = saved ? JSON.parse(saved) : INITIAL_AUDIT_LOGS;
      if (!Array.isArray(parsed)) return INITIAL_AUDIT_LOGS;
      const seenIds = new Set<string>();
      return parsed.map((entry, idx) => {
        const baseId = entry?.id || `log-${Date.now()}-${idx}`;
        if (!seenIds.has(baseId)) {
          seenIds.add(baseId);
          return entry;
        }
        const uniqueId = `${baseId}-${idx}-${Math.random().toString(36).substring(2, 6)}`;
        seenIds.add(uniqueId);
        return { ...entry, id: uniqueId };
      });
    } catch {
      return INITIAL_AUDIT_LOGS;
    }
  });
  const [documentTemplates, setDocumentTemplates] = useState<DocumentTemplate[]>(() => {
    try {
      const saved = localStorage.getItem('grafino_clean_v1_document_templates');
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [schoolHolidays, setSchoolHolidays] = useState<SchoolHolidayRecord[]>(() => {
    try {
      const saved = localStorage.getItem('grafino_clean_v1_school_holidays');
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [seededHolidayCampuses, setSeededHolidayCampuses] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('grafino_clean_v1_school_holidays_seeded');
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  // Toast System delegated to isolated ToastActionsContext so ephemeral toasts NEVER re-render EMSContext consumers
  const { showToast: addToast, dismissToast } = useToastActions();
  const { userProfile, setIsRulesModalOpen } = useAuth();
  const quotaWarnedRef = useRef<boolean>(false);
  const lastSyncPausedToastAtRef = useRef<number>(0);
  const lastRulesSyncWarnAtRef = useRef<number>(0);

  // Track authenticated Firebase user UID for live Firestore tenant subscriptions
  const [firebaseAuthUid, setFirebaseAuthUid] = useState<string | null>(() =>
    isFirebaseConfigured ? auth.currentUser?.uid || null : null
  );

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    const unsub = onAuthStateChanged(auth, fbUser => {
      setFirebaseAuthUid(fbUser?.uid || null);
      if (fbUser?.uid) {
        lastSyncPausedToastAtRef.current = 0;
        lastRulesSyncWarnAtRef.current = 0;
      }
    });
    return () => unsub();
  }, []);

  const notifyCloudSyncPaused = useCallback(
    (actionContext?: string) => {
      const now = Date.now();
      if (now - lastSyncPausedToastAtRef.current < 4000) return;
      lastSyncPausedToastAtRef.current = now;
      addToast({
        type: 'warning',
        title: 'Cloud Sync Paused',
        message: actionContext
          ? `${actionContext} was only saved locally. Sign in with Firebase Auth to sync changes to Firestore.`
          : 'Cloud sync is paused until you sign in with an active Firebase Auth session.',
      });
    },
    [addToast]
  );

  const reportCloudSyncFailure = useCallback(
    (err: unknown, operationType: OperationType, targetPath: string) => {
      const errObj = err as { code?: unknown; message?: unknown } | null;
      const code = typeof errObj?.code === 'string' ? errObj.code : '';
      const rawMsg =
        typeof errObj?.message === 'string' && errObj.message.trim()
          ? errObj.message.trim()
          : err instanceof Error
            ? err.message
            : 'Unable to sync change to Firestore.';

      const isAuditLogPath = targetPath.startsWith('auditLogs/');
      const isDocumentTemplatePath = targetPath.includes('/documentTemplates/');
      const isSchoolHolidayPath = targetPath.includes('/schoolHolidays/');
      const canOpenRulesModal =
        userProfile?.role === 'super_admin' || userProfile?.role === 'institution_admin';

      if (code === 'permission-denied' && (isAuditLogPath || isDocumentTemplatePath || isSchoolHolidayPath)) {
        const now = Date.now();
        if (now - lastRulesSyncWarnAtRef.current > 30_000) {
          lastRulesSyncWarnAtRef.current = now;
          addToast({
            type: 'warning',
            title: isDocumentTemplatePath
              ? 'Template Saved Locally (Rules Update Needed)'
              : isSchoolHolidayPath
                ? 'Holiday Saved Locally (Rules Update Needed)'
                : 'Firestore Security Rules Update Needed',
            message: isDocumentTemplatePath
              ? 'Your template was saved locally. Publish the latest Firestore Rules in Firebase Console to enable cloud sync for templates.'
              : isSchoolHolidayPath
                ? 'Your holiday/closure was saved locally. Publish the latest Firestore Rules in Firebase Console to enable cloud sync.'
                : 'Changes saved, but Firestore rejected an audit log write. Publish the latest Firestore Rules in Firebase Console to sync audit logs.',
            duration: 9000,
            ...(canOpenRulesModal
              ? {
                  undoLabel: 'Open Rules',
                  undoAction: () => setIsRulesModalOpen(true),
                }
              : {}),
          });
        }
        try {
          handleFirestoreError(err, operationType, targetPath);
        } catch (formatted) {
          console.warn('[Firestore Rules Sync Warning]', formatted);
        }
        return;
      }

      const userMessage =
        code === 'permission-denied'
          ? `Permission denied while syncing ${targetPath}. Publish the latest Firestore security rules or verify your role permissions.`
          : code === 'unavailable' || code === 'failed-precondition'
            ? `Firestore is currently unreachable while syncing ${targetPath} (${code}).`
            : `Failed to sync ${targetPath}${code ? ` (${code})` : ''}: ${rawMsg.slice(0, 140)}`;

      addToast({
        type: 'error',
        title: 'Cloud Sync Failed',
        message: userMessage,
        ...(code === 'permission-denied' && canOpenRulesModal
          ? {
              undoLabel: 'Open Rules',
              undoAction: () => setIsRulesModalOpen(true),
            }
          : {}),
      });

      try {
        handleFirestoreError(err, operationType, targetPath);
      } catch (formatted) {
        console.warn('[Firestore Sync Warning]', formatted);
      }
    },
    [addToast, setIsRulesModalOpen, userProfile?.role]
  );

  const syncDocToFirestore = useCallback(
    (collectionName: string, docId: string, payload: Record<string, unknown>): boolean => {
      if (!isFirebaseConfigured || !docId) return true;
      if (!auth.currentUser) {
        notifyCloudSyncPaused(`${collectionName}/${docId}`);
        return false;
      }
      const cleanPayload = stripUndefinedDeep(payload);
      const isAppendOnlyCollection = collectionName === 'auditLogs' || collectionName === 'feePayments';
      const writePromise = isAppendOnlyCollection
        ? setDoc(doc(db, collectionName, docId), cleanPayload)
        : setDoc(doc(db, collectionName, docId), cleanPayload, { merge: true });
      void writePromise.catch(err => {
        reportCloudSyncFailure(err, OperationType.WRITE, `${collectionName}/${docId}`);
      });
      return true;
    },
    [notifyCloudSyncPaused, reportCloudSyncFailure]
  );

  const deleteDocFromFirestore = useCallback(
    (collectionName: string, docId: string): boolean => {
      if (!isFirebaseConfigured || !docId) return true;
      if (!auth.currentUser) {
        notifyCloudSyncPaused(`${collectionName}/${docId}`);
        return false;
      }
      void deleteDoc(doc(db, collectionName, docId)).catch(err => {
        reportCloudSyncFailure(err, OperationType.DELETE, `${collectionName}/${docId}`);
      });
      return true;
    },
    [notifyCloudSyncPaused, reportCloudSyncFailure]
  );

  const commitFirestoreBatch = useCallback(
    (
      ops: (
        | { type: 'set'; collection: string; id: string; data: Record<string, unknown>; merge?: boolean }
        | { type: 'delete'; collection: string; id: string }
      )[]
    ): boolean => {
      if (!isFirebaseConfigured || ops.length === 0) return true;
      if (!auth.currentUser) {
        notifyCloudSyncPaused(`batch (${ops.length} updates)`);
        return false;
      }
      const CHUNK_SIZE = 450;
      for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
        const chunk = ops.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const op of chunk) {
          if (!op.id) continue;
          const ref = doc(db, op.collection, op.id);
          if (op.type === 'set') {
            batch.set(ref, stripUndefinedDeep(op.data), { merge: op.merge ?? true });
          } else {
            batch.delete(ref);
          }
        }
        void batch.commit().catch(err => {
          reportCloudSyncFailure(err, OperationType.WRITE, `batch(${chunk.length})`);
        });
      }
      return true;
    },
    [notifyCloudSyncPaused, reportCloudSyncFailure]
  );

  // Subscribe to tenant-scoped Firestore collections whenever Firebase is configured and a user is signed in
  useEffect(() => {
    if (!isFirebaseConfigured || !firebaseAuthUid) return;

    const unsubscribers: (() => void)[] = [];
    const onSubError = (path: string) => (err: unknown) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (formatted) {
        console.warn('[Firestore Listener Warning]', formatted);
      }
    };

    // C-02: Only super_admin lists all institutions; campus roles subscribe strictly to their single tenant document
    if (currentRole === 'super_admin') {
      unsubscribers.push(
        onSnapshot(
          collection(db, 'institutions'),
          snap => {
            if (!snap.metadata.fromCache || !snap.empty) {
              setInstitutions(snap.docs.map(d => ({ ...(d.data() as Institution), id: d.id })));
            }
          },
          onSubError('institutions')
        )
      );
    } else if (currentInstitutionId) {
      unsubscribers.push(
        onSnapshot(
          doc(db, 'institutions', currentInstitutionId),
          snap => {
            if (snap.exists()) {
              const instData = { ...(snap.data() as Institution), id: snap.id };
              setInstitutions([instData]);
            } else if (!snap.metadata.fromCache) {
              setInstitutions([]);
            }
          },
          onSubError(`institutions/${currentInstitutionId}`)
        )
      );
    }

    if (currentInstitutionId) {
      const tenantCollections: {
        name: string;
        setter: (items: any[]) => void;
      }[] = [
        { name: 'students', setter: setStudents },
        { name: 'staff', setter: setStaff },
        { name: 'classes', setter: setClasses },
        { name: 'timetable', setter: setTimetable },
        { name: 'attendance', setter: setAttendance },
        { name: 'feeInvoices', setter: setFeeInvoices },
        { name: 'feePayments', setter: setFeePayments },
        { name: 'classFeeStructures', setter: setClassFeeStructures },
        { name: 'exams', setter: setExams },
        { name: 'examScores', setter: setExamScores },
        { name: 'notices', setter: setNotices },
        { name: 'auditLogs', setter: setAuditLogs },
      ];

      tenantCollections.forEach(({ name, setter }) => {
        const q = query(collection(db, name), where('institutionId', '==', currentInstitutionId));
        unsubscribers.push(
          onSnapshot(
            q,
            snap => {
              // C-03: Sync authoritative empty snapshots from server so deleting the last doc or switching to an empty tenant clears state
              if (!snap.metadata.fromCache || !snap.empty) {
                setter(snap.docs.map(d => ({ ...(d.data() as Record<string, unknown>), id: d.id })));
              }
            },
            onSubError(name)
          )
        );
      });

      // Subscribe to institutional Document Templates subcollection for staff & admin roles
      const isStaffSubscriber =
        currentRole === 'super_admin' ||
        currentRole === 'institution_admin' ||
        currentRole === 'teacher' ||
        currentRole === 'registrar' ||
        currentRole === 'finance_officer';
      if (isStaffSubscriber) {
        const templatesRef = collection(db, 'institutions', currentInstitutionId, 'documentTemplates');
        unsubscribers.push(
          onSnapshot(
            templatesRef,
            snap => {
              if (!snap.metadata.fromCache || !snap.empty) {
                const remoteDocs = snap.docs.map(d => ({
                  ...(d.data() as DocumentTemplate),
                  id: d.id,
                  institutionId: currentInstitutionId,
                }));
                setDocumentTemplates(prev => {
                  const otherInsts = prev.filter(t => t.institutionId !== currentInstitutionId);
                  return [...otherInsts, ...remoteDocs];
                });
              }
            },
            onSubError(`institutions/${currentInstitutionId}/documentTemplates`)
          )
        );
      }

      // Subscribe to Official Holidays & School Closures for all active tenant members
      const holidaysRef = collection(db, 'institutions', currentInstitutionId, 'schoolHolidays');
      unsubscribers.push(
        onSnapshot(
          holidaysRef,
          snap => {
            if (!snap.metadata.fromCache || !snap.empty) {
              const remoteHolidays = snap.docs.map(d => ({
                ...(d.data() as SchoolHolidayRecord),
                id: d.id,
                institutionId: currentInstitutionId,
              }));
              if (remoteHolidays.length > 0) {
                setSeededHolidayCampuses(prev =>
                  prev.includes(currentInstitutionId) ? prev : [...prev, currentInstitutionId]
                );
                setSchoolHolidays(prev => {
                  const otherInsts = prev.filter(h => h.institutionId !== currentInstitutionId);
                  return [...otherInsts, ...remoteHolidays];
                });
              }
            }
          },
          onSubError(`institutions/${currentInstitutionId}/schoolHolidays`)
        )
      );
    }

    return () => {
      unsubscribers.forEach(u => u());
    };
  }, [firebaseAuthUid, currentInstitutionId, currentRole]);

  const safePersist = useCallback((key: string, value: string) => {
    try {
      localStorage.setItem(key, value);
    } catch (err) {
      const isQuota =
        err instanceof DOMException &&
        (err.name === 'QuotaExceededError' || err.code === 22 || err.code === 1014);
      if (isQuota && !quotaWarnedRef.current) {
        quotaWarnedRef.current = true;
        addToast({
          type: 'warning',
          title: 'Browser Storage Quota Reached',
          message:
            'Local storage is full. Export a backup CSV or remove large uploaded photos so recent changes continue saving reliably.',
          duration: 8000,
        });
      }
    }
  }, [addToast]);

  // Sync institutions list to localStorage and notify listeners only when institutions actually change
  useEffect(() => {
    safePersist('grafino_institutions', JSON.stringify(institutions));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('grafino:institutions-updated'));
    }
  }, [institutions, safePersist]);

  // Keep currentInstitutionId valid: campus users stay pinned to their authoritative userProfile.institutionId;
  // Super Admin (or unpinned sessions) fall back to the first valid institution when needed.
  useEffect(() => {
    const pinnedInstitutionId =
      userProfile && userProfile.role !== 'super_admin' && userProfile.institutionId
        ? userProfile.institutionId
        : '';

    if (pinnedInstitutionId) {
      if (currentInstitutionId !== pinnedInstitutionId) {
        setCurrentInstitutionId(pinnedInstitutionId);
      }
      return;
    }

    if (
      institutions.length > 0 &&
      (!currentInstitutionId || !institutions.some(i => i.id === currentInstitutionId))
    ) {
      const fallbackId = institutions.find(i => Boolean(i.id))?.id || '';
      if (fallbackId && fallbackId !== currentInstitutionId) {
        setCurrentInstitutionId(fallbackId);
      }
    }
  }, [institutions, currentInstitutionId, userProfile?.role, userProfile?.institutionId]);

  useEffect(() => {
    if (currentInstitutionId) {
      safePersist('grafino_current_inst_id', currentInstitutionId);
    }
  }, [currentInstitutionId, safePersist]);

  useEffect(() => {
    safePersist('grafino_clean_v1_students', JSON.stringify(students));
  }, [students, safePersist]);

  useEffect(() => {
    safePersist('grafino_clean_v1_staff', JSON.stringify(staff));
  }, [staff, safePersist]);

  useEffect(() => {
    safePersist('grafino_clean_v1_classes', JSON.stringify(classes));
  }, [classes, safePersist]);

  useEffect(() => {
    safePersist('grafino_clean_v1_timetable', JSON.stringify(timetable));
  }, [timetable, safePersist]);

  useEffect(() => {
    safePersist('grafino_clean_v1_attendance', JSON.stringify(attendance));
  }, [attendance, safePersist]);

  useEffect(() => {
    safePersist('grafino_clean_v1_fee_invoices', JSON.stringify(feeInvoices));
  }, [feeInvoices, safePersist]);

  useEffect(() => {
    safePersist('grafino_clean_v1_fee_payments', JSON.stringify(feePayments));
  }, [feePayments, safePersist]);

  useEffect(() => {
    safePersist('grafino_clean_v1_class_fee_structures', JSON.stringify(classFeeStructures));
  }, [classFeeStructures, safePersist]);

  useEffect(() => {
    safePersist('grafino_clean_v1_document_templates', JSON.stringify(documentTemplates));
  }, [documentTemplates, safePersist]);

  useEffect(() => {
    safePersist('grafino_clean_v1_school_holidays', JSON.stringify(schoolHolidays));
  }, [schoolHolidays, safePersist]);

  useEffect(() => {
    safePersist('grafino_clean_v1_school_holidays_seeded', JSON.stringify(seededHolidayCampuses));
  }, [seededHolidayCampuses, safePersist]);

  // Seed default starter academic holidays & emergency closures once per newly visited campus
  useEffect(() => {
    if (!currentInstitutionId) return;
    if (seededHolidayCampuses.includes(currentInstitutionId)) return;
    const hasExisting = schoolHolidays.some(h => h.institutionId === currentInstitutionId);
    setSeededHolidayCampuses(prev =>
      prev.includes(currentInstitutionId) ? prev : [...prev, currentInstitutionId]
    );
    if (!hasExisting) {
      const defaults = createDefaultSchoolHolidays(currentInstitutionId);
      setSchoolHolidays(prev => [...prev, ...defaults]);
    }
  }, [currentInstitutionId, seededHolidayCampuses, schoolHolidays]);

  useEffect(() => {
    safePersist('grafino_session_start_month', String(sessionStartMonth));
  }, [sessionStartMonth, safePersist]);

  useEffect(() => {
    safePersist('grafino_session_start_year', String(sessionStartYear));
  }, [sessionStartYear, safePersist]);

  // Rebuild 12-month billing schedules dynamically whenever sessionStartMonth or sessionStartYear changes
  const setSessionStartMonth = useCallback(
    (nextMonth: number) => {
      const clampedMonth = Math.max(1, Math.min(12, Number(nextMonth) || 4));
      const nextStartYear = resolveSessionStartYearForMonth(getCurrentMonthKey(), clampedMonth);
      setSessionStartMonthState(clampedMonth);
      setSessionStartYearState(nextStartYear);

      const nextOptions = getAcademicMonthOptions(nextStartYear, clampedMonth);
      const currentCalKey = getCurrentMonthKey();
      const targetSelected = nextOptions.some(m => m.monthKey === selectedFeeMonth)
        ? selectedFeeMonth
        : nextOptions.some(m => m.monthKey === currentCalKey)
          ? currentCalKey
          : nextOptions[0].monthKey;
      setSelectedFeeMonth(targetSelected);

      const touchedInvoices: FeeInvoice[] = [];
      const nextInvoices = feeInvoices.map(inv => {
        if (currentRole !== 'super_admin' && currentInstitutionId && inv.institutionId !== currentInstitutionId) {
          return inv;
        }
        const baseMonthly =
          inv.baseMonthlyAmount && inv.baseMonthlyAmount > 0
            ? inv.baseMonthlyAmount
            : inv.monthlyAmount && inv.monthlyAmount > 0
              ? inv.monthlyAmount
              : 3500;
        const nextBreakdown = generateMonthlyFeeBreakdown(
          baseMonthly,
          inv.dueDate || `${currentCalKey}-10`,
          inv.monthlyBreakdown,
          undefined,
          undefined,
          { sessionStartYear: nextStartYear, sessionStartMonth: clampedMonth }
        );
        const syncedInv =
          inv.studentDiscountScope === 'academic_year' && (inv.studentDiscountValue || 0) > 0
            ? applyStudentFeeAdjustment(
                { ...inv, monthlyBreakdown: nextBreakdown },
                {
                  discountType: inv.studentDiscountType || 'PKR',
                  discountValue: inv.studentDiscountValue || 0,
                  discountScope: 'academic_year',
                  reason: inv.studentDiscountReason,
                },
                { sessionStartYear: nextStartYear, sessionStartMonth: clampedMonth }
              )
            : {
                ...inv,
                monthlyBreakdown: nextBreakdown,
              };
        touchedInvoices.push(syncedInv);
        return syncedInv;
      });
      setFeeInvoices(nextInvoices);
      commitFirestoreBatch(
        touchedInvoices.map(inv => ({
          type: 'set' as const,
          collection: 'feeInvoices',
          id: inv.id,
          data: inv as unknown as Record<string, unknown>,
        }))
      );
    },
    [feeInvoices, selectedFeeMonth, currentRole, currentInstitutionId, commitFirestoreBatch]
  );

  const setSessionStartYear = useCallback(
    (nextYear: number) => {
      const safeYear = Number.isFinite(nextYear) ? nextYear : 2026;
      setSessionStartYearState(safeYear);
      const nextOptions = getAcademicMonthOptions(safeYear, sessionStartMonth);
      const currentCalKey = getCurrentMonthKey();
      const targetSelected = nextOptions.some(m => m.monthKey === selectedFeeMonth)
        ? selectedFeeMonth
        : nextOptions.some(m => m.monthKey === currentCalKey)
          ? currentCalKey
          : nextOptions[0].monthKey;
      setSelectedFeeMonth(targetSelected);

      const touchedInvoices: FeeInvoice[] = [];
      const nextInvoices = feeInvoices.map(inv => {
        if (currentRole !== 'super_admin' && currentInstitutionId && inv.institutionId !== currentInstitutionId) {
          return inv;
        }
        const baseMonthly =
          inv.baseMonthlyAmount && inv.baseMonthlyAmount > 0
            ? inv.baseMonthlyAmount
            : inv.monthlyAmount && inv.monthlyAmount > 0
              ? inv.monthlyAmount
              : 3500;
        const nextBreakdown = generateMonthlyFeeBreakdown(
          baseMonthly,
          inv.dueDate || `${currentCalKey}-10`,
          inv.monthlyBreakdown,
          undefined,
          undefined,
          { sessionStartYear: safeYear, sessionStartMonth }
        );
        const updatedInv = {
          ...inv,
          monthlyBreakdown: nextBreakdown,
        };
        touchedInvoices.push(updatedInv);
        return updatedInv;
      });
      setFeeInvoices(nextInvoices);
      commitFirestoreBatch(
        touchedInvoices.map(inv => ({
          type: 'set' as const,
          collection: 'feeInvoices',
          id: inv.id,
          data: inv as unknown as Record<string, unknown>,
        }))
      );
    },
    [feeInvoices, sessionStartMonth, selectedFeeMonth, currentRole, currentInstitutionId, commitFirestoreBatch]
  );

  useEffect(() => {
    safePersist('grafino_clean_v1_exams', JSON.stringify(exams));
  }, [exams, safePersist]);

  useEffect(() => {
    safePersist('grafino_clean_v1_exam_scores', JSON.stringify(examScores));
  }, [examScores, safePersist]);

  useEffect(() => {
    safePersist('grafino_clean_v1_notices', JSON.stringify(notices));
  }, [notices, safePersist]);

  useEffect(() => {
    safePersist('grafino_clean_v1_audit_logs', JSON.stringify(auditLogs));
  }, [auditLogs, safePersist]);

  // Feature 6 settings
  const [autoLateFineEnabled, setAutoLateFineEnabled] = useState<boolean>(true);
  const [lateFineRate, setLateFineRate] = useState<number>(50);

  const DEFAULT_EMPTY_INSTITUTION: Institution = useMemo(() => ({
    id: '',
    name: 'No Campus Provisioned Yet',
    code: 'NONE',
    type: 'School',
    curriculum: 'National Curriculum Framework (NCF)',
    activeAcademicYear: '2026-2027',
    activeTerm: 'Term 1',
    currency: 'PKR',
    status: 'active',
    address: 'Campus Central Location',
    email: 'admin@campus.edu',
    phone: '+92 300 0000000',
    totalStudents: 0,
    totalStaff: 0,
  }), []);

  const currentInstitution = useMemo(() => {
    return institutions.find(i => i.id === currentInstitutionId) || institutions[0] || DEFAULT_EMPTY_INSTITUTION;
  }, [institutions, currentInstitutionId, DEFAULT_EMPTY_INSTITUTION]);

  const activeAcademicYear = currentInstitution?.activeAcademicYear || '2026-2027';
  const activeTerm = currentInstitution?.activeTerm || 'Term 1';

  // Tenant mutation authorization guard (blocks cross-tenant and deactivated-institution writes by non-super_admin users)
  const canMutateTenant = useCallback(
    (targetInstitutionId?: string): boolean => {
      if (currentRole === 'super_admin') return true;
      const activeId = currentInstitution?.id || currentInstitutionId;
      if (!activeId || !targetInstitutionId || targetInstitutionId !== activeId) {
        return false;
      }
      const targetInst = institutions.find(i => i.id === targetInstitutionId);
      if (targetInst && targetInst.status !== 'active') {
        return false;
      }
      return true;
    },
    [currentRole, currentInstitution?.id, currentInstitutionId, institutions]
  );

  // Real-time Audit Logger (uses authoritative userProfile role & tenant ID to match Firestore rules)
  const logAudit = useCallback((
    actionType: AuditLogEntry['actionType'],
    module: string,
    targetRecord: string,
    details: string,
    institutionIdOverride?: string
  ) => {
    const validated = buildValidatedAuditLogPayload({
      id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`,
      timestamp: new Date().toISOString().replace('T', ' ').substring(0, 19),
      authoritativeRole: userProfile?.role,
      fallbackRole: currentRole,
      actionType,
      module,
      targetRecord,
      details,
      targetInstitutionId: institutionIdOverride,
      userInstitutionId: userProfile?.institutionId,
      currentInstitutionId: currentInstitution?.id || currentInstitutionId,
    });
    if (!validated) return;
    const newEntry: AuditLogEntry = validated;
    setAuditLogs(prev => [newEntry, ...prev]);
    syncDocToFirestore('auditLogs', newEntry.id, newEntry as unknown as Record<string, unknown>);
  }, [userProfile?.role, userProfile?.institutionId, currentRole, currentInstitution?.id, currentInstitutionId, syncDocToFirestore]);

  // Sync grading boundaries when preset changes
  const handleSetGradingPreset = useCallback((preset: GradingPreset) => {
    setGradingPreset(preset);
    setCustomBoundaries(preset === 'university_gpa' ? DEFAULT_UNIVERSITY_BOUNDARIES : DEFAULT_K12_BOUNDARIES);
    logAudit('UPDATE', 'Grading Engine', 'Grading Preset', `Switched grading preset to ${preset === 'university_gpa' ? 'University 4.0 GPA' : 'K-12 Letter Grades'}.`);
    addToast({
      type: 'info',
      title: 'Grading Preset Updated',
      message: `Active evaluation scale switched to ${preset === 'university_gpa' ? 'University 4.0 GPA Scale' : 'K-12 Letter Grade (A+-F)'}.`,
    });
  }, [logAudit, addToast]);

  // 1-based Institution Number (School 1 = 1, School 2 = 2, School 3 = 3, etc.)
  const getInstitutionNumber = useCallback(
    (targetInstitutionId?: string): number => {
      const instId = targetInstitutionId || currentInstitution?.id || currentInstitutionId;
      if (!instId) return 1;
      const idx = institutions.findIndex(i => i.id === instId);
      if (idx >= 0) return idx + 1;
      const match = instId.match(/(\d+)/);
      if (match) {
        const parsed = parseInt(match[1], 10);
        if (parsed > 0 && parsed < 100) return parsed;
      }
      return 1;
    },
    [institutions, currentInstitution?.id, currentInstitutionId]
  );

  // Guaranteed Unique Institution-Scoped Code Generator:
  // School 1: seq 1..99 -> 101..199; seq >= 100 -> 1100, 1101...
  // School 2: seq 1..99 -> 201..299; seq >= 100 -> 2100, 2101...
  const generateUniqueEntityId = useCallback(
    (
      prefix: 'TCH' | 'ADM' | 'STF' | 'STU' | 'ADM-TCH',
      targetInstitutionId?: string
    ): string => {
      const instId = targetInstitutionId || currentInstitution?.id || currentInstitutionId;
      const schoolNum = getInstitutionNumber(instId);

      // Collect all existing IDs across students, staff, and auth registry to guarantee 100% uniqueness
      const usedIds = new Set<string>();
      students.forEach(s => {
        if (s.rollId) usedIds.add(s.rollId.toUpperCase());
      });
      staff.forEach(st => {
        if (st.staffId) usedIds.add(st.staffId.toUpperCase());
        if (st.loginId) usedIds.add(st.loginId.toUpperCase());
      });
      try {
        const rawReg = localStorage.getItem('grafino_users_registry');
        if (rawReg) {
          const parsedReg = JSON.parse(rawReg);
          if (Array.isArray(parsedReg)) {
            parsedReg.forEach((u: any) => {
              if (u?.loginId) usedIds.add(String(u.loginId).toUpperCase());
              if (u?.staffId) usedIds.add(String(u.staffId).toUpperCase());
              if (u?.studentId) usedIds.add(String(u.studentId).toUpperCase());
            });
          }
        }
      } catch {
        // ignore storage read error
      }

      // Count existing records in this institution for starting sequence
      let seq = 1;
      if (prefix === 'STU') {
        const instStudentCount = students.filter(s => s.institutionId === instId).length;
        seq = instStudentCount + 1;
      } else {
        const instStaffCount = staff.filter(st => {
          if (st.institutionId !== instId) return false;
          const idStr = (st.loginId || st.staffId || '').toUpperCase();
          return idStr.startsWith(`${prefix}-`);
        }).length;
        seq = instStaffCount + 1;
      }

      while (true) {
        const formattedNumber =
          seq < 100
            ? `${schoolNum}${String(seq).padStart(2, '0')}`
            : `${schoolNum}${seq}`;
        const candidate = `${prefix}-${formattedNumber}`.toUpperCase();
        if (!usedIds.has(candidate)) {
          return candidate;
        }
        seq++;
      }
    },
    [currentInstitution?.id, currentInstitutionId, getInstitutionNumber, students, staff]
  );

  // Enrolling Student
  const enrollStudent = useCallback((studentData: Partial<Student> & { guardian: Student['guardian'] }) => {
    const activeInstId = currentInstitution?.id || currentInstitutionId;
    const studentId = 'stu-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900);
    const rollId = generateUniqueEntityId('STU', activeInstId);
    const desiredClassName = studentData.className || 'Grade 10-A';
    const existingClass = classes.find(
      c => c.name === desiredClassName && c.institutionId === activeInstId
    );

    let resolvedClass: ClassGroup;
    let createdFallbackClassId: string | null = null;
    if (existingClass) {
      resolvedClass = existingClass;
    } else {
      resolvedClass = {
        id: `cls-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        institutionId: activeInstId,
        name: desiredClassName,
        program: currentInstitution?.curriculum || 'National Curriculum Framework (NCF)',
        classTeacherId: '',
        classTeacherName: studentData.classTeacherName || 'Faculty In-Charge',
        room: 'Room 101',
        capacity: 40,
        subjects: getClassDefaultSubjects(desiredClassName),
      };
      createdFallbackClassId = resolvedClass.id;
      setClasses(prev => [...prev, resolvedClass]);
    }

    const normalizeSecCode = (val: string) => (val || '').replace(/^section\s+/i, '').trim().toLowerCase();
    const targetSecCode = studentData.section || 'A';
    const matchedSection = (resolvedClass.sections || []).find(
      sec => normalizeSecCode(sec.name) === normalizeSecCode(targetSecCode)
    );
    const resolvedInCharge =
      matchedSection?.inChargeName &&
      matchedSection.inChargeName.trim() &&
      matchedSection.inChargeName.trim().toLowerCase() !== 'unassigned'
        ? matchedSection.inChargeName.trim()
        : studentData.classTeacherName &&
            studentData.classTeacherName.trim() &&
            !['unassigned', 'faculty in-charge', 'not assigned yet'].includes(
              studentData.classTeacherName.trim().toLowerCase()
            )
          ? studentData.classTeacherName.trim()
          : 'Not assigned yet';

    const newStudent: Student = {
      id: studentId,
      rollId,
      fullName: studentData.fullName || 'New Enrolled Student',
      institutionId: activeInstId,
      classId: resolvedClass.id,
      className: resolvedClass.name,
      section: targetSecCode,
      classTeacherName: resolvedInCharge,
      gender: studentData.gender || 'Male',
      dob: studentData.dob || '2010-01-01',
      bloodGroup: studentData.bloodGroup || 'O+',
      address: studentData.address || 'Campus Residential Quarter',
      enrollmentDate: getLocalISODate(),
      enrollmentStatus: studentData.enrollmentStatus || 'Active',
      avatar: studentData.avatar,
      guardian: studentData.guardian,
      documents: [],
      academicHistory: [],
    };

    setStudents(prev => [newStudent, ...prev]);

    const classStructure = classFeeStructures.find(
      cs =>
        cs.institutionId === activeInstId &&
        (cs.classId === resolvedClass.id || cs.className === resolvedClass.name)
    );

    const billingMode: FeeBillingMode = classStructure?.billingMode || 'monthly';
    const monthlyFee = classStructure ? classStructure.monthlyTotal : 3500;
    const annualDiscount = classStructure ? (classStructure.discount || 0) * 12 : 0;
    const annualGross = classStructure
      ? (classStructure.monthlyTuitionFee +
          classStructure.labFee +
          classStructure.examFee +
          classStructure.otherFee) *
        12
      : monthlyFee * 12;
    const annualNet = classStructure ? classStructure.annualTotal : monthlyFee * 12;
    const configuredDueDate =
      classStructure?.specificDueDate || `${getCurrentMonthKey()}-10`;
    const installmentParts = classStructure?.installmentCount || 3;

    const monthlyBreakdown = generateMonthlyFeeBreakdown(
      monthlyFee,
      configuredDueDate,
      undefined,
      undefined,
      undefined,
      { sessionStartYear, sessionStartMonth }
    );
    const currentMonthRec =
      monthlyBreakdown.find(m => m.monthKey === getCurrentMonthKey()) ||
      monthlyBreakdown[0];
    const dueActivation = evaluateDueDateActivation(
      billingMode === 'monthly' ? currentMonthRec.dueDate : configuredDueDate
    );

    const newInvoice: FeeInvoice = {
      id: `inv-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      invoiceNumber: `INV-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
      institutionId: activeInstId,
      studentId,
      studentName: newStudent.fullName,
      rollId: newStudent.rollId,
      className: newStudent.className,
      category: 'Tuition',
      billingMode,
      baseMonthlyAmount: monthlyFee,
      monthlyAmount: monthlyFee,
      monthlyBreakdown,
      totalAmount: annualGross,
      discount: annualDiscount,
      netAmount: annualNet,
      paidAmount: 0,
      dueDate: billingMode === 'monthly' ? currentMonthRec.dueDate : configuredDueDate,
      status: dueActivation.isPastDue ? 'Overdue' : 'Pending',
      lateFineApplied: 0,
      academicPeriod: `${activeAcademicYear} ${activeTerm}`,
      installments: generateFeeInstallments(
        annualNet,
        installmentParts,
        configuredDueDate,
        30
      ),
    };
    setFeeInvoices(prev => [newInvoice, ...prev]);
    syncDocToFirestore('students', newStudent.id, newStudent as unknown as Record<string, unknown>);
    syncDocToFirestore('feeInvoices', newInvoice.id, newInvoice as unknown as Record<string, unknown>);
    if (createdFallbackClassId) {
      syncDocToFirestore('classes', resolvedClass.id, resolvedClass as unknown as Record<string, unknown>);
    }

    logAudit(
      'CREATE',
      'Admissions',
      `Student ${newStudent.rollId} (${newStudent.fullName})`,
      `Enrolled into ${newStudent.className}, linked guardian ${newStudent.guardian.name}. Generated tuition invoice ${newInvoice.invoiceNumber}.`
    );

    addToast({
      type: 'success',
      title: 'Student Enrolled Successfully',
      message: `${newStudent.fullName} (${newStudent.rollId}) has been admitted to ${newStudent.className}.`,
      undoLabel: 'Undo Admission',
      undoAction: () => {
        setStudents(prev => prev.filter(s => s.id !== studentId));
        setFeeInvoices(prev => prev.filter(inv => inv.id !== newInvoice.id));
        deleteDocFromFirestore('students', studentId);
        deleteDocFromFirestore('feeInvoices', newInvoice.id);
        if (createdFallbackClassId) {
          setClasses(prev => prev.filter(c => c.id !== createdFallbackClassId));
          deleteDocFromFirestore('classes', createdFallbackClassId);
        }
        logAudit('DELETE', 'Admissions', `Student ${newStudent.rollId}`, 'Reverted student admission via Undo action.');
        addToast({ type: 'info', title: 'Action Undone', message: `Admission of ${newStudent.fullName} was reverted.` });
      },
    });

    return { success: true, studentId, rollId: newStudent.rollId };
  }, [classes, classFeeStructures, currentInstitution?.id, currentInstitution?.curriculum, currentInstitutionId, generateUniqueEntityId, activeAcademicYear, activeTerm, sessionStartYear, sessionStartMonth, logAudit, addToast, syncDocToFirestore, deleteDocFromFirestore]);

  const updateStudent = useCallback((studentId: string, updates: Partial<Student>) => {
    const previousStudent = students.find(s => s.id === studentId);
    if (!previousStudent || !canMutateTenant(previousStudent.institutionId)) {
      addToast({ type: 'error', title: 'Access Denied', message: 'Cannot modify a student outside the active institution.' });
      return;
    }
    const { institutionId: _lockedInst, ...safeUpdates } = updates;
    const nextStudent = { ...previousStudent, ...safeUpdates };
    setStudents(prev =>
      prev.map(s => (s.id === studentId ? nextStudent : s))
    );
    syncDocToFirestore('students', studentId, nextStudent as unknown as Record<string, unknown>);
    logAudit('UPDATE', 'Student Information', `Student ID ${studentId}`, 'Updated student details.');
    addToast({
      type: 'success',
      title: 'Student Profile Updated',
      message: 'Student record changes have been saved.',
      undoLabel: 'Undo Edit',
      undoAction: () => {
        setStudents(prev => prev.map(s => (s.id === studentId ? previousStudent : s)));
        syncDocToFirestore('students', studentId, previousStudent as unknown as Record<string, unknown>);
        logAudit('UPDATE', 'Student Information', `Student ID ${studentId}`, 'Reverted student profile edits.');
        addToast({ type: 'info', title: 'Edit Reverted', message: 'Previous student details restored.' });
      },
    });
  }, [students, canMutateTenant, syncDocToFirestore, logAudit, addToast]);

  const archiveStudent = useCallback((studentId: string) => {
    const target = students.find(s => s.id === studentId);
    if (!target || !canMutateTenant(target.institutionId)) return;
    const prevStatus = target.enrollmentStatus;

    const archivedStudent: Student = { ...target, enrollmentStatus: 'Archived' };
    setStudents(prev =>
      prev.map(s => (s.id === studentId ? archivedStudent : s))
    );
    syncDocToFirestore('students', studentId, archivedStudent as unknown as Record<string, unknown>);
    logAudit('ARCHIVE', 'Student Information', `Student ${target.rollId}`, `Archived enrollment for ${target.fullName}.`);
    addToast({
      type: 'warning',
      title: 'Student Archived',
      message: `${target.fullName} status set to Archived.`,
      undoLabel: 'Undo Archive',
      undoAction: () => {
        const restoredStudent: Student = { ...target, enrollmentStatus: prevStatus };
        setStudents(prev =>
          prev.map(s => (s.id === studentId ? restoredStudent : s))
        );
        syncDocToFirestore('students', studentId, restoredStudent as unknown as Record<string, unknown>);
        logAudit('UPDATE', 'Student Information', `Student ${target.rollId}`, 'Restored student from archive.');
        addToast({ type: 'info', title: 'Restored', message: `${target.fullName} restored to ${prevStatus}.` });
      },
    });
  }, [students, canMutateTenant, syncDocToFirestore, logAudit, addToast]);

  const deleteStudent = useCallback((studentId: string) => {
    const isAuthorizedAdmin =
      currentRole === 'super_admin' ||
      currentRole === 'institution_admin' ||
      hasAdminBadge({ role: currentRole, authorities: userProfile?.authorities });
    if (!isAuthorizedAdmin) {
      addToast({ type: 'error', title: 'Access Denied', message: 'Only Campus Admins or Super Admins can permanently delete students.' });
      return { success: false, message: 'Only Campus Admins or Super Admins can permanently delete students.' };
    }

    const target = students.find(s => s.id === studentId);
    if (!target || !canMutateTenant(target.institutionId)) {
      return { success: false, message: 'Student not found or outside active institution.' };
    }

    const linkedAttendance = attendance.filter(
      a =>
        a.institutionId === target.institutionId &&
        a.targetType === 'Student' &&
        (a.targetId === target.id || a.targetId === target.rollId)
    );
    const linkedScores = examScores.filter(sc => sc.studentId === target.id);
    // Delete unpaid feeInvoices; preserve historical feePayments untouched for financial audit integrity
    const linkedUnpaidInvoices = feeInvoices.filter(
      inv => inv.studentId === target.id && inv.status !== 'Paid'
    );

    const attendanceIds = new Set(linkedAttendance.map(a => a.id));
    const scoreIds = new Set(linkedScores.map(sc => sc.id));
    const unpaidInvoiceIds = new Set(linkedUnpaidInvoices.map(inv => inv.id));

    const batchOps: Parameters<typeof commitFirestoreBatch>[0] = [
      { type: 'delete', collection: 'students', id: target.id },
      ...linkedAttendance.map(a => ({ type: 'delete' as const, collection: 'attendance', id: a.id })),
      ...linkedScores.map(sc => ({ type: 'delete' as const, collection: 'examScores', id: sc.id })),
      ...linkedUnpaidInvoices.map(inv => ({ type: 'delete' as const, collection: 'feeInvoices', id: inv.id })),
    ];

    setStudents(prev => prev.filter(s => s.id !== target.id));
    setAttendance(prev => prev.filter(a => !attendanceIds.has(a.id)));
    setExamScores(prev => prev.filter(sc => !scoreIds.has(sc.id)));
    setFeeInvoices(prev => prev.filter(inv => !unpaidInvoiceIds.has(inv.id)));

    commitFirestoreBatch(batchOps);
    logAudit(
      'DELETE',
      'Student Information',
      `${target.fullName} (${target.rollId})`,
      `Permanently deleted student record along with ${linkedAttendance.length} attendance record(s), ${linkedScores.length} exam score(s), and ${linkedUnpaidInvoices.length} unpaid invoice(s). Historical fee payments preserved.`
    );
    addToast({
      type: 'warning',
      title: 'Student Permanently Deleted',
      message: `${target.fullName} (${target.rollId}) and linked unpaid records were removed.`,
    });

    return { success: true, message: `${target.fullName} permanently deleted.` };
  }, [
    currentRole,
    userProfile?.authorities,
    students,
    attendance,
    examScores,
    feeInvoices,
    canMutateTenant,
    commitFirestoreBatch,
    logAudit,
    addToast,
  ]);

  // SMART ATTENDANCE: Always works immediately, cleanly updating only the submitted records
  const saveAttendanceRoster = useCallback((
    records: Omit<AttendanceRecord, 'id' | 'recordedAt'>[]
  ) => {
    const now = new Date().toISOString();

    if (records.length === 0) {
      return { success: false, message: 'No attendance records provided.' };
    }

    const targetDate = records[0].date;
    const targetType = records[0].targetType;
    const targetIds = new Set(records.map(r => r.targetId));

    const previousMatchingRecords = attendance.filter(
      a => a.date === targetDate && a.targetType === targetType && targetIds.has(a.targetId)
    );

    const created: AttendanceRecord[] = records.map((r, idx) => ({
      ...r,
      id: 'att-' + Date.now() + '-' + idx,
      recordedAt: now,
    }));
    const createdIds = new Set(created.map(c => c.id));

    setAttendance(prev => [
      ...prev.filter(a => !(a.date === targetDate && a.targetType === targetType && targetIds.has(a.targetId))),
      ...created,
    ]);
    created.forEach(rec => syncDocToFirestore('attendance', rec.id, rec as unknown as Record<string, unknown>));

    const presentCount = records.filter(r => r.status === 'Present').length;
    const rate = Math.round((presentCount / records.length) * 100);

    logAudit(
      'ATTENDANCE',
      'Smart Attendance',
      `${records[0].targetName || targetType} Attendance (${targetDate})`,
      `Recorded ${records.length} records. Daily present rate: ${rate}%.`
    );

    addToast({
      type: 'success',
      title: 'Attendance Saved',
      message: `Saved ${records.length} records for ${targetDate}. Present rate: ${rate}%.`,
      undoLabel: 'Undo Attendance',
      undoAction: () => {
        setAttendance(prev => [
          ...prev.filter(a => !createdIds.has(a.id)),
          ...previousMatchingRecords,
        ]);
        created.forEach(rec => deleteDocFromFirestore('attendance', rec.id));
        previousMatchingRecords.forEach(rec =>
          syncDocToFirestore('attendance', rec.id, rec as unknown as Record<string, unknown>)
        );
        logAudit('UPDATE', 'Smart Attendance', `${targetDate}`, 'Reverted attendance entries via Undo.');
        addToast({ type: 'info', title: 'Attendance Undone', message: 'Attendance records restored.' });
      },
    });

    return { success: true, message: 'Attendance saved successfully.' };
  }, [attendance, logAudit, addToast, syncDocToFirestore, deleteDocFromFirestore]);

  // Recording Fee Payment (Supports atomic Waiver/Discount + Month-Wise Fee Division & Cumulative Installments)
  const recordPayment = useCallback((payment: {
    invoiceId: string;
    studentId: string;
    studentName: string;
    amount: number;
    paymentMethod: FeePayment['paymentMethod'];
    notes?: string;
    collectedBy?: string;
    transactionDate?: string;
    isAdvancePayment?: boolean;
    monthKey?: string;
    installmentNumber?: number;
    feeAdjustment?: {
      targetMonthKey?: string;
      waiveLateFine?: boolean;
      waiveFullFee?: boolean;
      discountType?: StudentDiscountType;
      discountValue?: number;
      discountScope?: StudentDiscountScope;
      reason?: string;
    };
  }) => {
    if (!Number.isFinite(payment.amount) || payment.amount < 0) {
      return { success: false, message: 'Payment amount must be a valid non-negative number.' };
    }

    const invoice = feeInvoices.find(inv => inv.id === payment.invoiceId);
    if (!invoice) {
      return { success: false, message: 'Invoice not found.' };
    }
    if (!canMutateTenant(invoice.institutionId)) {
      return { success: false, message: 'Cross-tenant payment mutation is not permitted.' };
    }

    const previousInvoiceSnapshot = invoice;
    const activeMonthKey = payment.feeAdjustment?.targetMonthKey || payment.monthKey || selectedFeeMonth || getCurrentMonthKey();

    // Apply waiver/discount atomically on top of the invoice before computing metrics & allocating payment
    const effectiveInvoice: FeeInvoice = payment.feeAdjustment
      ? applyStudentFeeAdjustment(
          invoice,
          {
            ...payment.feeAdjustment,
            targetMonthKey: activeMonthKey,
          },
          { sessionStartYear, sessionStartMonth }
        )
      : invoice;

    const classStructure = classFeeStructures.find(
      cs =>
        cs.institutionId === effectiveInvoice.institutionId &&
        cs.className === effectiveInvoice.className
    );
    const metrics = getInvoicePeriodMetrics(effectiveInvoice, activeMonthKey, {
      autoLateFineEnabled,
      lateFineRate,
      classFeeStructure: classStructure,
      sessionStartYear,
      sessionStartMonth,
    });

    const outstanding = metrics.pendingAmount;

    if (payment.amount > outstanding && !payment.isAdvancePayment) {
      return {
        success: false,
        message: `Payment of ${formatPKR(payment.amount)} exceeds outstanding due of ${formatPKR(outstanding)} for ${metrics.periodLabel}. Enable "Allow Advance / Surplus Payment" to proceed.`,
      };
    }

    if (payment.amount <= 0 && !metrics.isFullFeeWaived && outstanding > 0) {
      return { success: false, message: 'Payment amount must be greater than PKR 0.' };
    }

    const receiptId = `REC-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 90000)}`;
    const todayStr = getLocalISODate();
    const nowTime = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
    const consistentTransactionDate = payment.transactionDate || `${todayStr} • ${nowTime}`;
    const consistentCollector =
      (payment.collectedBy || '').trim() ||
      (currentRole === 'finance_officer' ? 'Accounts Desk (FBISE Wing)' : 'Bursary Office');

    const newPayment: FeePayment = {
      id: `pay-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      institutionId: effectiveInvoice.institutionId,
      receiptId,
      invoiceId: effectiveInvoice.id,
      studentId: payment.studentId,
      rollId: effectiveInvoice.rollId,
      studentName: payment.studentName,
      amount: payment.amount,
      paymentMethod: payment.paymentMethod,
      transactionDate: consistentTransactionDate,
      collectedBy: consistentCollector,
      notes: payment.notes || `Fee settlement for ${metrics.periodLabel} (${effectiveInvoice.invoiceNumber})`,
      billingMonth: metrics.billingMode === 'monthly' ? metrics.periodLabel : undefined,
      installmentNumber: payment.installmentNumber,
    };

    const lateFineDue = metrics.isLateFineWaived ? 0 : metrics.lateFine;
    const existingCustomFines: CustomFine[] = Array.isArray(effectiveInvoice.customFines)
      ? effectiveInvoice.customFines
      : [];
    let nextSavedInvoice: FeeInvoice;

    if (metrics.billingMode === 'monthly') {
      const targetMonthRec = metrics.monthlyBreakdown.find(m => m.monthKey === metrics.monthKey);
      const rawTuitionRemaining = targetMonthRec
        ? Math.max(0, (targetMonthRec.amount + lateFineDue) - targetMonthRec.paidAmount)
        : 0;

      // Allocate payment to tuition/late fine first, then settle matching month's unpaid custom fines
      let remainingForFines = Math.max(0, payment.amount - rawTuitionRemaining);
      let settledCustomFinesTotal = 0;

      const updatedCustomFines: CustomFine[] = existingCustomFines.map(fine => {
        const fineMonthKey = fine.monthKey || (fine.date || '').slice(0, 7);
        if (fine.status === 'Paid' || fineMonthKey !== metrics.monthKey) return fine;
        const fineAmt = Math.max(0, Number(fine.amount) || 0);
        if (remainingForFines >= fineAmt && fineAmt > 0) {
          remainingForFines -= fineAmt;
          settledCustomFinesTotal += fineAmt;
          return {
            ...fine,
            status: 'Paid' as const,
            paidDate: todayStr,
            receiptId,
          };
        }
        return fine;
      });

      const tuitionPortion = Math.max(0, payment.amount - settledCustomFinesTotal);
      const remainingUnpaidFinesForMonth = updatedCustomFines
        .filter(f => (f.monthKey || (f.date || '').slice(0, 7)) === metrics.monthKey && f.status !== 'Paid')
        .reduce((sum, f) => sum + Math.max(0, Number(f.amount) || 0), 0);

      const updatedBreakdown = metrics.monthlyBreakdown.map(m => {
        if (m.monthKey !== metrics.monthKey) return m;
        const nextPaid = m.paidAmount + tuitionPortion;
        const totalDueForMonth = m.amount + lateFineDue;
        const activation = evaluateDueDateActivation(m.dueDate, todayStr);
        const nextStatus: typeof m.status =
          nextPaid >= totalDueForMonth && remainingUnpaidFinesForMonth <= 0
            ? 'Paid'
            : activation.isPastDue
              ? 'Overdue'
              : nextPaid > 0 || settledCustomFinesTotal > 0
                ? 'Partial'
                : 'Pending';
        return {
          ...m,
          paidAmount: nextPaid,
          status: nextStatus,
          paidDate: todayStr,
          receiptId,
        };
      });

      const targetMonthUpdated = updatedBreakdown.find(m => m.monthKey === metrics.monthKey);
      const totalPaidAcrossMonths = updatedBreakdown.reduce((sum, m) => sum + m.paidAmount, 0);

      nextSavedInvoice = {
        ...effectiveInvoice,
        billingMode: 'monthly',
        monthlyBreakdown: updatedBreakdown,
        customFines: updatedCustomFines.length > 0 ? updatedCustomFines : effectiveInvoice.customFines,
        paidAmount: totalPaidAcrossMonths,
        status: targetMonthUpdated?.status || 'Paid',
      };
    } else {
      const rawInstallmentRemaining = Math.max(
        0,
        (effectiveInvoice.netAmount + lateFineDue) - effectiveInvoice.paidAmount
      );
      let remainingForFines = Math.max(0, payment.amount - rawInstallmentRemaining);
      let settledCustomFinesTotal = 0;

      const updatedCustomFines: CustomFine[] = existingCustomFines.map(fine => {
        if (fine.status === 'Paid') return fine;
        const fineAmt = Math.max(0, Number(fine.amount) || 0);
        if (remainingForFines >= fineAmt && fineAmt > 0) {
          remainingForFines -= fineAmt;
          settledCustomFinesTotal += fineAmt;
          return {
            ...fine,
            status: 'Paid' as const,
            paidDate: todayStr,
            receiptId,
          };
        }
        return fine;
      });

      const tuitionPortion = Math.max(0, payment.amount - settledCustomFinesTotal);
      const newPaidAmount = effectiveInvoice.paidAmount + tuitionPortion;
      const totalRequired = effectiveInvoice.netAmount + lateFineDue;
      const remainingUnpaidFines = updatedCustomFines
        .filter(f => f.status !== 'Paid')
        .reduce((sum, f) => sum + Math.max(0, Number(f.amount) || 0), 0);
      const dueAct = evaluateDueDateActivation(effectiveInvoice.dueDate, todayStr);
      const newStatus: FeeInvoice['status'] =
        newPaidAmount >= totalRequired && remainingUnpaidFines <= 0
          ? 'Paid'
          : dueAct.isPastDue
            ? 'Overdue'
            : newPaidAmount > 0 || settledCustomFinesTotal > 0
              ? 'Partial'
              : 'Pending';

      let remainingToCover = tuitionPortion;
      const updatedInstallments = (effectiveInvoice.installments || []).map(inst => {
        if (inst.status === 'Paid') return inst;
        if (remainingToCover <= 0) return inst;
        const alreadyPaid = Math.max(0, inst.paidAmount || 0);
        const remainingForInst = Math.max(0, inst.amount - alreadyPaid);
        const applied = Math.min(remainingToCover, remainingForInst);
        remainingToCover -= applied;
        const nextInstPaid = alreadyPaid + applied;
        if (nextInstPaid >= inst.amount) {
          return {
            ...inst,
            paidAmount: inst.amount,
            status: 'Paid' as const,
            paidDate: todayStr,
            receiptId,
          };
        }
        return {
          ...inst,
          paidAmount: nextInstPaid,
        };
      });

      nextSavedInvoice = {
        ...effectiveInvoice,
        customFines: updatedCustomFines.length > 0 ? updatedCustomFines : effectiveInvoice.customFines,
        paidAmount: newPaidAmount,
        status: newStatus,
        installments: updatedInstallments,
      };
    }

    setFeeInvoices(prev =>
      prev.map(inv => (inv.id === effectiveInvoice.id ? nextSavedInvoice : inv))
    );
    setFeePayments(prev => [newPayment, ...prev]);

    const forwardBatch: Parameters<typeof commitFirestoreBatch>[0] = [
      {
        type: 'set',
        collection: 'feeInvoices',
        id: nextSavedInvoice.id,
        data: nextSavedInvoice as unknown as Record<string, unknown>,
      },
    ];
    if (newPayment.amount > 0) {
      forwardBatch.push({
        type: 'set',
        collection: 'feePayments',
        id: newPayment.id,
        data: newPayment as unknown as Record<string, unknown>,
      });
    }
    const batchSynced = commitFirestoreBatch(forwardBatch);

    logAudit(
      'PAYMENT',
      'Fee Management',
      `Receipt ${receiptId} (${effectiveInvoice.invoiceNumber})`,
      `Received ${formatPKR(payment.amount)} from ${payment.studentName} for ${metrics.periodLabel} via ${payment.paymentMethod}.`
    );

    if (batchSynced) {
      addToast({
        type: 'success',
        title: 'Payment Recorded',
        message: `Generated Receipt ${receiptId} for ${formatPKR(payment.amount)} (${metrics.periodLabel}).`,
        // In live Firebase mode, /feePayments receipts are strictly immutable (append-only)
        ...(!isFirebaseConfigured
          ? {
              undoLabel: 'Undo Payment',
              undoAction: () => {
                setFeeInvoices(prev =>
                  prev.map(inv => (inv.id === effectiveInvoice.id ? previousInvoiceSnapshot : inv))
                );
                setFeePayments(prev => prev.filter(p => p.id !== newPayment.id));
                logAudit('DELETE', 'Fee Management', `Receipt ${receiptId}`, 'Reverted fee payment via Undo.');
                addToast({ type: 'info', title: 'Payment Reverted', message: `Receipt ${receiptId} was cancelled.` });
              },
            }
          : {}),
      });
    }

    return { success: true, receiptId, payment: newPayment, message: 'Payment recorded successfully.' };
  }, [feeInvoices, classFeeStructures, selectedFeeMonth, autoLateFineEnabled, lateFineRate, sessionStartYear, sessionStartMonth, currentRole, canMutateTenant, commitFirestoreBatch, logAudit, addToast]);

  // Apply Student-Specific Fee Waiver (Waive Late Fine / Waive Full Fee) or Custom Discount (Single Month or Academic Year)
  const applyStudentFeeWaiverOrDiscount = useCallback(
    (
      invoiceId: string,
      adjustment: {
        targetMonthKey?: string;
        waiveLateFine?: boolean;
        waiveFullFee?: boolean;
        discountType?: StudentDiscountType;
        discountValue?: number;
        discountScope?: StudentDiscountScope;
        reason?: string;
      }
    ) => {
      const invoice = feeInvoices.find(inv => inv.id === invoiceId);
      if (!invoice) {
        return { success: false, message: 'Student fee invoice not found.' };
      }
      if (!canMutateTenant(invoice.institutionId)) {
        return { success: false, message: 'Cross-tenant fee adjustment is not permitted.' };
      }
      const previousInvoiceSnapshot = invoice;

      const targetMonth = adjustment.targetMonthKey || selectedFeeMonth || getCurrentMonthKey();
      const updatedInvoice = applyStudentFeeAdjustment(
        invoice,
        {
          ...adjustment,
          targetMonthKey: targetMonth,
        },
        { sessionStartYear, sessionStartMonth }
      );

      setFeeInvoices(prev => prev.map(inv => (inv.id === invoiceId ? updatedInvoice : inv)));
      syncDocToFirestore('feeInvoices', updatedInvoice.id, updatedInvoice as unknown as Record<string, unknown>);

      const summaryParts: string[] = [];
      if (adjustment.waiveFullFee) summaryParts.push('100% Full Fee Waiver');
      if (adjustment.waiveLateFine) summaryParts.push('Late Fine Waived (PKR 0)');
      if ((adjustment.discountValue || 0) > 0 && !adjustment.waiveFullFee) {
        const discStr =
          adjustment.discountType === 'PERCENT'
            ? `${Math.min(100, adjustment.discountValue || 0)}% Discount`
            : `${formatPKR(adjustment.discountValue || 0)} Discount`;
        const scopeStr =
          adjustment.discountScope === 'academic_year'
            ? 'Entire Academic Session'
            : `Month ${targetMonth}`;
        summaryParts.push(`${discStr} (${scopeStr})`);
      }
      if (summaryParts.length === 0) {
        summaryParts.push('Cleared fee waivers/discounts');
      }
      const reasonSuffix = adjustment.reason?.trim() ? ` • Reason: ${adjustment.reason.trim()}` : '';

      logAudit(
        'UPDATE',
        'Fee Waivers & Discounts',
        `Invoice ${invoice.invoiceNumber} (${invoice.studentName})`,
        `Applied ${summaryParts.join(', ')}${reasonSuffix}.`
      );

      addToast({
        type: 'success',
        title: 'Fee Adjustment Saved',
        message: `${invoice.studentName}: ${summaryParts.join(' • ')}${reasonSuffix}`,
        undoLabel: 'Undo Adjustment',
        undoAction: () => {
          setFeeInvoices(prev =>
            prev.map(inv => (inv.id === invoiceId ? previousInvoiceSnapshot : inv))
          );
          syncDocToFirestore('feeInvoices', previousInvoiceSnapshot.id, previousInvoiceSnapshot as unknown as Record<string, unknown>);
          addToast({
            type: 'info',
            title: 'Adjustment Reverted',
            message: `Restored previous fee schedule for ${invoice.studentName}.`,
          });
        },
      });

      return {
        success: true,
        message: 'Student fee waiver / discount applied successfully.',
        updatedInvoice,
      };
    },
    [feeInvoices, selectedFeeMonth, sessionStartYear, sessionStartMonth, canMutateTenant, syncDocToFirestore, logAudit, addToast]
  );

  const addCustomFine = useCallback(
    (
      invoiceId: string,
      fineData: {
        amount: number;
        reason: string;
        category?: string;
        monthKey?: string;
      }
    ): { success: boolean; message: string; fine?: CustomFine } => {
      const amount = Math.round(Number(fineData.amount));
      const reason = (fineData.reason || '').trim();
      if (!Number.isFinite(amount) || amount <= 0) {
        return { success: false, message: 'Fine amount must be a positive number greater than 0.' };
      }
      if (!reason) {
        return { success: false, message: 'Please enter a clear reason for the custom fine.' };
      }

      const invoice = feeInvoices.find(inv => inv.id === invoiceId);
      if (!invoice) {
        return { success: false, message: 'Student fee invoice not found.' };
      }
      if (!canMutateTenant(invoice.institutionId)) {
        return { success: false, message: 'Cross-tenant fine mutation is not permitted.' };
      }

      const targetMonthKey = fineData.monthKey || selectedFeeMonth || getCurrentMonthKey();
      const newFine: CustomFine = {
        id: `fine-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        amount,
        reason,
        category: (fineData.category || 'Other').trim(),
        monthKey: targetMonthKey,
        date: getLocalISODate(),
        addedBy: userProfile?.displayName || currentRole,
        status: 'Unpaid',
      };

      const nextFines = [...(invoice.customFines || []), newFine];
      const draftInvoice: FeeInvoice = { ...invoice, customFines: nextFines };
      const classStructure = classFeeStructures.find(
        cs => cs.institutionId === invoice.institutionId && cs.className === invoice.className
      );
      const nextMetrics = getInvoicePeriodMetrics(draftInvoice, targetMonthKey, {
        autoLateFineEnabled,
        lateFineRate,
        classFeeStructure: classStructure,
        sessionStartYear,
        sessionStartMonth,
      });
      const updatedInvoice: FeeInvoice = {
        ...draftInvoice,
        status: nextMetrics.status,
      };

      setFeeInvoices(prev => prev.map(inv => (inv.id === invoiceId ? updatedInvoice : inv)));
      syncDocToFirestore('feeInvoices', updatedInvoice.id, updatedInvoice as unknown as Record<string, unknown>);
      logAudit(
        'UPDATE',
        'Fee Custom Fines',
        `Invoice ${invoice.invoiceNumber} (${invoice.studentName})`,
        `Added custom fine of ${formatPKR(amount)} (${newFine.category}) for ${targetMonthKey}: ${reason}`
      );
      addToast({
        type: 'success',
        title: 'Custom Fine Added',
        message: `${formatPKR(amount)} fine (${newFine.category}) applied to ${invoice.studentName}.`,
      });

      return { success: true, message: 'Custom fine added successfully.', fine: newFine };
    },
    [
      feeInvoices,
      selectedFeeMonth,
      userProfile?.displayName,
      currentRole,
      classFeeStructures,
      autoLateFineEnabled,
      lateFineRate,
      sessionStartYear,
      sessionStartMonth,
      canMutateTenant,
      syncDocToFirestore,
      logAudit,
      addToast,
    ]
  );

  const removeCustomFine = useCallback(
    (invoiceId: string, fineId: string): { success: boolean; message: string } => {
      const invoice = feeInvoices.find(inv => inv.id === invoiceId);
      if (!invoice) {
        return { success: false, message: 'Invoice not found.' };
      }
      if (!canMutateTenant(invoice.institutionId)) {
        return { success: false, message: 'Cross-tenant fine removal is not permitted.' };
      }
      const targetFine = (invoice.customFines || []).find(f => f.id === fineId);
      if (!targetFine) {
        return { success: false, message: 'Custom fine record not found.' };
      }
      if (targetFine.status === 'Paid') {
        return { success: false, message: 'Paid fines cannot be removed for financial audit integrity.' };
      }

      const nextFines = (invoice.customFines || []).filter(f => f.id !== fineId);
      const draftInvoice: FeeInvoice = { ...invoice, customFines: nextFines };
      const classStructure = classFeeStructures.find(
        cs => cs.institutionId === invoice.institutionId && cs.className === invoice.className
      );
      const nextMetrics = getInvoicePeriodMetrics(
        draftInvoice,
        targetFine.monthKey || selectedFeeMonth || getCurrentMonthKey(),
        {
          autoLateFineEnabled,
          lateFineRate,
          classFeeStructure: classStructure,
          sessionStartYear,
          sessionStartMonth,
        }
      );
      const updatedInvoice: FeeInvoice = {
        ...draftInvoice,
        status: nextMetrics.status,
      };

      setFeeInvoices(prev => prev.map(inv => (inv.id === invoiceId ? updatedInvoice : inv)));
      syncDocToFirestore('feeInvoices', updatedInvoice.id, updatedInvoice as unknown as Record<string, unknown>);
      logAudit(
        'DELETE',
        'Fee Custom Fines',
        `Invoice ${invoice.invoiceNumber} (${invoice.studentName})`,
        `Removed unpaid custom fine of ${formatPKR(targetFine.amount)} (${targetFine.category || 'Other'}): ${targetFine.reason}`
      );
      addToast({
        type: 'info',
        title: 'Custom Fine Removed',
        message: `Removed ${formatPKR(targetFine.amount)} unpaid fine from ${invoice.studentName}.`,
      });

      return { success: true, message: 'Custom fine removed.' };
    },
    [
      feeInvoices,
      classFeeStructures,
      selectedFeeMonth,
      autoLateFineEnabled,
      lateFineRate,
      sessionStartYear,
      sessionStartMonth,
      canMutateTenant,
      syncDocToFirestore,
      logAudit,
      addToast,
    ]
  );

  // Recording Exam Marks (Upserts only submitted (examId, subject, studentId) tuples without wiping unsubmitted rows)
  const recordExamMarks = useCallback((
    examId: string,
    scores: { studentId: string; marks: number; remarks?: string; subject?: string; attendance?: 'P' | 'A' }[],
    targetSubject?: string
  ) => {
    const exam = exams.find(e => e.id === examId);
    if (!exam) return { success: false, message: 'Exam not found.' };
    if (!canMutateTenant(exam.institutionId)) {
      return { success: false, message: 'Cross-tenant exam score mutation is not permitted.' };
    }

    for (const item of scores) {
      if (!Number.isFinite(item.marks) || item.marks < 0 || item.marks > exam.maxMarks) {
        return {
          success: false,
          message: `Score for student must be between 0 and maximum marks (${exam.maxMarks}). Found: ${item.marks}.`,
        };
      }
    }

    const now = new Date().toISOString();
    const normSubj = (v?: string) => (v || '').trim().toLowerCase();
    const tupleKey = (sId: string, subj?: string) => `${sId}::${normSubj(subj || exam.subject)}`;

    const studentMap = new Map(students.map(s => [s.id, s]));
    const existingByTuple = new Map<string, ExamScore>();
    examScores.forEach(sc => {
      if (sc.examId === examId) {
        existingByTuple.set(tupleKey(sc.studentId, sc.subject), sc);
      }
    });

    const submittedKeys = new Set<string>();
    const previousTouched: ExamScore[] = [];
    const updatedScoreEntries: ExamScore[] = [];

    scores.forEach(item => {
      const student = studentMap.get(item.studentId);
      if (!student || student.institutionId !== exam.institutionId) return;

      const resolvedSubject = item.subject || targetSubject || exam.subject;
      const key = tupleKey(item.studentId, resolvedSubject);
      submittedKeys.add(key);

      const prior = existingByTuple.get(key);
      if (prior) {
        previousTouched.push(prior);
      }

      const scoreEntry: ExamScore = {
        id: prior?.id || ('sc-' + Date.now() + '-' + item.studentId + '-' + normSubj(resolvedSubject).replace(/\s+/g, '-')),
        institutionId: exam.institutionId,
        examId,
        subject: resolvedSubject,
        studentId: item.studentId,
        studentName: student.fullName,
        rollId: student.rollId,
        attendance: item.attendance ?? (item.marks > 0 ? 'P' : prior?.attendance ?? 'P'),
        marksObtained: item.marks,
        remarks: item.remarks !== undefined ? item.remarks : (prior?.remarks ?? ''),
        enteredAt: now,
        enteredBy: currentRole === 'teacher' ? 'Class In-Charge' : 'Academic Admin',
      };
      updatedScoreEntries.push(scoreEntry);
    });

    const newEntryIds = new Set(updatedScoreEntries.map(e => e.id));

    setExamScores(prev => {
      const untouched = prev.filter(s => {
        if (s.examId !== examId) return true;
        return !submittedKeys.has(tupleKey(s.studentId, s.subject));
      });
      return [...untouched, ...updatedScoreEntries];
    });
    updatedScoreEntries.forEach(sc =>
      syncDocToFirestore('examScores', sc.id, sc as unknown as Record<string, unknown>)
    );

    const subjectNote = targetSubject ? ` (${targetSubject})` : '';
    logAudit('MARKS', 'Exams & Marks', `${exam.name}${subjectNote} (${exam.className})`, `Updated marks for ${scores.length} entries.`);

    addToast({
      type: 'success',
      title: 'Exam Marks Recorded',
      message: `Marks saved for ${scores.length} entry/entries in ${exam.name}${subjectNote}.`,
      undoLabel: 'Undo Marks',
      undoAction: () => {
        setExamScores(prev => [
          ...prev.filter(s => !newEntryIds.has(s.id)),
          ...previousTouched,
        ]);
        updatedScoreEntries.forEach(sc => deleteDocFromFirestore('examScores', sc.id));
        previousTouched.forEach(sc =>
          syncDocToFirestore('examScores', sc.id, sc as unknown as Record<string, unknown>)
        );
        logAudit('UPDATE', 'Exams & Marks', exam.name, 'Reverted marks entry via Undo.');
        addToast({ type: 'info', title: 'Marks Reverted', message: 'Exam marks restored to prior state.' });
      },
    });

    return { success: true, message: 'Marks saved successfully.' };
  }, [examScores, students, exams, currentRole, canMutateTenant, syncDocToFirestore, deleteDocFromFirestore, logAudit, addToast]);

  const deleteExamScore = useCallback((scoreId: string) => {
    const target = examScores.find(sc => sc.id === scoreId);
    if (!target) {
      return { success: false, message: 'Exam score record not found.' };
    }
    const parentExam = exams.find(e => e.id === target.examId);
    const tenantId = target.institutionId || parentExam?.institutionId || currentInstitutionId;
    if (!canMutateTenant(tenantId)) {
      return { success: false, message: 'Cross-tenant score deletion is not permitted.' };
    }

    setExamScores(prev => prev.filter(sc => sc.id !== scoreId));
    deleteDocFromFirestore('examScores', scoreId);
    logAudit(
      'DELETE',
      'Exams & Marks',
      `${target.studentName} (${target.rollId})`,
      `Deleted exam score (${target.marksObtained} marks${target.subject ? `, ${target.subject}` : ''}) from ${parentExam?.name || target.examId}.`
    );
    addToast({
      type: 'warning',
      title: 'Exam Result Deleted',
      message: `Removed recorded score for ${target.studentName}.`,
    });

    return { success: true, message: 'Exam score deleted.' };
  }, [examScores, exams, currentInstitutionId, canMutateTenant, deleteDocFromFirestore, logAudit, addToast]);

  const deleteExam = useCallback((examId: string) => {
    const target = exams.find(e => e.id === examId);
    if (!target) {
      return { success: false, message: 'Exam not found.' };
    }
    if (!canMutateTenant(target.institutionId)) {
      return { success: false, message: 'Cross-tenant exam deletion is not permitted.' };
    }

    const linkedScores = examScores.filter(sc => sc.examId === examId);
    const batchOps: Parameters<typeof commitFirestoreBatch>[0] = [
      { type: 'delete', collection: 'exams', id: examId },
      ...linkedScores.map(sc => ({
        type: 'delete' as const,
        collection: 'examScores',
        id: sc.id,
      })),
    ];

    setExams(prev => prev.filter(e => e.id !== examId));
    setExamScores(prev => prev.filter(sc => sc.examId !== examId));
    commitFirestoreBatch(batchOps);

    logAudit(
      'DELETE',
      'Exams & Marks',
      `${target.name} (${target.className})`,
      `Deleted exam and ${linkedScores.length} linked student exam score(s).`
    );
    addToast({
      type: 'warning',
      title: 'Exam Deleted',
      message: `Removed "${target.name}" and ${linkedScores.length} recorded score(s).`,
    });

    return { success: true, message: `Deleted ${target.name} and ${linkedScores.length} score(s).` };
  }, [exams, examScores, canMutateTenant, commitFirestoreBatch, logAudit, addToast]);

  // Context-level role & ownership guard for Timetable mutations (mirrors TimetableModule.tsx & firestore.rules)
  const canMutateTimetableSlot = useCallback(
    (slot: Pick<TimetableSlot, 'institutionId' | 'classId' | 'className' | 'teacherId'>): boolean => {
      if (!canMutateTenant(slot.institutionId)) return false;
      if (currentRole === 'student' || currentRole === 'parent') return false;

      const callerStaff = staff.find(st => {
        if (st.institutionId !== slot.institutionId) return false;
        if (userProfile?.staffId && st.staffId?.toLowerCase() === userProfile.staffId.toLowerCase()) return true;
        if (userProfile?.loginId && st.loginId?.toLowerCase() === userProfile.loginId.toLowerCase()) return true;
        if (userProfile?.email && st.email?.toLowerCase() === userProfile.email.toLowerCase()) return true;
        if (userProfile?.uid && st.id === userProfile.uid) return true;
        return false;
      });

      const isAdminCaller =
        currentRole === 'super_admin' ||
        currentRole === 'institution_admin' ||
        hasAdminBadge({ role: currentRole, authorities: userProfile?.authorities }) ||
        Boolean(callerStaff?.authorities?.includes('admin')) ||
        callerStaff?.accountRole === 'institution_admin';

      if (isAdminCaller) return true;

      if (currentRole === 'teacher') {
        if (
          (callerStaff && slot.teacherId === callerStaff.id) ||
          (userProfile?.uid && slot.teacherId === userProfile.uid) ||
          (userProfile?.staffId && slot.teacherId === userProfile.staffId)
        ) {
          return true;
        }
        const normalizedSlotClass = (slot.className || '').trim().toLowerCase();
        const isInChargeOfSlotClass = classes.some(cls => {
          if (cls.institutionId !== slot.institutionId) return false;
          const matchesTargetClass =
            cls.id === slot.classId || cls.name.trim().toLowerCase() === normalizedSlotClass;
          if (!matchesTargetClass) return false;
          const sections = cls.sections || [];
          return (
            Boolean(
              callerStaff &&
                (cls.classTeacherId === callerStaff.id ||
                  sections.some(sec => sec.inChargeId === callerStaff.id) ||
                  callerStaff.inChargeClassNames?.some(
                    n => n === cls.name || n.startsWith(`${cls.name} (`)
                  ))
            ) ||
            Boolean(
              userProfile?.uid &&
                (cls.classTeacherId === userProfile.uid ||
                  sections.some(sec => sec.inChargeId === userProfile.uid))
            ) ||
            Boolean(
              userProfile?.staffId &&
                (cls.classTeacherId === userProfile.staffId ||
                  sections.some(sec => sec.inChargeId === userProfile.staffId))
            )
          );
        });
        if (isInChargeOfSlotClass) return true;
      }

      return false;
    },
    [canMutateTenant, currentRole, userProfile, staff, classes]
  );

  // Timetable Conflict-Aware Scheduling
  const addTimetableSlot = useCallback((slotData: Omit<TimetableSlot, 'id'>) => {
    if (!canMutateTenant(slotData.institutionId)) {
      return { success: false, error: 'Cross-tenant timetable mutation is not permitted.' };
    }
    if (!canMutateTimetableSlot(slotData)) {
      const errMsg = 'Only campus admins or the assigned class/subject teacher may schedule this timetable slot.';
      addToast({ type: 'warning', title: 'Action Not Permitted', message: errMsg });
      return { success: false, error: errMsg };
    }
    const conflict = detectTimetableConflicts(timetable, slotData);
    if (conflict.hasConflict) {
      return { success: false, error: conflict.reason };
    }

    const newSlot: TimetableSlot = {
      ...slotData,
      id: `slot-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    };

    setTimetable(prev => [...prev, newSlot]);
    const synced = syncDocToFirestore('timetable', newSlot.id, newSlot as unknown as Record<string, unknown>);
    logAudit('CREATE', 'Timetable', `${newSlot.className} - ${newSlot.subject}`, `Scheduled on ${newSlot.day} ${newSlot.startTime}-${newSlot.endTime} in ${newSlot.room} with ${newSlot.teacherName}.`);

    if (synced) {
      addToast({
        type: 'success',
        title: 'Timetable Slot Added',
        message: `${newSlot.subject} scheduled for ${newSlot.className} on ${newSlot.day}.`,
        undoLabel: 'Undo Slot',
        undoAction: () => {
          setTimetable(prev => prev.filter(s => s.id !== newSlot.id));
          deleteDocFromFirestore('timetable', newSlot.id);
          logAudit('DELETE', 'Timetable', `${newSlot.className} - ${newSlot.subject}`, 'Reverted scheduled timetable slot.');
          addToast({ type: 'info', title: 'Slot Reverted', message: 'Timetable slot removed.' });
        },
      });
    }

    return { success: true };
  }, [timetable, canMutateTenant, canMutateTimetableSlot, syncDocToFirestore, deleteDocFromFirestore, logAudit, addToast]);

  const deleteTimetableSlot = useCallback((slotId: string) => {
    const target = timetable.find(s => s.id === slotId);
    if (!target || !canMutateTenant(target.institutionId)) return;
    if (!canMutateTimetableSlot(target)) {
      addToast({
        type: 'warning',
        title: 'Action Not Permitted',
        message: 'Only campus admins or the assigned class/subject teacher may remove this timetable slot.',
      });
      return;
    }

    setTimetable(prev => prev.filter(s => s.id !== slotId));
    const synced = deleteDocFromFirestore('timetable', slotId);
    logAudit('DELETE', 'Timetable', `${target.className} - ${target.subject}`, `Removed slot on ${target.day} ${target.startTime}-${target.endTime}.`);

    if (synced) {
      addToast({
        type: 'info',
        title: 'Slot Removed',
        message: `${target.subject} removed from timetable.`,
        undoLabel: 'Undo Delete',
        undoAction: () => {
          setTimetable(prev => (prev.some(s => s.id === target.id) ? prev : [...prev, target]));
          syncDocToFirestore('timetable', target.id, target as unknown as Record<string, unknown>);
          addToast({ type: 'info', title: 'Restored', message: 'Timetable slot restored.' });
        },
      });
    }
  }, [timetable, canMutateTenant, canMutateTimetableSlot, syncDocToFirestore, deleteDocFromFirestore, logAudit, addToast]);

  const splitInvoiceInstallments = useCallback((invoiceId: string, count: number, startDueDate?: string) => {
    const invoice = feeInvoices.find(inv => inv.id === invoiceId);
    if (!invoice || !canMutateTenant(invoice.institutionId)) return;

    const baseDueDate = startDueDate || invoice.dueDate || `${getCurrentMonthKey()}-10`;
    const newInstallments = generateFeeInstallments(invoice.netAmount, count, baseDueDate, 30);
    const dueAct = evaluateDueDateActivation(baseDueDate);

    const updatedInv: FeeInvoice = {
      ...invoice,
      billingMode: 'installment',
      dueDate: baseDueDate,
      status:
        invoice.paidAmount >= invoice.netAmount
          ? 'Paid'
          : dueAct.isPastDue
            ? 'Overdue'
            : invoice.paidAmount > 0
              ? 'Partial'
              : 'Pending',
      installments: newInstallments,
    };

    setFeeInvoices(prev =>
      prev.map(inv => (inv.id === invoiceId ? updatedInv : inv))
    );
    syncDocToFirestore('feeInvoices', updatedInv.id, updatedInv as unknown as Record<string, unknown>);

    logAudit('UPDATE', 'Fee Installments', `Invoice ${invoice.invoiceNumber}`, `Switched to Installment System (${count} parts) starting ${baseDueDate}.`);
    addToast({
      type: 'success',
      title: 'Installment System Activated',
      message: `Invoice ${invoice.invoiceNumber} divided into ${count} sequential installments.`,
    });
  }, [feeInvoices, canMutateTenant, syncDocToFirestore, logAudit, addToast]);

  const setInvoiceBillingMode = useCallback((
    invoiceId: string,
    mode: FeeBillingMode,
    installmentCount = 3,
    specificDueDate?: string
  ) => {
    const invoice = feeInvoices.find(inv => inv.id === invoiceId);
    if (!invoice || !canMutateTenant(invoice.institutionId)) return;

    const dueStr = specificDueDate || invoice.dueDate || `${selectedFeeMonth || getCurrentMonthKey()}-10`;
    const monthlyAmt =
      invoice.monthlyAmount && invoice.monthlyAmount > 0
        ? invoice.monthlyAmount
        : invoice.netAmount >= 12000
          ? Math.round(invoice.netAmount / 12)
          : invoice.netAmount;
    const annualAmt = monthlyAmt * 12;

    if (mode === 'monthly') {
      const nextBreakdown = generateMonthlyFeeBreakdown(
        monthlyAmt,
        dueStr,
        invoice.monthlyBreakdown,
        undefined,
        undefined,
        { sessionStartYear, sessionStartMonth }
      );
      const currentMonthRec =
        nextBreakdown.find(m => m.monthKey === (selectedFeeMonth || getCurrentMonthKey())) ||
        nextBreakdown[0];

      const updatedInv: FeeInvoice = {
        ...invoice,
        billingMode: 'monthly',
        monthlyAmount: monthlyAmt,
        netAmount: annualAmt,
        totalAmount: Math.max(invoice.totalAmount, annualAmt),
        dueDate: currentMonthRec.dueDate,
        status: currentMonthRec.status,
        monthlyBreakdown: nextBreakdown,
      };
      setFeeInvoices(prev => prev.map(inv => (inv.id === invoiceId ? updatedInv : inv)));
      syncDocToFirestore('feeInvoices', updatedInv.id, updatedInv as unknown as Record<string, unknown>);
      logAudit('UPDATE', 'Fee Management', `Invoice ${invoice.invoiceNumber}`, `Switched to Month-Wise Fee Division (${formatPKR(monthlyAmt)}/month).`);
      addToast({
        type: 'success',
        title: 'Month-Wise Fee Division Active',
        message: `${invoice.studentName} is now billed month-wise (${formatPKR(monthlyAmt)}/month).`,
      });
    } else {
      const nextInstallments = generateFeeInstallments(annualAmt, installmentCount, dueStr, 30);
      const dueAct = evaluateDueDateActivation(dueStr);
      const updatedInv: FeeInvoice = {
        ...invoice,
        billingMode: 'installment',
        monthlyAmount: monthlyAmt,
        netAmount: annualAmt,
        totalAmount: Math.max(invoice.totalAmount, annualAmt),
        dueDate: dueStr,
        status:
          invoice.paidAmount >= annualAmt
            ? 'Paid'
            : dueAct.isPastDue
              ? 'Overdue'
              : invoice.paidAmount > 0
                ? 'Partial'
                : 'Pending',
        installments: nextInstallments,
      };
      setFeeInvoices(prev => prev.map(inv => (inv.id === invoiceId ? updatedInv : inv)));
      syncDocToFirestore('feeInvoices', updatedInv.id, updatedInv as unknown as Record<string, unknown>);
      logAudit('UPDATE', 'Fee Management', `Invoice ${invoice.invoiceNumber}`, `Switched to Installment System (${installmentCount} parts).`);
      addToast({
        type: 'success',
        title: 'Installment System Active',
        message: `${invoice.studentName}'s fee is divided into ${installmentCount} installments.`,
      });
    }
  }, [feeInvoices, selectedFeeMonth, sessionStartYear, sessionStartMonth, canMutateTenant, syncDocToFirestore, logAudit, addToast]);

  const saveClassFeeStructure = useCallback((structureData: {
    classId: string;
    className: string;
    billingMode: FeeBillingMode;
    monthlyTuitionFee: number;
    labFee?: number;
    examFee?: number;
    otherFee?: number;
    discount?: number;
    installmentCount?: number;
    specificDueDate: string;
    lateFineType?: LateFineType;
    lateFineAmount?: number;
    fineStartDay?: number;
    fineEndDay?: number;
    applyToStudents?: boolean;
  }) => {
    const activeInstId = currentInstitution?.id || currentInstitutionId;
    const tuition = Math.max(0, Number(structureData.monthlyTuitionFee) || 0);
    const lab = Math.max(0, Number(structureData.labFee) || 0);
    const exam = Math.max(0, Number(structureData.examFee) || 0);
    const other = Math.max(0, Number(structureData.otherFee) || 0);
    const disc = Math.max(0, Number(structureData.discount) || 0);
    const grossMonthly = tuition + lab + exam + other;
    const monthlyTotal = Math.max(0, grossMonthly - disc);
    const annualTotal = monthlyTotal * 12;
    const safeDueDate = structureData.specificDueDate || `${selectedFeeMonth || getCurrentMonthKey()}-10`;
    const dueDayOfMonth = Math.max(1, Math.min(31, parseInt(safeDueDate.split('-')[2] || '10', 10) || 10));
    const instCount = Math.max(2, Math.min(12, Number(structureData.installmentCount) || 3));

    const existing = classFeeStructures.find(
      cs =>
        cs.institutionId === activeInstId &&
        (cs.classId === structureData.classId || cs.className === structureData.className)
    );

    const savedStructure: ClassFeeStructure = {
      id: existing?.id || `cfs-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      institutionId: activeInstId,
      classId: structureData.classId,
      className: structureData.className,
      billingMode: structureData.billingMode || 'monthly',
      monthlyTuitionFee: tuition,
      labFee: lab,
      examFee: exam,
      otherFee: other,
      discount: disc,
      monthlyTotal,
      annualTotal,
      installmentCount: instCount,
      specificDueDate: safeDueDate,
      dueDayOfMonth,
      lateFineType: structureData.lateFineType ?? existing?.lateFineType ?? 'per_day',
      lateFineAmount:
        structureData.lateFineAmount !== undefined
          ? Math.max(0, Number(structureData.lateFineAmount) || 0)
          : existing?.lateFineAmount ?? 50,
      fineStartDay:
        structureData.fineStartDay !== undefined
          ? Math.max(1, Math.min(31, Number(structureData.fineStartDay) || dueDayOfMonth + 1))
          : existing?.fineStartDay ?? Math.min(31, dueDayOfMonth + 1),
      fineEndDay:
        structureData.fineEndDay !== undefined
          ? Math.max(1, Math.min(31, Number(structureData.fineEndDay) || 31))
          : existing?.fineEndDay ?? 31,
      updatedAt: getLocalISODate(),
    };

    setClassFeeStructures(prev => {
      const exists = prev.some(cs => cs.id === savedStructure.id);
      if (exists) {
        return prev.map(cs => (cs.id === savedStructure.id ? savedStructure : cs));
      }
      return [...prev, savedStructure];
    });

    const batchOps: Parameters<typeof commitFirestoreBatch>[0] = [
      {
        type: 'set',
        collection: 'classFeeStructures',
        id: savedStructure.id,
        data: savedStructure as unknown as Record<string, unknown>,
      },
    ];

    if (structureData.applyToStudents !== false) {
      const classStudents = students.filter(
        s =>
          s.institutionId === activeInstId &&
          s.enrollmentStatus !== 'Archived' &&
          (s.classId === structureData.classId || s.className === structureData.className)
      );

      const updated = [...feeInvoices];
      const touchedInvoices: FeeInvoice[] = [];

      classStudents.forEach((stu, idx) => {
        const existingInvIdx = updated.findIndex(
          inv => inv.institutionId === activeInstId && inv.studentId === stu.id
        );
        const oldInv = existingInvIdx >= 0 ? updated[existingInvIdx] : undefined;
        const nextBreakdown = generateMonthlyFeeBreakdown(
          monthlyTotal,
          safeDueDate,
          oldInv?.monthlyBreakdown,
          undefined,
          undefined,
          { sessionStartYear, sessionStartMonth }
        );
        const activeMonthRec =
          nextBreakdown.find(m => m.monthKey === (selectedFeeMonth || getCurrentMonthKey())) ||
          nextBreakdown[0];
        const baseInstallments = generateFeeInstallments(
          annualTotal,
          instCount,
          safeDueDate,
          30
        );

        // Preserve already-paid amounts on installments when recalculating class structure
        let creditToApply = oldInv?.paidAmount || 0;
        const nextInstallments = baseInstallments.map((inst, instIdx) => {
          const oldInst = oldInv?.installments?.[instIdx];
          if (creditToApply <= 0) return inst;
          const applied = Math.min(creditToApply, inst.amount);
          creditToApply -= applied;
          if (applied >= inst.amount) {
            return {
              ...inst,
              paidAmount: inst.amount,
              status: 'Paid' as const,
              paidDate: oldInst?.paidDate || getLocalISODate(),
              receiptId: oldInst?.receiptId,
            };
          }
          return {
            ...inst,
            paidAmount: applied,
          };
        });

        const dueAct = evaluateDueDateActivation(
          savedStructure.billingMode === 'monthly' ? activeMonthRec.dueDate : safeDueDate
        );

        if (oldInv && existingInvIdx >= 0) {
          const totalPaid =
            savedStructure.billingMode === 'monthly'
              ? nextBreakdown.reduce((sum, m) => sum + m.paidAmount, 0)
              : oldInv.paidAmount;
          const nextInv: FeeInvoice = {
            ...oldInv,
            className: structureData.className,
            billingMode: savedStructure.billingMode,
            baseMonthlyAmount: monthlyTotal,
            monthlyAmount: monthlyTotal,
            monthlyBreakdown: nextBreakdown,
            totalAmount: grossMonthly * 12,
            discount: disc * 12,
            netAmount: annualTotal,
            paidAmount: totalPaid,
            dueDate:
              savedStructure.billingMode === 'monthly'
                ? activeMonthRec.dueDate
                : safeDueDate,
            status:
              savedStructure.billingMode === 'monthly'
                ? activeMonthRec.status
                : totalPaid >= annualTotal
                  ? 'Paid'
                  : dueAct.isPastDue
                    ? 'Overdue'
                    : totalPaid > 0
                      ? 'Partial'
                      : 'Pending',
            installments: nextInstallments,
          };
          updated[existingInvIdx] = nextInv;
          touchedInvoices.push(nextInv);
        } else {
          const newInv: FeeInvoice = {
            id: `inv-${Date.now()}-${idx}`,
            invoiceNumber: `INV-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
            institutionId: activeInstId,
            studentId: stu.id,
            studentName: stu.fullName,
            rollId: stu.rollId,
            className: stu.className,
            category: 'Tuition',
            billingMode: savedStructure.billingMode,
            baseMonthlyAmount: monthlyTotal,
            monthlyAmount: monthlyTotal,
            monthlyBreakdown: nextBreakdown,
            totalAmount: grossMonthly * 12,
            discount: disc * 12,
            netAmount: annualTotal,
            paidAmount: 0,
            dueDate:
              savedStructure.billingMode === 'monthly'
                ? activeMonthRec.dueDate
                : safeDueDate,
            status: dueAct.isPastDue ? 'Overdue' : 'Pending',
            lateFineApplied: 0,
            academicPeriod: `${activeAcademicYear} ${activeTerm}`,
            installments: nextInstallments,
          };
          updated.unshift(newInv);
          touchedInvoices.push(newInv);
        }
      });

      setFeeInvoices(updated);
      touchedInvoices.forEach(inv =>
        batchOps.push({
          type: 'set',
          collection: 'feeInvoices',
          id: inv.id,
          data: inv as unknown as Record<string, unknown>,
        })
      );
    }

    commitFirestoreBatch(batchOps);

    logAudit(
      'UPDATE',
      'Class Fee Structure',
      `${structureData.className} Fee Structure`,
      `Set ${structureData.className} fee to ${formatPKR(monthlyTotal)}/month (${savedStructure.billingMode === 'monthly' ? 'Month-Wise Division' : `${instCount} Installments`}, Due Date: ${safeDueDate}). Applied to enrolled students.`
    );

    addToast({
      type: 'success',
      title: 'Class Fee Structure Applied',
      message: `${structureData.className}: ${formatPKR(monthlyTotal)}/month (${savedStructure.billingMode === 'monthly' ? 'Month-Wise' : `${instCount} Installments`}, Due: ${safeDueDate}) applied to class students.`,
    });

    return savedStructure;
  }, [currentInstitution?.id, currentInstitutionId, selectedFeeMonth, sessionStartYear, sessionStartMonth, classFeeStructures, students, feeInvoices, activeAcademicYear, activeTerm, commitFirestoreBatch, logAudit, addToast]);

  const updateFeeDueDate = useCallback((options: {
    specificDueDate: string;
    monthKey?: string;
    className?: string;
    invoiceId?: string;
  }) => {
    const activeInstId = currentInstitution?.id || currentInstitutionId;
    const targetMonthKey = options.monthKey || selectedFeeMonth || getCurrentMonthKey();
    const safeDueDate = options.specificDueDate;
    if (!safeDueDate) return;

    const dueActivation = evaluateDueDateActivation(safeDueDate);
    const dueDay = Math.max(1, Math.min(31, parseInt(safeDueDate.split('-')[2] || '10', 10) || 10));

    const batchOps: Parameters<typeof commitFirestoreBatch>[0] = [];
    const todayIso = getLocalISODate();

    if (options.className && options.className !== 'All') {
      const nextStructures = classFeeStructures.map(cs => {
        if (cs.institutionId === activeInstId && cs.className === options.className) {
          const updatedCs = { ...cs, specificDueDate: safeDueDate, dueDayOfMonth: dueDay, updatedAt: todayIso };
          batchOps.push({
            type: 'set',
            collection: 'classFeeStructures',
            id: updatedCs.id,
            data: updatedCs as unknown as Record<string, unknown>,
          });
          return updatedCs;
        }
        return cs;
      });
      setClassFeeStructures(nextStructures);
    } else if (!options.invoiceId) {
      const nextStructures = classFeeStructures.map(cs => {
        if (cs.institutionId === activeInstId) {
          const updatedCs = { ...cs, specificDueDate: safeDueDate, dueDayOfMonth: dueDay, updatedAt: todayIso };
          batchOps.push({
            type: 'set',
            collection: 'classFeeStructures',
            id: updatedCs.id,
            data: updatedCs as unknown as Record<string, unknown>,
          });
          return updatedCs;
        }
        return cs;
      });
      setClassFeeStructures(nextStructures);
    }

    const archivedStudentIds = new Set(
      students
        .filter(s => s.institutionId === activeInstId && s.enrollmentStatus === 'Archived')
        .map(s => s.id)
    );

    const updatedExisting = feeInvoices.map(inv => {
      if (inv.institutionId !== activeInstId) return inv;
      if (archivedStudentIds.has(inv.studentId)) return inv;
      if (options.invoiceId && inv.id !== options.invoiceId) return inv;
      if (options.className && options.className !== 'All' && inv.className !== options.className) return inv;

      const monthlyAmt =
        inv.monthlyAmount && inv.monthlyAmount > 0
          ? inv.monthlyAmount
          : inv.netAmount >= 12000
            ? Math.round(inv.netAmount / 12)
            : inv.netAmount;

      const nextBreakdown = generateMonthlyFeeBreakdown(
        monthlyAmt,
        safeDueDate,
        inv.monthlyBreakdown,
        undefined,
        targetMonthKey,
        { sessionStartYear, sessionStartMonth }
      );
      const targetMonthRec =
        nextBreakdown.find(m => m.monthKey === targetMonthKey) || nextBreakdown[0];

      const nextInstallments = (inv.installments || []).map((inst, idx) => {
        if (idx === 0 && inst.status !== 'Paid') {
          return {
            ...inst,
            dueDate: safeDueDate,
            status: dueActivation.isPastDue ? ('Overdue' as const) : ('Pending' as const),
          };
        }
        return inst;
      });

      const nextStatus =
        (inv.billingMode || 'monthly') === 'monthly'
          ? targetMonthRec.status
          : inv.paidAmount >= inv.netAmount
            ? 'Paid'
            : dueActivation.isPastDue
              ? 'Overdue'
              : inv.paidAmount > 0
                ? 'Partial'
                : 'Pending';

      const nextInv: FeeInvoice = {
        ...inv,
        dueDate: safeDueDate,
        status: nextStatus,
        monthlyBreakdown: nextBreakdown,
        installments: nextInstallments,
      };
      batchOps.push({
        type: 'set',
        collection: 'feeInvoices',
        id: nextInv.id,
        data: nextInv as unknown as Record<string, unknown>,
      });
      return nextInv;
    });

    let nextAllInvoices = updatedExisting;
    if (!options.invoiceId) {
      const existingStudentIds = new Set(
        updatedExisting.filter(i => i.institutionId === activeInstId).map(i => i.studentId)
      );
      const missingStudents = students.filter(
        s =>
          s.institutionId === activeInstId &&
          s.enrollmentStatus === 'Active' &&
          !existingStudentIds.has(s.id) &&
          (!options.className || options.className === 'All' || s.className === options.className)
      );
      const newlyGenerated: FeeInvoice[] = missingStudents.map((stu, idx) => {
        const cs = classFeeStructures.find(
          c => c.institutionId === activeInstId && (c.classId === stu.classId || c.className === stu.className)
        );
        const billingMode: FeeBillingMode = cs?.billingMode || 'monthly';
        const monthlyFee = cs ? cs.monthlyTotal : 3500;
        const annualNet = cs ? cs.annualTotal : monthlyFee * 12;
        const annualGross = cs
          ? (cs.monthlyTuitionFee + cs.labFee + cs.examFee + cs.otherFee) * 12
          : monthlyFee * 12;
        const nextBreakdown = generateMonthlyFeeBreakdown(
          monthlyFee,
          safeDueDate,
          undefined,
          undefined,
          targetMonthKey,
          { sessionStartYear, sessionStartMonth }
        );
        const targetMonthRec =
          nextBreakdown.find(m => m.monthKey === targetMonthKey) || nextBreakdown[0];
        const generated: FeeInvoice = {
          id: `inv-sync-${Date.now()}-${idx}-${stu.id}`,
          invoiceNumber: `INV-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
          institutionId: activeInstId,
          studentId: stu.id,
          studentName: stu.fullName,
          rollId: stu.rollId,
          className: stu.className,
          category: 'Tuition',
          billingMode,
          baseMonthlyAmount: monthlyFee,
          monthlyAmount: monthlyFee,
          monthlyBreakdown: nextBreakdown,
          totalAmount: annualGross,
          discount: cs ? (cs.discount || 0) * 12 : 0,
          netAmount: annualNet,
          paidAmount: 0,
          dueDate: billingMode === 'monthly' ? targetMonthRec.dueDate : safeDueDate,
          status: dueActivation.isPastDue ? 'Overdue' : 'Pending',
          lateFineApplied: 0,
          academicPeriod: `${activeAcademicYear} ${activeTerm}`,
          installments: generateFeeInstallments(annualNet, cs?.installmentCount || 3, safeDueDate, 30),
        };
        batchOps.push({
          type: 'set',
          collection: 'feeInvoices',
          id: generated.id,
          data: generated as unknown as Record<string, unknown>,
        });
        return generated;
      });
      if (newlyGenerated.length > 0) {
        nextAllInvoices = [...newlyGenerated, ...updatedExisting];
      }
    }

    setFeeInvoices(nextAllInvoices);
    commitFirestoreBatch(batchOps);

    const statusText = dueActivation.isPastDue
      ? 'Due Date Activated (Overdue)'
      : dueActivation.isDueToday
        ? 'Due Date Activated (Due Today)'
        : `Scheduled to activate on ${safeDueDate}`;

    logAudit(
      'UPDATE',
      'Fee Due Date',
      options.invoiceId
        ? `Invoice ${options.invoiceId}`
        : options.className && options.className !== 'All'
          ? `Class ${options.className}`
          : 'All Classes',
      `Set specific fee due date to ${safeDueDate} (${statusText}).`
    );

    addToast({
      type: dueActivation.isActivated ? 'warning' : 'success',
      title: dueActivation.isActivated ? 'Fee Due Date Activated' : 'Specific Due Date Set',
      message: `Fee due date set to ${safeDueDate} • ${statusText}.`,
    });
  }, [currentInstitution?.id, currentInstitutionId, selectedFeeMonth, sessionStartYear, sessionStartMonth, students, classFeeStructures, feeInvoices, activeAcademicYear, activeTerm, commitFirestoreBatch, logAudit, addToast]);

  const toggleAutoLateFine = useCallback((enabled: boolean, finePerDay = 250) => {
    setAutoLateFineEnabled(enabled);
    setLateFineRate(finePerDay);
    const todayStr = getLocalISODate();
    const activeInstId = currentInstitution?.id || currentInstitutionId;
    const batchOps: Parameters<typeof commitFirestoreBatch>[0] = [];

    if (enabled) {
      const nextInvoices = feeInvoices.map(inv => {
        if (currentRole !== 'super_admin' && activeInstId && inv.institutionId !== activeInstId) {
          return inv;
        }
        if (inv.status === 'Overdue') {
          const calculatedFine = calculateLateFine(inv, finePerDay, todayStr);
          const nextInv = { ...inv, lateFineApplied: calculatedFine };
          batchOps.push({
            type: 'set',
            collection: 'feeInvoices',
            id: nextInv.id,
            data: nextInv as unknown as Record<string, unknown>,
          });
          return nextInv;
        }
        return inv;
      });
      setFeeInvoices(nextInvoices);
      commitFirestoreBatch(batchOps);
      logAudit('UPDATE', 'Fee Management', 'Auto Late Fine', `Enabled auto late fine at ${formatPKR(finePerDay)}/day for overdue accounts.`);
      addToast({
        type: 'info',
        title: 'Auto Late Fine Active',
        message: `Calculated daily late penalties (${formatPKR(finePerDay)}/day) applied to overdue accounts.`,
      });
    } else {
      const nextInvoices = feeInvoices.map(inv => {
        if (currentRole !== 'super_admin' && activeInstId && inv.institutionId !== activeInstId) {
          return inv;
        }
        const nextInv = { ...inv, lateFineApplied: 0 };
        batchOps.push({
          type: 'set',
          collection: 'feeInvoices',
          id: nextInv.id,
          data: nextInv as unknown as Record<string, unknown>,
        });
        return nextInv;
      });
      setFeeInvoices(nextInvoices);
      commitFirestoreBatch(batchOps);
      logAudit('UPDATE', 'Fee Management', 'Auto Late Fine', 'Disabled auto late fine calculation.');
      addToast({
        type: 'info',
        title: 'Auto Late Fine Disabled',
        message: 'Late fines cleared.',
      });
    }
  }, [feeInvoices, currentRole, currentInstitution?.id, currentInstitutionId, commitFirestoreBatch, logAudit, addToast]);

  const bulkImportStudents = useCallback((csvContent: string) => {
    const parsed = parseStudentCsv(csvContent);
    if (!parsed.success || parsed.students.length === 0) {
      return { count: 0, errors: parsed.errors };
    }

    const activeInstId = currentInstitution?.id || currentInstitutionId;
    const todayStr = getLocalISODate();

    const newStudents: Student[] = parsed.students.map((p, idx) => {
      const cls = classes.find(
        c => c.institutionId === activeInstId && c.name.toLowerCase() === p.className.toLowerCase()
      );
      const normalizeSecCode = (val: string) => (val || '').replace(/^section\s+/i, '').trim().toLowerCase();
      const matchedSec = (cls?.sections || []).find(
        sec => normalizeSecCode(sec.name) === normalizeSecCode(p.section || 'A')
      );
      const secInCharge =
        matchedSec?.inChargeName &&
        matchedSec.inChargeName.trim() &&
        matchedSec.inChargeName.trim().toLowerCase() !== 'unassigned'
          ? matchedSec.inChargeName.trim()
          : 'Not assigned yet';
      return {
        id: 'stu-bulk-' + Date.now() + '-' + idx,
        rollId: p.rollId,
        fullName: p.fullName,
        institutionId: activeInstId,
        classId: cls?.id || `cls-${p.className}`,
        className: cls?.name || p.className || 'Grade 10-A',
        section: p.section,
        classTeacherName: secInCharge,
        gender: p.gender,
        dob: '2010-06-15',
        bloodGroup: 'B+',
        address: 'Residential Campus',
        enrollmentDate: todayStr,
        enrollmentStatus: 'Active',
        guardian: {
          id: 'grd-bulk-' + idx,
          name: p.guardianName,
          relation: 'Guardian',
          phone: p.guardianPhone,
          email: p.guardianEmail,
          occupation: 'Parent',
          emergencyContact: true,
          address: 'Residential Campus',
        },
        documents: [],
        academicHistory: [],
      };
    });

    const importedIds = new Set(newStudents.map(s => s.id));
    setStudents(prev => [...newStudents, ...prev]);

    const batchSynced = commitFirestoreBatch(
      newStudents.map(stu => ({
        type: 'set' as const,
        collection: 'students',
        id: stu.id,
        data: stu as unknown as Record<string, unknown>,
      }))
    );

    logAudit('CREATE', 'Admissions', `Bulk Import (${newStudents.length} Students)`, `Imported ${newStudents.length} students via CSV.`);
    if (batchSynced) {
      addToast({
        type: 'success',
        title: 'Bulk Import Successful',
        message: `Imported ${newStudents.length} student records from CSV.`,
        undoLabel: 'Undo Import',
        undoAction: () => {
          setStudents(prev => prev.filter(s => !importedIds.has(s.id)));
          commitFirestoreBatch(
            newStudents.map(stu => ({
              type: 'delete' as const,
              collection: 'students',
              id: stu.id,
            }))
          );
          logAudit('DELETE', 'Admissions', 'Bulk Import', 'Reverted bulk import via Undo.');
          addToast({ type: 'info', title: 'Import Reverted', message: 'Imported students removed.' });
        },
      });
    }

    return { count: newStudents.length, errors: parsed.errors };
  }, [classes, currentInstitution?.id, currentInstitutionId, commitFirestoreBatch, logAudit, addToast]);

  const createInstitution = useCallback((data: Omit<Institution, 'id' | 'totalStudents' | 'totalStaff'>) => {
    const now = new Date();
    const todayIso = toLocalIsoDate(now);
    const defaultExpiry = addMonthsToIsoDate(todayIso, 1);
    const cleanMonthlyPrice =
      typeof data.subscriptionMonthlyPrice === 'number' &&
      Number.isFinite(data.subscriptionMonthlyPrice) &&
      data.subscriptionMonthlyPrice >= 0
        ? Math.min(100_000_000, Math.round(data.subscriptionMonthlyPrice))
        : 0;

    const newInst: Institution = {
      ...data,
      id: `inst-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      createdAt: data.createdAt || now.toISOString(),
      createdBy: (data.createdBy || userProfile?.displayName || userProfile?.email || 'Super Admin').slice(0, 150),
      provisioningMethod: (data.provisioningMethod || 'Super Admin Portal').slice(0, 100),
      subscriptionPlan: (data.subscriptionPlan || 'Monthly Plan').slice(0, 60),
      subscriptionMonthlyPrice: cleanMonthlyPrice,
      subscriptionStartDate: data.subscriptionStartDate || todayIso,
      subscriptionExpiresAt: data.subscriptionExpiresAt || defaultExpiry,
      totalStudents: 0,
      totalStaff: 0,
    };
    setInstitutions(prev => [...prev, newInst]);
    const synced = syncDocToFirestore('institutions', newInst.id, newInst as unknown as Record<string, unknown>);
    logAudit('CREATE', 'Super Admin', `Institution ${newInst.name}`, `Provisioned new ${newInst.type} tenant via ${newInst.provisioningMethod}.`, newInst.id);
    if (synced) {
      addToast({
        type: 'success',
        title: 'Institution Created',
        message: `${newInst.name} has been provisioned.`,
      });
    }
    return newInst;
  }, [userProfile, syncDocToFirestore, logAudit, addToast]);

  const deleteInstitution = useCallback((id: string) => {
    if (currentRole !== 'super_admin') return;
    setInstitutions(prev => prev.filter(i => i.id !== id));
    deleteDocFromFirestore('institutions', id);
    logAudit('DELETE', 'Super Admin', `Institution ${id}`, 'Removed institution tenant (rollback or cleanup).', id);
  }, [currentRole, deleteDocFromFirestore, logAudit]);

  const toggleInstitutionStatus = useCallback((id: string) => {
    if (currentRole !== 'super_admin') return;
    const target = institutions.find(i => i.id === id);
    if (!target) return;
    const nextStatus: Institution['status'] = target.status === 'active' ? 'deactivated' : 'active';
    const updated: Institution = { ...target, status: nextStatus };
    setInstitutions(prev => prev.map(i => (i.id === id ? updated : i)));
    const synced = syncDocToFirestore('institutions', updated.id, updated as unknown as Record<string, unknown>);
    logAudit('UPDATE', 'Super Admin', `Institution ${target.name}`, `Status toggled to ${nextStatus}.`, updated.id);
    if (synced) {
      addToast({
        type: nextStatus === 'deactivated' ? 'warning' : 'success',
        title: nextStatus === 'deactivated' ? 'Institution Deactivated' : 'Institution Reactivated',
        message:
          nextStatus === 'deactivated'
            ? `${target.name} is now deactivated. Non-Super Admin access is immediately restricted.`
            : `${target.name} is active again. Campus staff and students can sign in.`,
      });
    }
  }, [institutions, currentRole, syncDocToFirestore, logAudit, addToast]);

  const updateInstitutionProfile = useCallback(
    (
      institutionId: string,
      updates: Partial<Omit<Institution, 'id' | 'status' | 'totalStudents' | 'totalStaff'>>
    ) => {
      const target = institutions.find(i => i.id === institutionId);
      if (!target) {
        return { success: false, message: 'Institution record not found.' };
      }
      const isAllowed =
        currentRole === 'super_admin' ||
        (canMutateTenant(institutionId) &&
          (currentRole === 'institution_admin' || hasAdminBadge(userProfile)));
      if (!isAllowed) {
        return { success: false, message: 'Only Campus Admins or Super Admins can edit institution profile.' };
      }

      // Preserve immutable id, status, and super-admin-only creation/subscription fields
      const sanitizedUpdates: Record<string, unknown> = { ...updates };
      delete sanitizedUpdates.id;
      delete sanitizedUpdates.status;
      delete sanitizedUpdates.totalStudents;
      delete sanitizedUpdates.totalStaff;
      if (currentRole !== 'super_admin') {
        delete sanitizedUpdates.createdAt;
        delete sanitizedUpdates.createdBy;
        delete sanitizedUpdates.provisioningMethod;
        delete sanitizedUpdates.subscriptionPlan;
        delete sanitizedUpdates.subscriptionMonthlyPrice;
        delete sanitizedUpdates.subscriptionStartDate;
        delete sanitizedUpdates.subscriptionExpiresAt;
        delete sanitizedUpdates.subscriptionLastExtendedAt;
        delete sanitizedUpdates.subscriptionLastExtendedBy;
      }

      const updated: Institution = {
        ...target,
        ...(sanitizedUpdates as Partial<Institution>),
        id: target.id,
        status: target.status,
      };
      // Remove empty optional strings cleanly so Firestore stays tidy
      (['logoUrl', 'principalName', 'principalPhone', 'tagline', 'website', 'affiliationCode'] as const).forEach(
        field => {
          if (updated[field] === '') {
            delete updated[field];
          }
        }
      );

      setInstitutions(prev => prev.map(i => (i.id === institutionId ? updated : i)));
      const synced = syncDocToFirestore(
        'institutions',
        updated.id,
        updated as unknown as Record<string, unknown>
      );
      logAudit(
        'UPDATE',
        'Institution Profile',
        updated.name,
        `Updated institution profile details (address, principal contact, branding).`,
        updated.id
      );
      if (synced) {
        addToast({
          type: 'success',
          title: 'Institution Profile Saved',
          message: `${updated.name} profile and branding details have been updated.`,
        });
      }
      return { success: true, message: 'Institution profile updated.' };
    },
    [institutions, currentRole, canMutateTenant, userProfile, syncDocToFirestore, logAudit, addToast]
  );

  const updateInstitutionSubscription = useCallback(
    (
      institutionId: string,
      updates: {
        subscriptionPlan?: string;
        subscriptionMonthlyPrice?: number;
        subscriptionStartDate?: string;
        subscriptionExpiresAt?: string;
        recordExtension?: boolean;
        auditSummary?: string;
      }
    ) => {
      if (currentRole !== 'super_admin') {
        return { success: false, message: 'Only Super Admins can manage campus subscriptions.' };
      }
      const target = institutions.find(i => i.id === institutionId);
      if (!target) {
        return { success: false, message: 'Institution record not found.' };
      }

      const updated: Institution = { ...target };

      if (updates.subscriptionPlan !== undefined) {
        const cleanPlan = updates.subscriptionPlan.trim().slice(0, 60);
        if (cleanPlan) updated.subscriptionPlan = cleanPlan;
      }

      if (updates.subscriptionMonthlyPrice !== undefined) {
        const priceNum = Number(updates.subscriptionMonthlyPrice);
        if (!Number.isFinite(priceNum) || priceNum < 0 || priceNum > 100_000_000) {
          return { success: false, message: 'Monthly price must be a valid non-negative amount.' };
        }
        updated.subscriptionMonthlyPrice = Math.round(priceNum);
      }

      if (updates.subscriptionStartDate !== undefined) {
        const cleanStart = updates.subscriptionStartDate.trim().slice(0, 32);
        if (cleanStart) updated.subscriptionStartDate = cleanStart;
      }

      if (updates.subscriptionExpiresAt !== undefined) {
        const cleanExpiry = updates.subscriptionExpiresAt.trim().slice(0, 32);
        if (cleanExpiry) updated.subscriptionExpiresAt = cleanExpiry;
      }

      if (updates.recordExtension) {
        updated.subscriptionLastExtendedAt = new Date().toISOString();
        updated.subscriptionLastExtendedBy = (
          userProfile?.displayName ||
          userProfile?.email ||
          'Super Admin'
        ).slice(0, 150);
      }

      setInstitutions(prev => prev.map(i => (i.id === institutionId ? updated : i)));
      const synced = syncDocToFirestore(
        'institutions',
        updated.id,
        updated as unknown as Record<string, unknown>
      );
      const summary =
        updates.auditSummary ||
        `Updated subscription (${updated.currency || 'PKR'} ${(updated.subscriptionMonthlyPrice ?? 0).toLocaleString()}/mo, expires ${updated.subscriptionExpiresAt || 'N/A'}).`;
      logAudit('UPDATE', 'Super Admin', `Subscription: ${updated.name}`, summary, updated.id);
      if (synced) {
        addToast({
          type: 'success',
          title: updates.recordExtension ? 'Subscription Extended' : 'Subscription Updated',
          message: summary,
        });
      }
      return { success: true, message: summary };
    },
    [institutions, currentRole, userProfile, syncDocToFirestore, logAudit, addToast]
  );

  const saveDocumentTemplate = useCallback(
    (template: DocumentTemplate) => {
      const activeInstId = template.institutionId || currentInstitution?.id || currentInstitutionId;
      const now = new Date().toISOString();
      const normalized: DocumentTemplate = {
        ...template,
        id: template.id || `tpl-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        institutionId: activeInstId,
        createdAt: template.createdAt || now,
        updatedAt: now,
        updatedBy: userProfile?.displayName || userProfile?.email || currentRole,
      };

      setDocumentTemplates(prev => {
        const exists = prev.some(t => t.id === normalized.id);
        return exists
          ? prev.map(t => (t.id === normalized.id ? normalized : t))
          : [normalized, ...prev];
      });

      if (isFirebaseConfigured && activeInstId) {
        if (auth.currentUser) {
          const ref = doc(db, 'institutions', activeInstId, 'documentTemplates', normalized.id);
          void setDoc(ref, stripUndefinedDeep(normalized)).catch(err => {
            reportCloudSyncFailure(
              err,
              OperationType.WRITE,
              `institutions/${activeInstId}/documentTemplates/${normalized.id}`
            );
          });
        } else {
          notifyCloudSyncPaused();
        }
      }

      logAudit(
        'UPDATE',
        'Document Designer',
        normalized.name,
        `Saved ${normalized.category} template (${normalized.elements.length} elements).`,
        activeInstId
      );
      addToast({
        type: 'success',
        title: 'Template Saved',
        message: `"${normalized.name}" is saved and ready for printing.`,
      });
      return { success: true, template: normalized };
    },
    [
      currentInstitution?.id,
      currentInstitutionId,
      userProfile?.displayName,
      userProfile?.email,
      currentRole,
      reportCloudSyncFailure,
      notifyCloudSyncPaused,
      logAudit,
      addToast,
    ]
  );

  const deleteDocumentTemplate = useCallback(
    (templateId: string) => {
      const target = documentTemplates.find(t => t.id === templateId);
      if (!target) {
        return { success: false, message: 'Template not found.' };
      }
      if (!canMutateTenant(target.institutionId)) {
        return { success: false, message: 'Not authorized to delete this template.' };
      }
      setDocumentTemplates(prev => prev.filter(t => t.id !== templateId));

      if (isFirebaseConfigured && target.institutionId && auth.currentUser) {
        const ref = doc(db, 'institutions', target.institutionId, 'documentTemplates', templateId);
        void deleteDoc(ref).catch(err => {
          reportCloudSyncFailure(
            err,
            OperationType.DELETE,
            `institutions/${target.institutionId}/documentTemplates/${templateId}`
          );
        });
      }

      logAudit(
        'DELETE',
        'Document Designer',
        target.name,
        `Deleted ${target.category} document template.`,
        target.institutionId
      );
      addToast({
        type: 'info',
        title: 'Template Deleted',
        message: `"${target.name}" was removed.`,
      });
      return { success: true, message: 'Template deleted.' };
    },
    [documentTemplates, canMutateTenant, reportCloudSyncFailure, logAudit, addToast]
  );

  const duplicateDocumentTemplate = useCallback(
    (templateId: string) => {
      const source = documentTemplates.find(t => t.id === templateId);
      if (!source) {
        return { success: false };
      }
      const now = new Date().toISOString();
      const copy: DocumentTemplate = {
        ...JSON.parse(JSON.stringify(source)),
        id: `tpl-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        name: `${source.name} (Copy)`,
        isDefault: false,
        createdAt: now,
        updatedAt: now,
      };
      return saveDocumentTemplate(copy);
    },
    [documentTemplates, saveDocumentTemplate]
  );

  const saveSchoolHoliday = useCallback(
    (
      input: Omit<SchoolHolidayRecord, 'id' | 'institutionId' | 'createdAt' | 'updatedAt' | 'createdBy'> & {
        id?: string;
        institutionId?: string;
        createdAt?: string;
      }
    ) => {
      const activeInstId = input.institutionId || currentInstitution?.id || currentInstitutionId;
      const now = new Date().toISOString();
      const start = (input.startDate || getLocalISODate()).slice(0, 10);
      const rawEnd = (input.endDate || start).slice(0, 10);
      const normalizedEnd = rawEnd >= start ? rawEnd : start;
      const isEdit = Boolean(input.id && schoolHolidays.some(h => h.id === input.id));

      const normalized: SchoolHolidayRecord = {
        id:
          input.id ||
          `${input.kind === 'closure' ? 'cls' : 'hol'}-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        institutionId: activeInstId,
        kind: input.kind,
        title: input.title.trim(),
        category: input.category,
        startDate: start,
        endDate: normalizedEnd,
        notes: input.notes?.trim() || undefined,
        createdAt: input.createdAt || now,
        updatedAt: now,
        createdBy: userProfile?.displayName || userProfile?.email || currentRole,
      };

      setSeededHolidayCampuses(prev =>
        prev.includes(activeInstId) ? prev : [...prev, activeInstId]
      );

      setSchoolHolidays(prev => {
        const exists = prev.some(h => h.id === normalized.id);
        return exists
          ? prev.map(h => (h.id === normalized.id ? normalized : h))
          : [normalized, ...prev];
      });

      if (isFirebaseConfigured && activeInstId) {
        if (auth.currentUser) {
          const ref = doc(db, 'institutions', activeInstId, 'schoolHolidays', normalized.id);
          void setDoc(ref, stripUndefinedDeep(normalized)).catch(err => {
            reportCloudSyncFailure(
              err,
              OperationType.WRITE,
              `institutions/${activeInstId}/schoolHolidays/${normalized.id}`
            );
          });
        } else {
          notifyCloudSyncPaused();
        }
      }

      logAudit(
        isEdit ? 'UPDATE' : 'CREATE',
        'Holidays & Closures',
        normalized.title,
        `${isEdit ? 'Updated' : 'Recorded'} ${normalized.kind === 'closure' ? 'emergency closure' : 'official holiday'} (${normalized.category}) from ${normalized.startDate} to ${normalized.endDate}.`,
        activeInstId
      );
      addToast({
        type: 'success',
        title:
          normalized.kind === 'closure'
            ? isEdit
              ? 'Closure Updated'
              : 'Emergency Closure Recorded'
            : isEdit
              ? 'Holiday Updated'
              : 'Official Holiday Saved',
        message: `"${normalized.title}" (${normalized.startDate}${normalized.endDate !== normalized.startDate ? ` to ${normalized.endDate}` : ''}) is now active for working-day & attendance protection.`,
      });
      return { success: true, record: normalized };
    },
    [
      currentInstitution?.id,
      currentInstitutionId,
      schoolHolidays,
      userProfile?.displayName,
      userProfile?.email,
      currentRole,
      reportCloudSyncFailure,
      notifyCloudSyncPaused,
      logAudit,
      addToast,
    ]
  );

  const deleteSchoolHoliday = useCallback(
    (holidayId: string) => {
      const target = schoolHolidays.find(h => h.id === holidayId);
      if (!target) {
        return { success: false, message: 'Holiday or closure record not found.' };
      }
      if (!canMutateTenant(target.institutionId)) {
        return { success: false, message: 'Not authorized to delete this record.' };
      }
      setSchoolHolidays(prev => prev.filter(h => h.id !== holidayId));

      if (isFirebaseConfigured && target.institutionId && auth.currentUser) {
        const ref = doc(db, 'institutions', target.institutionId, 'schoolHolidays', holidayId);
        void deleteDoc(ref).catch(err => {
          reportCloudSyncFailure(
            err,
            OperationType.DELETE,
            `institutions/${target.institutionId}/schoolHolidays/${holidayId}`
          );
        });
      }

      logAudit(
        'DELETE',
        'Holidays & Closures',
        target.title,
        `Removed ${target.kind === 'closure' ? 'emergency closure' : 'official holiday'} (${target.startDate} to ${target.endDate}).`,
        target.institutionId
      );
      addToast({
        type: 'info',
        title: target.kind === 'closure' ? 'Closure Removed' : 'Holiday Removed',
        message: `"${target.title}" was deleted from the campus calendar.`,
      });
      return { success: true, message: 'Record deleted.' };
    },
    [schoolHolidays, canMutateTenant, reportCloudSyncFailure, logAudit, addToast]
  );

  const addStaff = useCallback((data: Omit<Staff, 'id'>) => {
    const activeInstId = data.institutionId || currentInstitution?.id || currentInstitutionId;
    const newStaff: Staff = {
      ...data,
      institutionId: activeInstId,
      id: `stf-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    };
    setStaff(prev => [...prev, newStaff]);
    const synced = syncDocToFirestore('staff', newStaff.id, newStaff as unknown as Record<string, unknown>);
    logAudit('CREATE', 'Staff Management', `${newStaff.fullName} (${newStaff.staffId})`, `Added new staff member to ${newStaff.department}.`);
    if (synced) {
      addToast({
        type: 'success',
        title: 'Staff Member Added',
        message: `${newStaff.fullName} (${newStaff.staffId}) added as ${newStaff.designation}.`,
      });
    }
    return newStaff;
  }, [currentInstitution?.id, currentInstitutionId, syncDocToFirestore, logAudit, addToast]);

  const updateStaff = useCallback((staffId: string, updates: Partial<Staff>) => {
    const existing = staff.find(s => s.id === staffId);
    if (!existing || !canMutateTenant(existing.institutionId)) return;
    const { institutionId: _lockedInst, ...safeUpdates } = updates;
    const updated = { ...existing, ...safeUpdates };
    setStaff(prev =>
      prev.map(s => (s.id === staffId ? updated : s))
    );
    syncDocToFirestore('staff', staffId, updated as unknown as Record<string, unknown>);
    logAudit('UPDATE', 'Staff Management', `Staff ID ${staffId}`, 'Updated staff profile details.');
    addToast({
      type: 'success',
      title: 'Staff Updated',
      message: 'Staff member information saved.',
    });
  }, [staff, canMutateTenant, syncDocToFirestore, logAudit, addToast]);

  const deleteStaff = useCallback((staffId: string) => {
    const isAuthorizedAdmin =
      currentRole === 'super_admin' ||
      currentRole === 'institution_admin' ||
      hasAdminBadge({ role: currentRole, authorities: userProfile?.authorities });
    if (!isAuthorizedAdmin) {
      addToast({ type: 'error', title: 'Access Denied', message: 'Only Campus Admins or Super Admins can delete staff members.' });
      return { success: false, message: 'Only Campus Admins or Super Admins can delete staff members.' };
    }

    const target = staff.find(s => s.id === staffId);
    if (!target || !canMutateTenant(target.institutionId)) {
      return { success: false, message: 'Staff member not found or outside active institution.' };
    }

    const matchesTarget = (refId?: string, refName?: string) =>
      Boolean(
        (refId && (refId === target.id || refId === target.staffId || (target.loginId && refId === target.loginId))) ||
        (refName && refName.trim().toLowerCase() === target.fullName.trim().toLowerCase())
      );

    const batchOps: Parameters<typeof commitFirestoreBatch>[0] = [
      { type: 'delete', collection: 'staff', id: target.id },
    ];

    let clearedClassesCount = 0;
    const nextClasses = classes.map(cls => {
      if (cls.institutionId !== target.institutionId) return cls;
      let changed = false;
      let nextClassTeacherId = cls.classTeacherId;
      let nextClassTeacherName = cls.classTeacherName;
      if (matchesTarget(cls.classTeacherId, cls.classTeacherName)) {
        nextClassTeacherId = '';
        nextClassTeacherName = 'Unassigned';
        changed = true;
      }
      const nextSections = cls.sections?.map(sec => {
        if (matchesTarget(sec.inChargeId, sec.inChargeName)) {
          changed = true;
          return { ...sec, inChargeId: '', inChargeName: 'Unassigned' };
        }
        return sec;
      });
      if (!changed) return cls;
      clearedClassesCount += 1;
      const updatedCls: ClassGroup = {
        ...cls,
        classTeacherId: nextClassTeacherId,
        classTeacherName: nextClassTeacherName,
        ...(nextSections ? { sections: nextSections } : {}),
      };
      batchOps.push({
        type: 'set',
        collection: 'classes',
        id: updatedCls.id,
        data: updatedCls as unknown as Record<string, unknown>,
      });
      return updatedCls;
    });

    let clearedSlotsCount = 0;
    const nextTimetable = timetable.map(slot => {
      if (slot.institutionId !== target.institutionId) return slot;
      if (!matchesTarget(slot.teacherId, slot.teacherName)) return slot;
      clearedSlotsCount += 1;
      const updatedSlot: TimetableSlot = {
        ...slot,
        teacherId: '',
        teacherName: 'Unassigned',
      };
      batchOps.push({
        type: 'set',
        collection: 'timetable',
        id: updatedSlot.id,
        data: updatedSlot as unknown as Record<string, unknown>,
      });
      return updatedSlot;
    });

    setStaff(prev => prev.filter(s => s.id !== target.id));
    if (clearedClassesCount > 0) setClasses(nextClasses);
    if (clearedSlotsCount > 0) setTimetable(nextTimetable);
    commitFirestoreBatch(batchOps);

    logAudit(
      'DELETE',
      'Staff Management',
      `${target.fullName} (${target.staffId})`,
      `Deleted staff record and cleared assignments across ${clearedClassesCount} class(es) and ${clearedSlotsCount} timetable slot(s).`
    );
    addToast({
      type: 'warning',
      title: 'Staff Member Deleted',
      message: `${target.fullName} (${target.staffId}) removed; cleared ${clearedClassesCount} class and ${clearedSlotsCount} timetable assignment(s).`,
    });

    return { success: true, message: `${target.fullName} deleted.` };
  }, [
    currentRole,
    userProfile?.authorities,
    staff,
    classes,
    timetable,
    canMutateTenant,
    commitFirestoreBatch,
    logAudit,
    addToast,
  ]);

  const addClass = useCallback((data: Omit<ClassGroup, 'id'>) => {
    const activeInstId = data.institutionId || currentInstitution?.id || currentInstitutionId;
    const defaultStream = getDefaultSectionStream(data.name);
    const rawSections: ClassSection[] =
      data.sections && data.sections.length > 0
        ? data.sections
        : [
            {
              id: `sec-${Date.now()}-${Math.random().toString(36).substring(2, 6)}-a`,
              name: 'Section A',
              room: data.room || 'Room 101',
              capacity: Number(data.capacity) || 40,
              inChargeId: data.classTeacherId || undefined,
              inChargeName: data.classTeacherName || undefined,
              curriculumStream: defaultStream,
            },
          ];

    const defaultSections: ClassSection[] = rawSections.map(sec => {
      const stream = sec.curriculumStream || defaultStream;
      const books = getSectionStreamMeta(
        data.name,
        stream,
        undefined,
        sec.subjects ?? sec.customSubjects
      ).books;
      return {
        ...sec,
        curriculumStream: stream,
        subjects: books,
        customSubjects: books,
      };
    });

    const newClass: ClassGroup = {
      ...data,
      institutionId: activeInstId,
      id: 'cls-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900),
      sections: defaultSections,
    };
    setClasses(prev => [...prev, newClass]);

    const batchOps: Parameters<typeof commitFirestoreBatch>[0] = [
      {
        type: 'set',
        collection: 'classes',
        id: newClass.id,
        data: newClass as unknown as Record<string, unknown>,
      },
    ];

    // If a teacher is assigned as Class In-Charge upon creation, sync their staff record
    if (newClass.classTeacherId) {
      const nextStaff = staff.map(s => {
        if (s.id === newClass.classTeacherId && s.institutionId === activeInstId) {
          const nextAssigned = Array.from(new Set([...(s.assignedClasses || []), newClass.name]));
          const nextInCharge = Array.from(new Set([...(s.inChargeClassNames || []), newClass.name]));
          const updatedStaff = { ...s, assignedClasses: nextAssigned, inChargeClassNames: nextInCharge };
          batchOps.push({
            type: 'set',
            collection: 'staff',
            id: updatedStaff.id,
            data: updatedStaff as unknown as Record<string, unknown>,
          });
          return updatedStaff;
        }
        return s;
      });
      setStaff(nextStaff);
    }

    commitFirestoreBatch(batchOps);

    logAudit(
      'CREATE',
      'Classes & Sections',
      `Class ${newClass.name}`,
      `Created class ${newClass.name} (${newClass.program}) with ${defaultSections.length} section(s). In-Charge: ${newClass.classTeacherName || 'Unassigned'}.`
    );
    addToast({
      type: 'success',
      title: 'Class Created',
      message: `${newClass.name} has been added${newClass.classTeacherName && newClass.classTeacherName !== 'Unassigned' ? ` with ${newClass.classTeacherName} as Class In-Charge` : ''}.`,
    });
    return newClass;
  }, [staff, currentInstitution?.id, currentInstitutionId, commitFirestoreBatch, logAudit, addToast]);

  const updateClass = useCallback((classId: string, updates: Partial<ClassGroup>) => {
    const existing = classes.find(c => c.id === classId);
    if (!existing || !canMutateTenant(existing.institutionId)) return;
    const { institutionId: _lockedInst, ...safeUpdates } = updates;
    const updatedClass = { ...existing, ...safeUpdates };
    setClasses(prev =>
      prev.map(c => (c.id === classId ? updatedClass : c))
    );

    const batchOps: Parameters<typeof commitFirestoreBatch>[0] = [
      {
        type: 'set',
        collection: 'classes',
        id: classId,
        data: updatedClass as unknown as Record<string, unknown>,
      },
    ];

    if (updates.name && updates.name !== existing.name) {
      const oldName = existing.name;
      const newName = updates.name;
      const instId = existing.institutionId;

      const nextStudents = students.map(s => {
        if (s.institutionId === instId && (s.classId === classId || s.className === oldName)) {
          const nextStu = { ...s, className: newName };
          batchOps.push({ type: 'set', collection: 'students', id: nextStu.id, data: nextStu as unknown as Record<string, unknown> });
          return nextStu;
        }
        return s;
      });
      setStudents(nextStudents);

      const nextTimetable = timetable.map(t => {
        if (t.institutionId === instId && (t.classId === classId || t.className === oldName)) {
          const nextSlot = { ...t, className: newName };
          batchOps.push({ type: 'set', collection: 'timetable', id: nextSlot.id, data: nextSlot as unknown as Record<string, unknown> });
          return nextSlot;
        }
        return t;
      });
      setTimetable(nextTimetable);

      const nextExams = exams.map(e => {
        if (e.institutionId === instId && (e.classId === classId || e.className === oldName)) {
          const nextEx = { ...e, className: newName };
          batchOps.push({ type: 'set', collection: 'exams', id: nextEx.id, data: nextEx as unknown as Record<string, unknown> });
          return nextEx;
        }
        return e;
      });
      setExams(nextExams);

      const nextInvoices = feeInvoices.map(inv => {
        if (inv.institutionId === instId && inv.className === oldName) {
          const nextInv = { ...inv, className: newName };
          batchOps.push({ type: 'set', collection: 'feeInvoices', id: nextInv.id, data: nextInv as unknown as Record<string, unknown> });
          return nextInv;
        }
        return inv;
      });
      setFeeInvoices(nextInvoices);

      const nextStructures = classFeeStructures.map(cs => {
        if (cs.institutionId === instId && (cs.classId === classId || cs.className === oldName)) {
          const nextCs = { ...cs, className: newName };
          batchOps.push({ type: 'set', collection: 'classFeeStructures', id: nextCs.id, data: nextCs as unknown as Record<string, unknown> });
          return nextCs;
        }
        return cs;
      });
      setClassFeeStructures(nextStructures);

      const nextStaff = staff.map(st => {
        if (st.institutionId !== instId) return st;
        const hadOld =
          (st.assignedClasses || []).includes(oldName) ||
          (st.inChargeClassNames || []).includes(oldName);
        if (!hadOld) return st;
        const nextSt = {
          ...st,
          assignedClasses: (st.assignedClasses || []).map(cn => (cn === oldName ? newName : cn)),
          inChargeClassNames: (st.inChargeClassNames || []).map(cn => (cn === oldName ? newName : cn)),
        };
        batchOps.push({ type: 'set', collection: 'staff', id: nextSt.id, data: nextSt as unknown as Record<string, unknown> });
        return nextSt;
      });
      setStaff(nextStaff);
    }

    commitFirestoreBatch(batchOps);

    logAudit('UPDATE', 'Classes & Sections', `Class ${updates.name || existing.name}`, 'Updated academic class configuration.');
    addToast({
      type: 'success',
      title: 'Class Updated',
      message: `${updates.name || existing.name} details have been saved.`,
    });
  }, [classes, students, timetable, exams, feeInvoices, classFeeStructures, staff, canMutateTenant, commitFirestoreBatch, logAudit, addToast]);

  const deleteClass = useCallback((classId: string) => {
    const target = classes.find(c => c.id === classId);
    if (!target || !canMutateTenant(target.institutionId)) return;

    const removedTimetableSlots = timetable.filter(
      t => t.institutionId === target.institutionId && (t.classId === classId || t.className === target.name)
    );
    const removedFeeStructures = classFeeStructures.filter(
      cs => cs.institutionId === target.institutionId && (cs.classId === classId || cs.className === target.name)
    );

    const previousAffectedStaff: Staff[] = [];
    const updatedStaffList = staff.map(s => {
      if (s.institutionId !== target.institutionId) return s;
      const hasClass =
        (s.assignedClasses || []).includes(target.name) ||
        (s.inChargeClassNames || []).includes(target.name);
      if (!hasClass) return s;
      previousAffectedStaff.push(s);
      return {
        ...s,
        assignedClasses: (s.assignedClasses || []).filter(n => n !== target.name),
        inChargeClassNames: (s.inChargeClassNames || []).filter(n => n !== target.name),
      };
    });

    const batchOps: Parameters<typeof commitFirestoreBatch>[0] = [
      { type: 'delete', collection: 'classes', id: classId },
      ...removedTimetableSlots.map(s => ({ type: 'delete' as const, collection: 'timetable', id: s.id })),
      ...removedFeeStructures.map(cs => ({ type: 'delete' as const, collection: 'classFeeStructures', id: cs.id })),
      ...updatedStaffList
        .filter(st => previousAffectedStaff.some(prev => prev.id === st.id))
        .map(st => ({ type: 'set' as const, collection: 'staff', id: st.id, data: st as unknown as Record<string, unknown> })),
    ];

    setClasses(prev => prev.filter(c => c.id !== classId));
    if (removedTimetableSlots.length > 0) {
      const removedSlotIds = new Set(removedTimetableSlots.map(s => s.id));
      setTimetable(prev => prev.filter(t => !removedSlotIds.has(t.id)));
    }
    if (removedFeeStructures.length > 0) {
      const removedStructIds = new Set(removedFeeStructures.map(s => s.id));
      setClassFeeStructures(prev => prev.filter(cs => !removedStructIds.has(cs.id)));
    }
    if (previousAffectedStaff.length > 0) {
      setStaff(updatedStaffList);
    }

    commitFirestoreBatch(batchOps);

    logAudit('DELETE', 'Classes & Sections', `Class ${target.name}`, `Removed class ${target.name} and ${removedTimetableSlots.length} orphaned timetable slot(s).`);
    addToast({
      type: 'info',
      title: 'Class Removed',
      message: `${target.name} has been removed.`,
      undoLabel: 'Undo Delete',
      undoAction: () => {
        setClasses(prev => (prev.some(c => c.id === target.id) ? prev : [...prev, target]));
        if (removedTimetableSlots.length > 0) {
          setTimetable(prev => [...prev, ...removedTimetableSlots]);
        }
        if (removedFeeStructures.length > 0) {
          setClassFeeStructures(prev => [...prev, ...removedFeeStructures]);
        }
        if (previousAffectedStaff.length > 0) {
          const prevMap = new Map(previousAffectedStaff.map(st => [st.id, st]));
          setStaff(prev => prev.map(st => prevMap.get(st.id) || st));
        }
        const restoreOps: Parameters<typeof commitFirestoreBatch>[0] = [
          { type: 'set', collection: 'classes', id: target.id, data: target as unknown as Record<string, unknown> },
          ...removedTimetableSlots.map(s => ({ type: 'set' as const, collection: 'timetable', id: s.id, data: s as unknown as Record<string, unknown> })),
          ...removedFeeStructures.map(cs => ({ type: 'set' as const, collection: 'classFeeStructures', id: cs.id, data: cs as unknown as Record<string, unknown> })),
          ...previousAffectedStaff.map(st => ({ type: 'set' as const, collection: 'staff', id: st.id, data: st as unknown as Record<string, unknown> })),
        ];
        commitFirestoreBatch(restoreOps);
        addToast({ type: 'success', title: 'Class Restored', message: `${target.name} was restored.` });
      },
    });
  }, [classes, timetable, classFeeStructures, staff, canMutateTenant, commitFirestoreBatch, logAudit, addToast]);

  const addSection = useCallback((classId: string, sectionData: Omit<ClassSection, 'id'>) => {
    const targetClass = classes.find(c => c.id === classId);
    const defaultStream = getDefaultSectionStream(targetClass?.name);
    const stream = sectionData.curriculumStream || defaultStream;
    const resolvedBooks = getSectionStreamMeta(
      targetClass?.name,
      stream,
      undefined,
      sectionData.subjects ?? sectionData.customSubjects
    ).books;

    const newSec: ClassSection = {
      ...sectionData,
      id: 'sec-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900),
      curriculumStream: stream,
      subjects: resolvedBooks,
      customSubjects: resolvedBooks,
    };
    if (!targetClass || !canMutateTenant(targetClass.institutionId)) {
      return newSec;
    }
    const currentSecs =
      targetClass.sections && targetClass.sections.length > 0
        ? targetClass.sections
        : [
            {
              id: 'sec-default-' + targetClass.id,
              name: 'Section A',
              room: targetClass.room || 'Room 101',
              capacity: targetClass.capacity || 40,
              curriculumStream: defaultStream,
              subjects: getSectionStreamMeta(targetClass.name, defaultStream).books,
              customSubjects: getSectionStreamMeta(targetClass.name, defaultStream).books,
            },
          ];
    const nextClass: ClassGroup = {
      ...targetClass,
      sections: [...currentSecs, newSec],
    };
    setClasses(prev => prev.map(c => (c.id === classId ? nextClass : c)));
    syncDocToFirestore('classes', nextClass.id, nextClass as unknown as Record<string, unknown>);
    logAudit(
      'CREATE',
      'Classes & Sections',
      `${targetClass.name} • ${newSec.name}`,
      `Added ${newSec.name} (${newSec.room}, capacity ${newSec.capacity}) to ${targetClass.name}.`
    );
    addToast({
      type: 'success',
      title: 'Section Added',
      message: `${newSec.name} (${newSec.room}) added to ${targetClass.name}.`,
    });
    return newSec;
  }, [classes, canMutateTenant, syncDocToFirestore, logAudit, addToast]);

  const updateSection = useCallback((
    classId: string,
    sectionId: string,
    updates: Partial<ClassSection>,
    options?: { silent?: boolean }
  ) => {
    const targetClass = classes.find(c => c.id === classId);
    if (!targetClass || !canMutateTenant(targetClass.institutionId)) return;
    const oldSec = targetClass.sections?.find(s => s.id === sectionId);

    const hasSubjectOrStreamUpdate =
      'subjects' in updates || 'customSubjects' in updates || 'curriculumStream' in updates;

    let syncedUpdates: Partial<ClassSection> = { ...updates };
    let resolvedMetaForSync: ReturnType<typeof getSectionStreamMeta> | null = null;

    if (targetClass && hasSubjectOrStreamUpdate) {
      const nextStream =
        updates.curriculumStream ??
        oldSec?.curriculumStream ??
        getDefaultSectionStream(targetClass.name);
      const nextCustomSubjects =
        'subjects' in updates
          ? updates.subjects
          : 'customSubjects' in updates
            ? updates.customSubjects
            : oldSec?.subjects ?? oldSec?.customSubjects;
      resolvedMetaForSync = getSectionStreamMeta(
        targetClass.name,
        nextStream,
        undefined,
        nextCustomSubjects
      );
      syncedUpdates = {
        ...updates,
        curriculumStream: resolvedMetaForSync.stream,
        subjects: [...resolvedMetaForSync.books],
        customSubjects: [...resolvedMetaForSync.books],
      };
    }

    const currentSecs =
      targetClass.sections && targetClass.sections.length > 0
        ? targetClass.sections
        : [
            {
              id: sectionId,
              name: 'Section A',
              room: targetClass.room || 'Room 101',
              capacity: targetClass.capacity || 40,
            },
          ];
    const nextSecs = currentSecs.map(sec =>
      sec.id === sectionId ? { ...sec, ...syncedUpdates } : sec
    );
    const nextClass: ClassGroup = {
      ...targetClass,
      sections: nextSecs,
      room: nextSecs[0]?.room || targetClass.room,
      capacity: nextSecs[0]?.capacity || targetClass.capacity,
    };

    const batchOps: Parameters<typeof commitFirestoreBatch>[0] = [
      {
        type: 'set',
        collection: 'classes',
        id: nextClass.id,
        data: nextClass as unknown as Record<string, unknown>,
      },
    ];

    setClasses(prev => prev.map(c => (c.id === classId ? nextClass : c)));

    // Sync any full-term / bundle exams for this section if subjects, customSubjects, or curriculumStream changed
    if (resolvedMetaForSync) {
      const secName = updates.name || oldSec?.name || 'Section A';
      const targetSecCode = secName.replace(/^section\s+/i, '').trim().toUpperCase() || 'A';

      const nextExams = exams.map(ex => {
        if (ex.institutionId !== targetClass.institutionId) return ex;
        const exClassClean = (ex.className || '').replace(/\s*-\s*sec(?:tion)?\s+[a-z0-9]+$/i, '').trim().toLowerCase();
        const exSecCode = (ex.section || 'A').replace(/^section\s+/i, '').trim().toUpperCase() || 'A';
        const isSameSection =
          (ex.classId === classId || exClassClean === targetClass.name.toLowerCase()) &&
          exSecCode === targetSecCode;
        const isBundleExam =
          ex.examScope === 'class_bundle' ||
          ex.examScope === 'bulk_all_classes' ||
          /^all subjects/i.test(ex.subject || '') ||
          (Array.isArray(ex.subjects) && ex.subjects.length > 1);

        if (isSameSection && isBundleExam) {
          const nextEx: Exam = {
            ...ex,
            curriculumStream: resolvedMetaForSync!.stream,
            subject: `All Subjects (${resolvedMetaForSync!.books.length} Books)`,
            subjects: [...resolvedMetaForSync!.books],
          };
          batchOps.push({ type: 'set', collection: 'exams', id: nextEx.id, data: nextEx as unknown as Record<string, unknown> });
          return nextEx;
        }
        return ex;
      });
      setExams(nextExams);
    }

    let nextStudentsState = students;
    let studentsMutated = false;

    if (oldSec && updates.name && updates.name !== oldSec.name) {
      const normalizeSec = (val: string) => val.replace(/^section\s+/i, '').trim().toLowerCase();
      const oldClean = normalizeSec(oldSec.name);
      const newClean = updates.name.replace(/^section\s+/i, '').trim();
      nextStudentsState = nextStudentsState.map(s => {
        if (
          s.institutionId === targetClass.institutionId &&
          (s.classId === classId || s.className === targetClass.name) &&
          normalizeSec(s.section) === oldClean
        ) {
          studentsMutated = true;
          const nextStu = { ...s, section: newClean };
          batchOps.push({ type: 'set', collection: 'students', id: nextStu.id, data: nextStu as unknown as Record<string, unknown> });
          return nextStu;
        }
        return s;
      });
    }

    if ('inChargeId' in updates || 'inChargeName' in updates) {
      const secDisplayName = updates.name || oldSec?.name || 'Section A';
      const label = `${targetClass.name} (${secDisplayName})`;
      const prevTeacherId = oldSec?.inChargeId;
      const nextTeacherId = updates.inChargeId;
      const normalizeSec = (val: string) => (val || '').replace(/^section\s+/i, '').trim().toLowerCase();
      const targetSecClean = normalizeSec(secDisplayName);
      const resolvedTeacherName =
        updates.inChargeName &&
        updates.inChargeName.trim() &&
        updates.inChargeName.trim().toLowerCase() !== 'unassigned'
          ? updates.inChargeName.trim()
          : 'Not assigned yet';

      nextStudentsState = nextStudentsState.map(s => {
        if (
          s.institutionId === targetClass.institutionId &&
          (s.classId === classId || s.className === targetClass.name) &&
          normalizeSec(s.section) === targetSecClean
        ) {
          studentsMutated = true;
          const nextStu = { ...s, classTeacherName: resolvedTeacherName };
          batchOps.push({ type: 'set', collection: 'students', id: nextStu.id, data: nextStu as unknown as Record<string, unknown> });
          return nextStu;
        }
        return s;
      });

      const nextStaff = staff.map(st => {
        if (st.institutionId !== targetClass.institutionId) return st;
        const prevList = st.inChargeClassNames || [];
        let list = prevList.filter(item => item !== label);
        if (nextTeacherId && st.id === nextTeacherId) {
          list = Array.from(new Set([...list, label, targetClass.name]));
        } else if (prevTeacherId && st.id === prevTeacherId) {
          const otherSectionsInCharge = (targetClass.sections || []).some(
            s => s.id !== sectionId && s.inChargeId === st.id
          );
          if (!otherSectionsInCharge) {
            list = list.filter(item => item !== targetClass.name);
          }
        }
        if (JSON.stringify(list) !== JSON.stringify(prevList)) {
          const nextSt = { ...st, inChargeClassNames: list };
          batchOps.push({ type: 'set', collection: 'staff', id: nextSt.id, data: nextSt as unknown as Record<string, unknown> });
          return nextSt;
        }
        return st;
      });
      setStaff(nextStaff);
    }

    if (studentsMutated) {
      setStudents(nextStudentsState);
    }

    commitFirestoreBatch(batchOps);

    if (!options?.silent) {
      logAudit(
        'UPDATE',
        'Classes & Sections',
        `${targetClass.name} • ${updates.name || oldSec?.name || 'Section'}`,
        `Updated section configuration (capacity ${updates.capacity ?? oldSec?.capacity ?? 40}, In-Charge: ${updates.inChargeName || oldSec?.inChargeName || 'Unassigned'}).`
      );
      addToast({
        type: 'success',
        title: 'Section Updated',
        message: `Section details saved for ${targetClass.name}.`,
      });
    }
  }, [classes, exams, students, staff, canMutateTenant, commitFirestoreBatch, logAudit, addToast]);

  const deleteSection = useCallback((classId: string, sectionId: string) => {
    const targetClass = classes.find(c => c.id === classId);
    if (!targetClass || !canMutateTenant(targetClass.institutionId)) return;
    const targetSec = targetClass.sections?.find(s => s.id === sectionId);
    const nextClass: ClassGroup = {
      ...targetClass,
      sections: (targetClass.sections || []).filter(sec => sec.id !== sectionId),
    };
    setClasses(prev => prev.map(c => (c.id === classId ? nextClass : c)));
    syncDocToFirestore('classes', nextClass.id, nextClass as unknown as Record<string, unknown>);
    logAudit(
      'DELETE',
      'Classes & Sections',
      `${targetClass.name} • ${targetSec?.name || 'Section'}`,
      `Deleted section ${targetSec?.name || sectionId} from ${targetClass.name}.`
    );
    addToast({
      type: 'info',
      title: 'Section Deleted',
      message: `${targetSec?.name || 'Section'} removed from ${targetClass.name}.`,
    });
  }, [classes, canMutateTenant, syncDocToFirestore, logAudit, addToast]);

  const assignClassInCharge = useCallback((classId: string, teacherId: string) => {
    const targetClass = classes.find(c => c.id === classId);
    if (!targetClass || !canMutateTenant(targetClass.institutionId)) return;

    const teacher = staff.find(
      s => s.id === teacherId && s.institutionId === targetClass.institutionId
    );
    const teacherName = teacher ? teacher.fullName : 'Unassigned';

    const nextClass: ClassGroup = {
      ...targetClass,
      classTeacherId: teacher ? teacher.id : '',
      classTeacherName: teacherName,
    };

    const batchOps: Parameters<typeof commitFirestoreBatch>[0] = [
      {
        type: 'set',
        collection: 'classes',
        id: nextClass.id,
        data: nextClass as unknown as Record<string, unknown>,
      },
    ];

    setClasses(prev => prev.map(c => (c.id === classId ? nextClass : c)));

    // Update staff records in the same institution only
    const nextStaff = staff.map(s => {
      if (s.institutionId !== targetClass.institutionId) return s;
      const prevInCharge = s.inChargeClassNames || [];
      const currentInCharge = prevInCharge.filter(n => n !== targetClass.name);
      if (s.id === teacherId) {
        const nextAssigned = Array.from(new Set([...(s.assignedClasses || []), targetClass.name]));
        const nextSt = {
          ...s,
          assignedClasses: nextAssigned,
          inChargeClassNames: [...currentInCharge, targetClass.name],
        };
        batchOps.push({ type: 'set', collection: 'staff', id: nextSt.id, data: nextSt as unknown as Record<string, unknown> });
        return nextSt;
      }
      if (prevInCharge.includes(targetClass.name)) {
        const nextSt = {
          ...s,
          inChargeClassNames: currentInCharge,
        };
        batchOps.push({ type: 'set', collection: 'staff', id: nextSt.id, data: nextSt as unknown as Record<string, unknown> });
        return nextSt;
      }
      return s;
    });
    setStaff(nextStaff);

    // Update students in that class within the same institution only
    const nextStudents = students.map(stu => {
      if (
        stu.institutionId === targetClass.institutionId &&
        (stu.classId === classId || stu.className === targetClass.name)
      ) {
        const nextStu = { ...stu, classTeacherName: teacherName };
        batchOps.push({ type: 'set', collection: 'students', id: nextStu.id, data: nextStu as unknown as Record<string, unknown> });
        return nextStu;
      }
      return stu;
    });
    setStudents(nextStudents);

    commitFirestoreBatch(batchOps);

    logAudit(
      'UPDATE',
      'Classes & In-Charge',
      `Class ${targetClass.name}`,
      teacher
        ? `Assigned ${teacher.fullName} (${teacher.staffId}) as Class In-Charge of ${targetClass.name}.`
        : `Cleared Class In-Charge assignment for ${targetClass.name}.`
    );

    addToast({
      type: 'success',
      title: 'Class In-Charge Assigned',
      message: teacher
        ? `${teacher.fullName} is now the Class In-Charge of ${targetClass.name}.`
        : `Class In-Charge cleared for ${targetClass.name}.`,
    });
  }, [classes, staff, students, canMutateTenant, commitFirestoreBatch, logAudit, addToast]);

  const createNotice = useCallback((data: Omit<Notice, 'id' | 'publishedDate'>) => {
    const activeInstId = data.institutionId || currentInstitution?.id || currentInstitutionId;
    const newNotice: Notice = {
      ...data,
      institutionId: activeInstId,
      id: `ntc-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      publishedDate: getLocalISODate(),
    };
    setNotices(prev => [newNotice, ...prev]);
    syncDocToFirestore('notices', newNotice.id, newNotice as unknown as Record<string, unknown>);
    logAudit('CREATE', 'Announcements', newNotice.title, `Published announcement for ${newNotice.targetAudience}.`);
    addToast({
      type: 'success',
      title: 'Announcement Published',
      message: `"${newNotice.title}" is now visible to ${newNotice.targetAudience}.`,
    });
  }, [currentInstitution?.id, currentInstitutionId, syncDocToFirestore, logAudit, addToast]);

  const deleteNotice = useCallback((id: string) => {
    const target = notices.find(n => n.id === id);
    if (!target || !canMutateTenant(target.institutionId)) return;
    setNotices(prev => prev.filter(n => n.id !== id));
    deleteDocFromFirestore('notices', id);
    logAudit('DELETE', 'Announcements', target.title, 'Removed announcement.');
    addToast({
      type: 'info',
      title: 'Notice Deleted',
      message: 'Announcement removed from notice board.',
    });
  }, [notices, canMutateTenant, deleteDocFromFirestore, logAudit, addToast]);

  const createExam = useCallback((data: Omit<Exam, 'id'>) => {
    const activeInstId = currentInstitution?.id || currentInstitutionId;
    const newExam: Exam = {
      ...data,
      institutionId: data.institutionId || activeInstId,
      id: 'ex-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900),
    };
    setExams(prev => [newExam, ...prev]);
    syncDocToFirestore('exams', newExam.id, newExam as unknown as Record<string, unknown>);
    logAudit('CREATE', 'Exams & Marks', newExam.name, `Scheduled new ${newExam.type} for ${newExam.className} on ${newExam.examDate}.`);
    addToast({
      type: 'success',
      title: 'Examination Scheduled',
      message: `${newExam.name} scheduled for ${newExam.className}.`,
    });
  }, [currentInstitution?.id, currentInstitutionId, syncDocToFirestore, logAudit, addToast]);

  const createBulkExams = useCallback((examsData: Omit<Exam, 'id'>[]) => {
    const activeInstId = currentInstitution?.id || currentInstitutionId;
    const timestamp = Date.now();
    const createdExams: Exam[] = examsData.map((data, idx) => ({
      ...data,
      institutionId: data.institutionId || activeInstId,
      id: `ex-bulk-${timestamp}-${idx}`,
    }));
    if (createdExams.length === 0) return [];
    setExams(prev => [...createdExams, ...prev]);
    createdExams.forEach(ex =>
      syncDocToFirestore('exams', ex.id, ex as unknown as Record<string, unknown>)
    );
    logAudit(
      'CREATE',
      'Exams & Marks',
      `${createdExams[0].name} (Bulk • ${createdExams.length} Class Sections)`,
      `Scheduled bulk all-subjects term examination across ${createdExams.length} class section(s) on ${createdExams[0].examDate}.`
    );
    addToast({
      type: 'success',
      title: 'All Classes Bulk Exam Scheduled',
      message: `Generated ${createdExams.length} multi-subject examination(s) across all active class sections.`,
    });
    return createdExams;
  }, [currentInstitution?.id, currentInstitutionId, syncDocToFirestore, logAudit, addToast]);

  // STRICT MULTI-TENANT DATA ISOLATION:
  // Every institution ONLY sees its own classes, students, staff, timetable, attendance, fees, exams, and notices.
  const activeInstId = currentInstitution?.id || currentInstitutionId;

  const scopedStudents = useMemo(
    () => (activeInstId ? students.filter(s => s.institutionId === activeInstId) : []),
    [students, activeInstId]
  );

  const scopedStaff = useMemo(
    () => (activeInstId ? staff.filter(st => st.institutionId === activeInstId) : []),
    [staff, activeInstId]
  );

  const scopedClasses = useMemo(
    () => (activeInstId ? classes.filter(c => c.institutionId === activeInstId) : []),
    [classes, activeInstId]
  );

  const scopedTimetable = useMemo(
    () => (activeInstId ? timetable.filter(t => t.institutionId === activeInstId) : []),
    [timetable, activeInstId]
  );

  const scopedAttendance = useMemo(
    () => (activeInstId ? attendance.filter(a => a.institutionId === activeInstId) : []),
    [attendance, activeInstId]
  );

  const scopedClassFeeStructures = useMemo(
    () => (activeInstId ? classFeeStructures.filter(cs => cs.institutionId === activeInstId) : []),
    [classFeeStructures, activeInstId]
  );

  const scopedFeeInvoices = useMemo(() => {
    if (!activeInstId) return [];
    const expectedStartMonthKey = `${sessionStartYear}-${String(sessionStartMonth).padStart(2, '0')}`;
    return feeInvoices
      .filter(inv => inv.institutionId === activeInstId)
      .map(inv => {
        const mode: FeeBillingMode = inv.billingMode || 'monthly';
        const defaultMonthly =
          inv.baseMonthlyAmount && inv.baseMonthlyAmount > 0
            ? inv.baseMonthlyAmount
            : inv.monthlyAmount && inv.monthlyAmount > 0
              ? inv.monthlyAmount
              : inv.netAmount >= 12000
                ? Math.round(inv.netAmount / 12)
                : inv.netAmount;
        const hasMatchingSessionBreakdown =
          inv.monthlyBreakdown &&
          inv.monthlyBreakdown.length === 12 &&
          inv.monthlyBreakdown[0]?.monthKey === expectedStartMonthKey;
        const breakdown = hasMatchingSessionBreakdown
          ? inv.monthlyBreakdown!
          : generateMonthlyFeeBreakdown(
              defaultMonthly,
              inv.dueDate || `${getCurrentMonthKey()}-10`,
              inv.monthlyBreakdown,
              undefined,
              undefined,
              { sessionStartYear, sessionStartMonth }
            );
        return {
          ...inv,
          billingMode: mode,
          baseMonthlyAmount: inv.baseMonthlyAmount || defaultMonthly,
          monthlyAmount: inv.monthlyAmount || defaultMonthly,
          monthlyBreakdown: breakdown,
        };
      });
  }, [feeInvoices, activeInstId, sessionStartYear, sessionStartMonth]);

  const scopedFeePayments = useMemo(() => {
    if (!activeInstId) return [];
    const instInvoiceIds = new Set(scopedFeeInvoices.map(i => i.id));
    const instStudentIds = new Set(scopedStudents.map(s => s.id));
    return feePayments.filter(
      p => instInvoiceIds.has(p.invoiceId) || instStudentIds.has(p.studentId)
    );
  }, [feePayments, scopedFeeInvoices, scopedStudents, activeInstId]);

  const scopedExams = useMemo(() => {
    if (!activeInstId) return [];
    return exams
      .filter(e => e.institutionId === activeInstId)
      .map(ex => {
        const isMultiBook =
          ex.examScope === 'class_bundle' ||
          ex.examScope === 'bulk_all_classes' ||
          /^all subjects/i.test((ex.subject || '').trim()) ||
          (Array.isArray(ex.subjects) && ex.subjects.length > 1);
        if (!isMultiBook) return ex;
        const syncedBooks = resolveExamBooksFromSectionState(ex, scopedClasses);
        return {
          ...ex,
          subject: `All Subjects (${syncedBooks.length} Books)`,
          subjects: syncedBooks,
        };
      });
  }, [exams, activeInstId, scopedClasses]);

  const scopedExamScores = useMemo(() => {
    if (!activeInstId) return [];
    const instExamIds = new Set(scopedExams.map(e => e.id));
    const instStudentIds = new Set(scopedStudents.map(s => s.id));
    return examScores.filter(
      sc => instExamIds.has(sc.examId) || instStudentIds.has(sc.studentId)
    );
  }, [examScores, scopedExams, scopedStudents, activeInstId]);

  const scopedNotices = useMemo(
    () => (activeInstId ? notices.filter(n => n.institutionId === activeInstId) : []),
    [notices, activeInstId]
  );

  const scopedAuditLogs = useMemo(
    () =>
      currentRole === 'super_admin'
        ? auditLogs
        : activeInstId
          ? auditLogs.filter(l => l.institutionId === activeInstId)
          : [],
    [auditLogs, currentRole, activeInstId]
  );

  const scopedDocumentTemplates = useMemo(
    () => (activeInstId ? documentTemplates.filter(t => t.institutionId === activeInstId) : []),
    [documentTemplates, activeInstId]
  );

  const scopedSchoolHolidays = useMemo(
    () => (activeInstId ? schoolHolidays.filter(h => h.institutionId === activeInstId) : []),
    [schoolHolidays, activeInstId]
  );

  const enrichedInstitutions = useMemo(
    () =>
      institutions.map(inst => ({
        ...inst,
        totalStudents: students.filter(s => s.institutionId === inst.id).length,
        totalStaff: staff.filter(st => st.institutionId === inst.id).length,
      })),
    [institutions, students, staff]
  );

  const contextValue = useMemo<EMSContextType>(
    () => ({
      isDarkMode,
      toggleDarkMode,

      currentRole,
      setCurrentRole,
      currentInstitution,
      institutions: enrichedInstitutions,
      setCurrentInstitutionId,
      activeAcademicYear,
      activeTerm,

      gradingPreset,
      setGradingPreset: handleSetGradingPreset,
      customBoundaries,
      setCustomBoundaries,

      students: scopedStudents,
      staff: scopedStaff,
      classes: scopedClasses,
      timetable: scopedTimetable,
      attendance: scopedAttendance,
      feeInvoices: scopedFeeInvoices,
      feePayments: scopedFeePayments,
      classFeeStructures: scopedClassFeeStructures,
      selectedFeeMonth,
      setSelectedFeeMonth,
      sessionStartMonth,
      setSessionStartMonth,
      sessionStartYear,
      setSessionStartYear,
      exams: scopedExams,
      examScores: scopedExamScores,
      notices: scopedNotices,
      auditLogs: scopedAuditLogs,
      documentTemplates: scopedDocumentTemplates,
      schoolHolidays: scopedSchoolHolidays,

      enrollStudent,
      updateStudent,
      archiveStudent,
      deleteStudent,
      saveAttendanceRoster,
      recordPayment,
      applyStudentFeeWaiverOrDiscount,
      addCustomFine,
      removeCustomFine,
      recordExamMarks,
      deleteExamScore,
      deleteExam,
      addTimetableSlot,
      deleteTimetableSlot,
      splitInvoiceInstallments,
      setInvoiceBillingMode,
      saveClassFeeStructure,
      updateFeeDueDate,
      toggleAutoLateFine,
      autoLateFineEnabled,
      lateFineRate,

      createInstitution,
      updateInstitutionProfile,
      updateInstitutionSubscription,
      deleteInstitution,
      toggleInstitutionStatus,

      saveDocumentTemplate,
      deleteDocumentTemplate,
      duplicateDocumentTemplate,

      saveSchoolHoliday,
      deleteSchoolHoliday,

      addStaff,
      updateStaff,
      deleteStaff,

      addClass,
      updateClass,
      deleteClass,
      assignClassInCharge,
      addSection,
      updateSection,
      deleteSection,

      createNotice,
      deleteNotice,

      createExam,
      createBulkExams,
      bulkImportStudents,
      logAudit,

      getInstitutionNumber,
      generateUniqueEntityId,

      toasts: EMPTY_TOASTS,
      addToast,
      dismissToast,
    }),
    [
      isDarkMode,
      toggleDarkMode,
      currentRole,
      currentInstitution,
      enrichedInstitutions,
      activeAcademicYear,
      activeTerm,
      gradingPreset,
      handleSetGradingPreset,
      customBoundaries,
      scopedStudents,
      scopedStaff,
      scopedClasses,
      scopedTimetable,
      scopedAttendance,
      scopedFeeInvoices,
      scopedFeePayments,
      scopedClassFeeStructures,
      selectedFeeMonth,
      sessionStartMonth,
      setSessionStartMonth,
      sessionStartYear,
      setSessionStartYear,
      scopedExams,
      scopedExamScores,
      scopedNotices,
      scopedAuditLogs,
      scopedDocumentTemplates,
      scopedSchoolHolidays,
      enrollStudent,
      updateStudent,
      archiveStudent,
      deleteStudent,
      saveAttendanceRoster,
      recordPayment,
      applyStudentFeeWaiverOrDiscount,
      addCustomFine,
      removeCustomFine,
      recordExamMarks,
      deleteExamScore,
      deleteExam,
      addTimetableSlot,
      deleteTimetableSlot,
      splitInvoiceInstallments,
      setInvoiceBillingMode,
      saveClassFeeStructure,
      updateFeeDueDate,
      toggleAutoLateFine,
      autoLateFineEnabled,
      lateFineRate,
      createInstitution,
      updateInstitutionProfile,
      updateInstitutionSubscription,
      deleteInstitution,
      toggleInstitutionStatus,
      saveDocumentTemplate,
      deleteDocumentTemplate,
      duplicateDocumentTemplate,
      saveSchoolHoliday,
      deleteSchoolHoliday,
      addStaff,
      updateStaff,
      deleteStaff,
      addClass,
      updateClass,
      deleteClass,
      assignClassInCharge,
      addSection,
      updateSection,
      deleteSection,
      createNotice,
      deleteNotice,
      createExam,
      createBulkExams,
      bulkImportStudents,
      logAudit,
      getInstitutionNumber,
      generateUniqueEntityId,
      addToast,
      dismissToast,
    ]
  );

  return (
    <EMSContext.Provider value={contextValue}>
      {children}
    </EMSContext.Provider>
  );
};

export const useEMS = () => {
  const context = useContext(EMSContext);
  if (!context) {
    throw new Error('useEMS must be used within an EMSProvider');
  }
  return context;
};
