import type {
  GradingBoundary,
  GradingPreset,
  TimetableSlot,
  AttendanceRecord,
  CustomFine,
  FeeInvoice,
  FeeInstallment,
  MonthlyFeeRecord,
  FeeBillingMode,
  CurriculumStreamType,
  ClassFeeStructure,
  LateFineType,
  SchoolHolidayRecord,
  StudentDiscountType,
  StudentDiscountScope,
} from '../types/index.ts';

export const DEFAULT_K12_BOUNDARIES: GradingBoundary[] = [
  { letter: 'A+', gpa: 4.0, minPercentage: 90, maxPercentage: 100, description: 'Outstanding / Distinction' },
  { letter: 'A', gpa: 3.7, minPercentage: 80, maxPercentage: 89.99, description: 'Excellent' },
  { letter: 'B', gpa: 3.0, minPercentage: 70, maxPercentage: 79.99, description: 'Very Good' },
  { letter: 'C', gpa: 2.0, minPercentage: 60, maxPercentage: 69.99, description: 'Satisfactory' },
  { letter: 'D', gpa: 1.0, minPercentage: 50, maxPercentage: 59.99, description: 'Pass' },
  { letter: 'F', gpa: 0.0, minPercentage: 0, maxPercentage: 49.99, description: 'Fail' },
];

export const DEFAULT_UNIVERSITY_BOUNDARIES: GradingBoundary[] = [
  { letter: 'A', gpa: 4.0, minPercentage: 93, maxPercentage: 100, description: 'High Distinction (4.0)' },
  { letter: 'A-', gpa: 3.7, minPercentage: 90, maxPercentage: 92.99, description: 'Distinction (3.7)' },
  { letter: 'B+', gpa: 3.3, minPercentage: 87, maxPercentage: 89.99, description: 'High Credit (3.3)' },
  { letter: 'B', gpa: 3.0, minPercentage: 83, maxPercentage: 86.99, description: 'Credit (3.0)' },
  { letter: 'B-', gpa: 2.7, minPercentage: 80, maxPercentage: 82.99, description: 'Below Credit (2.7)' },
  { letter: 'C+', gpa: 2.3, minPercentage: 77, maxPercentage: 79.99, description: 'Above Average (2.3)' },
  { letter: 'C', gpa: 2.0, minPercentage: 73, maxPercentage: 76.99, description: 'Average (2.0)' },
  { letter: 'D', gpa: 1.0, minPercentage: 60, maxPercentage: 72.99, description: 'Minimum Pass (1.0)' },
  { letter: 'F', gpa: 0.0, minPercentage: 0, maxPercentage: 59.99, description: 'Fail (0.0)' },
];

/**
 * Returns local calendar date in YYYY-MM-DD format (avoids UTC timezone drift).
 */
