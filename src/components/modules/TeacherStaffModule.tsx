import React, { useState, useMemo, useEffect } from 'react';
import { useEMS } from '../../context/EMSContext';
import {
  useAuth,
  generateSecureTempPassword,
  MIN_PASSWORD_LENGTH,
  validatePasswordStrength,
} from '../../context/AuthContext';
import { Staff, StaffAuthority, UserRole } from '../../types';
import {
  Users2,
  Search,
  Plus,
  Mail,
  Clock,
  X,
  CheckCircle2,
  ChevronDown,
  Edit3,
  Check,
  ShieldCheck,
  KeyRound,
  Award,
  Copy,
  RefreshCw,
  Trash2,
  AlertTriangle,
  Send,
} from 'lucide-react';
import {
  calculateAttendanceStats,
  exportToCsv,
  getLocalISODate,
} from '../../utils/academicCalculations';

interface TeacherStaffModuleProps {
  onNavigate?: (module: string) => void;
}

const STANDARD_DEPARTMENTS = [
  'Mathematics',
  'Computer Science',
  'Biology',
  'Physics',
  'Chemistry',
  'Urdu',
  'English',
  'Islamiyat',
  'Pak Study',
  'General Science',
  'Administration & Leadership',
  'Student Affairs & Registry',
  'Bursary & Accounts',
];

