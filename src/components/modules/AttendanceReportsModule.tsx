import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Download,
  Printer,
  CalendarDays,
  AlertTriangle,
  CalendarOff,
  Lock,
  Search,
  Filter,
  Users,
} from 'lucide-react';
import { useEMS } from '../../context/EMSContext';
import { useAuth } from '../../context/AuthContext';
import { exportToCsv, formatHolidayDateRange, getLocalISODate } from '../../utils/academicCalculations';
import {
  AttendanceCellCode,
  buildDailyAttendanceReport,
  buildDailyReportCsvRows,
  buildMonthlyAttendanceMatrix,
  buildMonthlyMatrixCsvRows,
  filterStudentsForAttendanceReport,
  resolveAttendanceReportAccess,
} from '../../utils/attendanceReportEngine';
import {
  exportDailyAttendancePdf,
  exportMonthlyAttendancePdf,
} from '../../utils/attendanceReportExporter';

type ReportViewMode = 'monthly' | 'daily';
type DailyStatusFilter = 'ALL' | 'Present' | 'Absent' | 'Leave' | 'Unmarked';

function getCellClasses(code: AttendanceCellCode): string {
  switch (code) {
    case 'P':
      return 'bg-emerald-100/90 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 font-bold';
    case 'A':
      return 'bg-rose-100/90 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 font-bold';
    case 'L':
      return 'bg-amber-100/90 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-bold';
    case 'H':
      return 'bg-violet-100/90 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 font-bold';
    case 'C':
      return 'bg-sky-100/90 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 font-bold';
    case 'W':
      return 'text-slate-400 dark:text-slate-500 font-semibold';
    default:
      return 'text-slate-300 dark:text-slate-600 font-normal';
  }
}

