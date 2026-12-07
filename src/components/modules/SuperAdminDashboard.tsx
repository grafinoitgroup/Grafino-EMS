import React, { useState, useMemo, useEffect } from 'react';
import { useEMS } from '../../context/EMSContext';
import {
  useAuth,
  UserProfile,
  generateSecureTempPassword,
  MIN_PASSWORD_LENGTH,
  validatePasswordStrength,
} from '../../context/AuthContext';
import { Institution, InstitutionType } from '../../types';
import {
  ShieldCheck,
  Building2,
  Users,
  GraduationCap,
  Activity,
  Plus,
  Power,
  CheckCircle2,
  History,
  X,
  Key,
  Mail,
  UserCheck,
  UserX,
  Search,
  ArrowRight,
  Copy,
  Check,
  Eye,
  EyeOff,
  RefreshCw,
  Trash2,
  AlertTriangle,
  Send,
  Calendar,
  Clock,
  CreditCard,
  CalendarPlus,
  Save,
} from 'lucide-react';
import {
  addMonthsToIsoDate,
  calculateExtendedSubscription,
  computeCampusSubscriptionMetrics,
  formatCampusDate,
  toLocalIsoDate,
} from '../../utils/campusSubscription';

interface SuperAdminDashboardProps {
  activeView?: 'overview' | 'institutions';
  onNavigate?: (module: string) => void;
}

