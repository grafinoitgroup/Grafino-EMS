import type {
  AttendanceRecord,
  AttendanceStatus,
  ClassGroup,
  SchoolHolidayRecord,
  Staff,
  Student,
} from '../types';
import {
  isDateCoveredByHoliday,
  sanitizeCsvCell,
  sortAcademicClassesNumerically,
} from './academicCalculations';

export type AttendanceCellCode = 'P' | 'A' | 'L' | 'H' | 'C' | 'W' | '-';

export interface AttendanceReportUserProfile {
  uid?: string;
  email?: string;
  loginId?: string;
  staffId?: string;
  displayName?: string;
  role?: string;
  authorities?: ('admin' | 'teacher' | 'staff')[];
}

export interface AttendanceReportScope {
  isAdmin: boolean;
  isClassInCharge: boolean;
  canViewReports: boolean;
  matchedStaffId?: string;
  matchedStaffName?: string;
  allowedClasses: ClassGroup[];
  allowedSectionsByClassId: Record<string, string[]>;
}

export interface MonthlyDayDescriptor {
  day: number;
  dayPadded: string;
  weekdayInitial: string;
  weekdayIndex: number; // 0 = Sun ... 6 = Sat
  isoDate: string;
  isWeekend: boolean;
  hasRecordedAttendance: boolean;
  holidayMatch: SchoolHolidayRecord | null;
  dayType: 'working' | 'holiday' | 'closure' | 'weekend';
}

export interface MonthlyMatrixCell {
  day: number;
  isoDate: string;
  code: AttendanceCellCode;
  rawStatus?: AttendanceStatus;
  note?: string;
  recordedBy?: string;
  holidayTitle?: string;
  holidayCategory?: string;
}

export interface MonthlyStudentRow {
  studentId: string;
  rollId: string;
  shortRoll: string;
  fullName: string;
  className: string;
  section: string;
  cells: MonthlyMatrixCell[];
  presentCount: number;
  absentCount: number;
  leaveCount: number; // Excused + Late
  lateCount: number;
  excusedCount: number;
  markedDays: number;
  attendancePercentage: number | null;
  isLowAttendance: boolean;
}

export interface MonthlyAttendanceMatrix {
  year: number;
  month: number; // 1..12
  monthKey: string; // YYYY-MM
  monthLabel: string; // e.g. "September 2026"
  days: MonthlyDayDescriptor[];
  rows: MonthlyStudentRow[];
  totalWorkingDays: number;
  enrolledCount: number;
  lowAttendanceCount: number;
  holidayDaysCount: number;
  closureDaysCount: number;
  weekendDaysCount: number;
}

export interface DailyAttendanceRow {
  studentId: string;
  rollId: string;
  shortRoll: string;
  fullName: string;
  className: string;
  section: string;
  code: AttendanceCellCode;
  statusLabel: 'Present' | 'Absent' | 'Late' | 'Excused' | 'Holiday' | 'Closure' | 'Weekend' | 'Unmarked';
  rawStatus?: AttendanceStatus;
  recordedBy: string;
  note: string;
  monthlyPercentage: number | null;
  isLowAttendance: boolean;
}

export interface DailyAttendanceReport {
  date: string;
  formattedDate: string;
  dayType: 'working' | 'holiday' | 'closure' | 'weekend';
  holidayMatch: SchoolHolidayRecord | null;
  rows: DailyAttendanceRow[];
  enrolledCount: number;
  presentCount: number;
  absentCount: number;
  leaveCount: number;
  lateCount: number;
  excusedCount: number;
  unmarkedCount: number;
  markedCount: number;
  attendanceRate: number;
  lowAttendanceCount: number;
}

const WEEKDAY_INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export function normalizeSectionCode(sec?: string): string {
  return (sec || '').replace(/^section\s+/i, '').trim().toUpperCase() || 'A';
}

export function formatShortRoll(rollId: string, index: number): string {
  const digits = (rollId || '').match(/(\d+)$/)?.[1];
  if (digits) {
    return digits.length <= 2 ? digits.padStart(2, '0') : digits;
  }
  return String(index + 1).padStart(2, '0');
}

