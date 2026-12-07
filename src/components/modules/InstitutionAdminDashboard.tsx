import React, { useState, useMemo } from 'react';
import { useEMS } from '../../context/EMSContext';
import {
  Users,
  GraduationCap,
  CheckCircle,
  ArrowRight,
  BookOpen,
  Calendar,
  FileSpreadsheet,
  Plus,
} from 'lucide-react';
import { getLocalISODate } from '../../utils/academicCalculations';

interface InstitutionAdminDashboardProps {
  onNavigate: (module: string) => void;
}

export const InstitutionAdminDashboard: React.FC<InstitutionAdminDashboardProps> = ({ onNavigate }) => {
  const {
    currentInstitution,
    students,
    staff,
    classes,
    attendance,
    feeInvoices,
    timetable,
    exams,
    examScores,
  } = useEMS();

  // Chart & Subject View Filter
  const [perfFilter, setPerfFilter] = useState<'current_term' | 'all_year'>('current_term');

  // Filter records strictly for the current active institution (fail-closed)
  const instId = currentInstitution?.id || '';

  const instStudents = useMemo(
    () =>
      instId
        ? students.filter(s => s.institutionId === instId && s.enrollmentStatus === 'Active')
        : [],
    [students, instId]
  );

  const instStaff = useMemo(
    () => (instId ? staff.filter(s => s.institutionId === instId) : []),
    [staff, instId]
  );

  const instClasses = useMemo(
    () => (instId ? classes.filter(c => c.institutionId === instId) : []),
    [classes, instId]
  );

  const instAttendance = useMemo(
    () => (instId ? attendance.filter(a => a.institutionId === instId) : []),
    [attendance, instId]
  );

  const instFeeInvoices = useMemo(
    () => (instId ? feeInvoices.filter(inv => inv.institutionId === instId) : []),
    [feeInvoices, instId]
  );

  const instTimetable = useMemo(
    () => (instId ? timetable.filter(t => t.institutionId === instId) : []),
    [timetable, instId]
  );

  const instExams = useMemo(
    () => (instId ? exams.filter(e => e.institutionId === instId) : []),
    [exams, instId]
  );

  // KPI 1: Total Enrolled Students
  const totalStudents = instStudents.length;

  // Determine active cohorts (from classes or distinct student classNames)
  const activeCohortNames = useMemo(() => {
    const names = new Set<string>();
    instClasses.forEach(c => names.add(c.name));
    instStudents.forEach(s => {
      if (s.className) names.add(s.className);
    });
    return Array.from(names);
  }, [instClasses, instStudents]);

  // KPI 2: Total Faculty & Staff
  const totalStaffCount = instStaff.length;

  // Working Days from attendance dates
  const workingDaysCount = useMemo(() => {
    const uniqueDates = new Set(instAttendance.map(a => a.date));
    return uniqueDates.size;
  }, [instAttendance]);
  const workingDaysPercent = Math.min(100, Math.round((workingDaysCount / 90) * 100));

  const todayLocalIso = getLocalISODate();
  const todayWeekdayName = useMemo(() => {
    const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return names[new Date().getDay()];
  }, []);

  // KPI 3: Today's Attendance (strictly scoped to today's local date, 0.5 Late weight)
  const attendanceStats = useMemo(() => {
    const todayRecords = instAttendance.filter(a => a.date === todayLocalIso);
    const totalMarked = todayRecords.length;
    const presentCount = todayRecords.filter(a => a.status === 'Present').length;
    const lateCount = todayRecords.filter(a => a.status === 'Late').length;
    const excusedCount = todayRecords.filter(a => a.status === 'Excused').length;
    const rate =
      totalMarked > 0
        ? Math.round(((presentCount + lateCount * 0.5 + excusedCount) / totalMarked) * 100)
        : 0;
    return { totalMarked, presentCount, rate };
  }, [instAttendance, todayLocalIso]);

  // Today's scheduled timetable slots sorted by start time
  const todayTimetableSlots = useMemo(() => {
    return instTimetable
      .filter(slot => slot.day === todayWeekdayName)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
  }, [instTimetable, todayWeekdayName]);

  // KPI 4: Monthly Fee Collection Stats
  const feeStats = useMemo(() => {
    let totalBilled = 0;
    let totalCollected = 0;
    instFeeInvoices.forEach(inv => {
      totalBilled += inv.netAmount + (inv.lateFineApplied || 0);
      totalCollected += inv.paidAmount;
    });
    const rate = totalBilled > 0 ? Math.round((totalCollected / totalBilled) * 1000) / 10 : 0;
    return { totalBilled, totalCollected, rate };
  }, [instFeeInvoices]);

  // Filter exams by active term toggle ('current_term' vs 'all_year')
  const filteredInstExams = useMemo(() => {
    if (perfFilter === 'all_year') return instExams;
    const activeTermNorm = (currentInstitution.activeTerm || '').toLowerCase().trim();
    if (!activeTermNorm) return instExams;
    const activeTermNum = activeTermNorm.match(/\bterm\s*(\d+)\b/i)?.[1];
    const activeSeason = activeTermNorm.match(/\b(fall|spring|summer|winter|autumn)\b/i)?.[1];

    return instExams.filter(ex => {
      const exTerm = (ex.academicPeriod || '').toLowerCase().trim();
      if (!exTerm) return false;
      if (exTerm === activeTermNorm) return true;
      if (activeTermNum) {
        const exTermNum = exTerm.match(/\bterm\s*(\d+)\b/i)?.[1];
        return exTermNum === activeTermNum;
      }
      if (activeSeason) {
        const exSeason = exTerm.match(/\b(fall|spring|summer|winter|autumn)\b/i)?.[1];
        return exSeason === activeSeason;
      }
      return exTerm.includes(activeTermNorm);
    });
  }, [instExams, perfFilter, currentInstitution.activeTerm]);

  // Real Cohort Performance Cards derived from actual classes, students, exams, and scores
  const classPerformanceCards = useMemo(() => {
    const scoresByExam = new Map<string, typeof examScores>();
    examScores.forEach(sc => {
      const list = scoresByExam.get(sc.examId);
      if (list) list.push(sc);
      else scoresByExam.set(sc.examId, [sc]);
    });

    return activeCohortNames.map((className, idx) => {
      const clsObj = instClasses.find(c => c.name === className);
      const enrolledCount = instStudents.filter(s => s.className === className).length;
      const classExams = filteredInstExams.filter(e => e.className === className);

      const subjectScoresMap = new Map<string, number[]>();
      classExams.forEach(ex => {
        const scoresForExam = scoresByExam.get(ex.id) || [];
        scoresForExam.forEach(sc => {
          const pct = ex.maxMarks > 0 ? Math.round((sc.marksObtained / ex.maxMarks) * 100) : 0;
          const subjectKey = sc.subject || ex.subject;
          const existing = subjectScoresMap.get(subjectKey) || [];
          existing.push(pct);
          subjectScoresMap.set(subjectKey, existing);
        });
      });

      const subjects = Array.from(subjectScoresMap.entries()).map(([name, list]) => {
        const avg = list.length > 0 ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : 0;
        return { name, score: avg };
      });

      const avgScore =
        subjects.length > 0
          ? Math.round((subjects.reduce((sum, s) => sum + s.score, 0) / subjects.length) * 10) / 10
          : 0;

      const sortedSubjects = [...subjects].sort((a, b) => b.score - a.score);
      const topSubject =
        sortedSubjects.length > 0
          ? `${sortedSubjects[0].name} (${sortedSubjects[0].score}%)`
          : perfFilter === 'current_term'
            ? `No ${currentInstitution.activeTerm || 'current term'} exam data yet`
            : 'No exam data yet';

      return {
        classId: clsObj?.id || `cohort-${idx}`,
        className,
        stream: clsObj?.program || '',
        inChargeName: clsObj?.classTeacherName || 'Unassigned',
        enrolled: enrolledCount,
        avgScore,
        topSubject,
        subjects,
      };
    });
  }, [
    activeCohortNames,
    instClasses,
    instStudents,
    filteredInstExams,
    examScores,
    perfFilter,
    currentInstitution.activeTerm,
  ]);

  const currencyLabel = currentInstitution.currency || 'PKR';

  return (
    <div className="space-y-5">
      {/* 1. TOP INSTITUTION BANNER CARD */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold border ${
              currentInstitution.status === 'active'
                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border-emerald-200/60'
                : 'bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border-rose-200/60'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                currentInstitution.status === 'active' ? 'bg-emerald-500' : 'bg-rose-500'
              }`}
            />
            <span className="uppercase">{currentInstitution.status || 'ACTIVE'}</span>
          </span>
          <div>
            <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              {currentInstitution.name}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {currentInstitution.curriculum} • {currentInstitution.activeAcademicYear} ({currentInstitution.activeTerm})
            </p>
          </div>
        </div>

        <div className="flex flex-col items-start sm:items-end gap-1.5 shrink-0">
          <div className="text-xs text-slate-600 dark:text-slate-300 font-medium">
            Working Days:{' '}
            <strong className="text-slate-900 dark:text-slate-100 font-bold">
              {workingDaysCount} / 90 Days
            </strong>
          </div>
          <div className="w-36 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-indigo-600 rounded-full transition-all duration-300"
              style={{ width: `${workingDaysPercent}%` }}
            />
          </div>
        </div>
      </div>

      {/* 2. TOP 4 METRIC / KPI CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1: Enrolled Students */}
        <div
          onClick={() => onNavigate('students')}
          className="p-4 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-xs hover:border-indigo-300 dark:hover:border-indigo-700 transition-all cursor-pointer flex flex-col justify-between"
        >
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 text-xs">
            <span className="font-medium">Enrolled Students</span>
            <GraduationCap className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-3 text-3xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight">
            {totalStudents}
          </div>
          <div className="mt-1 text-xs text-slate-400 dark:text-slate-500">
            Across {activeCohortNames.length} active {activeCohortNames.length === 1 ? 'cohort' : 'cohorts'}
          </div>
        </div>

        {/* KPI 2: Faculty & Staff */}
        <div
          onClick={() => onNavigate('staff')}
          className="p-4 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-xs hover:border-indigo-300 dark:hover:border-indigo-700 transition-all cursor-pointer flex flex-col justify-between"
        >
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 text-xs">
            <span className="font-medium">Admins, Teachers & Staff</span>
            <Users className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-3 text-3xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight">
            {totalStaffCount}
          </div>
          <div className="mt-1 text-xs text-slate-400 dark:text-slate-500">
            Manage Authorities, Login IDs & Classes
          </div>
        </div>

        {/* KPI 3: Today's Attendance */}
        <div
          onClick={() => onNavigate('attendance')}
          className="p-4 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-xs hover:border-emerald-300 dark:hover:border-emerald-700 transition-all cursor-pointer flex flex-col justify-between"
        >
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 text-xs">
            <span className="font-medium">Today's Attendance</span>
            <CheckCircle className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-3xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight">
              {attendanceStats.rate}%
            </span>
            {attendanceStats.totalMarked > 0 && (
              <span className="px-2 py-0.5 rounded text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-100 dark:border-emerald-800/60">
                Recorded
              </span>
            )}
          </div>
          <div className="mt-1 text-xs text-slate-400 dark:text-slate-500">
            {attendanceStats.totalMarked > 0
              ? `${attendanceStats.presentCount} Present / ${attendanceStats.totalMarked} marked (${todayLocalIso})`
              : `No attendance recorded for ${todayLocalIso} yet`}
          </div>
        </div>

        {/* KPI 4: Monthly Fee Collection */}
        <div
          onClick={() => onNavigate('fees')}
          className="p-4 sm:p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-xs hover:border-indigo-300 dark:hover:border-indigo-700 transition-all cursor-pointer flex flex-col justify-between"
        >
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 text-xs">
            <span className="font-medium">Monthly Fee Collection</span>
            <span className="px-2 py-0.5 rounded text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              {feeStats.rate}%
            </span>
          </div>
          <div className="mt-3 text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            {currencyLabel} {feeStats.totalCollected.toLocaleString()}{' '}
            <span className="text-xs text-slate-400 font-normal">
              / {feeStats.totalBilled.toLocaleString()}
            </span>
          </div>
          <div className="mt-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
            <div
              className="bg-indigo-600 h-full rounded-full transition-all duration-300"
              style={{ width: `${Math.min(100, feeStats.rate)}%` }}
            />
          </div>
        </div>
      </div>

      {/* 3. TWO DASHBOARD COLUMNS (Left: 8 cols, Right: 4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN (8 Cols): Academic Performance by Cohort */}
        <div className="lg:col-span-8">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs p-5 space-y-4">
            {/* Header with Term Switcher */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                  Academic Performance by Cohort
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Subject mastery benchmarks & Class In-Charge overview across active classes
                </p>
              </div>

              {/* Term Filter */}
              <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-lg text-xs self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setPerfFilter('current_term')}
                  className={`px-3 py-1 rounded-md transition-colors cursor-pointer ${
                    perfFilter === 'current_term'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 font-medium'
                  }`}
                >
                  Current Term
                </button>
                <button
                  type="button"
                  onClick={() => setPerfFilter('all_year')}
                  className={`px-3 py-1 rounded-md transition-colors cursor-pointer ${
                    perfFilter === 'all_year'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 font-medium'
                  }`}
                >
                  Annual Session
                </button>
              </div>
            </div>

            {/* COHORT CARDS OR EMPTY STATE */}
            {classPerformanceCards.length === 0 ? (
              <div className="py-12 px-4 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/20 space-y-3">
                <BookOpen className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                <div>
                  <h3 className="text-sm font-bold text-slate-700 dark:text-slate-300">
                    No Active Class Cohorts Yet
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                    Create classes, assign Class In-Charges, or admit students to view real-time academic performance benchmarks.
                  </p>
                </div>
                <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => onNavigate('staff')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors cursor-pointer shadow-2xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Classes & Staff</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('students')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors cursor-pointer shadow-2xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Admit Students</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('exams')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <span>Manage Exams</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {classPerformanceCards.map(cls => (
                  <div
                    key={cls.classId}
                    className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-800/60 p-4 flex flex-col justify-between space-y-3 shadow-2xs hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors"
                  >
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm text-slate-900 dark:text-slate-100">
                            {cls.className}
                          </span>
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700">
                            {cls.enrolled} Students
                          </span>
                        </div>
                        <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold mt-0.5">
                          In-Charge: {cls.inChargeName}
                        </p>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="px-2.5 py-1 rounded-md bg-slate-50 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 inline-block">
                          <span className="text-[9px] uppercase font-bold text-slate-400 dark:text-slate-500 block leading-tight">
                            CLASS AVG
                          </span>
                          <span className="font-mono font-bold text-xs text-slate-900 dark:text-slate-100">
                            {cls.avgScore}%
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Subject Benchmark Bars */}
                    {cls.subjects.length === 0 ? (
                      <div className="py-4 text-center text-xs text-slate-400">
                        No exam scores recorded for this class yet.
                      </div>
                    ) : (
                      <div className="space-y-2.5 py-1">
                        {cls.subjects.map(subj => (
                          <div key={subj.name} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-slate-700 dark:text-slate-300 font-medium">
                                {subj.name}
                              </span>
                              <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                                {subj.score}%
                              </span>
                            </div>
                            <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#3b49df] dark:bg-indigo-500 transition-all duration-500"
                                style={{ width: `${subj.score}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Card Footer */}
                    <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                      <span className="text-slate-600 dark:text-slate-400 font-medium truncate">
                        Top: <strong className="text-slate-800 dark:text-slate-200">{cls.topSubject}</strong>
                      </span>

                      <button
                        type="button"
                        onClick={() => onNavigate('students')}
                        className="inline-flex items-center gap-1 font-semibold text-slate-600 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer shrink-0 ml-2 transition-colors"
                      >
                        <span>View Roster</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN (4 Cols): Today's Schedule & Upcoming Exams */}
        <div className="lg:col-span-4 space-y-4">
          {/* Card 1: Today's Schedule */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs p-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Today's Schedule ({todayWeekdayName})
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {todayTimetableSlots.length} {todayTimetableSlots.length === 1 ? 'Slot' : 'Slots'}
              </span>
            </div>

            <div className="mt-3.5 space-y-2.5">
              {todayTimetableSlots.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400 dark:text-slate-500">
                  <Calendar className="w-6 h-6 mx-auto text-slate-300 dark:text-slate-600 mb-1.5" />
                  <p>No classes scheduled for {todayWeekdayName}.</p>
                  {instTimetable.length > 0 && (
                    <p className="text-[11px] mt-1">
                      {instTimetable.length} weekly slots configured across the timetable.
                    </p>
                  )}
                </div>
              ) : (
                todayTimetableSlots.slice(0, 5).map(slot => (
                  <div
                    key={slot.id}
                    className="p-3 rounded-lg bg-white dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 text-xs flex items-center justify-between gap-2 shadow-2xs"
                  >
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{slot.subject}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {slot.className} • {slot.teacherName}
                      </div>
                    </div>
                    <span className="px-2 py-1 rounded text-[11px] font-mono text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 shrink-0">
                      {slot.startTime} - {slot.endTime}
                    </span>
                  </div>
                ))
              )}
            </div>

            <button
              type="button"
              onClick={() => onNavigate('timetable')}
              className="mt-3.5 w-full py-2.5 text-center text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors block cursor-pointer border border-slate-200 dark:border-slate-700 shadow-2xs"
            >
              View Full Weekly Timetable →
            </button>
          </div>

          {/* Card 2: Upcoming Terminal Exams */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs p-5">
            <div className="pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Upcoming Terminal Exams
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('exams')}
                className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                Manage
              </button>
            </div>

            <div className="mt-3.5 space-y-2.5">
              {instExams.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400 dark:text-slate-500">
                  <FileSpreadsheet className="w-6 h-6 mx-auto text-slate-300 dark:text-slate-600 mb-1.5" />
                  <p>No terminal exams scheduled yet.</p>
                </div>
              ) : (
                instExams.slice(0, 5).map(ex => (
                  <div
                    key={ex.id}
                    className="p-3 rounded-lg bg-white dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 text-xs flex items-center justify-between gap-2 shadow-2xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">{ex.name}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {ex.className} • {ex.subject}
                      </div>
                      <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
                        Max Mark: {ex.maxMarks} (Pass: {ex.passingMarks})
                      </div>
                    </div>
                    <span className="px-2 py-1 rounded text-[11px] font-mono text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 shrink-0">
                      {ex.examDate}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
