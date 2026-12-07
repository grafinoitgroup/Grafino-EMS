import React, { useState, useMemo } from 'react';
import { useEMS } from '../../context/EMSContext';
import { useAuth } from '../../context/AuthContext';
import {
  Calendar,
  CreditCard,
  Printer,
  FileSpreadsheet,
  ArrowRight,
  X,
  Trophy,
  BookOpen,
  CheckCircle2,
  AlertCircle,
  FileText,
} from 'lucide-react';
import {
  calculateAttendanceStats,
  formatPKR,
  getInvoicePeriodMetrics,
  formatStudentDisplayName,
  formatDisplayDate,
  formatCleanChallanReference,
  resolveLoggedInStudent,
  getStudentAvatarUrl,
  filterStudentPersonalFeeInvoices,
  buildStudentConsolidatedExamResults,
  StudentConsolidatedExamResult,
} from '../../utils/academicCalculations';

interface StudentParentPortalProps {
  onNavigate?: (module: string) => void;
}

export const StudentParentPortal: React.FC<StudentParentPortalProps> = ({ onNavigate }) => {
  const {
    currentRole,
    students,
    classes,
    attendance,
    feeInvoices,
    classFeeStructures,
    selectedFeeMonth,
    sessionStartYear,
    sessionStartMonth,
    autoLateFineEnabled,
    lateFineRate,
    exams,
    examScores,
    timetable,
    gradingPreset,
    customBoundaries,
    currentInstitution,
  } = useEMS();
  const { userProfile } = useAuth();

  // If Parent role, they might have multiple linked children
  const [selectedChildId, setSelectedChildId] = useState<string>('');

  // Popup modal state for viewing detailed exam results
  const [selectedResultModal, setSelectedResultModal] =
    useState<StudentConsolidatedExamResult | null>(null);

  // Strictly bind parent children via linkedStudentIds, studentId/rollId, or guardian email match (fail-closed on tenant)
  const tenantId = currentInstitution?.id || '';
  const tenantStudents = useMemo(
    () => (tenantId ? students.filter(s => s.institutionId === tenantId) : []),
    [students, tenantId]
  );

  const linkedChildren = useMemo(() => {
    if (currentRole !== 'parent' || !tenantId) return [];
    const linkedIds = new Set(
      (userProfile?.linkedStudentIds || []).map(id => id.trim().toLowerCase())
    );
    const parentEmail = (userProfile?.email || '').trim().toLowerCase();
    const targetCode = (userProfile?.studentId || userProfile?.studentRollId || userProfile?.loginId || '')
      .trim()
      .toLowerCase();

    return tenantStudents.filter(st => {
      if (linkedIds.has(st.id.toLowerCase()) || linkedIds.has(st.rollId.toLowerCase())) return true;
      if (targetCode && (st.id.toLowerCase() === targetCode || st.rollId.toLowerCase() === targetCode)) return true;
      if (parentEmail && st.guardian?.email && st.guardian.email.trim().toLowerCase() === parentEmail) return true;
      return false;
    });
  }, [tenantStudents, tenantId, currentRole, userProfile]);

  const activeStudent = useMemo(() => {
    if (!tenantId) return null;
    if (currentRole === 'parent') {
      if (linkedChildren.length === 0) return null;
      if (selectedChildId) {
        const chosen = linkedChildren.find(c => c.id === selectedChildId);
        if (chosen) return chosen;
      }
      return linkedChildren[0];
    }
    return resolveLoggedInStudent(tenantStudents, userProfile);
  }, [tenantId, currentRole, linkedChildren, selectedChildId, tenantStudents, userProfile]);

  const cleanStudentName = useMemo(
    () => formatStudentDisplayName(activeStudent?.fullName || userProfile?.displayName || 'Student'),
    [activeStudent?.fullName, userProfile?.displayName]
  );

  const studentAvatarSrc = useMemo(
    () => getStudentAvatarUrl(activeStudent, userProfile?.photoURL),
    [activeStudent, userProfile?.photoURL]
  );

  // Attendance stats for active student (tenant-scoped)
  const studentAttRecords = useMemo(() => {
    if (!activeStudent || !tenantId) return [];
    return attendance.filter(a => a.institutionId === tenantId && a.targetId === activeStudent.id);
  }, [attendance, activeStudent, tenantId]);

  const attStats = useMemo(() => {
    return calculateAttendanceStats(studentAttRecords);
  }, [studentAttRecords]);

  // Strictly personal fees for the active student only (pass null userProfile for parent switcher so Child A never mixes into Child B)
  const studentInvoices = useMemo(() => {
    if (!tenantId || !activeStudent) return [];
    const tenantInvoices = feeInvoices.filter(inv => inv.institutionId === tenantId);
    return filterStudentPersonalFeeInvoices(
      tenantInvoices,
      activeStudent,
      currentRole === 'parent' ? null : userProfile
    );
  }, [feeInvoices, tenantId, activeStudent, currentRole, userProfile]);

  // Consolidated exam results (groups multi-subject "All Subjects" bundles into 1 card, tenant-scoped)
  const consolidatedResults = useMemo(() => {
    if (!activeStudent || !tenantId) return [];
    const tenantExams = exams.filter(e => e.institutionId === tenantId);
    const tenantClasses = classes.filter(c => c.institutionId === tenantId);
    return buildStudentConsolidatedExamResults({
      studentId: activeStudent.id,
      studentClassName: activeStudent.className,
      studentSection: activeStudent.section,
      exams: tenantExams,
      examScores,
      classes: tenantClasses,
      gradingPreset,
      customBoundaries,
    });
  }, [activeStudent, tenantId, exams, examScores, classes, gradingPreset, customBoundaries]);

  // Timetable for active student's class (tenant-scoped)
  const studentTimetable = useMemo(() => {
    if (!activeStudent || !tenantId) return [];
    const baseClass = activeStudent.className.replace(/\s*-\s*sec.*$/i, '').trim().toLowerCase();
    return timetable.filter(
      s =>
        s.institutionId === tenantId &&
        s.className.replace(/\s*-\s*sec.*$/i, '').trim().toLowerCase() === baseClass
    );
  }, [timetable, activeStudent, tenantId]);

  return (
    <div className="space-y-6">
      {/* Top Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            {currentRole === 'parent' ? 'Parent & Family Portal' : 'Student Academic Portal'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {currentRole === 'parent'
              ? 'Academic schedule, attendance record, consolidated examination results, and personal fee vouchers.'
              : 'Review your weekly class timetable, attendance record, consolidated examination results, and personal fee status.'}
          </p>
        </div>

        {/* Verified Parent child switcher */}
        {currentRole === 'parent' && linkedChildren.length > 0 && (
          <div className="flex items-center gap-2 text-xs bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
            <span className="text-slate-500 dark:text-slate-400 font-semibold pl-2">
              Select Child:
            </span>
            {linkedChildren.map(st => (
              <button
                key={st.id}
                type="button"
                onClick={() => setSelectedChildId(st.id)}
                className={`px-3 py-1.5 rounded-md font-semibold transition-colors cursor-pointer capitalize ${
                  st.id === (activeStudent?.id || selectedChildId)
                    ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {formatStudentDisplayName(st.fullName).split(' ')[0]} ({st.className})
              </button>
            ))}
          </div>
        )}
      </div>

      {!activeStudent && (
        <div className="p-6 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-xl flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
          <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold text-sm">No Linked Student Profile Found</div>
            <p className="mt-1 text-amber-800 dark:text-amber-300">
              Your account is not currently linked to an enrolled student record in {currentInstitution.name}. Please contact your Campus Registrar to verify your Student Roll ID or guardian linkage.
            </p>
          </div>
        </div>
      )}

      {/* Student Profile Header Card with w-16 h-16 rounded-2xl object-cover Avatar & Capitalized Name */}
      {activeStudent && (
        <div className="p-4 sm:p-6 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <img
                src={studentAvatarSrc}
                alt={cleanStudentName}
                className="w-16 h-16 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 shadow-xs shrink-0 bg-slate-100"
              />
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 capitalize">
                  {cleanStudentName}
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1">
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-mono font-semibold text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                    {activeStudent.rollId}
                  </span>
                  <span>•</span>
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    {activeStudent.className.replace(/\s*-\s*sec.*$/i, '')} (Sec{' '}
                    {activeStudent.section || 'A'})
                  </span>
                  <span>•</span>
                  <span>
                    Class In-Charge:{' '}
                    <strong className="text-slate-800 dark:text-slate-200 capitalize">
                      {activeStudent.classTeacherName}
                    </strong>
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/60 text-center">
                <span className="text-[10px] uppercase font-bold tracking-wider text-emerald-800 dark:text-emerald-300 block">
                  Attendance
                </span>
                <span className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-400">
                  {attStats.percentage}%
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Grid: Weekly Class Schedule & Consolidated Examination Results */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Timetable Schedule */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-slate-800 text-xs">
            <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-slate-100">
              <Calendar className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>Weekly Class Schedule</span>
            </div>
            <span className="font-mono text-slate-400 dark:text-slate-500">
              {activeStudent?.className}
            </span>
          </div>

          <div className="space-y-2 max-h-80 overflow-y-auto">
            {studentTimetable.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                No scheduled periods for this class.
              </div>
            ) : (
              studentTimetable.map(slot => (
                <div
                  key={slot.id}
                  className="p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-900 dark:text-slate-100">
                      {slot.subject}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {slot.day} • {slot.teacherName} •{' '}
                      <span className="font-mono">{slot.room}</span>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-md font-mono font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-100 dark:border-indigo-800/60 text-[10px]">
                    {slot.startTime} - {slot.endTime}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Consolidated Examination Results & Report Card */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-slate-800 text-xs">
            <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-slate-100">
              <FileSpreadsheet className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>Examination Results &amp; Report</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate?.('exams')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 transition-colors cursor-pointer"
            >
              <span>Show All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2.5 max-h-80 overflow-y-auto">
            {consolidatedResults.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                No examination results recorded yet.
              </div>
            ) : (
              consolidatedResults.map(res => (
                <div
                  key={res.examId}
                  onClick={() => setSelectedResultModal(res)}
                  className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/60 hover:bg-indigo-50/40 dark:hover:bg-slate-800 hover:border-indigo-200 transition-all flex items-center justify-between gap-3 text-xs cursor-pointer group"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 capitalize">
                        {res.displayTitle}
                      </span>
                      {res.isBundle ? (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 whitespace-nowrap">
                          📚 {res.booksCount} Books Bundle
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-sky-50 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800/70 whitespace-nowrap">
                          📘 {res.subjectBreakdown[0]?.compactSubject || 'Single Subject'}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {res.formattedDate} • {res.subtitleText}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="font-mono font-extrabold text-indigo-950 dark:text-indigo-300 text-sm">
                      {res.grandTotal}{' '}
                      <span className="text-slate-400 text-xs font-semibold">
                        / {res.maxTotal}
                      </span>
                    </div>
                    <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                      Grade: {res.overallGrade} ({res.percentage.toFixed(1)}%)
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Personal Fee Status & Payment Receipts (Strictly Scoped to Active Student) */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-slate-800 text-xs">
          <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-slate-100">
            <CreditCard className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>My Personal Fee Status &amp; Challans</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate?.('fees')}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 transition-colors cursor-pointer"
          >
            <span>View Receipts</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          {studentInvoices.length === 0 ? (
            <div className="p-4 text-center text-xs text-slate-400 col-span-2">
              No personal fee challans on file.
            </div>
          ) : (
            studentInvoices.map(inv => {
              const classStruct = classFeeStructures.find(cs => cs.className === inv.className);
              const metrics = getInvoicePeriodMetrics(inv, selectedFeeMonth, {
                autoLateFineEnabled,
                lateFineRate,
                classFeeStructure: classStruct,
                sessionStartYear,
                sessionStartMonth,
              });
              const cleanRef = formatCleanChallanReference(inv.id, inv.invoiceNumber);

              return (
                <div
                  key={inv.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                        {cleanRef}
                      </span>
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/60">
                        {metrics.periodLabel}
                      </span>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                        metrics.status === 'Paid'
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60'
                          : metrics.status === 'Overdue'
                            ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800/60'
                            : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800/60'
                      }`}
                    >
                      {metrics.status}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>
                      Student: <strong className="capitalize">{cleanStudentName}</strong>
                    </span>
                    <span>
                      Due Date:{' '}
                      <strong className="font-mono">{formatDisplayDate(metrics.dueDate)}</strong>
                    </span>
                  </div>
                  <div className="flex justify-between items-baseline pt-2 border-t border-slate-200 dark:border-slate-700">
                    <span className="text-slate-500 dark:text-slate-400">
                      Paid:{' '}
                      <strong className="text-emerald-700 dark:text-emerald-400 font-mono">
                        {formatPKR(metrics.paidAmount)}
                      </strong>
                    </span>
                    <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                      Pending:{' '}
                      <strong
                        className={
                          metrics.pendingAmount > 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }
                      >
                        {formatPKR(metrics.pendingAmount)}
                      </strong>
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* =====================================================================
          RESULT DETAILS POPUP MODAL (For Both All-Subjects & Single-Subject Exams)
         ===================================================================== */}
      {selectedResultModal && activeStudent && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Examination Result Details"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setSelectedResultModal(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-2xl overflow-hidden my-auto"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white capitalize">
                    {selectedResultModal.displayTitle}
                  </h3>
                  <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70">
                    {selectedResultModal.isBundle
                      ? `📚 ${selectedResultModal.booksCount} Books Bundle`
                      : `📘 Single Subject`}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Student: <strong className="capitalize text-slate-800 dark:text-slate-200">{cleanStudentName}</strong> ({activeStudent.rollId}) • {selectedResultModal.className} - Sec {selectedResultModal.section} • {selectedResultModal.formattedDate}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedResultModal(null)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-5 text-xs">
              {selectedResultModal.isBundle ? (
                <>
                  {/* All-Subjects Examination: Subject-by-Subject Marks Table */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-100/90 dark:bg-slate-800/90 border-b border-slate-200 dark:border-slate-700 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          <th className="py-2.5 px-4">Subject / Book</th>
                          <th className="py-2.5 px-3 text-center">Max Marks</th>
                          <th className="py-2.5 px-3 text-center">Marks Obtained</th>
                          <th className="py-2.5 px-3 text-center">Percentage</th>
                          <th className="py-2.5 px-4 text-right">Grade</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
                        {selectedResultModal.subjectBreakdown.map(sub => (
                          <tr key={sub.subject} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                            <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-slate-100">
                              {sub.compactSubject}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono text-slate-500">
                              {sub.maxMarks}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-900 dark:text-slate-100">
                              {sub.marksObtained} / {sub.maxMarks}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono text-slate-600 dark:text-slate-300">
                              {sub.percentage.toFixed(1)}%
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              <span
                                className={`inline-flex items-center justify-center min-w-[1.75rem] px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                                  sub.isPass
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-400 dark:border-emerald-800/60'
                                    : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-400 dark:border-rose-800/60'
                                }`}
                              >
                                {sub.grade}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>

                    {/* Grand Total Summary Row */}
                    <div className="bg-indigo-50/70 dark:bg-indigo-950/40 border-t border-indigo-100 dark:border-indigo-800/60 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <Trophy className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        <span className="font-bold text-indigo-950 dark:text-indigo-200">
                          Grand Total ({selectedResultModal.booksCount} Subjects)
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-sm font-extrabold font-mono text-indigo-950 dark:text-indigo-200">
                          {selectedResultModal.grandTotal}{' '}
                          <span className="text-slate-500 text-xs font-semibold">
                            / {selectedResultModal.maxTotal}
                          </span>
                        </span>
                        <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/60">
                          Overall Grade: {selectedResultModal.overallGrade} ({selectedResultModal.percentage.toFixed(1)}%)
                        </span>
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {/* Single-Subject Test Details */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        Subject &amp; Topic
                      </span>
                      <strong className="text-sm font-bold text-slate-900 dark:text-white block mt-1">
                        {selectedResultModal.subjectBreakdown[0]?.compactSubject}
                      </strong>
                      <span className="text-[11px] text-slate-500 block mt-0.5 capitalize">
                        {selectedResultModal.displayTitle}
                      </span>
                    </div>

                    <div className="p-4 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-800/60">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-300 block">
                        Score Obtained
                      </span>
                      <strong className="text-lg font-black font-mono text-indigo-950 dark:text-indigo-200 block mt-1">
                        {selectedResultModal.grandTotal} / {selectedResultModal.maxTotal}
                      </strong>
                      <span className="text-[11px] font-mono text-slate-500 block mt-0.5">
                        Passing: {selectedResultModal.passingTotal} pts
                      </span>
                    </div>

                    <div className="p-4 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/60">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 block">
                        Computed Grade
                      </span>
                      <strong className="text-lg font-black text-emerald-700 dark:text-emerald-300 block mt-1">
                        Grade {selectedResultModal.overallGrade} ({selectedResultModal.percentage.toFixed(1)}%)
                      </strong>
                      <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 block mt-0.5">
                        {selectedResultModal.isPass ? 'Passed' : 'Requires Retest'}
                      </span>
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                      Teacher / Faculty Remarks
                    </span>
                    <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      {selectedResultModal.remarks}
                    </p>
                  </div>
                </>
              )}

              {/* Modal Footer */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-400">
                  {currentInstitution.name} • Academic Examination Record
                </span>
                <div className="flex items-center gap-2">
                  {selectedResultModal.isBundle && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedResultModal(null);
                        onNavigate?.('exams');
                      }}
                      className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold flex items-center gap-1.5 cursor-pointer shadow-2xs transition-colors"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Print Official Report Card</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedResultModal(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