export const SuperAdminDashboard: React.FC<SuperAdminDashboardProps> = ({
  activeView = 'overview',
  onNavigate,
}) => {
  const {
    institutions,
    createInstitution,
    updateInstitutionSubscription,
    deleteInstitution,
    toggleInstitutionStatus,
    setCurrentInstitutionId,
    auditLogs,
    logAudit,
    addToast,
    generateUniqueEntityId,
    getInstitutionNumber,
    currentRole,
  } = useEMS();

  const {
    userProfile,
    createInstitutionalAdmin,
    institutionalAdmins,
    toggleUserStatus,
    deleteUserAccount,
    sendPasswordResetToUser,
  } = useAuth();

  // Modals state
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [selectedInstDetails, setSelectedInstDetails] = useState<Institution | null>(null);
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [adminToDelete, setAdminToDelete] = useState<UserProfile | null>(null);
  const [busyAdminUid, setBusyAdminUid] = useState<string | null>(null);

  // Live reference to the inspected institution so subscription edits reflect immediately
  const activeDetailsInst = useMemo(() => {
    if (!selectedInstDetails) return null;
    return institutions.find(i => i.id === selectedInstDetails.id) || selectedInstDetails;
  }, [selectedInstDetails, institutions]);

  // Subscription editor state inside Inspect Details modal
  const [subPriceInput, setSubPriceInput] = useState<string>('');
  const [subPlanInput, setSubPlanInput] = useState<string>('Monthly Plan');
  const [subStartInput, setSubStartInput] = useState<string>('');
  const [subExpiryInput, setSubExpiryInput] = useState<string>('');
  const [customExtendMonths, setCustomExtendMonths] = useState<string>('1');

  useEffect(() => {
    if (!activeDetailsInst) return;
    const metrics = computeCampusSubscriptionMetrics(activeDetailsInst);
    setSubPriceInput(
      activeDetailsInst.subscriptionMonthlyPrice !== undefined
        ? String(activeDetailsInst.subscriptionMonthlyPrice)
        : ''
    );
    setSubPlanInput(activeDetailsInst.subscriptionPlan || 'Monthly Plan');
    setSubStartInput(metrics.startDateIso || toLocalIsoDate(new Date()));
    setSubExpiryInput(metrics.expiresAtIso || '');
  }, [
    activeDetailsInst?.id,
    activeDetailsInst?.subscriptionMonthlyPrice,
    activeDetailsInst?.subscriptionPlan,
    activeDetailsInst?.subscriptionStartDate,
    activeDetailsInst?.subscriptionExpiresAt,
  ]);

  // Directory filters (for independent Institutions Directory page)
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [adminSearchQuery, setAdminSearchQuery] = useState('');

  const campusAdminsList = useMemo(
    () => institutionalAdmins.filter(a => a.role !== 'super_admin'),
    [institutionalAdmins]
  );

  const filteredCampusAdmins = useMemo(() => {
    const q = adminSearchQuery.trim().toLowerCase();
    if (!q) return campusAdminsList;
    return campusAdminsList.filter(admin => {
      const campus = institutions.find(i => i.id === admin.institutionId);
      const campusName = (campus?.name || admin.institutionName || '').toLowerCase();
      const campusCode = (campus?.code || '').toLowerCase();
      return (
        (admin.displayName || '').toLowerCase().includes(q) ||
        (admin.email || '').toLowerCase().includes(q) ||
        (admin.loginId || '').toLowerCase().includes(q) ||
        campusName.includes(q) ||
        campusCode.includes(q)
      );
    });
  }, [campusAdminsList, adminSearchQuery, institutions]);

  // Copy feedback for admin credentials
  const [copiedAdminUid, setCopiedAdminUid] = useState<string | null>(null);
  const [isProvisioning, setIsProvisioning] = useState(false);

  // One-time provisioned admin credentials modal
  const [provisionedAdminCreds, setProvisionedAdminCreds] = useState<{
    name: string;
    email: string;
    loginId: string;
    campusName: string;
    temporaryPassword: string;
  } | null>(null);
  const [copiedNewAdmin, setCopiedNewAdmin] = useState(false);

  // Institutional Admin creation form state
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [campusMode, setCampusMode] = useState<'existing' | 'new'>(
    institutions.length > 0 ? 'existing' : 'new'
  );
  const [adminInstId, setAdminInstId] = useState('');

  // Inline new campus fields when creating admin + new campus together
  const [inlineInstName, setInlineInstName] = useState('');
  const [inlineInstCode, setInlineInstCode] = useState('');
  const [inlineInstType, setInlineInstType] = useState<InstitutionType>('School');
  const [inlineInstCurriculum, setInlineInstCurriculum] = useState('National Curriculum Framework (NCF)');
  const [inlineInstAddress, setInlineInstAddress] = useState('');

  // Standalone Provision Campus Form state
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [type, setType] = useState<InstitutionType>('School');
  const [curriculum, setCurriculum] = useState('National Curriculum Framework (NCF)');
  const [activeYear, setActiveYear] = useState('2026-2027');
  const [activeTerm, setActiveTerm] = useState('Fall Term');
  const [currency, setCurrency] = useState('PKR');
  const [address, setAddress] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [newSubMonthlyPrice, setNewSubMonthlyPrice] = useState('');
  const [newSubInitialMonths, setNewSubInitialMonths] = useState('1');

  // Close topmost modal on Escape key
  useEffect(() => {
    const anyOpen =
      Boolean(adminToDelete) ||
      Boolean(provisionedAdminCreds) ||
      adminModalOpen ||
      createModalOpen ||
      Boolean(selectedInstDetails);
    if (!anyOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (adminToDelete) {
        setAdminToDelete(null);
      } else if (provisionedAdminCreds) {
        setProvisionedAdminCreds(null);
      } else if (adminModalOpen) {
        setAdminModalOpen(false);
      } else if (createModalOpen) {
        setCreateModalOpen(false);
      } else if (selectedInstDetails) {
        setSelectedInstDetails(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [adminToDelete, provisionedAdminCreds, adminModalOpen, createModalOpen, selectedInstDetails]);

  const handleToggleAdminStatus = async (admin: UserProfile) => {
    if (admin.role === 'super_admin' || busyAdminUid) return;
    setBusyAdminUid(admin.uid);
    try {
      const res = await toggleUserStatus(admin.uid);
      if (!res.success) {
        addToast({
          type: 'error',
          title: 'Status Update Failed',
          message: res.error || 'Could not update administrator status.',
        });
        return;
      }
      const nextLabel = res.status === 'deactivated' ? 'Deactivated' : 'Active';
      logAudit(
        'UPDATE',
        'Super Admin',
        `Admin ${admin.displayName} (${admin.email})`,
        `Administrator account status changed to ${nextLabel}.`,
        admin.institutionId
      );
      addToast({
        type: res.status === 'deactivated' ? 'warning' : 'success',
        title: res.status === 'deactivated' ? 'Admin Deactivated' : 'Admin Activated',
        message:
          res.status === 'deactivated'
            ? `${admin.displayName} has been deactivated and blocked from signing in.`
            : `${admin.displayName} has been reactivated and can sign in again.`,
      });
    } finally {
      setBusyAdminUid(null);
    }
  };

  const handleSendAdminPasswordReset = async (admin: UserProfile) => {
    if (!admin.email || busyAdminUid) return;
    setBusyAdminUid(admin.uid);
    try {
      const res = await sendPasswordResetToUser(admin.email);
      if (!res.success) {
        addToast({
          type: 'error',
          title: 'Password Reset Failed',
          message: res.error || 'Could not send password reset email.',
        });
        return;
      }
      logAudit(
        'UPDATE',
        'Super Admin',
        `Admin ${admin.displayName} (${admin.email})`,
        `Sent password reset email to ${admin.email}.`,
        admin.institutionId
      );
      addToast({
        type: 'success',
        title: 'Password Reset Email Sent',
        message: res.message || `Password reset link sent to ${admin.email}`,
      });
    } finally {
      setBusyAdminUid(null);
    }
  };

  const handleConfirmDeleteAdmin = async () => {
    if (!adminToDelete || busyAdminUid) return;
    const target = adminToDelete;
    const campusLabel =
      institutions.find(i => i.id === target.institutionId)?.name ||
      target.institutionName ||
      target.institutionId ||
      'Assigned Campus';
    setBusyAdminUid(target.uid);
    try {
      const res = await deleteUserAccount(target.uid);
      if (!res.success) {
        addToast({
          type: 'error',
          title: 'Delete Failed',
          message: res.error || 'Could not delete administrator account.',
        });
        return;
      }
      logAudit(
        'DELETE',
        'Super Admin',
        `Admin ${target.displayName} (${target.email})`,
        `Deleted institutional admin account for ${campusLabel}.`,
        target.institutionId
      );
      addToast({
        type: 'warning',
        title: 'Admin Account Deleted',
        message: `${target.displayName} (${target.email}) has been removed.`,
      });
      setAdminToDelete(null);
    } finally {
      setBusyAdminUid(null);
    }
  };

  // Open Admin Modal helper
  const handleOpenAdminModal = (preselectedInstId?: string) => {
    if (preselectedInstId) {
      setCampusMode('existing');
      setAdminInstId(preselectedInstId);
    } else if (institutions.length > 0) {
      setCampusMode('existing');
      setAdminInstId(institutions[0].id);
    } else {
      setCampusMode('new');
      setAdminInstId('');
    }
    setAdminPassword('');
    setAdminModalOpen(true);
  };

  // Generate readable name-based password meeting 8+ char policy
  const handleGeneratePassword = () => {
    const selectedCampusName =
      campusMode === 'new'
        ? inlineInstName
        : institutions.find(i => i.id === adminInstId)?.name || '';
    setAdminPassword(generateSecureTempPassword(adminName || selectedCampusName));
    setShowAdminPassword(true);
  };

  // Copy non-secret admin login reference (never copies plaintext password)
  const handleCopyAdminSummary = (
    uid: string,
    nameStr: string,
    emailStr: string,
    loginIdStr: string | undefined,
    campusName: string
  ) => {
    navigator.clipboard.writeText(
      `Institutional Admin Account\nCampus: ${campusName}\nName: ${nameStr}\nLogin ID: ${loginIdStr || 'Assigned via Email'}\nLogin Email: ${emailStr}`
    );
    setCopiedAdminUid(uid);
    setTimeout(() => setCopiedAdminUid(null), 2000);
  };

  // Total metrics
  const totalEnrolled = institutions.reduce((sum, i) => sum + i.totalStudents, 0);
  const totalStaffCount = institutions.reduce((sum, i) => sum + i.totalStaff, 0);
  const activeCount = institutions.filter(i => i.status === 'active').length;

  // Filtered institutions for the detailed Institutions Directory page
  const filteredInstitutions = useMemo(() => {
    return institutions.filter(inst => {
      const q = searchQuery.toLowerCase().trim();
      const matchSearch =
        !q ||
        inst.name.toLowerCase().includes(q) ||
        inst.code.toLowerCase().includes(q) ||
        inst.curriculum.toLowerCase().includes(q) ||
        inst.email.toLowerCase().includes(q) ||
        inst.address.toLowerCase().includes(q);
      const matchType = typeFilter === 'All' || inst.type === typeFilter;
      const matchStatus = statusFilter === 'All' || inst.status === statusFilter;
      return matchSearch && matchType && matchStatus;
    });
  }, [institutions, searchQuery, typeFilter, statusFilter]);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isProvisioning || !name.trim() || !code.trim()) return;

    setIsProvisioning(true);
    try {
      const now = new Date();
      const todayIso = toLocalIsoDate(now);
      const parsedPrice = Number(newSubMonthlyPrice);
      const monthlyPrice =
        newSubMonthlyPrice.trim() !== '' && Number.isFinite(parsedPrice) && parsedPrice >= 0
          ? Math.round(parsedPrice)
          : 0;
      const initialMonths = Math.max(1, Math.min(60, parseInt(newSubInitialMonths, 10) || 1));
      const planLabel =
        initialMonths >= 12
          ? 'Annual Plan'
          : initialMonths >= 6
            ? 'Semi-Annual Plan'
            : initialMonths >= 3
              ? 'Quarterly Plan'
              : 'Monthly Plan';

      createInstitution({
        name: name.trim(),
        code: code.trim().toUpperCase(),
        type,
        curriculum: curriculum.trim() || 'Standard Curriculum',
        activeAcademicYear: activeYear.trim() || '2026-2027',
        activeTerm: activeTerm.trim() || 'Fall Term',
        currency: currency.trim() || 'PKR',
        status: 'active',
        address: address.trim() || 'Main Educational Campus',
        email: email.trim() || `info@${code.trim().toLowerCase()}.edu`,
        phone: phone.trim() || '+92 300 0000000',
        createdAt: now.toISOString(),
        createdBy: userProfile?.displayName || userProfile?.email || 'Super Admin',
        provisioningMethod: 'Direct Campus Provisioning',
        subscriptionPlan: planLabel,
        subscriptionMonthlyPrice: monthlyPrice,
        subscriptionStartDate: todayIso,
        subscriptionExpiresAt: addMonthsToIsoDate(todayIso, initialMonths),
      });

      setName('');
      setCode('');
      setAddress('');
      setEmail('');
      setPhone('');
      setNewSubMonthlyPrice('');
      setNewSubInitialMonths('1');
      setCreateModalOpen(false);
    } finally {
      setIsProvisioning(false);
    }
  };

  const handleSaveSubscriptionSettings = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDetailsInst) return;
    const rawPrice = subPriceInput.trim() === '' ? 0 : Number(subPriceInput);
    if (!Number.isFinite(rawPrice) || rawPrice < 0) {
      addToast({
        type: 'warning',
        title: 'Invalid Monthly Price',
        message: 'Please enter a valid non-negative monthly subscription amount.',
      });
      return;
    }
    if (subStartInput && subExpiryInput && subExpiryInput < subStartInput) {
      addToast({
        type: 'warning',
        title: 'Invalid Subscription Dates',
        message: 'Subscription expiry date cannot be earlier than the start date.',
      });
      return;
    }
    const res = updateInstitutionSubscription(activeDetailsInst.id, {
      subscriptionPlan: subPlanInput.trim() || 'Monthly Plan',
      subscriptionMonthlyPrice: Math.round(rawPrice),
      subscriptionStartDate: subStartInput || undefined,
      subscriptionExpiresAt: subExpiryInput || undefined,
      auditSummary: `Updated ${activeDetailsInst.name} subscription: ${activeDetailsInst.currency || 'PKR'} ${Math.round(rawPrice).toLocaleString()}/mo${subExpiryInput ? `, expires ${formatCampusDate(subExpiryInput)}` : ''}.`,
    });
    if (!res.success) {
      addToast({ type: 'error', title: 'Update Failed', message: res.message });
    }
  };

  const handleExtendSubscription = (monthsToAdd: number) => {
    if (!activeDetailsInst) return;
    const safeMonths = Math.max(1, Math.min(120, Math.trunc(monthsToAdd)));
    const calc = calculateExtendedSubscription(activeDetailsInst, safeMonths);
    const parsedPrice = subPriceInput.trim() === '' ? activeDetailsInst.subscriptionMonthlyPrice ?? 0 : Number(subPriceInput);
    const validPrice = Number.isFinite(parsedPrice) && parsedPrice >= 0 ? Math.round(parsedPrice) : activeDetailsInst.subscriptionMonthlyPrice ?? 0;

    const res = updateInstitutionSubscription(activeDetailsInst.id, {
      subscriptionPlan: subPlanInput.trim() || activeDetailsInst.subscriptionPlan || 'Monthly Plan',
      subscriptionMonthlyPrice: validPrice,
      subscriptionStartDate: calc.subscriptionStartDate,
      subscriptionExpiresAt: calc.subscriptionExpiresAt,
      recordExtension: true,
      auditSummary: `Extended ${activeDetailsInst.name} subscription by +${safeMonths} ${safeMonths === 1 ? 'month' : 'months'} (new expiry: ${formatCampusDate(calc.subscriptionExpiresAt)}).`,
    });
    if (!res.success) {
      addToast({ type: 'error', title: 'Extension Failed', message: res.message });
    }
  };

  const handleCreateAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isProvisioning || !adminName.trim() || !adminEmail.trim()) return;

    const cleanEmail = adminEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      addToast({
        type: 'warning',
        title: 'Invalid Email Address',
        message: 'Please enter a valid institutional email address before provisioning.',
      });
      return;
    }

    const isNewInst = campusMode === 'new' || institutions.length === 0;
    if (isNewInst && !inlineInstName.trim()) {
      addToast({
        type: 'warning',
        title: 'Campus Name Required',
        message: 'Please provide a name for the new campus before provisioning its administrator.',
      });
      return;
    }

    const requestedPassword = adminPassword.trim();
    if (requestedPassword) {
      const strengthErr = validatePasswordStrength(requestedPassword);
      if (strengthErr) {
        addToast({ type: 'warning', title: 'Weak Password', message: strengthErr });
        return;
      }
    }

    setIsProvisioning(true);
    let createdNewInstId: string | null = null;
    try {
      let targetInstitutionId = adminInstId;
      let targetInstitutionName = 'Assigned Campus';

      if (isNewInst) {
        const generatedCode =
          inlineInstCode.trim().toUpperCase() ||
          inlineInstName
            .trim()
            .split(/\s+/)
            .map(w => w[0])
            .join('')
            .toUpperCase()
            .slice(0, 4) +
            '-' +
            Math.floor(10 + Math.random() * 90);

        const now = new Date();
        const todayIso = toLocalIsoDate(now);
        const newInst = createInstitution({
          name: inlineInstName.trim(),
          code: generatedCode,
          type: inlineInstType,
          curriculum: inlineInstCurriculum.trim() || 'National Curriculum Framework (NCF)',
          activeAcademicYear: '2026-2027',
          activeTerm: 'Fall Term',
          currency: 'PKR',
          status: 'active',
          address: inlineInstAddress.trim() || 'Main Educational Campus',
          email: cleanEmail,
          phone: '+92 300 0000000',
          createdAt: now.toISOString(),
          createdBy: userProfile?.displayName || userProfile?.email || 'Super Admin',
          provisioningMethod: 'Admin + Campus Onboarding',
          subscriptionPlan: 'Monthly Plan',
          subscriptionMonthlyPrice: 0,
          subscriptionStartDate: todayIso,
          subscriptionExpiresAt: addMonthsToIsoDate(todayIso, 1),
        });
        createdNewInstId = newInst.id;
        targetInstitutionId = newInst.id;
        targetInstitutionName = newInst.name;
      } else {
        const targetInst = institutions.find(i => i.id === adminInstId) || institutions[0];
        if (!targetInst) return;
        targetInstitutionId = targetInst.id;
        targetInstitutionName = targetInst.name;
      }

      // Compute school number for targetInstitutionId (if newly created, it is institutions.length + 1)
      const schoolNum = isNewInst ? institutions.length + 1 : getInstitutionNumber(targetInstitutionId);
      const existingCountForSchool = institutionalAdmins.filter(a => a.institutionId === targetInstitutionId).length;
      const seq = existingCountForSchool + 1;
      const formattedSeq = seq < 100 ? `${schoolNum}${String(seq).padStart(2, '0')}` : `${schoolNum}${seq}`;
      const autoAdminId = isNewInst ? `ADM-${formattedSeq}` : generateUniqueEntityId('ADM', targetInstitutionId);

      const res = await createInstitutionalAdmin({
        name: adminName.trim(),
        email: cleanEmail,
        loginId: autoAdminId,
        staffId: autoAdminId,
        password: requestedPassword || undefined,
        institutionId: targetInstitutionId,
        institutionName: targetInstitutionName,
      });

      if (res.success) {
        addToast({
          type: 'success',
          title: 'Institutional Admin Provisioned',
          message: `${adminName.trim()} (ID: ${autoAdminId} • ${cleanEmail}) is now authorized to manage ${targetInstitutionName}.`,
        });
        setProvisionedAdminCreds({
          name: adminName.trim(),
          email: cleanEmail,
          loginId: autoAdminId,
          campusName: targetInstitutionName,
          temporaryPassword: res.temporaryPassword || requestedPassword,
        });
        setAdminName('');
        setAdminEmail('');
        setAdminPassword('');
        setInlineInstName('');
        setInlineInstCode('');
        setInlineInstAddress('');
        setAdminModalOpen(false);
      } else {
        // Roll back newly provisioned campus if admin provisioning failed to prevent orphaned tenants
        if (createdNewInstId) {
          deleteInstitution(createdNewInstId);
        }
        addToast({
          type: 'error',
          title: 'Provisioning Failed',
          message: res.error || 'Could not provision institutional admin.',
        });
      }
    } catch (err) {
      if (createdNewInstId) {
        deleteInstitution(createdNewInstId);
      }
      addToast({
        type: 'error',
        title: 'Provisioning Error',
        message: err instanceof Error ? err.message : 'Unexpected error while provisioning institutional admin.',
      });
    } finally {
      setIsProvisioning(false);
    }
  };

  if (currentRole !== 'super_admin') {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-rose-200 dark:border-rose-900/60 p-8 text-center max-w-lg mx-auto mt-8 shadow-xs">
        <ShieldCheck className="w-10 h-10 text-rose-500 mx-auto mb-3" />
        <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
          Platform Super Admin Access Required
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
          You do not have sufficient privileges to view or manage global platform tenants.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* =====================================================================
          VIEW 1: PLATFORM OVERVIEW (Simple Executive Summary)
         ===================================================================== */}
      {activeView === 'overview' && (
        <>
          {/* Platform KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs">
                <span>Total Institutions</span>
                <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tracking-tight font-mono">
                {institutions.length}
              </div>
              <div className="mt-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" />
                <span>{activeCount} active campus tenants</span>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs">
                <span>Global Enrollment</span>
                <GraduationCap className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tracking-tight font-mono">
                {totalEnrolled.toLocaleString()}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Across schools & colleges
              </div>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs">
                <span>Active Staff & Faculty</span>
                <Users className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white tracking-tight font-mono">
                {totalStaffCount.toLocaleString()}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Instructional & Admin
              </div>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs">
                <span>System Status</span>
                <Activity className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="mt-2 text-2xl font-bold text-emerald-700 dark:text-emerald-400 tracking-tight flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                <span className="text-xl">100% Operational</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                All database clusters healthy
              </div>
            </div>
          </div>

          {/* Simple Campus Overview Summary */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            <div className="p-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">Registered Campuses Overview</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Quick summary of active educational institutions. Open the directory for full configurations and details.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Provision New Campus</span>
                </button>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('institutions')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/60 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <span>Full Directory</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs divide-y divide-slate-200 dark:divide-slate-800">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3 px-4 sm:px-6">Institution</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Enrollment</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {institutions.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-10 text-center text-slate-400">
                        <Building2 className="w-7 h-7 mx-auto text-slate-300 dark:text-slate-600 mb-2" />
                        <p className="font-semibold text-slate-600 dark:text-slate-300 text-xs">No Campus Provisioned Yet</p>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Create an Institutional Admin or provision a new campus to get started.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    institutions.slice(0, 5).map((inst, idx) => {
                      const isActive = inst.status === 'active';
                      const schoolNum = idx + 1;
                      return (
                        <tr key={inst.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                          <td className="py-3 px-4 sm:px-6">
                            <div className="font-semibold text-slate-900 dark:text-white text-xs">{inst.name}</div>
                            <div className="text-[11px] font-mono text-slate-400">
                              {inst.code} • ID Series: #{schoolNum} ({schoolNum}01–{schoolNum}99, {schoolNum}100+)
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                              {inst.type}
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">
                            {inst.totalStudents.toLocaleString()} students
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                                isActive
                                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                  : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                              }`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-emerald-600' : 'bg-rose-600'}`} />
                              {inst.status}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Institutional Administrators Management */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            <div className="p-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">Institutional Administrators</h2>
                  {adminSearchQuery.trim() && (
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/60">
                      {filteredCampusAdmins.length} of {campusAdminsList.length}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Authorized administrators provisioned by Super Admin with full rights to add staff, admins, and students for their campus.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={adminSearchQuery}
                    onChange={e => setAdminSearchQuery(e.target.value)}
                    placeholder="Search name, email, or campus..."
                    aria-label="Search institutional admins by name, email, or campus name"
                    className="w-full pl-8 pr-8 py-2 rounded-lg text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 transition-colors"
                  />
                  {adminSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setAdminSearchQuery('')}
                      aria-label="Clear admin search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleOpenAdminModal()}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create Institutional Admin</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs divide-y divide-slate-200 dark:divide-slate-800">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3 px-4 sm:px-6">Admin Name & Email</th>
                    <th className="py-3 px-4">Assigned Campus</th>
                    <th className="py-3 px-4">Role Access</th>
                    <th className="py-3 px-4">Account Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {campusAdminsList.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        No Institutional Admins created yet. Click "Create Institutional Admin" to assign campus leadership.
                      </td>
                    </tr>
                  ) : filteredCampusAdmins.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500 dark:text-slate-400">
                        <p className="text-xs font-medium">
                          No administrators matched "{adminSearchQuery.trim()}".
                        </p>
                        <button
                          type="button"
                          onClick={() => setAdminSearchQuery('')}
                          className="mt-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                        >
                          Clear search
                        </button>
                      </td>
                    </tr>
                  ) : (
                    filteredCampusAdmins.map(admin => {
                        const campus = institutions.find(i => i.id === admin.institutionId);
                        const campusLabel =
                          campus?.name || admin.institutionName || admin.institutionId || 'Assigned Campus';
                        const isDeactivated = admin.status === 'deactivated';
                        const isBusy = busyAdminUid === admin.uid;
                        return (
                          <tr
                            key={admin.uid}
                            className={`transition-colors ${
                              isDeactivated
                                ? 'bg-rose-50/40 dark:bg-rose-950/20 hover:bg-rose-50/70 dark:hover:bg-rose-950/30'
                                : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            <td className="py-3.5 px-4 sm:px-6">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-slate-900 dark:text-white text-xs">
                                  {admin.displayName}
                                </span>
                                {admin.loginId && (
                                  <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 font-mono font-bold text-[10px]">
                                    {admin.loginId}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                {admin.email}
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <span className="font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 px-2.5 py-1 rounded-md border border-indigo-100 dark:border-indigo-800/60">
                                {campusLabel}
                              </span>
                            </td>
                            <td className="py-3.5 px-4">
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 uppercase">
                                Institutional Admin
                              </span>
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                                    isDeactivated
                                      ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                                      : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                  }`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      isDeactivated ? 'bg-rose-600' : 'bg-emerald-600'
                                    }`}
                                  />
                                  <span>{isDeactivated ? 'Deactivated' : 'Active'}</span>
                                </span>
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                                  <ShieldCheck className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                                  <span>Hashed</span>
                                </span>
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleSendAdminPasswordReset(admin)}
                                  title={`Send password reset email to ${admin.email}`}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70 transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  <Send className="w-3 h-3" />
                                  <span>Reset Email</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleToggleAdminStatus(admin)}
                                  title={
                                    isDeactivated
                                      ? `Reactivate ${admin.displayName}`
                                      : `Deactivate ${admin.displayName}`
                                  }
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                                    isDeactivated
                                      ? 'bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/70 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70'
                                      : 'bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-900/70 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/70'
                                  }`}
                                >
                                  {isDeactivated ? (
                                    <>
                                      <UserCheck className="w-3 h-3" />
                                      <span>Activate</span>
                                    </>
                                  ) : (
                                    <>
                                      <UserX className="w-3 h-3" />
                                      <span>Deactivate</span>
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setAdminToDelete(admin)}
                                  title={`Delete ${admin.displayName}`}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/70 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70 transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Delete</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyAdminSummary(
                                      admin.uid,
                                      admin.displayName,
                                      admin.email,
                                      admin.loginId,
                                      campusLabel
                                    )
                                  }
                                  title="Copy non-secret account info"
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                                >
                                  {copiedAdminUid === admin.uid ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                                      <span>Copied</span>
                                    </>
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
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

          {/* Platform Activity Log Preview */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-4 sm:p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 mb-4">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                  Platform-Wide Activity Stream
                </h3>
              </div>
              <span className="text-[11px] text-slate-400 font-mono">Live Stream</span>
            </div>

            <div className="space-y-2.5">
              {auditLogs.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">
                  No platform activity recorded in this session yet.
                </div>
              ) : (
                auditLogs.slice(0, 5).map(log => (
                  <div
                    key={log.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 text-xs gap-1.5"
                  >
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-100 dark:border-indigo-800">
                        {log.actionType}
                      </span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{log.module}:</span>
                      <span className="text-slate-600 dark:text-slate-400">{log.details}</span>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-slate-400 font-mono shrink-0">
                      <span className="capitalize text-slate-500 dark:text-slate-400">{log.role.replace('_', ' ')}</span>
                      <span>•</span>
                      <span>{log.timestamp}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}

      {/* =====================================================================
          VIEW 2: INSTITUTIONS DIRECTORY (Comprehensive Independent Page)
         ===================================================================== */}
      {activeView === 'institutions' && (
        <>
          {/* Directory Page Header & Action Bar */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-600/10 border border-indigo-500/20 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                    Institutions Directory & Multi-Tenant Registry
                  </h1>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Complete institutional configurations, academic frameworks, contact channels, and assigned campus administrators.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setCreateModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Provision New Campus</span>
              </button>
              <button
                type="button"
                onClick={() => handleOpenAdminModal()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
              >
                <UserCheck className="w-4 h-4 text-indigo-400" />
                <span>Create Institutional Admin</span>
              </button>
            </div>
          </div>

          {/* Search & Multi-Facet Filter Bar */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search by campus name, code, curriculum, email, or address..."
                className="w-full pl-9 pr-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              />
            </div>

            <div className="flex items-center gap-2">
              <select
                value={typeFilter}
                onChange={e => setTypeFilter(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-200 font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              >
                <option value="All">All Campus Types</option>
                <option value="School">School</option>
                <option value="College">College</option>
                <option value="University">University</option>
              </select>

              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-200 font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              >
                <option value="All">All Statuses</option>
                <option value="active">Active Only</option>
                <option value="deactivated">Suspended Only</option>
              </select>
            </div>
          </div>

          {/* Detailed Campus Cards Grid */}
          {filteredInstitutions.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredInstitutions.map(inst => {
                const isActive = inst.status === 'active';
                const campusAdmins = institutionalAdmins.filter(a => a.institutionId === inst.id);
                const cardSub = computeCampusSubscriptionMetrics(inst);

                return (
                  <div
                    key={inst.id}
                    className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs p-5 flex flex-col justify-between gap-4 hover:border-indigo-300 dark:hover:border-indigo-700 transition-all"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-11 h-11 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-100 dark:border-indigo-800/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0 font-bold text-sm">
                            {inst.code.slice(0, 3)}
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="text-sm font-bold text-slate-900 dark:text-white">{inst.name}</h3>
                              <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                {inst.code}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 mt-1 text-xs text-slate-500 dark:text-slate-400">
                              <span>{inst.type}</span>
                              <span>•</span>
                              <span>{inst.curriculum}</span>
                            </div>
                          </div>
                        </div>

                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider shrink-0 ${
                            isActive
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                              : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-emerald-600' : 'bg-rose-600'}`} />
                          {inst.status}
                        </span>
                      </div>

                      {/* All Campus Metadata Details */}
                      <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 text-xs">
                        <div>
                          <span className="text-[10px] uppercase text-slate-400 block">Academic Session</span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {inst.activeAcademicYear} ({inst.activeTerm})
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase text-slate-400 block">Students / Staff</span>
                          <span className="font-semibold font-mono text-slate-800 dark:text-slate-200">
                            {inst.totalStudents.toLocaleString()} / {inst.totalStaff}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase text-slate-400 block">Monthly Price</span>
                          <span className="font-semibold font-mono text-emerald-600 dark:text-emerald-400">
                            {cardSub.monthlyPrice > 0
                              ? `${cardSub.currency} ${cardSub.monthlyPrice.toLocaleString()}/mo`
                              : `${cardSub.currency} —`}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase text-slate-400 block">Created On</span>
                          <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                            {cardSub.createdDateLabel}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase text-slate-400 block">Subscription</span>
                          <span
                            className={`font-semibold text-[11px] ${
                              cardSub.status === 'expired'
                                ? 'text-rose-600 dark:text-rose-400'
                                : cardSub.status === 'expiring_soon'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : cardSub.status === 'active'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {cardSub.expiresAtIso ? cardSub.remainingLabel : 'Not configured'}
                          </span>
                        </div>
                        <div className="col-span-2 sm:col-span-1">
                          <span className="text-[10px] uppercase text-slate-400 block">Official Email</span>
                          <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate block">
                            {inst.email}
                          </span>
                        </div>
                      </div>

                      {/* Assigned Institutional Admins for this Campus */}
                      <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <span className="text-[10px] uppercase font-semibold text-slate-400 block">
                            Assigned Institutional Admin(s)
                          </span>
                          {campusAdmins.length === 0 ? (
                            <span className="text-amber-600 dark:text-amber-400 text-[11px] font-medium">
                              No administrator assigned yet
                            </span>
                          ) : (
                            <div className="flex flex-wrap gap-1.5 mt-1">
                              {campusAdmins.map(adm => (
                                <span
                                  key={adm.uid}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/60 text-[11px] font-medium"
                                >
                                  <UserCheck className="w-3 h-3" />
                                  <span>{adm.displayName}</span>
                                  <span className="text-indigo-400 font-mono text-[10px]">({adm.email})</span>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleOpenAdminModal(inst.id)}
                          className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold border border-indigo-200 dark:border-indigo-800/60 shrink-0 cursor-pointer"
                        >
                          + Assign Admin
                        </button>
                      </div>
                    </div>

                    {/* Card Footer Actions */}
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedInstDetails(inst)}
                          className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer"
                        >
                          Inspect Details
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCurrentInstitutionId(inst.id);
                            if (onNavigate) onNavigate('dashboard');
                          }}
                          className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors cursor-pointer"
                        >
                          Open Campus Dashboard
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => toggleInstitutionStatus(inst.id)}
                        className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                          isActive
                            ? 'text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 border-rose-200 dark:border-rose-800'
                            : 'text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>{isActive ? 'Suspend' : 'Activate'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Complete Master Table of All Institutions */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            <div className="p-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">Complete Institutional Master Registry</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  All registered campuses with full contact, curriculum, academic term, and administrative assignment records.
                </p>
              </div>
              <span className="text-xs font-mono text-slate-400">
                {filteredInstitutions.length} of {institutions.length} campuses shown
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs divide-y divide-slate-200 dark:divide-slate-800">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3 px-4 sm:px-6">Institution & Code</th>
                    <th className="py-3 px-4">Type & Curriculum</th>
                    <th className="py-3 px-4">Contact & Address</th>
                    <th className="py-3 px-4">Academic Session</th>
                    <th className="py-3 px-4">Assigned Admin</th>
                    <th className="py-3 px-4">Students / Staff</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {filteredInstitutions.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-slate-400">
                        <Building2 className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600 mb-2" />
                        <p className="font-semibold text-slate-600 dark:text-slate-300 text-sm">No Matching Campuses Found</p>
                        <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                          Click "Provision New Campus" or "Create Institutional Admin" above to add an educational institution.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    filteredInstitutions.map(inst => {
                      const isActive = inst.status === 'active';
                      const campusAdmins = institutionalAdmins.filter(a => a.institutionId === inst.id);
                      return (
                        <tr key={inst.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                          <td className="py-3.5 px-4 sm:px-6">
                            <div className="font-semibold text-slate-900 dark:text-white text-xs">{inst.name}</div>
                            <div className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400 mt-0.5">
                              {inst.code} • {inst.currency || 'PKR'}
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-medium text-slate-800 dark:text-slate-200">{inst.type}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 max-w-[180px] truncate">
                              {inst.curriculum}
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-mono text-[11px] text-slate-700 dark:text-slate-300">{inst.email}</div>
                            <div className="text-[11px] text-slate-400 truncate max-w-[180px]">
                              {inst.phone} • {inst.address}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-slate-700 dark:text-slate-300 font-medium">
                            {inst.activeAcademicYear}
                            <div className="text-[11px] text-slate-400">{inst.activeTerm}</div>
                          </td>
                          <td className="py-3.5 px-4">
                            {campusAdmins.length > 0 ? (
                              <div>
                                <div className="font-semibold text-slate-800 dark:text-slate-200">
                                  {campusAdmins[0].displayName}
                                </div>
                                <div className="text-[10px] font-mono text-slate-400">{campusAdmins[0].email}</div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleOpenAdminModal(inst.id)}
                                className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                              >
                                + Assign Admin
                              </button>
                            )}
                          </td>
                          <td className="py-3.5 px-4 font-mono text-slate-700 dark:text-slate-300">
                            {inst.totalStudents.toLocaleString()} / {inst.totalStaff}
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                                isActive
                                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                  : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                              }`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-emerald-600' : 'bg-rose-600'}`} />
                              {inst.status}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setSelectedInstDetails(inst)}
                                className="px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                              >
                                Details
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleInstitutionStatus(inst.id)}
                                className={`p-1.5 rounded border transition-colors cursor-pointer ${
                                  isActive
                                    ? 'text-rose-600 hover:bg-rose-50 border-rose-200'
                                    : 'text-emerald-600 hover:bg-emerald-50 border-emerald-200'
                                }`}
                                title={isActive ? 'Deactivate Tenant' : 'Activate Tenant'}
                              >
                                <Power className="w-3.5 h-3.5" />
                              </button>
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
        </>
      )}

      {/* =====================================================================
          MODAL 1: CREATE INSTITUTIONAL ADMIN (Professional & Fully Functional)
         ===================================================================== */}
      {adminModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create Institutional Admin"
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in duration-150"
          onClick={() => setAdminModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-xl overflow-hidden my-auto"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-6 py-5 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300 shrink-0">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold tracking-tight">Provision Institutional Administrator</h3>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Create an official campus leadership account with full administrative privileges
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAdminModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateAdminSubmit} className="p-6 space-y-5 text-xs">
              {/* Section 1: Administrator Personal & Login Details */}
              <div className="space-y-3.5">
                <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>1. Administrator Identity & Login Credentials</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Administrator Full Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={adminName}
                      onChange={e => setAdminName(e.target.value)}
                      placeholder="e.g. Dr. Tariq Mahmood"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Official Login Email <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="email"
                        required
                        value={adminEmail}
                        onChange={e => setAdminEmail(e.target.value)}
                        placeholder="principal@campus.edu"
                        className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="font-semibold text-slate-700 dark:text-slate-300">
                      Initial Login Password (Optional)
                    </label>
                    <button
                      type="button"
                      onClick={handleGeneratePassword}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Auto Generate Password</span>
                    </button>
                  </div>
                  <div className="relative">
                    <Key className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showAdminPassword ? 'text' : 'password'}
                      value={adminPassword}
                      onChange={e => setAdminPassword(e.target.value)}
                      placeholder={`Auto-generated if blank (${MIN_PASSWORD_LENGTH}+ chars)`}
                      className="w-full pl-9 pr-10 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPassword(prev => !prev)}
                      className="p-1 text-slate-400 hover:text-slate-600 absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer"
                      aria-label="Toggle password visibility"
                    >
                      {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              {/* Section 2: Campus Assignment */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                    <Building2 className="w-3.5 h-3.5" />
                    <span>2. Campus / Institution Assignment</span>
                  </div>

                  {institutions.length > 0 && (
                    <div className="inline-flex rounded-lg p-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                      <button
                        type="button"
                        onClick={() => setCampusMode('existing')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                          campusMode === 'existing'
                            ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Existing Campus
                      </button>
                      <button
                        type="button"
                        onClick={() => setCampusMode('new')}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                          campusMode === 'new'
                            ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        + New Campus
                      </button>
                    </div>
                  )}
                </div>

                {campusMode === 'existing' && institutions.length > 0 ? (
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      Select Registered Institution <span className="text-rose-500">*</span>
                    </label>
                    <select
                      required
                      value={adminInstId}
                      onChange={e => setAdminInstId(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    >
                      {institutions.map(inst => (
                        <option key={inst.id} value={inst.id}>
                          {inst.name} ({inst.code} • {inst.type})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Institution / Campus Name <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={inlineInstName}
                          onChange={e => setInlineInstName(e.target.value)}
                          placeholder="e.g. Beaconhouse International College"
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Campus Code
                        </label>
                        <input
                          type="text"
                          value={inlineInstCode}
                          onChange={e => setInlineInstCode(e.target.value)}
                          placeholder="e.g. BIC-01"
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Institution Type
                        </label>
                        <select
                          value={inlineInstType}
                          onChange={e => setInlineInstType(e.target.value as InstitutionType)}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                        >
                          <option value="School">School</option>
                          <option value="College">College</option>
                          <option value="University">University</option>
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Curriculum Framework
                        </label>
                        <input
                          type="text"
                          value={inlineInstCurriculum}
                          onChange={e => setInlineInstCurriculum(e.target.value)}
                          placeholder="e.g. National Curriculum Framework (NCF)"
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setAdminModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isProvisioning}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white font-semibold shadow-md shadow-indigo-500/20 transition-all inline-flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed"
                >
                  <UserCheck className="w-4 h-4" />
                  <span>{isProvisioning ? 'Provisioning...' : 'Provision Institutional Admin'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 2: PROVISION NEW CAMPUS MODAL
         ===================================================================== */}
      {createModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Provision New Campus"
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in duration-150"
          onClick={() => setCreateModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-xl overflow-hidden my-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-6 py-5 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300 shrink-0">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold">Provision Educational Institution</h3>
                  <p className="text-xs text-slate-300 mt-0.5">Configure a new multi-tenant school, college, or university campus</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Institution Full Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={e => setName(e.target.value)}
                    placeholder="e.g. Oxford International Collegiate"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Campus Code <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={code}
                    onChange={e => setCode(e.target.value)}
                    placeholder="e.g. OIC-01"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Institution Type
                  </label>
                  <select
                    value={type}
                    onChange={e => setType(e.target.value as InstitutionType)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    <option value="School">School</option>
                    <option value="College">College</option>
                    <option value="University">University</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Curriculum / Academic Board
                  </label>
                  <input
                    type="text"
                    value={curriculum}
                    onChange={e => setCurriculum(e.target.value)}
                    placeholder="e.g. IB Diploma, Cambridge IGCSE"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Academic Year
                  </label>
                  <input
                    type="text"
                    value={activeYear}
                    onChange={e => setActiveYear(e.target.value)}
                    placeholder="2026-2027"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Active Term
                  </label>
                  <input
                    type="text"
                    value={activeTerm}
                    onChange={e => setActiveTerm(e.target.value)}
                    placeholder="Fall Term"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Currency
                  </label>
                  <input
                    type="text"
                    value={currency}
                    onChange={e => setCurrency(e.target.value)}
                    placeholder="PKR or $"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Official Contact Email
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    placeholder="registrar@campus.edu"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Contact Phone
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    placeholder="+92 300 0000000"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Campus Physical Address
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={e => setAddress(e.target.value)}
                  placeholder="e.g. Sector H-8/4, Education City, Islamabad"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Monthly Subscription Price ({currency || 'PKR'})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={newSubMonthlyPrice}
                    onChange={e => setNewSubMonthlyPrice(e.target.value)}
                    placeholder="e.g. 15000"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Initial Subscription Duration
                  </label>
                  <select
                    value={newSubInitialMonths}
                    onChange={e => setNewSubInitialMonths(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    <option value="1">1 Month</option>
                    <option value="3">3 Months (Quarterly)</option>
                    <option value="6">6 Months (Semi-Annual)</option>
                    <option value="12">12 Months (Annual)</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 font-semibold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isProvisioning}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white font-semibold shadow-md shadow-indigo-500/20 transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  {isProvisioning ? 'Provisioning...' : 'Provision Campus'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 3: INSTITUTION FULL DETAILS & SUBSCRIPTION MODAL
         ===================================================================== */}
      {activeDetailsInst && (() => {
        const subMetrics = computeCampusSubscriptionMetrics(activeDetailsInst);
        const statusStyles: Record<typeof subMetrics.status, { badge: string; label: string; bar: string; text: string }> = {
          active: {
            badge: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
            label: 'Active Subscription',
            bar: 'bg-emerald-500',
            text: 'text-emerald-700 dark:text-emerald-300',
          },
          expiring_soon: {
            badge: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800',
            label: 'Expiring Soon',
            bar: 'bg-amber-500',
            text: 'text-amber-700 dark:text-amber-300',
          },
          expired: {
            badge: 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800',
            label: 'Expired',
            bar: 'bg-rose-500',
            text: 'text-rose-700 dark:text-rose-300',
          },
          not_configured: {
            badge: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
            label: 'Not Configured',
            bar: 'bg-slate-400',
            text: 'text-slate-600 dark:text-slate-300',
          },
        };
        const st = statusStyles[subMetrics.status];
        const previewExtendMonths = Math.max(1, Math.min(120, parseInt(customExtendMonths, 10) || 1));
        const extendPreview = calculateExtendedSubscription(activeDetailsInst, previewExtendMonths);

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Institution Details"
            className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in"
            onClick={() => setSelectedInstDetails(null)}
          >
            <div
              className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden my-auto"
              onClick={e => e.stopPropagation()}
            >
              {/* Header */}
              <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-bold">{activeDetailsInst.name}</h3>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                        activeDetailsInst.status === 'active'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                          : 'bg-rose-500/20 text-rose-300 border border-rose-400/30'
                      }`}
                    >
                      {activeDetailsInst.status}
                    </span>
                  </div>
                  <p className="text-xs text-indigo-300 font-mono mt-0.5">
                    {activeDetailsInst.code} • {activeDetailsInst.type}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedInstDetails(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Scrollable Body */}
              <div className="p-6 space-y-5 text-xs overflow-y-auto flex-1">
                {/* 1. Campus Creation & Provisioning Record */}
                <div className="rounded-xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/60 p-3.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300 mb-2.5">
                    <Calendar className="w-3.5 h-3.5" />
                    <span>Campus Provisioning & Creation Record</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <span className="text-[10px] uppercase text-slate-500 dark:text-slate-400 block">Created Date</span>
                      <span className="font-semibold text-slate-900 dark:text-white font-mono">
                        {subMetrics.createdDateLabel}
                      </span>
                      {subMetrics.createdSource === 'inferred' && (
                        <span className="block text-[10px] text-slate-400 mt-0.5">From campus ID timestamp</span>
                      )}
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-500 dark:text-slate-400 block">How Created</span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {subMetrics.provisioningMethod}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-slate-500 dark:text-slate-400 block">Created By</span>
                      <span className="font-semibold text-slate-900 dark:text-white truncate block">
                        {subMetrics.createdBy}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 2. Campus Subscription, Monthly Price, Elapsed Time & Extend Controls */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden">
                  <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      <span className="font-bold text-slate-900 dark:text-white text-xs">
                        Campus Subscription & Monthly Billing
                      </span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                        {subMetrics.planLabel}
                      </span>
                    </div>
                    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${st.badge}`}>
                      {st.label}
                    </span>
                  </div>

                  <div className="p-4 space-y-4">
                    {/* 4 Subscription Lifecycle KPIs */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70">
                        <span className="text-[10px] uppercase text-slate-400 block">Monthly Price</span>
                        <span className="font-bold font-mono text-sm text-slate-900 dark:text-white mt-0.5 block">
                          {subMetrics.monthlyPrice > 0
                            ? `${subMetrics.currency} ${subMetrics.monthlyPrice.toLocaleString()}`
                            : 'Not Set'}
                        </span>
                        <span className="text-[10px] text-slate-400">per month</span>
                      </div>

                      <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70">
                        <span className="text-[10px] uppercase text-slate-400 flex items-center gap-1">
                          <Clock className="w-3 h-3 text-indigo-500" />
                          <span>Subscription Gone</span>
                        </span>
                        <span className="font-bold text-xs text-slate-900 dark:text-white mt-1 block leading-snug">
                          {subMetrics.elapsedLabel}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400">
                          {subMetrics.daysElapsed} {subMetrics.daysElapsed === 1 ? 'day' : 'days'} elapsed
                        </span>
                      </div>

                      <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70">
                        <span className="text-[10px] uppercase text-slate-400 block">Expires On</span>
                        <span className="font-bold font-mono text-xs text-slate-900 dark:text-white mt-1 block">
                          {subMetrics.expiresAtLabel}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          Started {subMetrics.startDateLabel}
                        </span>
                      </div>

                      <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70">
                        <span className="text-[10px] uppercase text-slate-400 block">Expiry Countdown</span>
                        <span className={`font-bold text-xs mt-1 block leading-snug ${st.text}`}>
                          {subMetrics.remainingLabel}
                        </span>
                        {subMetrics.status !== 'not_configured' && (
                          <span className="text-[10px] font-mono text-slate-400">
                            {subMetrics.daysRemaining >= 0
                              ? `${subMetrics.daysRemaining}d left`
                              : `${Math.abs(subMetrics.daysRemaining)}d overdue`}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Visual Progress Bar */}
                    {subMetrics.expiresAtIso && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                          <span>Start: <strong className="font-mono text-slate-700 dark:text-slate-200">{subMetrics.startDateLabel}</strong></span>
                          <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                            {subMetrics.progressPercent}% elapsed
                          </span>
                          <span>Expiry: <strong className="font-mono text-slate-700 dark:text-slate-200">{subMetrics.expiresAtLabel}</strong></span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${st.bar}`}
                            style={{ width: `${Math.max(2, Math.min(100, subMetrics.progressPercent))}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Quick Extend Subscription Controls */}
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/70 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                          <CalendarPlus className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                          <span>Extend Campus Subscription</span>
                        </div>
                        {subMetrics.lastExtendedLabel && (
                          <span className="text-[10px] text-slate-400 font-mono">
                            Last extended {subMetrics.lastExtendedLabel}
                            {subMetrics.lastExtendedBy ? ` by ${subMetrics.lastExtendedBy}` : ''}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {[
                          { label: '+1 Month', months: 1 },
                          { label: '+3 Months', months: 3 },
                          { label: '+6 Months', months: 6 },
                          { label: '+1 Year', months: 12 },
                        ].map(opt => (
                          <button
                            key={opt.months}
                            type="button"
                            onClick={() => handleExtendSubscription(opt.months)}
                            className="px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/70 hover:bg-indigo-600 hover:text-white text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[11px] font-semibold transition-colors cursor-pointer"
                          >
                            {opt.label}
                          </button>
                        ))}

                        <div className="flex items-center gap-1.5 ml-auto">
                          <input
                            type="number"
                            min={1}
                            max={120}
                            value={customExtendMonths}
                            onChange={e => setCustomExtendMonths(e.target.value)}
                            aria-label="Custom months to extend"
                            className="w-16 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono text-[11px]"
                          />
                          <button
                            type="button"
                            onClick={() => handleExtendSubscription(previewExtendMonths)}
                            className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold transition-colors cursor-pointer"
                          >
                            Extend {previewExtendMonths}m
                          </button>
                        </div>
                      </div>

                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {extendPreview.extendedFromToday
                          ? `Extending by +${previewExtendMonths} ${previewExtendMonths === 1 ? 'month' : 'months'} starts from today and sets expiry to `
                          : `Extending by +${previewExtendMonths} ${previewExtendMonths === 1 ? 'month' : 'months'} adds onto the active expiry date (`}
                        <strong className="font-mono text-slate-700 dark:text-slate-200">
                          {formatCampusDate(extendPreview.subscriptionExpiresAt)}
                        </strong>
                        {extendPreview.extendedFromToday ? '.' : ').'}
                      </p>
                    </div>

                    {/* Editable Monthly Price, Plan & Exact Dates */}
                    <form onSubmit={handleSaveSubscriptionSettings} className="space-y-3 pt-1">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                        <div>
                          <label className="block text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1">
                            Monthly Price ({subMetrics.currency})
                          </label>
                          <input
                            type="number"
                            min={0}
                            step={1}
                            value={subPriceInput}
                            onChange={e => setSubPriceInput(e.target.value)}
                            placeholder="e.g. 15000"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1">
                            Subscription Plan
                          </label>
                          <input
                            type="text"
                            value={subPlanInput}
                            onChange={e => setSubPlanInput(e.target.value)}
                            placeholder="Monthly Plan"
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1">
                            Start Date
                          </label>
                          <input
                            type="date"
                            value={subStartInput}
                            onChange={e => setSubStartInput(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400 mb-1">
                            Expiry Date
                          </label>
                          <input
                            type="date"
                            value={subExpiryInput}
                            onChange={e => setSubExpiryInput(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 text-white text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>Save Price & Subscription Dates</span>
                        </button>
                      </div>
                    </form>
                  </div>
                </div>

                {/* 3. Academic & Contact Profile */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-slate-50 dark:bg-slate-800/50 p-3.5 rounded-xl border border-slate-100 dark:border-slate-800">
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase">Curriculum</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{activeDetailsInst.curriculum}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase">Academic Period</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {activeDetailsInst.activeAcademicYear} {activeDetailsInst.activeTerm}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase">Students / Staff</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200 font-mono">
                      {activeDetailsInst.totalStudents} / {activeDetailsInst.totalStaff}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase">Official Email</span>
                    <span className="font-mono text-slate-700 dark:text-slate-300 break-all">{activeDetailsInst.email}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase">Contact Phone</span>
                    <span className="font-mono text-slate-700 dark:text-slate-300">{activeDetailsInst.phone}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase">Campus Physical Address</span>
                    <span className="text-slate-700 dark:text-slate-300 font-medium">{activeDetailsInst.address}</span>
                  </div>
                </div>
              </div>

              {/* Footer Actions */}
              <div className="px-6 py-3.5 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const id = activeDetailsInst.id;
                    setSelectedInstDetails(null);
                    handleOpenAdminModal(id);
                  }}
                  className="px-3.5 py-2 rounded-xl border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 font-semibold text-xs transition-colors cursor-pointer"
                >
                  + Assign Institutional Admin
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCurrentInstitutionId(activeDetailsInst.id);
                    setSelectedInstDetails(null);
                    if (onNavigate) onNavigate('dashboard');
                  }}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-xl text-xs transition-colors cursor-pointer"
                >
                  Switch into Campus Dashboard
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* =====================================================================
          MODAL 4: ONE-TIME PROVISIONED ADMIN CREDENTIALS HANDOFF
         ===================================================================== */}
      {provisionedAdminCreds && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Institutional Admin Credentials"
          className="fixed inset-0 z-[60] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
          onClick={() => setProvisionedAdminCreds(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-gradient-to-r from-indigo-700 to-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                <div>
                  <h3 className="text-sm font-bold">Admin Account Provisioned</h3>
                  <p className="text-xs text-indigo-200">One-Time Credential Handoff</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setProvisionedAdminCreds(null)}
                className="text-white/70 hover:text-white cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Campus:</span>
                  <span className="font-semibold text-slate-900 dark:text-white">{provisionedAdminCreds.campusName}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Administrator:</span>
                  <span className="font-semibold text-slate-900 dark:text-white">{provisionedAdminCreds.name}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Login ID:</span>
                  <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">{provisionedAdminCreds.loginId}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Email:</span>
                  <span className="font-mono text-slate-800 dark:text-slate-200">{provisionedAdminCreds.email}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Temporary Password:</span>
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800">
                    {provisionedAdminCreds.temporaryPassword}
                  </span>
                </div>
              </div>

              <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/60 rounded-lg px-3 py-2">
                Copy and securely share this temporary password now. It is hashed immediately and will not be shown again.
              </p>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(
                      `Institutional Admin Credentials\nCampus: ${provisionedAdminCreds.campusName}\nName: ${provisionedAdminCreds.name}\nLogin ID: ${provisionedAdminCreds.loginId}\nEmail: ${provisionedAdminCreds.email}\nTemporary Password: ${provisionedAdminCreds.temporaryPassword}`
                    );
                    setCopiedNewAdmin(true);
                    setTimeout(() => setCopiedNewAdmin(false), 2000);
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/60 font-semibold cursor-pointer"
                >
                  {copiedNewAdmin ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-600" />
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
                  onClick={() => setProvisionedAdminCreds(null)}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Institutional Admin Modal */}
      {adminToDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Delete Institutional Admin"
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
          onClick={() => setAdminToDelete(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-rose-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-5 h-5" />
                <div>
                  <h3 className="text-sm font-bold">Delete Institutional Admin</h3>
                  <p className="text-xs text-rose-100">Permanent access removal</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAdminToDelete(null)}
                className="text-white/80 hover:text-white cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                Are you sure you want to delete the institutional administrator account for{' '}
                <strong className="text-slate-900 dark:text-white">{adminToDelete.displayName}</strong>{' '}
                (<span className="font-mono">{adminToDelete.email}</span>)?
              </p>

              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-800 dark:text-rose-200 space-y-1">
                <p className="font-semibold">This action will immediately:</p>
                <ul className="list-disc list-inside space-y-0.5 text-[11px]">
                  <li>Remove their Firestore user profile and campus permissions</li>
                  <li>Sign them out if currently active and prevent future login</li>
                  <li>Record a DELETE audit entry in the platform log</li>
                </ul>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAdminToDelete(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busyAdminUid === adminToDelete.uid}
                  onClick={handleConfirmDeleteAdmin}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold shadow-xs cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{busyAdminUid === adminToDelete.uid ? 'Deleting...' : 'Delete Admin'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
