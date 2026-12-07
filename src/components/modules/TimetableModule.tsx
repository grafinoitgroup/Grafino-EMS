import React, { useState, useMemo, useEffect } from 'react';
import { useEMS } from '../../context/EMSContext';
import { useAuth } from '../../context/AuthContext';
import { TimetableSlot } from '../../types';
import {
  CalendarDays,
  Plus,
  Trash2,
  AlertTriangle,
  User,
  GraduationCap,
  X,
} from 'lucide-react';
import { detectTimetableConflicts, resolveLoggedInStudent } from '../../utils/academicCalculations';

export const TimetableModule: React.FC = () => {
  const {
    timetable,
    classes,
    staff,
    students,
    addTimetableSlot,
    deleteTimetableSlot,
    currentRole,
    currentInstitution,
  } = useEMS();
  const { userProfile } = useAuth();

  const isReadOnlyViewer = currentRole === 'student' || currentRole === 'parent';

  const currentStaffMember = useMemo(() => {
    if (!userProfile) return undefined;
    const uid = userProfile.uid?.toLowerCase();
    const loginId = userProfile.loginId?.toLowerCase();
    const staffId = userProfile.staffId?.toLowerCase();
    const email = userProfile.email?.toLowerCase();
    return staff.find(st => {
      if (uid && st.id.toLowerCase() === uid) return true;
      if (staffId && st.staffId?.toLowerCase() === staffId) return true;
      if (loginId && st.loginId?.toLowerCase() === loginId) return true;
      if (email && st.email?.toLowerCase() === email) return true;
      return false;
    });
  }, [staff, userProfile]);

  const isAdminAuthority = useMemo(() => {
    if (currentRole === 'institution_admin' || currentRole === 'super_admin') return true;
    if (userProfile?.role === 'institution_admin' || userProfile?.role === 'super_admin') return true;
    if (userProfile?.authorities?.includes('admin')) return true;
    if (currentStaffMember?.authorities?.includes('admin')) return true;
    if (currentStaffMember?.accountRole === 'institution_admin') return true;
    return false;
  }, [currentRole, userProfile, currentStaffMember]);

  const inChargeScope = useMemo(() => {
    const ids = new Set<string>();
    const names = new Set<string>();
    classes.forEach(cls => {
      const sections = cls.sections || [];
      const matchesStaff =
        Boolean(currentStaffMember) &&
        (cls.classTeacherId === currentStaffMember?.id ||
          sections.some(sec => sec.inChargeId === currentStaffMember?.id) ||
          Boolean(
            currentStaffMember?.inChargeClassNames?.some(
              n => n === cls.name || n.startsWith(`${cls.name} (`)
            )
          ));
      const matchesUid =
        Boolean(userProfile?.uid) &&
        (cls.classTeacherId === userProfile?.uid ||
          sections.some(sec => sec.inChargeId === userProfile?.uid));
      if (matchesStaff || matchesUid) {
        ids.add(cls.id);
        names.add(cls.name.trim().toLowerCase());
      }
    });
    return { ids, names };
  }, [classes, currentStaffMember, userProfile?.uid]);

  // Campus admins edit all slots; teachers edit only their own teaching/in-charge slots; registrars without admin authority are read-only
  const canEditTimetable =
    !isReadOnlyViewer &&
    (isAdminAuthority ||
      (currentRole === 'teacher' && (Boolean(currentStaffMember) || inChargeScope.ids.size > 0)));

  const canMutateSlot = (slot: Pick<TimetableSlot, 'classId' | 'className' | 'teacherId'>) => {
    if (isReadOnlyViewer) return false;
    if (isAdminAuthority) return true;
    if (currentRole === 'teacher') {
      if (currentStaffMember && slot.teacherId === currentStaffMember.id) return true;
      if (slot.classId && inChargeScope.ids.has(slot.classId)) return true;
      if (slot.className && inChargeScope.names.has(slot.className.trim().toLowerCase())) return true;
    }
    return false;
  };

  // Mode: 'class' | 'teacher' | 'student'
  const [targetView, setTargetView] = useState<'class' | 'teacher' | 'student'>(
    currentRole === 'student' ? 'student' : 'class'
  );

  const teachingStaff = useMemo(
    () => staff.filter(s => s.roleType === 'Teaching'),
    [staff]
  );

  // Filter selections
  const [selectedClassId, setSelectedClassId] = useState<string>(classes[0]?.id || '');
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>(teachingStaff[0]?.id || staff[0]?.id || '');
  const [selectedStudentId, setSelectedStudentId] = useState<string>(students[0]?.id || '');

  // Mobile Day Tab
  const [mobileDay, setMobileDay] = useState<TimetableSlot['day']>('Monday');

  // Add Slot Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [formDay, setFormDay] = useState<TimetableSlot['day']>('Monday');
  const [formStartTime, setFormStartTime] = useState('08:30');
  const [formEndTime, setFormEndTime] = useState('09:30');
  const [formClassId, setFormClassId] = useState(classes[0]?.id || '');
  const [formSubject, setFormSubject] = useState('Mathematics');
  const [formTeacherId, setFormTeacherId] = useState(teachingStaff[0]?.id || staff[0]?.id || '');
  const [formRoom, setFormRoom] = useState('Building B - Room 201');

  // Conflict warning state in modal
  const [conflictWarning, setConflictWarning] = useState<string | null>(null);

  // Keep selections synced when active institution or lists change
  useEffect(() => {
    if (classes.length > 0 && !classes.some(c => c.id === selectedClassId)) {
      setSelectedClassId(classes[0].id);
    }
    if (classes.length > 0 && !classes.some(c => c.id === formClassId)) {
      setFormClassId(classes[0].id);
    }
  }, [classes, selectedClassId, formClassId]);

  useEffect(() => {
    const pool = teachingStaff.length > 0 ? teachingStaff : staff;
    if (pool.length > 0 && !pool.some(t => t.id === selectedTeacherId)) {
      setSelectedTeacherId(pool[0].id);
    }
    if (pool.length > 0 && !pool.some(t => t.id === formTeacherId)) {
      setFormTeacherId(pool[0].id);
    }
  }, [teachingStaff, staff, selectedTeacherId, formTeacherId]);

  useEffect(() => {
    if (students.length > 0 && !students.some(s => s.id === selectedStudentId)) {
      setSelectedStudentId(students[0].id);
    }
  }, [students, selectedStudentId]);

  // Close modal on Escape key
  useEffect(() => {
    if (!modalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [modalOpen]);

  const days: TimetableSlot['day'][] = [
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
  ];

  const defaultTimeSlots = useMemo(
    () => [
      { start: '08:30', end: '09:30' },
      { start: '09:45', end: '10:45' },
      { start: '11:00', end: '12:00' },
      { start: '13:00', end: '14:00' },
      { start: '14:15', end: '15:15' },
    ],
    []
  );

  // Linked student(s) for read-only student / parent roles (fail-closed)
  const linkedStudents = useMemo(() => {
    if (!isReadOnlyViewer) return students;
    if (!userProfile) return [];
    if (currentRole === 'parent') {
      if (userProfile.linkedStudentIds && userProfile.linkedStudentIds.length > 0) {
        const linkedSet = new Set(userProfile.linkedStudentIds);
        return students.filter(s => linkedSet.has(s.id) || linkedSet.has(s.rollId));
      }
      const userEmail = (userProfile.email || '').trim().toLowerCase();
      if (userEmail) {
        return students.filter(
          s => (s.guardian?.email || '').trim().toLowerCase() === userEmail
        );
      }
      return [];
    }
    const matched = resolveLoggedInStudent(students, userProfile);
    return matched ? [matched] : [];
  }, [isReadOnlyViewer, currentRole, students, userProfile]);

  const [selectedChildId, setSelectedChildId] = useState<string>('');

  useEffect(() => {
    if (!isReadOnlyViewer) return;
    if (linkedStudents.length > 0 && !linkedStudents.some(s => s.id === selectedChildId)) {
      setSelectedChildId(linkedStudents[0].id);
    } else if (linkedStudents.length === 0 && selectedChildId !== '') {
      setSelectedChildId('');
    }
  }, [isReadOnlyViewer, linkedStudents, selectedChildId]);

  const activeViewerStudent = useMemo(() => {
    if (!isReadOnlyViewer) return null;
    return linkedStudents.find(s => s.id === selectedChildId) || linkedStudents[0] || null;
  }, [isReadOnlyViewer, linkedStudents, selectedChildId]);

  // Selected student object (for staff viewing student mode)
  const selectedStudentObj = useMemo(
    () => students.find(stud => stud.id === selectedStudentId) || null,
    [students, selectedStudentId]
  );

  // Normalize class & section labels so "Class 8" + "Section A" matches "Class 8", "Class 8 - Sec A", or "Class 8 (Section A)"
  const matchesStudentTimetableSlot = (
    slot: TimetableSlot,
    stu: { classId?: string; className?: string; section?: string } | null
  ) => {
    if (!stu?.className) return false;
    const normalizeBase = (raw: string) =>
      raw
        .toLowerCase()
        .replace(/\s*[-–(]\s*(?:sec(?:tion)?\.?\s*)?[a-z0-9]+\s*\)?\s*$/i, '')
        .trim();
    const extractSection = (raw: string) => {
      const m = raw.match(/(?:[-–(]\s*(?:sec(?:tion)?\.?\s*)?([a-z0-9]+)\s*\)?)$/i);
      return m ? m[1].trim().toLowerCase() : '';
    };
    const normalizeSec = (raw?: string) =>
      (raw || '').replace(/^section\s+/i, '').replace(/^sec\.?\s+/i, '').trim().toLowerCase();

    const slotRaw = (slot.className || '').trim().toLowerCase();
    const stuRaw = stu.className.trim().toLowerCase();
    const stuSec = normalizeSec(stu.section) || extractSection(stuRaw);
    const slotSec = extractSection(slotRaw);

    if (slot.classId && stu.classId && slot.classId === stu.classId) {
      if (!slotSec || !stuSec) return true;
      return slotSec === stuSec;
    }

    if (slotRaw === stuRaw) return true;

    const slotBase = normalizeBase(slotRaw);
    const stuBase = normalizeBase(stuRaw);
    if (!slotBase || slotBase !== stuBase) return false;

    if (slotSec && stuSec) return slotSec === stuSec;
    return true;
  };

  // Filtered timetable slots based on active view (strictly locked for student/parent)
  const activeSlots = useMemo(() => {
    if (isReadOnlyViewer) {
      if (!activeViewerStudent?.className) return [];
      return timetable.filter(s => matchesStudentTimetableSlot(s, activeViewerStudent));
    }
    if (targetView === 'class') {
      const cls = classes.find(c => c.id === selectedClassId);
      if (!cls) return [];
      return timetable.filter(
        s => s.classId === cls.id || s.className.trim().toLowerCase() === cls.name.trim().toLowerCase()
      );
    }
    if (targetView === 'teacher') {
      return timetable.filter(s => s.teacherId === selectedTeacherId);
    }
    if (targetView === 'student') {
      return timetable.filter(s => matchesStudentTimetableSlot(s, selectedStudentObj));
    }
    return timetable;
  }, [
    isReadOnlyViewer,
    activeViewerStudent,
    timetable,
    targetView,
    selectedClassId,
    selectedTeacherId,
    selectedStudentObj,
    classes,
  ]);

  // Dynamically merge standard bell slots with any custom scheduled start/end times
  const displayTimeSlots = useMemo(() => {
    const slotMap = new Map<string, { start: string; end: string }>();
    defaultTimeSlots.forEach(s => {
      slotMap.set(`${s.start}-${s.end}`, s);
    });
    activeSlots.forEach(s => {
      if (s.startTime && s.endTime) {
        slotMap.set(`${s.startTime}-${s.endTime}`, { start: s.startTime, end: s.endTime });
      }
    });
    return Array.from(slotMap.values()).sort((a, b) => {
      const cmp = a.start.localeCompare(b.start);
      return cmp !== 0 ? cmp : a.end.localeCompare(b.end);
    });
  }, [defaultTimeSlots, activeSlots]);

  // Automatically check conflict whenever modal inputs change
  useEffect(() => {
    if (!modalOpen) {
      setConflictWarning(null);
      return;
    }
    const res = detectTimetableConflicts(timetable, {
      institutionId: currentInstitution.id,
      day: formDay,
      startTime: formStartTime,
      endTime: formEndTime,
      classId: formClassId,
      className: classes.find(c => c.id === formClassId)?.name || '',
      subject: formSubject,
      teacherId: formTeacherId,
      teacherName: staff.find(s => s.id === formTeacherId)?.fullName || '',
      room: formRoom,
    });
    if (res.hasConflict) {
      setConflictWarning(res.reason || 'Conflict detected.');
    } else {
      setConflictWarning(null);
    }
  }, [modalOpen, formDay, formStartTime, formEndTime, formClassId, formTeacherId, formRoom, formSubject, timetable, currentInstitution.id, classes, staff]);

  const handleCreateSlot = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditTimetable) {
      setConflictWarning('You do not have permission to schedule timetable slots.');
      return;
    }
    const targetCls = classes.find(c => c.id === formClassId);
    const availableTeachers = teachingStaff.length > 0 ? teachingStaff : staff;
    const targetTeacher = availableTeachers.find(st => st.id === formTeacherId);

    if (!targetCls) {
      setConflictWarning('Please create and select a valid Class Cohort before scheduling a period.');
      return;
    }
    if (!targetTeacher) {
      setConflictWarning('Please add and select a valid Faculty Instructor before scheduling a period.');
      return;
    }

    const slotPayload = {
      institutionId: currentInstitution.id,
      day: formDay,
      startTime: formStartTime,
      endTime: formEndTime,
      classId: targetCls.id,
      className: targetCls.name,
      subject: formSubject.trim(),
      teacherId: targetTeacher.id,
      teacherName: targetTeacher.fullName,
      room: formRoom.trim(),
    };

    if (!canMutateSlot(slotPayload)) {
      setConflictWarning(
        'Teachers may only schedule periods for themselves or for classes where they are assigned Class In-Charge.'
      );
      return;
    }

    const conflict = detectTimetableConflicts(timetable, slotPayload);
    if (conflict.hasConflict) {
      setConflictWarning(conflict.reason || 'Conflict detected.');
      return;
    }

    const res = addTimetableSlot(slotPayload);
    if (res.success) {
      setModalOpen(false);
      setConflictWarning(null);
    } else {
      setConflictWarning(res.error || 'Failed to save timetable slot.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              Timetable & Conflict-Aware Scheduling
            </h1>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/60">
              Collision Guard Active
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Automated conflict validation prevents double-booking classrooms or faculty members across time slots.
          </p>
        </div>

        {canEditTimetable ? (
          <button
            type="button"
            onClick={() => {
              setConflictWarning(null);
              setModalOpen(true);
            }}
            className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer min-h-[44px] flex items-center gap-1.5 self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Schedule New Period</span>
          </button>
        ) : (
          <span className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-semibold">
            View-Only Schedule
          </span>
        )}
      </div>

      {/* Target View Switcher & Entity Filter */}
      {isReadOnlyViewer ? (
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <CalendarDays className="w-4 h-4" />
            </div>
            <div>
              <div className="font-bold text-slate-900 dark:text-slate-100">
                {activeViewerStudent
                  ? `${activeViewerStudent.fullName} (${activeViewerStudent.className})`
                  : 'No Linked Student Schedule'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {activeViewerStudent
                  ? `Showing class schedule strictly for Roll ID ${activeViewerStudent.rollId}`
                  : 'Contact your campus registrar to link your student record.'}
              </div>
            </div>
          </div>

          {currentRole === 'parent' && linkedStudents.length > 1 && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400 font-medium">Child:</span>
              <select
                value={selectedChildId}
                onChange={e => setSelectedChildId(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-semibold min-h-[44px] cursor-pointer"
              >
                {linkedStudents.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.fullName} ({s.className})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
          {/* View Mode Buttons */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-lg text-xs self-start">
            <button
              type="button"
              onClick={() => setTargetView('class')}
              className={`px-3 py-1.5 rounded-md font-semibold transition-colors cursor-pointer min-h-[36px] flex items-center gap-1.5 ${
                targetView === 'class'
                  ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5" />
              <span>Class Timetable</span>
            </button>
            <button
              type="button"
              onClick={() => setTargetView('teacher')}
              className={`px-3 py-1.5 rounded-md font-semibold transition-colors cursor-pointer min-h-[36px] flex items-center gap-1.5 ${
                targetView === 'teacher'
                  ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span>Teacher Timetable</span>
            </button>
            <button
              type="button"
              onClick={() => setTargetView('student')}
              className={`px-3 py-1.5 rounded-md font-semibold transition-colors cursor-pointer min-h-[36px] flex items-center gap-1.5 ${
                targetView === 'student'
                  ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5" />
              <span>Student Timetable</span>
            </button>
          </div>

          {/* Dynamic Selector based on active view */}
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400 font-medium">Viewing for:</span>
            {targetView === 'class' && (
              <select
                value={selectedClassId}
                onChange={e => setSelectedClassId(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-semibold min-h-[44px] cursor-pointer"
              >
                {classes.map(c => (
                  <option key={c.id} value={c.id}>{c.name} ({c.program})</option>
                ))}
              </select>
            )}

            {targetView === 'teacher' && (
              <select
                value={selectedTeacherId}
                onChange={e => setSelectedTeacherId(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-semibold min-h-[44px] cursor-pointer"
              >
                {staff.filter(s => s.roleType === 'Teaching').map(t => (
                  <option key={t.id} value={t.id}>{t.fullName} ({t.assignedSubjects.join(', ')})</option>
                ))}
              </select>
            )}

            {targetView === 'student' && (
              <select
                value={selectedStudentId}
                onChange={e => setSelectedStudentId(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-semibold min-h-[44px] cursor-pointer"
              >
                {students.map(s => (
                  <option key={s.id} value={s.id}>{s.fullName} - {s.className}</option>
                ))}
              </select>
            )}
          </div>
        </div>
      )}

      {/* DESKTOP WEEKLY GRID VIEW (Hidden on Mobile) */}
      <div className="hidden md:block bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-x-auto">
        <div className="min-w-[780px]">
          <div className="grid grid-cols-7 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 font-semibold text-xs text-center py-3">
            <div className="text-slate-400 dark:text-slate-500 uppercase text-[10px] tracking-wider py-1">Time Slot</div>
            {days.map(day => (
              <div key={day} className="py-1 font-bold">
                {day}
              </div>
            ))}
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {displayTimeSlots.map(slot => (
              <div key={`${slot.start}-${slot.end}`} className="grid grid-cols-7 min-h-[90px] divide-x divide-slate-100 dark:divide-slate-800">
                {/* Time Label */}
                <div className="p-3 bg-slate-50/50 dark:bg-slate-950/40 flex flex-col justify-center items-center text-center">
                  <span className="font-mono text-xs font-bold text-slate-800 dark:text-slate-200">{slot.start}</span>
                  <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">to {slot.end}</span>
                </div>

                {/* 6 Day Columns (Monday - Saturday) */}
                {days.map(day => {
                  const matched = activeSlots.filter(
                    s => s.day === day && s.startTime === slot.start && s.endTime === slot.end
                  );

                  return (
                    <div key={day} className="p-2 space-y-1.5 relative group">
                      {matched.map(item => (
                      <div
                        key={item.id}
                        className="p-2 rounded-lg bg-indigo-50/80 dark:bg-indigo-950/50 border border-indigo-100 dark:border-indigo-800/60 text-xs shadow-xs hover:border-indigo-300 dark:hover:border-indigo-600 transition-all relative group"
                      >
                        <div className="flex items-start justify-between">
                          <span className="font-bold text-slate-900 dark:text-slate-100 leading-tight">{item.subject}</span>
                          {canMutateSlot(item) && (
                            <button
                              type="button"
                              onClick={() => deleteTimetableSlot(item.id)}
                              className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 p-0.5 transition-opacity"
                              title="Delete Slot"
                              aria-label={`Delete ${item.subject} slot`}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        <div className="text-[11px] text-indigo-700 dark:text-indigo-300 font-medium mt-1">
                          {item.className}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {item.teacherName}
                        </div>
                        <div className="text-[9px] font-mono text-slate-400 dark:text-slate-500 mt-0.5">
                          {item.room}
                        </div>
                      </div>
                    ))}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* MOBILE READABLE DAILY AGENDA / LIST VIEW (Visible on Mobile) */}
      <div className="md:hidden space-y-4">
        {/* Mobile Day Selector Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          {days.map(d => (
            <button
              key={d}
              type="button"
              onClick={() => setMobileDay(d)}
              className={`px-3 py-2 rounded-lg text-xs font-semibold shrink-0 cursor-pointer min-h-[44px] ${
                mobileDay === d
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {d.slice(0, 3)}
            </button>
          ))}
        </div>

        {/* Day Agenda List */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-4 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800 text-xs">
            <span className="font-bold text-slate-900 dark:text-slate-100">{mobileDay} Agenda</span>
            <span className="text-slate-400 dark:text-slate-500 font-mono">
              {activeSlots.filter(s => s.day === mobileDay).length} Scheduled Sessions
            </span>
          </div>

          <div className="space-y-2.5">
            {activeSlots.filter(s => s.day === mobileDay).length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400 dark:text-slate-500 italic">
                No classes scheduled for {mobileDay}.
              </div>
            ) : (
              activeSlots
                .filter(s => s.day === mobileDay)
                .sort((a, b) => a.startTime.localeCompare(b.startTime))
                .map(slot => (
                  <div
                    key={slot.id}
                    className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="px-2 py-0.5 rounded font-mono font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[11px]">
                        {slot.startTime} - {slot.endTime}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">{slot.room}</span>
                    </div>
                    <div className="font-bold text-slate-900 dark:text-slate-100 text-sm">{slot.subject}</div>
                    <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 text-[11px]">
                      <span>{slot.className}</span>
                      <span>Faculty: <strong className="text-slate-800 dark:text-slate-200">{slot.teacherName}</strong></span>
                    </div>
                  </div>
                ))
            )}
          </div>
        </div>
      </div>

      {/* SCHEDULE NEW PERIOD MODAL (WITH LIVE CONFLICT VALIDATION) */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Schedule Timetable Slot"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg overflow-hidden animate-in fade-in"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-4 bg-slate-900 dark:bg-slate-950 text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">Schedule Timetable Period</h3>
                <p className="text-xs text-slate-300 mt-0.5">Real-time room & instructor collision validation</p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-400 hover:text-white"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSlot} className="p-4 sm:p-6 space-y-4 text-xs">
              {/* Conflict Warning Alert Box */}
              {conflictWarning && (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-300 flex items-start gap-2.5 animate-in fade-in">
                  <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-[11px] uppercase tracking-wider">
                      Scheduling Conflict Detected!
                    </div>
                    <div className="text-xs mt-0.5 leading-snug">{conflictWarning}</div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Weekday</label>
                  <select
                    value={formDay}
                    onChange={e => setFormDay(e.target.value as TimetableSlot['day'])}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 min-h-[44px]"
                  >
                    {days.map(d => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Class Cohort</label>
                  <select
                    value={formClassId}
                    onChange={e => setFormClassId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 min-h-[44px]"
                  >
                    {classes.map(c => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Start Time</label>
                  <input
                    type="time"
                    value={formStartTime}
                    onChange={e => setFormStartTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 min-h-[44px] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">End Time</label>
                  <input
                    type="time"
                    value={formEndTime}
                    onChange={e => setFormEndTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 min-h-[44px] font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Subject</label>
                  <input
                    type="text"
                    required
                    value={formSubject}
                    onChange={e => setFormSubject(e.target.value)}
                    placeholder="e.g. Quantum Physics"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Room / Facility</label>
                  <input
                    type="text"
                    required
                    value={formRoom}
                    onChange={e => setFormRoom(e.target.value)}
                    placeholder="e.g. Science Wing - Lab 102"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 min-h-[44px]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Instructor / Faculty</label>
                <select
                  value={formTeacherId}
                  onChange={e => setFormTeacherId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 min-h-[44px]"
                >
                  {staff.filter(s => s.roleType === 'Teaching').map(t => (
                    <option key={t.id} value={t.id}>{t.fullName} ({t.department})</option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg min-h-[44px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={Boolean(conflictWarning) || classes.length === 0 || (teachingStaff.length === 0 && staff.length === 0)}
                  className={`px-5 py-2 font-semibold rounded-lg text-white transition-colors min-h-[44px] ${
                    conflictWarning || classes.length === 0 || (teachingStaff.length === 0 && staff.length === 0)
                      ? 'bg-slate-300 dark:bg-slate-800 dark:text-slate-500 cursor-not-allowed'
                      : 'bg-indigo-600 hover:bg-indigo-500 cursor-pointer shadow-sm'
                  }`}
                >
                  Save Timetable Slot
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