function compareStudentsByRoll(a: Pick<Student, 'rollId' | 'fullName'>, b: Pick<Student, 'rollId' | 'fullName'>): number {
  const aNum = Number((a.rollId || '').match(/(\d+)$/)?.[1]);
  const bNum = Number((b.rollId || '').match(/(\d+)$/)?.[1]);
  if (Number.isFinite(aNum) && Number.isFinite(bNum) && aNum !== bNum) {
    return aNum - bNum;
  }
  return (a.rollId || '').localeCompare(b.rollId || '') || a.fullName.localeCompare(b.fullName);
}

/**
 * Resolves strict Attendance Report visibility scope:
 * - Institutional Admins / Super Admins / staff with 'admin' badge can inspect all campus classes (via class filter).
 * - Class In-Charges can ONLY inspect their own assigned class(es) and section(s).
 * - Non-admin staff without any assigned class/section receive an empty scope (`canViewReports: false`).
 */
export function resolveAttendanceReportAccess(params: {
  currentRole: string;
  userProfile?: AttendanceReportUserProfile | null;
  classes: ClassGroup[];
  staff: Staff[];
}): AttendanceReportScope {
  const { currentRole, userProfile, classes, staff } = params;
  const norm = (v?: string) => (v || '').trim().toLowerCase();

  // Verified staff lookup (never bare displayName alone for privilege escalation)
  const matchedStaff = staff.find(st => {
    if (!userProfile) return false;
    if (userProfile.uid && norm(st.id) === norm(userProfile.uid)) return true;
    if (userProfile.staffId && norm(st.staffId) === norm(userProfile.staffId)) return true;
    if (userProfile.loginId && (norm(st.loginId) === norm(userProfile.loginId) || norm(st.staffId) === norm(userProfile.loginId))) {
      return true;
    }
    if (userProfile.email && norm(st.email) === norm(userProfile.email)) return true;
    return false;
  });

  const isAdmin =
    currentRole === 'super_admin' ||
    currentRole === 'institution_admin' ||
    userProfile?.role === 'super_admin' ||
    userProfile?.role === 'institution_admin' ||
    Boolean(userProfile?.authorities?.includes('admin')) ||
    Boolean(matchedStaff?.authorities?.includes('admin')) ||
    matchedStaff?.accountRole === 'institution_admin';

  const sortedClasses = sortAcademicClassesNumerically(classes);
  const allowedSectionsByClassId: Record<string, string[]> = {};

  if (isAdmin) {
    sortedClasses.forEach(cls => {
      const secs =
        cls.sections && cls.sections.length > 0
          ? Array.from(new Set(cls.sections.map(s => normalizeSectionCode(s.name)))).sort()
          : ['A'];
      allowedSectionsByClassId[cls.id] = secs;
    });
    return {
      isAdmin: true,
      isClassInCharge: false,
      canViewReports: true,
      matchedStaffId: matchedStaff?.id,
      matchedStaffName: matchedStaff?.fullName || userProfile?.displayName,
      allowedClasses: sortedClasses,
      allowedSectionsByClassId,
    };
  }

  // Non-admin: strictly scope to assigned class(es) / section(s)
  const candidateIds = new Set<string>();
  if (matchedStaff?.id) candidateIds.add(norm(matchedStaff.id));
  if (matchedStaff?.staffId) candidateIds.add(norm(matchedStaff.staffId));
  if (userProfile?.uid) candidateIds.add(norm(userProfile.uid));
  if (userProfile?.staffId) candidateIds.add(norm(userProfile.staffId));

  const staffInChargeNames = new Set(
    (matchedStaff?.inChargeClassNames || []).map(n => norm(n)).filter(Boolean)
  );

  const allowedClasses: ClassGroup[] = [];

  sortedClasses.forEach(cls => {
    const classTeacherMatch =
      Boolean(cls.classTeacherId && candidateIds.has(norm(cls.classTeacherId))) ||
      staffInChargeNames.has(norm(cls.name));

    const sections = cls.sections && cls.sections.length > 0 ? cls.sections : [];
    const matchedSectionCodes: string[] = [];

    sections.forEach(sec => {
      const secCode = normalizeSectionCode(sec.name);
      const secIdMatch = Boolean(sec.inChargeId && candidateIds.has(norm(sec.inChargeId)));
      const secNamedMatch =
        staffInChargeNames.has(norm(`${cls.name} (${sec.name})`)) ||
        staffInChargeNames.has(norm(`${cls.name} (${secCode})`)) ||
        staffInChargeNames.has(norm(`${cls.name} - sec ${secCode}`)) ||
        staffInChargeNames.has(norm(`${cls.name} - section ${secCode}`));

      if (secIdMatch || secNamedMatch) {
        if (!matchedSectionCodes.includes(secCode)) {
          matchedSectionCodes.push(secCode);
        }
      }
    });

    if (matchedSectionCodes.length > 0) {
      allowedClasses.push(cls);
      allowedSectionsByClassId[cls.id] = matchedSectionCodes.sort();
    } else if (classTeacherMatch) {
      allowedClasses.push(cls);
      allowedSectionsByClassId[cls.id] =
        sections.length > 0
          ? Array.from(new Set(sections.map(s => normalizeSectionCode(s.name)))).sort()
          : ['A'];
    }
  });

  const isClassInCharge = allowedClasses.length > 0;
  return {
    isAdmin: false,
    isClassInCharge,
    canViewReports: isClassInCharge,
    matchedStaffId: matchedStaff?.id,
    matchedStaffName: matchedStaff?.fullName || userProfile?.displayName,
    allowedClasses,
    allowedSectionsByClassId,
  };
}

