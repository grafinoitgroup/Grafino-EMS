export type UserRole =
  | 'super_admin'
  | 'institution_admin'
  | 'registrar'
  | 'teacher'
  | 'student'
  | 'parent'
  | 'finance_officer';

export type InstitutionType = 'School' | 'International School' | 'College' | 'University';

export interface Institution {
  id: string;
  name: string;
  code: string;
  type: InstitutionType;
  curriculum: string;
  activeAcademicYear: string;
  activeTerm: string;
  currency: string;
  status: 'active' | 'deactivated';
  address: string;
  email: string;
  phone: string;
  logoUrl?: string;
  principalName?: string;
  principalPhone?: string;
  tagline?: string;
  website?: string;
  affiliationCode?: string;
  createdAt?: string;
  createdBy?: string;
  provisioningMethod?: string;
  subscriptionPlan?: string;
  subscriptionMonthlyPrice?: number;
  subscriptionStartDate?: string;
  subscriptionExpiresAt?: string;
  subscriptionLastExtendedAt?: string;
  subscriptionLastExtendedBy?: string;
  totalStudents: number;
  totalStaff: number;
}

export type GradingPreset = 'k12_letter' | 'university_gpa';

export interface GradingBoundary {
  letter: string;
  gpa: number;
  minPercentage: number;
  maxPercentage: number;
  description: string;
}

export interface Guardian {
  id: string;
  name: string;
  relation: 'Father' | 'Mother' | 'Guardian' | 'Other';
  phone: string;
  email: string;
  occupation: string;
  emergencyContact: boolean;
  address: string;
}

export interface StudentDocument {
  id: string;
  name: string;
  type: string;
  uploadDate: string;
  fileSize: string;
}

export interface Student {
  id: string;
  rollId: string;
  fullName: string;
  institutionId: string;
  classId: string;
  className: string;
  section: string;
  classTeacherName: string;
  gender: 'Male' | 'Female' | 'Other';
  dob: string;
  bloodGroup: string;
  address: string;
  enrollmentDate: string;
  enrollmentStatus: 'Active' | 'Archived' | 'Suspended';
  avatar?: string;
  photoUrl?: string;
  guardian: Guardian;
  documents: StudentDocument[];
  academicHistory: {
    year: string;
    grade: string;
    percentage: number;
    gpa?: number;
    remarks: string;
  }[];
}

export type StaffAuthority = 'admin' | 'teacher' | 'staff';

export interface Staff {
  id: string;
  staffId: string;
  loginId?: string;
  accountRole?: UserRole;
  authorities?: StaffAuthority[];
  inChargeClassNames?: string[];
  fullName: string;
  institutionId: string;
  roleType: 'Teaching' | 'Administrative';
  designation: string;
  department: string;
  email: string;
  phone: string;
  qualification: string;
  employmentStatus: 'Full-Time' | 'Part-Time' | 'On Leave';
  joiningDate: string;
  assignedClasses: string[];
  assignedSubjects: string[];
  weeklyPeriods: number;
  workSchedule: string;
  avatar?: string;
}

export type CurriculumStreamType =
  | 'primary_general'
  | 'middle_level'
  | 'matric_biology'
  | 'matric_computer'
  | 'matric_arts'
  | 'general';

export interface ClassSection {
  id: string;
  name: string;
  room: string;
  capacity: number;
  inChargeId?: string;
  inChargeName?: string;
  curriculumStream?: CurriculumStreamType;
  subjects?: string[];
  customSubjects?: string[];
}

export interface ClassGroup {
  id: string;
  institutionId: string;
  name: string;
  program: string;
  room: string;
  capacity: number;
  classTeacherId: string;
  classTeacherName: string;
  subjects: string[];
  sections?: ClassSection[];
}

export interface TimetableSlot {
  id: string;
  institutionId: string;
  day: 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday';
  startTime: string;
  endTime: string;
  classId: string;
  className: string;
  section?: string;
  subject: string;
  teacherId: string;
  teacherName: string;
  room: string;
}

export type AttendanceStatus = 'Present' | 'Absent' | 'Late' | 'Excused';

export interface AttendanceRecord {
  id: string;
  institutionId: string;
  targetType: 'Student' | 'Staff';
  targetId: string;
  targetName: string;
  classId?: string;
  date: string;
  status: AttendanceStatus;
  note?: string;
  recordedBy: string;
  recordedAt: string;
}