export const TeacherStaffModule: React.FC<TeacherStaffModuleProps> = ({ onNavigate }) => {
  const {
    staff,
    addStaff,
    updateStaff,
    deleteStaff,
    classes,
    assignClassInCharge,
    attendance,
    timetable,
    auditLogs,
    currentInstitution,
    currentRole,
    addToast,
    generateUniqueEntityId,
    getInstitutionNumber,
  } = useEMS();

  const {
    userProfile,
    createStaffUser,
    createInstitutionalAdmin,
    upsertStaffUser,
    deleteUserAccountByMatch,
    sendPasswordResetToUser,
  } = useAuth();

  const canDeleteStaff =
    currentRole === 'institution_admin' || currentRole === 'super_admin';

  const isInstAdmin =
    currentRole === 'institution_admin' ||
    currentRole === 'super_admin' ||
    userProfile?.role === 'institution_admin' ||
    userProfile?.authorities?.includes('admin');

  // Active view: 'cards' | 'directory'
  const [viewMode, setViewMode] = useState<'cards' | 'directory'>('cards');
  const [authorityFilter, setAuthorityFilter] = useState<'all' | 'teacher' | 'admin' | 'staff' | 'incharge'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');

  // Modals & Profile View Tabs
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [authorityModalStaff, setAuthorityModalStaff] = useState<Staff | null>(null);
  const [selectedStaffProfile, setSelectedStaffProfile] = useState<Staff | null>(null);
  const [activeModalTab, setActiveModalTab] = useState<'overview' | 'schedule' | 'performance' | 'activity'>('overview');
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editForm, setEditForm] = useState<Partial<Staff>>({});
  const [isSubmittingStaff, setIsSubmittingStaff] = useState(false);
  const [staffToDelete, setStaffToDelete] = useState<Staff | null>(null);
  const [isDeletingStaff, setIsDeletingStaff] = useState(false);
  const [isSendingResetEmail, setIsSendingResetEmail] = useState(false);

  // Authority & Login Editor State (for existing staff/teacher/admin)
  const [authEditAuthorities, setAuthEditAuthorities] = useState<StaffAuthority[]>(['teacher']);
  const [authEditLoginId, setAuthEditLoginId] = useState('');
  const [authEditEmail, setAuthEditEmail] = useState('');
  const [authEditInChargeClassId, setAuthEditInChargeClassId] = useState('');

  // Add Staff / Teacher / Admin Form State
  const [fullName, setFullName] = useState('');
  const [customLoginId, setCustomLoginId] = useState('');
  const [selectedAuthorities, setSelectedAuthorities] = useState<StaffAuthority[]>(['teacher']);
  const [designation, setDesignation] = useState('Senior Instructor');
  const [customDesignation, setCustomDesignation] = useState('');
  const [department, setDepartment] = useState('Mathematics');
  const [customDepartment, setCustomDepartment] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [qualification, setQualification] = useState('');
  const [employmentStatus, setEmploymentStatus] = useState<'Full-Time' | 'Part-Time' | 'On Leave'>('Full-Time');
  const [inChargeClassId, setInChargeClassId] = useState('');
  const [assignedSubject, setAssignedSubject] = useState('Mathematics');
  const [weeklyPeriods, setWeeklyPeriods] = useState(20);
  const [workSchedule] = useState('Mon - Fri (08:00 - 16:00)');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [staffPassword, setStaffPassword] = useState('');

  // Created Credentials Modal (displays one-time temporary password returned from AuthContext)
  const [createdStaffCreds, setCreatedStaffCreds] = useState<{
    fullName: string;
    loginId: string;
    email: string;
    authorities: StaffAuthority[];
    password?: string;
    staffId: string;
    inChargeClass?: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Close active modal on Escape key
  useEffect(() => {
    const anyOpen =
      Boolean(staffToDelete) ||
      Boolean(createdStaffCreds) ||
      Boolean(authorityModalStaff) ||
      addModalOpen ||
      Boolean(selectedStaffProfile);
    if (!anyOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (staffToDelete) {
        setStaffToDelete(null);
      } else if (createdStaffCreds) {
        setCreatedStaffCreds(null);
      } else if (authorityModalStaff) {
        setAuthorityModalStaff(null);
      } else if (addModalOpen) {
        setAddModalOpen(false);
      } else if (selectedStaffProfile) {
        setSelectedStaffProfile(null);
        setIsEditingProfile(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [staffToDelete, createdStaffCreds, authorityModalStaff, addModalOpen, selectedStaffProfile]);

  // Strictly filter classes & staff for current institution only
  const instClasses = useMemo(
    () => classes.filter(c => Boolean(currentInstitution.id) && c.institutionId === currentInstitution.id),
    [classes, currentInstitution.id]
  );

  const instStaff = useMemo(
    () => staff.filter(s => Boolean(currentInstitution.id) && s.institutionId === currentInstitution.id),
    [staff, currentInstitution.id]
  );

  const currentSchoolNumber = useMemo(
    () => getInstitutionNumber(currentInstitution.id),
    [getInstitutionNumber, currentInstitution.id]
  );

  // Helper to get effective authorities of a staff member
  const getStaffAuthorities = (member: Staff): StaffAuthority[] => {
    if (member.authorities && member.authorities.length > 0) {
      return member.authorities;
    }
    if (member.accountRole === 'institution_admin') return ['admin'];
    if (member.roleType === 'Teaching' || member.accountRole === 'teacher') return ['teacher'];
    return ['staff'];
  };

  // Helper to get classes where this member is Class In-Charge
  const getInChargeClassesForStaff = (member: Staff): string[] => {
    const fromClasses = instClasses
      .filter(c => c.classTeacherId === member.id || c.classTeacherName === member.fullName)
      .map(c => c.name);
    const combined = Array.from(new Set([...fromClasses, ...(member.inChargeClassNames || [])]));
    return combined;
  };

  // Filtered staff list
  const filteredStaff = useMemo(() => {
    return instStaff.filter(s => {
      const auths = getStaffAuthorities(s);
      const inChargeList = getInChargeClassesForStaff(s);

      if (authorityFilter === 'teacher' && !auths.includes('teacher')) return false;
      if (authorityFilter === 'admin' && !auths.includes('admin')) return false;
      if (authorityFilter === 'staff' && !auths.includes('staff')) return false;
      if (authorityFilter === 'incharge' && inChargeList.length === 0) return false;

      const q = searchQuery.toLowerCase().trim();
      const matchSearch =
        !q ||
        s.fullName.toLowerCase().includes(q) ||
        s.staffId.toLowerCase().includes(q) ||
        (s.loginId && s.loginId.toLowerCase().includes(q)) ||
        s.department.toLowerCase().includes(q) ||
        s.designation.toLowerCase().includes(q) ||
        s.assignedSubjects.some(sub => sub.toLowerCase().includes(q));

      const matchDept = departmentFilter === 'All' || s.department === departmentFilter;
      const matchStatus = statusFilter === 'All' || s.employmentStatus === statusFilter;

      return matchSearch && matchDept && matchStatus;
    });
  }, [instStaff, authorityFilter, searchQuery, departmentFilter, statusFilter, instClasses]);

  // Dynamic department list uniting standard creation departments and any custom departments in roster
  const availableDepartmentOptions = useMemo(() => {
    const set = new Set<string>(STANDARD_DEPARTMENTS);
    instStaff.forEach(s => {
      if (s.department?.trim()) set.add(s.department.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [instStaff]);

  const toggleEditAuthoritySelection = (authItem: StaffAuthority) => {
    setAuthEditAuthorities(prev => {
      if (prev.includes(authItem)) {
        if (prev.length === 1) return prev;
        return prev.filter(a => a !== authItem);
      }
      return [...prev, authItem];
    });
  };

  const generateSuggestedLoginId = (auths: StaffAuthority[]) => {
    const prefix: 'TCH' | 'ADM' | 'STF' = auths.includes('teacher')
      ? 'TCH'
      : auths.includes('admin')
        ? 'ADM'
        : 'STF';
    return generateUniqueEntityId(prefix, currentInstitution.id);
  };

  const handleOpenAuthorityModal = (member: Staff) => {
    const auths = getStaffAuthorities(member);
    const inChargeClasses = instClasses.filter(
      c => c.classTeacherId === member.id || c.classTeacherName === member.fullName
    );
    setAuthorityModalStaff(member);
    setAuthEditAuthorities(auths);
    setAuthEditLoginId(member.loginId || member.staffId);
    setAuthEditEmail(member.email);
    setAuthEditInChargeClassId(inChargeClasses[0]?.id || '');
  };

  const handleSendPasswordResetForStaff = async () => {
    const targetEmail = (authEditEmail || authorityModalStaff?.email || '').trim();
    if (!targetEmail || isSendingResetEmail) return;
    setIsSendingResetEmail(true);
    try {
      const res = await sendPasswordResetToUser(targetEmail);
      if (!res.success) {
        addToast({
          type: 'error',
          title: 'Password Reset Failed',
          message: res.error || 'Could not send password reset email.',
        });
        return;
      }
      addToast({
        type: 'success',
        title: 'Password Reset Email Sent',
        message: res.message || `Password reset link sent to ${targetEmail}`,
      });
    } finally {
      setIsSendingResetEmail(false);
    }
  };

  const handleConfirmDeleteStaff = async () => {
    if (!staffToDelete || isDeletingStaff) return;
    const target = staffToDelete;
    setIsDeletingStaff(true);
    try {
      const res = deleteStaff(target.id);
      if (res.success) {
        await deleteUserAccountByMatch({
          email: target.email,
          staffId: target.staffId,
          loginId: target.loginId,
          institutionId: target.institutionId,
        });
        if (selectedStaffProfile?.id === target.id) {
          setSelectedStaffProfile(null);
          setIsEditingProfile(false);
        }
        if (authorityModalStaff?.id === target.id) {
          setAuthorityModalStaff(null);
        }
        setStaffToDelete(null);
      }
    } finally {
      setIsDeletingStaff(false);
    }
  };

  const handleSaveAuthorityAndLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authorityModalStaff || isSubmittingStaff) return;

    const cleanLoginId = authEditLoginId.trim() || authorityModalStaff.staffId;
    const cleanEmail = authEditEmail.trim() || authorityModalStaff.email;

    const hasAdmin = authEditAuthorities.includes('admin');
    const hasTeacher = authEditAuthorities.includes('teacher');

    const resolvedRole: UserRole = hasAdmin
      ? 'institution_admin'
      : hasTeacher
        ? 'teacher'
        : 'registrar';

    const resolvedRoleType: 'Teaching' | 'Administrative' = hasTeacher ? 'Teaching' : 'Administrative';

    setIsSubmittingStaff(true);
    try {
      const authRes = await upsertStaffUser({
        name: authorityModalStaff.fullName,
        email: cleanEmail,
        loginId: cleanLoginId,
        staffId: authorityModalStaff.staffId,
        authorities: authEditAuthorities,
        role: resolvedRole,
        institutionId: currentInstitution.id,
        institutionName: currentInstitution.name,
      });

      if (!authRes.success) {
        addToast({
          type: 'error',
          title: 'Account Sync Failed',
          message: authRes.error || 'Could not update staff login credentials. No changes were saved.',
        });
        return;
      }

      updateStaff(authorityModalStaff.id, {
        loginId: cleanLoginId,
        email: cleanEmail,
        authorities: authEditAuthorities,
        accountRole: resolvedRole,
        roleType: resolvedRoleType,
      });

      // If a class was selected for Class In-Charge, assign this member as In-Charge
      if (authEditInChargeClassId) {
        assignClassInCharge(authEditInChargeClassId, authorityModalStaff.id);
      }

      if (selectedStaffProfile?.id === authorityModalStaff.id) {
        setSelectedStaffProfile(prev =>
          prev
            ? {
                ...prev,
                loginId: cleanLoginId,
                email: cleanEmail,
                authorities: authEditAuthorities,
                accountRole: resolvedRole,
                roleType: resolvedRoleType,
              }
            : null
        );
      }

      const chosenClass = instClasses.find(c => c.id === authEditInChargeClassId);

      if (authRes.notice) {
        addToast({
          type: authRes.passwordResetSent ? 'info' : 'warning',
          title: authRes.passwordResetSent ? 'Password Reset Email Sent' : 'Password Reset Notice',
          message: authRes.notice,
        });
      }

      setCreatedStaffCreds({
        fullName: authorityModalStaff.fullName,
        loginId: cleanLoginId,
        email: cleanEmail,
        authorities: authEditAuthorities,
        password: authRes.temporaryPassword || undefined,
        staffId: authorityModalStaff.staffId,
        inChargeClass: chosenClass?.name,
      });

      setAuthorityModalStaff(null);
    } finally {
      setIsSubmittingStaff(false);
    }
  };

  const handleStartEdit = (teacher: Staff) => {
    setEditForm({ ...teacher });
    setIsEditingProfile(true);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStaffProfile || !editForm.fullName) return;
    updateStaff(selectedStaffProfile.id, editForm);
    setSelectedStaffProfile(prev => (prev ? ({ ...prev, ...editForm } as Staff) : null));
    setIsEditingProfile(false);
    addToast({
      type: 'success',
      title: 'Staff Profile Updated',
      message: `${editForm.fullName}'s profile information has been saved successfully.`,
    });
  };

  const handleDownloadSchedule = () => {
    if (!selectedStaffProfile) return;
    if (selectedStaffTimetable.length === 0) {
      addToast({
        type: 'info',
        title: 'No Schedule Entries',
        message: `No timetable slots are currently scheduled for ${selectedStaffProfile.fullName}.`,
      });
      return;
    }
    const headers = ['Day', 'Start Time', 'End Time', 'Class', 'Subject', 'Room'];
    const rows = selectedStaffTimetable.map(slot => [
      slot.day,
      slot.startTime,
      slot.endTime,
      slot.className,
      slot.subject,
      slot.room,
    ]);
    const safeName = selectedStaffProfile.fullName.replace(/[^a-zA-Z0-9_-]+/g, '_');
    exportToCsv(`${safeName}_Teaching_Schedule_${getLocalISODate()}`, headers, rows);
    addToast({
      type: 'success',
      title: 'Schedule Exported',
      message: `Teaching schedule CSV for ${selectedStaffProfile.fullName} downloaded.`,
    });
  };

  const selectedStaffTimetable = useMemo(() => {
    if (!selectedStaffProfile) return [];
    return timetable.filter(
      t => t.teacherId === selectedStaffProfile.id || t.teacherName === selectedStaffProfile.fullName
    );
  }, [timetable, selectedStaffProfile]);

  const selectedStaffAttendance = useMemo(() => {
    if (!selectedStaffProfile) return [];
    return attendance.filter(
      a => a.targetId === selectedStaffProfile.id || a.targetName === selectedStaffProfile.fullName
    );
  }, [attendance, selectedStaffProfile]);

  const selectedStaffAuditLogs = useMemo(() => {
    if (!selectedStaffProfile) return [];
    return auditLogs.filter(
      log =>
        log.targetRecord.includes(selectedStaffProfile.fullName) ||
        log.targetRecord.includes(selectedStaffProfile.staffId) ||
        log.details.includes(selectedStaffProfile.fullName)
    );
  }, [auditLogs, selectedStaffProfile]);

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || isSubmittingStaff) return;

    const requestedPassword = staffPassword.trim();
    if (requestedPassword) {
      const strengthErr = validatePasswordStrength(requestedPassword);
      if (strengthErr) {
        addToast({ type: 'warning', title: 'Weak Password', message: strengthErr });
        return;
      }
    }

    const hasAdmin = selectedAuthorities.includes('admin');
    const hasTeacher = selectedAuthorities.includes('teacher');
    const resolvedRoleType: 'Teaching' | 'Administrative' = hasTeacher ? 'Teaching' : 'Administrative';
    const resolvedAccountRole: UserRole = hasAdmin
      ? 'institution_admin'
      : hasTeacher
        ? 'teacher'
        : 'registrar';

    const generatedId = generateSuggestedLoginId(selectedAuthorities);
    const effectiveEmail =
      email.trim() ||
      `${fullName.toLowerCase().replace(/[^a-z0-9]/g, '.')}@${currentInstitution?.code?.toLowerCase() || 'campus'}.edu`;

    const chosenInChargeClass = instClasses.find(c => c.id === inChargeClassId);
    const initialClasses = chosenInChargeClass ? [chosenInChargeClass.name] : [];

    const defaultDesignation =
      hasAdmin && hasTeacher
        ? 'Senior Teacher & Co-Admin'
        : hasAdmin
          ? 'Campus Administrator'
          : hasTeacher
            ? 'Senior Instructor'
            : 'Administrative Officer';

    const resolvedDesignation =
      designation === '__custom__'
        ? customDesignation.trim() || defaultDesignation
        : designation.trim() || defaultDesignation;

    const resolvedDepartment =
      department === '__custom__'
        ? customDepartment.trim() || 'General Academics'
        : department.trim() || 'Mathematics';

    setIsSubmittingStaff(true);
    try {
      // Create user login profile in AuthContext first (returns one-time temporaryPassword)
      const authRes = hasAdmin
        ? await createInstitutionalAdmin({
            name: fullName.trim(),
            email: effectiveEmail,
            loginId: generatedId,
            staffId: generatedId,
            authorities: selectedAuthorities,
            password: requestedPassword || undefined,
            institutionId: currentInstitution.id,
            institutionName: currentInstitution.name,
          })
        : await createStaffUser({
            name: fullName.trim(),
            email: effectiveEmail,
            loginId: generatedId,
            staffId: generatedId,
            authorities: selectedAuthorities,
            password: requestedPassword || undefined,
            institutionId: currentInstitution.id,
            institutionName: currentInstitution.name,
            role: resolvedAccountRole,
          });

      if (!authRes.success) {
        addToast({
          type: 'error',
          title: 'Account Provisioning Failed',
          message: authRes.error || 'Could not create staff login credentials.',
        });
        return;
      }

      const createdStaffMember = addStaff({
        staffId: generatedId,
        loginId: generatedId,
        accountRole: resolvedAccountRole,
        authorities: selectedAuthorities,
        inChargeClassNames: chosenInChargeClass ? [chosenInChargeClass.name] : [],
        fullName: fullName.trim(),
        institutionId: currentInstitution.id,
        roleType: resolvedRoleType,
        designation: resolvedDesignation,
        department: resolvedDepartment,
        email: effectiveEmail,
        phone: phone.trim() || '+92 300 0000000',
        qualification: qualification.trim() || 'M.Sc. / B.Ed. Accredited',
        employmentStatus,
        joiningDate: getLocalISODate(),
        assignedClasses: initialClasses,
        assignedSubjects: hasTeacher && assignedSubject.trim() ? [assignedSubject.trim()] : [],
        weeklyPeriods: Number(weeklyPeriods) || 18,
        workSchedule,
        avatar: avatarUrl || undefined,
      });

      // Assign as Class In-Charge if selected
      if (chosenInChargeClass && createdStaffMember?.id) {
        assignClassInCharge(chosenInChargeClass.id, createdStaffMember.id);
      }

      setCreatedStaffCreds({
        fullName: fullName.trim(),
        loginId: generatedId,
        email: effectiveEmail,
        authorities: selectedAuthorities,
        password: authRes.temporaryPassword || requestedPassword || undefined,
        staffId: generatedId,
        inChargeClass: chosenInChargeClass?.name,
      });

      // Reset form
      setFullName('');
      setCustomLoginId('');
      setDesignation('Senior Instructor');
      setCustomDesignation('');
      setDepartment('Mathematics');
      setCustomDepartment('');
      setEmail('');
      setPhone('');
      setQualification('');
      setAvatarUrl('');
      setInChargeClassId('');
      setStaffPassword('');
      setAddModalOpen(false);
    } finally {
      setIsSubmittingStaff(false);
    }
  };

  const formatAuthorityBadge = (auths: StaffAuthority[]) => {
    if (auths.includes('admin') && auths.includes('teacher')) {
      return {
        label: 'Teacher + Admin (Dual Authority)',
        className:
          'bg-purple-50 dark:bg-purple-950/70 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800/70',
      };
    }
    if (auths.includes('admin') && auths.includes('staff')) {
      return {
        label: 'Admin + Staff',
        className:
          'bg-purple-50 dark:bg-purple-950/70 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800/70',
      };
    }
    if (auths.includes('admin')) {
      return {
        label: 'Institutional Admin',
        className:
          'bg-amber-50 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/70',
      };
    }
    if (auths.includes('teacher') && auths.includes('staff')) {
      return {
        label: 'Teacher + Staff',
        className:
          'bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800/70',
      };
    }
    if (auths.includes('teacher')) {
      return {
        label: 'Teacher Authority',
        className:
          'bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800/70',
      };
    }
    return {
      label: 'Staff Authority',
      className:
        'bg-sky-50 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800/70',
    };
  };

  return (
    <div className="space-y-6 relative pb-12">
      {/* Top Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              Admins, Teachers & Staff
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 border border-sky-200 dark:border-sky-800/60">
              {instStaff.length} Personnel
            </span>
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Create Login IDs, assign single or dual authority (e.g. Teacher + Admin), and manage teaching & administrative directory.
          </p>
        </div>

        {/* View Switchers & Action Buttons */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center bg-slate-100 dark:bg-slate-900 p-1 rounded-xl text-xs font-semibold border border-slate-200/80 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer min-h-[34px] ${
                viewMode === 'cards'
                  ? 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              Cards Grid
            </button>
            <button
              type="button"
              onClick={() => setViewMode('directory')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer min-h-[34px] ${
                viewMode === 'directory'
                  ? 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              Directory Table
            </button>
          </div>

          {isInstAdmin && (
            <button
              type="button"
              onClick={() => {
                setSelectedAuthorities(['teacher']);
                setCustomLoginId(generateSuggestedLoginId(['teacher']));
                setAddModalOpen(true);
              }}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs sm:text-sm shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Admin / Teacher / Staff</span>
            </button>
          )}
        </div>
      </div>

      {/* Authority Filter Bar + Search Bar */}
      <div className="bg-white dark:bg-slate-900 p-3.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3">
        {/* Authority Filter Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {(
              [
                { id: 'all', label: `All Personnel (${instStaff.length})` },
                {
                  id: 'teacher',
                  label: `Teachers (${instStaff.filter(s => getStaffAuthorities(s).includes('teacher')).length})`,
                },
                {
                  id: 'admin',
                  label: `Admins & Teacher-Admins (${instStaff.filter(s => getStaffAuthorities(s).includes('admin')).length})`,
                },
                {
                  id: 'staff',
                  label: `Admin Staff (${instStaff.filter(s => getStaffAuthorities(s).includes('staff')).length})`,
                },
                {
                  id: 'incharge',
                  label: `Class In-Charges (${instStaff.filter(s => getInChargeClassesForStaff(s).length > 0).length})`,
                },
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setAuthorityFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                  authorityFilter === tab.id
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('classes')}
              className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer"
            >
              <Award className="w-3.5 h-3.5" />
              <span>Manage Classes & Class In-Charge →</span>
            </button>
          )}
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search by name, Login ID, department, role, or subject..."
              className="w-full pl-10 pr-4 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <select
                value={departmentFilter}
                onChange={e => setDepartmentFilter(e.target.value)}
                className="appearance-none bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2 pr-9 text-sm text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 cursor-pointer"
              >
                <option value="All">All Departments</option>
                {availableDepartmentOptions.map(dept => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

              <div className="relative">
                <select
                  value={statusFilter}
                  onChange={e => setStatusFilter(e.target.value)}
                  className="appearance-none bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2 pr-9 text-sm text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 cursor-pointer"
                >
                  <option value="All">All Statuses</option>
                  <option value="Full-Time">Full-Time</option>
                  <option value="Part-Time">Part-Time</option>
                  <option value="On Leave">On Leave</option>
                </select>
                <ChevronDown className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>
          </div>
        </div>

      {/* VIEW 1: PERSONNEL PROFILE CARDS GRID */}
      {viewMode === 'cards' &&
        (filteredStaff.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-12 text-center shadow-xs space-y-3">
            <Users2 className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto" />
            <div>
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                No Admins, Teachers, or Staff Registered Yet
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                Click "Add Admin / Teacher / Staff" above to register personnel, create their Login ID, and assign single or dual authorities.
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredStaff.map(member => {
              const auths = getStaffAuthorities(member);
              const badge = formatAuthorityBadge(auths);
              const inChargeList = getInChargeClassesForStaff(member);
              const effectiveLoginId = member.loginId || member.staffId;

              return (
                <div
                  key={member.id}
                  className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 shadow-xs hover:shadow-md transition-all flex flex-col justify-between group"
                >
                  <div>
                    {/* Top: Avatar, Name, Status, Designation, Login ID */}
                    <div className="flex items-start gap-3.5">
                      {member.avatar ? (
                        <img
                          src={member.avatar}
                          alt={member.fullName}
                          className="w-14 h-14 rounded-2xl object-cover bg-slate-100 dark:bg-slate-800 flex-shrink-0 border border-slate-100 dark:border-slate-700 shadow-2xs"
                          onError={e => {
                            (e.target as HTMLElement).style.display = 'none';
                          }}
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-100 dark:border-indigo-800/60 flex items-center justify-center font-bold text-indigo-700 dark:text-indigo-300 text-lg flex-shrink-0 shadow-2xs">
                          {member.fullName.charAt(0)}
                        </div>
                      )}

                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-1.5">
                          <h3 className="font-bold text-slate-900 dark:text-slate-100 text-sm sm:text-base leading-snug truncate">
                            {member.fullName}
                          </h3>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold flex-shrink-0 ${
                              member.employmentStatus === 'Full-Time'
                                ? 'bg-[#ecfdf5] dark:bg-emerald-950/60 text-[#059669] dark:text-emerald-400 border border-emerald-200/60 dark:border-emerald-800/60'
                                : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800/60'
                            }`}
                          >
                            {member.employmentStatus}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-medium truncate mt-0.5">
                          {member.designation} • {member.department}
                        </p>

                        {/* Authority Badge + Login ID Badge */}
                        <div className="flex flex-wrap items-center gap-1.5 mt-2">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${badge.className}`}
                          >
                            <ShieldCheck className="w-3 h-3" />
                            <span>{badge.label}</span>
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                            <KeyRound className="w-2.5 h-2.5 text-indigo-500" />
                            <span>ID: {effectiveLoginId}</span>
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Class In-Charge Callout if In-Charge of any class */}
                    {inChargeList.length > 0 && (
                      <div className="mt-3 px-3 py-2 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-800/70 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                          <Award className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span>Class In-Charge:</span>
                        </span>
                        <div className="flex flex-wrap items-center gap-1 justify-end">
                          {inChargeList.map((clsName, idx) => (
                            <span
                              key={idx}
                              className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 font-bold text-[11px] border border-emerald-200 dark:border-emerald-800"
                            >
                              {clsName}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Middle Row 1: Subjects Taught */}
                    {member.assignedSubjects.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap mt-3">
                        <span className="text-xs text-slate-600 dark:text-slate-400 font-medium mr-0.5">
                          Subjects:
                        </span>
                        {member.assignedSubjects.map((subj, idx) => (
                          <span
                            key={idx}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50/70 dark:bg-indigo-950/60 border border-indigo-100/80 dark:border-indigo-800/60 text-indigo-700 dark:text-indigo-300 text-[11px] font-medium whitespace-nowrap"
                          >
                            <span>{subj}</span>
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Middle Row 2: Assigned Classes */}
                    <div className="bg-slate-50/90 dark:bg-slate-800/60 rounded-xl px-3 py-2 border border-slate-100 dark:border-slate-800 flex items-center justify-between mt-3 gap-2">
                      <span className="text-xs text-slate-600 dark:text-slate-400 font-medium whitespace-nowrap">
                        Assigned Classes
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap justify-end">
                        {member.assignedClasses.length > 0 ? (
                          member.assignedClasses.map((cls, idx) => (
                            <span
                              key={idx}
                              className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs shadow-2xs whitespace-nowrap"
                            >
                              {cls}
                            </span>
                          ))
                        ) : (
                          <span className="text-[11px] text-slate-400 dark:text-slate-500">
                            Campus-Wide
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Bottom Row: Authority & Login Button + View Profile */}
                  <div className="pt-3.5 mt-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {isInstAdmin && (
                        <button
                          type="button"
                          onClick={() => handleOpenAuthorityModal(member)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/70 hover:bg-indigo-100 dark:hover:bg-indigo-900/80 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70 text-xs font-semibold transition-colors cursor-pointer"
                          title="Assign Admin / Teacher / Staff authority, edit Login ID, or assign Class In-Charge"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Authority & Login ID</span>
                        </button>
                      )}
                      <a
                        href={`mailto:${member.email}`}
                        title={`Send email to ${member.fullName}`}
                        className="w-8 h-8 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
                      >
                        <Mail className="w-3.5 h-3.5" />
                      </a>
                      {canDeleteStaff && (
                        <button
                          type="button"
                          onClick={() => setStaffToDelete(member)}
                          title={`Delete ${member.fullName}`}
                          className="w-8 h-8 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/50 flex items-center justify-center text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/70 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedStaffProfile(member)}
                      className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors cursor-pointer group/link"
                    >
                      <span>Profile</span>
                      <span className="transition-transform group-hover/link:translate-x-0.5">→</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ))}

      {/* VIEW 2: COMPREHENSIVE STAFF DIRECTORY TABLE */}
      {viewMode === 'directory' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs divide-y divide-slate-200 dark:divide-slate-800">
              <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3.5 px-4">Name & Email</th>
                  <th className="py-3.5 px-3">Login ID</th>
                  <th className="py-3.5 px-3">Granted Authorities</th>
                  <th className="py-3.5 px-3">Class In-Charge</th>
                  <th className="py-3.5 px-3">Department & Title</th>
                  <th className="py-3.5 px-3">Status</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredStaff.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400 dark:text-slate-500">
                      No personnel records found.
                    </td>
                  </tr>
                ) : (
                  filteredStaff.map(member => {
                    const auths = getStaffAuthorities(member);
                    const badge = formatAuthorityBadge(auths);
                    const inChargeList = getInChargeClassesForStaff(member);
                    const effectiveLoginId = member.loginId || member.staffId;

                    return (
                      <tr
                        key={member.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors"
                      >
                        <td className="py-3.5 px-4 font-semibold text-slate-900 dark:text-slate-100">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold flex items-center justify-center text-xs shrink-0">
                              {member.fullName.charAt(0)}
                            </div>
                            <div>
                              <div>{member.fullName}</div>
                              <div className="text-[10px] font-mono text-slate-400 dark:text-slate-500">
                                {member.email}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-3">
                          <span className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-mono font-bold text-[11px] border border-slate-200 dark:border-slate-700">
                            {effectiveLoginId}
                          </span>
                        </td>
                        <td className="py-3.5 px-3">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-bold border ${badge.className}`}
                          >
                            <ShieldCheck className="w-3 h-3" />
                            <span>{badge.label}</span>
                          </span>
                        </td>
                        <td className="py-3.5 px-3">
                          {inChargeList.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {inChargeList.map((cName, idx) => (
                                <span
                                  key={idx}
                                  className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 font-semibold text-[11px]"
                                >
                                  In-Charge: {cName}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-slate-400 dark:text-slate-500 text-[11px]">—</span>
                          )}
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="font-medium text-slate-800 dark:text-slate-200">
                            {member.designation}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {member.department}
                          </div>
                        </td>
                        <td className="py-3.5 px-3">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${
                              member.employmentStatus === 'Full-Time'
                                ? 'bg-[#ecfdf5] dark:bg-emerald-950/60 text-[#059669] dark:text-emerald-400 border border-emerald-200/60 dark:border-emerald-800/60'
                                : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800/60'
                            }`}
                          >
                            {member.employmentStatus}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {isInstAdmin && (
                              <button
                                type="button"
                                onClick={() => handleOpenAuthorityModal(member)}
                                className="px-2.5 py-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 rounded-lg border border-indigo-200 dark:border-indigo-800/60 transition-colors cursor-pointer"
                              >
                                Authority & Login
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setSelectedStaffProfile(member)}
                              className="px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                            >
                              Inspect
                            </button>
                            {canDeleteStaff && (
                              <button
                                type="button"
                                onClick={() => setStaffToDelete(member)}
                                title={`Delete ${member.fullName}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/70 rounded-lg border border-rose-200 dark:border-rose-800/60 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Delete</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MANAGE AUTHORITY, LOGIN ID & CLASS IN-CHARGE MODAL */}
      {authorityModalStaff && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Manage Authority and Login ID"
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in"
          onClick={() => setAuthorityModalStaff(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-5 bg-slate-900 dark:bg-slate-950 text-white flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold">
                    Assign Authority, Login ID & Class In-Charge
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {authorityModalStaff.fullName} ({authorityModalStaff.designation})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAuthorityModalStaff(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveAuthorityAndLogin} className="p-5 sm:p-6 space-y-4 text-xs">
              {/* Authority Checkboxes */}
              <div>
                <label className="block font-bold text-slate-800 dark:text-slate-100 mb-1.5 text-xs">
                  Granted System Authorities (Select one or multiple, e.g. Teacher + Admin)
                </label>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2.5">
                  Checking both <strong>Teacher</strong> and <strong>Admin</strong> gives this person dual authority to perform both teaching and institutional admin work.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(
                    [
                      {
                        id: 'teacher',
                        title: 'Teacher',
                        desc: 'Classes, Marks & Attendance',
                      },
                      {
                        id: 'admin',
                        title: 'Admin',
                        desc: 'Full Institutional Admin',
                      },
                      {
                        id: 'staff',
                        title: 'Staff',
                        desc: 'Admissions, Registry & Fees',
                      },
                    ] as const
                  ).map(item => {
                    const checked = authEditAuthorities.includes(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => toggleEditAuthoritySelection(item.id)}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                          checked
                            ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/70 dark:border-indigo-500 ring-1 ring-indigo-500/30'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-900 dark:text-slate-100 text-xs">
                            {item.title}
                          </span>
                          <span
                            className={`w-4 h-4 rounded flex items-center justify-center border ${
                              checked
                                ? 'bg-indigo-600 border-indigo-600 text-white'
                                : 'border-slate-300 dark:border-slate-600'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </span>
                        </div>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                          {item.desc}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Quick Dual-Authority Button */}
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setAuthEditAuthorities(['teacher', 'admin'])}
                    className="px-2.5 py-1 rounded-lg bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800/60 text-[11px] font-semibold hover:bg-purple-100 transition-colors cursor-pointer"
                  >
                    ⚡ Make Teacher + Admin (Dual Authority)
                  </button>
                </div>
              </div>

              {/* Login ID & Password */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Assigned Unique Login ID (Auto-Generated)
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={authEditLoginId}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/70 text-indigo-600 dark:text-indigo-300 font-mono font-bold text-xs cursor-not-allowed"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Password Recovery
                  </label>
                  <button
                    type="button"
                    disabled={isSendingResetEmail || !authEditEmail.trim()}
                    onClick={handleSendPasswordResetForStaff}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 text-indigo-700 dark:text-indigo-300 font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {isSendingResetEmail ? 'Sending Reset Link...' : 'Send Password Reset Email'}
                    </span>
                  </button>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Login Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={authEditEmail}
                    onChange={e => setAuthEditEmail(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs"
                  />
                </div>
              </div>

              {/* Assign as Class In-Charge */}
              {authEditAuthorities.includes('teacher') && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Assign as Class In-Charge (Optional)
                  </label>
                  <select
                    value={authEditInChargeClassId}
                    onChange={e => setAuthEditInChargeClassId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs"
                  >
                    <option value="">Not assigned as Class In-Charge</option>
                    {instClasses.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.classTeacherName && c.classTeacherName !== 'Unassigned' ? `• Current: ${c.classTeacherName}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setAuthorityModalStaff(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold shadow-sm cursor-pointer"
                >
                  Save Authority & Login ID
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* FULL TEACHER / STAFF PROFILE VIEW MODAL */}
      {selectedStaffProfile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Full Staff Profile"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={() => {
            setSelectedStaffProfile(null);
            setIsEditingProfile(false);
          }}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-3xl overflow-hidden animate-in fade-in max-h-[92vh] flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="relative p-5 sm:p-6 pb-3 sm:pb-4 bg-white dark:bg-slate-900 flex items-start justify-between gap-4">
              <div className="flex items-center gap-3.5 sm:gap-4 min-w-0 pr-8 sm:pr-0">
                {selectedStaffProfile.avatar ? (
                  <img
                    src={selectedStaffProfile.avatar}
                    alt={selectedStaffProfile.fullName}
                    className="w-14 h-14 rounded-2xl object-cover bg-slate-100 dark:bg-slate-800 flex-shrink-0 border border-slate-100 dark:border-slate-700 shadow-2xs"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-100 dark:border-indigo-800/60 flex items-center justify-center font-bold text-indigo-700 dark:text-indigo-300 text-lg flex-shrink-0 shadow-2xs">
                    {selectedStaffProfile.fullName.charAt(0)}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 leading-tight truncate">
                      {selectedStaffProfile.fullName}
                    </h3>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#d1fae5] dark:bg-emerald-950/60 text-[#065f46] dark:text-emerald-400 border border-emerald-200/60 dark:border-emerald-800/60 flex-shrink-0">
                      {selectedStaffProfile.employmentStatus}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                        formatAuthorityBadge(getStaffAuthorities(selectedStaffProfile)).className
                      }`}
                    >
                      {formatAuthorityBadge(getStaffAuthorities(selectedStaffProfile)).label}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-normal mt-1 truncate">
                    Login ID: <strong className="font-mono text-slate-700 dark:text-slate-200">{selectedStaffProfile.loginId || selectedStaffProfile.staffId}</strong> • {selectedStaffProfile.designation}
                  </p>
                </div>
              </div>

              <div className="flex flex-col items-end gap-2 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedStaffProfile(null);
                    setIsEditingProfile(false);
                  }}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1 rounded-lg transition-colors cursor-pointer self-end -mr-1"
                  aria-label="Close"
                >
                  <X className="w-5 h-5" />
                </button>
                <div className="hidden sm:flex items-center gap-2">
                  {isInstAdmin && (
                    <button
                      type="button"
                      onClick={() => handleOpenAuthorityModal(selectedStaffProfile)}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/70 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Authority & Login ID</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleStartEdit(selectedStaffProfile)}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#3b52d4] hover:bg-[#3144b5] text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit Profile</span>
                  </button>
                  {canDeleteStaff && (
                    <button
                      type="button"
                      onClick={() => setStaffToDelete(selectedStaffProfile)}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/70 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Navigation Tabs */}
            <div className="px-5 sm:px-6 flex items-center gap-6 sm:gap-7 border-b border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-medium overflow-x-auto">
              {(['overview', 'schedule', 'performance', 'activity'] as const).map(tab => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setActiveModalTab(tab);
                    setIsEditingProfile(false);
                  }}
                  className={`pb-2.5 cursor-pointer transition-colors whitespace-nowrap capitalize ${
                    activeModalTab === tab && !isEditingProfile
                      ? 'text-[#3b52d4] dark:text-indigo-400 font-bold border-b-2 border-[#3b52d4] dark:border-indigo-400 -mb-px'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tab === 'activity' ? 'Activity History' : tab}
                </button>
              ))}
            </div>

            {/* Scrollable Content Body */}
            <div className="flex-1 overflow-y-auto">
              {isEditingProfile ? (
                <form onSubmit={handleSaveEdit} className="p-5 sm:p-6 space-y-4 text-xs">
                  <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                    <h4 className="font-bold text-slate-900 dark:text-slate-100 text-sm">Edit Staff Information</h4>
                    <span className="text-slate-400 dark:text-slate-500 text-xs">
                      Login ID: {selectedStaffProfile.loginId || selectedStaffProfile.staffId}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Full Name</label>
                      <input
                        type="text"
                        value={editForm.fullName || ''}
                        onChange={e => setEditForm(prev => ({ ...prev, fullName: e.target.value }))}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100"
                        required
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Designation / Title</label>
                      <input
                        type="text"
                        value={editForm.designation || ''}
                        onChange={e => setEditForm(prev => ({ ...prev, designation: e.target.value }))}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Department</label>
                      <input
                        type="text"
                        value={editForm.department || ''}
                        onChange={e => setEditForm(prev => ({ ...prev, department: e.target.value }))}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Employment Status</label>
                      <select
                        value={editForm.employmentStatus || 'Full-Time'}
                        onChange={e => setEditForm(prev => ({ ...prev, employmentStatus: e.target.value as any }))}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100"
                      >
                        <option value="Full-Time">Full-Time</option>
                        <option value="Part-Time">Part-Time</option>
                        <option value="On Leave">On Leave</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Email</label>
                      <input
                        type="email"
                        value={editForm.email || ''}
                        onChange={e => setEditForm(prev => ({ ...prev, email: e.target.value }))}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Phone</label>
                      <input
                        type="text"
                        value={editForm.phone || ''}
                        onChange={e => setEditForm(prev => ({ ...prev, phone: e.target.value }))}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setIsEditingProfile(false)}
                      className="px-4 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 bg-[#3b52d4] hover:bg-[#3144b5] text-white rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      Save Changes
                    </button>
                  </div>
                </form>
              ) : activeModalTab === 'overview' ? (
                <div className="p-5 sm:p-6 space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                    <div className="md:col-span-7">
                      <h4 className="font-bold text-slate-900 dark:text-slate-100 text-sm mb-2.5">
                        Professional & Authority Info
                      </h4>
                      <div className="bg-[#f8fafc] dark:bg-slate-800/60 rounded-2xl p-4 sm:p-5 border border-slate-100 dark:border-slate-800 space-y-3.5">
                        <div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">Class In-Charge Of</div>
                          <div className="flex flex-wrap items-center gap-2 mt-1.5">
                            {getInChargeClassesForStaff(selectedStaffProfile).length > 0 ? (
                              getInChargeClassesForStaff(selectedStaffProfile).map((cls, i) => (
                                <span
                                  key={i}
                                  className="px-3 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-bold"
                                >
                                  In-Charge: {cls}
                                </span>
                              ))
                            ) : (
                              <span className="text-xs text-slate-400 dark:text-slate-500">
                                Not assigned as Class In-Charge yet
                              </span>
                            )}
                          </div>
                        </div>

                        <div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">Assigned Subjects</div>
                          <div className="flex flex-wrap items-center gap-2 mt-1.5">
                            {selectedStaffProfile.assignedSubjects.length > 0 ? (
                              selectedStaffProfile.assignedSubjects.map((sub, i) => (
                                <span
                                  key={i}
                                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#e0e7ff]/70 dark:bg-indigo-950/60 text-[#3730a3] dark:text-indigo-300 text-xs font-medium border border-indigo-100 dark:border-indigo-800/60"
                                >
                                  <span>{sub}</span>
                                </span>
                              ))
                            ) : (
                              <span className="text-xs text-slate-400 dark:text-slate-500">None assigned</span>
                            )}
                          </div>
                        </div>

                        <div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">Academic Qualifications</div>
                          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 mt-1">
                            {selectedStaffProfile.qualification}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="md:col-span-5">
                      <h4 className="font-bold text-slate-900 dark:text-slate-100 text-sm mb-2.5">
                        Account & Contact Details
                      </h4>
                      <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 space-y-2.5 text-xs">
                        <div>
                          <span className="text-slate-400 dark:text-slate-500 block text-[11px]">Login ID</span>
                          <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                            {selectedStaffProfile.loginId || selectedStaffProfile.staffId}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400 dark:text-slate-500 block text-[11px]">Department</span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {selectedStaffProfile.department}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400 dark:text-slate-500 block text-[11px]">Email</span>
                          <span className="text-slate-700 dark:text-slate-300">{selectedStaffProfile.email}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 dark:text-slate-500 block text-[11px]">Phone</span>
                          <span className="font-mono text-slate-700 dark:text-slate-300">
                            {selectedStaffProfile.phone}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : activeModalTab === 'schedule' ? (
                <div className="p-5 sm:p-6 space-y-4 text-xs">
                  <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden bg-white dark:bg-slate-800/60">
                    <table className="w-full text-left text-xs divide-y divide-slate-100 dark:divide-slate-800">
                      <thead className="bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-semibold">
                        <tr>
                          <th className="py-2.5 px-3">Day</th>
                          <th className="py-2.5 px-3">Time</th>
                          <th className="py-2.5 px-3">Class</th>
                          <th className="py-2.5 px-3">Subject</th>
                          <th className="py-2.5 px-3">Room / Lab</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
                        {selectedStaffTimetable.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-6 text-center text-slate-400 dark:text-slate-500">
                              No teaching timetable slots scheduled for this staff member yet.
                            </td>
                          </tr>
                        ) : (
                          selectedStaffTimetable.map(slot => (
                            <tr key={slot.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/50">
                              <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-slate-100">{slot.day}</td>
                              <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-400">
                                {slot.startTime} - {slot.endTime}
                              </td>
                              <td className="py-2.5 px-3">{slot.className}</td>
                              <td className="py-2.5 px-3 font-medium text-indigo-700 dark:text-indigo-300">{slot.subject}</td>
                              <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400">{slot.room}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : activeModalTab === 'performance' ? (
                <div className="p-5 sm:p-6 space-y-4 text-xs">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-100 dark:border-slate-800 text-center">
                      <div className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                        {selectedStaffProfile.assignedClasses.length}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-medium">Assigned Classes</div>
                    </div>
                    <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-100 dark:border-slate-800 text-center">
                      <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                        {selectedStaffProfile.assignedSubjects.length}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-medium">Assigned Subjects</div>
                    </div>
                    <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-100 dark:border-slate-800 text-center">
                      <div className="text-2xl font-bold text-indigo-600 dark:text-indigo-400">
                        {selectedStaffTimetable.length}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-medium">Scheduled Periods</div>
                    </div>
                    <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-100 dark:border-slate-800 text-center">
                      <div className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                        {calculateAttendanceStats(selectedStaffAttendance).percentage}%
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-medium">Attendance Rate</div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-5 sm:p-6 space-y-3.5 text-xs">
                  {selectedStaffAuditLogs.length === 0 ? (
                    <div className="p-4 text-center text-slate-400 dark:text-slate-500 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-100 dark:border-slate-800">
                      No recent activity recorded for this staff member.
                    </div>
                  ) : (
                    selectedStaffAuditLogs.map(log => (
                      <div
                        key={log.id}
                        className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3"
                      >
                        <div>
                          <div className="font-semibold text-slate-800 dark:text-slate-200">{log.targetRecord}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{log.details}</div>
                        </div>
                        <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono whitespace-nowrap">
                          {log.timestamp}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 sm:px-6 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900">
              <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                <span>Active Campus Personnel Record</span>
              </div>
              <div className="flex items-center gap-2.5 justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedStaffProfile(null);
                    setIsEditingProfile(false);
                  }}
                  className="px-4 py-2 bg-slate-600 hover:bg-slate-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Close Profile
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSchedule}
                  className="px-4 py-2 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Export Schedule CSV
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ADD NEW ADMIN / TEACHER / STAFF MODAL */}
      {addModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Add Admin, Teacher or Staff Member"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setAddModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-xl overflow-hidden animate-in fade-in"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-4 sm:p-5 bg-slate-900 dark:bg-slate-950 text-white flex items-center justify-between border-b border-slate-800">
              <div>
                <h3 className="text-sm sm:text-base font-bold">
                  Add Admin, Teacher, or Staff & Create Login ID
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  Assign single or combined authority (e.g. Teacher + Admin) and generate Login ID
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateStaff} className="p-4 sm:p-6 space-y-4 text-xs max-h-[82vh] overflow-y-auto">
              {/* STEP 1: SELECT AUTHORITIES */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-900 dark:text-slate-100 text-xs flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    <span>1. Select Authority (Can select multiple, e.g. Teacher + Admin)</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const dual: StaffAuthority[] = ['teacher', 'admin'];
                      setSelectedAuthorities(dual);
                      setCustomLoginId(generateSuggestedLoginId(dual));
                    }}
                    className="px-2 py-0.5 rounded bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300 font-bold text-[10px] hover:bg-purple-200 cursor-pointer"
                  >
                    + Dual: Teacher & Admin
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(
                    [
                      {
                        id: 'teacher',
                        label: 'Teacher Authority',
                        sub: 'Teach classes, Class In-Charge, Marks & Attendance',
                      },
                      {
                        id: 'admin',
                        label: 'Admin Authority',
                        sub: 'Full Institutional Admin control across campus',
                      },
                      {
                        id: 'staff',
                        label: 'Staff Authority',
                        sub: 'Registrar, Admissions, Fee Desk & Operations',
                      },
                    ] as const
                  ).map(item => {
                    const active = selectedAuthorities.includes(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          const next = selectedAuthorities.includes(item.id)
                            ? selectedAuthorities.length > 1
                              ? selectedAuthorities.filter(a => a !== item.id)
                              : selectedAuthorities
                            : [...selectedAuthorities, item.id];
                          setSelectedAuthorities(next);
                          setCustomLoginId(generateSuggestedLoginId(next));
                        }}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                          active
                            ? 'border-indigo-600 bg-indigo-50/90 dark:bg-indigo-950/80 dark:border-indigo-500 ring-1 ring-indigo-500/30'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-900 dark:text-slate-100">{item.label}</span>
                          <span
                            className={`w-4 h-4 rounded flex items-center justify-center border ${
                              active
                                ? 'bg-indigo-600 border-indigo-600 text-white'
                                : 'border-slate-300 dark:border-slate-600'
                            }`}
                          >
                            {active && <Check className="w-3 h-3" />}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                          {item.sub}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* STEP 2: LOGIN ID & CREDENTIALS */}
              <div className="p-3.5 rounded-xl bg-indigo-50/40 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/60 space-y-3">
                <div className="font-bold text-slate-900 dark:text-slate-100 text-xs flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>2. Create Login ID & Password</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Unique Auto-Generated ID (School #{currentSchoolNumber} Series)
                    </label>
                    <div className="flex gap-1.5 items-center">
                      <input
                        type="text"
                        readOnly
                        value={customLoginId || generateSuggestedLoginId(selectedAuthorities)}
                        className="w-full px-3 py-2 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-mono font-bold cursor-not-allowed"
                      />
                      <span className="px-2 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold shrink-0">
                        Unique
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                      Auto-generated for School #{currentSchoolNumber} ({currentSchoolNumber}01–{currentSchoolNumber}99, then {currentSchoolNumber}100+)
                    </p>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-semibold text-slate-700 dark:text-slate-300">
                        Initial Password (Optional)
                      </label>
                      <button
                        type="button"
                        onClick={() => setStaffPassword(generateSecureTempPassword(fullName))}
                        className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Auto Generate Password</span>
                      </button>
                    </div>
                    <input
                      type="text"
                      value={staffPassword}
                      onChange={e => setStaffPassword(e.target.value)}
                      placeholder={`Auto-generated if blank (${MIN_PASSWORD_LENGTH}+ chars)`}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono"
                    />
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                      Leave blank to auto-generate a readable one-time password (e.g. Name.4829).
                    </p>
                  </div>
                </div>
              </div>

              {/* STEP 3: PERSONAL & ACADEMIC DETAILS */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Full Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={e => setFullName(e.target.value)}
                    placeholder="e.g. Prof. Ahmed Khan"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Designation / Title
                  </label>
                  <select
                    value={designation}
                    onChange={e => setDesignation(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  >
                    <option value="Senior Instructor">Senior Instructor</option>
                    <option value="Junior Instructor">Junior Instructor</option>
                    <option value="Subject Specialist">Subject Specialist</option>
                    <option value="Head of Department (HOD)">Head of Department (HOD)</option>
                    <option value="Academic Coordinator">Academic Coordinator</option>
                    <option value="Principal">Principal</option>
                    <option value="Vice Principal">Vice Principal</option>
                    <option value="Campus Administrator">Campus Administrator</option>
                    <option value="Senior Teacher & Co-Admin">Senior Teacher & Co-Admin</option>
                    <option value="Lab Instructor">Lab Instructor</option>
                    <option value="Registrar / Admission Officer">Registrar / Admission Officer</option>
                    <option value="Accountant / Fee Officer">Accountant / Fee Officer</option>
                    <option value="__custom__">Custom (Write by myself...)</option>
                  </select>
                  {designation === '__custom__' && (
                    <input
                      type="text"
                      required
                      value={customDesignation}
                      onChange={e => setCustomDesignation(e.target.value)}
                      placeholder="Write custom designation / title..."
                      className="w-full mt-2 px-3 py-2 rounded-lg border border-indigo-400 dark:border-indigo-500 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                    />
                  )}
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Department
                  </label>
                  <select
                    value={department}
                    onChange={e => setDepartment(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  >
                    <option value="Mathematics">Mathematics</option>
                    <option value="Computer Science">Computer Science</option>
                    <option value="Biology">Biology</option>
                    <option value="Physics">Physics</option>
                    <option value="Chemistry">Chemistry</option>
                    <option value="Urdu">Urdu</option>
                    <option value="English">English</option>
                    <option value="Islamiyat">Islamiyat</option>
                    <option value="Pak Study">Pak Study</option>
                    <option value="General Science">General Science</option>
                    <option value="Administration & Leadership">Administration & Leadership</option>
                    <option value="Student Affairs & Registry">Student Affairs & Registry</option>
                    <option value="Bursary & Accounts">Bursary & Accounts</option>
                    <option value="__custom__">Custom (Write by myself...)</option>
                  </select>
                  {department === '__custom__' && (
                    <input
                      type="text"
                      required
                      value={customDepartment}
                      onChange={e => setCustomDepartment(e.target.value)}
                      placeholder="Write custom department..."
                      className="w-full mt-2 px-3 py-2 rounded-lg border border-indigo-400 dark:border-indigo-500 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                    />
                  )}
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="Optional (auto-generated if blank)"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Phone</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    placeholder="+92 300 1234567"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              {/* Teaching & Class In-Charge Fields (shown whenever 'teacher' authority is selected) */}
              {selectedAuthorities.includes('teacher') && (
                <div className="p-3.5 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/60 space-y-3">
                  <div className="font-bold text-emerald-900 dark:text-emerald-300 text-xs flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>3. Teaching & Class In-Charge Assignment</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Assign as Class In-Charge of Class (Optional)
                      </label>
                      <select
                        value={inChargeClassId}
                        onChange={e => setInChargeClassId(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                      >
                        <option value="">Do not assign as Class In-Charge yet</option>
                        {instClasses.map(c => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.room}) {c.classTeacherName && c.classTeacherName !== 'Unassigned' ? `• Current: ${c.classTeacherName}` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Primary Subject Taught
                      </label>
                      <input
                        type="text"
                        value={assignedSubject}
                        onChange={e => setAssignedSubject(e.target.value)}
                        placeholder="e.g. Mathematics"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Weekly Periods
                      </label>
                      <input
                        type="number"
                        value={weeklyPeriods}
                        onChange={e => setWeeklyPeriods(Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-xl font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl shadow-sm cursor-pointer"
                >
                  Create Account & Generate Login ID
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CREATED / UPDATED STAFF CREDENTIALS MODAL */}
      {createdStaffCreds && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="created-staff-title"
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in"
          onClick={() => setCreatedStaffCreds(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-5 bg-gradient-to-r from-indigo-700 to-indigo-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                </div>
                <div>
                  <h3 id="created-staff-title" className="text-sm font-bold">
                    Login ID & Authority Provisioned
                  </h3>
                  <p className="text-xs text-indigo-200">Official Campus Login Credentials</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCreatedStaffCreds(null)}
                className="text-white/70 hover:text-white cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4 text-xs">
              <p className="text-slate-600 dark:text-slate-400">
                Credentials and authorities for{' '}
                <strong className="text-slate-900 dark:text-slate-100">{createdStaffCreds.fullName}</strong> are active. They can sign in using either their <strong>Login ID</strong> or <strong>Email</strong>:
              </p>

              <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400 text-[11px] font-medium">Login ID:</span>
                  <span className="font-mono font-bold text-indigo-600 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 px-2 py-0.5 rounded border border-indigo-200 dark:border-indigo-800 text-xs">
                    {createdStaffCreds.loginId}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400 text-[11px] font-medium">Login Email:</span>
                  <span className="font-mono font-bold text-slate-800 dark:text-slate-100 text-xs">
                    {createdStaffCreds.email}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400 text-[11px] font-medium">
                    One-Time Password:
                  </span>
                  {createdStaffCreds.password ? (
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800 text-xs">
                      {createdStaffCreds.password}
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 italic">
                      Existing password retained
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400 text-[11px] font-medium">Granted Authorities:</span>
                  <span className="uppercase font-bold text-purple-600 dark:text-purple-300">
                    {createdStaffCreds.authorities.join(' + ')}
                  </span>
                </div>
                {createdStaffCreds.inChargeClass && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400 text-[11px] font-medium">Class In-Charge:</span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">
                      {createdStaffCreds.inChargeClass}
                    </span>
                  </div>
                )}
              </div>

              {createdStaffCreds.password && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/60 rounded-lg px-3 py-2">
                  Copy and share this temporary password now. Passwords are stored hashed and cannot be retrieved again after closing this window.
                </p>
              )}

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    const lines = [
                      'Campus Login Credentials',
                      `Name: ${createdStaffCreds.fullName}`,
                      `Login ID: ${createdStaffCreds.loginId}`,
                      `Email: ${createdStaffCreds.email}`,
                      ...(createdStaffCreds.password
                        ? [`Temporary Password: ${createdStaffCreds.password}`]
                        : []),
                      `Authority: ${createdStaffCreds.authorities.join(' + ').toUpperCase()}`,
                    ];
                    navigator.clipboard.writeText(lines.join('\n'));
                    setCopiedCreds(true);
                    setTimeout(() => setCopiedCreds(false), 2000);
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900 font-semibold border border-indigo-200 dark:border-indigo-800/60 transition-colors cursor-pointer"
                >
                  {copiedCreds ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span>Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>Copy Credentials</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setCreatedStaffCreds(null)}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold transition-colors cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE TEACHER / STAFF MODAL */}
      {staffToDelete && (() => {
        const assignedInChargeClasses = getInChargeClassesForStaff(staffToDelete);
        const linkedTimetableCount = timetable.filter(
          slot =>
            slot.institutionId === staffToDelete.institutionId &&
            (slot.teacherId === staffToDelete.id ||
              slot.teacherId === staffToDelete.staffId ||
              slot.teacherName.trim().toLowerCase() === staffToDelete.fullName.trim().toLowerCase())
        ).length;

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Confirm Delete Staff Member"
            className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
            onClick={() => setStaffToDelete(null)}
          >
            <div
              className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md overflow-hidden"
              onClick={e => e.stopPropagation()}
            >
              <div className="px-6 py-4 bg-rose-600 text-white flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <AlertTriangle className="w-5 h-5" />
                  <div>
                    <h3 className="text-sm font-bold">Delete Teacher / Staff</h3>
                    <p className="text-xs text-rose-100">Permanent faculty & account removal</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setStaffToDelete(null)}
                  className="text-white/80 hover:text-white cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4 text-xs">
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Are you sure you want to permanently delete{' '}
                  <strong className="text-slate-900 dark:text-white">{staffToDelete.fullName}</strong>{' '}
                  (<span className="font-mono">{staffToDelete.loginId || staffToDelete.staffId}</span>,{' '}
                  {staffToDelete.designation})?
                </p>

                <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-800 dark:text-rose-200 space-y-1.5">
                  <p className="font-bold">Affected assignments to be cleared:</p>
                  <ul className="list-disc list-inside space-y-0.5 text-[11px]">
                    <li>
                      Class In-Charge assignments:{' '}
                      <strong>
                        {assignedInChargeClasses.length > 0
                          ? assignedInChargeClasses.join(', ')
                          : 'None'}
                      </strong>
                    </li>
                    <li>
                      Assigned classes:{' '}
                      <strong>
                        {staffToDelete.assignedClasses.length > 0
                          ? staffToDelete.assignedClasses.join(', ')
                          : 'None'}
                      </strong>
                    </li>
                    <li>
                      Linked timetable slots to unassign: <strong>{linkedTimetableCount}</strong>
                    </li>
                    <li>Staff profile and Firestore portal account will be removed</li>
                  </ul>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setStaffToDelete(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isDeletingStaff}
                    onClick={handleConfirmDeleteStaff}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold shadow-xs cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{isDeletingStaff ? 'Deleting...' : 'Delete Staff'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