/**
 * Filters active students belonging to a selected class and optional section (or allowed section subset).
 */
export function filterStudentsForAttendanceReport(params: {
  students: Student[];
  className: string;
  sectionFilter: string; // 'ALL' or section code like 'A'
  allowedSections?: string[];
}): Student[] {
  const { students, className, sectionFilter, allowedSections } = params;
  if (!className) return [];

  const normClass = className.trim().toLowerCase();
  const allowedSet =
    allowedSections && allowedSections.length > 0
      ? new Set(allowedSections.map(s => normalizeSectionCode(s)))
      : null;

  return students
    .filter(s => {
      if (s.enrollmentStatus === 'Archived') return false;
      if ((s.className || '').trim().toLowerCase() !== normClass) return false;
      const stuSec = normalizeSectionCode(s.section);
      if (allowedSet && !allowedSet.has(stuSec)) return false;
      if (sectionFilter && sectionFilter !== 'ALL' && stuSec !== normalizeSectionCode(sectionFilter)) {
        return false;
      }
      return true;
    })
    .sort(compareStudentsByRoll);
}

/**
 * Builds the Monthly Register Matrix (Days 1–28/29/30/31) for a student cohort,
 * automatically integrating Official Holidays (H), Emergency Closures (C), Weekends (W),
 * student attendance statuses (P / A / L), working-day deductions, and low-attendance alerts.
 */