export type FeeBillingMode = 'monthly' | 'installment';

export type LateFineType = 'per_day' | 'per_week' | 'fixed' | 'disabled';

export type StudentDiscountType = 'PKR' | 'PERCENT';

export type StudentDiscountScope = 'single_month' | 'academic_year';

export interface MonthlyFeeRecord {
  monthKey: string; // e.g. '2026-11'
  monthLabel: string; // e.g. 'November 2026'
  monthIndex: number; // 0..11
  baseAmount?: number; // Gross monthly fee before student-specific discount/waiver
  amount: number; // Net monthly fee after student-specific discount/waiver
  paidAmount: number;
  dueDate: string; // YYYY-MM-DD specific due date
  status: 'Paid' | 'Partial' | 'Pending' | 'Overdue';
  paidDate?: string;
  receiptId?: string;
  discountType?: StudentDiscountType;
  discountValue?: number;
  discountAmount?: number;
  discountScope?: StudentDiscountScope;
  discountReason?: string;
  waiveLateFine?: boolean;
  waiveFullFee?: boolean;
  waiverReason?: string;
}

export interface ClassFeeStructure {
  id: string;
  institutionId: string;
  classId: string;
  className: string;
  billingMode: FeeBillingMode; // 'monthly' by default, 'installment' if selected
  monthlyTuitionFee: number;
  labFee: number;
  examFee: number;
  otherFee: number;
  discount: number;
  monthlyTotal: number;
  annualTotal: number;
  installmentCount: number;
  specificDueDate: string; // YYYY-MM-DD specific due date
  dueDayOfMonth: number;
  lateFineType?: LateFineType; // 'per_day' | 'per_week' | 'fixed' | 'disabled'
  lateFineAmount?: number; // e.g. 50/day, 100/week, 100 fixed
  fineStartDay?: number; // Day of month when fine starts (e.g. 11)
  fineEndDay?: number | 'last_day'; // Day of same month when fine stops (e.g. 25 or 'last_day')
  updatedAt: string;
}

export interface FeeInstallment {
  installmentNumber: number;
  amount: number;
  paidAmount?: number;
  dueDate: string;
  status: 'Paid' | 'Pending' | 'Overdue';
  paidDate?: string;
  receiptId?: string;
}

export interface CustomFine {
  id: string;
  amount: number;
  reason: string;
  category?: string;
  monthKey: string;
  date: string;
  addedBy: string;
  status: 'Unpaid' | 'Paid';
  paidDate?: string;
  receiptId?: string;
}

export interface FeeInvoice {
  id: string;
  invoiceNumber: string;
  institutionId: string;
  studentId: string;
  studentName: string;
  rollId: string;
  className: string;
  category: 'Tuition' | 'Examination' | 'Laboratory' | 'Transport' | 'Fine' | 'Library';
  billingMode?: FeeBillingMode;
  baseMonthlyAmount?: number;
  monthlyAmount?: number;
  monthlyBreakdown?: MonthlyFeeRecord[];
  totalAmount: number;
  discount: number;
  netAmount: number;
  paidAmount: number;
  dueDate: string;
  status: 'Paid' | 'Partial' | 'Pending' | 'Overdue';
  lateFineApplied: number;
  customFines?: CustomFine[];
  installments: FeeInstallment[];
  academicPeriod: string;
  studentDiscountType?: StudentDiscountType;
  studentDiscountValue?: number;
  studentDiscountScope?: StudentDiscountScope;
  studentDiscountReason?: string;
  waiveLateFine?: boolean;
  waiveFullFee?: boolean;
  waiverReason?: string;
}

export interface FeePayment {
  id: string;
  institutionId?: string;
  receiptId: string;
  invoiceId: string;
  studentId: string;
  rollId?: string;
  studentName: string;
  amount: number;
  paymentMethod: 'Credit Card' | 'Bank Transfer' | 'Cash' | 'Cheque' | 'Online Gateway';
  transactionDate: string;
  collectedBy: string;
  notes?: string;
  billingMonth?: string;
  installmentNumber?: number;
}

