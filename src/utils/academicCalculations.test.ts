import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatStudentDisplayName,
  formatDisplayDate,
  formatDueStatusSubtext,
  calculateClassStructureSummary,
  getAcademicMonthOptions,
  getInvoicePeriodMetrics,
  generateMonthlyFeeBreakdown,
  buildTranscriptAcademicSummary,
  formatTranscriptSerialNumber,
  getInstitutionCrestInitials,
  formatClassTeacherSignatureTitle,
  getStudentEnrolledSubjects,
  calculatePassingThresholdBadge,
  calculateExamRosterMetrics,
  MIDDLE_LEVEL_SUBJECTS,
  MATRIC_BIOLOGY_ALL_SUBJECTS,
  MATRIC_COMPUTER_ALL_SUBJECTS,
  getClassSubjectSelectionConfig,
  resolveExamTargetSubjects,
  getAuthorizedClassSectionsForUser,
  formatCompactSubjectLabel,
  formatCohortInChargeBadge,
  getResolvedClassSubjects,
  getDefaultSectionStream,
  getSectionStreamMeta,
  calculateMasterBroadsheetMetrics,
  sortAcademicClassesNumerically,
  getClassLevelBadge,
  getCompactSectionStreamBadge,
  addSubjectToSectionList,
  removeSubjectFromSectionList,
  sanitizeSectionSubjectList,
  getSectionConfiguredSubjects,
  resolveExamBooksFromSectionState,
  resolveSessionStartYearForMonth,
  calculateCappedMonthlyLateFine,
  applyStudentFeeAdjustment,
  formatClassLateFineSummary,
  calculateGrade,
  calculateAggregates,
  calculateAttendanceStats,
  detectTimetableConflicts,
  generateFeeInstallments,
  parseStudentCsv,
  sanitizeCsvCell,
  convertPkrAmountToWords,
  resolveLoggedInStudent,
  getStudentAvatarUrl,
  isSafeAvatarUri,
  getLocalISODate,
  buildFeeVoucherItemizedLines,
  createDefaultSchoolHolidays,
  isDateCoveredByHoliday,
  countInclusiveHolidayDays,
  formatHolidayDateRange,
  calculateWorkingDaysSummary,
} from './academicCalculations';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  addMonthsToIsoDate,
  calculateExtendedSubscription,
  computeCampusSubscriptionMetrics,
  resolveCampusCreatedDate,
} from './campusSubscription';
import {
  estimateDataUrlBinaryBytes,
  MAX_IMAGE_UPLOAD_BYTES,
  validateImageUploadFile,
} from './imageUploadPolicy';
import {
  MIN_PASSWORD_LENGTH,
  validatePasswordStrength,
  generateSecureTempPassword,
  generateReadablePassword,
} from './passwordPolicy';
import {
  hasAdminBadge,
  getAllowedModulesForUser,
  canAccessModule,
  getDefaultModuleForRole,
  evaluateInstitutionAccess,
  INSTITUTION_DEACTIVATED_LOGIN_ERROR,
  evaluateUserAccountAccess,
  USER_ACCOUNT_DEACTIVATED_ERROR,
  filterActiveStudentsForBilling,
  buildValidatedAuditLogPayload,
  buildFirestoreUserPayload,
} from './rbac';
import {
  createStarterTemplates,
  resolveTemplateVariables,
  renderTemplateToPrintHtml,
  generateVerificationQrSvg,
  isSafeMediaUri,
} from './customTemplateRenderer';
import {
  resolveAttendanceReportAccess,
  filterStudentsForAttendanceReport,
  buildMonthlyAttendanceMatrix,
  buildDailyAttendanceReport,
  buildMonthlyMatrixCsvRows,
  buildDailyReportCsvRows,
} from './attendanceReportEngine';
import type { CustomFine, FeeInvoice, GradingBoundary, Institution, Student, UserRole } from '../types';

test('Dynamic Session Start Month orders 12 billing months from selected start month (e.g. Apr 2026 – Mar 2027) and generates fees accordingly', () => {
  const aprSession = getAcademicMonthOptions(2026, 4);
  assert.equal(aprSession.length, 12);
  assert.equal(aprSession[0].monthKey, '2026-04');
  assert.equal(aprSession[0].label, 'April 2026');
  assert.equal(aprSession[7].monthKey, '2026-11'); // November 2026
  assert.equal(aprSession[11].monthKey, '2027-03');
  assert.equal(aprSession[11].label, 'March 2027');

  assert.equal(resolveSessionStartYearForMonth('2026-11', 4), 2026);
  assert.equal(resolveSessionStartYearForMonth('2027-02', 4), 2026);

  const breakdown = generateMonthlyFeeBreakdown(
    5000,
    '2026-11-10',
    undefined,
    '2026-11-16',
    undefined,
    { sessionStartYear: 2026, sessionStartMonth: 4 }
  );
  assert.equal(breakdown.length, 12);
  assert.equal(breakdown[0].monthKey, '2026-04');
  assert.equal(breakdown[11].monthKey, '2027-03');
});

test('Per-Class Editable Late Fine Engine strictly caps late days and fine within each billing month (never spills into following months)', () => {
  // CRITICAL BUG FIX VERIFICATION:
  // Viewing July 2026 (due 2026-07-10) on reference date 2026-11-16 must NEVER show 129 days overdue or PKR 32,250!
  // With fineStartDay = 11 and fineEndDay = 25 (PKR 50/day), max late days in July is 15 days (11th..25th inclusive) = PKR 750.
  const julyCapped = calculateCappedMonthlyLateFine({
    monthKey: '2026-07',
    dueDate: '2026-07-10',
    rawPending: 5000,
    referenceDateStr: '2026-11-16',
    fineType: 'per_day',
    fineAmount: 50,
    fineStartDay: 11,
    fineEndDay: 25,
  });
  assert.equal(julyCapped.lateDays, 15);
  assert.equal(julyCapped.lateFine, 750);
  assert.equal(julyCapped.fineStartDate, '2026-07-11');
  assert.equal(julyCapped.fineEndDate, '2026-07-25');

  // Per-week mode: 15 capped days = ceil(15/7) = 3 weeks * PKR 100 = PKR 300
  const julyWeekly = calculateCappedMonthlyLateFine({
    monthKey: '2026-07',
    dueDate: '2026-07-10',
    rawPending: 5000,
    referenceDateStr: '2026-11-16',
    fineType: 'per_week',
    fineAmount: 100,
    fineStartDay: 11,
    fineEndDay: 25,
  });
  assert.equal(julyWeekly.lateFine, 300);

  // Fixed one-time mode: flat PKR 200
  const julyFixed = calculateCappedMonthlyLateFine({
    monthKey: '2026-07',
    dueDate: '2026-07-10',
    rawPending: 5000,
    referenceDateStr: '2026-11-16',
    fineType: 'fixed',
    fineAmount: 200,
    fineStartDay: 11,
    fineEndDay: 31,
  });
  assert.equal(julyFixed.lateFine, 200);

  // Disabled mode: PKR 0
  const julyDisabled = calculateCappedMonthlyLateFine({
    monthKey: '2026-07',
    dueDate: '2026-07-10',
    rawPending: 5000,
    referenceDateStr: '2026-11-16',
    fineType: 'disabled',
    fineAmount: 50,
  });
  assert.equal(julyDisabled.lateFine, 0);

  assert.equal(
    formatClassLateFineSummary({
      lateFineType: 'per_day',
      lateFineAmount: 50,
      fineStartDay: 11,
      fineEndDay: 25,
    }),
    'PKR 50/day (11th – 25th)'
  );
});

test('applyStudentFeeAdjustment supports Waive Late Fine, Waive Full Fee, and Single-Month vs Full-Year Custom Discounts with optional reason', () => {
  const baseBreakdown = generateMonthlyFeeBreakdown(
    5000,
    '2026-11-10',
    undefined,
    '2026-11-16',
    undefined,
    { sessionStartYear: 2026, sessionStartMonth: 4 }
  );
  const baseInvoice: FeeInvoice = {
    id: 'inv-test-1',
    invoiceNumber: 'INV-2026-501',
    institutionId: 'inst-aps-2026',
    studentId: 'stu-101',
    studentName: 'Ali',
    rollId: 'STU-101',
    className: 'Class 8',
    category: 'Tuition',
    billingMode: 'monthly',
    baseMonthlyAmount: 5000,
    monthlyAmount: 5000,
    monthlyBreakdown: baseBreakdown,
    totalAmount: 60000,
    discount: 0,
    netAmount: 60000,
    paidAmount: 0,
    dueDate: '2026-11-10',
    status: 'Overdue',
    lateFineApplied: 0,
    academicPeriod: '2026-2027 Term 1',
    installments: [],
  };

  // 1. Single-month 20% discount + Waive Late Fine for November 2026 with optional reason
  const singleMonthAdjusted = applyStudentFeeAdjustment(
    baseInvoice,
    {
      targetMonthKey: '2026-11',
      waiveLateFine: true,
      waiveFullFee: false,
      discountType: 'PERCENT',
      discountValue: 20,
      discountScope: 'single_month',
      reason: 'Sibling Concession',
    },
    { sessionStartYear: 2026, sessionStartMonth: 4 }
  );

  const novMetrics = getInvoicePeriodMetrics(singleMonthAdjusted, '2026-11', {
    referenceDateStr: '2026-11-16',
    sessionStartYear: 2026,
    sessionStartMonth: 4,
  });
  assert.equal(novMetrics.baseBilledAmount, 5000);
  assert.equal(novMetrics.studentDiscountAmount, 1000);
  assert.equal(novMetrics.billedAmount, 4000);
  assert.equal(novMetrics.lateFine, 0);
  assert.equal(novMetrics.isLateFineWaived, true);
  assert.equal(novMetrics.studentDiscountBadge, '-PKR 1,000 (20% • Month)');
  assert.equal(novMetrics.studentDiscountReason, 'Sibling Concession');

  // October 2026 should remain untouched (PKR 5,000) because scope was single_month
  const octMetrics = getInvoicePeriodMetrics(singleMonthAdjusted, '2026-10', {
    referenceDateStr: '2026-11-16',
    sessionStartYear: 2026,
    sessionStartMonth: 4,
  });
  assert.equal(octMetrics.billedAmount, 5000);

  // 2. Full Academic Session / Year discount (PKR 1,500 off across all 12 months)
  const fullYearAdjusted = applyStudentFeeAdjustment(
    baseInvoice,
    {
      targetMonthKey: '2026-11',
      discountType: 'PKR',
      discountValue: 1500,
      discountScope: 'academic_year',
      reason: 'Merit Scholarship',
    },
    { sessionStartYear: 2026, sessionStartMonth: 4 }
  );
  assert.ok(fullYearAdjusted.monthlyBreakdown?.every(m => m.amount === 3500));

  // 3. Waive Full Fee (100% waiver)
  const fullWaiverAdjusted = applyStudentFeeAdjustment(
    baseInvoice,
    {
      targetMonthKey: '2026-11',
      waiveFullFee: true,
      reason: 'Orphan Fund Support',
    },
    { sessionStartYear: 2026, sessionStartMonth: 4 }
  );
  const waivedMetrics = getInvoicePeriodMetrics(fullWaiverAdjusted, '2026-11', {
    referenceDateStr: '2026-11-16',
    sessionStartYear: 2026,
    sessionStartMonth: 4,
  });
  assert.equal(waivedMetrics.billedAmount, 0);
  assert.equal(waivedMetrics.pendingAmount, 0);
  assert.equal(waivedMetrics.lateFine, 0);
  assert.equal(waivedMetrics.status, 'Paid');
  assert.equal(waivedMetrics.isFullFeeWaived, true);
});

test('sanitizeSectionSubjectList, getSectionConfiguredSubjects, and resolveExamBooksFromSectionState strictly sync exam books with section.subjects without duplicate Science', () => {
  // 1. Legacy bare "Science" alongside "General Science" is stripped for Middle Level (leaving 9 books, not 10)
  const polluted = ['Science', ...MIDDLE_LEVEL_SUBJECTS];
  const sanitized = sanitizeSectionSubjectList(polluted, 'Class 8');
  assert.equal(sanitized.length, 9);
  assert.equal(sanitized.includes('Science'), false);
  assert.equal(sanitized.includes('General Science'), true);

  // 2. Configured section.subjects in Class 8 - Sec A is read directly without fallback array merging
  const customSectionSubjects = removeSubjectFromSectionList(MIDDLE_LEVEL_SUBJECTS, 'Geography');
  const withArabic = addSubjectToSectionList(customSectionSubjects, 'Arabic');

  const mockClasses = [
    {
      id: 'cls-8',
      name: 'Class 8',
      subjects: ['Science', 'RandomExtraClassSubject'],
      sections: [
        {
          id: 'sec-8a',
          name: 'Section A',
          curriculumStream: 'middle_level' as const,
          subjects: withArabic,
          customSubjects: withArabic,
        },
      ],
    },
  ];

  const resolvedSectionSubjects = getSectionConfiguredSubjects(mockClasses, 'Class 8', 'A');
  assert.deepEqual(resolvedSectionSubjects, withArabic);
  assert.equal(resolvedSectionSubjects.includes('RandomExtraClassSubject'), false);
  assert.equal(resolvedSectionSubjects.includes('Science'), false);

  // 3. All-Subjects exam dynamically reads section.subjects even if exam.subjects had stale 10 books
  const syncedExamBooks = resolveExamBooksFromSectionState(
    {
      classId: 'cls-8',
      className: 'Class 8',
      section: 'A',
      subject: 'All Subjects (10 Books)',
      subjects: ['Science', ...MIDDLE_LEVEL_SUBJECTS],
      examScope: 'class_bundle',
    },
    mockClasses
  );
  assert.deepEqual(syncedExamBooks, withArabic);
  assert.equal(syncedExamBooks.includes('Arabic'), true);
  assert.equal(syncedExamBooks.includes('Geography'), false);
  assert.equal(syncedExamBooks.includes('Science'), false);
});


test('formatStudentDisplayName properly capitalizes student names', () => {
  assert.equal(formatStudentDisplayName('ali'), 'Ali');
  assert.equal(formatStudentDisplayName('  muhammad   ali khan '), 'Muhammad Ali Khan');
  assert.equal(formatStudentDisplayName('FATIMA ZAHRA'), 'Fatima Zahra');
});

test('formatDisplayDate renders ISO dates as DD MMM YYYY', () => {
  assert.equal(formatDisplayDate('2026-11-05'), '05 Nov 2026');
  assert.equal(formatDisplayDate('2026-01-10'), '10 Jan 2026');
  assert.equal(formatDisplayDate('2026-12-25'), '25 Dec 2026');
});

test('formatDueStatusSubtext computes overdue and settled text accurately', () => {
  assert.equal(
    formatDueStatusSubtext(
      {
        status: 'Overdue',
        isPastDue: true,
        isDueToday: false,
        daysPastDue: 5,
        dueDate: '2026-11-05',
      },
      '2026-11-10'
    ),
    '5 days overdue'
  );

  assert.equal(
    formatDueStatusSubtext(
      {
        status: 'Paid',
        isPastDue: true,
        isDueToday: false,
        daysPastDue: 5,
        dueDate: '2026-11-05',
      },
      '2026-11-10'
    ),
    ''
  );
});

test('getAcademicMonthOptions returns 12 months with concise 3-letter monthShort labels', () => {
  const options = getAcademicMonthOptions(2026);
  assert.equal(options.length, 12);
  assert.equal(options[0].monthShort, 'Jan');
  assert.equal(options[10].monthShort, 'Nov');
  assert.equal(options[10].monthKey, '2026-11');
  assert.equal(options[11].monthShort, 'Dec');
});