export function buildMonthlyAttendanceMatrix(params: {
  year: number;
  month: number; // 1..12
  students: Student[];
  attendance: AttendanceRecord[];
  holidays: SchoolHolidayRecord[];
  lowAttendanceThreshold?: number;
  weekendWeekdays?: number[]; // default [0, 6] (Sun & Sat); if attendance is recorded on Sat it counts as working
}): MonthlyAttendanceMatrix {
  const year = Number.isFinite(params.year) ? Math.max(2000, Math.min(2100, Math.floor(params.year))) : 2026;
  const month = Number.isFinite(params.month) ? Math.max(1, Math.min(12, Math.floor(params.month))) : 1;
  const threshold = Number.isFinite(params.lowAttendanceThreshold)
    ? Math.max(1, Math.min(100, Number(params.lowAttendanceThreshold)))
    : 75;
  const weekendSet = new Set(params.weekendWeekdays ?? [0, 6]);

  const monthPadded = String(month).padStart(2, '0');
  const monthKey = `${year}-${monthPadded}`;
  const monthLabel = `${MONTH_NAMES[month - 1]} ${year}`;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const sortedStudents = [...params.students].sort(compareStudentsByRoll);
  const studentIdSet = new Set(sortedStudents.map(s => s.id));

  // Index cohort attendance records by `${studentId}::${isoDate}` and track dates with recorded attendance
  const recordMap = new Map<string, AttendanceRecord>();
  const datesWithCohortRecords = new Set<string>();

  params.attendance.forEach(rec => {
    if (rec.targetType !== 'Student') return;
    if (!studentIdSet.has(rec.targetId)) return;
    if (!rec.date || !rec.date.startsWith(`${monthKey}-`)) return;
    recordMap.set(`${rec.targetId}::${rec.date}`, rec);
    datesWithCohortRecords.add(rec.date);
  });

  // Build day descriptors
  const days: MonthlyDayDescriptor[] = [];
  let totalWorkingDays = 0;
  let holidayDaysCount = 0;
  let closureDaysCount = 0;
  let weekendDaysCount = 0;

  for (let d = 1; d <= daysInMonth; d++) {
    const dayPadded = String(d).padStart(2, '0');
    const isoDate = `${monthKey}-${dayPadded}`;
    const dt = new Date(Date.UTC(year, month - 1, d));
    const weekdayIndex = dt.getUTCDay();
    const weekdayInitial = WEEKDAY_INITIALS[weekdayIndex];
    const holidayMatch = isDateCoveredByHoliday(isoDate, params.holidays);
    const hasRecordedAttendance = datesWithCohortRecords.has(isoDate);
    const isCalendarWeekend = weekendSet.has(weekdayIndex);

    // Priority: Emergency Closure > Official Holiday > Recorded attendance on weekend > Weekend > Working
    let dayType: MonthlyDayDescriptor['dayType'] = 'working';
    if (holidayMatch) {
      dayType = holidayMatch.kind === 'closure' ? 'closure' : 'holiday';
    } else if (isCalendarWeekend && !hasRecordedAttendance) {
      dayType = 'weekend';
    }

    if (dayType === 'working') totalWorkingDays++;
    else if (dayType === 'holiday') holidayDaysCount++;
    else if (dayType === 'closure') closureDaysCount++;
    else weekendDaysCount++;

    days.push({
      day: d,
      dayPadded,
      weekdayInitial,
      weekdayIndex,
      isoDate,
      isWeekend: dayType === 'weekend',
      hasRecordedAttendance,
      holidayMatch,
      dayType,
    });
  }

  // Build per-student matrix rows
  let lowAttendanceCount = 0;
  const rows: MonthlyStudentRow[] = sortedStudents.map((stu, idx) => {
    let presentCount = 0;
    let absentCount = 0;
    let lateCount = 0;
    let excusedCount = 0;

    const cells: MonthlyMatrixCell[] = days.map(dayDesc => {
      if (dayDesc.dayType === 'closure') {
        return {
          day: dayDesc.day,
          isoDate: dayDesc.isoDate,
          code: 'C',
          holidayTitle: dayDesc.holidayMatch?.title,
          holidayCategory: dayDesc.holidayMatch?.category,
        };
      }
      if (dayDesc.dayType === 'holiday') {
        return {
          day: dayDesc.day,
          isoDate: dayDesc.isoDate,
          code: 'H',
          holidayTitle: dayDesc.holidayMatch?.title,
          holidayCategory: dayDesc.holidayMatch?.category,
        };
      }
      if (dayDesc.dayType === 'weekend') {
        return {
          day: dayDesc.day,
          isoDate: dayDesc.isoDate,
          code: 'W',
        };
      }

      const rec = recordMap.get(`${stu.id}::${dayDesc.isoDate}`);
      if (!rec) {
        return {
          day: dayDesc.day,
          isoDate: dayDesc.isoDate,
          code: '-',
        };
      }

      let code: AttendanceCellCode = '-';
      if (rec.status === 'Present') {
        presentCount++;
        code = 'P';
      } else if (rec.status === 'Absent') {
        absentCount++;
        code = 'A';
      } else if (rec.status === 'Late') {
        lateCount++;
        code = 'L';
      } else if (rec.status === 'Excused') {
        excusedCount++;
        code = 'L';
      }

      return {
        day: dayDesc.day,
        isoDate: dayDesc.isoDate,
        code,
        rawStatus: rec.status,
        note: rec.note,
        recordedBy: rec.recordedBy,
      };
    });

    const leaveCount = lateCount + excusedCount;
    const markedDays = presentCount + absentCount + lateCount + excusedCount;
    const attendancePercentage =
      markedDays > 0
        ? Math.round(((presentCount + lateCount * 0.5 + excusedCount) / markedDays) * 1000) / 10
        : null;
    const isLowAttendance = attendancePercentage !== null && attendancePercentage < threshold;
    if (isLowAttendance) lowAttendanceCount++;

    return {
      studentId: stu.id,
      rollId: stu.rollId,
      shortRoll: formatShortRoll(stu.rollId, idx),
      fullName: stu.fullName,
      className: stu.className,
      section: normalizeSectionCode(stu.section),
      cells,
      presentCount,
      absentCount,
      leaveCount,
      lateCount,
      excusedCount,
      markedDays,
      attendancePercentage,
      isLowAttendance,
    };
  });

  return {
    year,
    month,
    monthKey,
    monthLabel,
    days,
    rows,
    totalWorkingDays,
    enrolledCount: rows.length,
    lowAttendanceCount,
    holidayDaysCount,
    closureDaysCount,
    weekendDaysCount,
  };
}