export const AttendanceReportsModule: React.FC = () => {
  const {
    students,
    staff,
    classes,
    attendance,
    schoolHolidays,
    currentInstitution,
    currentRole,
    addToast,
  } = useEMS();
  const { userProfile } = useAuth();

  // Scoped entities for active institution
  const instClasses = useMemo(
    () => classes.filter(c => c.institutionId === currentInstitution.id),
    [classes, currentInstitution.id]
  );
  const instStudents = useMemo(
    () => students.filter(s => s.institutionId === currentInstitution.id),
    [students, currentInstitution.id]
  );
  const instStaff = useMemo(
    () => staff.filter(st => st.institutionId === currentInstitution.id),
    [staff, currentInstitution.id]
  );
  const instAttendance = useMemo(
    () => attendance.filter(a => a.institutionId === currentInstitution.id),
    [attendance, currentInstitution.id]
  );

  // Strict RBAC & Class In-Charge scope resolution
  const reportScope = useMemo(
    () =>
      resolveAttendanceReportAccess({
        currentRole,
        userProfile,
        classes: instClasses,
        staff: instStaff,
      }),
    [currentRole, userProfile, instClasses, instStaff]
  );

  // Controls
  const todayIso = getLocalISODate();
  const [viewMode, setViewMode] = useState<ReportViewMode>('monthly');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(() => todayIso.slice(0, 7));
  const [selectedDate, setSelectedDate] = useState<string>(() => todayIso);
  const [selectedClassId, setSelectedClassId] = useState<string>(() =>
    reportScope.isAdmin ? '' : reportScope.allowedClasses[0]?.id || ''
  );
  const [selectedSection, setSelectedSection] = useState<string>('ALL');
  const [lowAttendanceThreshold, setLowAttendanceThreshold] = useState<number>(75);

  // Daily breakdown local filters
  const [dailySearch, setDailySearch] = useState<string>('');
  const [dailyStatusFilter, setDailyStatusFilter] = useState<DailyStatusFilter>('ALL');

  // Keep class selection valid & strictly enforced when role, institution, or assignments change
  useEffect(() => {
    const allowedIds = new Set(reportScope.allowedClasses.map(c => c.id));
    if (reportScope.isAdmin) {
      // Institutional Admin filters class explicitly; only clear if previously selected class no longer exists
      if (selectedClassId && !allowedIds.has(selectedClassId)) {
        setSelectedClassId('');
      }
    } else {
      // Class In-Charge MUST be auto-locked to their own assigned class
      if (!selectedClassId || !allowedIds.has(selectedClassId)) {
        setSelectedClassId(reportScope.allowedClasses[0]?.id || '');
      }
    }
  }, [reportScope.isAdmin, reportScope.allowedClasses, selectedClassId]);

  const selectedClassObj = useMemo(
    () => reportScope.allowedClasses.find(c => c.id === selectedClassId) || null,
    [reportScope.allowedClasses, selectedClassId]
  );

  const availableSections = useMemo(() => {
    if (!selectedClassObj) return [];
    return reportScope.allowedSectionsByClassId[selectedClassObj.id] || ['A'];
  }, [selectedClassObj, reportScope.allowedSectionsByClassId]);

  // Enforce allowed section lock for section-specific Class In-Charges
  useEffect(() => {
    if (!selectedClassObj) {
      if (selectedSection !== 'ALL') setSelectedSection('ALL');
      return;
    }
    if (!reportScope.isAdmin && availableSections.length === 1) {
      if (selectedSection !== availableSections[0]) {
        setSelectedSection(availableSections[0]);
      }
      return;
    }
    if (selectedSection !== 'ALL' && !availableSections.includes(selectedSection)) {
      setSelectedSection('ALL');
    }
  }, [selectedClassObj, reportScope.isAdmin, availableSections, selectedSection]);

  // Cohort students matching selected class & section
  const cohortStudents = useMemo(() => {
    if (!selectedClassObj) return [];
    return filterStudentsForAttendanceReport({
      students: instStudents,
      className: selectedClassObj.name,
      sectionFilter: selectedSection,
      allowedSections: reportScope.isAdmin ? undefined : availableSections,
    });
  }, [instStudents, selectedClassObj, selectedSection, reportScope.isAdmin, availableSections]);

  // Parse selected month
  const { parsedYear, parsedMonth } = useMemo(() => {
    const match = selectedMonthKey.match(/^(\d{4})-(\d{2})$/);
    if (match) {
      return { parsedYear: Number(match[1]), parsedMonth: Number(match[2]) };
    }
    const nowParts = todayIso.split('-');
    return { parsedYear: Number(nowParts[0]), parsedMonth: Number(nowParts[1]) };
  }, [selectedMonthKey, todayIso]);

  // Monthly Register Matrix (1-31)
  const monthlyMatrix = useMemo(
    () =>
      buildMonthlyAttendanceMatrix({
        year: parsedYear,
        month: parsedMonth,
        students: cohortStudents,
        attendance: instAttendance,
        holidays: schoolHolidays,
        lowAttendanceThreshold,
      }),
    [parsedYear, parsedMonth, cohortStudents, instAttendance, schoolHolidays, lowAttendanceThreshold]
  );

  // Daily Session Breakdown
  const dailyReport = useMemo(
    () =>
      buildDailyAttendanceReport({
        date: selectedDate,
        students: cohortStudents,
        attendance: instAttendance,
        holidays: schoolHolidays,
        lowAttendanceThreshold,
      }),
    [selectedDate, cohortStudents, instAttendance, schoolHolidays, lowAttendanceThreshold]
  );

  const filteredDailyRows = useMemo(() => {
    const q = dailySearch.trim().toLowerCase();
    return dailyReport.rows.filter(row => {
      if (q && !row.fullName.toLowerCase().includes(q) && !row.rollId.toLowerCase().includes(q)) {
        return false;
      }
      if (dailyStatusFilter === 'Present') return row.code === 'P';
      if (dailyStatusFilter === 'Absent') return row.code === 'A';
      if (dailyStatusFilter === 'Leave') return row.code === 'L';
      if (dailyStatusFilter === 'Unmarked') return row.statusLabel === 'Unmarked';
      return true;
    });
  }, [dailyReport.rows, dailySearch, dailyStatusFilter]);

  const resolvedSectionLabel =
    selectedSection === 'ALL' ? 'All Sections' : `Section ${selectedSection}`;

  const resolvedInChargeLabel = useMemo(() => {
    if (!selectedClassObj) return undefined;
    if (selectedSection !== 'ALL' && selectedClassObj.sections) {
      const sec = selectedClassObj.sections.find(
        s => s.name.replace(/^section\s+/i, '').trim().toUpperCase() === selectedSection
      );
      if (sec?.inChargeName) return sec.inChargeName;
    }
    return selectedClassObj.classTeacherName || reportScope.matchedStaffName;
  }, [selectedClassObj, selectedSection, reportScope.matchedStaffName]);

  const canExport = Boolean(selectedClassObj && cohortStudents.length > 0);

  const handleExportCsv = () => {
    if (!selectedClassObj || cohortStudents.length === 0) {
      addToast({
        type: 'warning',
        title: 'Select a Class First',
        message: 'Choose an Academic Class with enrolled students before exporting CSV.',
      });
      return;
    }
    if (viewMode === 'monthly') {
      const { headers, rows } = buildMonthlyMatrixCsvRows(monthlyMatrix);
      exportToCsv(
        `Attendance_Monthly_${selectedClassObj.name}_${resolvedSectionLabel}_${monthlyMatrix.monthKey}`,
        headers,
        rows
      );
    } else {
      const { headers, rows } = buildDailyReportCsvRows(dailyReport);
      exportToCsv(
        `Attendance_Daily_${selectedClassObj.name}_${resolvedSectionLabel}_${dailyReport.date}`,
        headers,
        rows
      );
    }
    addToast({
      type: 'success',
      title: 'CSV Exported',
      message: `${viewMode === 'monthly' ? 'Monthly Register' : 'Daily Session'} CSV downloaded for ${selectedClassObj.name}.`,
    });
  };

  const handleExportPdf = () => {
    if (!selectedClassObj || cohortStudents.length === 0) {
      addToast({
        type: 'warning',
        title: 'Select a Class First',
        message: 'Choose an Academic Class with enrolled students before generating a PDF.',
      });
      return;
    }
    const pdfMeta = {
      institution: {
        name: currentInstitution.name,
        address: currentInstitution.address,
        phone: currentInstitution.phone,
        principalName: currentInstitution.principalName,
      },
      className: selectedClassObj.name,
      sectionLabel: resolvedSectionLabel,
      inChargeName: resolvedInChargeLabel,
      lowAttendanceThreshold,
    };

    if (viewMode === 'monthly') {
      exportMonthlyAttendancePdf(monthlyMatrix, pdfMeta);
    } else {
      exportDailyAttendancePdf(dailyReport, pdfMeta);
    }
    addToast({
      type: 'success',
      title: 'PDF Downloaded',
      message: `${viewMode === 'monthly' ? 'Monthly Register Matrix' : 'Daily Audit Sheet'} PDF generated for ${selectedClassObj.name}.`,
    });
  };

  // Restricted empty view for non-admin staff who have no assigned class as Class In-Charge
  if (!reportScope.canViewReports) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 sm:p-12 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <div className="space-y-1.5 max-w-md mx-auto">
          <h1 className="text-lg font-extrabold text-slate-900 dark:text-white tracking-tight">
            Class In-Charge Assignment Required
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
            Attendance Reports are strictly scoped to assigned Class In-Charges (for their own class) and Institutional Administrators. Ask your Campus Admin to assign you as Class In-Charge under <strong>Classes &amp; Sections</strong>.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-10">
      {/* 1. Header, View Switcher & 4-Column Filter Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs p-5 sm:p-6 space-y-5">
        {/* Top Header Row */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/70 dark:border-indigo-800/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                Academic Attendance Reports &amp; Analytics
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                Comprehensive monthly register, daily audit sheets, low attendance warning highlights, and exportable ledger sheets.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!canExport}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                canExport
                  ? 'bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 cursor-pointer'
                  : 'bg-slate-50 dark:bg-slate-800/50 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-800 cursor-not-allowed'
              }`}
            >
              <Download className="w-4 h-4" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={!canExport}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold shadow-xs transition-colors whitespace-nowrap ${
                canExport
                  ? 'bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer'
                  : 'bg-indigo-400/50 dark:bg-indigo-900/50 text-white/70 cursor-not-allowed'
              }`}
            >
              <Printer className="w-4 h-4" />
              <span>Print / PDF</span>
            </button>
          </div>
        </div>

        {/* Mode Switcher Tabs + Scope Text */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Attendance report mode">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'monthly'}
              onClick={() => setViewMode('monthly')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'monthly'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
              }`}
            >
              Monthly Register Matrix (1–31)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'daily'}
              onClick={() => setViewMode('daily')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'daily'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
              }`}
            >
              Daily Session Breakdown
            </button>
          </div>

          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
            {reportScope.isAdmin ? (
              <span>Institutional Admin View · Filter any campus class</span>
            ) : (
              <>
                <Lock className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span>
                  Class In-Charge Scope:{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {reportScope.allowedClasses.map(c => c.name).join(', ')}
                  </strong>
                </span>
              </>
            )}
          </div>
        </div>

        {/* 4-Column Filter Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* Col 1: Month & Year OR Session Date */}
          <div>
            <label
              htmlFor={viewMode === 'monthly' ? 'report-month-picker' : 'report-date-picker'}
              className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5"
            >
              {viewMode === 'monthly' ? 'Month & Year' : 'Session Date'}
            </label>
            {viewMode === 'monthly' ? (
              <input
                id="report-month-picker"
                type="month"
                value={selectedMonthKey}
                onChange={e => setSelectedMonthKey(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-sm font-medium text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
              />
            ) : (
              <input
                id="report-date-picker"
                type="date"
                value={selectedDate}
                onChange={e => setSelectedDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-sm font-medium text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
              />
            )}
          </div>

          {/* Col 2: Academic Class */}
          <div>
            <label
              htmlFor="report-class-select"
              className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5"
            >
              Academic Class
            </label>
            <select
              id="report-class-select"
              value={selectedClassId}
              onChange={e => setSelectedClassId(e.target.value)}
              disabled={!reportScope.isAdmin && reportScope.allowedClasses.length <= 1}
              className={`w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 ${
                !reportScope.isAdmin && reportScope.allowedClasses.length <= 1
                  ? 'bg-slate-100 dark:bg-slate-800/80 cursor-not-allowed opacity-90'
                  : 'bg-slate-50/70 dark:bg-slate-950 cursor-pointer'
              }`}
            >
              {reportScope.isAdmin && (
                <option value="">Select Academic Class...</option>
              )}
              {reportScope.allowedClasses.map(cls => (
                <option key={cls.id} value={cls.id}>
                  {cls.name}
                  {cls.classTeacherName ? ` — ${cls.classTeacherName}` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Col 3: Section */}
          <div>
            <label
              htmlFor="report-section-select"
              className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5"
            >
              Section
            </label>
            <select
              id="report-section-select"
              value={selectedSection}
              onChange={e => setSelectedSection(e.target.value)}
              disabled={!selectedClassObj || (!reportScope.isAdmin && availableSections.length <= 1)}
              className={`w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 ${
                !selectedClassObj || (!reportScope.isAdmin && availableSections.length <= 1)
                  ? 'bg-slate-100 dark:bg-slate-800/80 cursor-not-allowed opacity-90'
                  : 'bg-slate-50/70 dark:bg-slate-950 cursor-pointer'
              }`}
            >
              {(reportScope.isAdmin || availableSections.length > 1) && (
                <option value="ALL">All Sections</option>
              )}
              {availableSections.map(sec => (
                <option key={sec} value={sec}>
                  Section {sec}
                </option>
              ))}
            </select>
          </div>

          {/* Col 4: Low Attendance Alert (< %) */}
          <div>
            <label
              htmlFor="report-threshold-input"
              className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5"
            >
              Low Attendance Alert (&lt; %)
            </label>
            <input
              id="report-threshold-input"
              type="number"
              min={1}
              max={100}
              value={lowAttendanceThreshold}
              onChange={e => {
                const n = Number(e.target.value);
                if (Number.isFinite(n)) {
                  setLowAttendanceThreshold(Math.max(1, Math.min(100, Math.round(n))));
                }
              }}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-sm font-semibold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
            />
          </div>
        </div>
      </div>

      {/* 2. Legend & Live Summary Bar */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
          <span className="font-bold text-slate-700 dark:text-slate-300">Legend:</span>
          <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
            <span className="w-5 h-5 rounded-md bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 font-bold text-[11px] inline-flex items-center justify-center">
              P
            </span>
            <span>Present</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
            <span className="w-5 h-5 rounded-md bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 font-bold text-[11px] inline-flex items-center justify-center">
              A
            </span>
            <span>Absent</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
            <span className="w-5 h-5 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 font-bold text-[11px] inline-flex items-center justify-center">
              L
            </span>
            <span>Leave / Late</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
            <span className="w-5 h-5 rounded-md bg-violet-100 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300 font-bold text-[11px] inline-flex items-center justify-center">
              H
            </span>
            <span>Holiday</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
            <span className="w-5 h-5 rounded-md bg-sky-100 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 font-bold text-[11px] inline-flex items-center justify-center">
              C
            </span>
            <span>Closure</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
            <span className="w-5 h-5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-bold text-[11px] inline-flex items-center justify-center">
              W
            </span>
            <span>Weekend</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
          {viewMode === 'monthly' ? (
            <>
              <span>
                Total Working Days:{' '}
                <strong className="text-slate-950 dark:text-white">{monthlyMatrix.totalWorkingDays}</strong>
              </span>
              <span>
                Enrolled Students:{' '}
                <strong className="text-slate-950 dark:text-white">{monthlyMatrix.enrolledCount}</strong>
              </span>
              {monthlyMatrix.lowAttendanceCount > 0 && (
                <span className="text-rose-600 dark:text-rose-400">
                  Low Attendance Alerts: {monthlyMatrix.lowAttendanceCount}
                </span>
              )}
            </>
          ) : (
            <>
              <span>
                Date: <strong className="text-slate-950 dark:text-white">{dailyReport.formattedDate}</strong>
              </span>
              <span>
                Enrolled Students:{' '}
                <strong className="text-slate-950 dark:text-white">{dailyReport.enrolledCount}</strong>
              </span>
            </>
          )}
        </div>
      </div>

      {/* 3. Report Body — Prompt for Admin Class Selection OR Active Report */}
      {!selectedClassObj ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs py-14 px-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
            <Filter className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Select an Academic Class to View Attendance Report
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Use the <strong>Academic Class</strong> filter above (or choose a class below) to inspect its {viewMode === 'monthly' ? 'Monthly Register Matrix (1–31)' : 'Daily Session Breakdown'}.
            </p>
          </div>
          {reportScope.allowedClasses.length > 0 ? (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2 max-w-2xl mx-auto">
              {reportScope.allowedClasses.map(cls => (
                <button
                  key={cls.id}
                  type="button"
                  onClick={() => setSelectedClassId(cls.id)}
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-50 hover:bg-indigo-50 dark:bg-slate-800 dark:hover:bg-indigo-950/60 text-slate-700 hover:text-indigo-700 dark:text-slate-200 dark:hover:text-indigo-300 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                >
                  {cls.name}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400 dark:text-slate-500">
              No classes have been created for this institution yet.
            </p>
          )}
        </div>
      ) : cohortStudents.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs py-14 px-6 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
            <Users className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              No Active Students Found in {selectedClassObj.name} ({resolvedSectionLabel})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Enroll students into this class or switch to another section to generate attendance reports.
            </p>
          </div>
        </div>
      ) : viewMode === 'monthly' ? (
        /* ================= MONTHLY REGISTER MATRIX (1–31) ================= */
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs tabular-nums">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/60">
                  <th
                    scope="col"
                    className="sticky left-0 z-20 bg-slate-50 dark:bg-slate-900 text-left px-3.5 py-3 font-bold text-slate-700 dark:text-slate-300 w-14 border-r border-slate-100 dark:border-slate-800"
                  >
                    Roll #
                  </th>
                  <th
                    scope="col"
                    className="sticky left-14 z-20 bg-slate-50 dark:bg-slate-900 text-left px-3.5 py-3 font-bold text-slate-700 dark:text-slate-300 min-w-[180px] border-r border-slate-200 dark:border-slate-800 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)]"
                  >
                    Student Name
                  </th>
                  {monthlyMatrix.days.map(d => {
                    const headerTint =
                      d.dayType === 'closure'
                        ? 'bg-sky-50/90 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300'
                        : d.dayType === 'holiday'
                          ? 'bg-violet-50/90 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300'
                          : d.dayType === 'weekend'
                            ? 'bg-slate-100/80 dark:bg-slate-800/80 text-slate-400 dark:text-slate-500'
                            : 'text-slate-700 dark:text-slate-300';
                    const tooltip = d.holidayMatch
                      ? `${d.isoDate} — ${d.holidayMatch.kind === 'closure' ? 'Emergency Closure' : 'Official Holiday'}: ${d.holidayMatch.title}`
                      : d.dayType === 'weekend'
                        ? `${d.isoDate} — Weekend`
                        : `${d.isoDate} — Working Day`;

                    return (
                      <th
                        key={d.isoDate}
                        scope="col"
                        title={tooltip}
                        className={`px-1 py-2.5 text-center min-w-[30px] ${headerTint}`}
                      >
                        <div className="font-bold leading-tight text-[11px]">{d.dayPadded}</div>
                        <div className="text-[10px] font-medium opacity-70 mt-0.5">{d.weekdayInitial}</div>
                      </th>
                    );
                  })}
                  <th
                    scope="col"
                    title="Total Present Days"
                    className="px-2.5 py-3 text-center font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50/80 dark:bg-emerald-950/50 min-w-[38px] border-l border-slate-200 dark:border-slate-800"
                  >
                    P
                  </th>
                  <th
                    scope="col"
                    title="Total Absent Days"
                    className="px-2.5 py-3 text-center font-bold text-rose-700 dark:text-rose-300 bg-rose-50/70 dark:bg-rose-950/40 min-w-[38px]"
                  >
                    A
                  </th>
                  <th
                    scope="col"
                    title="Total Leave / Late Days"
                    className="px-2.5 py-3 text-center font-bold text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/40 min-w-[38px]"
                  >
                    L
                  </th>
                  <th
                    scope="col"
                    title="Monthly Attendance Percentage"
                    className="px-3 py-3 text-center font-bold text-slate-700 dark:text-slate-200 bg-slate-100/70 dark:bg-slate-800/80 min-w-[56px]"
                  >
                    %
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {monthlyMatrix.rows.map(row => (
                  <tr
                    key={row.studentId}
                    className={`transition-colors ${
                      row.isLowAttendance
                        ? 'bg-rose-50/40 dark:bg-rose-950/20 hover:bg-rose-50/70 dark:hover:bg-rose-950/35'
                        : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td
                      className={`sticky left-0 z-10 px-3.5 py-3 font-mono font-bold text-indigo-600 dark:text-indigo-400 border-r border-slate-100 dark:border-slate-800 ${
                        row.isLowAttendance
                          ? 'bg-rose-50/95 dark:bg-slate-900'
                          : 'bg-white dark:bg-slate-900'
                      }`}
                    >
                      {row.shortRoll}
                    </td>
                    <td
                      className={`sticky left-14 z-10 px-3.5 py-3 border-r border-slate-200 dark:border-slate-800 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.06)] ${
                        row.isLowAttendance
                          ? 'bg-rose-50/95 dark:bg-slate-900'
                          : 'bg-white dark:bg-slate-900'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 dark:text-white whitespace-nowrap">
                          {row.fullName}
                        </span>
                        {selectedSection === 'ALL' && (
                          <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500">
                            Sec {row.section}
                          </span>
                        )}
                      </div>
                    </td>

                    {row.cells.map(cell => {
                      const cellTooltip = cell.holidayTitle
                        ? `${cell.isoDate}: ${cell.holidayTitle}${cell.holidayCategory ? ` (${cell.holidayCategory})` : ''}`
                        : cell.rawStatus
                          ? `${cell.isoDate}: ${cell.rawStatus}${cell.recordedBy ? ` · Marked by ${cell.recordedBy}` : ''}${cell.note ? ` — ${cell.note}` : ''}`
                          : cell.code === 'W'
                            ? `${cell.isoDate}: Weekend`
                            : `${cell.isoDate}: Unmarked`;

                      const showBox = cell.code !== '-' && cell.code !== 'W';
                      return (
                        <td
                          key={cell.isoDate}
                          title={cellTooltip}
                          className="px-0.5 py-2 text-center"
                        >
                          {showBox ? (
                            <span
                              className={`inline-flex items-center justify-center w-6 h-6 rounded-md text-[11px] ${getCellClasses(cell.code)}`}
                            >
                              {cell.code}
                            </span>
                          ) : (
                            <span className={`text-[11px] ${getCellClasses(cell.code)}`}>
                              {cell.code}
                            </span>
                          )}
                        </td>
                      );
                    })}

                    <td className="px-2.5 py-3 text-center font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/30 border-l border-slate-200 dark:border-slate-800">
                      {row.presentCount}
                    </td>
                    <td className="px-2.5 py-3 text-center font-bold text-rose-700 dark:text-rose-300 bg-rose-50/40 dark:bg-rose-950/20">
                      {row.absentCount}
                    </td>
                    <td className="px-2.5 py-3 text-center font-bold text-amber-800 dark:text-amber-300 bg-amber-50/40 dark:bg-amber-950/20">
                      {row.leaveCount}
                    </td>
                    <td
                      className={`px-3 py-3 text-center font-bold ${
                        row.isLowAttendance
                          ? 'text-rose-700 dark:text-rose-300 bg-rose-100/70 dark:bg-rose-950/50'
                          : 'text-slate-800 dark:text-slate-200 bg-slate-50/70 dark:bg-slate-800/40'
                      }`}
                    >
                      {row.attendancePercentage !== null ? `${row.attendancePercentage}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* ================= DAILY SESSION BREAKDOWN ================= */
        <div className="space-y-4">
          {/* Holiday / Closure / Weekend Notice Banner */}
          {dailyReport.dayType !== 'working' && (
            <div
              className={`rounded-2xl border px-5 py-3.5 flex items-start gap-3 ${
                dailyReport.dayType === 'closure'
                  ? 'bg-sky-50/80 dark:bg-sky-950/30 border-sky-200 dark:border-sky-800/60 text-sky-950 dark:text-sky-200'
                  : dailyReport.dayType === 'holiday'
                    ? 'bg-violet-50/80 dark:bg-violet-950/30 border-violet-200 dark:border-violet-800/60 text-violet-950 dark:text-violet-200'
                    : 'bg-slate-100/80 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
              }`}
            >
              <div className="mt-0.5 shrink-0">
                {dailyReport.dayType === 'closure' ? (
                  <AlertTriangle className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                ) : dailyReport.dayType === 'holiday' ? (
                  <CalendarOff className="w-4 h-4 text-violet-600 dark:text-violet-400" />
                ) : (
                  <CalendarDays className="w-4 h-4 text-slate-500" />
                )}
              </div>
              <div className="text-xs space-y-0.5">
                <div className="font-bold">
                  {dailyReport.dayType === 'closure'
                    ? `Emergency School Closure: ${dailyReport.holidayMatch?.title || 'Campus Closed'}`
                    : dailyReport.dayType === 'holiday'
                      ? `Official Academic Holiday: ${dailyReport.holidayMatch?.title || 'Holiday'}`
                      : 'Scheduled Weekend — Non-Working Day'}
                </div>
                <p className="opacity-85">
                  {dailyReport.holidayMatch
                    ? `${dailyReport.holidayMatch.category} · ${formatHolidayDateRange(dailyReport.holidayMatch.startDate, dailyReport.holidayMatch.endDate)}. Students are exempt from absence counting and this day is omitted from Total Working Days.`
                    : 'No classes scheduled on this weekend date unless attendance is explicitly recorded.'}
                </p>
              </div>
            </div>
          )}

          {/* Compact Daily KPI Row */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 tabular-nums">
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3.5">
              <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">Enrolled</div>
              <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-0.5">
                {dailyReport.enrolledCount}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3.5">
              <div className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">Present (P)</div>
              <div className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5">
                {dailyReport.presentCount}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3.5">
              <div className="text-xs text-rose-700 dark:text-rose-400 font-medium">Absent (A)</div>
              <div className="text-xl font-extrabold text-rose-600 dark:text-rose-400 mt-0.5">
                {dailyReport.absentCount}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3.5">
              <div className="text-xs text-amber-700 dark:text-amber-400 font-medium">Leave / Late (L)</div>
              <div className="text-xl font-extrabold text-amber-600 dark:text-amber-400 mt-0.5">
                {dailyReport.leaveCount}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3.5">
              <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">Unmarked</div>
              <div className="text-xl font-extrabold text-slate-600 dark:text-slate-300 mt-0.5">
                {dailyReport.unmarkedCount}
              </div>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3.5">
              <div className="text-xs text-indigo-700 dark:text-indigo-400 font-medium">Session Rate</div>
              <div className="text-xl font-extrabold text-indigo-600 dark:text-indigo-400 mt-0.5">
                {dailyReport.markedCount > 0 ? `${dailyReport.attendanceRate}%` : '—'}
              </div>
            </div>
          </div>

          {/* Daily Audit Table */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden">
            {/* Search & Status Filter Strip */}
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative w-full sm:max-w-xs">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={dailySearch}
                  onChange={e => setDailySearch(e.target.value)}
                  placeholder="Search student or roll ID..."
                  aria-label="Search students in daily report"
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(['ALL', 'Present', 'Absent', 'Leave', 'Unmarked'] as DailyStatusFilter[]).map(st => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setDailyStatusFilter(st)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      dailyStatusFilter === st
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                    }`}
                  >
                    {st === 'ALL' ? 'All Students' : st === 'Leave' ? 'Leave / Late' : st}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/60 text-left text-slate-600 dark:text-slate-300 font-bold">
                    <th scope="col" className="px-4 py-3 w-16">Roll #</th>
                    <th scope="col" className="px-4 py-3">Student Name</th>
                    <th scope="col" className="px-4 py-3 w-24">Section</th>
                    <th scope="col" className="px-4 py-3 w-36">Session Status</th>
                    <th scope="col" className="px-4 py-3">Recorded By</th>
                    <th scope="col" className="px-4 py-3">Remarks</th>
                    <th scope="col" className="px-4 py-3 text-right w-32">Month Rate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredDailyRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-400 dark:text-slate-500">
                        No students match the current filter.
                      </td>
                    </tr>
                  ) : (
                    filteredDailyRows.map(row => (
                      <tr
                        key={row.studentId}
                        className={`transition-colors ${
                          row.isLowAttendance
                            ? 'bg-rose-50/40 dark:bg-rose-950/20 hover:bg-rose-50/70'
                            : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="px-4 py-3 font-mono font-bold text-indigo-600 dark:text-indigo-400">
                          {row.shortRoll}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900 dark:text-white">{row.fullName}</div>
                          <div className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                            {row.rollId}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300 font-medium">
                          Section {row.section}
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-flex items-center gap-2">
                            <span
                              className={`w-6 h-6 rounded-md inline-flex items-center justify-center text-[11px] ${getCellClasses(row.code)}`}
                            >
                              {row.code}
                            </span>
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {row.statusLabel}
                            </span>
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                          {row.recordedBy}
                        </td>
                        <td className="px-4 py-3 text-slate-500 dark:text-slate-400 max-w-xs truncate">
                          {row.note || '—'}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <span
                            className={`font-bold ${
                              row.isLowAttendance
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {row.monthlyPercentage !== null ? `${row.monthlyPercentage}%` : '—'}
                          </span>
                          {row.isLowAttendance && (
                            <div className="text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                              Below {lowAttendanceThreshold}%
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