test('calculateClassStructureSummary dynamically updates for Installment System (3 Parts)', () => {
  const installmentSummary = calculateClassStructureSummary({
    billingMode: 'installment',
    monthlyTuitionFee: 4000,
    labFee: 500,
    examFee: 500,
    otherFee: 0,
    discount: 0,
    installmentCount: 3,
  });

  assert.equal(installmentSummary.netMonthly, 5000);
  assert.equal(installmentSummary.annualTotal, 60000);
  assert.equal(installmentSummary.perInstallment, 20000);
  assert.equal(installmentSummary.primaryLabel, 'Per Installment (3x/Year)');
  assert.equal(installmentSummary.primaryFormatted, 'PKR 20,000');
  assert.equal(installmentSummary.secondaryLabel, 'Annual Total');
  assert.equal(installmentSummary.secondaryFormatted, 'PKR 60,000');

  const monthlySummary = calculateClassStructureSummary({
    billingMode: 'monthly',
    monthlyTuitionFee: 4000,
    labFee: 500,
    examFee: 500,
    otherFee: 0,
    discount: 0,
    installmentCount: 3,
  });

  assert.equal(monthlySummary.primaryLabel, 'Monthly Fee (12x/Year)');
  assert.equal(monthlySummary.primaryFormatted, 'PKR 5,000');
  assert.equal(monthlySummary.secondaryFormatted, 'PKR 60,000');
});

test('getInvoicePeriodMetrics calculates November specific month pending fee and overdue days', () => {
  const breakdown = generateMonthlyFeeBreakdown(5000, '2026-11-05', undefined, '2026-11-10');
  const mockInvoice: FeeInvoice = {
    id: 'inv-1',
    invoiceNumber: 'INV-2026-101',
    institutionId: 'inst-1',
    studentId: 'stu-1',
    studentName: 'ali',
    rollId: 'STU-101',
    className: 'Class 8',
    category: 'Tuition',
    billingMode: 'monthly',
    monthlyAmount: 5000,
    monthlyBreakdown: breakdown,
    totalAmount: 60000,
    discount: 0,
    netAmount: 60000,
    paidAmount: 0,
    dueDate: '2026-11-05',
    status: 'Overdue',
    lateFineApplied: 0,
    academicPeriod: '2026-2027 Term 1',
    installments: [],
  };

  const metrics = getInvoicePeriodMetrics(mockInvoice, '2026-11', {
    referenceDateStr: '2026-11-10',
    autoLateFineEnabled: false,
  });

  assert.equal(metrics.periodLabel, 'November 2026');
  assert.equal(metrics.billedAmount, 5000);
  assert.equal(metrics.pendingAmount, 5000);
  assert.equal(metrics.dueDate, '2026-11-05');
  assert.equal(metrics.status, 'Overdue');
  assert.equal(metrics.daysPastDue, 5);
});

test('getStudentEnrolledSubjects and buildTranscriptAcademicSummary show all 9 Middle Level subjects for Class 8 and "No result announced yet" when ungraded', () => {
  const subjects = getStudentEnrolledSubjects(
    { id: 'stu-1', classId: 'cls-8', className: 'Class 8' },
    [
      {
        id: 'cls-8',
        name: 'Class 8',
        subjects: MIDDLE_LEVEL_SUBJECTS,
      },
    ],
    [],
    []
  );

  assert.equal(subjects.length, 9);
  assert.deepEqual(subjects, [
    'English',
    'Urdu',
    'Mathematics',
    'General Science',
    'History',
    'Geography',
    'Islamiat (or Ethics for non-Muslim students)',
    'Tarjumat-ul-Quran Majeed',
    'Computer Education',
  ]);
  const summary = buildTranscriptAcademicSummary([], [], 'k12_letter', subjects);
  assert.equal(summary.rows.length, 9);
  assert.equal(summary.hasAnyResult, false);
  assert.equal(summary.overallPercentage, null);
  assert.equal(summary.overallGrade, '—');
  assert.equal(summary.overallStatusLabel, 'No result announced yet');
  assert.ok(summary.rows.every(r => r.resultLabel === 'No result announced yet' && r.marksObtained === null));
});

test('getClassSubjectSelectionConfig and resolveExamTargetSubjects support Middle Level (6-8) and Matriculation (9-10) Biology & Computer streams', () => {
  const middleConfig = getClassSubjectSelectionConfig('Class 7');
  assert.equal(middleConfig.isMiddle, true);
  assert.equal(middleConfig.allSubjects.length, 9);
  assert.equal(middleConfig.bundleOptions.length, 1);
  assert.equal(middleConfig.bundleOptions[0].value, 'ALL_SUBJECTS');

  const matricConfig = getClassSubjectSelectionConfig('Class 10');
  assert.equal(matricConfig.isMatric, true);
  assert.equal(matricConfig.bundleOptions.length, 3);
  assert.deepEqual(
    matricConfig.bundleOptions.map(b => b.value),
    ['ALL_SUBJECTS', 'BIOLOGY_ALL_SUBJECTS', 'COMPUTER_ALL_SUBJECTS']
  );

  const bioResolved = resolveExamTargetSubjects('BIOLOGY_ALL_SUBJECTS', 'Class 9');
  assert.equal(bioResolved.displaySubject, 'Biology All Subjects');
  assert.deepEqual(bioResolved.subjects, MATRIC_BIOLOGY_ALL_SUBJECTS);
  assert.ok(bioResolved.subjects.includes('Biology'));
  assert.ok(!bioResolved.subjects.includes('Computer Science'));

  const csResolved = resolveExamTargetSubjects('COMPUTER_ALL_SUBJECTS', 'Class 10');
  assert.equal(csResolved.displaySubject, 'Computer All Subjects');
  assert.deepEqual(csResolved.subjects, MATRIC_COMPUTER_ALL_SUBJECTS);
  assert.ok(csResolved.subjects.includes('Computer Science'));
  assert.ok(!csResolved.subjects.includes('Biology'));

  // Verify Matric groups have zero duplicate subjects across Compulsory, Common Science, and Stream Electives
  assert.deepEqual(
    matricConfig.groups.map(g => g.groupLabel),
    [
      'Compulsory Subjects',
      'Common Science (Math, Physics, Chemistry)',
      'Stream Electives (Biology / Computer Science)',
    ]
  );
  const allGroupedSubjects = matricConfig.groups.flatMap(g => g.subjects);
  assert.equal(allGroupedSubjects.length, new Set(allGroupedSubjects).size);

  // Verify formatCompactSubjectLabel and Science deduplication
  assert.equal(
    formatCompactSubjectLabel('Islamiat (or Ethics for non-Muslim students)'),
    'Islamiat / Ethics'
  );
  assert.equal(formatCompactSubjectLabel('Tarjumat-ul-Quran Majeed'), 'Tarjuma-tul-Quran');
  assert.equal(formatCohortInChargeBadge('Not assigned yet'), 'Unassigned');
  assert.equal(formatCohortInChargeBadge('Ahmed'), 'Ahmed');

  const deduplicatedMiddle = getResolvedClassSubjects('Class 8', ['Science', 'General Science']);
  assert.ok(!deduplicatedMiddle.includes('Science'));
  assert.ok(deduplicatedMiddle.includes('General Science'));
});

test('getAuthorizedClassSectionsForUser restricts non-admin teachers strictly to their assigned in-charge section', () => {
  const classes = [
    {
      id: 'cls-8',
      name: 'Class 8',
      sections: [
        { id: 'sec-8a', name: 'Section A', inChargeId: 'stf-1', inChargeName: 'Ahmed' },
        { id: 'sec-8b', name: 'Section B', inChargeId: 'stf-2', inChargeName: 'Sara' },
      ],
    },
    {
      id: 'cls-9',
      name: 'Class 9',
      sections: [{ id: 'sec-9a', name: 'Section A', inChargeId: 'stf-2', inChargeName: 'Sara' }],
    },
  ];
  const staff = [
    { id: 'stf-1', loginId: 'TCH-101', fullName: 'Ahmed', authorities: ['teacher' as const] },
    { id: 'stf-2', loginId: 'TCH-102', fullName: 'Sara', authorities: ['teacher' as const] },
    { id: 'stf-3', loginId: 'TCH-103', fullName: 'Bilal', authorities: ['teacher' as const] },
  ];

  // Teacher Ahmed is only in-charge of Class 8 - Sec A
  const ahmedAuth = getAuthorizedClassSectionsForUser({
    currentRole: 'teacher',
    userProfile: { loginId: 'TCH-101', displayName: 'Ahmed', role: 'teacher' },
    classes,
    staff,
  });
  assert.equal(ahmedAuth.isAdmin, false);
  assert.equal(ahmedAuth.isClassInCharge, true);
  assert.equal(ahmedAuth.hasAnyAuthority, true);
  assert.equal(ahmedAuth.authorizedCohorts.length, 1);
  assert.equal(ahmedAuth.authorizedCohorts[0].cohortLabel, 'Class 8 - Sec A');

  // Teacher Bilal is not in-charge of any section
  const bilalAuth = getAuthorizedClassSectionsForUser({
    currentRole: 'teacher',
    userProfile: { loginId: 'TCH-103', displayName: 'Bilal', role: 'teacher' },
    classes,
    staff,
  });
  assert.equal(bilalAuth.hasAnyAuthority, false);
  assert.equal(bilalAuth.authorizedCohorts.length, 0);

  // Admin has authority over all sections
  const adminAuth = getAuthorizedClassSectionsForUser({
    currentRole: 'institution_admin',
    userProfile: { loginId: 'ADM-101', displayName: 'Admin', role: 'institution_admin' },
    classes,
    staff,
  });
  assert.equal(adminAuth.isAdmin, true);
  assert.equal(adminAuth.authorizedCohorts.length, 3);
});

test('buildTranscriptAcademicSummary merges actual scores with ungraded subjects accurately', () => {
  const subjects = ['Mathematics', 'Computer Science', 'General Science'];
  const exams = [
    { id: 'ex-1', name: 'Midterm', subject: 'Mathematics', maxMarks: 100 },
    { id: 'ex-2', name: 'Midterm', subject: 'Computer Science', maxMarks: 100 },
  ];
  const scores = [{ id: 'sc-1', examId: 'ex-1', marksObtained: 92 }];

  const summary = buildTranscriptAcademicSummary(scores, exams, 'k12_letter', subjects);
  assert.equal(summary.rows.length, 3);
  assert.equal(summary.hasAnyResult, true);
  assert.equal(summary.announcedCount, 1);
  assert.equal(summary.rows[0].hasResult, true);
  assert.equal(summary.rows[0].marksObtained, 92);
  assert.equal(summary.rows[0].grade, 'A+');
  assert.equal(summary.rows[0].resultLabel, 'PASS');
  assert.equal(summary.rows[1].hasResult, false);
  assert.equal(summary.rows[1].resultLabel, 'No result announced yet');
  assert.equal(summary.totalObtained, 92);
  assert.equal(summary.totalMax, 100);
  assert.equal(summary.overallPercentage, 92);
});

test('formatTranscriptSerialNumber, getInstitutionCrestInitials, and formatClassTeacherSignatureTitle format accurately', () => {
  assert.equal(formatTranscriptSerialNumber('STU-101', 2026), 'TR-2026-0101');
  assert.equal(getInstitutionCrestInitials('ABDULLAH PUBLIC SCHOOL'), 'APS');
  assert.equal(formatClassTeacherSignatureTitle('ahmed'), 'Ahmed - Class Teacher');
  assert.equal(formatClassTeacherSignatureTitle('Not assigned yet'), 'Not assigned yet - Class Teacher');
});

test('calculatePassingThresholdBadge computes live percentage required to pass', () => {
  assert.equal(calculatePassingThresholdBadge(50, 25).label, '50% required to pass');
  assert.equal(calculatePassingThresholdBadge(100, 40).label, '40% required to pass');
  assert.equal(calculatePassingThresholdBadge(0, 25).isValid, false);
});

test('calculateExamRosterMetrics shows "No result announced yet" when marks are null and computes KPIs when graded', () => {
  const ungradedSummary = calculateExamRosterMetrics(
    [
      {
        studentId: 'stu-101',
        studentName: 'ali',
        rollId: 'STU-101',
        className: 'Class 8',
        section: 'A',
        attendance: 'P',
        marks: null,
        remarks: '',
      },
    ],
    100,
    40
  );

  assert.equal(ungradedSummary.kpis.progressLabel, '0/1 Marked');
  assert.equal(ungradedSummary.kpis.classAverageFormatted, 'No result announced yet');
  assert.equal(ungradedSummary.kpis.passFailRatioLabel, 'No result announced yet');
  assert.equal(ungradedSummary.kpis.topScorer, null);
  assert.equal(ungradedSummary.rows[0].statusLabel, 'No result announced yet');
  assert.equal(ungradedSummary.rows[0].grade, '—');

  const summary = calculateExamRosterMetrics(
    [
      {
        studentId: 'stu-101',
        studentName: 'ali',
        rollId: 'STU-101',
        className: 'Class 8',
        section: 'A',
        attendance: 'P',
        marks: 48,
        remarks: 'Exceptional algebraic problem solving and clear steps.',
      },
      {
        studentId: 'stu-102',
        studentName: 'Zainab Fatima',
        rollId: 'STU-102',
        className: 'Class 8',
        section: 'A',
        attendance: 'P',
        marks: 36,
        remarks: 'Good grasp of linear equations; review quadratic factoring.',
      },
      {
        studentId: 'stu-103',
        studentName: 'Bilal Ahmed',
        rollId: 'STU-103',
        className: 'Class 8',
        section: 'A',
        attendance: 'P',
        marks: 18,
        remarks: 'Needs remedial practice on algebraic expressions.',
      },
    ],
    50,
    25
  );

  assert.equal(summary.kpis.progressLabel, '3/3 Marked');
  assert.equal(summary.kpis.progressPercentage, 100);
  // All marked students included: (96 + 72 + 36) / 3 = 68.0% -> Grade C
  assert.equal(summary.kpis.classAverageFormatted, '68.0%');
  assert.equal(summary.kpis.classAverageGrade, 'C');
  assert.equal(summary.kpis.passFailRatioLabel, '2 Pass • 1 Fail');
  assert.equal(summary.kpis.topScorer?.studentName, 'Ali');
  assert.equal(summary.kpis.topScorer?.summaryText, '48/50 • 96%');

  assert.equal(summary.rows[0].displayName, 'Ali');
  assert.equal(summary.rows[0].isTopScorer, true);
  assert.equal(summary.rows[0].grade, 'A+');
  assert.equal(summary.rows[0].gradeTone, 'emerald');
  assert.equal(summary.rows[0].statusLabel, 'PASS');

  assert.equal(summary.rows[1].grade, 'B');
  assert.equal(summary.rows[1].gradeTone, 'indigo');
  assert.equal(summary.rows[1].statusLabel, 'PASS');

  assert.equal(summary.rows[2].grade, 'F');
  assert.equal(summary.rows[2].gradeTone, 'rose');
  assert.equal(summary.rows[2].statusLabel, 'NEEDS RETEST');
});