/**
 * Builds the Daily Session Breakdown audit sheet for a specific ISO date (`YYYY-MM-DD`),
 * integrating holiday/closure exemptions and each student's month-to-date attendance percentage.
 */
export function buildDailyAttendanceReport(params: {
  date: string;
  students: Student[];
  attendance: AttendanceRecord[];
  holidays: SchoolHolidayRecord[];
  lowAttendanceThreshold?: number;
  weekendWeekdays?: number[];
}): DailyAttendanceReport {
  const isoDate = /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : '2026-09-01';
  const [yStr, mStr, dStr] = isoDate.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const threshold = Number.isFinite(params.lowAttendanceThreshold)
    ? Math.max(1, Math.min(100, Number(params.lowAttendanceThreshold)))
    : 75;
  const weekendSet = new Set(params.weekendWeekdays ?? [0, 6]);

  const dt = new Date(Date.UTC(year, month - 1, day));
  const formattedDate = dt.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });

  // Compute monthly matrix for the same month so each student row shows accurate month-to-date rate
  const monthlyMatrix = buildMonthlyAttendanceMatrix({
    year,
    month,
    students: params.students,
    attendance: params.attendance,
    holidays: params.holidays,
    lowAttendanceThreshold: threshold,
    weekendWeekdays: params.weekendWeekdays,
  });
  const monthlyByStudentId = new Map(monthlyMatrix.rows.map(r => [r.studentId, r]));

  const sortedStudents = [...params.students].sort(compareStudentsByRoll);
  const studentIdSet = new Set(sortedStudents.map(s => s.id));
  const dayRecordMap = new Map<string, AttendanceRecord>();
  params.attendance.forEach(rec => {
    if (rec.targetType !== 'Student') return;
    if (!studentIdSet.has(rec.targetId)) return;
    if (rec.date === isoDate) {
      dayRecordMap.set(rec.targetId, rec);
    }
  });

  const holidayMatch = isDateCoveredByHoliday(isoDate, params.holidays);
  const isCalendarWeekend = weekendSet.has(dt.getUTCDay());
  const dayType: DailyAttendanceReport['dayType'] = holidayMatch
    ? holidayMatch.kind === 'closure'
      ? 'closure'
      : 'holiday'
    : isCalendarWeekend && dayRecordMap.size === 0
      ? 'weekend'
      : 'working';

  let presentCount = 0;
  let absentCount = 0;
  let lateCount = 0;
  let excusedCount = 0;
  let unmarkedCount = 0;
  let lowAttendanceCount = 0;

  const rows: DailyAttendanceRow[] = sortedStudents.map((stu, idx) => {
    const monthlyRow = monthlyByStudentId.get(stu.id);
    const monthlyPercentage = monthlyRow?.attendancePercentage ?? null;
    const isLowAttendance = Boolean(monthlyRow?.isLowAttendance);
    if (isLowAttendance) lowAttendanceCount++;

    if (dayType === 'closure') {
      return {
        studentId: stu.id,
        rollId: stu.rollId,
        shortRoll: formatShortRoll(stu.rollId, idx),
        fullName: stu.fullName,
        className: stu.className,
        section: normalizeSectionCode(stu.section),
        code: 'C',
        statusLabel: 'Closure',
        recordedBy: 'System Calendar',
        note: holidayMatch?.title || 'Emergency School Closure',
        monthlyPercentage,
        isLowAttendance,
      };
    }

    if (dayType === 'holiday') {
      return {
        studentId: stu.id,
        rollId: stu.rollId,
        shortRoll: formatShortRoll(stu.rollId, idx),
        fullName: stu.fullName,
        className: stu.className,
        section: normalizeSectionCode(stu.section),
        code: 'H',
        statusLabel: 'Holiday',
        recordedBy: 'System Calendar',
        note: holidayMatch?.title || 'Official Holiday',
        monthlyPercentage,
        isLowAttendance,
      };
    }

    if (dayType === 'weekend') {
      return {
        studentId: stu.id,
        rollId: stu.rollId,
        shortRoll: formatShortRoll(stu.rollId, idx),
        fullName: stu.fullName,
        className: stu.className,
        section: normalizeSectionCode(stu.section),
        code: 'W',
        statusLabel: 'Weekend',
        recordedBy: '—',
        note: 'Scheduled Weekend',
        monthlyPercentage,
        isLowAttendance,
      };
    }

    const rec = dayRecordMap.get(stu.id);
    if (!rec) {
      unmarkedCount++;
      return {
        studentId: stu.id,
        rollId: stu.rollId,
        shortRoll: formatShortRoll(stu.rollId, idx),
        fullName: stu.fullName,
        className: stu.className,
        section: normalizeSectionCode(stu.section),
        code: '-',
        statusLabel: 'Unmarked',
        recordedBy: '—',
        note: '',
        monthlyPercentage,
        isLowAttendance,
      };
    }

    let code: AttendanceCellCode = '-';
    if (rec.status === 'Present') {
      presentCount++;
      code = 'P';
    } else if (rec.status === 'Absent') {
      absentCount++;
      code = 'A';
    } else if (rec.status === 'Late') {
      lateCount++;
      code = 'L';
    } else if (rec.status === 'Excused') {
      excusedCount++;
      code = 'L';
    }

    return {
      studentId: stu.id,
      rollId: stu.rollId,
      shortRoll: formatShortRoll(stu.rollId, idx),
      fullName: stu.fullName,
      className: stu.className,
      section: normalizeSectionCode(stu.section),
      code,
      statusLabel: rec.status,
      rawStatus: rec.status,
      recordedBy: rec.recordedBy || '—',
      note: rec.note || '',
      monthlyPercentage,
      isLowAttendance,
    };
  });

  const leaveCount = lateCount + excusedCount;
  const markedCount = presentCount + absentCount + lateCount + excusedCount;
  const attendanceRate =
    markedCount > 0
      ? Math.round(((presentCount + lateCount * 0.5 + excusedCount) / markedCount) * 1000) / 10
      : 0;

  return {
    date: isoDate,
    formattedDate,
    dayType,
    holidayMatch,
    rows,
    enrolledCount: rows.length,
    presentCount,
    absentCount,
    leaveCount,
    lateCount,
    excusedCount,
    unmarkedCount,
    markedCount,
    attendanceRate,
    lowAttendanceCount,
  };
}

