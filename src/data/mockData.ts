import {
  Institution,
  Student,
  Staff,
  ClassGroup,
  TimetableSlot,
  AttendanceRecord,
  FeeInvoice,
  FeePayment,
  Exam,
  ExamScore,
  Notice,
  AuditLogEntry,
} from '../types/index.ts';

// All dummy mock data removed as per production configuration.
// Data is populated dynamically by the Super Admin and Institutional Admins.
export const INITIAL_INSTITUTIONS: Institution[] = [];
export const INITIAL_CLASSES: ClassGroup[] = [];
export const INITIAL_STAFF: Staff[] = [];
export const INITIAL_STUDENTS: Student[] = [];
export const INITIAL_TIMETABLE: TimetableSlot[] = [];
export const INITIAL_ATTENDANCE: AttendanceRecord[] = [];
export const INITIAL_FEE_INVOICES: FeeInvoice[] = [];
export const INITIAL_PAYMENTS: FeePayment[] = [];
export const INITIAL_EXAMS: Exam[] = [];
export const INITIAL_EXAM_SCORES: ExamScore[] = [];
export const INITIAL_NOTICES: Notice[] = [];
export const INITIAL_AUDIT_LOGS: AuditLogEntry[] = [];