test('getDefaultSectionStream and getSectionStreamMeta resolve Primary, Middle Level, and Matric streams accurately', () => {
  assert.equal(getDefaultSectionStream('Class 4'), 'primary_general');
  assert.equal(getDefaultSectionStream('Class 8'), 'middle_level');
  assert.equal(getDefaultSectionStream('Class 9'), 'matric_biology');

  const primaryMeta = getSectionStreamMeta('Class 3');
  assert.equal(primaryMeta.stream, 'primary_general');
  assert.equal(primaryMeta.streamLabel, 'Primary General Curriculum');
  assert.equal(primaryMeta.books.length, 7);

  const middleMeta = getSectionStreamMeta('Class 8');
  assert.equal(middleMeta.stream, 'middle_level');
  assert.ok(middleMeta.streamLabel.includes('Middle Level Curriculum (9 Books'));
  assert.equal(middleMeta.books.length, 9);

  const matricBio = getSectionStreamMeta('Class 9', 'matric_biology');
  assert.equal(matricBio.stream, 'matric_biology');
  assert.equal(matricBio.streamLabel, 'Science — Biology Stream');
  assert.equal(matricBio.books.length, 9);
  assert.ok(matricBio.books.includes('Biology'));
  assert.ok(!matricBio.books.includes('Computer Science'));

  const matricComp = getSectionStreamMeta('Class 9', 'matric_computer');
  assert.equal(matricComp.stream, 'matric_computer');
  assert.equal(matricComp.streamLabel, 'Science — Computer Science (ICS) Stream');
  assert.equal(matricComp.books.length, 9);
  assert.ok(matricComp.books.includes('Computer Science'));
  assert.ok(!matricComp.books.includes('Biology'));

  const matricArts = getSectionStreamMeta('Class 10', 'matric_arts');
  assert.equal(matricArts.stream, 'matric_arts');
  assert.equal(matricArts.streamLabel, 'Arts / Humanities Stream');
  assert.equal(matricArts.books.length, 9);
  assert.ok(matricArts.books.includes('Civics'));
});

test('calculateMasterBroadsheetMetrics computes multi-column matrix totals, overall percentage, overall grade, and graded book counts', () => {
  const books = ['English', 'Urdu', 'Mathematics', 'General Science'];
  const students = [
    { id: 'stu-101', fullName: 'ali', rollId: 'STU-101', className: 'Class 8', section: 'A' },
    { id: 'stu-102', fullName: 'zainab', rollId: 'STU-102', className: 'Class 8', section: 'A' },
  ];
  const bookMarksMatrix: Record<string, Record<string, number | null>> = {
    'stu-101': {
      English: 92,
      Urdu: 90,
      Mathematics: 96,
      'General Science': 94,
    },
    'stu-102': {
      English: null,
      Urdu: null,
      Mathematics: null,
      'General Science': null,
    },
  };

  const result = calculateMasterBroadsheetMetrics({
    students,
    books,
    bookMarksMatrix,
    perBookMaxMarks: 100,
    perBookPassingMarks: 40,
  });

  assert.equal(result.gradedSubjectsCount, 4);
  assert.equal(result.totalSubjectsCount, 4);
  assert.equal(result.subjectsGradedBadge, '4/4 Subjects Graded');
  assert.equal(result.bundleSummaryBadge, 'Full-Term Bundle (4 Books • 400 Total Marks)');

  const aliRow = result.rows[0];
  assert.equal(aliRow.displayName, 'Ali');
  assert.equal(aliRow.grandTotal, 372);
  assert.equal(aliRow.maxTotal, 400);
  assert.equal(aliRow.overallPercentage, 93);
  assert.equal(aliRow.overallGrade, 'A+');
  assert.equal(aliRow.isPass, true);
  assert.equal(aliRow.isTopScorer, true);

  const zainabRow = result.rows[1];
  assert.equal(zainabRow.isAnyBookGraded, false);
  assert.equal(zainabRow.overallGrade, '—');
  assert.equal(zainabRow.statusLabel, 'No result announced yet');

  assert.equal(result.kpis.markedCount, 1);
  assert.equal(result.kpis.totalCount, 2);
  assert.equal(result.kpis.topScorer?.studentName, 'Ali');
  assert.equal(result.kpis.topScorer?.summaryText, '372/400 • 93%');
});

test('sortAcademicClassesNumerically, getClassLevelBadge, and getCompactSectionStreamBadge format minimalist classes & sections UI properly', () => {
  const unsorted = [
    { id: 'c10', name: 'Class 10' },
    { id: 'c8', name: 'Class 8' },
    { id: 'c9', name: 'Class 9' },
    { id: 'c7', name: 'Class 7' },
  ];
  const sorted = sortAcademicClassesNumerically(unsorted);
  assert.deepEqual(
    sorted.map(c => c.name),
    ['Class 7', 'Class 8', 'Class 9', 'Class 10']
  );

  assert.equal(getClassLevelBadge('Class 8').label, 'Middle');
  assert.equal(getClassLevelBadge('Class 9').label, 'Matric');
  assert.equal(getClassLevelBadge('Class 10').label, 'Matric');

  assert.equal(getCompactSectionStreamBadge('Class 8', 'middle_level'), '📚 Middle General');
  assert.equal(getCompactSectionStreamBadge('Class 9', 'matric_biology'), '🧬 Biology Stream');
  assert.equal(getCompactSectionStreamBadge('Class 9', 'matric_computer'), '💻 Computer (ICS)');
  assert.equal(getCompactSectionStreamBadge('Class 10', 'matric_arts'), '🎨 Arts Stream');
});

test('addSubjectToSectionList, removeSubjectFromSectionList, and getSectionStreamMeta sync custom section subjects with Exam Engine', () => {
  const defaultMeta = getSectionStreamMeta('Class 8', 'middle_level');
  assert.equal(defaultMeta.books.length, 9);
  assert.equal(defaultMeta.defaultBooks.length, 9);

  // Remove History
  const afterRemove = removeSubjectFromSectionList(defaultMeta.books, 'History');
  assert.equal(afterRemove.length, 8);
  assert.equal(afterRemove.includes('History'), false);

  // Add custom subject Arabic (auto-capitalized from lowercase) and Drawing
  const afterAdd1 = addSubjectToSectionList(afterRemove, 'arabic');
  assert.equal(afterAdd1.length, 9);
  assert.equal(afterAdd1.includes('Arabic'), true);

  // Duplicate add should be ignored
  const afterDup = addSubjectToSectionList(afterAdd1, 'ARABIC');
  assert.equal(afterDup.length, 9);

  const afterAdd2 = addSubjectToSectionList(afterAdd1, 'Drawing');
  assert.equal(afterAdd2.length, 10);
  assert.equal(afterAdd2.includes('Drawing'), true);

  // Verify getSectionStreamMeta reflects customSectionSubjects while keeping defaultBooks intact for Reset
  const customMeta = getSectionStreamMeta('Class 8', 'middle_level', undefined, afterAdd2);
  assert.equal(customMeta.books.length, 10);
  assert.equal(customMeta.shortBadge, 'Middle Level (10 Books)');
  assert.equal(customMeta.defaultBooks.length, 9);

  // Verify getAuthorizedClassSectionsForUser syncs customSubjects to Exam Engine cohorts
  const auth = getAuthorizedClassSectionsForUser({
    currentRole: 'institution_admin',
    userProfile: { role: 'institution_admin', authorities: ['admin'] },
    classes: [
      {
        id: 'cls-8',
        name: 'Class 8',
        sections: [
          {
            id: 'sec-8a',
            name: 'Section A',
            capacity: 40,
            inChargeId: 'stf-1',
            inChargeName: 'Ahmed',
            curriculumStream: 'middle_level',
            customSubjects: afterAdd2,
          },
        ],
      },
    ],
    staff: [],
  });

  assert.equal(auth.authorizedCohorts.length, 1);
  assert.deepEqual(auth.authorizedCohorts[0].subjects, afterAdd2);
  assert.equal(auth.authorizedCohorts[0].subjects.includes('Arabic'), true);
  assert.equal(auth.authorizedCohorts[0].subjects.includes('History'), false);
});

test('Adversarial QA: calculateGrade never drops fractional boundary values (79.995, 89.995, 92.995, 59.995) to F', () => {
  assert.equal(calculateGrade(79.995, 'k12_letter').letter, 'B');
  assert.equal(calculateGrade(89.995, 'k12_letter').letter, 'A');
  assert.equal(calculateGrade(59.995, 'k12_letter').letter, 'D');
  assert.equal(calculateGrade(92.995, 'university_gpa').letter, 'A-');
  assert.equal(calculateGrade(79.995, 'university_gpa').letter, 'C+');
  assert.equal(calculateGrade(NaN, 'k12_letter').letter, 'F');
  assert.equal(calculateGrade(-10, 'k12_letter').letter, 'F');
  assert.equal(calculateGrade(150, 'k12_letter').letter, 'A+');
});

test('Adversarial QA: calculateAggregates handles empty arrays, NaN, negative, and exceeding scores cleanly', () => {
  const empty = calculateAggregates([]);
  assert.equal(empty.totalObtained, 0);
  assert.equal(empty.totalMax, 0);
  assert.equal(empty.percentage, 0);
  assert.equal(empty.grade, 'N/A');
  assert.equal(empty.isPass, false);

  const clamped = calculateAggregates([
    { marksObtained: 150, maxMarks: 100 }, // clamped to 100
    { marksObtained: -20, maxMarks: 100 }, // clamped to 0
    { marksObtained: Number.NaN, maxMarks: 100 }, // treated as 0
  ]);
  assert.equal(clamped.totalObtained, 100);
  assert.equal(clamped.totalMax, 300);
  assert.equal(clamped.percentage, 33.3);
  assert.equal(clamped.grade, 'F');
});

test('Adversarial QA: calculateExamRosterMetrics honors passingMarks === 0 and marks all tied top scorers', () => {
  const summary = calculateExamRosterMetrics(
    [
      { studentId: 's1', studentName: 'Ali', rollId: 'R1', className: 'Class 8', section: 'A', attendance: 'P', marks: 0, remarks: '' },
      { studentId: 's2', studentName: 'Sara', rollId: 'R2', className: 'Class 8', section: 'A', attendance: 'P', marks: 90, remarks: '' },
      { studentId: 's3', studentName: 'Omar', rollId: 'R3', className: 'Class 8', section: 'A', attendance: 'P', marks: 90, remarks: '' },
    ],
    100,
    0
  );

  // passingMarks === 0 must be preserved (not coerced to 50)
  assert.equal(summary.rows[0].passingMarks, 0);
  assert.equal(summary.rows[0].isPass, true);
  assert.equal(summary.rows[0].statusLabel, 'PASS');

  // Both tied top scorers (90/100) must be flagged
  assert.equal(summary.rows[1].isTopScorer, true);
  assert.equal(summary.rows[2].isTopScorer, true);

  // Class average includes all 3 students: (0 + 90 + 90) / 3 = 60.0%
  assert.equal(summary.kpis.classAveragePercentage, 60);
  assert.equal(summary.kpis.classAverageFormatted, '60.0%');
});

test('Adversarial QA: calculateMasterBroadsheetMetrics uses graded-books denominator for partial broadsheet grading', () => {
  const result = calculateMasterBroadsheetMetrics({
    students: [{ id: 'stu-1', fullName: 'ali', rollId: 'STU-1', className: 'Class 8', section: 'A' }],
    books: ['English', 'Urdu', 'Mathematics', 'Science'],
    bookMarksMatrix: {
      'stu-1': {
        English: 90,
        Urdu: null,
        Mathematics: null,
        Science: null,
      },
    },
    perBookMaxMarks: 100,
    perBookPassingMarks: 40,
  });

  const row = result.rows[0];
  assert.equal(row.gradedBooksCount, 1);
  assert.equal(row.grandTotal, 90);
  assert.equal(row.maxTotal, 400);
  assert.equal(row.overallPercentage, 90);
  assert.equal(row.overallGrade, 'A+');
  assert.equal(row.isPass, true);
});

test('Adversarial QA: convertPkrAmountToWords supports Billions and Trillions accurately', () => {
  assert.equal(convertPkrAmountToWords(2_000_000_000), 'Pakistani Rupees Two Billion Only');
  assert.equal(convertPkrAmountToWords(1_000_000_000_000), 'Pakistani Rupees One Trillion Only');
  assert.equal(convertPkrAmountToWords(0), 'Pakistani Rupees Zero Only');
  assert.equal(convertPkrAmountToWords(Number.NaN), 'Pakistani Rupees Zero Only');
});