export function buildMonthlyMatrixCsvRows(matrix: MonthlyAttendanceMatrix): {
  headers: string[];
  rows: (string | number)[][];
} {
  const headers = [
    'Roll #',
    'Roll ID',
    'Student Name',
    'Class',
    'Section',
    ...matrix.days.map(d => `${d.dayPadded} (${d.weekdayInitial})`),
    'Present (P)',
    'Absent (A)',
    'Leave/Late (L)',
    'Attendance %',
    'Alert Status',
  ];

  const rows = matrix.rows.map(row => [
    row.shortRoll,
    row.rollId,
    row.fullName,
    row.className,
    row.section,
    ...row.cells.map(c => c.code),
    row.presentCount,
    row.absentCount,
    row.leaveCount,
    row.attendancePercentage !== null ? `${row.attendancePercentage}%` : '—',
    row.isLowAttendance ? 'LOW ATTENDANCE' : row.markedDays > 0 ? 'OK' : 'UNMARKED',
  ]);

  return { headers, rows };
}

export function buildDailyReportCsvRows(daily: DailyAttendanceReport): {
  headers: string[];
  rows: (string | number)[][];
} {
  const headers = [
    'Date',
    'Roll #',
    'Roll ID',
    'Student Name',
    'Class',
    'Section',
    'Code',
    'Session Status',
    'Recorded By',
    'Remarks',
    'Monthly Attendance %',
    'Alert Status',
  ];

  const rows = daily.rows.map(row => [
    daily.date,
    row.shortRoll,
    row.rollId,
    row.fullName,
    row.className,
    row.section,
    row.code,
    row.statusLabel,
    row.recordedBy,
    row.note,
    row.monthlyPercentage !== null ? `${row.monthlyPercentage}%` : '—',
    row.isLowAttendance ? 'LOW ATTENDANCE' : row.monthlyPercentage !== null ? 'OK' : 'UNMARKED',
  ]);

  return { headers, rows };
}

export function serializeReportToCsvString(headers: string[], rows: (string | number)[][]): string {
  const lines = [
    headers.map(h => sanitizeCsvCell(h)).join(','),
    ...rows.map(r => r.map(v => sanitizeCsvCell(v)).join(',')),
  ];
  return lines.join('\n');
}