export function getLocalISODate(date: Date = new Date()): string {
  const safe = Number.isNaN(date.getTime()) ? new Date() : date;
  const y = safe.getFullYear();
  const m = String(safe.getMonth() + 1).padStart(2, '0');
  const d = String(safe.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Computes grade letter, GPA and pass/fail status for a percentage.
 * Matches descending by minPercentage so fractional values like 79.995 or 89.995 never fall into boundary gaps.
 */
export function calculateGrade(
  percentage: number,
  preset: GradingPreset = 'k12_letter',
  customBoundaries?: GradingBoundary[]
): { letter: string; gpa: number; isPass: boolean; label: string } {
  const boundaries = customBoundaries && customBoundaries.length > 0
    ? customBoundaries
    : preset === 'university_gpa'
      ? DEFAULT_UNIVERSITY_BOUNDARIES
      : DEFAULT_K12_BOUNDARIES;

  const safePct = Number.isFinite(percentage) ? percentage : 0;
  const clamped = Math.max(0, Math.min(100, safePct));
  const sorted = [...boundaries].sort((a, b) => b.minPercentage - a.minPercentage);
  const found = sorted.find(b => clamped >= b.minPercentage) || sorted[sorted.length - 1];

  if (found) {
    return {
      letter: found.letter,
      gpa: found.gpa,
      isPass: found.letter !== 'F',
      label: found.description,
    };
  }

  return {
    letter: clamped >= 50 ? 'P' : 'F',
    gpa: clamped >= 50 ? 2.0 : 0.0,
    isPass: clamped >= 50,
    label: clamped >= 50 ? 'Pass' : 'Fail',
  };
}

/**
 * Computes average GPA or percentage across exam scores.
 * Guards against empty arrays, non-finite inputs, and out-of-bounds obtained marks.
 */
export function calculateAggregates(
  scores: { marksObtained: number; maxMarks: number }[],
  preset: GradingPreset = 'k12_letter'
) {
  if (!scores || scores.length === 0) {
    return { totalObtained: 0, totalMax: 0, percentage: 0, grade: 'N/A', gpa: 0, isPass: false };
  }

  let totalObtained = 0;
  let totalMax = 0;
  for (const s of scores) {
    const safeMax = Number.isFinite(s.maxMarks) && s.maxMarks > 0 ? s.maxMarks : 0;
    const rawObtained = Number.isFinite(s.marksObtained) ? s.marksObtained : 0;
    const safeObtained = Math.max(0, safeMax > 0 ? Math.min(safeMax, rawObtained) : 0);
    totalMax += safeMax;
    totalObtained += safeObtained;
  }

  const percentage = totalMax > 0 ? (totalObtained / totalMax) * 100 : 0;
  const gradeInfo = calculateGrade(percentage, preset);

  return {
    totalObtained,
    totalMax,
    percentage: Math.round(percentage * 10) / 10,
    grade: totalMax > 0 ? gradeInfo.letter : 'N/A',
    gpa: totalMax > 0 ? gradeInfo.gpa : 0,
    isPass: totalMax > 0 ? gradeInfo.isPass : false,
  };
}

/**
 * Checks whether an ISO date (YYYY-MM-DD) falls inside any recorded official holiday
 * or emergency school closure range. Emergency closures take precedence if dates overlap.
 */
export function isDateCoveredByHoliday(
  isoDate: string,
  holidays?: SchoolHolidayRecord[]
): SchoolHolidayRecord | null {
  if (!isoDate || !Array.isArray(holidays) || holidays.length === 0) return null;
  const clean = isoDate.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return null;

  let matchedHoliday: SchoolHolidayRecord | null = null;
  for (const h of holidays) {
    if (!h || !h.startDate) continue;
    const start = h.startDate.slice(0, 10);
    const end = (h.endDate || h.startDate).slice(0, 10);
    const lo = start <= end ? start : end;
    const hi = start <= end ? end : start;
    if (clean >= lo && clean <= hi) {
      if (h.kind === 'closure') return h;
      if (!matchedHoliday) matchedHoliday = h;
    }
  }
  return matchedHoliday;
}

/**
 * Counts inclusive calendar days between two YYYY-MM-DD dates (minimum 1).
 */
export function countInclusiveHolidayDays(startDate: string, endDate?: string): number {
  const s = (startDate || '').slice(0, 10);
  const e = (endDate || startDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !/^\d{4}-\d{2}-\d{2}$/.test(e)) return 1;
  const [sy, sm, sd] = s.split('-').map(Number);
  const [ey, em, ed] = e.split('-').map(Number);
  const msA = Date.UTC(sy, sm - 1, sd);
  const msB = Date.UTC(ey, em - 1, ed);
  const diff = Math.round(Math.abs(msB - msA) / 86_400_000);
  return diff + 1;
}

/**
 * Formats a single holiday date or date range like "Aug 14, 2026" or "Dec 24, 2026 — Dec 31, 2026".
 */
export function formatHolidayDateRange(startDate: string, endDate?: string): string {
  const fmt = (iso: string) => {
    const clean = (iso || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
    const [y, m, d] = clean.split('-').map(Number);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[Math.max(0, Math.min(11, m - 1))]} ${d}, ${y}`;
  };
  const s = (startDate || '').slice(0, 10);
  const e = (endDate || startDate || '').slice(0, 10);
  if (!e || s === e) return fmt(s);
  return s <= e ? `${fmt(s)} — ${fmt(e)}` : `${fmt(e)} — ${fmt(s)}`;
}

/**
 * Calculates total calendar days, Sundays, deducted official holidays & emergency closures,
 * and net "Total Working Days" for a full year or a specific month (1-12).
 */
export function calculateWorkingDaysSummary(
  year: number,
  holidays: SchoolHolidayRecord[],
  options?: { month?: number; excludeSundays?: boolean }
) {
  const excludeSundays = options?.excludeSundays !== false;
  const startMonth = options?.month ? Math.max(1, Math.min(12, options.month)) : 1;
  const endMonth = options?.month ? startMonth : 12;

  let totalCalendarDays = 0;
  let weekendDays = 0;
  let deductedHolidayDays = 0;
  let deductedClosureDays = 0;

  for (let m = startMonth; m <= endMonth; m++) {
    const daysInMonth = new Date(Date.UTC(year, m, 0)).getUTCDate();
    for (let d = 1; d <= daysInMonth; d++) {
      totalCalendarDays++;
      const dt = new Date(Date.UTC(year, m - 1, d));
      const dow = dt.getUTCDay(); // 0 = Sunday
      if (excludeSundays && dow === 0) {
        weekendDays++;
        continue;
      }
      const iso = `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const match = isDateCoveredByHoliday(iso, holidays);
      if (match) {
        if (match.kind === 'closure') {
          deductedClosureDays++;
        } else {
          deductedHolidayDays++;
        }
      }
    }
  }

  const totalDeductedDays = deductedHolidayDays + deductedClosureDays;
  const totalWorkingDays = Math.max(0, totalCalendarDays - weekendDays - totalDeductedDays);

  return {
    totalCalendarDays,
    weekendDays,
    deductedHolidayDays,
    deductedClosureDays,
    totalDeductedDays,
    totalWorkingDays,
  };
}

/**
 * Generates realistic starter academic holidays & emergency closures for a campus.
 */
export function createDefaultSchoolHolidays(institutionId: string): SchoolHolidayRecord[] {
  const now = '2026-01-01T00:00:00.000Z';
  return [
    {
      id: `hol-winter-break-${institutionId}`,
      institutionId,
      kind: 'holiday',
      title: 'Winter Break',
      category: 'School Holiday',
      startDate: '2026-12-24',
      endDate: '2026-12-31',
      notes: 'Annual winter recess for all classes.',
      createdAt: now,
      updatedAt: now,
      createdBy: 'System Calendar',
    },
    {
      id: `hol-sports-gala-${institutionId}`,
      institutionId,
      kind: 'holiday',
      title: 'School Annual Sports Gala Holiday',
      category: 'School Holiday',
      startDate: '2026-10-25',
      endDate: '2026-10-26',
      notes: 'Post-sports festival recuperation day for faculty and students.',
      createdAt: now,
      updatedAt: now,
      createdBy: 'System Calendar',
    },
    {
      id: `hol-independence-day-${institutionId}`,
      institutionId,
      kind: 'holiday',
      title: 'Independence Day',
      category: 'Public Holiday',
      startDate: '2026-08-14',
      endDate: '2026-08-14',
      notes: 'Celebration of national sovereignty and freedom.',
      createdAt: now,
      updatedAt: now,
      createdBy: 'System Calendar',
    },
    {
      id: `hol-labour-day-${institutionId}`,
      institutionId,
      kind: 'holiday',
      title: 'Labour Day',
      category: 'Public Holiday',
      startDate: '2026-05-01',
      endDate: '2026-05-01',
      notes: 'International Workers Day celebration.',
      createdAt: now,
      updatedAt: now,
      createdBy: 'System Calendar',
    },
    {
      id: `hol-pakistan-day-${institutionId}`,
      institutionId,
      kind: 'holiday',
      title: 'Pakistan Day (National Day)',
      category: 'Public Holiday',
      startDate: '2026-03-23',
      endDate: '2026-03-23',
      notes: 'Commemoration of the Lahore Resolution and adoption of the Constitution.',
      createdAt: now,
      updatedAt: now,
      createdBy: 'System Calendar',
    },
    {
      id: `hol-eid-ul-fitr-${institutionId}`,
      institutionId,
      kind: 'holiday',
      title: 'Eid-ul-Fitr Holidays',
      category: 'Public Holiday',
      startDate: '2026-03-20',
      endDate: '2026-03-22',
      notes: 'Official Islamic holiday marking the end of Ramadan.',
      createdAt: now,
      updatedAt: now,
      createdBy: 'System Calendar',
    },
    {
      id: `cls-severe-fog-${institutionId}`,
      institutionId,
      kind: 'closure',
      title: 'Severe Fog & Cold Wave',
      category: 'Weather Closure',
      startDate: '2026-01-12',
      endDate: '2026-01-14',
      notes: 'Ordered by District Administration due to low visibility and extreme morning chill.',
      createdAt: now,
      updatedAt: now,
      createdBy: 'System Calendar',
    },
    {
      id: `cls-monsoon-rain-${institutionId}`,
      institutionId,
      kind: 'closure',
      title: 'Heavy Monsoon Rainfall & Urban Flooding',
      category: 'Weather Closure',
      startDate: '2026-07-22',
      endDate: '2026-07-23',
      notes: 'Emergency precautionary closure issued for student transport safety.',
      createdAt: now,
      updatedAt: now,
      createdBy: 'System Calendar',
    },
  ];
}

/**
 * Computes attendance statistics and checks for chronic absenteeism.
 * When `holidays` is provided, any record falling on an official holiday or emergency
 * closure is automatically exempted so students are never penalized on closed days.
 */
export function calculateAttendanceStats(
  records: AttendanceRecord[],
  targetId?: string,
  holidays?: SchoolHolidayRecord[]
) {
  const byTarget = targetId ? records.filter(r => r.targetId === targetId) : records;
  const filtered =
    Array.isArray(holidays) && holidays.length > 0
      ? byTarget.filter(r => !isDateCoveredByHoliday(r.date, holidays))
      : byTarget;

  const total = filtered.length;
  if (total === 0) {
    return { total: 0, present: 0, absent: 0, late: 0, excused: 0, percentage: 0, isChronicAbsentee: false };
  }

  const present = filtered.filter(r => r.status === 'Present').length;
  const absent = filtered.filter(r => r.status === 'Absent').length;
  const late = filtered.filter(r => r.status === 'Late').length;
  const excused = filtered.filter(r => r.status === 'Excused').length;

  // Standard education attendance formula: (Present + 0.5 * Late + Excused) / Total
  const weighted = present + (late * 0.5) + excused;
  const percentage = Math.round((weighted / total) * 1000) / 10;

  // Unexcused absences >= 3 is flagged as repeated/chronic absence
  const isChronicAbsentee = absent >= 3;

  return {
    total,
    present,
    absent,
    late,
    excused,
    percentage,
    isChronicAbsentee,
  };
}

/**
 * Helper to convert "HH:MM" into minutes from midnight.
 */
function timeToMinutes(timeStr: string): number {
  const [h, m] = (timeStr || '00:00').split(':').map(Number);
  return ((Number.isFinite(h) ? h : 0) * 60) + (Number.isFinite(m) ? m : 0);
}

/**
 * Checks if two time intervals overlap on the same day.
 */
export function timesOverlap(startA: string, endA: string, startB: string, endB: string): boolean {
  const aStart = timeToMinutes(startA);
  const aEnd = timeToMinutes(endA);
  const bStart = timeToMinutes(startB);
  const bEnd = timeToMinutes(endB);
  return Math.max(aStart, bStart) < Math.min(aEnd, bEnd);
}

/**
 * Detects invalid time windows, room conflicts, teacher conflicts, and class/section double-bookings.
 */
export function detectTimetableConflicts(
  existingSlots: TimetableSlot[],
  candidate: Omit<TimetableSlot, 'id'>,
  ignoreSlotId?: string
): { hasConflict: boolean; reason?: string; conflictingSlot?: TimetableSlot } {
  if (timeToMinutes(candidate.endTime) <= timeToMinutes(candidate.startTime)) {
    return {
      hasConflict: true,
      reason: `Invalid Time Window: End time (${candidate.endTime}) must be after start time (${candidate.startTime}).`,
    };
  }

  const candClassNorm = (candidate.className || '').toLowerCase().trim();
  const candSecNorm = (candidate.section || '').toLowerCase().trim();

  for (const slot of existingSlots) {
    if (ignoreSlotId && slot.id === ignoreSlotId) continue;
    if (slot.institutionId !== candidate.institutionId) continue;
    if (slot.day !== candidate.day) continue;

    if (timesOverlap(slot.startTime, slot.endTime, candidate.startTime, candidate.endTime)) {
      // Check room conflict
      if (slot.room.toLowerCase().trim() === candidate.room.toLowerCase().trim()) {
        return {
          hasConflict: true,
          reason: `Room Conflict: "${slot.room}" is already booked on ${slot.day} (${slot.startTime}-${slot.endTime}) for class ${slot.className} (${slot.subject}).`,
          conflictingSlot: slot,
        };
      }
      // Check teacher conflict
      if (slot.teacherId && candidate.teacherId && slot.teacherId === candidate.teacherId) {
        return {
          hasConflict: true,
          reason: `Instructor Conflict: Teacher "${slot.teacherName}" is already scheduled in room ${slot.room} on ${slot.day} (${slot.startTime}-${slot.endTime}) for ${slot.className}.`,
          conflictingSlot: slot,
        };
      }
      // Check class/section double-booking
      const sameClass =
        (slot.classId && candidate.classId && slot.classId === candidate.classId) ||
        (slot.className.toLowerCase().trim() === candClassNorm && candClassNorm.length > 0);
      const sameSection =
        !candSecNorm ||
        !slot.section ||
        slot.section.toLowerCase().trim() === candSecNorm;
      if (sameClass && sameSection) {
        return {
          hasConflict: true,
          reason: `Class Conflict: "${slot.className}${slot.section ? ` (Sec ${slot.section})` : ''}" already has ${slot.subject} scheduled on ${slot.day} (${slot.startTime}-${slot.endTime}).`,
          conflictingSlot: slot,
        };
      }
    }
  }

  return { hasConflict: false };
}

/**
 * Splits a fee into dated installments (supports 2, 3, 4, or 6 parts).
 */
export function generateFeeInstallments(
  totalAmount: number,
  installmentCount: number,
  startDateStr: string,
  frequencyDays = 30
): FeeInstallment[] {
  const count = Number.isFinite(installmentCount)
    ? Math.max(1, Math.min(12, Math.floor(installmentCount)))
    : 3;
  const safeFreq =
    Number.isFinite(frequencyDays) && frequencyDays > 0 ? Math.floor(frequencyDays) : 30;
  const safeTotal = Number.isFinite(totalAmount) ? Math.max(0, totalAmount) : 0;
  const baseAmount = Math.floor((safeTotal / count) * 100) / 100;
  const installments: FeeInstallment[] = [];
  const todayStr = getLocalISODate();
  const parsedStart = startDateStr ? new Date(`${startDateStr.slice(0, 10)}T00:00:00`) : new Date();
  const baseDate = Number.isNaN(parsedStart.getTime()) ? new Date(`${todayStr}T00:00:00`) : parsedStart;

  let accumulated = 0;
  for (let i = 1; i <= count; i++) {
    const dueDate = new Date(baseDate.getTime());
    dueDate.setDate(dueDate.getDate() + (i - 1) * safeFreq);
    const dueStr = getLocalISODate(dueDate);
    const isLast = i === count;
    const amount = isLast ? Math.round((safeTotal - accumulated) * 100) / 100 : baseAmount;
    accumulated += amount;

    installments.push({
      installmentNumber: i,
      amount,
      dueDate: dueStr,
      status: todayStr > dueStr ? 'Overdue' : 'Pending',
    });
  }

  return installments;
}

export const MONTH_NAMES = [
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
];

export function getCurrentMonthKey(): string {
  return getLocalISODate().slice(0, 7);
}

export const SESSION_START_MONTH_OPTIONS: {
  monthNumber: number;
  monthName: string;
  monthShort: string;
  sessionLabel: string;
}[] = MONTH_NAMES.map((name, idx) => {
  const startShort = name.slice(0, 3);
  const endMonthIdx = (idx + 11) % 12;
  const endShort = MONTH_NAMES[endMonthIdx].slice(0, 3);
  return {
    monthNumber: idx + 1,
    monthName: name,
    monthShort: startShort,
    sessionLabel: `${name} (${startShort} – ${endShort})`,
  };
});

/**
 * Generates the 12 ordered billing months for an academic session starting in `startYear` and `sessionStartMonth` (1..12).
 * When `sessionStartMonth = 4` (April) and `startYear = 2026`, returns `Apr 2026` through `Mar 2027`.
 * When `sessionStartMonth = 1` (January, default), returns `Jan 2026` through `Dec 2026`.
 */
export function getAcademicMonthOptions(
  year = 2026,
  sessionStartMonth = 1
): {
  monthKey: string;
  label: string;
  shortLabel: string;
  monthShort: string;
  gridSubLabel: string;
  year: number;
  monthNumber: number;
  monthIndex: number;
}[] {
  const safeStartMonth = Math.max(1, Math.min(12, Math.floor(Number(sessionStartMonth) || 1)));
  return Array.from({ length: 12 }, (_, i) => {
    const rawZeroBased = safeStartMonth - 1 + i;
    const monthIdx = rawZeroBased % 12;
    const yearOffset = Math.floor(rawZeroBased / 12);
    const actualYear = year + yearOffset;
    const monthNumber = monthIdx + 1;
    const name = MONTH_NAMES[monthIdx];
    const shortName = name.slice(0, 3);
    const monthKey = `${actualYear}-${String(monthNumber).padStart(2, '0')}`;
    return {
      monthKey,
      label: `${name} ${actualYear}`,
      shortLabel: `${shortName} ${actualYear}`,
      monthShort: shortName,
      gridSubLabel: `'${String(actualYear).slice(-2)}`,
      year: actualYear,
      monthNumber,
      monthIndex: i,
    };
  });
}

/**
 * Infers the session start year that contains `targetMonthKey` given a `sessionStartMonth` (1..12).
 * Example: If `targetMonthKey = '2027-02'` (Feb 2027) and `sessionStartMonth = 4` (April),
 * the active session started in April `2026`.
 */
export function resolveSessionStartYearForMonth(
  targetMonthKey: string,
  sessionStartMonth = 1
): number {
  const parts = (targetMonthKey || getCurrentMonthKey()).split('-');
  const yr = parseInt(parts[0] || '2026', 10) || 2026;
  const mo = parseInt(parts[1] || '11', 10) || 11;
  const safeStart = Math.max(1, Math.min(12, Math.floor(Number(sessionStartMonth) || 1)));
  return mo < safeStart ? yr - 1 : yr;
}

/**
 * Evaluates whether a specific fee due date is activated based on the reference date (defaults to today).
 * When referenceDateStr >= dueDate, the due date is activated.
 */
export function evaluateDueDateActivation(
  dueDateStr: string,
  referenceDateStr?: string
): {
  isActivated: boolean;
  isDueToday: boolean;
  isPastDue: boolean;
  daysDiff: number;
} {
  const refStr = referenceDateStr || getLocalISODate();
  const safeDue = dueDateStr || refStr;
  const dueMs = new Date(`${safeDue}T00:00:00`).getTime();
  const refMs = new Date(`${refStr}T00:00:00`).getTime();
  const daysDiff = Math.floor((refMs - dueMs) / (1000 * 60 * 60 * 24));

  return {
    isActivated: refStr >= safeDue,
    isDueToday: refStr === safeDue,
    isPastDue: refStr > safeDue,
    daysDiff,
  };
}

function formatOrdinalDay(day: number): string {
  const d = Math.max(1, Math.min(31, Math.floor(day)));
  if (d >= 11 && d <= 13) return `${d}th`;
  switch (d % 10) {
    case 1:
      return `${d}st`;
    case 2:
      return `${d}nd`;
    case 3:
      return `${d}rd`;
    default:
      return `${d}th`;
  }
}

export function formatClassLateFineSummary(config?: {
  lateFineType?: LateFineType;
  lateFineAmount?: number;
  fineStartDay?: number;
  fineEndDay?: number | 'last_day';
  dueDayOfMonth?: number;
}): string {
  const fineType: LateFineType = config?.lateFineType || 'per_day';
  const fineAmount = config?.lateFineAmount !== undefined ? Number(config.lateFineAmount) : 50;
  if (fineType === 'disabled' || fineAmount <= 0) {
    return 'Disabled (PKR 0)';
  }
  const startDay =
    config?.fineStartDay !== undefined
      ? Math.max(1, Math.min(31, Number(config.fineStartDay)))
      : Math.min(31, (config?.dueDayOfMonth || 10) + 1);
  const endLabel =
    config?.fineEndDay === 'last_day' || config?.fineEndDay === undefined
      ? 'Last Day'
      : formatOrdinalDay(Number(config.fineEndDay));
  const windowText = `${formatOrdinalDay(startDay)} – ${endLabel}`;

  if (fineType === 'per_day') {
    return `PKR ${fineAmount.toLocaleString()}/day (${windowText})`;
  }
  if (fineType === 'per_week') {
    return `PKR ${fineAmount.toLocaleString()}/week (${windowText})`;
  }
  return `PKR ${fineAmount.toLocaleString()} Fixed (${windowText})`;
}

/**
 * CRITICAL MATH RULE:
 * Computes a single billing month's late days and late fine, strictly clamped between
 * `[fineStartDate, fineEndDate]` WITHIN that specific billing month.
 * A month's late fine NEVER extends or accumulates into the following months!
 */
export function calculateCappedMonthlyLateFine(params: {
  dueDate: string;
  monthKey?: string;
  referenceDateStr?: string;
  rawPending: number;
  fineType?: LateFineType;
  fineAmount?: number;
  fineStartDay?: number;
  fineEndDay?: number | 'last_day';
  waiveLateFine?: boolean;
  waiveFullFee?: boolean;
}): {
  lateFine: number;
  lateDays: number;
  maxPossibleDaysInMonth: number;
  fineStartDate: string;
  fineEndDate: string;
  isCappedAtMonthEnd: boolean;
  fineSummaryLabel: string;
} {
  const refStr = params.referenceDateStr || getLocalISODate();
  const billingMonthKey = (params.monthKey || params.dueDate || refStr).slice(0, 7);
  const [yStr, mStr] = billingMonthKey.split('-');
  const year = parseInt(yStr || '2026', 10) || 2026;
  const month = parseInt(mStr || '11', 10) || 11;
  const lastDayOfMonth = new Date(year, month, 0).getDate();

  const rawDueDay = parseInt((params.dueDate || '').split('-')[2] || '10', 10) || 10;
  const dueDay = Math.max(1, Math.min(lastDayOfMonth, rawDueDay));

  const startDay =
    params.fineStartDay !== undefined && Number.isFinite(Number(params.fineStartDay))
      ? Math.max(1, Math.min(lastDayOfMonth, Math.floor(Number(params.fineStartDay))))
      : Math.min(lastDayOfMonth, dueDay + 1);

  const endDay =
    params.fineEndDay === 'last_day' || params.fineEndDay === undefined || params.fineEndDay === null
      ? lastDayOfMonth
      : Math.max(startDay, Math.min(lastDayOfMonth, Math.floor(Number(params.fineEndDay))));

  const fineStartDate = `${billingMonthKey}-${String(startDay).padStart(2, '0')}`;
  const fineEndDate = `${billingMonthKey}-${String(endDay).padStart(2, '0')}`;
  const maxPossibleDaysInMonth = Math.max(0, endDay - startDay + 1);

  const fineType: LateFineType = params.fineType || 'per_day';
  const parsedFine = Number(params.fineAmount);
  const fineAmount =
    params.fineAmount === undefined
      ? 50
      : Number.isFinite(parsedFine)
        ? Math.max(0, Math.round(parsedFine))
        : 0;
  const fineSummaryLabel = formatClassLateFineSummary({
    lateFineType: fineType,
    lateFineAmount: fineAmount,
    fineStartDay: startDay,
    fineEndDay: params.fineEndDay ?? 'last_day',
    dueDayOfMonth: dueDay,
  });

  // Compute lateDays strictly clamped within [fineStartDate, fineEndDate] of this billing month
  let lateDays = 0;
  let isCappedAtMonthEnd = false;

  if (refStr > params.dueDate && refStr >= fineStartDate) {
    isCappedAtMonthEnd = refStr > fineEndDate;
    const effectiveRefStr = isCappedAtMonthEnd ? fineEndDate : refStr;
    const effectiveDay = parseInt(effectiveRefStr.split('-')[2] || String(endDay), 10) || endDay;
    lateDays = Math.max(0, Math.min(maxPossibleDaysInMonth, effectiveDay - startDay + 1));
  }

  if (
    params.rawPending <= 0 ||
    params.waiveLateFine ||
    params.waiveFullFee ||
    fineType === 'disabled' ||
    fineAmount <= 0 ||
    lateDays <= 0
  ) {
    return {
      lateFine: 0,
      lateDays,
      maxPossibleDaysInMonth,
      fineStartDate,
      fineEndDate,
      isCappedAtMonthEnd,
      fineSummaryLabel,
    };
  }

  let lateFine = 0;
  if (fineType === 'per_day') {
    lateFine = lateDays * fineAmount;
  } else if (fineType === 'per_week') {
    lateFine = Math.ceil(lateDays / 7) * fineAmount;
  } else if (fineType === 'fixed') {
    lateFine = fineAmount;
  }

  return {
    lateFine,
    lateDays,
    maxPossibleDaysInMonth,
    fineStartDate,
    fineEndDate,
    isCappedAtMonthEnd,
    fineSummaryLabel,
  };
}

/**
 * Generates or updates a 12-month fee breakdown for Month-Wise Fee Division,
 * dynamically ordered starting from `sessionStartMonth` (1..12) and `sessionStartYear`.
 */
export function generateMonthlyFeeBreakdown(
  monthlyAmount: number,
  specificDueDate: string,
  existingBreakdown?: MonthlyFeeRecord[],
  referenceDateStr?: string,
  targetMonthOnlyKey?: string,
  sessionOptions?: {
    sessionStartYear?: number;
    sessionStartMonth?: number;
  }
): MonthlyFeeRecord[] {
  const refStr = referenceDateStr || getLocalISODate();
  const safeDue = specificDueDate || `${refStr.slice(0, 7)}-10`;
  const parts = safeDue.split('-');
  const dueYear = parseInt(parts[0] || '2026', 10) || 2026;
  const rawDay = parseInt(parts[2] || '10', 10) || 10;
  const specificMonthKey = safeDue.slice(0, 7);

  const sessionStartMonth = Math.max(
    1,
    Math.min(12, Math.floor(Number(sessionOptions?.sessionStartMonth) || 1))
  );
  const sessionStartYear =
    sessionOptions?.sessionStartYear ??
    resolveSessionStartYearForMonth(specificMonthKey, sessionStartMonth) ??
    dueYear;

  const monthList = getAcademicMonthOptions(sessionStartYear, sessionStartMonth);
  const baseMonthly = Math.max(0, Math.round(monthlyAmount || 0));

  return monthList.map((mOpt, idx) => {
    const { monthKey, label: monthLabel, year: mYear, monthNumber } = mOpt;
    const existing = existingBreakdown?.find(m => m.monthKey === monthKey);
    const maxDaysInMonth = new Date(mYear, monthNumber, 0).getDate();
    const clampedDay = Math.max(1, Math.min(maxDaysInMonth, rawDay));
    const computedDueDate = `${mYear}-${String(monthNumber).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;

    let dueDate = computedDueDate;
    if (targetMonthOnlyKey) {
      if (monthKey === targetMonthOnlyKey) {
        dueDate = safeDue;
      } else if (existing?.dueDate) {
        dueDate = existing.dueDate;
      }
    } else if (monthKey === specificMonthKey) {
      dueDate = safeDue;
    }

    const waiveFullFee = Boolean(existing?.waiveFullFee);
    const waiveLateFine = Boolean(existing?.waiveLateFine);
    const discountType = existing?.discountType;
    const discountValue = existing?.discountValue || 0;
    const discountScope = existing?.discountScope;
    const discountReason = existing?.discountReason;
    const waiverReason = existing?.waiverReason;

    let discountAmount = 0;
    if (waiveFullFee) {
      discountAmount = baseMonthly;
    } else if (discountValue > 0) {
      discountAmount =
        discountType === 'PERCENT'
          ? Math.round((baseMonthly * Math.min(100, discountValue)) / 100)
          : Math.min(baseMonthly, Math.round(discountValue));
    }

    const amount = waiveFullFee ? 0 : Math.max(0, baseMonthly - discountAmount);
    const paidAmount = existing ? Math.min(amount, Math.max(0, existing.paidAmount || 0)) : 0;
    const activation = evaluateDueDateActivation(dueDate, refStr);

    let status: MonthlyFeeRecord['status'] = 'Pending';
    if (waiveFullFee || (baseMonthly > 0 && amount === 0) || (amount > 0 && paidAmount >= amount)) {
      status = 'Paid';
    } else if (activation.isPastDue && amount > paidAmount) {
      status = 'Overdue';
    } else if (paidAmount > 0) {
      status = 'Partial';
    } else {
      status = 'Pending';
    }

    return {
      monthKey,
      monthLabel,
      monthIndex: idx,
      baseAmount: baseMonthly,
      amount,
      paidAmount,
      dueDate,
      status,
      paidDate: existing?.paidDate,
      receiptId: existing?.receiptId,
      discountType,
      discountValue,
      discountAmount,
      discountScope,
      discountReason,
      waiveLateFine,
      waiveFullFee,
      waiverReason,
    };
  });
}

/**
 * Applies a student-specific fee waiver ("Waive Late Fine" / "Waive Full Fee")
 * and/or custom discount (PKR or %, scoped to "single_month" or "academic_year")
 * with an optional reason to a student's FeeInvoice.
 */
export function applyStudentFeeAdjustment(
  invoice: FeeInvoice,
  adjustment: {
    targetMonthKey?: string;
    waiveLateFine?: boolean;
    waiveFullFee?: boolean;
    discountType?: StudentDiscountType;
    discountValue?: number;
    discountScope?: StudentDiscountScope;
    reason?: string;
  },
  sessionOptions?: {
    sessionStartYear?: number;
    sessionStartMonth?: number;
    referenceDateStr?: string;
  }
): FeeInvoice {
  const refStr = sessionOptions?.referenceDateStr || getLocalISODate();
  const targetMonthKey = adjustment.targetMonthKey || getCurrentMonthKey();
  const waiveLateFine = Boolean(adjustment.waiveLateFine);
  const waiveFullFee = Boolean(adjustment.waiveFullFee);
  const discountType: StudentDiscountType = adjustment.discountType || 'PKR';
  const discountScope: StudentDiscountScope = adjustment.discountScope || 'single_month';
  const baseMonthly =
    invoice.baseMonthlyAmount && invoice.baseMonthlyAmount > 0
      ? invoice.baseMonthlyAmount
      : invoice.monthlyAmount && invoice.monthlyAmount > 0
        ? invoice.monthlyAmount
        : invoice.totalAmount >= 12000
          ? Math.round(invoice.totalAmount / 12)
          : Math.round((invoice.netAmount || 60000) / 12);

  const initialBreakdown =
    invoice.monthlyBreakdown && invoice.monthlyBreakdown.length === 12
      ? invoice.monthlyBreakdown
      : generateMonthlyFeeBreakdown(
          baseMonthly,
          invoice.dueDate || `${targetMonthKey}-10`,
          undefined,
          refStr,
          undefined,
          sessionOptions
        );

  const cleanReason = (adjustment.reason || '').trim() || undefined;
  const rawDiscVal = Number(adjustment.discountValue);
  const clampedDiscVal = Number.isFinite(rawDiscVal) ? Math.max(0, rawDiscVal) : 0;
  const safeDiscVal = discountType === 'PERCENT' ? Math.min(100, clampedDiscVal) : clampedDiscVal;
  const isYearScope = discountScope === 'academic_year';

  const updatedBreakdown: MonthlyFeeRecord[] = initialBreakdown.map(m => {
    const isTargetMonth = m.monthKey === targetMonthKey;
    const mBase = m.baseAmount && m.baseAmount > 0 ? m.baseAmount : baseMonthly;

    // 1. Update Waive Late Fine (for target month, or all months if year scope & full waiver)
    const nextWaiveLateFine = isTargetMonth
      ? waiveLateFine || waiveFullFee
      : Boolean(m.waiveLateFine);

    // 2. Update Waive Full Fee
    const nextWaiveFullFee = isTargetMonth
      ? waiveFullFee
      : isYearScope && waiveFullFee
        ? true
        : !isTargetMonth && invoice.waiveFullFee && !waiveFullFee
          ? false
          : Boolean(m.waiveFullFee);

    // 3. Update Custom Discount (Single Month vs Entire Academic Session / Year)
    let nextDiscType: StudentDiscountType | undefined = m.discountType;
    let nextDiscVal: number =
      m.discountType === 'PERCENT'
        ? Math.min(100, Math.max(0, m.discountValue || 0))
        : Math.max(0, m.discountValue || 0);
    let nextDiscScope: StudentDiscountScope | undefined = m.discountScope;
    let nextDiscReason: string | undefined = m.discountReason;

    if (isYearScope) {
      nextDiscType = safeDiscVal > 0 ? discountType : undefined;
      nextDiscVal = safeDiscVal;
      nextDiscScope = safeDiscVal > 0 ? 'academic_year' : undefined;
      nextDiscReason = safeDiscVal > 0 ? cleanReason : undefined;
    } else if (isTargetMonth) {
      nextDiscType = safeDiscVal > 0 ? discountType : undefined;
      nextDiscVal = safeDiscVal;
      nextDiscScope = safeDiscVal > 0 ? 'single_month' : undefined;
      nextDiscReason = safeDiscVal > 0 ? cleanReason : undefined;
    } else if (m.discountScope === 'academic_year') {
      // Switching from academic_year to single_month clears the recurring discount on non-target months
      nextDiscType = undefined;
      nextDiscVal = 0;
      nextDiscScope = undefined;
      nextDiscReason = undefined;
    }

    let nextDiscAmount = 0;
    if (nextWaiveFullFee) {
      nextDiscAmount = mBase;
    } else if (nextDiscVal > 0) {
      nextDiscAmount =
        nextDiscType === 'PERCENT'
          ? Math.round((mBase * Math.min(100, nextDiscVal)) / 100)
          : Math.min(mBase, Math.round(nextDiscVal));
    }

    const nextAmount = nextWaiveFullFee ? 0 : Math.max(0, mBase - nextDiscAmount);
    const nextPaid = Math.min(nextAmount, Math.max(0, m.paidAmount || 0));
    const activation = evaluateDueDateActivation(m.dueDate, refStr);

    let nextStatus: MonthlyFeeRecord['status'] = 'Pending';
    if (nextWaiveFullFee || (mBase > 0 && nextAmount === 0) || (nextAmount > 0 && nextPaid >= nextAmount)) {
      nextStatus = 'Paid';
    } else if (activation.isPastDue && nextAmount > nextPaid) {
      nextStatus = 'Overdue';
    } else if (nextPaid > 0) {
      nextStatus = 'Partial';
    } else {
      nextStatus = 'Pending';
    }

    const nextWaiverReason =
      isTargetMonth && (nextWaiveLateFine || nextWaiveFullFee)
        ? cleanReason
        : isYearScope && nextWaiveFullFee
          ? cleanReason
          : m.waiverReason;

    return {
      ...m,
      baseAmount: mBase,
      amount: nextAmount,
      paidAmount: nextPaid,
      status: nextStatus,
      discountType: nextDiscType,
      discountValue: nextDiscVal,
      discountAmount: nextDiscAmount,
      discountScope: nextDiscScope,
      discountReason: nextDiscReason,
      waiveLateFine: nextWaiveLateFine,
      waiveFullFee: nextWaiveFullFee,
      waiverReason: nextWaiverReason,
    };
  });

  const totalAnnualBase = updatedBreakdown.reduce((sum, m) => sum + (m.baseAmount || baseMonthly), 0);
  const totalAnnualNet = updatedBreakdown.reduce((sum, m) => sum + m.amount, 0);
  const totalAnnualDiscount = Math.max(0, totalAnnualBase - totalAnnualNet);
  const totalPaid = updatedBreakdown.reduce((sum, m) => sum + m.paidAmount, 0);
  const targetRec =
    updatedBreakdown.find(m => m.monthKey === targetMonthKey) || updatedBreakdown[0];

  // Preserve already-paid installments & redistribute only the remaining unpaid balance across unpaid installments
  const existingInstallments = invoice.installments && invoice.installments.length > 0 ? invoice.installments : null;
  let updatedInstallments: FeeInstallment[];
  if (existingInstallments) {
    const paidInstallmentsTotal = existingInstallments
      .filter(inst => inst.status === 'Paid')
      .reduce((sum, inst) => sum + (inst.paidAmount ?? inst.amount), 0);
    const unpaidIndices = existingInstallments
      .map((inst, idx) => (inst.status !== 'Paid' ? idx : -1))
      .filter(idx => idx >= 0);

    if (unpaidIndices.length === 0) {
      updatedInstallments = existingInstallments.map(inst => ({ ...inst }));
    } else {
      const remainingNet = Math.max(0, totalAnnualNet - paidInstallmentsTotal);
      const perUnpaidBase = Math.floor((remainingNet / unpaidIndices.length) * 100) / 100;
      let distributed = 0;

      updatedInstallments = existingInstallments.map((inst, idx) => {
        if (inst.status === 'Paid') {
          return { ...inst };
        }
        const pos = unpaidIndices.indexOf(idx);
        const isLastUnpaid = pos === unpaidIndices.length - 1;
        const nextInstAmount = isLastUnpaid
          ? Math.round((remainingNet - distributed) * 100) / 100
          : perUnpaidBase;
        distributed += nextInstAmount;

        const existingPaidPart = Math.min(nextInstAmount, Math.max(0, inst.paidAmount || 0));
        const instAct = evaluateDueDateActivation(inst.dueDate, refStr);
        const nextInstStatus: FeeInstallment['status'] =
          nextInstAmount <= 0 || existingPaidPart >= nextInstAmount
            ? 'Paid'
            : instAct.isPastDue
              ? 'Overdue'
              : 'Pending';

        return {
          ...inst,
          amount: nextInstAmount,
          paidAmount: existingPaidPart > 0 ? existingPaidPart : inst.paidAmount,
          status: nextInstStatus,
        };
      });
    }
  } else {
    updatedInstallments = generateFeeInstallments(
      totalAnnualNet,
      3,
      invoice.dueDate || targetRec.dueDate,
      30
    );
  }

  return {
    ...invoice,
    baseMonthlyAmount: baseMonthly,
    monthlyAmount: isYearScope ? targetRec.amount : baseMonthly,
    monthlyBreakdown: updatedBreakdown,
    totalAmount: totalAnnualBase,
    discount: totalAnnualDiscount,
    netAmount: totalAnnualNet,
    paidAmount: totalPaid,
    status: targetRec.status,
    studentDiscountType: safeDiscVal > 0 ? discountType : undefined,
    studentDiscountValue: safeDiscVal > 0 ? safeDiscVal : undefined,
    studentDiscountScope: safeDiscVal > 0 ? discountScope : undefined,
    studentDiscountReason: cleanReason,
    waiveLateFine,
    waiveFullFee: isYearScope && waiveFullFee ? true : false,
    waiverReason: cleanReason,
    installments: updatedInstallments,
  };
}

/**
 * Computes active period metrics for an invoice:
 * - In 'monthly' mode (default), returns the billed, paid, pending, due date, capped late fine,
 *   and student-specific discount/waiver badges for the specific selected month.
 * - In 'installment' mode, returns the installment schedule metrics and active installment due date.
 */
export function getInvoicePeriodMetrics(
  invoice: FeeInvoice,
  selectedMonthKey?: string,
  options?: {
    referenceDateStr?: string;
    autoLateFineEnabled?: boolean;
    lateFineRate?: number;
    classFeeStructure?: ClassFeeStructure;
    sessionStartYear?: number;
    sessionStartMonth?: number;
  }
) {
  const refStr = options?.referenceDateStr || getLocalISODate();
  const activeMonthKey = selectedMonthKey || getCurrentMonthKey();
  const billingMode: FeeBillingMode = invoice.billingMode || 'monthly';
  const defaultMonthly =
    invoice.baseMonthlyAmount && invoice.baseMonthlyAmount > 0
      ? invoice.baseMonthlyAmount
      : invoice.monthlyAmount && invoice.monthlyAmount > 0
        ? invoice.monthlyAmount
        : invoice.netAmount >= 12000
          ? Math.round(invoice.netAmount / 12)
          : invoice.netAmount;

  const sessionStartMonth = options?.sessionStartMonth || 1;
  const sessionStartYear =
    options?.sessionStartYear ??
    resolveSessionStartYearForMonth(activeMonthKey, sessionStartMonth);

  const expectedFirstMonthKey = `${sessionStartYear}-${String(sessionStartMonth).padStart(2, '0')}`;
  const hasMatchingSessionBreakdown =
    invoice.monthlyBreakdown &&
    invoice.monthlyBreakdown.length === 12 &&
    (options?.sessionStartMonth === undefined ||
      invoice.monthlyBreakdown[0]?.monthKey === expectedFirstMonthKey ||
      invoice.monthlyBreakdown.some(m => m.monthKey === activeMonthKey));

  const breakdown = hasMatchingSessionBreakdown
    ? invoice.monthlyBreakdown!
    : generateMonthlyFeeBreakdown(
        defaultMonthly,
        invoice.dueDate || `${activeMonthKey}-10`,
        invoice.monthlyBreakdown,
        refStr,
        undefined,
        { sessionStartYear, sessionStartMonth }
      );

  // Resolve Late Fine configuration from ClassFeeStructure (or fallback options)
  const struct = options?.classFeeStructure;
  const resolvedFineType: LateFineType = struct?.lateFineType
    ? struct.lateFineType
    : options?.autoLateFineEnabled === false
      ? 'disabled'
      : 'per_day';
  const resolvedFineAmount: number =
    struct?.lateFineAmount !== undefined
      ? struct.lateFineAmount
      : options?.lateFineRate !== undefined
        ? options.lateFineRate
        : 50;

  if (billingMode === 'monthly') {
    const monthRecord =
      breakdown.find(m => m.monthKey === activeMonthKey) ||
      breakdown[0];

    const baseAmount =
      monthRecord.baseAmount && monthRecord.baseAmount > 0
        ? monthRecord.baseAmount
        : defaultMonthly;
    const isFullFeeWaived = Boolean(monthRecord.waiveFullFee || invoice.waiveFullFee);
    const isLateFineWaived = Boolean(monthRecord.waiveLateFine || isFullFeeWaived);
    const studentDiscountAmount = isFullFeeWaived
      ? baseAmount
      : monthRecord.discountAmount || Math.max(0, baseAmount - monthRecord.amount);

    const billedAmount = isFullFeeWaived ? 0 : monthRecord.amount;
    const paidAmount = monthRecord.paidAmount;
    const rawPending = Math.max(0, billedAmount - paidAmount);
    const dueDate = monthRecord.dueDate;
    const activation = evaluateDueDateActivation(dueDate, refStr);

    const cappedFineResult = calculateCappedMonthlyLateFine({
      dueDate,
      monthKey: monthRecord.monthKey,
      referenceDateStr: refStr,
      rawPending,
      fineType: resolvedFineType,
      fineAmount: resolvedFineAmount,
      fineStartDay: struct?.fineStartDay,
      fineEndDay: struct?.fineEndDay,
      waiveLateFine: isLateFineWaived,
      waiveFullFee: isFullFeeWaived,
    });

    const lateFine = cappedFineResult.lateFine;

    const allCustomFines = Array.isArray(invoice.customFines) ? invoice.customFines : [];
    const monthCustomFines = allCustomFines.filter(
      f => (f.monthKey || (f.date || '').slice(0, 7)) === monthRecord.monthKey
    );
    const unpaidCustomFinesTotal = monthCustomFines
      .filter(f => f.status !== 'Paid')
      .reduce((sum, f) => sum + Math.max(0, Number(f.amount) || 0), 0);
    const paidCustomFinesTotal = monthCustomFines
      .filter(f => f.status === 'Paid')
      .reduce((sum, f) => sum + Math.max(0, Number(f.amount) || 0), 0);
    const customFinesTotal = unpaidCustomFinesTotal + paidCustomFinesTotal;

    const pendingAmount = rawPending + lateFine + unpaidCustomFinesTotal;

    let status: FeeInvoice['status'] = 'Pending';
    const isBaseCleared =
      isFullFeeWaived ||
      (baseAmount > 0 && billedAmount === 0) ||
      (rawPending <= 0 && billedAmount > 0);
    if (isBaseCleared && unpaidCustomFinesTotal <= 0) {
      status = 'Paid';
    } else if (activation.isPastDue && (rawPending > 0 || unpaidCustomFinesTotal > 0)) {
      status = 'Overdue';
    } else if (paidAmount > 0 || paidCustomFinesTotal > 0 || (isBaseCleared && unpaidCustomFinesTotal > 0)) {
      status = 'Partial';
    } else {
      status = 'Pending';
    }

    let studentDiscountBadge: string | null = null;
    if (isFullFeeWaived) {
      studentDiscountBadge = '100% Fee Waived';
    } else if (studentDiscountAmount > 0) {
      const scopeTag =
        monthRecord.discountScope === 'academic_year' ||
        invoice.studentDiscountScope === 'academic_year'
          ? 'Session'
          : 'Month';
      const pctTag =
        monthRecord.discountType === 'PERCENT' && monthRecord.discountValue
          ? `${monthRecord.discountValue}% • `
          : '';
      studentDiscountBadge = `-${formatPKR(studentDiscountAmount)} (${pctTag}${scopeTag})`;
    }

    const studentDiscountReason =
      monthRecord.discountReason ||
      monthRecord.waiverReason ||
      invoice.studentDiscountReason ||
      invoice.waiverReason;

    return {
      billingMode: 'monthly' as const,
      periodLabel: monthRecord.monthLabel,
      monthKey: monthRecord.monthKey,
      baseAmount,
      baseBilledAmount: baseAmount,
      billedAmount,
      paidAmount,
      rawPending,
      lateFine,
      monthCustomFines,
      unpaidCustomFinesTotal,
      paidCustomFinesTotal,
      customFinesTotal,
      pendingAmount,
      dueDate,
      status,
      isDueActivated: activation.isActivated,
      isDueToday: activation.isDueToday,
      isPastDue: activation.isPastDue,
      // Strictly clamp daysPastDue to the billing month's capped late window so July never shows 129 days overdue!
      daysPastDue: activation.isPastDue
        ? Math.max(1, cappedFineResult.lateDays)
        : 0,
      isCappedAtMonthEnd: cappedFineResult.isCappedAtMonthEnd,
      lateFineRuleSummary: cappedFineResult.fineSummaryLabel,
      isLateFineWaived,
      isFullFeeWaived,
      studentDiscountAmount,
      studentDiscountType: monthRecord.discountType || invoice.studentDiscountType,
      studentDiscountValue: monthRecord.discountValue || invoice.studentDiscountValue || 0,
      studentDiscountScope: monthRecord.discountScope || invoice.studentDiscountScope,
      studentDiscountBadge,
      studentDiscountReason,
      monthRecord,
      monthlyBreakdown: breakdown,
    };
  }

  // Installment Mode
  const baseAmount = invoice.totalAmount || invoice.netAmount;
  const isFullFeeWaived = Boolean(invoice.waiveFullFee);
  const isLateFineWaived = Boolean(invoice.waiveLateFine || isFullFeeWaived);
  const billedAmount = isFullFeeWaived ? 0 : invoice.netAmount;
  const paidAmount = invoice.paidAmount;
  const rawPending = Math.max(0, billedAmount - paidAmount);
  const nextUnpaidInst = (invoice.installments || []).find(inst => inst.status !== 'Paid');
  const dueDate = nextUnpaidInst?.dueDate || invoice.dueDate || refStr;
  const activation = evaluateDueDateActivation(dueDate, refStr);

  const cappedFineResult = calculateCappedMonthlyLateFine({
    dueDate,
    monthKey: dueDate.slice(0, 7),
    referenceDateStr: refStr,
    rawPending,
    fineType: resolvedFineType,
    fineAmount: resolvedFineAmount,
    fineStartDay: struct?.fineStartDay,
    fineEndDay: struct?.fineEndDay,
    waiveLateFine: isLateFineWaived,
    waiveFullFee: isFullFeeWaived,
  });

  const lateFine =
    rawPending > 0 && activation.isPastDue
      ? cappedFineResult.lateFine
      : isLateFineWaived
        ? 0
        : invoice.lateFineApplied || 0;

  const allCustomFines = Array.isArray(invoice.customFines) ? invoice.customFines : [];
  const unpaidCustomFinesTotal = allCustomFines
    .filter(f => f.status !== 'Paid')
    .reduce((sum, f) => sum + Math.max(0, Number(f.amount) || 0), 0);
  const paidCustomFinesTotal = allCustomFines
    .filter(f => f.status === 'Paid')
    .reduce((sum, f) => sum + Math.max(0, Number(f.amount) || 0), 0);
  const customFinesTotal = unpaidCustomFinesTotal + paidCustomFinesTotal;

  const pendingAmount = rawPending + lateFine + unpaidCustomFinesTotal;

  let status: FeeInvoice['status'] = 'Pending';
  const isBaseCleared =
    isFullFeeWaived ||
    (baseAmount > 0 && billedAmount === 0) ||
    (rawPending <= 0 && billedAmount > 0);
  if (isBaseCleared && unpaidCustomFinesTotal <= 0) {
    status = 'Paid';
  } else if (activation.isPastDue && (rawPending > 0 || unpaidCustomFinesTotal > 0)) {
    status = 'Overdue';
  } else if (paidAmount > 0 || paidCustomFinesTotal > 0 || (isBaseCleared && unpaidCustomFinesTotal > 0)) {
    status = 'Partial';
  } else {
    status = 'Pending';
  }

  const studentDiscountAmount = isFullFeeWaived
    ? baseAmount
    : Math.max(0, baseAmount - billedAmount);
  const studentDiscountBadge = isFullFeeWaived
    ? '100% Fee Waived'
    : studentDiscountAmount > 0
      ? `-${formatPKR(studentDiscountAmount)} (Session)`
      : null;

  return {
    billingMode: 'installment' as const,
    periodLabel: `${invoice.installments?.length || 1} Installment Plan`,
    monthKey: activeMonthKey,
    baseAmount,
    baseBilledAmount: baseAmount,
    billedAmount,
    paidAmount,
    rawPending,
    lateFine,
    monthCustomFines: allCustomFines,
    unpaidCustomFinesTotal,
    paidCustomFinesTotal,
    customFinesTotal,
    pendingAmount,
    dueDate,
    status,
    isDueActivated: activation.isActivated,
    isDueToday: activation.isDueToday,
    isPastDue: activation.isPastDue,
    daysPastDue: activation.isPastDue ? Math.max(1, cappedFineResult.lateDays) : 0,
    isCappedAtMonthEnd: cappedFineResult.isCappedAtMonthEnd,
    lateFineRuleSummary: cappedFineResult.fineSummaryLabel,
    isLateFineWaived,
    isFullFeeWaived,
    studentDiscountAmount,
    studentDiscountType: invoice.studentDiscountType,
    studentDiscountValue: invoice.studentDiscountValue || 0,
    studentDiscountScope: invoice.studentDiscountScope,
    studentDiscountBadge,
    studentDiscountReason: invoice.studentDiscountReason || invoice.waiverReason,
    monthRecord: undefined,
    monthlyBreakdown: breakdown,
  };
}

/**
 * Calculates late fine for an overdue invoice (strictly capped within its billing month).
 */
export function calculateLateFine(
  invoice: Pick<FeeInvoice, 'dueDate' | 'status' | 'netAmount' | 'paidAmount'>,
  finePerDay = 250,
  currentDateStr?: string
): number {
  if (invoice.status === 'Paid') return 0;
  const remaining = invoice.netAmount - invoice.paidAmount;
  if (remaining <= 0) return 0;

  return calculateCappedMonthlyLateFine({
    dueDate: invoice.dueDate,
    monthKey: (invoice.dueDate || '').slice(0, 7),
    referenceDateStr: currentDateStr,
    rawPending: remaining,
    fineType: 'per_day',
    fineAmount: finePerDay,
  }).lateFine;
}

function parseCsvRowsRfc4180(csvContent: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < csvContent.length; i++) {
    const ch = csvContent[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < csvContent.length && csvContent[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(current.trim());
      current = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && i + 1 < csvContent.length && csvContent[i + 1] === '\n') {
        i++;
      }
      row.push(current.trim());
      if (row.some(cell => cell.length > 0)) {
        rows.push(row);
      }
      row = [];
      current = '';
    } else {
      current += ch;
    }
  }

  row.push(current.trim());
  if (row.some(cell => cell.length > 0)) {
    rows.push(row);
  }
  return rows;
}

/**
 * RFC 4180 compliant CSV parser for student imports (supports quoted fields with embedded commas and newlines).
 */
export function parseStudentCsv(csvContent: string): {
  success: boolean;
  students: {
    fullName: string;
    rollId: string;
    className: string;
    section: string;
    gender: 'Male' | 'Female' | 'Other';
    guardianName: string;
    guardianPhone: string;
    guardianEmail: string;
  }[];
  errors: string[];
} {
  const rows = parseCsvRowsRfc4180(csvContent || '');
  if (rows.length === 0) {
    return { success: false, students: [], errors: ['CSV content is empty.'] };
  }

  const results: {
    fullName: string;
    rollId: string;
    className: string;
    section: string;
    gender: 'Male' | 'Female' | 'Other';
    guardianName: string;
    guardianPhone: string;
    guardianEmail: string;
  }[] = [];
  const errors: string[] = [];

  let startIndex = 0;
  const headerJoined = rows[0].join(' ');
  if (/name/i.test(headerJoined) && /roll/i.test(headerJoined)) {
    startIndex = 1;
  }

  for (let i = startIndex; i < rows.length; i++) {
    const parts = rows[i];
    if (parts.length < 4) {
      errors.push(`Row ${i + 1}: Insufficient columns (expected at least Name, Roll ID, Class, Section).`);
      continue;
    }

    const [rawName, rollId, className, section, gender, gName, gPhone, gEmail] = parts;
    const name = (rawName || '').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();

    if (!name || !rollId) {
      errors.push(`Row ${i + 1}: Name and Roll ID are required.`);
      continue;
    }

    results.push({
      fullName: name,
      rollId,
      className: className || 'Grade 10-A',
      section: section || 'A',
      gender: (gender === 'Female' || gender === 'Other') ? gender : 'Male',
      guardianName: gName || 'Parent / Guardian',
      guardianPhone: gPhone || '',
      guardianEmail: gEmail || '',
    });
  }

  return {
    success: results.length > 0,
    students: results,
    errors,
  };
}

/**
 * Neutralizes CSV formula injection (CWE-1236) and formats cell values safely per RFC 4180.
 */
export function sanitizeCsvCell(val: string | number): string {
  let str = String(val ?? '');
  if (/^[\t\r\n]*[=+\-@]|^[\t\r\n]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Triggers a browser download of a formula-safe CSV file.
 */
export function exportToCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const csvRows = [
    headers.map(sanitizeCsvCell).join(','),
    ...rows.map(row => row.map(sanitizeCsvCell).join(',')),
  ];
  const csvContent = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csvRows.join('\n'));
  const link = document.createElement('a');
  link.setAttribute('href', csvContent);
  link.setAttribute('download', filename.endsWith('.csv') ? filename : `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Standard currency formatter for Pakistani Rupee (PKR).
 */
export function formatPKR(amount: number): string {
  return `PKR ${Math.round(amount || 0).toLocaleString()}`;
}

export function formatCurrency(amount: number, currency: string = 'PKR'): string {
  return `${currency} ${Math.round(amount || 0).toLocaleString()}`;
}

/**
 * Capitalizes each word in a student's name cleanly (e.g. "ali" -> "Ali", "muhammad ali" -> "Muhammad Ali").
 */
export function formatStudentDisplayName(rawName: string): string {
  const trimmed = (rawName || '').trim();
  if (!trimmed) return 'Unnamed Student';
  return trimmed
    .split(/\s+/)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}

/**
 * Formats an ISO date string ("YYYY-MM-DD") into a clean display date ("05 Nov 2026").
 */
export function formatDisplayDate(dateStr: string): string {
  if (!dateStr) return '—';
  const match = dateStr.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!match) return dateStr;
  const year = match[1];
  const monthIdx = Math.max(0, Math.min(11, parseInt(match[2], 10) - 1));
  const day = String(parseInt(match[3], 10)).padStart(2, '0');
  const shortMonth = MONTH_NAMES[monthIdx]?.slice(0, 3) || 'Jan';
  return `${day} ${shortMonth} ${year}`;
}

/**
 * Formats the secondary status line beneath the due date in the ledger table
 * (e.g. "5 days overdue", "Due today", "Settled on time", or "Due in 4 days").
 */
export function formatDueStatusSubtext(
  metrics: {
    status: string;
    isPastDue: boolean;
    isDueToday: boolean;
    daysPastDue: number;
    dueDate: string;
  },
  referenceDateStr?: string
): string {
  if (metrics.status === 'Paid') {
    return '';
  }
  if (metrics.isPastDue && metrics.daysPastDue > 0) {
    return `${metrics.daysPastDue} ${metrics.daysPastDue === 1 ? 'day' : 'days'} overdue`;
  }
  if (metrics.isDueToday) {
    return 'Due today';
  }
  const evalResult = evaluateDueDateActivation(metrics.dueDate, referenceDateStr);
  const daysUntil = Math.abs(evalResult.daysDiff);
  if (daysUntil > 0) {
    return `Due in ${daysUntil} ${daysUntil === 1 ? 'day' : 'days'}`;
  }
  return `Scheduled`;
}

/**
 * Computes live summary metrics for the Set Class Fee Structure modal,
 * dynamically adapting between Month-Wise Division and the Installment System.
 */
export function calculateClassStructureSummary(input: {
  billingMode: FeeBillingMode;
  monthlyTuitionFee: number;
  labFee?: number;
  examFee?: number;
  otherFee?: number;
  discount?: number;
  installmentCount?: number;
}): {
  netMonthly: number;
  annualTotal: number;
  installmentCount: number;
  perInstallment: number;
  primaryLabel: string;
  primaryFormatted: string;
  secondaryLabel: string;
  secondaryFormatted: string;
} {
  const netMonthly = Math.max(
    0,
    (Number(input.monthlyTuitionFee) || 0) +
      (Number(input.labFee) || 0) +
      (Number(input.examFee) || 0) +
      (Number(input.otherFee) || 0) -
      (Number(input.discount) || 0)
  );
  const annualTotal = netMonthly * 12;
  const count = Math.max(2, Math.min(12, Math.floor(Number(input.installmentCount) || 3)));
  const perInstallment = Math.round(annualTotal / count);

  if (input.billingMode === 'installment') {
    return {
      netMonthly,
      annualTotal,
      installmentCount: count,
      perInstallment,
      primaryLabel: `Per Installment (${count}x/Year)`,
      primaryFormatted: formatPKR(perInstallment),
      secondaryLabel: 'Annual Total',
      secondaryFormatted: formatPKR(annualTotal),
    };
  }

  return {
    netMonthly,
    annualTotal,
    installmentCount: count,
    perInstallment,
    primaryLabel: 'Monthly Fee (12x/Year)',
    primaryFormatted: formatPKR(netMonthly),
    secondaryLabel: 'Annual Total',
    secondaryFormatted: formatPKR(annualTotal),
  };
}

export interface TranscriptSubjectRow {
  id: string;
  subject: string;
  examName?: string;
  hasResult: boolean;
  maxMarks: number | null;
  marksObtained: number | null;
  percentage: number | null;
  grade: string;
  isPass: boolean;
  resultLabel: 'PASS' | 'FAIL' | 'No result announced yet';
  remarks?: string;
}

export const MIDDLE_LEVEL_SUBJECTS: string[] = [
  'English',
  'Urdu',
  'Mathematics',
  'General Science',
  'History',
  'Geography',
  'Islamiat (or Ethics for non-Muslim students)',
  'Tarjumat-ul-Quran Majeed',
  'Computer Education',
];

export const MATRIC_COMPULSORY_SUBJECTS: string[] = [
  'English',
  'Urdu',
  'Islamiat (or Ethics for non-Muslim students)',
  'Pakistan Studies',
  'Tarjumat-ul-Quran Majeed',
];

export const MATRIC_BIOLOGY_STREAM_ELECTIVES: string[] = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
];

export const MATRIC_COMPUTER_STREAM_ELECTIVES: string[] = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Computer Science',
];

export const MATRIC_BIOLOGY_ALL_SUBJECTS: string[] = [
  ...MATRIC_COMPULSORY_SUBJECTS,
  ...MATRIC_BIOLOGY_STREAM_ELECTIVES,
];

export const MATRIC_COMPUTER_ALL_SUBJECTS: string[] = [
  ...MATRIC_COMPULSORY_SUBJECTS,
  ...MATRIC_COMPUTER_STREAM_ELECTIVES,
];

export const MATRIC_ALL_SUBJECTS: string[] = [
  ...MATRIC_COMPULSORY_SUBJECTS,
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'Computer Science',
];

export const CLASS_CURRICULUM_SUBJECTS_MAP: Record<string, string[]> = {
  'playgroup (pg)': ['English Phonics', 'Numbers & Shapes', 'Urdu Oral', 'General Awareness', 'Art & Craft', 'Rhymes'],
  'nursery': ['English Reading & Tracing', 'Counting & Numbers', 'Urdu Qaida', 'Islamiyat Oral', 'Drawing & Coloring'],
  'kg': ['English', 'Mathematics', 'Urdu', 'General Knowledge', 'Islamiyat Oral', 'Art & Activity'],
  'prep': ['English', 'Mathematics', 'Urdu', 'General Knowledge', 'Islamiyat', 'Nazra Quran', 'Drawing'],
  'class 1': ['English', 'Mathematics', 'Urdu', 'General Knowledge', 'Islamiyat', 'Computer Basics', 'Arts'],
  'class 2': ['English', 'Mathematics', 'Urdu', 'General Knowledge', 'Islamiyat', 'Computer Basics', 'Arts'],
  'class 3': ['English', 'Mathematics', 'Urdu', 'General Science', 'Social Studies', 'Islamiyat', 'Computer'],
  'class 4': ['English', 'Mathematics', 'Urdu', 'General Science', 'Social Studies', 'Islamiyat', 'Computer'],
  'class 5': ['English', 'Mathematics', 'Urdu', 'General Science', 'Social Studies', 'Islamiyat', 'Computer'],
  'class 6': [...MIDDLE_LEVEL_SUBJECTS],
  'class 7': [...MIDDLE_LEVEL_SUBJECTS],
  'class 8': [...MIDDLE_LEVEL_SUBJECTS],
  'class 9': [...MATRIC_ALL_SUBJECTS],
  'class 10': [...MATRIC_ALL_SUBJECTS],
  'class 11 (fsc pre-medical)': ['Biology', 'Physics', 'Chemistry', 'English', 'Urdu', 'Islamiyat'],
  'class 11 (fsc pre-engineering)': ['Mathematics', 'Physics', 'Chemistry', 'English', 'Urdu', 'Islamiyat'],
  'class 11 (ics)': ['Computer Science', 'Mathematics', 'Physics', 'English', 'Urdu', 'Islamiyat'],
  'class 12 (fsc pre-medical)': ['Biology', 'Physics', 'Chemistry', 'English', 'Urdu', 'Pak Study'],
  'class 12 (fsc pre-engineering)': ['Mathematics', 'Physics', 'Chemistry', 'English', 'Urdu', 'Pak Study'],
  'class 12 (ics)': ['Computer Science', 'Mathematics', 'Physics', 'English', 'Urdu', 'Pak Study'],
  'bs / adp (semester 1)': ['Programming Fundamentals', 'Calculus', 'Functional English', 'Applied Physics', 'Islamic Studies'],
  'bs / adp (semester 2)': ['Object Oriented Programming', 'Multivariable Calculus', 'Communication Skills', 'Digital Logic Design', 'Pak Study'],
};

export const PRIMARY_GENERAL_SUBJECTS: string[] = [
  'English',
  'Mathematics',
  'Urdu',
  'General Science',
  'Social Studies',
  'Islamiyat',
  'Computer',
];

export const MATRIC_ARTS_STREAM_ELECTIVES: string[] = [
  'General Mathematics',
  'General Science',
  'Civics',
  'Education',
];

export const MATRIC_ARTS_ALL_SUBJECTS: string[] = [
  ...MATRIC_COMPULSORY_SUBJECTS,
  ...MATRIC_ARTS_STREAM_ELECTIVES,
];

/**
 * Detects whether a class name belongs to Primary (Classes 1-5), Middle Level (Classes 6-8),
 * Matriculation (Classes 9-10), or another grade level.
 */
export function getClassCurriculumLevel(className?: string): 'middle' | 'matric' | 'general' {
  const clean = (className || '').replace(/\s*-\s*sec(?:tion)?\s+[a-z0-9]+$/i, '').trim().toLowerCase();
  const numMatch = clean.match(/(?:class|grade|^)\s*(\d+)\b/i);
  if (numMatch) {
    const gradeNum = parseInt(numMatch[1], 10);
    if (gradeNum >= 6 && gradeNum <= 8) return 'middle';
    if (gradeNum === 9 || gradeNum === 10) return 'matric';
  }
  if (/\b(?:9th|10th|matric|ssc)\b/i.test(clean)) return 'matric';
  if (/\b(?:6th|7th|8th|middle)\b/i.test(clean)) return 'middle';
  return 'general';
}

/**
 * Returns the default CurriculumStreamType for a given class name:
 * - Classes 1 to 5: 'primary_general'
 * - Classes 6 to 8: 'middle_level'
 * - Classes 9 & 10: 'matric_biology' (default Matric stream, selectable per section)
 */
export function getDefaultSectionStream(className?: string): CurriculumStreamType {
  const clean = (className || '').replace(/\s*-\s*sec(?:tion)?\s+[a-z0-9]+$/i, '').trim().toLowerCase();
  const numMatch = clean.match(/(?:class|grade|^)\s*(\d+)\b/i);
  if (numMatch) {
    const gradeNum = parseInt(numMatch[1], 10);
    if (gradeNum >= 1 && gradeNum <= 5) return 'primary_general';
    if (gradeNum >= 6 && gradeNum <= 8) return 'middle_level';
    if (gradeNum === 9 || gradeNum === 10) return 'matric_biology';
  }
  if (/\b(?:9th|10th|matric|ssc)\b/i.test(clean)) return 'matric_biology';
  if (/\b(?:6th|7th|8th|middle)\b/i.test(clean)) return 'middle_level';
  if (/\b(?:1st|2nd|3rd|4th|5th|primary)\b/i.test(clean)) return 'primary_general';
  return 'primary_general';
}

export interface SectionStreamOption {
  value: CurriculumStreamType;
  label: string;
  shortBadge: string;
  books: string[];
}

export interface SectionStreamMeta {
  stream: CurriculumStreamType;
  streamLabel: string;
  shortBadge: string;
  books: string[];
  defaultBooks: string[];
  isMatric: boolean;
  isMiddle: boolean;
  isPrimary: boolean;
  availableStreams: SectionStreamOption[];
}

/**
 * Adds a custom subject to a section's book list, avoiding case-insensitive or compact-label duplicates.
 */
export function addSubjectToSectionList(currentBooks: string[], newSubjectRaw: string): string[] {
  const trimmed = (newSubjectRaw || '').trim();
  if (!trimmed) return [...currentBooks];

  // Auto-capitalize first letter of words if user typed lowercase (e.g. "arabic" -> "Arabic")
  const formatted =
    trimmed === trimmed.toLowerCase()
      ? trimmed
          .split(/\s+/)
          .map(w => w.charAt(0).toUpperCase() + w.slice(1))
          .join(' ')
      : trimmed;

  const normNew = formatted.toLowerCase();
  const compactNew = formatCompactSubjectLabel(formatted).toLowerCase();

  const alreadyExists = currentBooks.some(
    b =>
      b.trim().toLowerCase() === normNew ||
      formatCompactSubjectLabel(b).toLowerCase() === compactNew
  );
  if (alreadyExists) return [...currentBooks];
  return [...currentBooks, formatted];
}

/**
 * Removes a subject from a section's book list by raw name or compact label.
 */
export function removeSubjectFromSectionList(
  currentBooks: string[],
  subjectToRemove: string
): string[] {
  const targetNorm = (subjectToRemove || '').trim().toLowerCase();
  const targetCompact = formatCompactSubjectLabel(subjectToRemove).toLowerCase();
  return currentBooks.filter(
    b =>
      b.trim().toLowerCase() !== targetNorm &&
      formatCompactSubjectLabel(b).toLowerCase() !== targetCompact
  );
}

/**
 * Sanitizes a section's subject list to remove legacy duplicate bare "Science" when "General Science"
 * or "Computer Science" is present, and deduplicates by case-insensitive / compact label while preserving
 * all custom subjects added by the admin.
 */
export function sanitizeSectionSubjectList(subjects: string[], className?: string): string[] {
  if (!Array.isArray(subjects)) return [];
  const level = getClassCurriculumLevel(className);
  const hasSpecificScience = subjects.some(s => {
    const low = (s || '').trim().toLowerCase();
    return low === 'general science' || low === 'computer science';
  });

  const seenLower = new Set<string>();
  const seenCompact = new Set<string>();
  const cleanList: string[] = [];

  subjects.forEach(raw => {
    const trimmed = (raw || '').trim();
    if (!trimmed) return;
    const lower = trimmed.toLowerCase();
    if (
      lower === 'all subjects' ||
      lower === 'all_subjects' ||
      lower === 'biology all subjects' ||
      lower === 'computer all subjects' ||
      /^all subjects\s*\(/i.test(trimmed)
    ) {
      return;
    }
    // Remove accidental bare "Science" when "General Science" or Middle/Matric curriculum is used
    if (lower === 'science' && (hasSpecificScience || level === 'middle' || level === 'matric')) {
      return;
    }
    const compact = formatCompactSubjectLabel(trimmed).toLowerCase();
    if (!seenLower.has(lower) && !seenCompact.has(compact)) {
      seenLower.add(lower);
      seenCompact.add(compact);
      cleanList.push(trimmed);
    }
  });

  return cleanList;
}

/**
 * Resolves the Curriculum Track / Stream metadata and books for a specific Class & Section:
 * - Classes 1 to 5: "Primary General Curriculum"
 * - Classes 6 to 8: "Middle Level Curriculum (9 Books: English, Urdu, Mathematics, General Science, Computer Education, Islamiat, Tarjuma-tul-Quran, History & Geography)"
 * - Classes 9 & 10 (Matric):
 *   - "Science — Biology Stream" (Compulsory + Mathematics, Physics, Chemistry, Biology)
 *   - "Science — Computer Science (ICS) Stream" (Compulsory + Mathematics, Physics, Chemistry, Computer Science)
 *   - "Arts / Humanities Stream" (Compulsory + General Mathematics, General Science, Civics, Education)
 * - Supports per-section custom subject overrides (`customSectionSubjects`) when subjects are added or removed.
 */
export function getSectionStreamMeta(
  className?: string,
  assignedStream?: CurriculumStreamType,
  customClassSubjects?: string[],
  customSectionSubjects?: string[]
): SectionStreamMeta {
  const clean = (className || '').replace(/\s*-\s*sec(?:tion)?\s+[a-z0-9]+$/i, '').trim();
  const level = getClassCurriculumLevel(clean);
  const numMatch = clean.match(/(?:class|grade|^)\s*(\d+)\b/i);
  const gradeNum = numMatch ? parseInt(numMatch[1], 10) : 0;
  const isPrimary = (gradeNum >= 1 && gradeNum <= 5) || /\b(?:playgroup|nursery|kg|prep|primary)\b/i.test(clean);
  const isMiddle = level === 'middle';
  const isMatric = level === 'matric';

  const primaryBooks =
    CLASS_CURRICULUM_SUBJECTS_MAP[clean.toLowerCase()] ||
    (gradeNum >= 1 && gradeNum <= 5 ? CLASS_CURRICULUM_SUBJECTS_MAP[`class ${gradeNum}`] : null) ||
    PRIMARY_GENERAL_SUBJECTS;

  const primaryOption: SectionStreamOption = {
    value: 'primary_general',
    label: 'Primary General Curriculum',
    shortBadge: 'Primary General',
    books: [...primaryBooks],
  };

  const middleOption: SectionStreamOption = {
    value: 'middle_level',
    label:
      'Middle Level Curriculum (9 Books: English, Urdu, Mathematics, General Science, Computer Education, Islamiat, Tarjuma-tul-Quran, History & Geography)',
    shortBadge: 'Middle Level (9 Books)',
    books: [...MIDDLE_LEVEL_SUBJECTS],
  };

  const matricBioOption: SectionStreamOption = {
    value: 'matric_biology',
    label: 'Science — Biology Stream',
    shortBadge: 'Science — Biology Stream (9 Books)',
    books: [...MATRIC_BIOLOGY_ALL_SUBJECTS],
  };

  const matricCompOption: SectionStreamOption = {
    value: 'matric_computer',
    label: 'Science — Computer Science (ICS) Stream',
    shortBadge: 'Science — Computer Science (ICS) Stream (9 Books)',
    books: [...MATRIC_COMPUTER_ALL_SUBJECTS],
  };

  const matricArtsOption: SectionStreamOption = {
    value: 'matric_arts',
    label: 'Arts / Humanities Stream',
    shortBadge: 'Arts / Humanities Stream (9 Books)',
    books: [...MATRIC_ARTS_ALL_SUBJECTS],
  };

  const hasCustomSectionBooks = Array.isArray(customSectionSubjects);
  const sanitizedSectionBooks = hasCustomSectionBooks
    ? sanitizeSectionSubjectList(customSectionSubjects!, clean)
    : [];

  if (isMatric) {
    const availableStreams = [matricBioOption, matricCompOption, matricArtsOption];
    const activeOpt =
      availableStreams.find(s => s.value === assignedStream) || matricBioOption;
    const effectiveBooks = hasCustomSectionBooks
      ? sanitizedSectionBooks
      : [...activeOpt.books];
    return {
      stream: activeOpt.value,
      streamLabel: activeOpt.label,
      shortBadge: `${activeOpt.label} (${effectiveBooks.length} Books)`,
      books: effectiveBooks,
      defaultBooks: [...activeOpt.books],
      isMatric: true,
      isMiddle: false,
      isPrimary: false,
      availableStreams,
    };
  }

  if (isMiddle) {
    const effectiveBooks = hasCustomSectionBooks
      ? sanitizedSectionBooks
      : [...middleOption.books];
    return {
      stream: 'middle_level',
      streamLabel: middleOption.label,
      shortBadge: `Middle Level (${effectiveBooks.length} Books)`,
      books: effectiveBooks,
      defaultBooks: [...middleOption.books],
      isMatric: false,
      isMiddle: true,
      isPrimary: false,
      availableStreams: [middleOption],
    };
  }

  if (isPrimary) {
    const effectiveBooks = hasCustomSectionBooks
      ? sanitizedSectionBooks
      : [...primaryOption.books];
    return {
      stream: 'primary_general',
      streamLabel: primaryOption.label,
      shortBadge: primaryOption.shortBadge,
      books: effectiveBooks,
      defaultBooks: [...primaryOption.books],
      isMatric: false,
      isMiddle: false,
      isPrimary: true,
      availableStreams: [primaryOption],
    };
  }

  const fallbackBooks =
    customClassSubjects && customClassSubjects.length > 0
      ? sanitizeSectionSubjectList(customClassSubjects, clean)
      : getClassDefaultSubjects(clean);

  const generalOpt: SectionStreamOption = {
    value: assignedStream || 'primary_general',
    label: 'Primary General Curriculum',
    shortBadge: 'General Curriculum',
    books: [...fallbackBooks],
  };

  const effectiveBooks = hasCustomSectionBooks
    ? sanitizedSectionBooks
    : [...generalOpt.books];

  return {
    stream: generalOpt.value,
    streamLabel: generalOpt.label,
    shortBadge: generalOpt.shortBadge,
    books: effectiveBooks,
    defaultBooks: [...generalOpt.books],
    isMatric: false,
    isMiddle: false,
    isPrimary: true,
    availableStreams: [generalOpt],
  };
}

/**
 * Returns the curriculum subjects for a given class name.
 */
export function getClassDefaultSubjects(className?: string): string[] {
  const clean = (className || '').replace(/\s*-\s*sec(?:tion)?\s+[a-z0-9]+$/i, '').trim().toLowerCase();
  if (!clean) return [...MIDDLE_LEVEL_SUBJECTS];
  const level = getClassCurriculumLevel(clean);
  if (level === 'middle') return [...MIDDLE_LEVEL_SUBJECTS];
  if (level === 'matric') return [...MATRIC_ALL_SUBJECTS];

  if (CLASS_CURRICULUM_SUBJECTS_MAP[clean]) {
    return [...CLASS_CURRICULUM_SUBJECTS_MAP[clean]];
  }
  const numMatch = clean.match(/(?:class|grade)\s*(\d+)/i);
  if (numMatch) {
    const key = `class ${numMatch[1]}`;
    if (CLASS_CURRICULUM_SUBJECTS_MAP[key]) {
      return [...CLASS_CURRICULUM_SUBJECTS_MAP[key]];
    }
  }
  return [...MIDDLE_LEVEL_SUBJECTS];
}

export const MATRIC_COMMON_SCIENCE_SUBJECTS: string[] = [
  'Mathematics',
  'Physics',
  'Chemistry',
];

export const MATRIC_STREAM_ELECTIVE_SUBJECTS: string[] = [
  'Biology',
  'Computer Science',
];

/**
 * Shortens verbose curriculum book names into crisp UI pill labels
 * (e.g., "Islamiat (or Ethics for non-Muslim students)" -> "Islamiat / Ethics",
 *  "Tarjumat-ul-Quran Majeed" -> "Tarjuma-tul-Quran").
 */
export function formatCompactSubjectLabel(subject?: string): string {
  const raw = (subject || '').trim();
  if (!raw) return '';
  const lower = raw.toLowerCase();
  if (lower.includes('islamiat') || lower.includes('islamiyat')) {
    return 'Islamiat / Ethics';
  }
  if (lower.includes('tarjumat-ul-quran') || lower.includes('tarjuma-tul-quran')) {
    return 'Tarjuma-tul-Quran';
  }
  return raw;
}

/**
 * Formats subject names concisely for Master Broadsheet column headers so they never truncate
 * or require excessive horizontal scrolling (e.g., "Math", "Gen. Science", "Islamiat", "Tarjuma Quran", "Computer").
 */
export function formatBroadsheetColumnHeader(subject?: string): string {
  const raw = (subject || '').trim();
  if (!raw) return '';
  const lower = raw.toLowerCase();
  if (lower === 'mathematics' || lower === 'maths') {
    return 'Math';
  }
  if (lower === 'general mathematics') {
    return 'Gen. Math';
  }
  if (lower === 'general science' || lower === 'science') {
    return 'Gen. Science';
  }
  if (lower.includes('islamiat') || lower.includes('islamiyat')) {
    return 'Islamiat';
  }
  if (
    lower.includes('tarjumat-ul-quran') ||
    lower.includes('tarjuma-tul-quran') ||
    lower.includes('tarjuma quran')
  ) {
    return 'Tarjuma Quran';
  }
  if (lower.includes('computer')) {
    return 'Computer';
  }
  if (lower.includes('history') && lower.includes('geography')) {
    return 'Hist. & Geo.';
  }
  if (lower.includes('pakistan studies') || lower === 'pak studies') {
    return 'Pak. Studies';
  }
  return formatCompactSubjectLabel(raw);
}

/**
 * Formats a cohort's in-charge status cleanly for dropdowns ("Unassigned" instead of "Not assigned yet").
 */
export function formatCohortInChargeBadge(inChargeName?: string): string {
  const raw = (inChargeName || '').trim();
  if (
    !raw ||
    ['not assigned yet', 'unassigned', 'faculty in-charge', 'none', '-'].includes(raw.toLowerCase())
  ) {
    return 'Unassigned';
  }
  return raw;
}

/**
 * Resolves the effective subject list for a class, ensuring Classes 6-8 always have the 9 Middle Level books
 * and Classes 9-10 always have the Matriculation books, while removing redundant legacy aliases like bare "Science".
 */
export function getResolvedClassSubjects(className?: string, customClassSubjects?: string[]): string[] {
  const level = getClassCurriculumLevel(className);
  const canonical =
    level === 'middle'
      ? MIDDLE_LEVEL_SUBJECTS
      : level === 'matric'
        ? MATRIC_ALL_SUBJECTS
        : customClassSubjects && customClassSubjects.length > 0
          ? customClassSubjects
          : getClassDefaultSubjects(className);

  const legacyAliasSet = new Set([
    'history & geography',
    'islamiyat',
    'islamiat / ethics',
    'tarjuma-tul-quran',
    'pak study',
    'computer science',
    'science',
  ]);

  const seen = new Set<string>();
  const seenCompact = new Set<string>();
  const result: string[] = [];

  const pushUnique = (subj: string, isFromCanonical = false) => {
    const trimmed = (subj || '').trim();
    if (!trimmed) return;
    const lower = trimmed.toLowerCase();

    // Remove bare "Science" when "General Science" or "Computer Science" is part of the curriculum
    if (!isFromCanonical && lower === 'science') {
      return;
    }

    if ((level === 'middle' || level === 'matric') && !isFromCanonical && legacyAliasSet.has(lower)) {
      if (lower === 'computer science' && level === 'matric') {
        // Keep Computer Science for Matric
      } else {
        return;
      }
    }

    const compactKey = formatCompactSubjectLabel(trimmed).toLowerCase();
    if (!seen.has(lower) && !seenCompact.has(compactKey)) {
      seen.add(lower);
      seenCompact.add(compactKey);
      result.push(trimmed);
    }
  };

  canonical.forEach(s => pushUnique(s, true));
  if (customClassSubjects && customClassSubjects.length > 0) {
    customClassSubjects.forEach(s => pushUnique(s, false));
  }
  return result;
}

export interface ClassSubjectBundleOption {
  value: 'ALL_SUBJECTS' | 'BIOLOGY_ALL_SUBJECTS' | 'COMPUTER_ALL_SUBJECTS';
  label: string;
  shortLabel: string;
  subjects: string[];
  streamGroup: 'all' | 'biology' | 'computer';
}

export interface ClassSubjectSelectionConfig {
  level: 'middle' | 'matric' | 'general';
  isMiddle: boolean;
  isMatric: boolean;
  allSubjects: string[];
  bundleOptions: ClassSubjectBundleOption[];
  groups: {
    groupLabel: string;
    subjects: string[];
  }[];
}

/**
 * Builds the structured subject & stream selection configuration for any selected Class & Section.
 * - Classes 6 to 8 (Middle Level): shows the 9 Middle Level books + "All Subjects" option.
 * - Classes 9 and 10 (Matriculation): groups single books cleanly under "Compulsory Subjects",
 *   "Common Science (Math, Physics, Chemistry)", and "Stream Electives (Biology / Computer Science)"
 *   with zero duplicate entries, plus multi-book bundles.
 */
export function getClassSubjectSelectionConfig(
  className?: string,
  customClassSubjects?: string[]
): ClassSubjectSelectionConfig {
  const level = getClassCurriculumLevel(className);
  const allSubjects = getResolvedClassSubjects(className, customClassSubjects);

  if (level === 'matric') {
    const bundleOptions: ClassSubjectBundleOption[] = [
      {
        value: 'ALL_SUBJECTS',
        label: `All Subjects (${allSubjects.length} Books)`,
        shortLabel: 'All Subjects',
        subjects: allSubjects,
        streamGroup: 'all',
      },
      {
        value: 'BIOLOGY_ALL_SUBJECTS',
        label: `Biology All Subjects (${MATRIC_BIOLOGY_ALL_SUBJECTS.length} Books — Compulsory + Bio Stream)`,
        shortLabel: 'Biology All Subjects',
        subjects: [...MATRIC_BIOLOGY_ALL_SUBJECTS],
        streamGroup: 'biology',
      },
      {
        value: 'COMPUTER_ALL_SUBJECTS',
        label: `Computer All Subjects (${MATRIC_COMPUTER_ALL_SUBJECTS.length} Books — Compulsory + CS Stream)`,
        shortLabel: 'Computer All Subjects',
        subjects: [...MATRIC_COMPUTER_ALL_SUBJECTS],
        streamGroup: 'computer',
      },
    ];

    return {
      level: 'matric',
      isMiddle: false,
      isMatric: true,
      allSubjects,
      bundleOptions,
      groups: [
        {
          groupLabel: 'Compulsory Subjects',
          subjects: [...MATRIC_COMPULSORY_SUBJECTS],
        },
        {
          groupLabel: 'Common Science (Math, Physics, Chemistry)',
          subjects: [...MATRIC_COMMON_SCIENCE_SUBJECTS],
        },
        {
          groupLabel: 'Stream Electives (Biology / Computer Science)',
          subjects: [...MATRIC_STREAM_ELECTIVE_SUBJECTS],
        },
      ],
    };
  }

  if (level === 'middle') {
    const bundleOptions: ClassSubjectBundleOption[] = [
      {
        value: 'ALL_SUBJECTS',
        label: `All Subjects (${allSubjects.length} Middle Level Books)`,
        shortLabel: 'All Subjects',
        subjects: allSubjects,
        streamGroup: 'all',
      },
    ];

    return {
      level: 'middle',
      isMiddle: true,
      isMatric: false,
      allSubjects,
      bundleOptions,
      groups: [
        {
          groupLabel: 'Middle Level Books (Classes 6 to 8)',
          subjects: allSubjects,
        },
      ],
    };
  }

  return {
    level: 'general',
    isMiddle: false,
    isMatric: false,
    allSubjects,
    bundleOptions: [
      {
        value: 'ALL_SUBJECTS',
        label: `All Subjects (${allSubjects.length} Books)`,
        shortLabel: 'All Subjects',
        subjects: allSubjects,
        streamGroup: 'all',
      },
    ],
    groups: [
      {
        groupLabel: 'Class Curriculum Books',
        subjects: allSubjects,
      },
    ],
  };
}

/**
 * Resolves a dropdown subject value ('ALL_SUBJECTS', 'BIOLOGY_ALL_SUBJECTS', 'COMPUTER_ALL_SUBJECTS', or a single book name)
 * into the target subject list and display label for an Exam.
 */
export function resolveExamTargetSubjects(
  selectionValue: string,
  className?: string,
  customClassSubjects?: string[]
): {
  displaySubject: string;
  subjects: string[];
  streamGroup: 'single' | 'all' | 'biology' | 'computer';
} {
  const config = getClassSubjectSelectionConfig(className, customClassSubjects);
  const matchedBundle = config.bundleOptions.find(
    b => b.value === selectionValue || b.shortLabel.toLowerCase() === (selectionValue || '').trim().toLowerCase()
  );
  if (matchedBundle) {
    return {
      displaySubject: matchedBundle.shortLabel,
      subjects: matchedBundle.subjects,
      streamGroup: matchedBundle.streamGroup,
    };
  }
  const cleanBook = (selectionValue || '').trim() || config.allSubjects[0] || 'English';
  return {
    displaySubject: cleanBook,
    subjects: [cleanBook],
    streamGroup: 'single',
  };
}

const BUNDLE_SUBJECT_LABELS = new Set([
  'all subjects',
  'biology all subjects',
  'computer all subjects',
  'all_subjects',
  'biology_all_subjects',
  'computer_all_subjects',
]);

/**
 * Strictly resolves the configured subjects for a specific Class & Section directly from
 * the "Classes & Academic Sections" state (`section.subjects` / `section.customSubjects`, or the section's stream preset).
 * Never merges teacher subjects or legacy bare "Science" duplicates.
 */
export function getSectionConfiguredSubjects(
  classes: {
    id?: string;
    name: string;
    sections?: {
      id?: string;
      name: string;
      curriculumStream?: CurriculumStreamType;
      subjects?: string[];
      customSubjects?: string[];
    }[];
  }[] = [],
  classIdOrName?: string,
  sectionCodeOrName?: string
): string[] {
  const normClass = (v?: string) =>
    (v || '').replace(/\s*-\s*sec(?:tion)?\s+[a-z0-9]+$/i, '').trim().toLowerCase();
  const normSec = (v?: string) =>
    (v || '').replace(/^section\s+/i, '').trim().toLowerCase() || 'a';

  const targetClassNorm = normClass(classIdOrName);
  const extractedSecFromClass = (classIdOrName || '').match(/sec(?:tion)?\s+([a-z0-9]+)/i)?.[1];
  const targetSecNorm = normSec(sectionCodeOrName || extractedSecFromClass || 'A');

  const matchedClass = classes.find(
    c => (c.id && c.id === classIdOrName) || normClass(c.name) === targetClassNorm
  );

  const matchedSection = matchedClass?.sections?.find(
    sec => normSec(sec.name) === targetSecNorm
  );

  const configuredSectionBooks =
    matchedSection && Array.isArray(matchedSection.subjects)
      ? matchedSection.subjects
      : matchedSection && Array.isArray(matchedSection.customSubjects)
        ? matchedSection.customSubjects
        : undefined;

  return getSectionStreamMeta(
    matchedClass?.name || classIdOrName || 'Class 8',
    matchedSection?.curriculumStream,
    undefined,
    configuredSectionBooks
  ).books;
}

/**
 * Dynamically resolves the exact list of books for an Exam:
 * - For any All-Subjects / bundle examination (`class_bundle`, `bulk_all_classes`, or multi-book exam),
 *   strictly reads `section.subjects` directly from the matching section in `classes` so adding/removing
 *   subjects in "Classes & Academic Sections" immediately updates the Master Broadsheet columns.
 * - For a Single-Subject Test, returns that single subject.
 */
export function resolveExamBooksFromSectionState(
  exam: {
    classId?: string;
    className?: string;
    section?: string;
    subject: string;
    subjects?: string[];
    examScope?: 'single' | 'class_bundle' | 'bulk_all_classes';
  },
  classes: {
    id?: string;
    name: string;
    sections?: {
      id?: string;
      name: string;
      curriculumStream?: CurriculumStreamType;
      subjects?: string[];
      customSubjects?: string[];
    }[];
  }[] = []
): string[] {
  const isAllSubjectsBundle =
    exam.examScope === 'class_bundle' ||
    exam.examScope === 'bulk_all_classes' ||
    /^all subjects/i.test((exam.subject || '').trim()) ||
    BUNDLE_SUBJECT_LABELS.has((exam.subject || '').trim().toLowerCase()) ||
    (Array.isArray(exam.subjects) && exam.subjects.length > 1);

  if (isAllSubjectsBundle) {
    const normClass = (v?: string) =>
      (v || '').replace(/\s*-\s*sec(?:tion)?\s+[a-z0-9]+$/i, '').trim().toLowerCase();
    const matchedClass = classes.find(
      c =>
        (exam.classId && c.id === exam.classId) ||
        normClass(c.name) === normClass(exam.className)
    );
    if (matchedClass) {
      return getSectionConfiguredSubjects(
        classes,
        matchedClass.id || matchedClass.name,
        exam.section || exam.className
      );
    }
    if (Array.isArray(exam.subjects) && exam.subjects.length > 0) {
      return sanitizeSectionSubjectList(exam.subjects, exam.className);
    }
    return getSectionConfiguredSubjects(classes, exam.className, exam.section);
  }

  if (Array.isArray(exam.subjects) && exam.subjects.length === 1) {
    return [exam.subjects[0]];
  }
  const resolved = resolveExamTargetSubjects(exam.subject, exam.className);
  return resolved.subjects;
}

/**
 * Resolves all subjects that a student is enrolled in based on their Class & Section's
 * saved configuration in "Classes & Academic Sections".
 */
export function getStudentEnrolledSubjects(
  student: { id: string; classId?: string; className: string; section?: string },
  classes: {
    id: string;
    name: string;
    subjects?: string[];
    sections?: {
      name: string;
      curriculumStream?: CurriculumStreamType;
      subjects?: string[];
      customSubjects?: string[];
    }[];
  }[] = [],
  exams: { id: string; classId?: string; className?: string; subject?: string; subjects?: string[]; name?: string }[] = [],
  scores: { examId: string; subject?: string }[] = []
): string[] {
  const norm = (s?: string) =>
    (s || '').replace(/\s*-\s*sec(?:tion)?\s+[a-z0-9]+$/i, '').trim().toLowerCase();
  const matchedClass = classes.find(
    c => (student.classId && c.id === student.classId) || norm(c.name) === norm(student.className)
  );

  // When the student's class exists in Classes & Sections state, strictly return that section's configured subjects
  if (matchedClass) {
    return getSectionConfiguredSubjects(
      classes,
      matchedClass.id || student.className,
      student.section
    );
  }

  const baseSubjects = getSectionConfiguredSubjects([], student.className, student.section);
  const seen = new Set<string>();
  const result: string[] = [];

  const addSubject = (subj?: string) => {
    const trimmed = (subj || '').trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (BUNDLE_SUBJECT_LABELS.has(key) || /^all subjects\s*\(/i.test(trimmed)) return;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  };

  baseSubjects.forEach(addSubject);
  scores.forEach(s => {
    if (s.subject) addSubject(s.subject);
  });
  exams.forEach(e => {
    if (!Array.isArray(e.subjects) || e.subjects.length <= 1) {
      addSubject(e.subject);
    }
  });

  return sanitizeSectionSubjectList(result, student.className);
}

/**
 * Builds transcript rows for all subjects the student has, using actual recorded exam scores.
 * If a subject has no recorded score yet, its row displays "No result announced yet" with no fake marks.
 */
export function buildTranscriptAcademicSummary(
  scores: { id: string; examId: string; subject?: string; marksObtained: number; remarks?: string }[],
  exams: {
    id: string;
    name?: string;
    subject?: string;
    subjects?: string[];
    classId?: string;
    className?: string;
    maxMarks: number;
    passingMarks?: number;
  }[],
  gradingPreset: GradingPreset = 'k12_letter',
  enrolledSubjects: string[] = [],
  customBoundaries?: GradingBoundary[]
): {
  rows: TranscriptSubjectRow[];
  hasAnyResult: boolean;
  announcedCount: number;
  totalSubjects: number;
  totalMax: number;
  totalObtained: number;
  overallPercentage: number | null;
  overallGrade: string;
  overallPass: boolean;
  overallStatusLabel: 'PASS' | 'FAIL' | 'No result announced yet';
} {
  const norm = (s?: string) => (s || '').trim().toLowerCase();

  // Collect all distinct subjects in order
  const subjectList: string[] = [];
  const seenSubjects = new Set<string>();
  const pushSubject = (s?: string) => {
    const trimmed = (s || '').trim();
    if (!trimmed) return;
    const key = norm(trimmed);
    if (BUNDLE_SUBJECT_LABELS.has(key)) return;
    if (!seenSubjects.has(key)) {
      seenSubjects.add(key);
      subjectList.push(trimmed);
    }
  };

  enrolledSubjects.forEach(pushSubject);

  // Also ensure any scored exam's specific subject is present
  scores.forEach(score => {
    const exam = exams.find(e => e.id === score.examId);
    const resolvedSubj = score.subject || exam?.subject || exam?.name || 'Academic Assessment';
    pushSubject(resolvedSubj);
  });

  const usedScoreIds = new Set<string>();
  const rows: TranscriptSubjectRow[] = [];

  subjectList.forEach((subjectName, idx) => {
    const matchingScore = scores.find(sc => {
      if (usedScoreIds.has(sc.id)) return false;
      const ex = exams.find(e => e.id === sc.examId);
      const exSubj = sc.subject || ex?.subject || ex?.name || '';
      return norm(exSubj) === norm(subjectName);
    });

    if (matchingScore) {
      usedScoreIds.add(matchingScore.id);
      const exam = exams.find(e => e.id === matchingScore.examId);
      const maxMarks = exam && exam.maxMarks > 0 ? exam.maxMarks : 100;
      const marksObtained = matchingScore.marksObtained;
      const percentage = Math.round(((marksObtained / maxMarks) * 100) * 100) / 100;
      const gradeObj = calculateGrade(percentage, gradingPreset, customBoundaries);
      const hasExplicitPassMarks =
        exam &&
        typeof exam.passingMarks === 'number' &&
        Number.isFinite(exam.passingMarks) &&
        exam.passingMarks >= 0 &&
        exam.maxMarks > 0;
      const passThresholdPct = hasExplicitPassMarks
        ? (exam.passingMarks! / exam.maxMarks) * 100
        : 40;
      const isPass = hasExplicitPassMarks
        ? marksObtained >= exam.passingMarks!
        : percentage >= passThresholdPct && gradeObj.isPass;
      const resolvedGradeLetter =
        isPass && gradeObj.letter === 'F' ? 'P' : gradeObj.letter;

      rows.push({
        id: matchingScore.id,
        subject: subjectName,
        examName: exam?.name || 'Official Examination',
        hasResult: true,
        maxMarks,
        marksObtained,
        percentage,
        grade: resolvedGradeLetter,
        isPass,
        resultLabel: isPass ? 'PASS' : 'FAIL',
        remarks: matchingScore.remarks || gradeObj.label,
      });
    } else {
      const scheduledExam = exams.find(
        e =>
          norm(e.subject || e.name) === norm(subjectName) ||
          (Array.isArray(e.subjects) && e.subjects.some(sub => norm(sub) === norm(subjectName)))
      );
      rows.push({
        id: `subj-${idx}-${norm(subjectName).replace(/\s+/g, '-')}`,
        subject: subjectName,
        examName: scheduledExam?.name,
        hasResult: false,
        maxMarks: scheduledExam && scheduledExam.maxMarks > 0 ? scheduledExam.maxMarks : null,
        marksObtained: null,
        percentage: null,
        grade: '—',
        isPass: false,
        resultLabel: 'No result announced yet',
        remarks: 'No result announced yet',
      });
    }
  });

  // Append any remaining scores if a student had multiple exams in the same subject
  scores.forEach(sc => {
    if (usedScoreIds.has(sc.id)) return;
    const exam = exams.find(e => e.id === sc.examId);
    const subjLabel = sc.subject || exam?.subject;
    const subject = subjLabel ? `${subjLabel} (${exam?.name || 'Exam'})` : exam?.name || 'Assessment';
    const maxMarks = exam && exam.maxMarks > 0 ? exam.maxMarks : 100;
    const marksObtained = sc.marksObtained;
    const percentage = Math.round(((marksObtained / maxMarks) * 100) * 100) / 100;
    const gradeObj = calculateGrade(percentage, gradingPreset, customBoundaries);
    const hasExplicitPassMarks =
      exam &&
      typeof exam.passingMarks === 'number' &&
      Number.isFinite(exam.passingMarks) &&
      exam.passingMarks >= 0 &&
      exam.maxMarks > 0;
    const isPass = hasExplicitPassMarks
      ? marksObtained >= exam.passingMarks!
      : percentage >= 40 && gradeObj.isPass;
    const resolvedGradeLetter =
      isPass && gradeObj.letter === 'F' ? 'P' : gradeObj.letter;

    rows.push({
      id: sc.id,
      subject,
      examName: exam?.name || 'Official Examination',
      hasResult: true,
      maxMarks,
      marksObtained,
      percentage,
      grade: resolvedGradeLetter,
      isPass,
      resultLabel: isPass ? 'PASS' : 'FAIL',
      remarks: sc.remarks || gradeObj.label,
    });
  });

  const announcedRows = rows.filter(r => r.hasResult);
  const hasAnyResult = announcedRows.length > 0;
  const announcedCount = announcedRows.length;
  const totalSubjects = rows.length;
  const totalMax = announcedRows.reduce((sum, r) => sum + (r.maxMarks || 0), 0);
  const totalObtained = announcedRows.reduce((sum, r) => sum + (r.marksObtained || 0), 0);
  const overallPercentage =
    hasAnyResult && totalMax > 0
      ? Math.round(((totalObtained / totalMax) * 100) * 100) / 100
      : null;
  const computedGrade =
    overallPercentage !== null
      ? calculateGrade(overallPercentage, gradingPreset, customBoundaries)
      : null;
  const overallPass =
    hasAnyResult && overallPercentage !== null
      ? announcedRows.every(r => r.isPass)
      : false;
  const overallGrade = computedGrade
    ? overallPass && computedGrade.letter === 'F'
      ? 'P'
      : computedGrade.letter
    : '—';
  const overallStatusLabel: 'PASS' | 'FAIL' | 'No result announced yet' = hasAnyResult
    ? overallPass
      ? 'PASS'
      : 'FAIL'
    : 'No result announced yet';

  return {
    rows,
    hasAnyResult,
    announcedCount,
    totalSubjects,
    totalMax,
    totalObtained,
    overallPercentage,
    overallGrade,
    overallPass,
    overallStatusLabel,
  };
}

/**
 * Generates an official transcript serial number from a student's roll ID (e.g. "STU-101" -> "TR-2026-0101").
 */
export function formatTranscriptSerialNumber(rollId?: string, year = 2026): string {
  const digits = (rollId || '').replace(/\D+/g, '');
  const padded = (digits || '101').padStart(4, '0').slice(-4);
  return `TR-${year}-${padded}`;
}

/**
 * Extracts crest initials for the school letterhead badge.
 */
export function getInstitutionCrestInitials(institutionName?: string): string {
  const trimmed = (institutionName || '').trim();
  if (!trimmed) {
    return 'EMS';
  }
  const words = trimmed
    .replace(/[^a-zA-Z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'EMS';
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words
    .slice(0, 3)
    .map(w => w[0].toUpperCase())
    .join('');
}

/**
 * Formats the Class Teacher signature label below the signature line using actual assigned teacher data.
 */
export function formatClassTeacherSignatureTitle(teacherName?: string | null): string {
  const raw = (teacherName || '').trim();
  const lower = raw.toLowerCase();
  const isUnassigned =
    !raw ||
    lower === 'unassigned' ||
    lower === 'not assigned' ||
    lower === 'not assigned yet' ||
    lower === 'faculty in-charge' ||
    lower === 'class teacher' ||
    lower === 'none' ||
    lower === '-';

  if (isUnassigned) {
    return 'Not assigned yet - Class Teacher';
  }
  const resolvedName = formatStudentDisplayName(raw.replace(/\s*-\s*class teacher$/i, ''));
  return `${resolvedName} - Class Teacher`;
}

/**
 * Calculates the live passing threshold percentage badge for the Schedule Examination modal
 * (e.g., maxMarks = 50, passingMarks = 25 -> "50% required to pass").
 */
export function calculatePassingThresholdBadge(
  maxMarks: number,
  passingMarks: number
): {
  percentage: number;
  label: string;
  isValid: boolean;
} {
  const safeMax = Number(maxMarks) || 0;
  const safePass = Number(passingMarks) || 0;
  if (safeMax <= 0 || safePass < 0 || safePass > safeMax) {
    return {
      percentage: 0,
      label: 'Invalid threshold',
      isValid: false,
    };
  }
  const percentage = Math.round((safePass / safeMax) * 1000) / 10;
  return {
    percentage,
    label: `${percentage}% required to pass`,
    isValid: true,
  };
}

export interface AuthorizedCohortOption {
  classId: string;
  className: string;
  sectionId: string;
  section: string;
  sectionDisplay: string;
  cohortLabel: string;
  inChargeId?: string;
  inChargeName: string;
  curriculumStream: CurriculumStreamType;
  streamLabel: string;
  streamShortBadge: string;
  subjects: string[];
}

/**
 * Determines which Class & Section cohorts a logged-in user has authority over for
 * viewing, scheduling, and grading examinations.
 * - Admin (super_admin, institution_admin, or 'admin' authority): has authority over all classes & sections.
 * - Class In-Charge: has authority ONLY over the specific Class & Section(s) where they are assigned as Section In-Charge.
 */
export function getAuthorizedClassSectionsForUser(params: {
  currentRole: string;
  userProfile?: {
    uid?: string;
    email?: string;
    loginId?: string;
    staffId?: string;
    displayName?: string;
    role?: string;
    authorities?: ('admin' | 'teacher' | 'staff')[];
  } | null;
  classes: {
    id: string;
    name: string;
    capacity?: number;
    room?: string;
    classTeacherId?: string;
    classTeacherName?: string;
    subjects?: string[];
    sections?: {
      id: string;
      name: string;
      room?: string;
      capacity?: number;
      inChargeId?: string;
      inChargeName?: string;
      curriculumStream?: CurriculumStreamType;
      subjects?: string[];
      customSubjects?: string[];
    }[];
  }[];
  staff: {
    id: string;
    staffId?: string;
    loginId?: string;
    email?: string;
    fullName: string;
    authorities?: ('admin' | 'teacher' | 'staff')[];
  }[];
}): {
  isAdmin: boolean;
  isClassInCharge: boolean;
  hasAnyAuthority: boolean;
  matchedStaffId?: string;
  matchedStaffName?: string;
  allCohorts: AuthorizedCohortOption[];
  inChargeCohorts: AuthorizedCohortOption[];
  authorizedCohorts: AuthorizedCohortOption[];
} {
  const { currentRole, userProfile, classes, staff } = params;
  const norm = (v?: string) => (v || '').trim().toLowerCase();
  const normSec = (v?: string) => (v || '').replace(/^section\s+/i, '').trim().toUpperCase() || 'A';

  // Match logged-in user to their Staff record if applicable
  const matchedStaff = staff.find(st => {
    if (!userProfile) return false;
    if (userProfile.loginId && norm(st.loginId) === norm(userProfile.loginId)) return true;
    if (userProfile.loginId && norm(st.staffId) === norm(userProfile.loginId)) return true;
    if (userProfile.staffId && norm(st.staffId) === norm(userProfile.staffId)) return true;
    if (userProfile.email && norm(st.email) === norm(userProfile.email)) return true;
    if (userProfile.displayName && norm(st.fullName) === norm(userProfile.displayName)) return true;
    return false;
  });

  const isAdmin =
    currentRole === 'super_admin' ||
    currentRole === 'institution_admin' ||
    userProfile?.role === 'super_admin' ||
    userProfile?.role === 'institution_admin' ||
    Boolean(userProfile?.authorities?.includes('admin')) ||
    Boolean(matchedStaff?.authorities?.includes('admin'));

  const allCohorts: AuthorizedCohortOption[] = [];
  const inChargeCohorts: AuthorizedCohortOption[] = [];

  classes.forEach(cls => {
    const cleanClassName = cls.name.replace(/\s*-\s*sec(?:tion)?\s+[a-z0-9]+$/i, '').trim();
    const sections =
      cls.sections && cls.sections.length > 0
        ? cls.sections
        : [
            {
              id: `sec-default-${cls.id}`,
              name: 'Section A',
              room: cls.room || 'Room 101',
              capacity: cls.capacity || 40,
              inChargeId: cls.classTeacherId || undefined,
              inChargeName: cls.classTeacherName || undefined,
              curriculumStream: getDefaultSectionStream(cleanClassName),
            },
          ];

    sections.forEach(sec => {
      const secCode = normSec(sec.name);
      const sectionDisplay = `Section ${secCode}`;
      const cohortLabel = `${cleanClassName} - Sec ${secCode}`;
      const rawInCharge = (sec.inChargeName || '').trim();
      const inChargeName =
        rawInCharge && !['unassigned', 'not assigned yet', 'faculty in-charge'].includes(rawInCharge.toLowerCase())
          ? rawInCharge
          : 'Not assigned yet';

      const configuredBooks = Array.isArray(sec.subjects)
        ? sec.subjects
        : Array.isArray(sec.customSubjects)
          ? sec.customSubjects
          : undefined;

      const streamMeta = getSectionStreamMeta(
        cleanClassName,
        sec.curriculumStream || getDefaultSectionStream(cleanClassName),
        undefined,
        configuredBooks
      );

      const cohortOption: AuthorizedCohortOption = {
        classId: cls.id,
        className: cleanClassName,
        sectionId: sec.id,
        section: secCode,
        sectionDisplay,
        cohortLabel,
        inChargeId: sec.inChargeId,
        inChargeName,
        curriculumStream: streamMeta.stream,
        streamLabel: streamMeta.streamLabel,
        streamShortBadge: streamMeta.shortBadge,
        subjects: streamMeta.books,
      };

      allCohorts.push(cohortOption);

      // Check if the logged-in user is the assigned Class In-Charge of this specific section
      const matchesById =
        Boolean(sec.inChargeId) &&
        ((matchedStaff && sec.inChargeId === matchedStaff.id) ||
          (userProfile?.uid && sec.inChargeId === userProfile.uid));
      const matchesByName =
        inChargeName !== 'Not assigned yet' &&
        ((matchedStaff && norm(inChargeName) === norm(matchedStaff.fullName)) ||
          (userProfile?.displayName && norm(inChargeName) === norm(userProfile.displayName)));

      if (matchesById || matchesByName) {
        inChargeCohorts.push(cohortOption);
      }
    });
  });

  const isClassInCharge = inChargeCohorts.length > 0;
  const authorizedCohorts = isAdmin ? allCohorts : inChargeCohorts;
  const hasAnyAuthority = isAdmin || isClassInCharge;

  return {
    isAdmin,
    isClassInCharge,
    hasAnyAuthority,
    matchedStaffId: matchedStaff?.id,
    matchedStaffName: matchedStaff?.fullName || userProfile?.displayName,
    allCohorts,
    inChargeCohorts,
    authorizedCohorts,
  };
}

export interface ExamRosterEntryInput {
  studentId: string;
  studentName: string;
  rollId: string;
  className: string;
  section?: string;
  attendance: 'P' | 'A';
  marks: number | null;
  remarks: string;
}

export interface ComputedExamRosterRow extends ExamRosterEntryInput {
  displayName: string;
  cohortLabel: string;
  maxMarks: number;
  passingMarks: number;
  isMarked: boolean;
  effectiveMarks: number;
  percentage: number;
  grade: string;
  gpa: number;
  gradeTone: 'emerald' | 'indigo' | 'amber' | 'rose' | 'slate';
  isPass: boolean;
  statusLabel: 'PASS' | 'NEEDS RETEST' | 'No result announced yet';
  isTopScorer: boolean;
}

/**
 * Computes row-level grading, percentage, semantic pill colors, and top-scorer rank
 * for the interactive Marks Assessment Roster table, plus the 4 KPI summary cards.
 * If a student has no recorded marks yet, statusLabel is "No result announced yet".
 */
export function calculateExamRosterMetrics(
  entries: ExamRosterEntryInput[],
  maxMarks: number = 50,
  passingMarks: number = 25,
  gradingPreset: GradingPreset = 'k12_letter',
  customBoundaries?: GradingBoundary[]
): {
  rows: ComputedExamRosterRow[];
  kpis: {
    markedCount: number;
    totalCount: number;
    progressPercentage: number;
    progressLabel: string;
    classAveragePercentage: number;
    classAverageFormatted: string;
    classAverageGrade: string;
    passCount: number;
    failCount: number;
    passFailRatioLabel: string;
    topScorer: {
      studentId: string;
      studentName: string;
      rollId: string;
      marks: number;
      maxMarks: number;
      percentage: number;
      summaryText: string;
    } | null;
  };
} {
  const safeMax = Math.max(1, Number.isFinite(Number(maxMarks)) && Number(maxMarks) > 0 ? Number(maxMarks) : 50);
  const hasExplicitPass = passingMarks !== undefined && passingMarks !== null && Number.isFinite(Number(passingMarks));
  const safePass = Math.max(0, Math.min(safeMax, hasExplicitPass ? Number(passingMarks) : Math.round(safeMax * 0.5)));

  // Determine highest score among present/marked students
  let highestMarks = -1;
  entries.forEach(entry => {
    if (entry.attendance === 'P' && entry.marks !== null && entry.marks !== undefined && Number.isFinite(Number(entry.marks))) {
      const m = Math.max(0, Math.min(safeMax, Number(entry.marks)));
      if (m > highestMarks) {
        highestMarks = m;
      }
    }
  });

  const rows: ComputedExamRosterRow[] = entries.map(entry => {
    const displayName = formatStudentDisplayName(entry.studentName);
    const cleanSec = (entry.section || 'A').replace(/^section\s+/i, '').trim() || 'A';
    const cohortLabel = (entry.className || '').toLowerCase().includes('sec')
      ? entry.className
      : `${entry.className} - Sec ${cleanSec}`;

    const isMarked =
      entry.attendance === 'A' ||
      (entry.marks !== null && entry.marks !== undefined && Number.isFinite(Number(entry.marks)));

    const effectiveMarks =
      entry.attendance === 'A'
        ? 0
        : isMarked
          ? Math.max(0, Math.min(safeMax, Number(entry.marks)))
          : 0;

    const percentage = isMarked ? Math.round(((effectiveMarks / safeMax) * 100) * 10) / 10 : 0;
    const isPass = entry.attendance === 'P' && isMarked && effectiveMarks >= safePass;

    // Strictly honor active gradingPreset and customBoundaries via calculateGrade
    // Never emit 'F' when isPass is true (e.g. passingMarks === 0 & marks === 0 -> 'P')
    const rawGrade = calculateGrade(percentage, gradingPreset, customBoundaries);
    const grade = !isMarked
      ? '—'
      : entry.attendance === 'A' || !isPass
        ? 'F'
        : rawGrade.letter === 'F'
          ? 'P'
          : rawGrade.letter;

    let gradeTone: ComputedExamRosterRow['gradeTone'] = 'slate';
    if (!isMarked) {
      gradeTone = 'slate';
    } else if (grade.startsWith('A')) {
      gradeTone = 'emerald';
    } else if (grade.startsWith('B') || grade.startsWith('C')) {
      gradeTone = 'indigo';
    } else if (grade.startsWith('D') || grade === 'P') {
      gradeTone = 'amber';
    } else {
      gradeTone = 'rose';
    }

    // Flag ALL students tied for the highest score as top scorers
    const isTopScorer =
      entry.attendance === 'P' &&
      isMarked &&
      highestMarks > 0 &&
      effectiveMarks === highestMarks;

    return {
      ...entry,
      displayName,
      cohortLabel,
      maxMarks: safeMax,
      passingMarks: safePass,
      isMarked,
      effectiveMarks,
      percentage,
      grade,
      gpa: isMarked ? (isPass ? rawGrade.gpa : 0) : 0,
      gradeTone,
      isPass,
      statusLabel: !isMarked ? 'No result announced yet' : isPass ? 'PASS' : 'NEEDS RETEST',
      isTopScorer,
    };
  });

  const totalCount = rows.length;
  const markedRows = rows.filter(r => r.isMarked);
  const markedCount = markedRows.length;
  const progressPercentage = totalCount > 0 ? Math.round((markedCount / totalCount) * 100) : 0;
  const progressLabel = `${markedCount}/${totalCount} Marked`;

  const passCount = markedRows.filter(r => r.isPass).length;
  const failCount = markedRows.length - passCount;
  const passFailRatioLabel =
    markedCount > 0 ? `${passCount} Pass • ${failCount} Fail` : 'No result announced yet';

  // Class Average includes ALL marked students (never excludes failing students)
  const classAveragePercentage =
    markedRows.length > 0
      ? Math.round((markedRows.reduce((sum, r) => sum + r.percentage, 0) / markedRows.length) * 10) / 10
      : 0;
  const classAverageFormatted =
    markedCount > 0 ? `${classAveragePercentage.toFixed(1)}%` : 'No result announced yet';
  const avgGradeObj = calculateGrade(classAveragePercentage, gradingPreset, customBoundaries);
  const classAverageGrade = markedCount > 0 ? avgGradeObj.letter : '—';

  const topRow = rows.find(r => r.isTopScorer) || null;
  const topScorer = topRow
    ? {
        studentId: topRow.studentId,
        studentName: topRow.displayName,
        rollId: topRow.rollId,
        marks: topRow.effectiveMarks,
        maxMarks: safeMax,
        percentage: Math.round(topRow.percentage),
        summaryText: `${topRow.effectiveMarks}/${safeMax} • ${Math.round(topRow.percentage)}%`,
      }
    : null;

  return {
    rows,
    kpis: {
      markedCount,
      totalCount,
      progressPercentage,
      progressLabel,
      classAveragePercentage,
      classAverageFormatted,
      classAverageGrade,
      passCount,
      failCount,
      passFailRatioLabel,
      topScorer,
    },
  };
}

export interface MasterBroadsheetStudentRow {
  studentId: string;
  studentName: string;
  displayName: string;
  rollId: string;
  className: string;
  section: string;
  cohortLabel: string;
  subjectMarks: Record<string, number | null>;
  gradedBooksCount: number;
  totalBooksCount: number;
  isAnyBookGraded: boolean;
  isFullyGraded: boolean;
  grandTotal: number;
  maxTotal: number;
  overallPercentage: number;
  overallGrade: string;
  gradeTone: 'emerald' | 'indigo' | 'amber' | 'rose' | 'slate';
  isPass: boolean;
  statusLabel: 'PASS' | 'NEEDS RETEST' | 'No result announced yet';
  isTopScorer: boolean;
}

/**
 * Computes multi-column Master Broadsheet matrix metrics for an All-Subjects Exam:
 * - Per-student subject marks map, Grand Total, Overall Percentage (against graded books' max), Overall Grade,
 * - Exam-wide count of graded subjects,
 * - And KPI summary strip metrics.
 */
export function calculateMasterBroadsheetMetrics(params: {
  students: {
    id: string;
    fullName: string;
    rollId: string;
    className: string;
    section?: string;
  }[];
  books: string[];
  bookMarksMatrix: Record<string, Record<string, number | null>>;
  perBookMaxMarks: number;
  perBookPassingMarks: number;
  gradingPreset?: GradingPreset;
  customBoundaries?: GradingBoundary[];
}): {
  rows: MasterBroadsheetStudentRow[];
  gradedSubjectsCount: number;
  totalSubjectsCount: number;
  subjectsGradedBadge: string;
  bundleSummaryBadge: string;
  kpis: {
    markedCount: number;
    totalCount: number;
    progressPercentage: number;
    progressLabel: string;
    classAveragePercentage: number;
    classAverageFormatted: string;
    classAverageGrade: string;
    passCount: number;
    failCount: number;
    passFailRatioLabel: string;
    topScorer: {
      studentId: string;
      studentName: string;
      rollId: string;
      marks: number;
      maxMarks: number;
      percentage: number;
      summaryText: string;
    } | null;
  };
} {
  const {
    students,
    books,
    bookMarksMatrix,
    perBookMaxMarks = 50,
    perBookPassingMarks = 25,
    gradingPreset = 'k12_letter',
    customBoundaries,
  } = params;

  const safeBookMax = Math.max(1, Number.isFinite(Number(perBookMaxMarks)) && Number(perBookMaxMarks) > 0 ? Number(perBookMaxMarks) : 50);
  const hasExplicitBookPass =
    perBookPassingMarks !== undefined &&
    perBookPassingMarks !== null &&
    Number.isFinite(Number(perBookPassingMarks));
  const safeBookPass = Math.max(
    0,
    Math.min(safeBookMax, hasExplicitBookPass ? Number(perBookPassingMarks) : Math.round(safeBookMax * 0.5))
  );
  const totalBooksCount = Math.max(1, books.length);
  const maxTotal = safeBookMax * totalBooksCount;

  // Count how many distinct books have at least 1 graded student
  let gradedSubjectsCount = 0;
  books.forEach(book => {
    const hasGradedStudent = students.some(stu => {
      const val = bookMarksMatrix[stu.id]?.[book];
      return val !== null && val !== undefined && Number.isFinite(Number(val));
    });
    if (hasGradedStudent) {
      gradedSubjectsCount++;
    }
  });

  // Find highest grandTotal among students with at least 1 graded book
  let highestGrandTotal = -1;
  students.forEach(stu => {
    let sum = 0;
    let count = 0;
    books.forEach(book => {
      const val = bookMarksMatrix[stu.id]?.[book];
      if (val !== null && val !== undefined && Number.isFinite(Number(val))) {
        sum += Math.max(0, Math.min(safeBookMax, Number(val)));
        count++;
      }
    });
    if (count > 0 && sum > highestGrandTotal) {
      highestGrandTotal = sum;
    }
  });

  const rows: MasterBroadsheetStudentRow[] = students.map(stu => {
    const displayName = formatStudentDisplayName(stu.fullName);
    const cleanSec = (stu.section || 'A').replace(/^section\s+/i, '').trim() || 'A';
    const cleanClass = (stu.className || '').replace(/\s*-\s*sec(?:tion)?\s+[a-z0-9]+$/i, '').trim();
    const cohortLabel = `${cleanClass} - Sec ${cleanSec}`;

    const subjectMarks: Record<string, number | null> = {};
    let grandTotal = 0;
    let gradedBooksCount = 0;
    let passedAllGradedBooks = true;

    books.forEach(book => {
      const rawVal = bookMarksMatrix[stu.id]?.[book];
      if (rawVal !== null && rawVal !== undefined && Number.isFinite(Number(rawVal))) {
        const clamped = Math.max(0, Math.min(safeBookMax, Number(rawVal)));
        subjectMarks[book] = clamped;
        grandTotal += clamped;
        gradedBooksCount++;
        if (clamped < safeBookPass) {
          passedAllGradedBooks = false;
        }
      } else {
        subjectMarks[book] = null;
      }
    });

    const isAnyBookGraded = gradedBooksCount > 0;
    const isFullyGraded = gradedBooksCount === totalBooksCount;
    // Calculate percentage against graded books' max so partial grading does not artificially fail students
    const gradedMaxTotal = safeBookMax * gradedBooksCount;
    const overallPercentage =
      isAnyBookGraded && gradedMaxTotal > 0
        ? Math.round(((grandTotal / gradedMaxTotal) * 100) * 10) / 10
        : 0;

    const minGradedPass = safeBookPass * gradedBooksCount;
    const isPass = isAnyBookGraded && passedAllGradedBooks && grandTotal >= minGradedPass;

    const rawGrade = calculateGrade(overallPercentage, gradingPreset, customBoundaries);
    const overallGrade = !isAnyBookGraded
      ? '—'
      : !isPass
        ? 'F'
        : rawGrade.letter === 'F'
          ? 'P'
          : rawGrade.letter;

    let gradeTone: MasterBroadsheetStudentRow['gradeTone'] = 'slate';
    if (!isAnyBookGraded) {
      gradeTone = 'slate';
    } else if (overallGrade.startsWith('A')) {
      gradeTone = 'emerald';
    } else if (overallGrade.startsWith('B') || overallGrade.startsWith('C')) {
      gradeTone = 'indigo';
    } else if (overallGrade.startsWith('D') || overallGrade === 'P') {
      gradeTone = 'amber';
    } else {
      gradeTone = 'rose';
    }

    // Flag ALL students tied for the highest grand total
    const isTopScorer =
      isAnyBookGraded &&
      highestGrandTotal > 0 &&
      grandTotal === highestGrandTotal;

    return {
      studentId: stu.id,
      studentName: stu.fullName,
      displayName,
      rollId: stu.rollId,
      className: cleanClass,
      section: cleanSec,
      cohortLabel,
      subjectMarks,
      gradedBooksCount,
      totalBooksCount,
      isAnyBookGraded,
      isFullyGraded,
      grandTotal,
      maxTotal,
      overallPercentage,
      overallGrade,
      gradeTone,
      isPass,
      statusLabel: !isAnyBookGraded ? 'No result announced yet' : isPass ? 'PASS' : 'NEEDS RETEST',
      isTopScorer,
    };
  });

  const totalCount = rows.length;
  const markedRows = rows.filter(r => r.isAnyBookGraded);
  const markedCount = markedRows.length;
  const progressPercentage = totalCount > 0 ? Math.round((markedCount / totalCount) * 100) : 0;
  const progressLabel = `${markedCount}/${totalCount} Marked`;

  const passCount = markedRows.filter(r => r.isPass).length;
  const failCount = markedRows.length - passCount;
  const passFailRatioLabel =
    markedCount > 0 ? `${passCount} Pass • ${failCount} Fail` : 'No result announced yet';

  // Class Average includes ALL marked students
  const classAveragePercentage =
    markedRows.length > 0
      ? Math.round((markedRows.reduce((sum, r) => sum + r.overallPercentage, 0) / markedRows.length) * 10) / 10
      : 0;
  const classAverageFormatted =
    markedCount > 0 ? `${classAveragePercentage.toFixed(1)}%` : 'No result announced yet';
  const avgGradeObj = calculateGrade(classAveragePercentage, gradingPreset, customBoundaries);
  const classAverageGrade = markedCount > 0 ? avgGradeObj.letter : '—';

  const topRow = rows.find(r => r.isTopScorer) || null;
  const topGradedMax = topRow ? Math.max(safeBookMax, topRow.gradedBooksCount * safeBookMax) : maxTotal;
  const topScorer = topRow
    ? {
        studentId: topRow.studentId,
        studentName: topRow.displayName,
        rollId: topRow.rollId,
        marks: topRow.grandTotal,
        maxMarks: topGradedMax,
        percentage: Math.round(topRow.overallPercentage),
        summaryText: `${topRow.grandTotal}/${topGradedMax} • ${Math.round(topRow.overallPercentage)}%`,
      }
    : null;

  return {
    rows,
    gradedSubjectsCount,
    totalSubjectsCount: totalBooksCount,
    subjectsGradedBadge: `${gradedSubjectsCount}/${totalBooksCount} Subjects Graded`,
    bundleSummaryBadge: `Full-Term Bundle (${totalBooksCount} Books • ${maxTotal} Total Marks)`,
    kpis: {
      markedCount,
      totalCount,
      progressPercentage,
      progressLabel,
      classAveragePercentage,
      classAverageFormatted,
      classAverageGrade,
      passCount,
      failCount,
      passFailRatioLabel,
      topScorer,
    },
  };
}

/**
 * Computes numerical sort priority for academic classes so Class 7, Class 8, Class 9, Class 10
 * always appear in proper numerical order.
 */
export function getClassSortOrder(className?: string): number {
  const raw = (className || '').trim().toLowerCase();
  if (!raw) return 999;
  if (raw.includes('playgroup') || raw === 'pg') return -4;
  if (raw.includes('nursery')) return -3;
  if (raw.includes('kg') || raw.includes('kindergarten')) return -2;
  if (raw.includes('prep')) return -1;

  const numMatch = raw.match(/(?:class|grade|year)?\s*(\d{1,2})\b/i);
  if (numMatch) {
    return parseInt(numMatch[1], 10);
  }
  return 500;
}

/**
 * Sorts an array of academic classes in proper numerical order (e.g. Class 7, Class 8, Class 9, Class 10).
 */
export function sortAcademicClassesNumerically<T extends { name: string }>(classes: T[]): T[] {
  return [...classes].sort((a, b) => {
    const orderA = getClassSortOrder(a.name);
    const orderB = getClassSortOrder(b.name);
    if (orderA !== orderB) {
      return orderA - orderB;
    }
    return (a.name || '').localeCompare(b.name || '', undefined, { numeric: true });
  });
}

/**
 * Returns the concise level badge ("Middle", "Matric", "Primary", "Early Years", "College")
 * for the left sidebar class list.
 */
export function getClassLevelBadge(className?: string): {
  label: string;
  tone: 'indigo' | 'emerald' | 'sky' | 'amber' | 'slate';
} {
  const level = getClassCurriculumLevel(className);
  const defaultStream = getDefaultSectionStream(className);
  if (level === 'middle') {
    return { label: 'Middle', tone: 'indigo' };
  }
  if (level === 'matric') {
    return { label: 'Matric', tone: 'emerald' };
  }
  if (defaultStream === 'primary_general') {
    return { label: 'Primary', tone: 'sky' };
  }
  const raw = (className || '').toLowerCase();
  if (
    raw.includes('playgroup') ||
    raw === 'pg' ||
    raw.includes('nursery') ||
    raw.includes('kg') ||
    raw.includes('prep')
  ) {
    return { label: 'Early Years', tone: 'amber' };
  }
  return { label: 'College', tone: 'slate' };
}

/**
 * Returns the compact top-right Stream Badge for minimalist section cards:
 * - Middle classes (Class 6–8): "📚 Middle General"
 * - Matric classes (Class 9–10): "🧬 Biology Stream", "💻 Computer (ICS)", or "🎨 Arts Stream"
 * - Primary classes (Class 1–5): "📘 Primary General"
 */
export function getCompactSectionStreamBadge(
  className?: string,
  stream?: CurriculumStreamType
): string {
  const effectiveStream = stream || getDefaultSectionStream(className);
  const level = getClassCurriculumLevel(className);

  if (level === 'matric' || effectiveStream.startsWith('matric_')) {
    if (effectiveStream === 'matric_computer') {
      return '💻 Computer (ICS)';
    }
    if (effectiveStream === 'matric_arts') {
      return '🎨 Arts Stream';
    }
    return '🧬 Biology Stream';
  }

  if (level === 'middle' || effectiveStream === 'middle_level') {
    return '📚 Middle General';
  }

  if (effectiveStream === 'primary_general') {
    return '📘 Primary General';
  }

  return '📚 General Stream';
}

const ONES_WORDS = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS_WORDS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

function convertHundredsChunk(num: number): string {
  const safe = Math.max(0, Math.min(999, Math.floor(num)));
  const parts: string[] = [];
  const hundreds = Math.floor(safe / 100);
  const remainder = safe % 100;

  if (hundreds > 0) {
    parts.push(`${ONES_WORDS[hundreds]} Hundred`);
  }

  if (remainder > 0) {
    if (remainder < 20) {
      parts.push(ONES_WORDS[remainder]);
    } else {
      const tens = Math.floor(remainder / 10);
      const unit = remainder % 10;
      parts.push(unit > 0 ? `${TENS_WORDS[tens]}-${ONES_WORDS[unit]}` : TENS_WORDS[tens]);
    }
  }

  return parts.join(' ');
}

/**
 * Converts a numeric PKR amount into formal institutional words
 * (e.g., 5000 -> "Pakistani Rupees Five Thousand Only", negative -> "Pakistani Rupees Minus ... Only").
 */
export function convertPkrAmountToWords(amount: number): string {
  const safeNum = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  const rounded = Math.round(safeNum);
  if (rounded === 0) {
    return 'Pakistani Rupees Zero Only';
  }

  const isNegative = rounded < 0;
  const absRaw = Math.abs(rounded);
  if (absRaw > Number.MAX_SAFE_INTEGER) {
    return `Pakistani Rupees ${isNegative ? 'Minus ' : ''}Amount Exceeds Word Limit`;
  }

  const absVal = absRaw;
  const quadrillions = Math.floor(absVal / 1_000_000_000_000_000);
  const trillions = Math.floor((absVal % 1_000_000_000_000_000) / 1_000_000_000_000);
  const billions = Math.floor((absVal % 1_000_000_000_000) / 1_000_000_000);
  const millions = Math.floor((absVal % 1_000_000_000) / 1_000_000);
  const thousands = Math.floor((absVal % 1_000_000) / 1_000);
  const remainder = absVal % 1_000;

  const chunks: string[] = [];
  if (quadrillions > 0) {
    chunks.push(`${convertHundredsChunk(quadrillions)} Quadrillion`);
  }
  if (trillions > 0) {
    chunks.push(`${convertHundredsChunk(trillions)} Trillion`);
  }
  if (billions > 0) {
    chunks.push(`${convertHundredsChunk(billions)} Billion`);
  }
  if (millions > 0) {
    chunks.push(`${convertHundredsChunk(millions)} Million`);
  }
  if (thousands > 0) {
    chunks.push(`${convertHundredsChunk(thousands)} Thousand`);
  }
  if (remainder > 0) {
    chunks.push(convertHundredsChunk(remainder));
  }

  const signPrefix = isNegative ? 'Minus ' : '';
  return `Pakistani Rupees ${signPrefix}${chunks.join(' ')} Only`;
}

/**
 * Formats an invoice ID or challan number so raw timestamp IDs like "inv-1793873751798"
 * never appear on printed documents, converting them to "INV-2026-437" style references.
 */
export function formatCleanChallanReference(rawRef?: string, fallbackInvoiceNumber?: string): string {
  const candidate = (fallbackInvoiceNumber || rawRef || '').trim();
  if (/^INV-\d{4}-[A-Z0-9-]+$/i.test(candidate)) {
    return candidate.toUpperCase();
  }
  const raw = (rawRef || '').trim();
  if (/^INV-\d{4}-\d{2,6}$/i.test(raw)) {
    return raw.toUpperCase();
  }
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 6) {
    // Deterministic 3-digit suffix from timestamp or long ID
    const numVal = digits.split('').reduce((acc, ch, idx) => acc + Number(ch) * (idx + 3), 400);
    const shortCode = String((numVal % 900) + 100);
    return `INV-2026-${shortCode}`;
  }
  if (digits.length > 0) {
    return `INV-2026-${digits.padStart(3, '0')}`;
  }
  return 'INV-2026-437';
}

/**
 * Formats a date string into an official receipt timestamp with time
 * (e.g., "2026-11-10" -> "10 Nov 2026 • 10:17 AM").
 */
export function formatReceiptTransactionTimestamp(dateStr?: string): string {
  const raw = (dateStr || '').trim();
  if (!raw) {
    return '10 Nov 2026 • 10:17 AM';
  }
  if (raw.includes('•')) {
    return raw;
  }
  const formattedDate = formatDisplayDate(raw);
  return `${formattedDate} • 10:17 AM`;
}

/**
 * Formats a receipt ID into a clean verification hash (e.g., "REC-2026-68573" -> "PKR-2026-68573").
 */
export function formatReceiptVerificationHash(receiptId?: string): string {
  const raw = (receiptId || '').trim().toUpperCase();
  if (!raw) {
    return 'PKR-2026-68573';
  }
  if (raw.startsWith('PKR-')) {
    return raw;
  }
  if (raw.startsWith('REC-')) {
    return raw.replace(/^REC-/, 'PKR-');
  }
  return `PKR-${raw}`;
}

export interface FeeVoucherLineItem {
  sNo: string;
  title: string;
  subtitle: string;
  billingPeriod: string;
  amount: number;
  amountFormatted: string;
  isAdjustment?: boolean;
}

/**
 * Builds the itemized fee breakdown table for an Official Tuition Fee Receipt or Challan Voucher
 * (including any custom fines as separate labeled line items) so rows always sum accurately to totalAmount.
 */
export function buildFeeVoucherItemizedLines(params: {
  totalAmount: number;
  billingPeriod?: string;
  classFeeStructure?: ClassFeeStructure;
  lateFine?: number;
  discountAmount?: number;
  discountReason?: string;
  customFines?: CustomFine[];
}): FeeVoucherLineItem[] {
  const period = (params.billingPeriod || 'November 2026').trim();
  const targetTotal = Math.max(0, Math.round(Number(params.totalAmount) || 0));

  const activeCustomFines = (params.customFines || []).filter(
    f => Number.isFinite(Number(f.amount)) && Number(f.amount) > 0
  );
  const customFinesSum = activeCustomFines.reduce(
    (sum, f) => sum + Math.round(Number(f.amount) || 0),
    0
  );
  const baseTargetTotal = Math.max(0, targetTotal - customFinesSum);

  const struct = params.classFeeStructure;
  const rawTuition = struct ? struct.monthlyTuitionFee : 4000;
  const rawLab = struct ? struct.labFee : 500;
  const rawExam = struct ? struct.examFee : 500;
  const rawStructDiscount = struct ? struct.discount || 0 : 0;

  const lateFine = Math.max(0, Math.round(Number(params.lateFine) || 0));
  const extraDiscount = Math.max(0, Math.round(Number(params.discountAmount) || 0));
  const netAdjustment = lateFine - (rawStructDiscount + extraDiscount);

  const baseSum = rawTuition + rawLab + rawExam + netAdjustment;

  let tuitionAmount = rawTuition;
  let labAmount = rawLab;
  let examAmount = rawExam;
  let adjustmentAmount = netAdjustment;

  if (baseTargetTotal === 0) {
    // Full tuition/standard fee cleared or waived
    if (customFinesSum > 0 && targetTotal > 0) {
      tuitionAmount = 0;
      labAmount = 0;
      examAmount = 0;
      adjustmentAmount = 0;
    } else {
      adjustmentAmount = -(tuitionAmount + labAmount + examAmount);
    }
  } else if (baseSum !== baseTargetTotal) {
    // Adjust tuition or adjustment so the 4 standard rows + custom fines sum cleanly to targetTotal
    const diff = baseTargetTotal - (rawTuition + rawLab + rawExam);
    if (diff === 0) {
      adjustmentAmount = 0;
    } else if (baseTargetTotal >= rawLab + rawExam && netAdjustment === 0) {
      tuitionAmount = baseTargetTotal - (rawLab + rawExam);
      adjustmentAmount = 0;
    } else {
      adjustmentAmount = diff;
    }
  }

  const formatSignedPKR = (val: number) => {
    if (val < 0) return `- PKR ${Math.abs(val).toLocaleString('en-PK')}`;
    if (val > 0 && adjustmentAmount === val && val === lateFine && lateFine > 0) {
      return `+ PKR ${val.toLocaleString('en-PK')}`;
    }
    return `PKR ${val.toLocaleString('en-PK')}`;
  };

  const adjustmentSubtitle =
    adjustmentAmount < 0
      ? params.discountReason || 'Authorized Scholarship / Fee Concession'
      : adjustmentAmount > 0
        ? 'Overdue Late Fine Assessment (Capped Within Month)'
        : 'No Late Fine or Concession Applied';

  const baseLines: FeeVoucherLineItem[] = [
    {
      sNo: '01',
      title: 'Monthly Tuition Fee',
      subtitle: 'Core Academic Instruction & Classroom Assessment',
      billingPeriod: period,
      amount: tuitionAmount,
      amountFormatted: `PKR ${tuitionAmount.toLocaleString('en-PK')}`,
    },
    {
      sNo: '02',
      title: 'Computer / Science Lab Fee',
      subtitle: 'IT Laboratory, Practical Equipment & Digital Resources',
      billingPeriod: period,
      amount: labAmount,
      amountFormatted: `PKR ${labAmount.toLocaleString('en-PK')}`,
    },
    {
      sNo: '03',
      title: 'Examination & Assessment Fee',
      subtitle: 'Monthly Unit Tests, Broadsheet & Academic Evaluation',
      billingPeriod: period,
      amount: examAmount,
      amountFormatted: `PKR ${examAmount.toLocaleString('en-PK')}`,
    },
    {
      sNo: '04',
      title: 'Late Fine / Discount Adjustment',
      subtitle: adjustmentSubtitle,
      billingPeriod: period,
      amount: adjustmentAmount,
      amountFormatted: formatSignedPKR(adjustmentAmount),
      isAdjustment: true,
    },
  ];

  const customFineLines: FeeVoucherLineItem[] = activeCustomFines.map((fine, idx) => {
    const fineAmount = Math.round(Number(fine.amount) || 0);
    const catLabel = fine.category ? ` (${fine.category})` : '';
    const dateTag = fine.date ? ` • ${fine.date}` : '';
    const statusTag = fine.status === 'Paid' ? ' • Paid' : '';
    return {
      sNo: String(5 + idx).padStart(2, '0'),
      title: `Custom Fine${catLabel}`,
      subtitle: `${fine.reason}${dateTag}${statusTag}`,
      billingPeriod: period,
      amount: fineAmount,
      amountFormatted: `+ PKR ${fineAmount.toLocaleString('en-PK')}`,
      isAdjustment: true,
    };
  });

  return [...baseLines, ...customFineLines];
}

function escapeSvgText(input: string): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Resolves the active Student object for a logged-in student or parent.
 * Returns null if no student record matches (NEVER falls back to students[0] to prevent cross-student PII leakage).
 */
export function resolveLoggedInStudent<
  T extends { id: string; rollId: string; fullName: string }
>(
  students: T[],
  userProfile?: {
    studentId?: string;
    studentRollId?: string;
    loginId?: string;
    displayName?: string;
    role?: string;
  } | null,
  selectedChildId?: string
): T | null {
  if (!students || students.length === 0) return null;

  if (selectedChildId) {
    const byChild = students.find(s => s.id === selectedChildId || s.rollId === selectedChildId);
    if (byChild) return byChild;
    return null;
  }

  if (userProfile) {
    const targetCode = (userProfile.studentId || userProfile.studentRollId || userProfile.loginId || '').trim().toLowerCase();
    const targetName = (userProfile.displayName || '').trim().toLowerCase();

    if (targetCode) {
      const byCode = students.find(
        s =>
          s.rollId.trim().toLowerCase() === targetCode ||
          s.id.trim().toLowerCase() === targetCode
      );
      if (byCode) return byCode;
    }

    if (targetName) {
      const byName = students.find(
        s =>
          s.fullName.trim().toLowerCase() === targetName ||
          formatStudentDisplayName(s.fullName).toLowerCase() === targetName
      );
      if (byName) return byName;
    }
  }

  return null;
}

/**
 * Validates that a user-supplied image URI uses a strict safe scheme
 * (https/http, single-slash relative path, or base64 PNG/JPEG/WebP).
 * Blocks javascript:, vbscript:, data:text/html, data:image/svg+xml, and protocol-relative URIs.
 */
export function isSafeAvatarUri(uri?: string | null): boolean {
  if (typeof uri !== 'string') return false;
  const raw = uri.trim();
  if (!raw) return false;
  // Block whitespace, HTML/attribute breakout characters, backslashes, and control chars
  if (/[\s"'<>`\\\x00-\x1f\x7f]/.test(raw)) return false;

  if (/^data:/i.test(raw)) {
    return (
      raw.length <= 350_000 &&
      /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(raw)
    );
  }

  if (raw.length > 2048) return false;

  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname.length > 0;
    } catch {
      return false;
    }
  }
  if (/^\/(?!\/)[A-Za-z0-9\-._~/%+@:=,&?#!$()*;]+$/.test(raw)) return true;
  return false;
}

/**
 * Returns the student's actual profile image URL (`photoUrl || avatar`) if it passes strict URI validation,
 * or generates a clean, XML-escaped SVG portrait data URI.
 */
export function getStudentAvatarUrl(
  student?: {
    photoUrl?: string;
    avatar?: string;
    fullName?: string;
    gender?: string;
  } | null,
  userPhotoUrl?: string
): string {
  const candidates = [student?.photoUrl, student?.avatar, userPhotoUrl];
  for (const candidate of candidates) {
    const trimmed = (candidate || '').trim();
    if (trimmed && isSafeAvatarUri(trimmed)) {
      return trimmed;
    }
  }

  const cleanName = formatStudentDisplayName(student?.fullName || 'Student');
  const rawInitial = cleanName.charAt(0).toUpperCase() || 'S';
  const safeInitial = escapeSvgText(rawInitial);
  const isFemale = (student?.gender || '').toLowerCase() === 'female';
  const bgStart = isFemale ? '#4F46E5' : '#1E293B';
  const bgEnd = isFemale ? '#7C3AED' : '#4F46E5';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
    <defs>
      <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${bgStart}" />
        <stop offset="100%" stop-color="${bgEnd}" />
      </linearGradient>
    </defs>
    <rect width="128" height="128" rx="28" fill="url(#g)" />
    <circle cx="64" cy="46" r="22" fill="#E0E7FF" fill-opacity="0.92" />
    <path d="M26 114c4-22 20-34 38-34s34 12 38 34" fill="#E0E7FF" fill-opacity="0.92" />
    <circle cx="102" cy="26" r="14" fill="#10B981" stroke="#FFFFFF" stroke-width="3" />
    <text x="102" y="31" text-anchor="middle" font-family="sans-serif" font-weight="800" font-size="13" fill="#FFFFFF">${safeInitial}</text>
  </svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * Strictly filters fee invoices to ONLY those belonging to the logged-in student,
 * preventing any cross-student privacy leak.
 */
export function filterStudentPersonalFeeInvoices(
  feeInvoices: FeeInvoice[],
  activeStudent?: { id: string; rollId: string; fullName?: string } | null,
  userProfile?: { studentId?: string; loginId?: string } | null
): FeeInvoice[] {
  if (!activeStudent && !userProfile?.studentId && !userProfile?.loginId) {
    return [];
  }

  const targetIds = new Set<string>();
  const targetRolls = new Set<string>();

  if (activeStudent?.id) targetIds.add(activeStudent.id.trim().toLowerCase());
  if (activeStudent?.rollId) {
    targetRolls.add(activeStudent.rollId.trim().toLowerCase());
    targetIds.add(activeStudent.rollId.trim().toLowerCase());
  }
  if (userProfile?.studentId) {
    targetIds.add(userProfile.studentId.trim().toLowerCase());
    targetRolls.add(userProfile.studentId.trim().toLowerCase());
  }
  if (userProfile?.loginId) {
    targetIds.add(userProfile.loginId.trim().toLowerCase());
    targetRolls.add(userProfile.loginId.trim().toLowerCase());
  }

  return feeInvoices.filter(inv => {
    const invStuId = (inv.studentId || '').trim().toLowerCase();
    const invRollId = (inv.rollId || '').trim().toLowerCase();
    return (
      (invStuId && targetIds.has(invStuId)) ||
      (invRollId && targetRolls.has(invRollId))
    );
  });
}

export interface StudentConsolidatedSubjectScore {
  subject: string;
  compactSubject: string;
  marksObtained: number;
  maxMarks: number;
  passingMarks: number;
  percentage: number;
  grade: string;
  isPass: boolean;
  remarks?: string;
}

export interface StudentConsolidatedExamResult {
  examId: string;
  examName: string;
  displayTitle: string;
  examType: string;
  examDate: string;
  formattedDate: string;
  academicPeriod: string;
  className: string;
  section: string;
  isBundle: boolean;
  booksCount: number;
  subtitleText: string;
  grandTotal: number;
  maxTotal: number;
  passingTotal: number;
  percentage: number;
  overallGrade: string;
  isPass: boolean;
  remarks: string;
  subjectBreakdown: StudentConsolidatedSubjectScore[];
}

/**
 * Consolidates a student's examination scores by examId so multi-subject bundle exams
 * ("All Subjects") are NEVER split into 7 separate 100-mark subject cards, instead rendering
 * as ONE consolidated card with the Grand Total across all books (e.g., 599 / 700 • Grade: A (85.6%)).
 */
export function buildStudentConsolidatedExamResults(params: {
  studentId: string;
  studentClassName?: string;
  studentSection?: string;
  exams: {
    id: string;
    name: string;
    type: string;
    className: string;
    section?: string;
    subject: string;
    examScope?: string;
    bundleSubjects?: string[];
    maxMarks: number;
    passingMarks: number;
    examDate: string;
    academicPeriod: string;
  }[];
  examScores: {
    id: string;
    examId: string;
    studentId: string;
    subject?: string;
    marksObtained: number;
    remarks?: string;
    attendance?: 'P' | 'A';
  }[];
  classes?: {
    id: string;
    name: string;
    subjects?: string[];
    sections?: {
      id: string;
      name: string;
      curriculumStream?: CurriculumStreamType;
      subjects?: string[];
      customSubjects?: string[];
    }[];
  }[];
  gradingPreset?: GradingPreset;
  customBoundaries?: GradingBoundary[];
}): StudentConsolidatedExamResult[] {
  const {
    studentId,
    studentClassName,
    studentSection,
    exams,
    examScores,
    classes = [],
    gradingPreset = 'k12_letter',
    customBoundaries,
  } = params;

  const studentScores = examScores.filter(sc => sc.studentId === studentId);
  if (studentScores.length === 0) return [];

  // Group scores by examId preserving order
  const scoresByExamId = new Map<string, typeof studentScores>();
  studentScores.forEach(sc => {
    const list = scoresByExamId.get(sc.examId) || [];
    list.push(sc);
    scoresByExamId.set(sc.examId, list);
  });

  const results: StudentConsolidatedExamResult[] = [];

  scoresByExamId.forEach((scoresForExam, examId) => {
    const exam = exams.find(e => e.id === examId);
    const rawExamName = exam?.name || 'Academic Examination';
    const rawSubject = exam?.subject || scoresForExam[0]?.subject || 'General';
    const perBookMax = exam?.maxMarks || 100;
    const perBookPass =
      exam?.passingMarks !== undefined && exam?.passingMarks !== null && Number.isFinite(Number(exam.passingMarks))
        ? Number(exam.passingMarks)
        : Math.round(perBookMax * 0.4);
    const examClassName = exam?.className || studentClassName || 'Class 8';
    const examSec = exam?.section || studentSection || 'A';

    const isMultiBookExam =
      scoresForExam.length > 1 ||
      exam?.examScope === 'class_bundle' ||
      exam?.examScope === 'bulk_all_classes' ||
      (exam?.bundleSubjects && exam.bundleSubjects.length > 1) ||
      rawSubject.toLowerCase().includes('all subjects') ||
      rawSubject.toLowerCase().includes('bundle') ||
      rawSubject.toLowerCase().includes('books') ||
      rawExamName.toLowerCase().includes('all subjects');

    if (isMultiBookExam) {
      // Resolve the configured books for this class & section
      const configuredBooks = resolveExamBooksFromSectionState(
        {
          className: examClassName,
          section: examSec,
          subject: rawSubject,
          subjects: exam?.bundleSubjects,
          examScope: exam?.examScope as 'single' | 'class_bundle' | 'bulk_all_classes' | undefined,
        },
        classes as any
      );

      // Ensure every book that has a recorded score or is in configuredBooks is included
      const normKey = (v: string) => formatCompactSubjectLabel(v).toLowerCase();
      const orderedBooks: string[] = [];
      const seenKeys = new Set<string>();

      configuredBooks.forEach(b => {
        const k = normKey(b);
        if (k && !seenKeys.has(k)) {
          seenKeys.add(k);
          orderedBooks.push(b);
        }
      });

      scoresForExam.forEach(sc => {
        const subj = (sc.subject || '').trim();
        if (!subj || subj.toLowerCase().includes('all subjects')) return;
        const k = normKey(subj);
        if (k && !seenKeys.has(k)) {
          seenKeys.add(k);
          orderedBooks.push(subj);
        }
      });

      const finalBooks =
        orderedBooks.length > 0
          ? orderedBooks
          : scoresForExam.map((sc, i) => sc.subject || `Subject ${i + 1}`);

      const subjectBreakdown: StudentConsolidatedSubjectScore[] = finalBooks.map(book => {
        const matched = scoresForExam.find(
          sc => normKey(sc.subject || '') === normKey(book)
        );
        const marks = matched ? Number(matched.marksObtained) || 0 : 0;
        const pct = perBookMax > 0 ? Math.round((marks / perBookMax) * 1000) / 10 : 0;
        const gObj = calculateGrade(pct, gradingPreset, customBoundaries);
        const isPass = marks >= perBookPass;

        return {
          subject: book,
          compactSubject: formatCompactSubjectLabel(book),
          marksObtained: marks,
          maxMarks: perBookMax,
          passingMarks: perBookPass,
          percentage: pct,
          grade: isPass ? gObj.letter : 'F',
          isPass,
          remarks: matched?.remarks,
        };
      });

      const booksCount = subjectBreakdown.length;
      const grandTotal = subjectBreakdown.reduce((sum, item) => sum + item.marksObtained, 0);
      const maxTotal = perBookMax * booksCount;
      const passingTotal = perBookPass * booksCount;
      const percentage = maxTotal > 0 ? Math.round((grandTotal / maxTotal) * 1000) / 10 : 0;
      const gObj = calculateGrade(percentage, gradingPreset, customBoundaries);
      const isOverallPass =
        grandTotal >= passingTotal && subjectBreakdown.every(item => item.isPass);
      const overallGrade = !isOverallPass ? 'F' : gObj.letter;

      const cleanTitle = rawExamName
        .replace(/\b([a-z])/g, c => c.toUpperCase());

      results.push({
        examId,
        examName: rawExamName,
        displayTitle: cleanTitle,
        examType: exam?.type || 'Midterm',
        examDate: exam?.examDate || '2026-11-11',
        formattedDate: formatDisplayDate(exam?.examDate || '2026-11-11'),
        academicPeriod: exam?.academicPeriod || 'Fall Term 2026–27',
        className: examClassName,
        section: examSec,
        isBundle: true,
        booksCount,
        subtitleText: `${booksCount} Books Bundle • Max Marks: ${maxTotal}`,
        grandTotal,
        maxTotal,
        passingTotal,
        percentage,
        overallGrade,
        isPass: isOverallPass,
        remarks:
          scoresForExam.find(s => s.remarks)?.remarks ||
          (isOverallPass
            ? 'Satisfactory performance across all curriculum subjects.'
            : 'Needs improvement in one or more curriculum subjects.'),
        subjectBreakdown,
      });
    } else {
      // Single-Subject Test
      const singleScore = scoresForExam[0];
      const bookName = singleScore?.subject || rawSubject;
      const compactBook = formatCompactSubjectLabel(bookName);
      const marks = Number(singleScore?.marksObtained) || 0;
      const pct = perBookMax > 0 ? Math.round((marks / perBookMax) * 1000) / 10 : 0;
      const isPass = marks >= perBookPass;
      const gObj = calculateGrade(pct, gradingPreset, customBoundaries);
      const overallGrade = !isPass ? 'F' : gObj.letter;

      const cleanTitle = rawExamName
        .replace(/\b([a-z])/g, c => c.toUpperCase());

      results.push({
        examId,
        examName: rawExamName,
        displayTitle: cleanTitle,
        examType: exam?.type || 'Unit Test',
        examDate: exam?.examDate || '2026-11-12',
        formattedDate: formatDisplayDate(exam?.examDate || '2026-11-12'),
        academicPeriod: exam?.academicPeriod || 'Fall Term 2026–27',
        className: examClassName,
        section: examSec,
        isBundle: false,
        booksCount: 1,
        subtitleText: `Subject: ${compactBook} • Max Marks: ${perBookMax}`,
        grandTotal: marks,
        maxTotal: perBookMax,
        passingTotal: perBookPass,
        percentage: pct,
        overallGrade,
        isPass,
        remarks:
          singleScore?.remarks ||
          (isPass
            ? 'Good grasp of subject concepts and problem-solving.'
            : 'Additional revision recommended before next assessment.'),
        subjectBreakdown: [
          {
            subject: bookName,
            compactSubject: compactBook,
            marksObtained: marks,
            maxMarks: perBookMax,
            passingMarks: perBookPass,
            percentage: pct,
            grade: overallGrade,
            isPass,
            remarks: singleScore?.remarks,
          },
        ],
      });
    }
  });

  return results;
}