test('Adversarial QA: generateFeeInstallments recovers safely from malformed date strings', () => {
  const installments = generateFeeInstallments(9000, 3, 'not-a-valid-date');
  assert.equal(installments.length, 3);
  installments.forEach(inst => {
    assert.match(inst.dueDate, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(inst.amount, 3000);
  });
});

test('Adversarial QA: resolveLoggedInStudent returns null on unmatched profile instead of leaking students[0]', () => {
  const roster = [
    { id: 'stu-1', rollId: 'STU-101', fullName: 'Ali Khan' },
    { id: 'stu-2', rollId: 'STU-102', fullName: 'Zainab Fatima' },
  ];
  const unmatched = resolveLoggedInStudent(roster, {
    studentId: 'stu-999',
    loginId: 'STU-999',
    displayName: 'Unknown Student',
    role: 'student',
  });
  assert.equal(unmatched, null);

  const unmatchedChild = resolveLoggedInStudent(roster, null, 'stu-nonexistent');
  assert.equal(unmatchedChild, null);

  const matched = resolveLoggedInStudent(roster, { loginId: 'STU-102', role: 'student' });
  assert.equal(matched?.id, 'stu-2');
});

test('Adversarial QA: parseStudentCsv obeys RFC 4180 quotes and sanitizeCsvCell neutralizes CWE-1236 formulas', () => {
  const csv = [
    'Name,Roll ID,Class,Section,Gender,Guardian Name,Guardian Phone,Guardian Email',
    '"Khan, ""Ali"" Jr.",STU-501,"Class 8, Honors",A,Male,"Tariq, Sr.",+923001112222,tariq@example.com',
  ].join('\r\n');

  const parsed = parseStudentCsv(csv);
  assert.equal(parsed.success, true);
  assert.equal(parsed.students.length, 1);
  assert.equal(parsed.students[0].fullName, 'Khan, "Ali" Jr.');
  assert.equal(parsed.students[0].className, 'Class 8, Honors');
  assert.equal(parsed.students[0].guardianName, 'Tariq, Sr.');

  assert.equal(sanitizeCsvCell('=CMD("calc")').startsWith(`"'=`), true);
  assert.equal(sanitizeCsvCell('+1234').startsWith("'+"), true);
  assert.equal(sanitizeCsvCell('-1234').startsWith("'-"), true);
  assert.equal(sanitizeCsvCell('@SUM(A1:A2)').startsWith("'@"), true);
});

test('Adversarial QA: getStudentAvatarUrl XML-escapes malicious name payloads inside generated SVG', () => {
  const uri = getStudentAvatarUrl({ fullName: '<script>alert("xss")</script>' });
  assert.equal(uri.startsWith('data:image/svg+xml;utf8,'), true);
  const decoded = decodeURIComponent(uri.replace('data:image/svg+xml;utf8,', ''));
  assert.equal(decoded.includes('<script>'), false);
  assert.equal(decoded.includes('&lt;'), true);
});

test('Adversarial QA: detectTimetableConflicts catches reversed/zero-length windows and class double-booking', () => {
  const existing = [
    {
      id: 'slot-1',
      institutionId: 'inst-1',
      classId: 'cls-8',
      className: 'Class 8',
      section: 'A',
      subject: 'Mathematics',
      teacherId: 't-1',
      teacherName: 'Ahmed',
      room: 'Room 101',
      day: 'Monday' as const,
      startTime: '08:00',
      endTime: '08:45',
    },
  ];

  // Reversed time window
  const reversed = detectTimetableConflicts(existing, {
    institutionId: 'inst-1',
    classId: 'cls-8',
    className: 'Class 8',
    section: 'B',
    subject: 'Physics',
    teacherId: 't-2',
    teacherName: 'Bilal',
    room: 'Room 102',
    day: 'Monday',
    startTime: '10:00',
    endTime: '09:30',
  });
  assert.equal(reversed.hasConflict, true);
  assert.ok(reversed.reason?.includes('Invalid Time Window'));

  // Zero-length time window
  const zeroLen = detectTimetableConflicts(existing, {
    institutionId: 'inst-1',
    classId: 'cls-8',
    className: 'Class 8',
    section: 'B',
    subject: 'Physics',
    teacherId: 't-2',
    teacherName: 'Bilal',
    room: 'Room 102',
    day: 'Monday',
    startTime: '10:00',
    endTime: '10:00',
  });
  assert.equal(zeroLen.hasConflict, true);

  // Class/section double-booking (different teacher & different room, same class & section)
  const classDup = detectTimetableConflicts(existing, {
    institutionId: 'inst-1',
    classId: 'cls-8',
    className: 'Class 8',
    section: 'A',
    subject: 'English',
    teacherId: 't-2',
    teacherName: 'Bilal',
    room: 'Room 202',
    day: 'Monday',
    startTime: '08:15',
    endTime: '09:00',
  });
  assert.equal(classDup.hasConflict, true);
  assert.ok(classDup.reason?.includes('Class Conflict'));
});

test('Adversarial QA: calculateAttendanceStats uses standardized 0.5 Late weight and getLocalISODate returns YYYY-MM-DD', () => {
  const stats = calculateAttendanceStats([
    { id: '1', institutionId: 'i1', targetId: 's1', targetName: 'Ali', targetType: 'Student', date: '2026-11-10', status: 'Present', recordedBy: 'admin', recordedAt: '2026-11-10T08:00:00Z' },
    { id: '2', institutionId: 'i1', targetId: 's1', targetName: 'Ali', targetType: 'Student', date: '2026-11-11', status: 'Late', recordedBy: 'admin', recordedAt: '2026-11-11T08:00:00Z' },
    { id: '3', institutionId: 'i1', targetId: 's1', targetName: 'Ali', targetType: 'Student', date: '2026-11-12', status: 'Absent', recordedBy: 'admin', recordedAt: '2026-11-12T08:00:00Z' },
    { id: '4', institutionId: 'i1', targetId: 's1', targetName: 'Ali', targetType: 'Student', date: '2026-11-13', status: 'Excused', recordedBy: 'admin', recordedAt: '2026-11-13T08:00:00Z' },
  ]);
  // (1 + 0.5 + 0 + 1) / 4 = 2.5 / 4 = 62.5%
  assert.equal(stats.percentage, 62.5);
  assert.equal(stats.isChronicAbsentee, false);

  assert.match(getLocalISODate(new Date(2026, 10, 5)), /^2026-11-05$/);
});

// ============================================================================
// V2 ADVERSARIAL & REGRESSION AUDIT SUITE (A5, A9, A10, A16, B1–B12 + RBAC)
// ============================================================================

test('V2 A5: calculateAttendanceStats returns 0% (never 100%) when attendance records are empty', () => {
  const empty = calculateAttendanceStats([]);
  assert.equal(empty.total, 0);
  assert.equal(empty.present, 0);
  assert.equal(empty.percentage, 0);
  assert.equal(empty.isChronicAbsentee, false);
});

test('V2 A9: calculateExamRosterMetrics emits grade P (never F) when passingMarks is below preset F threshold', () => {
  const res = calculateExamRosterMetrics(
    [
      {
        studentId: 'stu-1',
        studentName: 'Ali',
        rollId: 'STU-101',
        className: 'Class 8',
        section: 'A',
        attendance: 'P',
        marks: 45,
        remarks: '',
      },
    ],
    100,
    40,
    'k12_letter'
  );
  assert.equal(res.rows[0].isPass, true);
  assert.equal(res.rows[0].statusLabel, 'PASS');
  assert.equal(res.rows[0].grade, 'P');
  assert.equal(res.rows[0].gradeTone, 'amber');
});

test('V2 A9: calculateMasterBroadsheetMetrics emits grade P (never F) when passing student percentage is below preset F cutoff', () => {
  const res = calculateMasterBroadsheetMetrics({
    students: [{ id: 'stu-1', fullName: 'Ali', rollId: 'STU-101', className: 'Class 8', section: 'A' }],
    books: ['English', 'Math'],
    bookMarksMatrix: { 'stu-1': { English: 45, Math: 45 } },
    perBookMaxMarks: 100,
    perBookPassingMarks: 40,
    gradingPreset: 'k12_letter',
  });
  assert.equal(res.rows[0].isPass, true);
  assert.equal(res.rows[0].overallGrade, 'P');
  assert.equal(res.rows[0].gradeTone, 'amber');
});

test('V2 A10: calculateMasterBroadsheetMetrics topScorer denominator uses gradedBooksCount * perBookMaxMarks', () => {
  const res = calculateMasterBroadsheetMetrics({
    students: [{ id: 'stu-1', fullName: 'Zainab', rollId: 'STU-102', className: 'Class 8', section: 'A' }],
    books: ['English', 'Urdu', 'Math', 'Science', 'History', 'Geography', 'Computer'],
    bookMarksMatrix: {
      'stu-1': {
        English: 90,
        Urdu: 80,
        Math: null,
        Science: null,
        History: null,
        Geography: null,
        Computer: null,
      },
    },
    perBookMaxMarks: 100,
    perBookPassingMarks: 40,
  });
  assert.equal(res.kpis.topScorer?.marks, 170);
  assert.equal(res.kpis.topScorer?.maxMarks, 200);
  assert.equal(res.kpis.topScorer?.percentage, 85);
  assert.equal(res.kpis.topScorer?.summaryText, '170/200 • 85%');
});

test('V2 A16/H-06: isSafeAvatarUri and getStudentAvatarUrl reject javascript:, vbscript:, data:text/html, and data:image/svg+xml', () => {
  assert.equal(isSafeAvatarUri('javascript:alert(1)'), false);
  assert.equal(isSafeAvatarUri('JAVASCRIPT:alert(1)'), false);
  assert.equal(isSafeAvatarUri('vbscript:msgbox(1)'), false);
  assert.equal(isSafeAvatarUri('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeAvatarUri('data:image/svg+xml;base64,PHN2Zy8+'), false);
  assert.equal(isSafeAvatarUri('//evil.example.com/x.png'), false);

  assert.equal(isSafeAvatarUri('https://cdn.example.com/photo.jpg'), true);
  assert.equal(isSafeAvatarUri('/assets/avatar.png'), true);
  assert.equal(isSafeAvatarUri('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);
  assert.equal(isSafeAvatarUri('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isSafeAvatarUri('data:image/webp;base64,UklGRh4='), true);

  const sanitized = getStudentAvatarUrl({
    fullName: 'Ali Khan',
    avatar: 'javascript:alert(document.cookie)',
  });
  assert.equal(sanitized.startsWith('data:image/svg+xml;utf8,'), true);
  assert.equal(sanitized.includes('javascript:'), false);
});

test('V2 B1: generateFeeInstallments clamps count 0 and negative values safely to at least 1 installment', () => {
  const zeroCount = generateFeeInstallments(12000, 0, '2026-11-10');
  assert.equal(zeroCount.length, 1);
  assert.equal(zeroCount[0].amount, 12000);

  const negCount = generateFeeInstallments(12000, -5, '2026-11-10');
  assert.equal(negCount.length, 1);
  assert.equal(negCount[0].amount, 12000);
});

test('V2 B2: generateFeeInstallments clamps zero and negative frequencyDays to 30 days', () => {
  const negFreq = generateFeeInstallments(9000, 3, '2026-01-10', -15);
  assert.equal(negFreq.length, 3);
  assert.equal(negFreq[0].dueDate, '2026-01-10');
  assert.ok(negFreq[1].dueDate > negFreq[0].dueDate);
  assert.ok(negFreq[2].dueDate > negFreq[1].dueDate);

  const zeroFreq = generateFeeInstallments(6000, 2, '2026-01-10', 0);
  assert.ok(zeroFreq[1].dueDate > zeroFreq[0].dueDate);
});

test('V2 B3: convertPkrAmountToWords handles negative amounts cleanly', () => {
  assert.equal(
    convertPkrAmountToWords(-1500),
    'Pakistani Rupees Minus One Thousand Five Hundred Only'
  );
  assert.equal(convertPkrAmountToWords(-42), 'Pakistani Rupees Minus Forty-Two Only');
});

test('V2 B4: convertPkrAmountToWords handles Quadrillion and extreme large numbers without undefined tokens', () => {
  const oneQuad = convertPkrAmountToWords(1_000_000_000_000_000);
  assert.equal(oneQuad, 'Pakistani Rupees One Quadrillion Only');
  assert.equal(oneQuad.includes('undefined'), false);

  const huge = convertPkrAmountToWords(1e20);
  assert.equal(huge.includes('undefined'), false);
  assert.equal(huge.includes('NaN'), false);
  assert.equal(huge, 'Pakistani Rupees Amount Exceeds Word Limit');
});

test('V2 B6: parseStudentCsv parses RFC 4180 multiline quoted fields and omits placeholder phone numbers', () => {
  const csv = [
    'Full Name,Roll ID,Class,Section,Gender,Guardian Name,Guardian Phone,Guardian Email',
    '"Smith,\nJohn",STU-801,Class 8,A,Male,"Smith,\nJane",,jane@example.com',
  ].join('\n');

  const res = parseStudentCsv(csv);
  assert.equal(res.success, true);
  assert.equal(res.errors.length, 0);
  assert.equal(res.students.length, 1);
  assert.equal(res.students[0].fullName, 'Smith, John');
  assert.equal(res.students[0].guardianName, 'Smith,\nJane');
  assert.equal(res.students[0].guardianPhone, '');
});

test('V2 B7: applyStudentFeeAdjustment clamps PERCENT discountValue to [0, 100]', () => {
  const baseBreakdown = generateMonthlyFeeBreakdown(5000, '2026-11-10', undefined, '2026-11-16', undefined, {
    sessionStartYear: 2026,
    sessionStartMonth: 4,
  });
  const inv: FeeInvoice = {
    id: 'inv-b7',
    invoiceNumber: 'INV-2026-707',
    institutionId: 'inst-1',
    studentId: 'stu-1',
    studentName: 'Ali',
    rollId: 'STU-101',
    className: 'Class 8',
    category: 'Tuition',
    billingMode: 'monthly',
    baseMonthlyAmount: 5000,
    monthlyAmount: 5000,
    monthlyBreakdown: baseBreakdown,
    totalAmount: 60000,
    discount: 0,
    netAmount: 60000,
    paidAmount: 0,
    dueDate: '2026-11-10',
    status: 'Pending',
    lateFineApplied: 0,
    academicPeriod: '2026-2027',
    installments: [],
  };

  const overDiscount = applyStudentFeeAdjustment(
    inv,
    {
      targetMonthKey: '2026-11',
      discountType: 'PERCENT',
      discountValue: 175,
      discountScope: 'single_month',
    },
    { sessionStartYear: 2026, sessionStartMonth: 4 }
  );
  assert.equal(overDiscount.studentDiscountValue, 100);
  const nov = overDiscount.monthlyBreakdown?.find(m => m.monthKey === '2026-11');
  assert.equal(nov?.amount, 0);

  const negDiscount = applyStudentFeeAdjustment(
    inv,
    {
      targetMonthKey: '2026-11',
      discountType: 'PERCENT',
      discountValue: -25,
      discountScope: 'single_month',
    },
    { sessionStartYear: 2026, sessionStartMonth: 4 }
  );
  assert.equal(negDiscount.studentDiscountValue ?? 0, 0);
});

test('V2 B8: 100% PERCENT discount marks zero-balance month as Paid automatically', () => {
  const baseBreakdown = generateMonthlyFeeBreakdown(5000, '2026-11-10', undefined, '2026-11-16', undefined, {
    sessionStartYear: 2026,
    sessionStartMonth: 4,
  });
  const inv: FeeInvoice = {
    id: 'inv-b8',
    invoiceNumber: 'INV-2026-708',
    institutionId: 'inst-1',
    studentId: 'stu-1',
    studentName: 'Ali',
    rollId: 'STU-101',
    className: 'Class 8',
    category: 'Tuition',
    billingMode: 'monthly',
    baseMonthlyAmount: 5000,
    monthlyAmount: 5000,
    monthlyBreakdown: baseBreakdown,
    totalAmount: 60000,
    discount: 0,
    netAmount: 60000,
    paidAmount: 0,
    dueDate: '2026-11-10',
    status: 'Overdue',
    lateFineApplied: 0,
    academicPeriod: '2026-2027',
    installments: [],
  };

  const discounted100 = applyStudentFeeAdjustment(
    inv,
    {
      targetMonthKey: '2026-11',
      discountType: 'PERCENT',
      discountValue: 100,
      discountScope: 'single_month',
    },
    { sessionStartYear: 2026, sessionStartMonth: 4 }
  );
  const novEntry = discounted100.monthlyBreakdown?.find(m => m.monthKey === '2026-11');
  assert.equal(novEntry?.amount, 0);
  assert.equal(novEntry?.status, 'Paid');

  const novMetrics = getInvoicePeriodMetrics(discounted100, '2026-11', {
    referenceDateStr: '2026-11-16',
    sessionStartYear: 2026,
    sessionStartMonth: 4,
  });
  assert.equal(novMetrics.status, 'Paid');
  assert.equal(novMetrics.pendingAmount, 0);
  assert.equal(novMetrics.lateFine, 0);
});

test('V2 Installment Preservation: applyStudentFeeAdjustment preserves already Paid installments and redistributes only unpaid remainder', () => {
  const inv: FeeInvoice = {
    id: 'inv-inst-1',
    invoiceNumber: 'INV-2026-901',
    institutionId: 'inst-1',
    studentId: 'stu-1',
    studentName: 'Ali',
    rollId: 'STU-101',
    className: 'Class 8',
    category: 'Tuition',
    billingMode: 'installment',
    baseMonthlyAmount: 5000,
    monthlyAmount: 5000,
    totalAmount: 60000,
    discount: 0,
    netAmount: 60000,
    paidAmount: 20000,
    dueDate: '2026-04-10',
    status: 'Partial',
    lateFineApplied: 0,
    academicPeriod: '2026-2027',
    installments: [
      { installmentNumber: 1, amount: 20000, dueDate: '2026-04-10', status: 'Paid', paidDate: '2026-04-08' },
      { installmentNumber: 2, amount: 20000, dueDate: '2026-08-10', status: 'Pending' },
      { installmentNumber: 3, amount: 20000, dueDate: '2026-12-10', status: 'Pending' },
    ],
  };

  const adjusted = applyStudentFeeAdjustment(
    inv,
    {
      targetMonthKey: '2026-08',
      discountType: 'PKR',
      discountValue: 1000,
      discountScope: 'academic_year',
    },
    { sessionStartYear: 2026, sessionStartMonth: 4 }
  );

  // Paid installment 1 MUST remain Paid with original amount & paidDate
  assert.equal(adjusted.installments[0].status, 'Paid');
  assert.equal(adjusted.installments[0].amount, 20000);
  assert.equal(adjusted.installments[0].paidDate, '2026-04-08');

  // Remaining unpaid net balance (48,000 - 20,000 = 28,000) split across installments 2 & 3 = 14,000 each
  assert.equal(adjusted.installments[1].amount, 14000);
  assert.equal(adjusted.installments[2].amount, 14000);
});

test('V2 B9: calculateCappedMonthlyLateFine treats NaN fineAmount as 0 instead of defaulting to 50', () => {
  const res = calculateCappedMonthlyLateFine({
    monthKey: '2026-07',
    dueDate: '2026-07-10',
    rawPending: 5000,
    referenceDateStr: '2026-11-16',
    fineType: 'per_day',
    fineAmount: Number.NaN,
    fineStartDay: 11,
    fineEndDay: 25,
  });
  assert.equal(res.lateFine, 0);
  assert.equal(Number.isNaN(res.lateFine), false);
});

test('V2 B10–B12 & H-05: RBAC restricts hasAdminBadge strictly to staff roles and fails closed for unknown roles', () => {
  // B10: student/parent with spoofed authorities:['admin'] MUST NOT receive admin badge or staff-only modules
  assert.equal(hasAdminBadge({ role: 'student', authorities: ['admin'] }), false);
  assert.equal(hasAdminBadge({ role: 'parent', authorities: ['admin'] }), false);
  assert.equal(canAccessModule('dashboard', { role: 'student', authorities: ['admin'] }), false);
  assert.equal(canAccessModule('classes', { role: 'student', authorities: ['admin'] }), false);
  assert.equal(canAccessModule('staff', { role: 'parent', authorities: ['admin'] }), false);
  assert.equal(canAccessModule('audit_trail', { role: 'parent', authorities: ['admin'] }), false);

  // Legitimate dual-authority teacher/registrar with admin badge retains admin access
  assert.equal(hasAdminBadge({ role: 'teacher', authorities: ['teacher', 'admin'] }), true);
  assert.equal(canAccessModule('fees', { role: 'teacher', authorities: ['teacher', 'admin'] }), true);
  assert.equal(canAccessModule('dashboard', { role: 'registrar', authorities: ['admin'] }), true);

  // B11–B12: Unknown/corrupted role fails closed to ['portal'] ONLY and defaults to 'portal'
  const unknownRole = 'corrupted_role' as unknown as UserRole;
  assert.deepEqual(getAllowedModulesForUser({ role: unknownRole, authorities: ['admin'] }), ['portal']);
  assert.equal(canAccessModule('dashboard', { role: unknownRole, authorities: ['admin'] }), false);
  assert.equal(canAccessModule('portal', { role: unknownRole }), true);
  assert.equal(getDefaultModuleForRole(unknownRole), 'portal');
});

test('V2 Report Card: buildTranscriptAcademicSummary honors customBoundaries when provided', () => {
  const customBoundaries: GradingBoundary[] = [
    { letter: 'S', description: 'Superior', minPercentage: 85, maxPercentage: 100, gpa: 4.0 },
    { letter: 'P', description: 'Pass', minPercentage: 50, maxPercentage: 84.99, gpa: 2.5 },
    { letter: 'F', description: 'Fail', minPercentage: 0, maxPercentage: 49.99, gpa: 0.0 },
  ];
  const summary = buildTranscriptAcademicSummary(
    [{ id: 'sc-1', examId: 'ex-1', subject: 'Mathematics', marksObtained: 88 }],
    [{ id: 'ex-1', name: 'Final', subject: 'Mathematics', maxMarks: 100, passingMarks: 50 }],
    'k12_letter',
    ['Mathematics'],
    customBoundaries
  );
  assert.equal(summary.rows[0].grade, 'S');
  assert.equal(summary.overallGrade, 'S');
  assert.equal(summary.overallPass, true);
});

test('V2 RBAC: super_admin has platform modules and default super_admin view', () => {
  assert.equal(hasAdminBadge({ role: 'super_admin' }), true);
  assert.equal(getDefaultModuleForRole('super_admin'), 'super_admin');
  assert.equal(canAccessModule('institutions', { role: 'super_admin' }), true);
  assert.equal(canAccessModule('audit_trail', { role: 'super_admin' }), true);
  assert.equal(canAccessModule('institutions', { role: 'institution_admin' }), false);
  for (const campusOnly of ['attendance_reports', 'fees', 'holidays_closures', 'institution_profile', 'document_designer']) {
    assert.equal(canAccessModule(campusOnly, { role: 'super_admin' }), false);
    assert.equal(canAccessModule(campusOnly, { role: 'institution_admin' }), true);
  }
});

test('V2 RBAC: finance_officer defaults to fees and cannot access super_admin or staff management', () => {
  assert.equal(getDefaultModuleForRole('finance_officer'), 'fees');
  assert.equal(canAccessModule('fees', { role: 'finance_officer' }), true);
  assert.equal(canAccessModule('super_admin', { role: 'finance_officer' }), false);
  assert.equal(canAccessModule('staff', { role: 'finance_officer' }), false);
});

test('V2 RBAC: plain teacher without admin badge cannot access fees, classes, or dashboard', () => {
  assert.equal(hasAdminBadge({ role: 'teacher', authorities: ['teacher'] }), false);
  assert.equal(canAccessModule('fees', { role: 'teacher', authorities: ['teacher'] }), false);
  assert.equal(canAccessModule('classes', { role: 'teacher', authorities: ['teacher'] }), false);
  assert.equal(canAccessModule('dashboard', { role: 'teacher', authorities: ['teacher'] }), false);
  assert.equal(canAccessModule('attendance', { role: 'teacher', authorities: ['teacher'] }), true);
});

test('V2 RBAC: plain registrar defaults to students and cannot access fees without admin badge', () => {
  assert.equal(getDefaultModuleForRole('registrar'), 'students');
  assert.equal(canAccessModule('students', { role: 'registrar' }), true);
  assert.equal(canAccessModule('fees', { role: 'registrar' }), false);
});

test('V2 CSV Formula Injection: sanitizeCsvCell neutralizes leading tab and carriage-return formula triggers', () => {
  assert.equal(sanitizeCsvCell('\t=1+1'), `'\t=1+1`);
  assert.equal(sanitizeCsvCell('\r+CMD').startsWith(`"'\r+`), true);
  assert.equal(sanitizeCsvCell('Normal Text'), 'Normal Text');
});

test('V2 Avatar Safety: getStudentAvatarUrl rejects data:text/html and data:image/svg+xml custom avatars', () => {
  const htmlRes = getStudentAvatarUrl({ fullName: 'Sara', avatar: 'data:text/html,<script>1</script>' });
  assert.equal(htmlRes.includes('<script>'), false);
  const svgRes = getStudentAvatarUrl({ fullName: 'Sara', avatar: 'data:image/svg+xml,<svg onload=alert(1)>' });
  assert.equal(svgRes.includes('onload'), false);
});

test('V2 Avatar Safety: getStudentAvatarUrl preserves safe HTTPS and compressed JPEG data URIs', () => {
  const httpsUrl = 'https://cdn.school.edu/students/stu-101.jpg';
  assert.equal(getStudentAvatarUrl({ fullName: 'Ali', avatar: httpsUrl }), httpsUrl);
  const dataUri = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  assert.equal(getStudentAvatarUrl({ fullName: 'Ali', avatar: dataUri }), dataUri);
});

test('V2 Attendance: chronic absentee flag triggers strictly below 75% with chronic absences', () => {
  const chronic = calculateAttendanceStats([
    { id: '1', institutionId: 'i1', targetId: 's1', targetName: 'Ali', targetType: 'Student', date: '2026-11-01', status: 'Present', recordedBy: 'a', recordedAt: '' },
    { id: '2', institutionId: 'i1', targetId: 's1', targetName: 'Ali', targetType: 'Student', date: '2026-11-02', status: 'Absent', recordedBy: 'a', recordedAt: '' },
    { id: '3', institutionId: 'i1', targetId: 's1', targetName: 'Ali', targetType: 'Student', date: '2026-11-03', status: 'Absent', recordedBy: 'a', recordedAt: '' },
    { id: '4', institutionId: 'i1', targetId: 's1', targetName: 'Ali', targetType: 'Student', date: '2026-11-04', status: 'Absent', recordedBy: 'a', recordedAt: '' },
  ]);
  assert.equal(chronic.percentage, 25);
  assert.equal(chronic.isChronicAbsentee, true);
});

test('V2 Timetable: detectTimetableConflicts catches teacher double-booking and room double-booking', () => {
  const existing = [
    {
      id: 'slot-1',
      institutionId: 'inst-1',
      classId: 'cls-8',
      className: 'Class 8',
      section: 'A',
      subject: 'Mathematics',
      teacherId: 't-1',
      teacherName: 'Ahmed',
      room: 'Room 101',
      day: 'Tuesday' as const,
      startTime: '09:00',
      endTime: '10:00',
    },
  ];
  const teacherConflict = detectTimetableConflicts(existing, {
    institutionId: 'inst-1',
    classId: 'cls-9',
    className: 'Class 9',
    section: 'A',
    subject: 'Physics',
    teacherId: 't-1',
    teacherName: 'Ahmed',
    room: 'Room 202',
    day: 'Tuesday',
    startTime: '09:30',
    endTime: '10:30',
  });
  assert.equal(teacherConflict.hasConflict, true);

  const roomConflict = detectTimetableConflicts(existing, {
    institutionId: 'inst-1',
    classId: 'cls-9',
    className: 'Class 9',
    section: 'B',
    subject: 'Chemistry',
    teacherId: 't-2',
    teacherName: 'Sara',
    room: 'Room 101',
    day: 'Tuesday',
    startTime: '09:15',
    endTime: '09:45',
  });
  assert.equal(roomConflict.hasConflict, true);
});

test('V2 Timetable: back-to-back periods (09:00-10:00 and 10:00-11:00) do not conflict', () => {
  const existing = [
    {
      id: 'slot-1',
      institutionId: 'inst-1',
      classId: 'cls-8',
      className: 'Class 8',
      section: 'A',
      subject: 'Mathematics',
      teacherId: 't-1',
      teacherName: 'Ahmed',
      room: 'Room 101',
      day: 'Wednesday' as const,
      startTime: '09:00',
      endTime: '10:00',
    },
  ];
  const adjacent = detectTimetableConflicts(existing, {
    institutionId: 'inst-1',
    classId: 'cls-8',
    className: 'Class 8',
    section: 'A',
    subject: 'English',
    teacherId: 't-1',
    teacherName: 'Ahmed',
    room: 'Room 101',
    day: 'Wednesday',
    startTime: '10:00',
    endTime: '11:00',
  });
  assert.equal(adjacent.hasConflict, false);
});

test('V2 Finance: calculateCappedMonthlyLateFine returns 0 when rawPending is 0 or negative', () => {
  const settled = calculateCappedMonthlyLateFine({
    monthKey: '2026-07',
    dueDate: '2026-07-10',
    rawPending: 0,
    referenceDateStr: '2026-11-16',
    fineType: 'per_day',
    fineAmount: 50,
    fineStartDay: 11,
    fineEndDay: 25,
  });
  assert.equal(settled.lateFine, 0);
});

test('V2 Finance: generateFeeInstallments preserves exact sum across non-divisible totals', () => {
  const parts = generateFeeInstallments(10000, 3, '2026-01-10', 30);
  assert.equal(parts.length, 3);
  const sum = parts.reduce((acc, p) => acc + p.amount, 0);
  assert.equal(sum, 10000);
});

test('V2 Exams: buildTranscriptAcademicSummary promotes passing student with preset F grade to P', () => {
  const summary = buildTranscriptAcademicSummary(
    [{ id: 'sc-1', examId: 'ex-1', subject: 'Urdu', marksObtained: 42 }],
    [{ id: 'ex-1', name: 'Midterm', subject: 'Urdu', maxMarks: 100, passingMarks: 40 }],
    'k12_letter',
    ['Urdu']
  );
  assert.equal(summary.rows[0].isPass, true);
  assert.equal(summary.rows[0].grade, 'P');
  assert.equal(summary.overallPass, true);
  assert.equal(summary.overallGrade, 'P');
});

test('V2 Exams: calculateExamRosterMetrics handles Absent student as FAIL with 0 marks', () => {
  const res = calculateExamRosterMetrics(
    [
      {
        studentId: 'stu-a',
        studentName: 'Omar',
        rollId: 'STU-200',
        className: 'Class 8',
        section: 'A',
        attendance: 'A',
        marks: 0,
        remarks: 'Absent',
      },
    ],
    100,
    40
  );
  assert.equal(res.rows[0].isPass, false);
  assert.equal(res.rows[0].grade, 'F');
  assert.equal(res.rows[0].statusLabel, 'NEEDS RETEST');
});

test('V3 Fuzz B02: isSafeAvatarUri rejects attribute breakouts, angle brackets, whitespace, and malformed URIs', () => {
  assert.equal(isSafeAvatarUri('https://example.com/a"onerror="alert(1)'), false);
  assert.equal(isSafeAvatarUri("https://example.com/a'onclick='alert(1)"), false);
  assert.equal(isSafeAvatarUri('https://example.com/<svg/onload=alert(1)>'), false);
  assert.equal(isSafeAvatarUri('https://example.com/avatar with spaces.png'), false);
  assert.equal(isSafeAvatarUri('https://example.com/a\\b.png'), false);
  assert.equal(isSafeAvatarUri('https://example.com/a`b.png'), false);
  assert.equal(isSafeAvatarUri('javascript:alert(1)'), false);
  assert.equal(isSafeAvatarUri('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isSafeAvatarUri('https://example.com/avatars/stu-101.png'), true);
  assert.equal(isSafeAvatarUri('/assets/avatars/stu-101.webp'), true);
  assert.equal(isSafeAvatarUri('data:image/png;base64,iVBORw0KGgo='), true);
});

test('V3 Fuzz B08: RBAC helpers fail closed on null, undefined, non-object contexts, and non-string roles', () => {
  const badContexts: unknown[] = [
    null,
    undefined,
    'teacher',
    42,
    {},
    { role: null },
    { role: 123 },
    { role: { toString: () => 'super_admin' } },
  ];

  for (const ctx of badContexts) {
    assert.equal(hasAdminBadge(ctx as never), false);
    assert.deepEqual(getAllowedModulesForUser(ctx as never), ['portal']);
    assert.equal(canAccessModule('dashboard', ctx as never), false);
    assert.equal(canAccessModule('fees', ctx as never), false);
    assert.equal(canAccessModule('super_admin', ctx as never), false);
  }

  assert.equal(getDefaultModuleForRole(null as never), 'portal');
  assert.equal(getDefaultModuleForRole(undefined as never), 'portal');
  assert.equal(getDefaultModuleForRole(123 as never), 'portal');
});

test('V3 Fuzz B11: convertPkrAmountToWords enforces MAX_SAFE_INTEGER word limit without garbled output', () => {
  assert.equal(
    convertPkrAmountToWords(1e18),
    'Pakistani Rupees Amount Exceeds Word Limit'
  );
  assert.equal(
    convertPkrAmountToWords(-1e18),
    'Pakistani Rupees Minus Amount Exceeds Word Limit'
  );
  assert.equal(
    convertPkrAmountToWords(Number.MAX_SAFE_INTEGER + 10000),
    'Pakistani Rupees Amount Exceeds Word Limit'
  );
  assert.equal(
    convertPkrAmountToWords(5000),
    'Pakistani Rupees Five Thousand Only'
  );
});

test('V4 Regression: isSafeAvatarUri allows compressed base64 photos > 2KB up to 350KB while enforcing 2048-char limit on http(s) URLs', () => {
  const validLargeJpeg = `data:image/jpeg;base64,${'A'.repeat(24_000)}`;
  assert.equal(isSafeAvatarUri(validLargeJpeg), true);

  const oversizedBase64 = `data:image/jpeg;base64,${'A'.repeat(360_000)}`;
  assert.equal(isSafeAvatarUri(oversizedBase64), false);

  const oversizedHttps = `https://example.com/${'a'.repeat(2100)}.png`;
  assert.equal(isSafeAvatarUri(oversizedHttps), false);

  assert.equal(isSafeAvatarUri('javascript:alert(1)'), false);
  assert.equal(isSafeAvatarUri('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isSafeAvatarUri('https://example.com/a"b.png'), false);
  assert.equal(isSafeAvatarUri('https://example.com/a b.png'), false);
});

test('V4 Regression: sanitizeCsvCell neutralizes leading newline formula payloads before RFC 4180 quoting', () => {
  assert.equal(sanitizeCsvCell('\n=1+1'), `"'${'\n'}=1+1"`);
  assert.equal(sanitizeCsvCell('\r\n+cmd|\' /C calc\'!A0'), `"'${'\r\n'}+cmd|' /C calc'!A0"`);
  assert.equal(sanitizeCsvCell('\n=SUM("A1")'), `"'${'\n'}=SUM(""A1"")"`);
  assert.equal(sanitizeCsvCell('\n\t-2+3'), `"'${'\n\t'}-2+3"`);
  assert.equal(sanitizeCsvCell('\nplain'), `"'${'\n'}plain"`);
});

test('Institution Deactivation: blocks every non-super_admin role when institution status is deactivated or non-active', () => {
  const nonSuperRoles: UserRole[] = [
    'institution_admin',
    'teacher',
    'registrar',
    'finance_officer',
    'student',
    'parent',
  ];

  for (const role of nonSuperRoles) {
    const blocked = evaluateInstitutionAccess({
      role,
      institutionId: 'inst-1',
      institutionStatus: 'deactivated',
    });
    assert.equal(blocked.allowed, false, `Expected ${role} to be blocked when institution is deactivated`);
    assert.equal(blocked.error, INSTITUTION_DEACTIVATED_LOGIN_ERROR);

    const suspended = evaluateInstitutionAccess({
      role,
      institutionId: 'inst-1',
      institutionStatus: 'suspended',
    });
    assert.equal(suspended.allowed, false, `Expected ${role} to fail closed on non-active status`);

    const active = evaluateInstitutionAccess({
      role,
      institutionId: 'inst-1',
      institutionStatus: 'active',
    });
    assert.equal(active.allowed, true, `Expected ${role} to be allowed when institution is active`);
  }
});

test('Institution Deactivation: super_admin retains full access to inspect and reactivate deactivated institutions', () => {
  const superCheck = evaluateInstitutionAccess({
    role: 'super_admin',
    institutionId: 'inst-1',
    institutionStatus: 'deactivated',
  });
  assert.equal(superCheck.allowed, true);
  assert.equal(superCheck.error, undefined);

  const noInstitution = evaluateInstitutionAccess({
    role: 'teacher',
    institutionId: undefined,
    institutionStatus: 'deactivated',
  });
  assert.equal(noInstitution.allowed, true);
});

test('Institution Deactivation: firestore.rules enforces isInstitutionActive and prevents campus admins from mutating status', () => {
  const rulesText = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
  assert.match(rulesText, /function isInstitutionActive\(campusId\)/);
  assert.match(rulesText, /function sameActiveTenant\(campusId\)/);
  assert.match(rulesText, /incoming\(\)\.status == existing\(\)\.status/);
  // Only 3 occurrences of sameTenant( should exist: definition, sameActiveTenant(), and /institutions/{institutionId} allow get
  const sameTenantMatches = rulesText.match(/sameTenant\(/g) || [];
  assert.equal(sameTenantMatches.length, 3);
});

test('Audit Log Sync: buildValidatedAuditLogPayload uses authoritative profile role over Navbar view role and enforces bounds', () => {
  // Dual-authority staff switched UI mode to teacher while Firestore /users/{uid}.role is institution_admin
  const dualAuthorityLog = buildValidatedAuditLogPayload({
    id: 'log-123',
    timestamp: '2026-11-27 11:00:00',
    authoritativeRole: 'institution_admin',
    fallbackRole: 'teacher',
    actionType: 'UPDATE',
    module: 'Classes & Sections',
    targetRecord: 'X'.repeat(200),
    details: 'D'.repeat(1200),
    userInstitutionId: 'inst-campus-1',
    currentInstitutionId: 'inst-other',
  });
  assert.ok(dualAuthorityLog);
  assert.equal(dualAuthorityLog.role, 'institution_admin');
  assert.equal(dualAuthorityLog.institutionId, 'inst-campus-1');
  assert.equal(dualAuthorityLog.targetRecord.length, 150);
  assert.equal(dualAuthorityLog.details.length, 1000);

  // Super Admin toggling an institution without a pre-selected currentInstitutionId
  const superAdminLog = buildValidatedAuditLogPayload({
    id: 'log-456',
    timestamp: '2026-11-27 11:00:05',
    authoritativeRole: 'super_admin',
    fallbackRole: 'super_admin',
    actionType: 'UPDATE',
    module: 'Super Admin',
    targetRecord: 'Institution Alpha',
    details: 'Status toggled to deactivated.',
    targetInstitutionId: 'inst-alpha',
    currentInstitutionId: '',
  });
  assert.ok(superAdminLog);
  assert.equal(superAdminLog.role, 'super_admin');
  assert.equal(superAdminLog.institutionId, 'inst-alpha');

  // Super Admin with no campus selected falls back to non-empty 'platform'
  const superPlatformLog = buildValidatedAuditLogPayload({
    id: 'log-789',
    timestamp: '2026-11-27 11:00:10',
    authoritativeRole: 'super_admin',
    fallbackRole: 'super_admin',
    actionType: 'UPDATE',
    module: 'Super Admin',
    targetRecord: 'Platform',
    details: 'Updated platform setting.',
    currentInstitutionId: '',
  });
  assert.ok(superPlatformLog);
  assert.equal(superPlatformLog.institutionId, 'platform');

  // Student and parent roles return null so client never attempts denied /auditLogs writes
  const studentLog = buildValidatedAuditLogPayload({
    id: 'log-stu',
    timestamp: '2026-11-27 11:00:15',
    authoritativeRole: 'student',
    fallbackRole: 'student',
    actionType: 'UPDATE',
    module: 'Portal',
    targetRecord: 'Self',
    details: 'Blocked.',
    userInstitutionId: 'inst-campus-1',
  });
  assert.equal(studentLog, null);
});

test('Custom Fine System: getInvoicePeriodMetrics includes unpaid custom fines in pendingAmount and prevents Paid status until cleared', () => {
  const unpaidFine: CustomFine = {
    id: 'fine-1',
    amount: 750,
    category: 'Lab Damage',
    reason: 'Broken chemistry flask',
    monthKey: '2026-11',
    date: '2026-11-12',
    addedBy: 'Bursary Admin',
    status: 'Unpaid',
  };
  const paidFine: CustomFine = {
    id: 'fine-2',
    amount: 250,
    category: 'Library',
    reason: 'Late book return',
    monthKey: '2026-11',
    date: '2026-11-05',
    addedBy: 'Bursary Admin',
    status: 'Paid',
    paidDate: '2026-11-08',
    receiptId: 'REC-101',
  };

  const fullBreakdown = generateMonthlyFeeBreakdown(
    5000,
    '2026-11-10',
    undefined,
    '2026-11-12',
    undefined,
    { sessionStartYear: 2026, sessionStartMonth: 1 }
  ).map(rec =>
    rec.monthKey === '2026-11'
      ? {
          ...rec,
          paidAmount: 5000,
          status: 'Paid' as const,
          paidDate: '2026-11-08',
          receiptId: 'REC-101',
        }
      : rec
  );

  const baseInvoice: FeeInvoice = {
    id: 'inv-fine-test',
    institutionId: 'inst-1',
    invoiceNumber: 'INV-2026-999',
    studentId: 'stu-1',
    studentName: 'Ali Khan',
    rollId: 'STU-101',
    className: 'Class 8',
    category: 'Tuition',
    billingMode: 'monthly',
    baseMonthlyAmount: 5000,
    monthlyAmount: 5000,
    totalAmount: 60000,
    discount: 0,
    netAmount: 60000,
    lateFineApplied: 0,
    paidAmount: 5000,
    dueDate: '2026-11-10',
    status: 'Paid',
    installments: [],
    academicPeriod: '2026-2027',
    monthlyBreakdown: fullBreakdown,
    customFines: [unpaidFine, paidFine],
  };

  const metricsWithUnpaidFine = getInvoicePeriodMetrics(baseInvoice, '2026-11', {
    autoLateFineEnabled: false,
    referenceDateStr: '2026-11-12',
  });
  assert.equal(metricsWithUnpaidFine.unpaidCustomFinesTotal, 750);
  assert.equal(metricsWithUnpaidFine.paidCustomFinesTotal, 250);
  assert.equal(metricsWithUnpaidFine.customFinesTotal, 1000);
  assert.equal(metricsWithUnpaidFine.pendingAmount, 750);
  assert.notEqual(metricsWithUnpaidFine.status, 'Paid');

  // Once the unpaid fine is settled, pendingAmount drops to 0 and status becomes Paid
  const settledInvoice: FeeInvoice = {
    ...baseInvoice,
    customFines: [
      { ...unpaidFine, status: 'Paid', paidDate: '2026-11-13', receiptId: 'REC-102' },
      paidFine,
    ],
  };
  const settledMetrics = getInvoicePeriodMetrics(settledInvoice, '2026-11', {
    autoLateFineEnabled: false,
    referenceDateStr: '2026-11-13',
  });
  assert.equal(settledMetrics.unpaidCustomFinesTotal, 0);
  assert.equal(settledMetrics.paidCustomFinesTotal, 1000);
  assert.equal(settledMetrics.pendingAmount, 0);
  assert.equal(settledMetrics.status, 'Paid');
});

test('Custom Fine System: buildFeeVoucherItemizedLines renders each custom fine as a labeled line item summing to totalAmount', () => {
  const customFines: CustomFine[] = [
    {
      id: 'f-1',
      amount: 500,
      category: 'Discipline',
      reason: 'Uniform policy violation',
      monthKey: '2026-11',
      date: '2026-11-10',
      addedBy: 'Bursary Admin',
      status: 'Unpaid',
    },
    {
      id: 'f-2',
      amount: 1200,
      category: 'Lab Damage',
      reason: 'Broken microscope lens',
      monthKey: '2026-11',
      date: '2026-11-11',
      addedBy: 'Bursary Admin',
      status: 'Unpaid',
    },
  ];

  const items = buildFeeVoucherItemizedLines({
    totalAmount: 6700,
    billingPeriod: 'November 2026',
    lateFine: 0,
    customFines,
  });

  const fineRows = items.filter(row => row.title.startsWith('Custom Fine'));
  assert.equal(fineRows.length, 2);
  assert.ok(fineRows[0].title.includes('Discipline'));
  assert.ok(fineRows[0].subtitle.includes('Uniform policy violation'));
  assert.equal(fineRows[0].amount, 500);
  assert.ok(fineRows[1].title.includes('Lab Damage'));
  assert.ok(fineRows[1].subtitle.includes('Broken microscope lens'));
  assert.equal(fineRows[1].amount, 1200);

  const sum = items.reduce((acc, item) => acc + item.amount, 0);
  assert.equal(sum, 6700);
});

test('Admin Deactivation & Archived Student Billing Guards enforce access and exclusion rules', () => {
  const deactivatedAdmin = evaluateUserAccountAccess({
    role: 'institution_admin',
    status: 'deactivated',
  });
  assert.equal(deactivatedAdmin.allowed, false);
  assert.equal(deactivatedAdmin.error, USER_ACCOUNT_DEACTIVATED_ERROR);

  const activeAdmin = evaluateUserAccountAccess({
    role: 'institution_admin',
    status: 'active',
  });
  assert.equal(activeAdmin.allowed, true);

  // Super Admin is never blocked by user status checks
  const superAdmin = evaluateUserAccountAccess({
    role: 'super_admin',
    status: 'deactivated',
  });
  assert.equal(superAdmin.allowed, true);

  // Archived students excluded from Fee & Financial Management
  const roster = [
    { id: 'stu-1', fullName: 'Active Student', enrollmentStatus: 'Active' as const },
    { id: 'stu-2', fullName: 'Archived Student', enrollmentStatus: 'Archived' as const },
    { id: 'stu-3', fullName: 'Probation Student', enrollmentStatus: 'Probation' as const },
  ];
  const activeForBilling = filterActiveStudentsForBilling(roster);
  assert.deepEqual(
    activeForBilling.map(s => s.id),
    ['stu-1', 'stu-3']
  );
});

test('Firestore rules enforce user status deactivation, customFines schema, and admin delete rules', () => {
  const rulesText = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
  assert.match(rulesText, /function isCallerAccountActive\(\)/);
  assert.match(rulesText, /'status'/);
  assert.match(rulesText, /'customFines'/);
  assert.match(rulesText, /match \/staff\/\{staffId\}[\s\S]*?allow delete:/);
  assert.match(rulesText, /match \/students\/\{studentId\}[\s\S]*?allow delete:/);
  assert.match(rulesText, /match \/exams\/\{examId\}[\s\S]*?allow delete:/);
  assert.match(rulesText, /match \/examScores\/\{scoreId\}[\s\S]*?allow delete:/);
  assert.match(rulesText, /match \/feeInvoices\/\{invoiceId\}[\s\S]*?allow delete:/);
  assert.match(rulesText, /match \/users\/\{userId\}[\s\S]*?allow delete:/);
});

test('Institution Profile & Document Template Designer RBAC allows only institution_admin (hidden from super_admin and non-admin roles)', () => {
  assert.equal(canAccessModule('institution_profile', { role: 'institution_admin' }), true);
  assert.equal(canAccessModule('document_designer', { role: 'institution_admin' }), true);
  assert.equal(canAccessModule('institution_profile', { role: 'super_admin' }), false);
  assert.equal(canAccessModule('document_designer', { role: 'super_admin' }), false);

  for (const role of ['teacher', 'registrar', 'finance_officer', 'student', 'parent'] as UserRole[]) {
    assert.equal(canAccessModule('institution_profile', { role }), false);
    assert.equal(canAccessModule('document_designer', { role }), false);
  }
});

test('Document Template Renderer resolves institution profile & student variables safely with XSS escaping and 3-copy slip support', () => {
  const institution: Institution = {
    id: 'inst-oak',
    name: 'Oakridge Academy',
    code: 'OAK-01',
    type: 'School',
    curriculum: 'National Curriculum',
    activeAcademicYear: '2026-27',
    activeTerm: 'Spring Term',
    currency: 'PKR',
    status: 'active',
    address: '124 Civic Boulevard, Lahore',
    email: 'admin@oakridge.edu.pk',
    phone: '+92 42 3571 0044',
    principalName: 'Dr. Tariq Mehmood',
    principalPhone: '+92 300 8421190',
    affiliationCode: 'BISE-REG-2049',
    tagline: 'Excellence in Learning',
    totalStudents: 1,
    totalStaff: 1,
  };

  const student: Student = {
    id: 'stu-1',
    rollId: 'STU-101',
    fullName: 'Amina <script>alert(1)</script> Tariq',
    institutionId: 'inst-oak',
    classId: 'cls-10',
    className: 'Grade 10',
    section: 'A',
    classTeacherName: 'Prof. Ali',
    gender: 'Female',
    dob: '2011-05-14',
    bloodGroup: 'O+',
    address: 'House 18-B',
    enrollmentDate: '2024-08-10',
    enrollmentStatus: 'Active',
    guardian: {
      id: 'g-1',
      name: 'Tariq Siddiqui',
      relation: 'Father',
      phone: '+92 321 4455667',
      email: 'tariq@example.com',
      occupation: 'Engineer',
      emergencyContact: true,
      address: 'House 18-B',
    },
    documents: [],
    academicHistory: [],
  };

  const starters = createStarterTemplates(institution.id);
  assert.equal(starters.length, 5);
  assert.deepEqual(
    starters.map(t => t.category).sort(),
    ['admit_card', 'certificate', 'fee_challan', 'marksheet', 'student_id']
  );

  const resolved = resolveTemplateVariables(
    '{{institution.name}} | Principal: {{institution.principalName}} ({{institution.principalPhone}}) | {{student.rollNumber}}',
    { institution, student }
  );
  assert.equal(
    resolved,
    'Oakridge Academy | Principal: Dr. Tariq Mehmood (+92 300 8421190) | STU-101'
  );

  const feeStarter = starters.find(t => t.category === 'fee_challan')!;
  const html = renderTemplateToPrintHtml(feeStarter, {
    institution,
    student,
    feeTotalAmount: 18500,
    feePaidAmount: 5000,
    feeBalance: 13500,
    feeStatus: 'Partial',
  });

  // 3-copy layout labels rendered
  assert.match(html, /BANK COPY/);
  assert.match(html, /SCHOOL COPY/);
  assert.match(html, /STUDENT COPY/);
  // Institution principal phone and address injected
  assert.match(html, /\+92 300 8421190/);
  assert.match(html, /124 Civic Boulevard, Lahore/);
  // Strict XSS escaping: raw <script> tag must NEVER appear in rendered HTML
  assert.equal(html.includes('<script>alert(1)</script>'), false);
  assert.equal(html.includes('&lt;script&gt;'), true);
  // Crisp inline SVG QR present
  assert.match(html, /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);

  // Media URI validator blocks javascript: URIs and allows https + safe data:image
  assert.equal(isSafeMediaUri('javascript:alert(1)'), false);
  assert.equal(isSafeMediaUri('https://school.edu/logo.png'), true);
  assert.equal(isSafeMediaUri('data:image/png;base64,iVBORw0KGgo='), true);
  assert.match(generateVerificationQrSvg('OAK-01|STU-101'), /^<svg /);
});

test('Firestore rules support Institution profile fields and documentTemplates subcollection', () => {
  const rulesText = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
  assert.match(rulesText, /'logoUrl', 'principalName', 'principalPhone'/);
  assert.match(rulesText, /function isValidDocumentTemplate\(data, institutionId\)/);
  assert.match(rulesText, /match \/documentTemplates\/\{templateId\}/);
});

test('Holidays & School Closures: RBAC restricts holidays_closures to institution_admin only', () => {
  assert.equal(canAccessModule('holidays_closures', { role: 'institution_admin' }), true);
  assert.equal(canAccessModule('holidays_closures', { role: 'super_admin' }), false);
  assert.equal(canAccessModule('holidays_closures', { role: 'teacher' }), false);
  assert.equal(canAccessModule('holidays_closures', { role: 'student' }), false);
  assert.equal(canAccessModule('holidays_closures', { role: 'parent' }), false);
  assert.equal(canAccessModule('holidays_closures', { role: 'registrar' }), false);
  assert.equal(canAccessModule('holidays_closures', { role: 'finance_officer' }), false);
});

test('Holidays & School Closures: working-day deductions, range formatting, and closure precedence work accurately', () => {
  const starters = createDefaultSchoolHolidays('inst-1');
  assert.equal(starters.filter(h => h.kind === 'holiday').length, 6);
  assert.equal(starters.filter(h => h.kind === 'closure').length, 2);

  assert.equal(countInclusiveHolidayDays('2026-12-24', '2026-12-31'), 8);
  assert.equal(countInclusiveHolidayDays('2026-08-14', '2026-08-14'), 1);
  assert.equal(formatHolidayDateRange('2026-12-24', '2026-12-31'), 'Dec 24, 2026 — Dec 31, 2026');
  assert.equal(formatHolidayDateRange('2026-08-14', '2026-08-14'), 'Aug 14, 2026');

  // Direct date match for holiday and emergency closure
  assert.equal(isDateCoveredByHoliday('2026-08-14', starters)?.title, 'Independence Day');
  assert.equal(isDateCoveredByHoliday('2026-01-13', starters)?.kind, 'closure');
  assert.equal(isDateCoveredByHoliday('2026-06-10', starters), null);

  // Overlapping holiday and emergency closure gives precedence to emergency closure
  const overlap = [
    ...starters,
    {
      id: 'clos-overlap',
      institutionId: 'inst-1',
      kind: 'closure' as const,
      title: 'Flash Flood Advisory',
      category: 'Weather Closure' as const,
      startDate: '2026-08-14',
      endDate: '2026-08-14',
      createdAt: '2026-08-14T00:00:00Z',
      updatedAt: '2026-08-14T00:00:00Z',
    },
  ];
  assert.equal(isDateCoveredByHoliday('2026-08-14', overlap)?.kind, 'closure');

  // Working-day calculation deducts non-Sunday holiday and closure days from 2026
  const summary = calculateWorkingDaysSummary(2026, starters);
  assert.equal(summary.totalCalendarDays, 365);
  assert.ok(summary.weekendDays >= 52);
  assert.ok(summary.deductedHolidayDays > 0);
  assert.ok(summary.deductedClosureDays > 0);
  assert.equal(
    summary.totalWorkingDays,
    summary.totalCalendarDays - summary.weekendDays - summary.deductedHolidayDays - summary.deductedClosureDays
  );
});

test('Holidays & School Closures: calculateAttendanceStats exempts records falling on official holidays or emergency closures', () => {
  const starters = createDefaultSchoolHolidays('inst-1');
  const records = [
    { id: 'a1', institutionId: 'inst-1', targetId: 's1', targetName: 'Ali', targetType: 'Student' as const, date: '2026-08-12', status: 'Present' as const, recordedBy: 'admin', recordedAt: '' },
    { id: 'a2', institutionId: 'inst-1', targetId: 's1', targetName: 'Ali', targetType: 'Student' as const, date: '2026-08-13', status: 'Present' as const, recordedBy: 'admin', recordedAt: '' },
    // Falls on Independence Day (2026-08-14) — MUST be exempted
    { id: 'a3', institutionId: 'inst-1', targetId: 's1', targetName: 'Ali', targetType: 'Student' as const, date: '2026-08-14', status: 'Absent' as const, recordedBy: 'admin', recordedAt: '' },
    // Falls on Severe Fog & Cold Wave closure (2026-01-13) — MUST be exempted
    { id: 'a4', institutionId: 'inst-1', targetId: 's1', targetName: 'Ali', targetType: 'Student' as const, date: '2026-01-13', status: 'Absent' as const, recordedBy: 'admin', recordedAt: '' },
  ];

  // Without holidays passed, both absences count (50%)
  const rawStats = calculateAttendanceStats(records);
  assert.equal(rawStats.total, 4);
  assert.equal(rawStats.absent, 2);
  assert.equal(rawStats.percentage, 50);

  // With holidays passed, both holiday/closure dates are automatically exempted (100%, 0 absences)
  const protectedStats = calculateAttendanceStats(records, 's1', starters);
  assert.equal(protectedStats.total, 2);
  assert.equal(protectedStats.absent, 0);
  assert.equal(protectedStats.percentage, 100);
});

test('Firestore rules validate schoolHolidays subcollection with strict schema', () => {
  const rulesText = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
  assert.match(rulesText, /function isValidSchoolHoliday\(data, institutionId\)/);
  assert.match(rulesText, /match \/schoolHolidays\/\{holidayId\}/);
  assert.match(rulesText, /data\.kind in \['holiday', 'closure'\]/);
});

test('User Provisioning Payload: buildFirestoreUserPayload omits default status=active for legacy rules compatibility and strips secrets', () => {
  const payload = buildFirestoreUserPayload({
    uid: 'uid-admin-1',
    email: 'admin@school.edu',
    displayName: 'Principal Tariq',
    role: 'institution_admin',
    status: 'active',
    institutionId: 'inst-1',
    institutionName: 'Oakridge Academy',
    loginId: 'ADM-101',
    staffId: 'ADM-101',
    authorities: ['admin'],
    passwordHash: 'pbkdf2_sha256$secret',
    passwordSalt: 'salt123',
    password: 'plaintext-never-saved',
    unknownField: 'should-strip',
    createdAt: '2026-11-28T00:00:00Z',
    updatedAt: '2026-11-28T00:00:00Z',
  });

  // Omitting default status='active' keeps createInstitutionalAdmin compatible with older deployed rules
  assert.equal('status' in payload, false);
  assert.equal('passwordHash' in payload, false);
  assert.equal('passwordSalt' in payload, false);
  assert.equal('password' in payload, false);
  assert.equal('unknownField' in payload, false);
  assert.equal(payload.uid, 'uid-admin-1');
  assert.equal(payload.role, 'institution_admin');
  assert.deepEqual(payload.authorities, ['admin']);

  // Deactivated status is always preserved
  const deactivated = buildFirestoreUserPayload({
    uid: 'uid-admin-1',
    email: 'admin@school.edu',
    displayName: 'Principal Tariq',
    role: 'institution_admin',
    status: 'deactivated',
  });
  assert.equal(deactivated.status, 'deactivated');

  // Reactivating via toggleUserStatus explicitly includes status='active'
  const reactivated = buildFirestoreUserPayload(
    {
      uid: 'uid-admin-1',
      email: 'admin@school.edu',
      displayName: 'Principal Tariq',
      role: 'institution_admin',
      status: 'active',
    },
    { includeActiveStatus: true }
  );
  assert.equal(reactivated.status, 'active');
});

test('Attendance Reports RBAC & Class In-Charge Scoping: admin sees all classes while Class In-Charge sees strictly their own assigned class/section', () => {
  // RBAC tab permissions
  assert.equal(canAccessModule('attendance_reports', { role: 'institution_admin' }), true);
  assert.equal(canAccessModule('attendance_reports', { role: 'super_admin' }), false);
  assert.equal(canAccessModule('attendance_reports', { role: 'teacher' }), true);
  assert.equal(canAccessModule('attendance_reports', { role: 'registrar' }), true);
  assert.equal(canAccessModule('attendance_reports', { role: 'student' }), false);
  assert.equal(canAccessModule('attendance_reports', { role: 'parent' }), false);
  assert.equal(canAccessModule('attendance_reports', { role: 'finance_officer' }), false);

  const classes = [
    {
      id: 'cls-8',
      institutionId: 'inst-1',
      name: 'Class 8',
      program: 'Middle',
      room: '101',
      capacity: 40,
      classTeacherId: 'stf-ali',
      classTeacherName: 'Prof. Ali',
      subjects: ['Math'],
      sections: [
        { id: 'sec-8a', name: 'Section A', room: '101', capacity: 40, inChargeId: 'stf-ali', inChargeName: 'Prof. Ali' },
        { id: 'sec-8b', name: 'Section B', room: '102', capacity: 40, inChargeId: 'stf-sara', inChargeName: 'Ms. Sara' },
      ],
    },
    {
      id: 'cls-9',
      institutionId: 'inst-1',
      name: 'Class 9',
      program: 'Matric',
      room: '201',
      capacity: 40,
      classTeacherId: 'stf-sara',
      classTeacherName: 'Ms. Sara',
      subjects: ['Physics'],
      sections: [
        { id: 'sec-9a', name: 'Section A', room: '201', capacity: 40, inChargeId: 'stf-sara', inChargeName: 'Ms. Sara' },
      ],
    },
  ];
  const staff = [
    {
      id: 'stf-ali',
      institutionId: 'inst-1',
      staffId: 'TCH-101',
      fullName: 'Prof. Ali',
      roleType: 'Teaching' as const,
      designation: 'Teacher',
      department: 'Math',
      email: 'ali@school.edu',
      phone: '0300',
      qualification: 'M.Sc',
      employmentStatus: 'Full-Time' as const,
      joiningDate: '2025-01-01',
      assignedClasses: ['Class 8'],
      assignedSubjects: ['Math'],
      weeklyPeriods: 24,
      workSchedule: 'Mon-Fri 08:00-14:00',
    },
    {
      id: 'stf-unassigned',
      institutionId: 'inst-1',
      staffId: 'TCH-109',
      fullName: 'Mr. Bilal',
      roleType: 'Teaching' as const,
      designation: 'Teacher',
      department: 'Urdu',
      email: 'bilal@school.edu',
      phone: '0301',
      qualification: 'M.A',
      employmentStatus: 'Full-Time' as const,
      joiningDate: '2025-01-01',
      assignedClasses: [],
      assignedSubjects: ['Urdu'],
      weeklyPeriods: 18,
      workSchedule: 'Mon-Fri 08:00-14:00',
    },
  ];

  // Institutional Admin sees all classes and all sections
  const adminScope = resolveAttendanceReportAccess({
    currentRole: 'institution_admin',
    userProfile: { uid: 'uid-admin', role: 'institution_admin' },
    classes,
    staff,
  });
  assert.equal(adminScope.isAdmin, true);
  assert.equal(adminScope.canViewReports, true);
  assert.deepEqual(adminScope.allowedClasses.map(c => c.id), ['cls-8', 'cls-9']);
  assert.deepEqual(adminScope.allowedSectionsByClassId['cls-8'], ['A', 'B']);

  // Class In-Charge Prof. Ali sees ONLY Class 8 Section A (cannot see Section B or Class 9)
  const aliScope = resolveAttendanceReportAccess({
    currentRole: 'teacher',
    userProfile: { uid: 'uid-ali', email: 'ali@school.edu', role: 'teacher' },
    classes,
    staff,
  });
  assert.equal(aliScope.isAdmin, false);
  assert.equal(aliScope.isClassInCharge, true);
  assert.equal(aliScope.canViewReports, true);
  assert.deepEqual(aliScope.allowedClasses.map(c => c.id), ['cls-8']);
  assert.deepEqual(aliScope.allowedSectionsByClassId['cls-8'], ['A']);

  // Unassigned teacher has zero access
  const bilalScope = resolveAttendanceReportAccess({
    currentRole: 'teacher',
    userProfile: { uid: 'uid-bilal', email: 'bilal@school.edu', role: 'teacher' },
    classes,
    staff,
  });
  assert.equal(bilalScope.canViewReports, false);
  assert.equal(bilalScope.allowedClasses.length, 0);
});

test('Attendance Reports Engine: Monthly Register Matrix (1-31) & Daily Breakdown integrate holidays, closures, weekends, working days, and low attendance alerts', () => {
  const students: Student[] = [
    {
      id: 'stu-1',
      institutionId: 'inst-1',
      rollId: 'STU-01',
      fullName: 'Muhammad Usman',
      classId: 'cls-8',
      className: 'Class 8',
      section: 'A',
      classTeacherName: 'Mr. Tariq',
      gender: 'Male',
      dob: '2012-01-01',
      bloodGroup: 'O+',
      address: 'Main St',
      enrollmentDate: '2025-04-01',
      enrollmentStatus: 'Active',
      guardian: { id: 'g1', name: 'Father 1', relation: 'Father', phone: '0300', email: '', occupation: '', emergencyContact: true, address: '' },
      documents: [],
      academicHistory: [],
    },
    {
      id: 'stu-2',
      institutionId: 'inst-1',
      rollId: 'STU-02',
      fullName: 'Ayesha Siddiqua',
      classId: 'cls-8',
      className: 'Class 8',
      section: 'A',
      classTeacherName: 'Mr. Tariq',
      gender: 'Female',
      dob: '2012-02-01',
      bloodGroup: 'A+',
      address: 'Main St',
      enrollmentDate: '2025-04-01',
      enrollmentStatus: 'Active',
      guardian: { id: 'g2', name: 'Father 2', relation: 'Father', phone: '0301', email: '', occupation: '', emergencyContact: true, address: '' },
      documents: [],
      academicHistory: [],
    },
  ];

  const holidays = [
    {
      id: 'clos-sep-5',
      institutionId: 'inst-1',
      kind: 'closure' as const,
      title: 'Heavy Monsoon Rainfall',
      category: 'Weather Closure' as const,
      startDate: '2026-09-05',
      endDate: '2026-09-05',
      createdAt: '2026-09-01T00:00:00Z',
      updatedAt: '2026-09-01T00:00:00Z',
    },
    {
      id: 'hol-sep-14',
      institutionId: 'inst-1',
      kind: 'holiday' as const,
      title: 'Special Campus Holiday',
      category: 'School Holiday' as const,
      startDate: '2026-09-14',
      endDate: '2026-09-14',
      createdAt: '2026-09-01T00:00:00Z',
      updatedAt: '2026-09-01T00:00:00Z',
    },
  ];

  const attendance = [
    // Usman: 3 Present, 0 Absent -> 100% (OK)
    { id: 'a1', institutionId: 'inst-1', targetType: 'Student' as const, targetId: 'stu-1', targetName: 'Muhammad Usman', date: '2026-09-01', status: 'Present' as const, recordedBy: 'Prof. Ali', recordedAt: '' },
    { id: 'a2', institutionId: 'inst-1', targetType: 'Student' as const, targetId: 'stu-1', targetName: 'Muhammad Usman', date: '2026-09-02', status: 'Present' as const, recordedBy: 'Prof. Ali', recordedAt: '' },
    { id: 'a3', institutionId: 'inst-1', targetType: 'Student' as const, targetId: 'stu-1', targetName: 'Muhammad Usman', date: '2026-09-03', status: 'Present' as const, recordedBy: 'Prof. Ali', recordedAt: '' },
    // Ayesha: 1 Present, 2 Absent -> 33.3% (LOW ATTENDANCE < 75%)
    { id: 'a4', institutionId: 'inst-1', targetType: 'Student' as const, targetId: 'stu-2', targetName: 'Ayesha Siddiqua', date: '2026-09-01', status: 'Present' as const, recordedBy: 'Prof. Ali', recordedAt: '' },
    { id: 'a5', institutionId: 'inst-1', targetType: 'Student' as const, targetId: 'stu-2', targetName: 'Ayesha Siddiqua', date: '2026-09-02', status: 'Absent' as const, recordedBy: 'Prof. Ali', recordedAt: '' },
    { id: 'a6', institutionId: 'inst-1', targetType: 'Student' as const, targetId: 'stu-2', targetName: 'Ayesha Siddiqua', date: '2026-09-03', status: 'Absent' as const, recordedBy: 'Prof. Ali', recordedAt: '' },
  ];

  const cohort = filterStudentsForAttendanceReport({
    students,
    className: 'Class 8',
    sectionFilter: 'ALL',
    allowedSections: ['A'],
  });
  assert.equal(cohort.length, 2);

  const matrix = buildMonthlyAttendanceMatrix({
    year: 2026,
    month: 9,
    students: cohort,
    attendance,
    holidays,
    lowAttendanceThreshold: 75,
  });

  // September 2026: 30 days - 7 weekend days (6,12,13,19,20,26,27) - 1 closure (5) - 1 holiday (14) = 21 working days
  assert.equal(matrix.days.length, 30);
  assert.equal(matrix.totalWorkingDays, 21);
  assert.equal(matrix.closureDaysCount, 1);
  assert.equal(matrix.holidayDaysCount, 1);
  assert.equal(matrix.lowAttendanceCount, 1);

  // Day 5 is 'C', Day 6 is 'W', Day 14 is 'H'
  assert.equal(matrix.rows[0].cells[4].code, 'C');
  assert.equal(matrix.rows[0].cells[5].code, 'W');
  assert.equal(matrix.rows[0].cells[13].code, 'H');
  assert.equal(matrix.rows[0].presentCount, 3);
  assert.equal(matrix.rows[0].isLowAttendance, false);
  assert.equal(matrix.rows[1].absentCount, 2);
  assert.equal(matrix.rows[1].isLowAttendance, true);

  // Daily breakdown on 2026-09-02
  const daily = buildDailyAttendanceReport({
    date: '2026-09-02',
    students: cohort,
    attendance,
    holidays,
    lowAttendanceThreshold: 75,
  });
  assert.equal(daily.dayType, 'working');
  assert.equal(daily.presentCount, 1);
  assert.equal(daily.absentCount, 1);
  assert.equal(daily.attendanceRate, 50);
  assert.equal(daily.rows[1].isLowAttendance, true);

  // Daily breakdown on Closure date 2026-09-05
  const closureDaily = buildDailyAttendanceReport({
    date: '2026-09-05',
    students: cohort,
    attendance,
    holidays,
    lowAttendanceThreshold: 75,
  });
  assert.equal(closureDaily.dayType, 'closure');
  assert.equal(closureDaily.rows[0].code, 'C');
  assert.equal(closureDaily.rows[0].statusLabel, 'Closure');

  // CSV serializers emit valid column headers & row counts
  const monthlyCsv = buildMonthlyMatrixCsvRows(matrix);
  assert.equal(monthlyCsv.rows.length, 2);
  assert.equal(monthlyCsv.headers.includes('Present (P)'), true);
  const dailyCsv = buildDailyReportCsvRows(daily);
  assert.equal(dailyCsv.rows.length, 2);
  assert.equal(dailyCsv.headers.includes('Session Status'), true);
});

test('Campus Subscription Engine: resolves creation date, calculates elapsed/remaining time, and safely extends active & expired terms', () => {
  // 1. Creation date inferred from inst-{13-digit-ts} when createdAt is absent
  const inferredTs = new Date(2026, 7, 15, 10, 0, 0).getTime();
  const inferred = resolveCampusCreatedDate({ id: `inst-${inferredTs}-abc12` });
  assert.equal(inferred.source, 'inferred');
  assert.equal(inferred.date?.getFullYear(), 2026);
  assert.equal(inferred.date?.getMonth(), 7);
  assert.equal(inferred.date?.getDate(), 15);

  // 2. Active subscription elapsed ("gone") & remaining metrics
  const refDate = new Date(2026, 10, 28); // Nov 28, 2026
  const activeInst: Institution = {
    id: 'inst-active-1',
    name: 'Beacon Academy',
    code: 'BCA-01',
    type: 'School',
    curriculum: 'NCF',
    activeAcademicYear: '2026-2027',
    activeTerm: 'Fall',
    currency: 'PKR',
    status: 'active',
    address: 'Main Blvd',
    email: 'admin@bca.edu',
    phone: '0300',
    createdAt: '2026-09-14T08:00:00Z',
    createdBy: 'Super Admin',
    provisioningMethod: 'Direct Campus Provisioning',
    subscriptionPlan: 'Quarterly Plan',
    subscriptionMonthlyPrice: 15000,
    subscriptionStartDate: '2026-09-14',
    subscriptionExpiresAt: '2026-12-14',
    totalStudents: 120,
    totalStaff: 14,
  };
  const activeMetrics = computeCampusSubscriptionMetrics(activeInst, refDate);
  assert.equal(activeMetrics.status, 'active');
  assert.equal(activeMetrics.monthlyPrice, 15000);
  assert.equal(activeMetrics.provisioningMethod, 'Direct Campus Provisioning');
  assert.equal(activeMetrics.elapsedLabel, '2 months, 14 days gone');
  assert.equal(activeMetrics.remainingLabel, '16 days remaining');
  assert.equal(activeMetrics.daysRemaining, 16);
  assert.ok(activeMetrics.progressPercent >= 80 && activeMetrics.progressPercent <= 85);

  // Extending an active subscription adds months onto existing expiry (Dec 14 + 3m -> Mar 14, 2027)
  const extActive = calculateExtendedSubscription(activeInst, 3, refDate);
  assert.equal(extActive.extendedFromToday, false);
  assert.equal(extActive.subscriptionExpiresAt, '2027-03-14');
  assert.equal(extActive.subscriptionStartDate, '2026-09-14');

  // 3. Expired subscription shows overdue countdown and extending starts cleanly from today
  const expiredInst: Institution = {
    ...activeInst,
    subscriptionStartDate: '2026-08-01',
    subscriptionExpiresAt: '2026-11-20',
  };
  const expMetrics = computeCampusSubscriptionMetrics(expiredInst, refDate);
  assert.equal(expMetrics.status, 'expired');
  assert.equal(expMetrics.remainingLabel, 'Expired 8 days ago');
  assert.equal(expMetrics.progressPercent, 100);

  const extExpired = calculateExtendedSubscription(expiredInst, 1, refDate);
  assert.equal(extExpired.extendedFromToday, true);
  assert.equal(extExpired.subscriptionExpiresAt, '2026-12-28');

  // 4. End-of-month clamping: Jan 31 + 1 month -> Feb 28 (non-leap) / Feb 29 (leap)
  assert.equal(addMonthsToIsoDate('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonthsToIsoDate('2028-01-31', 1), '2028-02-29');
});

test('Firestore rules whitelist campus subscription fields and block campus admins from mutating them', () => {
  const rulesText = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
  assert.match(rulesText, /'subscriptionMonthlyPrice'/);
  assert.match(rulesText, /'subscriptionExpiresAt'/);
  assert.match(rulesText, /'provisioningMethod'/);
  assert.match(rulesText, /optionalFieldUnchanged\('subscriptionMonthlyPrice'\)/);
  assert.match(rulesText, /optionalFieldUnchanged\('subscriptionExpiresAt'\)/);
  assert.match(rulesText, /optionalFieldUnchanged\('createdAt'\)/);
});

test('Image Upload Policy: strictly enforces 100 KB max file size and raster MIME allowlist', () => {
  assert.equal(MAX_IMAGE_UPLOAD_BYTES, 102400);

  // Exact 100 KB passes
  assert.deepEqual(validateImageUploadFile({ type: 'image/png', size: 100 * 1024 }), { valid: true });
  assert.deepEqual(validateImageUploadFile({ type: 'image/jpeg', size: 42 * 1024 }), { valid: true });
  assert.deepEqual(validateImageUploadFile({ type: 'image/webp', size: 1024 }), { valid: true });

  // 100 KB + 1 byte is rejected with clear 100 KB error message
  const overLimit = validateImageUploadFile({ type: 'image/jpeg', size: 100 * 1024 + 1 });
  assert.equal(overLimit.valid, false);
  if (!overLimit.valid) {
    assert.match(overLimit.message, /100 KB/);
  }

  // Empty file & SVG/non-image rejected
  assert.equal(validateImageUploadFile({ type: 'image/png', size: 0 }).valid, false);
  assert.equal(validateImageUploadFile({ type: 'image/svg+xml', size: 2048 }).valid, false);
  assert.equal(validateImageUploadFile({ type: 'application/pdf', size: 2048 }).valid, false);

  // Data URL binary byte estimator
  const threeBytesBase64 = 'data:image/png;base64,AAAA'; // 4 base64 chars = 3 bytes
  assert.equal(estimateDataUrlBinaryBytes(threeBytesBase64), 3);
  const oneByteBase64 = 'data:image/png;base64,AA=='; // 1 byte
  assert.equal(estimateDataUrlBinaryBytes(oneByteBase64), 1);
});

test('Password Policy & Readable Generator: enforces 8-char min, blocks trivial sequences, and generates CapitalizedName.<digits>', () => {
  assert.equal(MIN_PASSWORD_LENGTH, 8);
  assert.equal(generateReadablePassword, generateSecureTempPassword);

  // Accepts clean 8+ character passwords without symbol/uppercase/number complexity hurdles
  assert.equal(validatePasswordStrength('Malik.4829'), null);
  assert.equal(validatePasswordStrength('malik1234'), null);
  assert.equal(validatePasswordStrength('malikpass'), null);
  assert.equal(validatePasswordStrength('Ali.5921'), null);

  // Rejects < 8 characters
  assert.match(validatePasswordStrength('Malik.1') || '', /at least 8 characters/i);
  assert.match(validatePasswordStrength('1234567') || '', /at least 8 characters/i);

  // Rejects trivial all-same, sequential, and common passwords
  assert.notEqual(validatePasswordStrength('12345678'), null);
  assert.notEqual(validatePasswordStrength('87654321'), null);
  assert.notEqual(validatePasswordStrength('abcdefgh'), null);
  assert.notEqual(validatePasswordStrength('aaaaaaaa'), null);
  assert.notEqual(validatePasswordStrength('11111111'), null);
  assert.notEqual(validatePasswordStrength('password'), null);
  assert.notEqual(validatePasswordStrength('password123'), null);

  // Name-based readable generation
  const malikPw = generateSecureTempPassword('malik');
  assert.match(malikPw, /^Malik\.\d{4}$/);
  assert.equal(validatePasswordStrength(malikPw), null);
  assert.ok(!/[@#$%!?*]/.test(malikPw));

  const malikAhmedPw = generateSecureTempPassword('malik ahmed');
  assert.match(malikAhmedPw, /^Malik\.\d{4}$/);

  const aliPw = generateSecureTempPassword('Ali');
  assert.match(aliPw, /^Ali\.\d{4}$/);
  assert.ok(aliPw.length >= 8);
  assert.equal(validatePasswordStrength(aliPw), null);

  const shortTwoChar = generateSecureTempPassword('Al');
  assert.match(shortTwoChar, /^Al\.\d{5}$/);
  assert.equal(shortTwoChar.length, 8);
  assert.equal(validatePasswordStrength(shortTwoChar), null);

  const shortOneChar = generateSecureTempPassword('A');
  assert.match(shortOneChar, /^A\.\d{6}$/);
  assert.equal(shortOneChar.length, 8);
  assert.equal(validatePasswordStrength(shortOneChar), null);

  // Empty / non-alpha names default to "User"
  assert.match(generateSecureTempPassword(''), /^User\.\d{4}$/);
  assert.match(generateSecureTempPassword(undefined), /^User\.\d{4}$/);
  assert.match(generateSecureTempPassword('12345!@#'), /^User\.\d{4}$/);

  // Long base name capped to 10 characters
  const longNamePw = generateSecureTempPassword('Abdurrahmanullah Khan');
  assert.match(longNamePw, /^Abdurrahma\.\d{4}$/);
  assert.equal(validatePasswordStrength(longNamePw), null);

  // Uses CSPRNG randomness (multiple calls produce distinct passwords)
  const samples = new Set(Array.from({ length: 12 }, () => generateSecureTempPassword('malik')));
  assert.ok(samples.size > 1);
});