export interface Exam {
  id: string;
  institutionId: string;
  name: string;
  type: 'Unit Test' | 'Midterm' | 'Final Exam';
  academicPeriod: string;
  classId: string;
  className: string;
  section?: string;
  subject: string;
  subjects?: string[];
  streamGroup?: 'single' | 'all' | 'biology' | 'computer' | 'arts';
  examScope?: 'single' | 'class_bundle' | 'bulk_all_classes';
  curriculumStream?: CurriculumStreamType;
  maxMarks: number;
  examDate: string;
  passingMarks: number;
}

export interface ExamScore {
  id: string;
  institutionId?: string;
  examId: string;
  subject?: string;
  studentId: string;
  studentName: string;
  rollId: string;
  attendance?: 'P' | 'A';
  marksObtained: number;
  remarks?: string;
  enteredAt: string;
  enteredBy: string;
}

export interface Notice {
  id: string;
  institutionId: string;
  title: string;
  content: string;
  category: 'Academic' | 'Administrative' | 'Event' | 'Emergency';
  targetAudience: 'All' | 'Teachers' | 'Students' | 'Parents';
  publishedDate: string;
  author: string;
  isPinned: boolean;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  role: UserRole;
  actionType: 'CREATE' | 'UPDATE' | 'DELETE' | 'PAYMENT' | 'ATTENDANCE' | 'MARKS' | 'ARCHIVE';
  module: string;
  targetRecord: string;
  details: string;
  institutionId?: string;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  message: string;
  duration?: number;
  undoAction?: () => void;
  undoLabel?: string;
}

export type DocumentTemplateCategory =
  | 'fee_challan'
  | 'marksheet'
  | 'student_id'
  | 'admit_card'
  | 'certificate';

export type PaperPreset =
  | 'a4_portrait'
  | 'a4_landscape'
  | 'a5'
  | 'thermal_80mm'
  | 'id_card_cr80';

export type TemplateElementType =
  | 'heading'
  | 'paragraph'
  | 'data_tag'
  | 'institution_logo'
  | 'student_photo'
  | 'divider'
  | 'box'
  | 'qr_code'
  | 'signature_block'
  | 'data_table';

export type TemplateTableVariant = 'fee_breakdown' | 'exam_marks' | 'exam_schedule';

export interface TemplateElementStyle {
  fontFamily?: 'sans' | 'serif' | 'mono';
  fontSize?: number;
  fontWeight?: 'normal' | 'medium' | 'semibold' | 'bold' | 'extrabold';
  textAlign?: 'left' | 'center' | 'right';
  color?: string;
  backgroundColor?: string;
  borderWidth?: number;
  borderColor?: string;
  borderRadius?: number;
  padding?: number;
  opacity?: number;
  lineHeight?: number;
  letterSpacing?: number;
  textTransform?: 'none' | 'uppercase' | 'capitalize';
}

export interface TemplateElement {
  id: string;
  type: TemplateElementType;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  content?: string;
  subtitle?: string;
  tableVariant?: TemplateTableVariant;
  style: TemplateElementStyle;
}

export interface DocumentPageSettings {
  paperPreset: PaperPreset;
  marginPx: number;
  backgroundColor: string;
  accentColor: string;
  watermarkText?: string;
  watermarkOpacity?: number;
  threeCopyMode?: boolean;
  copyLabels?: [string, string, string];
}

export interface DocumentTemplate {
  id: string;
  institutionId: string;
  name: string;
  category: DocumentTemplateCategory;
  description?: string;
  isDefault?: boolean;
  pageSettings: DocumentPageSettings;
  elements: TemplateElement[];
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
}

export type HolidayEntryKind = 'holiday' | 'closure';

export type HolidayClassification =
  | 'Public Holiday'
  | 'School Holiday'
  | 'Religious Holiday'
  | 'Academic Break'
  | 'Sports / Event Holiday';

export type ClosureCategory =
  | 'Weather Closure'
  | 'District Administration Order'
  | 'Health & Safety Closure'
  | 'Security / Civic Closure'
  | 'Facility / Utility Closure'
  | 'Other Emergency';

export interface SchoolHolidayRecord {
  id: string;
  institutionId: string;
  kind: HolidayEntryKind;
  title: string;
  category: HolidayClassification | ClosureCategory;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  notes?: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
}


