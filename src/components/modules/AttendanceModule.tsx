import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useEMS } from '../../context/EMSContext';
import { useAuth } from '../../context/AuthContext';
import { AttendanceRecord, AttendanceStatus } from '../../types';
import {
  CheckCircle,
  Check,
  X,
  Clock,
  ShieldAlert,
  Download,
  Save,
  CheckCheck,
  UserX,
  Lock,
  Eye,
  UserCheck,
  ShieldCheck,
  Flame,
  Award,
  CalendarOff,
  AlertTriangle,
} from 'lucide-react';
import {
  calculateAttendanceStats,
  exportToCsv,
  formatHolidayDateRange,
  getLocalISODate,
  isDateCoveredByHoliday,
} from '../../utils/academicCalculations';

export const AttendanceModule: React.FC = () => {
  const {
    attendance,
    students,
    staff,
    classes,
    schoolHolidays,
    saveAttendanceRoster,
    currentInstitution,
    currentRole,
    addToast,
  } = useEMS();

  const { userProfile, setIsRulesModalOpen } = useAuth();

  // Scoped entities for the active institution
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

  // Controls
  const todayLocalIso = getLocalISODate();
  const [selectedDate, setSelectedDate] = useState(() => getLocalISODate());
  const activeDateHoliday = useMemo(
    () => isDateCoveredByHoliday(selectedDate, schoolHolidays),
    [selectedDate, schoolHolidays]
  );
  const [targetType, setTargetType] = useState<'Student' | 'Staff'>('Student');
  const [selectedClass, setSelectedClass] = useState(instClasses[0]?.name || '');
  const [instantLiveSave, setInstantLiveSave] = useState(true);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  // Keep selectedClass synced when institution classes load or change
  useEffect(() => {
    if (instClasses.length > 0 && !instClasses.some(c => c.name === selectedClass)) {
      setSelectedClass(instClasses[0].name);
    } else if (instClasses.length === 0) {
      setSelectedClass('');
    }
  }, [instClasses, selectedClass]);

  // Match logged-in user to their Staff record via verified identifiers (no bare displayName matching)
  const currentStaffMember = useMemo(() => {
    if (!userProfile) return undefined;
    const uid = userProfile.uid?.toLowerCase();
    const loginId = userProfile.loginId?.toLowerCase();
    const staffId = userProfile.staffId?.toLowerCase();
    const email = userProfile.email?.toLowerCase();

    return instStaff.find(st => {
      if (uid && st.id.toLowerCase() === uid) return true;
      if (staffId && st.staffId?.toLowerCase() === staffId) return true;
      if (loginId && st.loginId?.toLowerCase() === loginId) return true;
      if (email && st.email?.toLowerCase() === email) return true;
      return false;
    });
  }, [instStaff, userProfile]);

  // Selected Class object
  const selectedClassObj = useMemo(
    () => instClasses.find(c => c.name === selectedClass),
    [instClasses, selectedClass]
  );

  // Permission 1: Is the logged-in user an Institutional Admin or Super Admin?
  const isAdminAuthority = useMemo(() => {
    if (currentRole === 'institution_admin' || currentRole === 'super_admin') return true;
    if (userProfile?.role === 'institution_admin' || userProfile?.role === 'super_admin') return true;
    if (userProfile?.authorities?.includes('admin')) return true;
    if (currentStaffMember?.authorities?.includes('admin')) return true;
    if (currentStaffMember?.accountRole === 'institution_admin') return true;
    return false;
  }, [currentRole, userProfile, currentStaffMember]);

  // Permission 2: Is the logged-in user an assigned Section / Class In-Charge of the selected class?
  const isClassInChargeOfSelectedClass = useMemo(() => {
    if (!selectedClassObj) return false;

    const sections = selectedClassObj.sections || [];

    if (currentStaffMember) {
      if (sections.some(sec => sec.inChargeId && sec.inChargeId === currentStaffMember.id)) {
        return true;
      }
      if (selectedClassObj.classTeacherId && selectedClassObj.classTeacherId === currentStaffMember.id) {
        return true;
      }
      if (
        currentStaffMember.inChargeClassNames?.some(
          n => n === selectedClassObj.name || n.startsWith(`${selectedClassObj.name} (`)
        )
      ) {
        return true;
      }
    }

    if (userProfile?.uid) {
      if (sections.some(sec => sec.inChargeId && sec.inChargeId === userProfile.uid)) {
        return true;
      }
      if (selectedClassObj.classTeacherId && selectedClassObj.classTeacherId === userProfile.uid) {
        return true;
      }
    }

    return false;
  }, [selectedClassObj, currentStaffMember, userProfile]);

  // Can the current user manipulate the entire active roster (batch actions + full commit)?
  const canManipulateFullRoster = useMemo(() => {
    if (targetType === 'Student') {
      // Class In-Charge of this cohort OR Institutional Admin / Super Admin
      return isClassInChargeOfSelectedClass || isAdminAuthority;
    } else {
      // Only Admin and Institutional Admin can manipulate all Teacher & Staff attendance
      return isAdminAuthority;
    }
  }, [targetType, isClassInChargeOfSelectedClass, isAdminAuthority]);

  // Draft status map for current roster: id -> AttendanceStatus | 'Unmarked'
  const [rosterDraft, setRosterDraft] = useState<
    Record<string, { status: AttendanceStatus | 'Unmarked'; note: string }>
  >({});

  // Targets to view / mark
  const targetList = useMemo(() => {
    if (targetType === 'Student') {
      return instStudents
        .filter(s => s.className === selectedClass && s.enrollmentStatus === 'Active')
        .map(s => ({
          id: s.id,
          name: s.fullName,
          rollId: s.rollId,
          meta: s.className,
          roleBadge: 'Student',
        }));
    } else {
      return instStaff.map(st => ({
        id: st.id,
        name: st.fullName,
        rollId: st.staffId,
        meta: `${st.designation} • ${st.department}`,
        roleBadge: (st.authorities && st.authorities.length > 0
          ? st.authorities.map(a => a.toUpperCase()).join(' + ')
          : st.designation),
      }));
    }
  }, [targetType, selectedClass, instStudents, instStaff]);

  // Pre-indexed existing records for this date & target (O(1) lookup)
  const existingDayRecordsByTargetId = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    instAttendance.forEach(a => {
      if (a.date === selectedDate && a.targetType === targetType) {
        map.set(a.targetId, a);
      }
    });
    return map;
  }, [instAttendance, selectedDate, targetType]);

  // Pre-indexed historical attendance records per targetId (O(1) lookup)
  const historyByTargetId = useMemo(() => {
    const map = new Map<string, AttendanceRecord[]>();
    instAttendance.forEach(a => {
      const list = map.get(a.targetId);
      if (list) list.push(a);
      else map.set(a.targetId, [a]);
    });
    return map;
  }, [instAttendance]);

  const hasAlreadySaved = useMemo(() => {
    if (targetList.length === 0) return false;
    return targetList.some(item => existingDayRecordsByTargetId.has(item.id));
  }, [targetList, existingDayRecordsByTargetId]);

  // Current user's own staff attendance record for selected date
  const myTodayStaffRecord = useMemo(() => {
    if (!currentStaffMember) return undefined;
    return instAttendance.find(
      a => a.date === selectedDate && a.targetType === 'Staff' && a.targetId === currentStaffMember.id
    );
  }, [instAttendance, selectedDate, currentStaffMember]);

  // Whether non-admin staff self check-in is allowed on selectedDate
  const canSelfMarkToday = useMemo(() => {
    if (!currentStaffMember) return false;
    if (isAdminAuthority) return myTodayStaffRecord?.status !== 'Present';
    if (selectedDate !== todayLocalIso) return false;
    // Never overwrite an admin-recorded Absent / Late / Excused status
    if (myTodayStaffRecord && myTodayStaffRecord.status !== 'Present') return false;
    return myTodayStaffRecord?.status !== 'Present';
  }, [currentStaffMember, isAdminAuthority, selectedDate, todayLocalIso, myTodayStaffRecord]);

  // Track active roster context and dirty row IDs so single-row instantLiveSave never wipes other unsaved edits
  const activeRosterContextRef = useRef<string>('');
  const dirtyRowIdsRef = useRef<Set<string>>(new Set());

  // Sync draft from existing records; preserve unsaved edits on other rows within the same roster context
  useEffect(() => {
    const contextKey = `${currentInstitution.id}::${selectedDate}::${targetType}::${targetType === 'Student' ? selectedClass : 'STAFF'}`;
    const isContextSwitch = activeRosterContextRef.current !== contextKey;

    if (isContextSwitch) {
      activeRosterContextRef.current = contextKey;
      dirtyRowIdsRef.current.clear();
      const freshDraft: Record<string, { status: AttendanceStatus | 'Unmarked'; note: string }> = {};
      targetList.forEach(item => {
        const existing = existingDayRecordsByTargetId.get(item.id);
        if (existing) {
          freshDraft[item.id] = { status: existing.status, note: existing.note || '' };
        } else {
          freshDraft[item.id] = { status: 'Unmarked', note: '' };
        }
      });
      setRosterDraft(freshDraft);
      setHasUnsavedChanges(false);
      return;
    }

    setRosterDraft(prev => {
      const merged: Record<string, { status: AttendanceStatus | 'Unmarked'; note: string }> = {};
      targetList.forEach(item => {
        if (dirtyRowIdsRef.current.has(item.id) && prev[item.id]) {
          merged[item.id] = prev[item.id];
          return;
        }
        const existing = existingDayRecordsByTargetId.get(item.id);
        if (existing) {
          merged[item.id] = { status: existing.status, note: existing.note || '' };
        } else {
          merged[item.id] = { status: 'Unmarked', note: '' };
        }
      });
      return merged;
    });
    setHasUnsavedChanges(dirtyRowIdsRef.current.size > 0);
  }, [currentInstitution.id, selectedDate, targetType, selectedClass, targetList, existingDayRecordsByTargetId]);

  // Save marked rows in roster (for Class In-Charge / Admin on Student roster, or Admin on Staff roster)
  const commitRoster = (
    customDraft?: Record<string, { status: AttendanceStatus | 'Unmarked'; note: string }>
  ) => {
    if (!canManipulateFullRoster) {
      addToast({
        type: 'warning',
        title: 'Permission Restricted',
        message:
          targetType === 'Student'
            ? `Only the Class In-Charge (${selectedClassObj?.classTeacherName || 'Unassigned'}) or Campus Admin can manage student attendance for ${selectedClass}.`
            : 'Only Admin and Institutional Admin can manage all Teacher & Staff attendance.',
      });
      return;
    }

    const draftSource = customDraft || rosterDraft;
    const records = targetList
      .filter(item => {
        const entry = draftSource[item.id];
        return entry && entry.status !== 'Unmarked';
      })
      .map(item => ({
        institutionId: currentInstitution.id,
        targetType,
        targetId: item.id,
        targetName: item.name,
        classId: targetType === 'Student' ? selectedClassObj?.id : undefined,
        date: selectedDate,
        status: draftSource[item.id].status as AttendanceStatus,
        note: draftSource[item.id]?.note,
        recordedBy:
          userProfile?.displayName ||
          currentStaffMember?.fullName ||
          (targetType === 'Student' ? 'Class In-Charge' : 'Institutional Admin'),
      }));

    if (records.length === 0) {
      addToast({
        type: 'info',
        title: 'No Attendance Marked',
        message: 'Mark at least one individual or click "Mark All Present" before committing.',
      });
      return;
    }

    const result = saveAttendanceRoster(records);
    if (result.success) {
      dirtyRowIdsRef.current.clear();
      setHasUnsavedChanges(false);
    }
  };

  // Teacher / Staff Self-Mark Present handler (marks ONLY their own attendance for today if not already overridden)
  const handleSelfMarkPresent = (staffItem?: { id: string; name: string }) => {
    const targetStaff =
      staffItem ||
      (currentStaffMember ? { id: currentStaffMember.id, name: currentStaffMember.fullName } : undefined);
    if (!targetStaff) {
      addToast({
        type: 'warning',
        title: 'Profile Not Linked',
        message: 'Could not find a matching Faculty/Staff profile for your account.',
      });
      return;
    }

    if (!isAdminAuthority) {
      if (selectedDate !== todayLocalIso) {
        addToast({
          type: 'warning',
          title: 'Today Only',
          message: `Self check-in is only allowed for today (${todayLocalIso}). Contact Campus Admin for past/future dates.`,
        });
        return;
      }
      const existingOwn = instAttendance.find(
        a => a.date === selectedDate && a.targetType === 'Staff' && a.targetId === targetStaff.id
      );
      if (existingOwn && existingOwn.status !== 'Present') {
        addToast({
          type: 'warning',
          title: 'Status Locked by Admin',
          message: `Your attendance for ${selectedDate} is already recorded as ${existingOwn.status} and cannot be overwritten via self check-in.`,
        });
        return;
      }
    }

    const singleRecord = [
      {
        institutionId: currentInstitution.id,
        targetType: 'Staff' as const,
        targetId: targetStaff.id,
        targetName: targetStaff.name,
        date: selectedDate,
        status: 'Present' as AttendanceStatus,
        note: 'Self-marked Present',
        recordedBy: `${targetStaff.name} (Self Check-In)`,
      },
    ];

    const result = saveAttendanceRoster(singleRecord);
    if (result.success) {
      setRosterDraft(prev => ({
        ...prev,
        [targetStaff.id]: { status: 'Present', note: 'Self-marked Present' },
      }));
    }
  };

  // One-tap single status updater with strict RBAC enforcement
  const handleSetStatus = (id: string, status: AttendanceStatus) => {
    if (targetType === 'Student') {
      if (!isClassInChargeOfSelectedClass && !isAdminAuthority) {
        addToast({
          type: 'warning',
          title: 'Class In-Charge or Admin Required',
          message: `Only the assigned Class In-Charge (${selectedClassObj?.classTeacherName || 'Unassigned'}) or Campus Admin can mark attendance for ${selectedClass}.`,
        });
        return;
      }
      if (status === 'Absent' && activeDateHoliday) {
        addToast({
          type: 'warning',
          title:
            activeDateHoliday.kind === 'closure'
              ? 'Emergency Closure Absence Protection'
              : 'Official Holiday Absence Protection',
          message: `${selectedDate} falls under "${activeDateHoliday.title}". Students are automatically protected from being counted absent and this day is deducted from Total Working Days.`,
        });
        return;
      }
    } else {
      // TargetType === 'Staff'
      const isOwnRecord = currentStaffMember?.id === id;
      if (!isAdminAuthority) {
        // Teacher or Staff can ONLY mark their own attendance as Present for today if not already overridden
        if (isOwnRecord && status === 'Present') {
          const item = targetList.find(t => t.id === id);
          handleSelfMarkPresent(item ? { id: item.id, name: item.name } : undefined);
          return;
        }
        addToast({
          type: 'warning',
          title: 'Permission Restricted',
          message: isOwnRecord
            ? 'Teachers and Staff can only mark their own attendance as Present for today. Only Admin and Institutional Admin can mark other statuses.'
            : 'Only Admin and Institutional Admin can manage other Teachers and Staff attendance.',
        });
        return;
      }
    }

    const updatedDraft: Record<string, { status: AttendanceStatus | 'Unmarked'; note: string }> = {
      ...rosterDraft,
      [id]: { note: rosterDraft[id]?.note || '', status },
    };
    setRosterDraft(updatedDraft);

    if (instantLiveSave) {
      const targetItem = targetList.find(t => t.id === id);
      if (targetItem) {
        const saveRes = saveAttendanceRoster([
          {
            institutionId: currentInstitution.id,
            targetType,
            targetId: targetItem.id,
            targetName: targetItem.name,
            classId: targetType === 'Student' ? selectedClassObj?.id : undefined,
            date: selectedDate,
            status,
            note: updatedDraft[id]?.note,
            recordedBy:
              userProfile?.displayName ||
              currentStaffMember?.fullName ||
              (targetType === 'Student' ? 'Class In-Charge' : 'Institutional Admin'),
          },
        ]);
        if (saveRes.success) {
          dirtyRowIdsRef.current.delete(id);
        }
        setHasUnsavedChanges(dirtyRowIdsRef.current.size > 0);
      }
    } else {
      dirtyRowIdsRef.current.add(id);
      setHasUnsavedChanges(true);
    }
  };

  // Batch: Mark All Present
  const handleMarkAllPresent = () => {
    if (!canManipulateFullRoster) return;
    const next: Record<string, { status: AttendanceStatus | 'Unmarked'; note: string }> = {};
    targetList.forEach(t => {
      next[t.id] = { status: 'Present', note: rosterDraft[t.id]?.note || '' };
    });
    setRosterDraft(next);

    if (instantLiveSave) {
      commitRoster(next);
    } else {
      targetList.forEach(t => dirtyRowIdsRef.current.add(t.id));
      setHasUnsavedChanges(true);
    }
  };

  // Batch: Mark All Absent
  const handleMarkAllAbsent = () => {
    if (!canManipulateFullRoster) return;
    if (targetType === 'Student' && activeDateHoliday) {
      addToast({
        type: 'warning',
        title:
          activeDateHoliday.kind === 'closure'
            ? 'Emergency Closure Absence Protection'
            : 'Official Holiday Absence Protection',
        message: `${selectedDate} falls under "${activeDateHoliday.title}". Students cannot be marked absent on official holidays or school closures.`,
      });
      return;
    }
    const next: Record<string, { status: AttendanceStatus | 'Unmarked'; note: string }> = {};
    targetList.forEach(t => {
      next[t.id] = { status: 'Absent', note: rosterDraft[t.id]?.note || '' };
    });
    setRosterDraft(next);

    if (instantLiveSave) {
      commitRoster(next);
    } else {
      targetList.forEach(t => dirtyRowIdsRef.current.add(t.id));
      setHasUnsavedChanges(true);
    }
  };

  // Batch: Mark All Late
  const handleMarkAllLate = () => {
    if (!canManipulateFullRoster) return;
    const next: Record<string, { status: AttendanceStatus | 'Unmarked'; note: string }> = {};
    targetList.forEach(t => {
      next[t.id] = { status: 'Late', note: rosterDraft[t.id]?.note || '' };
    });
    setRosterDraft(next);

    if (instantLiveSave) {
      commitRoster(next);
    } else {
      targetList.forEach(t => dirtyRowIdsRef.current.add(t.id));
      setHasUnsavedChanges(true);
    }
  };

  // Export Attendance CSV (strictly filtered by active date, targetType, and active class cohort when Student)
  const handleExportCsv = () => {
    const activeTargetIds = new Set(targetList.map(t => t.id));
    const filteredRecords = instAttendance.filter(a => {
      if (a.date !== selectedDate || a.targetType !== targetType) return false;
      if (targetType === 'Student') {
        if (!selectedClass) return false;
        if (activeTargetIds.size === 0) {
          return Boolean(selectedClassObj?.id && a.classId === selectedClassObj.id);
        }
        return (
          activeTargetIds.has(a.targetId) ||
          Boolean(selectedClassObj?.id && a.classId === selectedClassObj.id)
        );
      }
      return true;
    });

    const headers = ['Date', 'Target Type', 'Target ID', 'Target Name', 'Status', 'Recorded By', 'Remarks'];
    const rows = filteredRecords.map(a => [
      a.date,
      a.targetType,
      a.targetId,
      a.targetName,
      a.status,
      a.recordedBy,
      a.note || '',
    ]);
    exportToCsv(`Attendance_${targetType}_${selectedDate}`, headers, rows);
  };

  // Calculate stats for current roster using standardized 0.5 Late weighting over marked rows
  const currentDraftStats = useMemo(() => {
    const values = Object.values(rosterDraft);
    const present = values.filter(v => v.status === 'Present').length;
    const absent = values.filter(v => v.status === 'Absent').length;
    const late = values.filter(v => v.status === 'Late').length;
    const excused = values.filter(v => v.status === 'Excused').length;
    const unmarked = values.filter(v => v.status === 'Unmarked').length;
    const markedCount = present + absent + late + excused;

    const pct =
      markedCount > 0
        ? Math.round(((present + late * 0.5 + excused) / markedCount) * 100)
        : 0;

    return { present, absent, late, excused, unmarked, markedCount, percentage: pct };
  }, [rosterDraft]);

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              Smart Attendance (Students & Staff)
            </h1>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60">
              Role-Enforced Roster
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Institutional Admin, Admin, Teacher & Staff can view all attendance. Class In-Charges manage their class; Teachers/Staff self-mark Present; Admins manage Faculty/Staff.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* View Updated Firestore Security Rules */}
          <button
            type="button"
            onClick={() => setIsRulesModalOpen(true)}
            className="p-2 sm:px-3 sm:py-2 rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-300 text-xs font-semibold transition-colors cursor-pointer min-h-[44px] flex items-center gap-1.5 shadow-xs"
            title="View & Copy Updated Firestore Security Rules"
          >
            <Flame className="w-4 h-4 text-amber-500" />
            <span>Firestore Rules</span>
          </button>

          {/* Export Report */}
          <button
            type="button"
            onClick={handleExportCsv}
            className="p-2 sm:px-3 sm:py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors cursor-pointer min-h-[44px] flex items-center gap-1.5 shadow-xs"
            title="Export Attendance History as CSV"
          >
            <Download className="w-4 h-4 text-slate-500 dark:text-slate-400" />
            <span className="hidden sm:inline">Export Report CSV</span>
          </button>
        </div>
      </div>

      {/* Smart Attendance Access & Authority Policy Banner */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                canManipulateFullRoster
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/60'
                  : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border-indigo-200 dark:border-indigo-800/60'
              }`}
            >
              {canManipulateFullRoster ? <ShieldCheck className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  {targetType === 'Student' ? (
                    isClassInChargeOfSelectedClass ? (
                      `Class In-Charge Edit Mode (${selectedClass})`
                    ) : isAdminAuthority ? (
                      `Campus Admin Edit Mode (${selectedClass || 'No Class Selected'})`
                    ) : (
                      `View-Only Student Roster (${selectedClass || 'No Class Selected'})`
                    )
                  ) : isAdminAuthority ? (
                    'Admin Edit Mode (All Faculty & Staff Attendance)'
                  ) : (
                    'Faculty & Staff Roster (Self Check-In Enabled)'
                  )}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                    canManipulateFullRoster
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60'
                      : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/60'
                  }`}
                >
                  {canManipulateFullRoster ? 'Full Management Permitted' : 'Read-Only / Self-Present Only'}
                </span>
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                {targetType === 'Student' ? (
                  selectedClassObj ? (
                    <>
                      Assigned Class In-Charge:{' '}
                      <strong className="text-slate-800 dark:text-slate-200">
                        {selectedClassObj.classTeacherName || 'Not Assigned Yet'}
                      </strong>
                      . The assigned Class In-Charge of <strong>{selectedClassObj.name}</strong> and Campus Admins can mark student attendance for this cohort.
                    </>
                  ) : (
                    'Create a class and assign a Class In-Charge in Classes & Sections to mark student attendance.'
                  )
                ) : isAdminAuthority ? (
                  'As Institutional Admin / Admin, you have full authority to mark or modify attendance for all Teachers and Staff members.'
                ) : (
                  'Teachers and Staff can check in as Present for today only (unless already marked by Admin); Campus Admins manage all staff statuses.'
                )}
              </p>
            </div>
          </div>

          {/* Quick Self-Attendance Card for Logged-in Teacher / Staff */}
          {currentStaffMember && (
            <div className="flex items-center gap-2.5 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 shrink-0">
              <div className="text-xs">
                <div className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-indigo-500" />
                  <span>My Attendance ({currentStaffMember.fullName})</span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Status on {selectedDate}:{' '}
                  {myTodayStaffRecord ? (
                    <strong className="text-emerald-600 dark:text-emerald-400 font-semibold">
                      {myTodayStaffRecord.status}
                    </strong>
                  ) : (
                    <span className="text-amber-600 dark:text-amber-400 font-semibold">Not Marked Yet</span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleSelfMarkPresent()}
                disabled={!canSelfMarkToday}
                className={`px-3 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 min-h-[38px] ${
                  myTodayStaffRecord?.status === 'Present'
                    ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 cursor-default'
                    : !canSelfMarkToday
                      ? 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-300 dark:border-slate-700 cursor-not-allowed'
                      : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs cursor-pointer'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
                <span>
                  {myTodayStaffRecord?.status === 'Present'
                    ? 'Marked Present'
                    : !isAdminAuthority && selectedDate !== todayLocalIso
                      ? 'Today Only'
                      : !isAdminAuthority && myTodayStaffRecord
                        ? `Locked (${myTodayStaffRecord.status})`
                        : 'Mark Myself Present'}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Controls Bar: Date, Target, Class, Instant Auto-Save & Commit */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          {/* Date Picker */}
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500 dark:text-slate-400 font-semibold">Date:</span>
            <input
              type="date"
              value={selectedDate}
              onChange={e => setSelectedDate(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-mono text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 min-h-[44px]"
            />
          </div>

          {/* Target: Student or Staff */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
            <button
              type="button"
              onClick={() => setTargetType('Student')}
              className={`px-3 py-1.5 rounded-md font-semibold transition-colors cursor-pointer min-h-[36px] ${
                targetType === 'Student'
                  ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Students
            </button>
            <button
              type="button"
              onClick={() => setTargetType('Staff')}
              className={`px-3 py-1.5 rounded-md font-semibold transition-colors cursor-pointer min-h-[36px] ${
                targetType === 'Staff'
                  ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Faculty / Staff
            </button>
          </div>

          {/* Class (if students) */}
          {targetType === 'Student' && (
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 dark:text-slate-400 font-semibold">Cohort:</span>
              <select
                value={selectedClass}
                onChange={e => setSelectedClass(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-medium min-h-[44px] cursor-pointer"
              >
                {instClasses.length === 0 ? (
                  <option value="">No classes created</option>
                ) : (
                  instClasses.map(c => (
                    <option key={c.id} value={c.name}>
                      {c.name} {c.classTeacherName ? `(In-Charge: ${c.classTeacherName})` : '(No In-Charge)'}
                    </option>
                  ))
                )}
              </select>
            </div>
          )}
        </div>

        {/* Live Auto-Save Toggle & Save Commit Button */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Instant Auto-Save Toggle */}
          <label
            className={`flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 select-none min-h-[44px] ${
              canManipulateFullRoster ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'
            }`}
          >
            <input
              type="checkbox"
              checked={instantLiveSave}
              disabled={!canManipulateFullRoster}
              onChange={e => setInstantLiveSave(e.target.checked)}
              className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500"
            />
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Instant Live Save
            </span>
          </label>

          {/* Commit Button */}
          <button
            type="button"
            disabled={!canManipulateFullRoster || targetList.length === 0}
            onClick={() => commitRoster()}
            className={`px-4 py-2 rounded-lg font-bold text-white transition-all min-h-[44px] flex items-center gap-1.5 shadow-sm ${
              !canManipulateFullRoster || targetList.length === 0
                ? 'bg-slate-400 dark:bg-slate-700 text-slate-200 dark:text-slate-400 cursor-not-allowed'
                : hasUnsavedChanges
                  ? 'bg-indigo-600 hover:bg-indigo-500 ring-2 ring-indigo-400 animate-pulse cursor-pointer'
                  : 'bg-emerald-600 hover:bg-emerald-500 cursor-pointer'
            }`}
          >
            {canManipulateFullRoster ? <Save className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            <span>
              {!canManipulateFullRoster
                ? 'View-Only Roster'
                : hasUnsavedChanges
                  ? 'Save Uncommitted Edits'
                  : 'Commit Roster'}
            </span>
          </button>
        </div>
      </div>

      {/* Official Holiday / Emergency Closure Protection Banner */}
      {activeDateHoliday && (
        <div
          className={`rounded-xl border px-4 py-3.5 flex items-start gap-3 ${
            activeDateHoliday.kind === 'closure'
              ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/70 text-amber-950 dark:text-amber-200'
              : 'bg-violet-50/70 dark:bg-violet-950/30 border-violet-200 dark:border-violet-800/70 text-violet-950 dark:text-violet-200'
          }`}
        >
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
              activeDateHoliday.kind === 'closure'
                ? 'bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300'
                : 'bg-violet-100 dark:bg-violet-900/60 text-violet-700 dark:text-violet-300'
            }`}
          >
            {activeDateHoliday.kind === 'closure' ? (
              <AlertTriangle className="w-4 h-4" />
            ) : (
              <CalendarOff className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0 space-y-0.5 text-xs">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="font-bold">
                {activeDateHoliday.kind === 'closure' ? 'Emergency Closure Active:' : 'Official Holiday Active:'}{' '}
                {activeDateHoliday.title}
              </span>
              <span className="text-[11px] font-semibold opacity-80">
                {activeDateHoliday.category} · {formatHolidayDateRange(activeDateHoliday.startDate, activeDateHoliday.endDate)}
              </span>
            </div>
            <p className="text-[11px] opacity-85 leading-relaxed">
              Students are automatically protected from being counted absent on this date, and it is omitted from Total Working Days across attendance reports.
              {activeDateHoliday.notes ? ` Details: ${activeDateHoliday.notes}` : ''}
            </p>
          </div>
        </div>
      )}

      {/* Batch Fast-Mark Buttons & Status Notice */}
      <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-slate-700 dark:text-slate-300">One-Tap Quick Actions:</span>
          <button
            type="button"
            disabled={!canManipulateFullRoster || targetList.length === 0}
            onClick={handleMarkAllPresent}
            className={`px-3 py-1.5 rounded-lg font-bold border flex items-center gap-1 transition-colors ${
              canManipulateFullRoster && targetList.length > 0
                ? 'bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-950/80 dark:hover:bg-emerald-900 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700 cursor-pointer'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-700 cursor-not-allowed'
            }`}
          >
            <CheckCheck className="w-3.5 h-3.5" />
            <span>Mark All Present</span>
          </button>
          <button
            type="button"
            disabled={!canManipulateFullRoster || targetList.length === 0}
            onClick={handleMarkAllAbsent}
            className={`px-3 py-1.5 rounded-lg font-bold border flex items-center gap-1 transition-colors ${
              canManipulateFullRoster && targetList.length > 0
                ? 'bg-rose-100 hover:bg-rose-200 dark:bg-rose-950/80 dark:hover:bg-rose-900 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-700 cursor-pointer'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-700 cursor-not-allowed'
            }`}
          >
            <UserX className="w-3.5 h-3.5" />
            <span>Mark All Absent</span>
          </button>
          <button
            type="button"
            disabled={!canManipulateFullRoster || targetList.length === 0}
            onClick={handleMarkAllLate}
            className={`px-3 py-1.5 rounded-lg font-bold border flex items-center gap-1 transition-colors ${
              canManipulateFullRoster && targetList.length > 0
                ? 'bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/80 dark:hover:bg-amber-900 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700 cursor-pointer'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-700 cursor-not-allowed'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Mark All Late</span>
          </button>
        </div>

        <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 text-[11px]">
          {!canManipulateFullRoster ? (
            <span className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-semibold">
              <Lock className="w-3.5 h-3.5" />
              <span>
                {targetType === 'Student'
                  ? `Only Class In-Charge (${selectedClassObj?.classTeacherName || 'Unassigned'}) can edit ${selectedClass} attendance.`
                  : 'Only Admin & Institutional Admin can manipulate all staff. Teachers/Staff can mark themselves Present.'}
              </span>
            </span>
          ) : hasAlreadySaved ? (
            <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-semibold">
              <CheckCircle className="w-3.5 h-3.5" />
              <span>Records saved for this date. Tapping any button updates attendance immediately.</span>
            </span>
          ) : (
            <span>New session. Tap buttons to mark roll-call.</span>
          )}
        </div>
      </div>

      {/* Daily Summary Statistics Chips */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs flex items-center justify-between">
          <div>
            <div className="text-[10px] uppercase font-bold text-slate-400 dark:text-slate-500">Roster Attendance Rate</div>
            <div className="text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400">
              {currentDraftStats.markedCount > 0 ? `${currentDraftStats.percentage}%` : 'Unmarked'}
            </div>
            {currentDraftStats.unmarked > 0 && (
              <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
                {currentDraftStats.unmarked} unmarked
              </div>
            )}
          </div>
          <span className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-center font-bold text-xs">
            %
          </span>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs flex items-center justify-between">
          <div>
            <div className="text-[10px] uppercase font-bold text-slate-400 dark:text-slate-500">Present Count</div>
            <div className="text-xl font-bold font-mono text-slate-800 dark:text-slate-100">{currentDraftStats.present}</div>
          </div>
          <Check className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs flex items-center justify-between">
          <div>
            <div className="text-[10px] uppercase font-bold text-slate-400 dark:text-slate-500">Absent Count</div>
            <div className="text-xl font-bold font-mono text-rose-600 dark:text-rose-400">{currentDraftStats.absent}</div>
          </div>
          <X className="w-5 h-5 text-rose-600 dark:text-rose-400" />
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs flex items-center justify-between">
          <div>
            <div className="text-[10px] uppercase font-bold text-slate-400 dark:text-slate-500">Late / Excused</div>
            <div className="text-xl font-bold font-mono text-amber-600 dark:text-amber-400">
              {currentDraftStats.late + currentDraftStats.excused}
            </div>
          </div>
          <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400" />
        </div>
      </div>

      {/* Roster Marking Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Active Roll-Call Roster: {targetType === 'Student' ? (selectedClass || 'No Class Selected') : 'Faculty & Staff'}
              </h2>
              {targetType === 'Student' && selectedClassObj?.classTeacherName && (
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 flex items-center gap-1">
                  <Award className="w-3 h-3" />
                  <span>In-Charge: {selectedClassObj.classTeacherName}</span>
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {targetType === 'Student'
                ? canManipulateFullRoster
                  ? 'You have authority to mark or update student attendance for this cohort.'
                  : 'View-only mode: Only the assigned Class In-Charge or Campus Admin can mark student attendance.'
                : isAdminAuthority
                  ? 'Admin authority active: Tap any status button to manage Teacher and Staff attendance.'
                  : 'View-only for other staff: You can view statuses and check yourself in as Present for today.'}
            </p>
          </div>
          <span className="text-xs font-mono text-slate-400 dark:text-slate-500">{targetList.length} Individuals</span>
        </div>

        {targetList.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-400 dark:text-slate-500">
            {targetType === 'Student'
              ? `No active students enrolled in ${selectedClass || 'this class'} yet.`
              : 'No Faculty or Staff members registered in this institution yet.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {targetList.map((item, idx) => {
              const savedRecord = existingDayRecordsByTargetId.get(item.id);
              const currentStatus = rosterDraft[item.id]?.status || 'Unmarked';
              const historyRecords = historyByTargetId.get(item.id) || [];
              const stats = calculateAttendanceStats(historyRecords, undefined, schoolHolidays);
              const isOwnStaffRow = targetType === 'Staff' && currentStaffMember?.id === item.id;

              return (
                <div
                  key={item.id}
                  className={`p-3.5 sm:px-6 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                    isOwnStaffRow
                      ? 'bg-indigo-50/40 dark:bg-indigo-950/20 hover:bg-indigo-50/70 dark:hover:bg-indigo-950/30'
                      : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/60'
                  }`}
                >
                  {/* Person details */}
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-slate-400 dark:text-slate-500 text-[11px] w-6">{idx + 1}.</span>
                    <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold flex items-center justify-center shrink-0">
                      {item.name.charAt(0)}
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-slate-900 dark:text-slate-100 text-sm">{item.name}</span>
                        <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">({item.rollId})</span>
                        {isOwnStaffRow && (
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-700">
                            You (Self Check-In Allowed)
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            savedRecord
                              ? savedRecord.status === 'Present'
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60'
                                : savedRecord.status === 'Absent'
                                  ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/60'
                                  : savedRecord.status === 'Late'
                                    ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60'
                                    : 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800/60'
                              : currentStatus !== 'Unmarked'
                                ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/60'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {savedRecord
                            ? `Recorded: ${savedRecord.status}`
                            : currentStatus !== 'Unmarked'
                              ? `Draft: ${currentStatus}`
                              : 'Unmarked'}
                        </span>
                        {stats.isChronicAbsentee && (
                          <span
                            className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-rose-100 dark:bg-rose-950/80 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-700 flex items-center gap-1"
                            title="Chronic Absentee Warning: 3+ unexcused absences"
                          >
                            <ShieldAlert className="w-3 h-3" />
                            <span>Chronic Absence</span>
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2 flex-wrap">
                        <span>{item.meta}</span>
                        <span>•</span>
                        <span>
                          Historical Attendance: <strong className="text-slate-700 dark:text-slate-300 font-mono">{stats.percentage}%</strong> ({stats.absent} absences)
                        </span>
                        {savedRecord?.recordedBy && (
                          <>
                            <span>•</span>
                            <span>Marked by: <strong className="text-slate-700 dark:text-slate-300">{savedRecord.recordedBy}</strong></span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Direct Status Buttons (Governed by Smart Attendance Role Rules) */}
                  <div className="flex items-center gap-1.5 self-end sm:self-auto">
                    {(['Present', 'Absent', 'Late', 'Excused'] as AttendanceStatus[]).map(statusOpt => {
                      const isSelected = currentStatus === statusOpt;

                      // Determine whether this specific button is interactive for the current user
                      const isButtonAllowed =
                        targetType === 'Student'
                          ? isClassInChargeOfSelectedClass || isAdminAuthority
                          : isAdminAuthority ||
                            (isOwnStaffRow &&
                              statusOpt === 'Present' &&
                              selectedDate === todayLocalIso &&
                              (!savedRecord || savedRecord.status === 'Present'));

                      const activeColors = {
                        Present: 'bg-emerald-600 text-white shadow-sm font-bold ring-2 ring-emerald-400',
                        Absent: 'bg-rose-600 text-white shadow-sm font-bold ring-2 ring-rose-400',
                        Late: 'bg-amber-500 text-white shadow-sm font-bold ring-2 ring-amber-400',
                        Excused: 'bg-sky-600 text-white shadow-sm font-bold ring-2 ring-sky-400',
                      };

                      const inactiveColors = {
                        Present: 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 border-slate-200 dark:border-slate-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/50',
                        Absent: 'bg-white dark:bg-slate-800 text-rose-700 dark:text-rose-400 border-slate-200 dark:border-slate-700 hover:bg-rose-50 dark:hover:bg-rose-950/50',
                        Late: 'bg-white dark:bg-slate-800 text-amber-700 dark:text-amber-400 border-slate-200 dark:border-slate-700 hover:bg-amber-50 dark:hover:bg-amber-950/50',
                        Excused: 'bg-white dark:bg-slate-800 text-sky-700 dark:text-sky-400 border-slate-200 dark:border-slate-700 hover:bg-sky-50 dark:hover:bg-sky-950/50',
                      };

                      return (
                        <button
                          key={statusOpt}
                          type="button"
                          disabled={!isButtonAllowed}
                          onClick={() => handleSetStatus(item.id, statusOpt)}
                          className={`px-3 py-1.5 rounded-lg border text-xs transition-all min-h-[40px] min-w-[64px] font-medium ${
                            isSelected ? activeColors[statusOpt] : inactiveColors[statusOpt]
                          } ${
                            isButtonAllowed
                              ? 'cursor-pointer'
                              : isSelected
                                ? 'opacity-90 cursor-not-allowed'
                                : 'opacity-45 cursor-not-allowed'
                          }`}
                          title={
                            isButtonAllowed
                              ? `Mark ${item.name} as ${statusOpt}`
                              : targetType === 'Student'
                                ? `View Only: Only Class In-Charge (${selectedClassObj?.classTeacherName || 'Unassigned'}) or Campus Admin can mark attendance for ${selectedClass}`
                                : isOwnStaffRow
                                  ? 'Teachers & Staff can only check in as Present for today (unless locked by Admin)'
                                  : 'View Only: Only Admin & Institutional Admin can manage Faculty/Staff attendance'
                          }
                        >
                          {statusOpt}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
