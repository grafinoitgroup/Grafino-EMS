import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useEMS } from '../../context/EMSContext';
import { useAuth } from '../../context/AuthContext';
import {
  FeeInvoice,
  FeePayment,
  FeeBillingMode,
  LateFineType,
  StudentDiscountType,
  StudentDiscountScope,
  CustomFine,
} from '../../types';
import { filterActiveStudentsForBilling } from '../../utils/rbac';
import {
  CreditCard,
  Printer,
  Calendar,
  Download,
  X,
  Split,
  Clock,
  ShieldCheck,
  Search,
  Building2,
  Layers,
  Sliders,
  MessageSquare,
  AlertCircle,
  AlertTriangle,
  CalendarCheck,
  FileText,
  Image as ImageIcon,
  Percent,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  exportToCsv,
  formatPKR,
  getAcademicMonthOptions,
  SESSION_START_MONTH_OPTIONS,
  getCurrentMonthKey,
  getInvoicePeriodMetrics,
  applyStudentFeeAdjustment,
  formatClassLateFineSummary,
  evaluateDueDateActivation,
  formatStudentDisplayName,
  formatDisplayDate,
  formatDueStatusSubtext,
  calculateClassStructureSummary,
  getInstitutionCrestInitials,
  convertPkrAmountToWords,
  formatCleanChallanReference,
  formatReceiptTransactionTimestamp,
  formatReceiptVerificationHash,
  buildFeeVoucherItemizedLines,
  resolveLoggedInStudent,
  filterStudentPersonalFeeInvoices,
} from '../../utils/academicCalculations';
import {
  downloadFeeDocumentPdf,
  downloadFeeDocumentImage,
  FeeExportDocumentData,
} from '../../utils/feeDocumentExporter';
import {
  createStarterTemplates,
  downloadCustomTemplateImage,
  downloadCustomTemplatePdf,
  printCustomDocumentTemplate,
  TemplateRenderDataContext,
} from '../../utils/customTemplateRenderer';
import { CustomTemplatePreview } from '../common/CustomTemplatePreview';

export const FeeModule: React.FC = () => {
  const {
    feeInvoices,
    feePayments,
    classFeeStructures,
    selectedFeeMonth,
    setSelectedFeeMonth,
    sessionStartMonth,
    setSessionStartMonth,
    sessionStartYear,
    setSessionStartYear,
    recordPayment,
    applyStudentFeeWaiverOrDiscount,
    setInvoiceBillingMode,
    saveClassFeeStructure,
    updateFeeDueDate,
    addCustomFine,
    removeCustomFine,
    autoLateFineEnabled,
    lateFineRate,
    currentRole,
    currentInstitution,
    institutions,
    setCurrentInstitutionId,
    classes,
    students,
    documentTemplates,
    addToast,
  } = useEMS();

  const availableFeeTemplates = useMemo(() => {
    const saved = documentTemplates.filter(t => t.category === 'fee_challan');
    const starter = createStarterTemplates(currentInstitution.id).filter(
      t => t.category === 'fee_challan' && !saved.some(s => s.id === t.id)
    );
    return [...saved, ...starter];
  }, [documentTemplates, currentInstitution.id]);

  const [selectedChallanTemplateId, setSelectedChallanTemplateId] = useState<string>('standard');
  const [selectedReceiptTemplateId, setSelectedReceiptTemplateId] = useState<string>('standard');

  const { userProfile } = useAuth();

  // Admin & Institutional Admin (plus Finance Officer or staff with Admin authority) can see and manage fees
  const canManageFees =
    currentRole !== 'student' &&
    currentRole !== 'parent' &&
    (currentRole === 'institution_admin' ||
      currentRole === 'super_admin' ||
      currentRole === 'finance_officer' ||
      currentRole === 'registrar' ||
      userProfile?.role === 'institution_admin' ||
      userProfile?.role === 'super_admin' ||
      Boolean(userProfile?.authorities?.includes('admin')));

  // Active Section Tab: 'invoices' | 'structures' | 'payments'
  const [activeTab, setActiveTab] = useState<'invoices' | 'structures' | 'payments'>('invoices');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Paid' | 'Partial' | 'Pending' | 'Overdue'>('All');
  const [classFilter, setClassFilter] = useState<string>('All');
  const [billingFilter, setBillingFilter] = useState<'All' | 'monthly' | 'installment'>('All');

  // Dynamic 12-Month Session Options ordered starting from (sessionStartYear, sessionStartMonth)
  const monthOptions = useMemo(
    () => getAcademicMonthOptions(sessionStartYear, sessionStartMonth),
    [sessionStartYear, sessionStartMonth]
  );

  // Ensure Current Calendar Month (e.g. November 2026) is selected by default on mount if within session
  useEffect(() => {
    const currentCalMonth = getCurrentMonthKey();
    if (!monthOptions.some(m => m.monthKey === selectedFeeMonth)) {
      const fallback =
        monthOptions.find(m => m.monthKey === currentCalMonth) || monthOptions[0];
      if (fallback) {
        setSelectedFeeMonth(fallback.monthKey);
      }
    }
  }, [monthOptions, selectedFeeMonth, setSelectedFeeMonth]);

  const activeMonthObj = useMemo(
    () =>
      monthOptions.find(m => m.monthKey === selectedFeeMonth) ||
      monthOptions.find(m => m.monthKey === getCurrentMonthKey()) ||
      monthOptions[0],
    [monthOptions, selectedFeeMonth]
  );

  // Specific Due Date state in the Ledger toolbar
  const [quickDueDate, setQuickDueDate] = useState<string>(() => `${selectedFeeMonth || getCurrentMonthKey()}-10`);

  useEffect(() => {
    const existingDay = quickDueDate.split('-')[2] || '10';
    setQuickDueDate(`${selectedFeeMonth}-${existingDay}`);
  }, [selectedFeeMonth]);

  // Collect / Adjust Fee Modal State (Includes Student-Specific Waivers & Custom Discounts)
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [selectedInvoiceForPay, setSelectedInvoiceForPay] = useState<FeeInvoice | null>(null);
  const [payTargetMonthKey, setPayTargetMonthKey] = useState<string>(selectedFeeMonth);
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payMethod, setPayMethod] = useState<FeePayment['paymentMethod']>('Bank Transfer');
  const [isAdvancePayment, setIsAdvancePayment] = useState(false);
  const [payNotes, setPayNotes] = useState('');
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);
  const submittingPaymentRef = useRef<boolean>(false);
  const [ledgerPage, setLedgerPage] = useState(1);
  const INVOICES_PER_PAGE = 25;

  // Student-Specific Fee Waiver & Custom Discount Controls inside Collect / Adjust Fee Modal
  const [waiveLateFine, setWaiveLateFine] = useState<boolean>(false);
  const [waiveFullFee, setWaiveFullFee] = useState<boolean>(false);
  const [studentDiscountType, setStudentDiscountType] = useState<StudentDiscountType>('PKR');
  const [studentDiscountValue, setStudentDiscountValue] = useState<number>(0);
  const [studentDiscountScope, setStudentDiscountScope] = useState<StudentDiscountScope>('single_month');
  const [waiverOrDiscountReason, setWaiverOrDiscountReason] = useState<string>('');

  // Billing Mode & Schedule Modal (Month-Wise 12-Month Breakdown vs Installment System)
  const [planModalInvoice, setPlanModalInvoice] = useState<FeeInvoice | null>(null);
  const [planMode, setPlanMode] = useState<FeeBillingMode>('monthly');
  const [installmentCount, setInstallmentCount] = useState<number>(3);
  const [planDueDate, setPlanDueDate] = useState<string>(() => `${selectedFeeMonth}-10`);

  // Class Fee Structure Configuration Modal (with Per-Class Editable Late Fine Engine)
  const [editingClassStructure, setEditingClassStructure] = useState<{
    classId: string;
    className: string;
    billingMode: FeeBillingMode;
    monthlyTuitionFee: number;
    labFee: number;
    examFee: number;
    otherFee: number;
    discount: number;
    installmentCount: number;
    specificDueDate: string;
    lateFineType: LateFineType;
    lateFineAmount: number;
    fineStartDay: number;
    fineEndDay: number;
  } | null>(null);

  // Generate Challans Modal
  const [generateChallansOpen, setGenerateChallansOpen] = useState(false);
  const [challanTargetClass, setChallanTargetClass] = useState<string>('All');
  const [challanDueDate, setChallanDueDate] = useState<string>(() => `${selectedFeeMonth || getCurrentMonthKey()}-05`);

  // Printable Challan Modal
  const [activeChallanInvoice, setActiveChallanInvoice] = useState<FeeInvoice | null>(null);

  // Printable Receipt Modal
  const [activeReceipt, setActiveReceipt] = useState<FeePayment | null>(null);

  // Custom Fine Modal State
  const [fineModalInvoiceId, setFineModalInvoiceId] = useState<string | null>(null);
  const [newFineAmount, setNewFineAmount] = useState<string>('');
  const [newFineCategory, setNewFineCategory] = useState<CustomFine['category']>('Discipline');
  const [newFineReason, setNewFineReason] = useState<string>('');
  const [newFineMonthKey, setNewFineMonthKey] = useState<string>(selectedFeeMonth);
  const [fineFormError, setFineFormError] = useState<string | null>(null);

  const authorizedSignatoryName = userProfile?.displayName || 'Authorized Bursary Officer';

  // Close active modals on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (fineModalInvoiceId) setFineModalInvoiceId(null);
      else if (activeReceipt) setActiveReceipt(null);
      else if (activeChallanInvoice) setActiveChallanInvoice(null);
      else if (paymentModalOpen) setPaymentModalOpen(false);
      else if (planModalInvoice) setPlanModalInvoice(null);
      else if (editingClassStructure) setEditingClassStructure(null);
      else if (generateChallansOpen) setGenerateChallansOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    fineModalInvoiceId,
    activeReceipt,
    activeChallanInvoice,
    paymentModalOpen,
    planModalInvoice,
    editingClassStructure,
    generateChallansOpen,
  ]);

  // Active (non-archived) students for financial billing & ledger counts
  const activeBillingStudents = useMemo(
    () => filterActiveStudentsForBilling(students),
    [students]
  );

  const archivedStudentIds = useMemo(() => {
    const set = new Set<string>();
    students.forEach(s => {
      if (s.enrollmentStatus === 'Archived') {
        set.add(s.id);
      }
    });
    return set;
  }, [students]);

  const activeFineModalInvoice = useMemo(
    () => (fineModalInvoiceId ? feeInvoices.find(i => i.id === fineModalInvoiceId) || null : null),
    [fineModalInvoiceId, feeInvoices]
  );

  const handleOpenFineModal = (inv: FeeInvoice) => {
    setFineModalInvoiceId(inv.id);
    setNewFineAmount('');
    setNewFineCategory('Discipline');
    setNewFineReason('');
    setNewFineMonthKey(selectedFeeMonth);
    setFineFormError(null);
  };

  const handleAddCustomFineSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFineModalInvoice) return;
    const numericAmt = Number(newFineAmount);
    if (!Number.isFinite(numericAmt) || numericAmt <= 0) {
      setFineFormError('Please enter a valid fine amount greater than 0.');
      return;
    }
    if (!newFineReason.trim()) {
      setFineFormError('Please provide a reason for this custom fine.');
      return;
    }
    const res = addCustomFine(activeFineModalInvoice.id, {
      amount: Math.round(numericAmt),
      category: newFineCategory,
      reason: newFineReason.trim(),
      monthKey: newFineMonthKey || selectedFeeMonth,
    });
    if (!res.success) {
      setFineFormError(res.message);
      return;
    }
    setNewFineAmount('');
    setNewFineReason('');
    setFineFormError(null);
  };

  // Distinct Classes in the Institution (with standard fallback classes Class 8, Class 9, Class 10 so pricing cards always display cleanly)
  const institutionClassList = useMemo(() => {
    const map = new Map<string, { id: string; name: string; program: string }>();
    classes.forEach(c => {
      map.set(c.name, { id: c.id, name: c.name, program: c.program || 'Secondary Academic Cohort' });
    });
    activeBillingStudents.forEach(s => {
      if (s.className && !map.has(s.className)) {
        map.set(s.className, {
          id: s.classId || `cls-${s.className.toLowerCase().replace(/\s+/g, '-')}`,
          name: s.className,
          program: 'Secondary Academic Cohort',
        });
      }
    });
    classFeeStructures.forEach(cs => {
      if (cs.className && !map.has(cs.className)) {
        map.set(cs.className, {
          id: cs.classId || `cls-${cs.className.toLowerCase().replace(/\s+/g, '-')}`,
          name: cs.className,
          program: 'Secondary Academic Cohort',
        });
      }
    });

    // Ensure standard classes (Class 8, Class 9, Class 10) are available in Class Fee Structures
    ['Class 8', 'Class 9', 'Class 10'].forEach(defaultName => {
      if (!map.has(defaultName)) {
        map.set(defaultName, {
          id: `cls-${defaultName.toLowerCase().replace(/\s+/g, '-')}`,
          name: defaultName,
          program: 'Secondary Academic Cohort',
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => {
      const numA = parseInt(a.name.replace(/\D/g, ''), 10);
      const numB = parseInt(b.name.replace(/\D/g, ''), 10);
      if (!isNaN(numA) && !isNaN(numB) && numA !== numB) return numA - numB;
      return a.name.localeCompare(b.name);
    });
  }, [classes, students, classFeeStructures]);

  // Pre-indexed Maps for O(1) class fee structure & student count lookups
  const classStructureByNameMap = useMemo(() => {
    const map = new Map<string, typeof classFeeStructures[number]>();
    classFeeStructures.forEach(cs => {
      if (cs.className) map.set(cs.className, cs);
    });
    return map;
  }, [classFeeStructures]);

  const classStructureByIdMap = useMemo(() => {
    const map = new Map<string, typeof classFeeStructures[number]>();
    classFeeStructures.forEach(cs => {
      if (cs.classId) map.set(cs.classId, cs);
    });
    return map;
  }, [classFeeStructures]);

  const studentIdsByClassKey = useMemo(() => {
    const byId = new Map<string, Set<string>>();
    const byName = new Map<string, Set<string>>();
    activeBillingStudents.forEach(s => {
      if (s.classId) {
        let idSet = byId.get(s.classId);
        if (!idSet) {
          idSet = new Set<string>();
          byId.set(s.classId, idSet);
        }
        idSet.add(s.id);
      }
      if (s.className) {
        const key = s.className.trim().toLowerCase();
        let nameSet = byName.get(key);
        if (!nameSet) {
          nameSet = new Set<string>();
          byName.set(key, nameSet);
        }
        nameSet.add(s.id);
      }
    });
    return { byId, byName };
  }, [activeBillingStudents]);

  // Helper to resolve ClassFeeStructure for an invoice in O(1)
  const getStructureForClassName = (className: string) =>
    classStructureByNameMap.get(className);

  // Enrich each active student's invoice with period-specific metrics (Archived students excluded)
  const enrichedInvoices = useMemo(() => {
    return feeInvoices
      .filter(inv => !archivedStudentIds.has(inv.studentId))
      .map(inv => {
        const classStructure = classStructureByNameMap.get(inv.className);
        const metrics = getInvoicePeriodMetrics(inv, selectedFeeMonth, {
          autoLateFineEnabled,
          lateFineRate,
          classFeeStructure: classStructure,
          sessionStartYear,
          sessionStartMonth,
        });
        return {
          invoice: inv,
          classStructure,
          metrics,
        };
      });
  }, [
    feeInvoices,
    archivedStudentIds,
    classStructureByNameMap,
    selectedFeeMonth,
    autoLateFineEnabled,
    lateFineRate,
    sessionStartYear,
    sessionStartMonth,
  ]);

  // Filtered Invoices
  const filteredEnrichedInvoices = useMemo(() => {
    return enrichedInvoices.filter(({ invoice: inv, metrics }) => {
      const q = searchQuery.toLowerCase().trim();
      const matchSearch =
        !q ||
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.studentName.toLowerCase().includes(q) ||
        inv.rollId.toLowerCase().includes(q) ||
        inv.className.toLowerCase().includes(q);

      const matchStatus = statusFilter === 'All' || metrics.status === statusFilter;
      const matchClass = classFilter === 'All' || inv.className === classFilter;
      const matchBilling = billingFilter === 'All' || metrics.billingMode === billingFilter;

      return matchSearch && matchStatus && matchClass && matchBilling;
    });
  }, [enrichedInvoices, searchQuery, statusFilter, classFilter, billingFilter]);

  const totalLedgerPages = Math.max(1, Math.ceil(filteredEnrichedInvoices.length / INVOICES_PER_PAGE));
  const safeLedgerPage = Math.min(ledgerPage, totalLedgerPages);

  useEffect(() => {
    setLedgerPage(1);
  }, [searchQuery, statusFilter, classFilter, billingFilter, selectedFeeMonth]);

  useEffect(() => {
    if (ledgerPage > totalLedgerPages) {
      setLedgerPage(totalLedgerPages);
    }
  }, [ledgerPage, totalLedgerPages]);

  const paginatedEnrichedInvoices = useMemo(() => {
    const startIdx = (safeLedgerPage - 1) * INVOICES_PER_PAGE;
    return filteredEnrichedInvoices.slice(startIdx, startIdx + INVOICES_PER_PAGE);
  }, [filteredEnrichedInvoices, safeLedgerPage]);

  // Collection Totals in PKR (reflects the specific selected month for Month-Wise invoices)
  const summary = useMemo(() => {
    let totalBilled = 0;
    let collected = 0;
    let pending = 0;
    let overdue = 0;
    let dueActivatedCount = 0;

    filteredEnrichedInvoices.forEach(({ metrics }) => {
      totalBilled += metrics.billedAmount + metrics.lateFine + metrics.customFinesTotal;
      collected += metrics.paidAmount + metrics.paidCustomFinesTotal;
      if (metrics.isDueActivated && metrics.pendingAmount > 0) {
        dueActivatedCount += 1;
      }
      if (metrics.status === 'Overdue') {
        overdue += metrics.pendingAmount;
      } else {
        pending += metrics.pendingAmount;
      }
    });

    const rate = totalBilled > 0 ? Math.round((collected / totalBilled) * 100) : 0;
    return { totalBilled, collected, pending, overdue, rate, dueActivatedCount };
  }, [filteredEnrichedInvoices]);

  // Logged-in Student Personal Fee Resolution (strictly isolated for Student / Parent / non-Admin roles)
  const activePortalStudent = useMemo(
    () => resolveLoggedInStudent(students, userProfile),
    [students, userProfile]
  );

  const personalInvoices = useMemo(
    () => filterStudentPersonalFeeInvoices(feeInvoices, activePortalStudent, userProfile),
    [feeInvoices, activePortalStudent, userProfile]
  );

  const personalEnrichedInvoices = useMemo(() => {
    return personalInvoices.map(inv => {
      const classStructure = classStructureByNameMap.get(inv.className);
      const metrics = getInvoicePeriodMetrics(inv, selectedFeeMonth, {
        autoLateFineEnabled,
        lateFineRate,
        classFeeStructure: classStructure,
        sessionStartYear,
        sessionStartMonth,
      });
      return {
        invoice: inv,
        classStructure,
        metrics,
      };
    });
  }, [
    personalInvoices,
    classStructureByNameMap,
    selectedFeeMonth,
    autoLateFineEnabled,
    lateFineRate,
    sessionStartYear,
    sessionStartMonth,
  ]);

  const personalPayments = useMemo(() => {
    if (!activePortalStudent) return [];
    const targetName = activePortalStudent.fullName.toLowerCase().trim();
    const personalInvoiceIds = new Set(personalInvoices.map(i => i.id));
    return feePayments.filter(
      p =>
        p.studentId === activePortalStudent.id ||
        personalInvoiceIds.has(p.invoiceId) ||
        p.studentName.toLowerCase().trim() === targetName
    );
  }, [feePayments, activePortalStudent, personalInvoices]);

  const personalFeeSummary = useMemo(() => {
    let pendingBalance = 0;
    let hasOverdue = false;
    let hasPending = false;
    let activeDueDate = `${selectedFeeMonth}-10`;

    personalEnrichedInvoices.forEach(({ metrics }) => {
      pendingBalance += metrics.pendingAmount;
      activeDueDate = metrics.dueDate || activeDueDate;
      if (metrics.status === 'Overdue' || (metrics.pendingAmount > 0 && metrics.isDueActivated)) {
        hasOverdue = true;
      } else if (metrics.pendingAmount > 0) {
        hasPending = true;
      }
    });

    const overallStatus: 'Paid' | 'Pending' | 'Overdue' =
      pendingBalance <= 0 ? 'Paid' : hasOverdue ? 'Overdue' : hasPending ? 'Pending' : 'Paid';

    // Determine Last Paid Fee from personalPayments or paid monthlyBreakdown
    const latestPayment = personalPayments[0] || null;
    const primaryPersonalEnriched = personalEnrichedInvoices[0] || null;
    const lastPaidAmount = latestPayment
      ? latestPayment.amount
      : primaryPersonalEnriched && primaryPersonalEnriched.metrics.paidAmount > 0
        ? primaryPersonalEnriched.metrics.paidAmount
        : 0;
    const lastPaidPeriod =
      latestPayment?.billingMonth ||
      (primaryPersonalEnriched && primaryPersonalEnriched.metrics.paidAmount > 0
        ? primaryPersonalEnriched.metrics.periodLabel
        : 'No payment recorded');
    const lastPaidDate =
      latestPayment?.transactionDate ||
      (primaryPersonalEnriched && primaryPersonalEnriched.metrics.paidAmount > 0
        ? primaryPersonalEnriched.metrics.dueDate
        : '');
    const lastPaidReceiptId =
      latestPayment?.receiptId ||
      (primaryPersonalEnriched && primaryPersonalEnriched.metrics.paidAmount > 0
        ? `REC-${selectedFeeMonth.replace('-', '')}-${primaryPersonalEnriched.invoice.rollId.replace(/\D/g, '') || '101'}`
        : null);

    return {
      pendingBalance,
      overallStatus,
      activeDueDate,
      lastPaidAmount,
      lastPaidPeriod,
      lastPaidDate,
      lastPaidReceiptId,
      latestPayment,
      primaryPersonalEnriched,
    };
  }, [personalEnrichedInvoices, personalPayments, selectedFeeMonth]);

  // Open Collect / Adjust Fee Modal for a specific invoice (and specific month if Month-Wise)
  const handleOpenPayment = (inv: FeeInvoice, monthKeyOverride?: string) => {
    if (!canManageFees) return;
    const targetMonth = monthKeyOverride || selectedFeeMonth;
    const classStructure = getStructureForClassName(inv.className);
    const metrics = getInvoicePeriodMetrics(inv, targetMonth, {
      autoLateFineEnabled,
      lateFineRate,
      classFeeStructure: classStructure,
      sessionStartYear,
      sessionStartMonth,
    });
    const monthRec = inv.monthlyBreakdown?.find(m => m.monthKey === targetMonth);

    const initWaiveLateFine = Boolean(monthRec?.waiveLateFine || inv.waiveLateFine);
    const initWaiveFullFee = Boolean(monthRec?.waiveFullFee || inv.waiveFullFee);
    const initDiscType: StudentDiscountType =
      monthRec?.discountType || inv.studentDiscountType || 'PKR';
    const initDiscVal =
      monthRec?.discountValue !== undefined
        ? monthRec.discountValue
        : inv.studentDiscountValue || 0;
    const initDiscScope: StudentDiscountScope =
      monthRec?.discountScope || inv.studentDiscountScope || 'single_month';
    const initReason =
      monthRec?.waiverReason ||
      monthRec?.discountReason ||
      inv.waiverReason ||
      inv.studentDiscountReason ||
      '';

    setSelectedInvoiceForPay(inv);
    setPayTargetMonthKey(targetMonth);
    setWaiveLateFine(initWaiveLateFine);
    setWaiveFullFee(initWaiveFullFee);
    setStudentDiscountType(initDiscType);
    setStudentDiscountValue(initDiscVal);
    setStudentDiscountScope(initDiscScope);
    setWaiverOrDiscountReason(initReason);

    setPayAmount(metrics.pendingAmount);
    setIsAdvancePayment(false);
    setPayNotes(
      metrics.billingMode === 'monthly'
        ? `${metrics.periodLabel} tuition fee collection`
        : `Installment payment for ${inv.invoiceNumber}`
    );
    setPaymentError(null);
    setPaymentModalOpen(true);
  };

  // Live preview of invoice + metrics inside the Collect / Adjust Fee modal
  const previewAdjustedPayState = useMemo(() => {
    if (!selectedInvoiceForPay) return null;
    const classStructure = getStructureForClassName(selectedInvoiceForPay.className);
    const previewInvoice = applyStudentFeeAdjustment(
      selectedInvoiceForPay,
      {
        targetMonthKey: payTargetMonthKey,
        waiveLateFine,
        waiveFullFee,
        discountType: studentDiscountType,
        discountValue: studentDiscountValue,
        discountScope: studentDiscountScope,
        reason: waiverOrDiscountReason,
      },
      { sessionStartYear, sessionStartMonth }
    );
    const previewMetrics = getInvoicePeriodMetrics(previewInvoice, payTargetMonthKey, {
      autoLateFineEnabled,
      lateFineRate,
      classFeeStructure: classStructure,
      sessionStartYear,
      sessionStartMonth,
    });
    return { previewInvoice, previewMetrics, classStructure };
  }, [
    selectedInvoiceForPay,
    payTargetMonthKey,
    waiveLateFine,
    waiveFullFee,
    studentDiscountType,
    studentDiscountValue,
    studentDiscountScope,
    waiverOrDiscountReason,
    classFeeStructures,
    autoLateFineEnabled,
    lateFineRate,
    sessionStartYear,
    sessionStartMonth,
  ]);

  // Keep payAmount synced with live preview pendingAmount when user toggles waivers or edits discount
  useEffect(() => {
    if (previewAdjustedPayState) {
      setPayAmount(previewAdjustedPayState.previewMetrics.pendingAmount);
    }
  }, [
    waiveLateFine,
    waiveFullFee,
    studentDiscountType,
    studentDiscountValue,
    studentDiscountScope,
  ]);

  // Save Waiver / Discount Only (without recording a cash collection receipt)
  const handleSaveAdjustmentOnly = () => {
    if (!canManageFees || !selectedInvoiceForPay || submittingPaymentRef.current || isSubmittingPayment) return;
    submittingPaymentRef.current = true;
    setIsSubmittingPayment(true);
    setPaymentError(null);
    try {
      const res = applyStudentFeeWaiverOrDiscount(selectedInvoiceForPay.id, {
        targetMonthKey: payTargetMonthKey,
        waiveLateFine,
        waiveFullFee,
        discountType: studentDiscountType,
        discountValue: Number(studentDiscountValue) || 0,
        discountScope: studentDiscountScope,
        reason: waiverOrDiscountReason.trim() || undefined,
      });
      if (res.success) {
        setPaymentModalOpen(false);
      } else {
        setPaymentError(res.message);
      }
    } finally {
      submittingPaymentRef.current = false;
      setIsSubmittingPayment(false);
    }
  };

  // Submit Payment (Applies Waiver/Discount + Payment ATOMICALLY inside recordPayment)
  const handleSubmitPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageFees || !selectedInvoiceForPay || !previewAdjustedPayState || submittingPaymentRef.current || isSubmittingPayment) return;

    submittingPaymentRef.current = true;
    setIsSubmittingPayment(true);
    setPaymentError(null);
    try {
      const { previewMetrics } = previewAdjustedPayState;
      const existingMonthAdj = selectedInvoiceForPay.monthlyBreakdown?.find(
        m => m.monthKey === payTargetMonthKey
      );

      const hasAdjustmentChanges =
        waiveLateFine ||
        waiveFullFee ||
        Number(studentDiscountValue) > 0 ||
        Boolean(waiverOrDiscountReason.trim()) ||
        Boolean(selectedInvoiceForPay.studentDiscountValue) ||
        Boolean(selectedInvoiceForPay.waiveLateFine) ||
        Boolean(selectedInvoiceForPay.waiveFullFee) ||
        Boolean(existingMonthAdj?.waiveLateFine) ||
        Boolean(existingMonthAdj?.waiveFullFee) ||
        Boolean(existingMonthAdj?.discountValue) ||
        Boolean(existingMonthAdj?.discountAmount) ||
        Boolean(existingMonthAdj?.discountReason) ||
        Boolean(existingMonthAdj?.waiverReason);

      const adjustmentPayload = hasAdjustmentChanges
        ? {
            targetMonthKey: payTargetMonthKey,
            waiveLateFine,
            waiveFullFee,
            discountType: studentDiscountType,
            discountValue: Number(studentDiscountValue) || 0,
            discountScope: studentDiscountScope,
            reason: waiverOrDiscountReason.trim() || undefined,
          }
        : undefined;

      // If full fee is waived or pending balance is 0 and payAmount is 0, apply waiver/discount only and close cleanly
      if (Number(payAmount) === 0 && (waiveFullFee || previewMetrics.pendingAmount === 0)) {
        if (adjustmentPayload) {
          const adjRes = applyStudentFeeWaiverOrDiscount(selectedInvoiceForPay.id, adjustmentPayload);
          if (!adjRes.success) {
            setPaymentError(adjRes.message);
            return;
          }
        }
        setPaymentModalOpen(false);
        setPlanModalInvoice(null);
        return;
      }

      const reasonNote = waiverOrDiscountReason.trim()
        ? ` [Note: ${waiverOrDiscountReason.trim()}]`
        : '';

      const now = new Date();
      const pad2 = (n: number) => String(n).padStart(2, '0');
      const localTimestamp = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ${pad2(now.getHours())}:${pad2(now.getMinutes())}`;

      const result = recordPayment({
        invoiceId: selectedInvoiceForPay.id,
        studentId: selectedInvoiceForPay.studentId,
        studentName: formatStudentDisplayName(selectedInvoiceForPay.studentName),
        amount: Number(payAmount),
        paymentMethod: payMethod,
        notes: `${payNotes}${reasonNote}`.trim(),
        isAdvancePayment,
        monthKey: payTargetMonthKey,
        feeAdjustment: adjustmentPayload,
        collectedBy: authorizedSignatoryName,
        transactionDate: localTimestamp,
      });

      if (result.success) {
        setPaymentModalOpen(false);
        setPlanModalInvoice(null);
        const receiptPayload: FeePayment = result.payment ?? {
          id: 'pay-new-' + Date.now(),
          receiptId: result.receiptId!,
          invoiceId: selectedInvoiceForPay.id,
          studentId: selectedInvoiceForPay.studentId,
          studentName: formatStudentDisplayName(selectedInvoiceForPay.studentName),
          amount: Number(payAmount),
          paymentMethod: payMethod,
          transactionDate: localTimestamp,
          collectedBy: authorizedSignatoryName,
          notes: `${payNotes}${reasonNote}`.trim(),
          billingMonth: previewMetrics.billingMode === 'monthly' ? previewMetrics.periodLabel : undefined,
        };
        setActiveReceipt(receiptPayload);
      } else {
        setPaymentError(result.message);
      }
    } finally {
      submittingPaymentRef.current = false;
      setIsSubmittingPayment(false);
    }
  };

  // Open Billing Plan Modal (Month-Wise vs Installments)
  const handleOpenPlanModal = (inv: FeeInvoice) => {
    if (!canManageFees) return;
    const classStructure = getStructureForClassName(inv.className);
    const metrics = getInvoicePeriodMetrics(inv, selectedFeeMonth, {
      autoLateFineEnabled,
      lateFineRate,
      classFeeStructure: classStructure,
      sessionStartYear,
      sessionStartMonth,
    });
    setPlanModalInvoice(inv);
    setPlanMode(metrics.billingMode);
    setInstallmentCount(inv.installments?.length >= 2 ? inv.installments.length : 3);
    setPlanDueDate(metrics.dueDate || `${selectedFeeMonth}-10`);
  };

  // Confirm Billing Mode / Installment Plan
  const handleSaveBillingPlan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageFees || !planModalInvoice) return;
    if (planMode === 'monthly') {
      setInvoiceBillingMode(planModalInvoice.id, 'monthly', installmentCount, planDueDate);
    } else {
      setInvoiceBillingMode(planModalInvoice.id, 'installment', installmentCount, planDueDate);
    }
    setPlanModalInvoice(null);
  };

  // Open Class Fee Structure Modal for a specific class
  const handleOpenClassStructureEditor = (cls: { id: string; name: string }) => {
    if (!canManageFees) return;
    const existing = classFeeStructures.find(
      cs => cs.classId === cls.id || cs.className === cls.name
    );
    const defaultDueDate = existing?.specificDueDate || `${selectedFeeMonth}-10`;
    const dueDay = Math.max(1, Math.min(31, parseInt(defaultDueDate.split('-')[2] || '10', 10) || 10));
    setEditingClassStructure({
      classId: cls.id,
      className: cls.name,
      billingMode: existing?.billingMode || 'monthly',
      monthlyTuitionFee: existing ? existing.monthlyTuitionFee : 4000,
      labFee: existing ? existing.labFee : 500,
      examFee: existing ? existing.examFee : 500,
      otherFee: existing ? existing.otherFee : 0,
      discount: existing ? existing.discount : 0,
      installmentCount: existing?.installmentCount || 3,
      specificDueDate: defaultDueDate,
      lateFineType: existing?.lateFineType || 'per_day',
      lateFineAmount: existing?.lateFineAmount !== undefined ? existing.lateFineAmount : 50,
      fineStartDay: existing?.fineStartDay || Math.min(31, dueDay + 1),
      fineEndDay:
        typeof existing?.fineEndDay === 'number'
          ? existing.fineEndDay
          : 31,
    });
  };

  const handleSaveClassStructure = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageFees || !editingClassStructure) return;
    saveClassFeeStructure({
      ...editingClassStructure,
      applyToStudents: true,
    });
    setEditingClassStructure(null);
  };

  // Generate / Sync Challans Handler
  const handleGenerateChallansSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageFees) return;
    updateFeeDueDate({
      specificDueDate: challanDueDate,
      monthKey: selectedFeeMonth,
      className: challanTargetClass,
    });
    setQuickDueDate(challanDueDate);
    setGenerateChallansOpen(false);
    addToast({
      type: 'success',
      title: 'Monthly Challans Generated',
      message: `Issued ${activeMonthObj.label} fee challans for ${
        challanTargetClass === 'All' ? 'all classes' : challanTargetClass
      } with due date ${formatDisplayDate(challanDueDate)}.`,
    });
  };

  // WhatsApp Reminder Handler
  const handleSendWhatsAppReminder = (inv: FeeInvoice, pendingAmt: number, dueDateStr: string) => {
    const cleanName = formatStudentDisplayName(inv.studentName);
    addToast({
      type: 'info',
      title: `WhatsApp Reminder Queued • ${cleanName}`,
      message: `Sent fee reminder for ${formatPKR(pendingAmt)} (${activeMonthObj.label}, due ${formatDisplayDate(
        dueDateStr
      )}) to guardian of ${cleanName} (${inv.rollId}).`,
    });
  };

  // Export Financial CSV in PKR
  const handleExportCsv = () => {
    const headers = [
      'Invoice #',
      'Student Name',
      'Roll ID',
      'Class',
      'Billing Mode',
      'Active Period',
      'Period Billed (PKR)',
      'Period Paid (PKR)',
      'Period Pending (PKR)',
      'Late Fine (PKR)',
      'Due Date',
      'Status',
    ];
    const rows = filteredEnrichedInvoices.map(({ invoice: inv, metrics }) => [
      inv.invoiceNumber,
      formatStudentDisplayName(inv.studentName),
      inv.rollId,
      inv.className,
      metrics.billingMode === 'monthly' ? 'Month-Wise Division' : 'Installment System',
      metrics.periodLabel,
      metrics.billedAmount,
      metrics.paidAmount,
      metrics.pendingAmount,
      metrics.lateFine,
      formatDisplayDate(metrics.dueDate),
      metrics.status,
    ]);
    exportToCsv(`Financial_Ledger_${selectedFeeMonth}_PKR`, headers, rows);
  };

  const openPersonalReceiptForInvoice = (
    inv: FeeInvoice,
    metrics: ReturnType<typeof getInvoicePeriodMetrics>,
    monthKeyForReceipt: string
  ) => {
    const cleanStudentName = formatStudentDisplayName(inv.studentName);
    const existingReceipt = personalPayments.find(
      p =>
        p.invoiceId === inv.id &&
        (!p.billingMonth || p.billingMonth === metrics.periodLabel)
    );
    if (existingReceipt) {
      setActiveReceipt(existingReceipt);
      return;
    }
    const monthRec = inv.monthlyBreakdown?.find(m => m.monthKey === monthKeyForReceipt);
    setActiveReceipt({
      id: `rec-view-${inv.id}-${monthKeyForReceipt}`,
      receiptId:
        monthRec?.receiptId ||
        `REC-${monthKeyForReceipt.replace('-', '')}-${inv.rollId.replace(/\D/g, '') || '101'}`,
      invoiceId: inv.id,
      studentId: inv.studentId,
      studentName: cleanStudentName,
      amount: metrics.paidAmount,
      paymentMethod: 'Bank Transfer',
      transactionDate: monthRec?.paidDate || metrics.dueDate,
      collectedBy: 'Bursary Office',
      notes: metrics.studentDiscountReason
        ? `Settled (${metrics.studentDiscountReason})`
        : `Settled tuition fee for ${metrics.periodLabel}`,
      billingMonth: metrics.periodLabel,
    });
  };

  return (
    <div className="space-y-6">
      {/* STRICT STUDENT / NON-ADMIN PERSONAL FEE VIEW (Hides school-wide ledger, other students, and admin controls) */}
      {!canManageFees ? (
        <div className="space-y-6">
          {/* Student Personal Fee Header */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-2xs p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                  Fee Invoices &amp; Receipts
                </h1>
                {activePortalStudent && (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/60 capitalize">
                    {formatStudentDisplayName(activePortalStudent.fullName)} • {activePortalStudent.rollId} • {activePortalStudent.className}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Personal tuition fee status, monthly billing challans, and official payment receipts for {activeMonthObj.label}.
              </p>
            </div>

            {/* Clean Month Switcher Pill Bar for Personal View (No Session Start or Admin Controls) */}
            <div className="flex items-center gap-2 self-start sm:self-auto">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Billing Month:
              </span>
              <select
                aria-label="Select Personal Billing Month"
                value={selectedFeeMonth}
                onChange={e => setSelectedFeeMonth(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs font-semibold cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {monthOptions.map(m => (
                  <option key={m.monthKey} value={m.monthKey}>
                    {m.label} {m.monthKey === getCurrentMonthKey() ? '(Current)' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 2-Card Personal Summary Strip: My Pending Balance & Last Paid Fee */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Card 1: My Pending Balance */}
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  My Pending Balance
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                    personalFeeSummary.overallStatus === 'Paid'
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/60'
                      : personalFeeSummary.overallStatus === 'Overdue'
                        ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200/80 dark:border-rose-800/60'
                        : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/60'
                  }`}
                >
                  {personalFeeSummary.overallStatus === 'Paid'
                    ? 'Paid'
                    : personalFeeSummary.overallStatus === 'Overdue'
                      ? 'Pending / Overdue'
                      : 'Pending'}
                </span>
              </div>

              <div className="mt-3 flex items-baseline justify-between gap-3">
                <div className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums tracking-tight">
                  {formatPKR(personalFeeSummary.pendingBalance)}
                </div>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {activeMonthObj.label} Cycle
                </span>
              </div>

              <div className="mt-2 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>
                  {personalFeeSummary.pendingBalance <= 0
                    ? `All tuition dues settled for ${activeMonthObj.label}`
                    : `Due Date: ${formatDisplayDate(personalFeeSummary.activeDueDate)}`}
                </span>
                <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                  {activePortalStudent?.rollId || 'STU-101'}
                </span>
              </div>
            </div>

            {/* Card 2: Last Paid Fee */}
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Last Paid Fee
                </span>
                {personalFeeSummary.lastPaidReceiptId ? (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/60">
                    {personalFeeSummary.lastPaidReceiptId}
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                    No Receipt Yet
                  </span>
                )}
              </div>

              <div className="mt-3 flex items-baseline justify-between gap-3">
                <div className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums tracking-tight">
                  {formatPKR(personalFeeSummary.lastPaidAmount)}
                </div>
                <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  {personalFeeSummary.lastPaidAmount > 0 ? 'Verified Payment' : 'Awaiting Payment'}
                </span>
              </div>

              <div className="mt-2 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>
                  {personalFeeSummary.lastPaidAmount > 0
                    ? `${personalFeeSummary.lastPaidPeriod}${
                        personalFeeSummary.lastPaidDate
                          ? ` • ${formatDisplayDate(personalFeeSummary.lastPaidDate)}`
                          : ''
                      }`
                    : 'No settled fee receipt on record'}
                </span>
                {personalFeeSummary.primaryPersonalEnriched &&
                  personalFeeSummary.lastPaidAmount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (personalFeeSummary.latestPayment) {
                          setActiveReceipt(personalFeeSummary.latestPayment);
                        } else if (personalFeeSummary.primaryPersonalEnriched) {
                          openPersonalReceiptForInvoice(
                            personalFeeSummary.primaryPersonalEnriched.invoice,
                            personalFeeSummary.primaryPersonalEnriched.metrics,
                            selectedFeeMonth
                          );
                        }
                      }}
                      className="text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>View Receipt</span>
                    </button>
                  )}
              </div>
            </div>
          </div>

          {/* Personal Fee Invoices Table (Strictly Filtered to Logged-In Student Only) */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-2xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  My Tuition Fee Challans &amp; Receipts
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Showing personal fee records strictly for{' '}
                  <span className="font-semibold text-slate-700 dark:text-slate-200 capitalize">
                    {formatStudentDisplayName(activePortalStudent?.fullName || 'Student')}
                  </span>{' '}
                  ({activePortalStudent?.rollId || 'STU-101'})
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-mono font-semibold self-start sm:self-auto">
                {personalEnrichedInvoices.length}{' '}
                {personalEnrichedInvoices.length === 1 ? 'Personal Record' : 'Personal Records'}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs divide-y divide-slate-200/80 dark:divide-slate-800">
                <thead className="bg-slate-50/80 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-normal text-[10.5px]">
                  <tr>
                    <th className="py-3 px-4 whitespace-nowrap">Challan Ref</th>
                    <th className="py-3 px-3 whitespace-nowrap">Student</th>
                    <th className="py-3 px-3 whitespace-nowrap">Billing Period</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Net Billed</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Paid Amount</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Pending Balance</th>
                    <th className="py-3 px-3 whitespace-nowrap">Due Date</th>
                    <th className="py-3 px-3 whitespace-nowrap">Status</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Receipt / Challan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {personalEnrichedInvoices.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-slate-400 dark:text-slate-500">
                        No personal fee challans found for {activeMonthObj.label}.
                      </td>
                    </tr>
                  ) : (
                    personalEnrichedInvoices.map(({ invoice: inv, metrics }) => {
                      const cleanStudentName = formatStudentDisplayName(inv.studentName);
                      const formattedDueDate = formatDisplayDate(metrics.dueDate);
                      const dueSubtext = formatDueStatusSubtext(metrics);
                      const cleanChallanRef = formatCleanChallanReference(
                        inv.invoiceNumber,
                        inv.id
                      );

                      return (
                        <tr
                          key={inv.id}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="py-3.5 px-4 font-mono font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                            {cleanChallanRef}
                          </td>
                          <td className="py-3.5 px-3 whitespace-nowrap">
                            <div className="font-semibold text-slate-900 dark:text-slate-100 capitalize">
                              {cleanStudentName}
                            </div>
                            <div className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                              {inv.rollId} • {inv.className}
                            </div>
                          </td>
                          <td className="py-3.5 px-3 whitespace-nowrap">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-medium">
                              {metrics.periodLabel}
                            </span>
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {formatPKR(metrics.billedAmount + metrics.lateFine)}
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                            {formatPKR(metrics.paidAmount)}
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {formatPKR(metrics.pendingAmount)}
                          </td>
                          <td className="py-3.5 px-3 whitespace-nowrap">
                            <div className="font-medium text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                              {formattedDueDate}
                            </div>
                            {metrics.status === 'Overdue' && dueSubtext && (
                              <div className="text-[11px] font-medium mt-0.5 text-rose-600 dark:text-rose-400">
                                {dueSubtext}
                              </div>
                            )}
                          </td>
                          <td className="py-3.5 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                                metrics.status === 'Paid'
                                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border-emerald-200/80 dark:border-emerald-800/60'
                                  : metrics.status === 'Overdue'
                                    ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400 border-rose-200/80 dark:border-rose-800/60'
                                    : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border-amber-200/80 dark:border-amber-800/60'
                              }`}
                            >
                              {metrics.status}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                if (metrics.status === 'Paid') {
                                  openPersonalReceiptForInvoice(inv, metrics, selectedFeeMonth);
                                } else {
                                  setActiveChallanInvoice(inv);
                                }
                              }}
                              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer shadow-2xs"
                            >
                              <Printer className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                              <span>
                                {metrics.status === 'Paid' ? 'Print Receipt' : 'View Challan'}
                              </span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Top Enterprise Header & Bottom-Bordered Navigation Tabs (Admin Only) */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-2xs px-5 pt-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4">
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                  Fee &amp; Financial Management
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Manage student billing ledgers, class-wise fee structures, installment schedules, and verified receipts.
                </p>
              </div>

              {/* Right Controls: Institution Switcher + Export + Single Primary Indigo-600 CTA */}
              <div className="flex flex-wrap items-center gap-2.5">
                {currentRole === 'super_admin' && institutions.length > 0 && (
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs">
                    <Building2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                    <select
                      value={currentInstitution.id}
                      onChange={e => setCurrentInstitutionId(e.target.value)}
                      aria-label="Select Institution"
                      className="bg-transparent text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer"
                    >
                      {institutions.map(inst => (
                        <option key={inst.id} value={inst.id}>
                          {inst.name} ({inst.code})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  <span>Export CSV</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setChallanDueDate(quickDueDate);
                    setGenerateChallansOpen(true);
                  }}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                >
                  <span>+ Generate Challans</span>
                </button>
              </div>
            </div>

            {/* Clean Bottom-Bordered Navigation Tabs */}
            <div className="flex items-center gap-6 border-t border-slate-100 dark:border-slate-800 -mx-5 px-5 overflow-x-auto">
              <button
                type="button"
                onClick={() => setActiveTab('invoices')}
                className={`py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                  activeTab === 'invoices'
                    ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 dark:border-indigo-400'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:border-slate-300'
                }`}
              >
                <CreditCard className="w-4 h-4" />
                <span>Student Fee Ledger</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-mono tabular-nums ${
                    activeTab === 'invoices'
                      ? 'bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {enrichedInvoices.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('structures')}
                className={`py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                  activeTab === 'structures'
                    ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 dark:border-indigo-400'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:border-slate-300'
                }`}
              >
                <Layers className="w-4 h-4" />
                <span>Class Fee Structures</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-mono tabular-nums ${
                    activeTab === 'structures'
                      ? 'bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {institutionClassList.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('payments')}
                className={`py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                  activeTab === 'payments'
                    ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 dark:border-indigo-400'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:border-slate-300'
                }`}
              >
                <Printer className="w-4 h-4" />
                <span>Payment Receipts</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-mono tabular-nums ${
                    activeTab === 'payments'
                      ? 'bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {feePayments.length}
                </span>
              </button>
            </div>
          </div>

          {/* UPGRADED SESSION CONTROLS & 12-MONTH FULL-WIDTH GRID (ZERO HORIZONTAL SCROLLBAR) */}
          {activeTab === 'invoices' && (
        <>
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 p-4 shadow-2xs space-y-3">
            {/* Top Row: Session Start Year, Session Start Month, Active Session Span Badge & Due Date Quick Control */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2.5">
                {/* Session Start Year Selector */}
                <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                  <Calendar className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Session Year:
                  </span>
                  <select
                    aria-label="Session Start Year"
                    value={sessionStartYear}
                    onChange={e => setSessionStartYear(Number(e.target.value))}
                    className="bg-transparent text-xs font-bold text-slate-900 dark:text-slate-100 font-mono focus:outline-none cursor-pointer"
                  >
                    <option value={2025}>2025–2026</option>
                    <option value={2026}>2026–2027</option>
                    <option value={2027}>2027–2028</option>
                  </select>
                </div>

                {/* Session Start Month Selector */}
                <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Session Start Month:
                  </span>
                  <select
                    aria-label="Session Start Month"
                    value={sessionStartMonth}
                    onChange={e => setSessionStartMonth(Number(e.target.value))}
                    className="bg-transparent text-xs font-bold text-indigo-600 dark:text-indigo-400 focus:outline-none cursor-pointer"
                  >
                    {SESSION_START_MONTH_OPTIONS.map(opt => (
                      <option key={opt.monthNumber} value={opt.monthNumber}>
                        {opt.sessionLabel}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Right: Specific Due Date Quick Control */}
              {canManageFees && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800/70 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
                    <CalendarCheck className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                    <span className="text-slate-600 dark:text-slate-300 font-medium">
                      Due Date ({activeMonthObj.monthShort}):
                    </span>
                    <input
                      type="date"
                      aria-label="Specific Fee Due Date"
                      value={quickDueDate}
                      onChange={e => setQuickDueDate(e.target.value)}
                      className="bg-transparent text-slate-900 dark:text-slate-100 font-mono text-xs font-semibold focus:outline-none cursor-pointer"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateFeeDueDate({
                          specificDueDate: quickDueDate,
                          monthKey: selectedFeeMonth,
                          className: classFilter,
                        })
                      }
                      className="ml-1 px-2.5 py-0.5 rounded bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-[11px] transition-colors cursor-pointer"
                    >
                      Apply
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Row: Full-Width 12-Month Grid (grid-cols-6 lg:grid-cols-12) with zero horizontal scrollbar */}
            <div
              role="tablist"
              aria-label="Billing Month Selector"
              className="grid grid-cols-6 lg:grid-cols-12 gap-1.5"
            >
              {monthOptions.map(m => {
                const isSelected = m.monthKey === selectedFeeMonth;
                const isCurrentCalendarMonth = m.monthKey === getCurrentMonthKey();
                const shortYear = String(m.year).slice(-2);
                return (
                  <button
                    key={m.monthKey}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setSelectedFeeMonth(m.monthKey)}
                    className={`py-2 px-1.5 rounded-lg text-center transition-all cursor-pointer border flex flex-col items-center justify-center relative ${
                      isSelected
                        ? 'bg-indigo-600 border-indigo-600 text-white shadow-xs'
                        : isCurrentCalendarMonth
                          ? 'bg-indigo-50/60 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100/70'
                          : 'bg-slate-50/80 dark:bg-slate-800/70 border-slate-200/80 dark:border-slate-700/80 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="text-xs font-bold leading-tight">
                      {m.monthShort} &apos;{shortYear}
                    </span>
                    {isCurrentCalendarMonth && (
                      <span
                        className={`text-[9px] font-semibold leading-none mt-0.5 ${
                          isSelected ? 'text-indigo-100' : 'text-indigo-600 dark:text-indigo-400'
                        }`}
                      >
                        Current
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4 Fintech KPI Cards (Slate-900 currency numbers with single-line semantic status badges) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* KPI 1: Billed Fee */}
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  Total Billed ({activeMonthObj.monthShort})
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 whitespace-nowrap shrink-0">
                  {filteredEnrichedInvoices.length} {filteredEnrichedInvoices.length === 1 ? 'Challan' : 'Challans'}
                </span>
              </div>
              <div className="mt-3 text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums tracking-tight">
                {formatPKR(summary.totalBilled)}
              </div>
              <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                Active cycle billing for {activeMonthObj.label}
              </div>
            </div>

            {/* KPI 2: Collected */}
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Collected ({activeMonthObj.monthShort})
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60">
                  {summary.rate}% Settled
                </span>
              </div>
              <div className="mt-3 text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums tracking-tight">
                {formatPKR(summary.collected)}
              </div>
              <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                Verified collections for {activeMonthObj.label}
              </div>
            </div>

            {/* KPI 3: Pending Fee */}
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Pending Fee ({activeMonthObj.monthShort})
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60">
                  Awaiting
                </span>
              </div>
              <div className="mt-3 text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums tracking-tight">
                {formatPKR(summary.pending)}
              </div>
              <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                Current cycle receivable balance
              </div>
            </div>

            {/* KPI 4: Overdue */}
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Overdue ({activeMonthObj.monthShort})
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-800/60">
                  {summary.dueActivatedCount} Past Due
                </span>
              </div>
              <div className="mt-3 text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono tabular-nums tracking-tight">
                {formatPKR(summary.overdue)}
              </div>
              <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                Accounts past activated due date
              </div>
            </div>
          </div>

          {/* Search & Filter Toolbar */}
          <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
            <div className="relative flex-1 max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search student name, roll ID, challan #, or class..."
                className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter by Class"
                value={classFilter}
                onChange={e => setClassFilter(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium cursor-pointer"
              >
                <option value="All">All Classes</option>
                {institutionClassList.map(c => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by Billing System"
                value={billingFilter}
                onChange={e => setBillingFilter(e.target.value as any)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium cursor-pointer"
              >
                <option value="All">All Billing Plans</option>
                <option value="monthly">Month-Wise (Default)</option>
                <option value="installment">Installment Plan</option>
              </select>

              <select
                aria-label="Filter by Fee Status"
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value as any)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium cursor-pointer"
              >
                <option value="All">All Statuses</option>
                <option value="Paid">Paid</option>
                <option value="Partial">Partial</option>
                <option value="Pending">Pending</option>
                <option value="Overdue">Overdue</option>
              </select>
            </div>
          </div>

          {/* Upgraded Student Fee Ledger Table (Zero Horizontal Scrollbar on Desktop) */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs divide-y divide-slate-200/80 dark:divide-slate-800">
                <thead className="bg-slate-50/80 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-normal text-[10.5px]">
                  <tr>
                    <th className="py-3 px-3 whitespace-nowrap">Student</th>
                    <th className="py-3 px-1.5 whitespace-nowrap">Billing Plan</th>
                    <th className="py-3 px-1.5 text-right whitespace-nowrap">Billed ({activeMonthObj.monthShort})</th>
                    <th className="py-3 px-1.5 text-right whitespace-nowrap">Pending / Paid</th>
                    <th className="py-3 px-1.5 whitespace-nowrap">Due Date</th>
                    <th className="py-3 px-1.5 whitespace-nowrap">Status</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredEnrichedInvoices.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-400 dark:text-slate-500">
                        No student fee records match the selected filters for {activeMonthObj.label}.
                      </td>
                    </tr>
                  ) : (
                    paginatedEnrichedInvoices.map(({ invoice: inv, metrics }) => {
                      const cleanStudentName = formatStudentDisplayName(inv.studentName);
                      const formattedDueDate = formatDisplayDate(metrics.dueDate);
                      const dueSubtext = formatDueStatusSubtext(metrics);

                      return (
                        <tr
                          key={inv.id}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          {/* Student Name ("Ali") + "STU-102 • Class 8 • INV-2026-619" + Active Discount / Waiver Badges */}
                          <td className="py-3 px-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-slate-900 dark:text-slate-100 text-sm leading-tight whitespace-nowrap">
                                {cleanStudentName}
                              </span>
                              {metrics.studentDiscountBadge && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/60 whitespace-nowrap">
                                  {metrics.studentDiscountBadge}
                                </span>
                              )}
                              {metrics.isLateFineWaived && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60 whitespace-nowrap">
                                  Late Fine Waived
                                </span>
                              )}
                            </div>
                            <div className="text-[10.5px] font-mono tracking-tight text-slate-500 dark:text-slate-400 mt-0.5 whitespace-nowrap">
                              {inv.rollId} • {inv.className} • {inv.invoiceNumber}
                            </div>
                            {metrics.studentDiscountReason && (
                              <div className="text-[10px] text-slate-500 dark:text-slate-400 italic mt-0.5">
                                Note: {metrics.studentDiscountReason}
                              </div>
                            )}
                          </td>

                          {/* Billing Plan Button */}
                          <td className="py-3 px-1.5 whitespace-nowrap">
                            {canManageFees ? (
                              <button
                                type="button"
                                onClick={() => handleOpenPlanModal(inv)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-indigo-300 text-[11px] font-medium border border-slate-200/80 dark:border-slate-700 transition-colors cursor-pointer whitespace-nowrap"
                                title="View 12-Month Schedule or Switch Billing System"
                              >
                                <Split className="w-3 h-3 text-indigo-600 dark:text-indigo-400 shrink-0" />
                                <span>
                                  {metrics.billingMode === 'monthly'
                                    ? `Month-Wise (${activeMonthObj.monthShort})`
                                    : metrics.periodLabel}
                                </span>
                              </button>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-[11px] font-medium whitespace-nowrap">
                                {metrics.billingMode === 'monthly'
                                  ? `Month-Wise (${activeMonthObj.monthShort})`
                                  : metrics.periodLabel}
                              </span>
                            )}
                          </td>

                          {/* Billed */}
                          <td className="py-3 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {formatPKR(metrics.billedAmount)}
                            </div>
                            {metrics.studentDiscountAmount > 0 && (
                              <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">
                                Base {formatPKR(metrics.baseBilledAmount)} (-{formatPKR(metrics.studentDiscountAmount)})
                              </div>
                            )}
                            {metrics.lateFine > 0 ? (
                              <div className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                                + {formatPKR(metrics.lateFine)} late fine
                              </div>
                            ) : metrics.isLateFineWaived ? (
                              <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">
                                Fine Waived (PKR 0)
                              </div>
                            ) : null}
                            {metrics.customFinesTotal > 0 && (
                              <div className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">
                                + {formatPKR(metrics.customFinesTotal)} custom fine
                                {metrics.monthCustomFines.length > 1 ? 's' : ''}
                              </div>
                            )}
                          </td>

                          {/* Pending / Paid */}
                          <td className="py-3 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="font-bold text-slate-900 dark:text-slate-100">
                              {formatPKR(metrics.pendingAmount)}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              Paid: {formatPKR(metrics.paidAmount + metrics.paidCustomFinesTotal)}
                            </div>
                          </td>

                          {/* Due Date (Show ONLY date for Paid/Pending; show overdue days in red strictly when Overdue) */}
                          <td className="py-3 px-1.5 whitespace-nowrap">
                            <div className="font-medium text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                              {formattedDueDate}
                            </div>
                            {metrics.status === 'Overdue' && dueSubtext && (
                              <div className="text-[11px] font-medium mt-0.5 text-rose-600 dark:text-rose-400">
                                {dueSubtext}
                              </div>
                            )}
                          </td>

                          {/* Status Pill */}
                          <td className="py-3 px-1.5 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                metrics.status === 'Paid'
                                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200/80 dark:border-emerald-800/60'
                                  : metrics.status === 'Overdue'
                                    ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400 border border-rose-200/80 dark:border-rose-800/60'
                                    : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-200/80 dark:border-amber-800/60'
                              }`}
                            >
                              {metrics.isFullFeeWaived ? 'Waived (100%)' : metrics.status}
                            </span>
                          </td>

                          {/* Actions: Unpaid -> "Collect / Adjust" + Print + WhatsApp; Paid -> ONLY "Adjust" + Print Receipt + WhatsApp */}
                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              {metrics.status !== 'Paid' ? (
                                canManageFees ? (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenPayment(inv, selectedFeeMonth)}
                                    className="px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold shadow-2xs transition-colors cursor-pointer whitespace-nowrap"
                                  >
                                    Collect / Adjust
                                  </button>
                                ) : (
                                  <span className="text-slate-400 text-xs font-medium px-2">View Only</span>
                                )
                              ) : (
                                canManageFees && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenPayment(inv, selectedFeeMonth)}
                                    className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors"
                                    title="Adjust Fee Waiver or Discount"
                                  >
                                    Adjust
                                  </button>
                                )
                              )}

                              {canManageFees && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenFineModal(inv)}
                                  title="Add or manage custom fines for this student"
                                  className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                                    metrics.unpaidCustomFinesTotal > 0
                                      ? 'bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/70 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70'
                                      : 'bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/70 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70'
                                  }`}
                                >
                                  {metrics.unpaidCustomFinesTotal > 0
                                    ? `Fine (${metrics.monthCustomFines.filter(f => f.status !== 'Paid').length})`
                                    : 'Fine'}
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => {
                                  if (metrics.status === 'Paid') {
                                    const existingReceipt = feePayments.find(
                                      p =>
                                        p.invoiceId === inv.id &&
                                        (!p.billingMonth || p.billingMonth === metrics.periodLabel)
                                    );
                                    if (existingReceipt) {
                                      setActiveReceipt(existingReceipt);
                                    } else {
                                      const monthRec = inv.monthlyBreakdown?.find(
                                        m => m.monthKey === selectedFeeMonth
                                      );
                                      setActiveReceipt({
                                        id: `rec-view-${inv.id}-${selectedFeeMonth}`,
                                        receiptId:
                                          monthRec?.receiptId ||
                                          `REC-${selectedFeeMonth.replace('-', '')}-${inv.rollId.replace(/\D/g, '') || '101'}`,
                                        invoiceId: inv.id,
                                        studentId: inv.studentId,
                                        studentName: cleanStudentName,
                                        amount: metrics.paidAmount,
                                        paymentMethod: 'Bank Transfer',
                                        transactionDate: monthRec?.paidDate || metrics.dueDate,
                                        collectedBy: 'Bursary Office',
                                        notes: metrics.studentDiscountReason
                                          ? `Settled (${metrics.studentDiscountReason})`
                                          : `Settled tuition fee for ${metrics.periodLabel}`,
                                        billingMonth: metrics.periodLabel,
                                      });
                                    }
                                  } else {
                                    setActiveChallanInvoice(inv);
                                  }
                                }}
                                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 transition-colors cursor-pointer"
                                title={metrics.status === 'Paid' ? 'Print Receipt' : 'Print Challan'}
                                aria-label={
                                  metrics.status === 'Paid'
                                    ? `Print Receipt for ${cleanStudentName}`
                                    : `Print Challan for ${cleanStudentName}`
                                }
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  handleSendWhatsAppReminder(inv, metrics.pendingAmount, metrics.dueDate)
                                }
                                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-slate-600 dark:text-slate-300 hover:text-emerald-700 hover:border-emerald-200 transition-colors cursor-pointer"
                                title="WhatsApp"
                                aria-label={`WhatsApp for ${cleanStudentName}`}
                              >
                                <MessageSquare className="w-3.5 h-3.5" />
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
            {filteredEnrichedInvoices.length > INVOICES_PER_PAGE && (
              <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  Showing {(safeLedgerPage - 1) * INVOICES_PER_PAGE + 1}-
                  {Math.min(safeLedgerPage * INVOICES_PER_PAGE, filteredEnrichedInvoices.length)} of{' '}
                  {filteredEnrichedInvoices.length} student fee records
                </span>
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeLedgerPage <= 1}
                    onClick={() => setLedgerPage(p => Math.max(1, Math.min(p, totalLedgerPages) - 1))}
                    className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    Prev
                  </button>
                  <span className="font-mono text-[11px] px-1">
                    Page {safeLedgerPage} / {totalLedgerPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeLedgerPage >= totalLedgerPages}
                    onClick={() => setLedgerPage(p => Math.min(totalLedgerPages, Math.min(p, totalLedgerPages) + 1))}
                    className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* SECTION 2: CLASS FEE STRUCTURES TAB (Hides November KPI cards and Month Bar so Class Pricing Cards sit cleanly at the top) */}
      {activeTab === 'structures' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {institutionClassList.map(cls => {
              const struct =
                classStructureByIdMap.get(cls.id) || classStructureByNameMap.get(cls.name);
              const mergedStudentIds = new Set<string>();
              studentIdsByClassKey.byId.get(cls.id)?.forEach(id => mergedStudentIds.add(id));
              studentIdsByClassKey.byName
                .get(cls.name.trim().toLowerCase())
                ?.forEach(id => mergedStudentIds.add(id));
              const classStudentsCount = mergedStudentIds.size;

              const billingMode: FeeBillingMode = struct?.billingMode || 'monthly';
              const tuitionFee = struct ? struct.monthlyTuitionFee : 4000;
              const labFee = struct ? struct.labFee : 500;
              const examFee = struct ? struct.examFee : 500;
              const discount = struct ? struct.discount : 0;
              const instCount = struct?.installmentCount || 3;
              const dueDate = struct?.specificDueDate || `${selectedFeeMonth}-05`;

              const calcSummary = calculateClassStructureSummary({
                billingMode,
                monthlyTuitionFee: tuitionFee,
                labFee,
                examFee,
                otherFee: struct?.otherFee || 0,
                discount,
                installmentCount: instCount,
              });

              return (
                <div
                  key={cls.id}
                  className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 p-5 shadow-2xs flex flex-col justify-between space-y-5 hover:border-slate-300 dark:hover:border-slate-700 transition-all"
                >
                  <div className="space-y-4">
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                          {cls.name}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {classStudentsCount} Enrolled Student{classStudentsCount === 1 ? '' : 's'}
                        </p>
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                          billingMode === 'monthly'
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-800/60'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {billingMode === 'monthly'
                          ? 'Month-Wise (12x)'
                          : `Installments (${instCount}x)`}
                      </span>
                    </div>

                    {/* Primary Pricing Display in Slate-900 */}
                    <div className="pb-4 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 tracking-tight">
                          {calcSummary.primaryFormatted}
                        </span>
                        <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                          {billingMode === 'monthly' ? '/ month' : `/ installment (${instCount}x)`}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                        Annual Total: <strong className="text-slate-800 dark:text-slate-200">{calcSummary.secondaryFormatted}</strong>
                      </div>
                    </div>

                    {/* Line-Item Breakdown */}
                    <div className="space-y-2 text-xs">
                      <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                        <span>Monthly Tuition</span>
                        <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                          {formatPKR(tuitionFee)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                        <span>Lab &amp; Computer Fee</span>
                        <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                          {formatPKR(labFee)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                        <span>Examination Fee</span>
                        <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                          {formatPKR(examFee)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                        <span>Scholarship / Discount</span>
                        <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">
                          -{formatPKR(discount)}
                        </span>
                      </div>
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-slate-600 dark:text-slate-300">
                        <span>Default Due Date</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {formatDisplayDate(dueDate)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                        <span>Late Fine Rule (Capped)</span>
                        <span className="font-mono tabular-nums font-semibold text-amber-700 dark:text-amber-300 text-[11px]">
                          {formatClassLateFineSummary(struct)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleOpenClassStructureEditor({ id: cls.id, name: cls.name })}
                    className="w-full py-2.5 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs whitespace-nowrap"
                  >
                    <Sliders className="w-3.5 h-3.5" />
                    <span>Set Class Fee Structure</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SECTION 3: PAYMENT RECEIPTS LEDGER */}
      {activeTab === 'payments' && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs divide-y divide-slate-200/80 dark:divide-slate-800 min-w-[850px]">
              <thead className="bg-slate-50/80 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3.5 px-4">Receipt ID</th>
                  <th className="py-3.5 px-4">Student</th>
                  <th className="py-3.5 px-3">Billing Period</th>
                  <th className="py-3.5 px-3 text-right">Amount Received</th>
                  <th className="py-3.5 px-3">Payment Channel</th>
                  <th className="py-3.5 px-3">Transaction Date</th>
                  <th className="py-3.5 px-3">Collected By</th>
                  <th className="py-3.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {feePayments.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-400 dark:text-slate-500">
                      No fee payment receipts recorded yet.
                    </td>
                  </tr>
                ) : (
                  feePayments.map(pay => (
                    <tr key={pay.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors">
                      <td className="py-3.5 px-4 font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                        {pay.receiptId}
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-slate-900 dark:text-slate-100">
                        {formatStudentDisplayName(pay.studentName)}
                      </td>
                      <td className="py-3.5 px-3">
                        <span className="px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium text-[11px]">
                          {pay.billingMonth || 'Tuition Installment'}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                        {formatPKR(pay.amount)}
                      </td>
                      <td className="py-3.5 px-3 text-slate-600 dark:text-slate-300">
                        {pay.paymentMethod}
                      </td>
                      <td className="py-3.5 px-3 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {pay.transactionDate}
                      </td>
                      <td className="py-3.5 px-3 text-slate-600 dark:text-slate-300">
                        {pay.collectedBy}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setActiveReceipt(pay)}
                          className="px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5 text-slate-500" />
                          <span>Print Receipt</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
        </>
      )}

      {/* MODAL 1: SET CLASS FEE STRUCTURE MODAL (Clean white header + dynamic Installment vs Monthly summary) */}
      {editingClassStructure && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Set Class Fee Structure (${editingClassStructure.className})`}
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setEditingClassStructure(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 w-full max-w-lg overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            {/* Clean White Modal Header with 1px bottom border */}
            <div className="px-6 py-4 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Set Class Fee Structure ({editingClassStructure.className})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Configure tuition components and billing schedule for {editingClassStructure.className}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingClassStructure(null)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveClassStructure} className="p-6 space-y-4 text-xs">
              {/* Billing System Selector: Month-Wise Default vs Installment System */}
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Fee Division System
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      setEditingClassStructure({
                        ...editingClassStructure,
                        billingMode: 'monthly',
                      })
                    }
                    className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                      editingClassStructure.billingMode === 'monthly'
                        ? 'border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/50 ring-2 ring-indigo-500/15'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center justify-between">
                      <span>Month-Wise Division</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-600 text-white font-semibold">
                        Default
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      Divides annual fee across 12 monthly billing cycles.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setEditingClassStructure({
                        ...editingClassStructure,
                        billingMode: 'installment',
                      })
                    }
                    className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                      editingClassStructure.billingMode === 'installment'
                        ? 'border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/50 ring-2 ring-indigo-500/15'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center justify-between">
                      <span>Installment System</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-semibold">
                        {editingClassStructure.installmentCount} Parts
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      Split annual fee into 2, 3, 4, or 6 term installments.
                    </p>
                  </button>
                </div>
              </div>

              {editingClassStructure.billingMode === 'installment' && (
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Number of Installments
                  </label>
                  <div className="grid grid-cols-4 gap-2">
                    {[2, 3, 4, 6].map(cnt => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() =>
                          setEditingClassStructure({
                            ...editingClassStructure,
                            installmentCount: cnt,
                          })
                        }
                        className={`py-2 rounded-lg border font-semibold cursor-pointer transition-colors ${
                          editingClassStructure.installmentCount === cnt
                            ? 'border-indigo-600 bg-indigo-600 text-white'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {cnt} Parts
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Monthly Fee Breakdown Inputs */}
              <div className="grid grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Monthly Tuition Fee (PKR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={editingClassStructure.monthlyTuitionFee}
                    onChange={e =>
                      setEditingClassStructure({
                        ...editingClassStructure,
                        monthlyTuitionFee: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono tabular-nums font-semibold"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Lab / Computer Fee (PKR/mo)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editingClassStructure.labFee}
                    onChange={e =>
                      setEditingClassStructure({
                        ...editingClassStructure,
                        labFee: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono tabular-nums"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Examination Fee (PKR/mo)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editingClassStructure.examFee}
                    onChange={e =>
                      setEditingClassStructure({
                        ...editingClassStructure,
                        examFee: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono tabular-nums"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Monthly Discount (PKR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editingClassStructure.discount}
                    onChange={e =>
                      setEditingClassStructure({
                        ...editingClassStructure,
                        discount: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono tabular-nums"
                  />
                </div>
              </div>

              {/* Specific Due Date Selector */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-3">
                <div>
                  <label className="block font-semibold text-slate-800 dark:text-slate-200">
                    Specific Fee Due Date
                  </label>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Automatically activates overdue status after {formatDisplayDate(editingClassStructure.specificDueDate)}
                  </span>
                </div>
                <input
                  type="date"
                  required
                  value={editingClassStructure.specificDueDate}
                  onChange={e => {
                    const nextDate = e.target.value;
                    const nextDay = Math.max(
                      1,
                      Math.min(31, parseInt(nextDate.split('-')[2] || '10', 10) || 10)
                    );
                    setEditingClassStructure({
                      ...editingClassStructure,
                      specificDueDate: nextDate,
                      fineStartDay: Math.min(31, nextDay + 1),
                    });
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono font-semibold"
                />
              </div>

              {/* Per-Class Editable Late Fine Engine (Strictly Capped Within Each Month) */}
              <div className="p-4 rounded-xl bg-amber-50/50 dark:bg-slate-800/70 border border-amber-200/80 dark:border-slate-700 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    <span className="font-bold text-slate-900 dark:text-slate-100">
                      Per-Class Late Fine Engine (Strictly Capped Within Month)
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300">
                    Never spills into next month
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Fine Frequency / Type
                    </label>
                    <select
                      aria-label="Fine Frequency / Type"
                      value={editingClassStructure.lateFineType}
                      onChange={e =>
                        setEditingClassStructure({
                          ...editingClassStructure,
                          lateFineType: e.target.value as LateFineType,
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold"
                    >
                      <option value="per_day">Per Day (e.g. PKR 50/day)</option>
                      <option value="per_week">Per Week (e.g. PKR 100/week)</option>
                      <option value="fixed">Fixed One-Time Amount (e.g. Flat PKR 100)</option>
                      <option value="disabled">Disabled (No Late Fine)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Fine Amount (PKR)
                    </label>
                    <input
                      type="number"
                      min={0}
                      disabled={editingClassStructure.lateFineType === 'disabled'}
                      value={editingClassStructure.lateFineAmount}
                      onChange={e =>
                        setEditingClassStructure({
                          ...editingClassStructure,
                          lateFineAmount: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono tabular-nums font-semibold disabled:opacity-50"
                    />
                  </div>
                </div>

                {editingClassStructure.lateFineType !== 'disabled' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Fine Start Day (Day of Month)
                      </label>
                      <select
                        aria-label="Fine Start Day"
                        value={editingClassStructure.fineStartDay}
                        onChange={e => {
                          const start = Number(e.target.value);
                          setEditingClassStructure({
                            ...editingClassStructure,
                            fineStartDay: start,
                            fineEndDay: Math.max(start, editingClassStructure.fineEndDay),
                          });
                        }}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono font-semibold"
                      >
                        {Array.from({ length: 28 }, (_, i) => i + 1).map(day => (
                          <option key={day} value={day}>
                            {day}
                            {day === 1 || day === 21
                              ? 'st'
                              : day === 2 || day === 22
                                ? 'nd'
                                : day === 3 || day === 23
                                  ? 'rd'
                                  : 'th'}{' '}
                            of Billing Month
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Fine End / Cap Day (Same Month)
                      </label>
                      <select
                        aria-label="Fine End Day"
                        value={editingClassStructure.fineEndDay}
                        onChange={e =>
                          setEditingClassStructure({
                            ...editingClassStructure,
                            fineEndDay: Number(e.target.value),
                          })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono font-semibold"
                      >
                        <option value={15}>15th of Billing Month</option>
                        <option value={20}>20th of Billing Month</option>
                        <option value={25}>25th of Billing Month</option>
                        <option value={28}>28th of Billing Month</option>
                        <option value={31}>Last Day of Billing Month</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {/* Dynamic Bottom Summary Card: Updates for Installment System (e.g. Per Installment (3x/Year): PKR 20,000 alongside Annual Total: PKR 60,000) */}
              {(() => {
                const summaryCalc = calculateClassStructureSummary(editingClassStructure);
                return (
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-baseline gap-2">
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        {summaryCalc.primaryLabel}:
                      </span>
                      <span className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {summaryCalc.primaryFormatted}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2 sm:justify-end">
                      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {summaryCalc.secondaryLabel}:
                      </span>
                      <span className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {summaryCalc.secondaryFormatted}
                      </span>
                    </div>
                  </div>
                );
              })()}

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingClassStructure(null)}
                  className="px-4 py-2 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 rounded-lg font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg cursor-pointer shadow-xs"
                >
                  Save &amp; Apply Structure
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: FEE DIVISION & SCHEDULE MODAL (Clean white header + compact 12-row table) */}
      {planModalInvoice && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Fee Division & Schedule"
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setPlanModalInvoice(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 w-full max-w-2xl overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            {/* Clean White Modal Header with 1px bottom border */}
            <div className="px-6 py-4 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Fee Division &amp; Schedule ({formatStudentDisplayName(planModalInvoice.studentName)})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                  {planModalInvoice.invoiceNumber} • {planModalInvoice.rollId} • {planModalInvoice.className}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPlanModalInvoice(null)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveBillingPlan} className="p-6 space-y-4 text-xs max-h-[82vh] overflow-y-auto">
              {/* Toggle between Month-Wise and Installment */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setPlanMode('monthly')}
                  className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                    planMode === 'monthly'
                      ? 'border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/50 ring-2 ring-indigo-500/15'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 dark:text-slate-100">
                      Month-Wise Fee Division
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-600 text-white">
                      Default
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    12-month billing ledger with per-month fee status and collection.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setPlanMode('installment')}
                  className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                    planMode === 'installment'
                      ? 'border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/50 ring-2 ring-indigo-500/15'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 dark:text-slate-100">
                      Installment System
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                      Optional
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    Divide annual fee into 2, 3, 4, or 6 scheduled installments.
                  </p>
                </button>
              </div>

              {planMode === 'monthly' ? (
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  <div className="max-h-96 overflow-y-auto">
                    <table className="w-full text-left text-xs divide-y divide-slate-200 dark:divide-slate-800">
                      <thead className="bg-slate-50 dark:bg-slate-800/90 text-slate-500 dark:text-slate-400 font-semibold uppercase text-[10px] tracking-wider sticky top-0">
                        <tr>
                          <th className="py-2.5 px-3.5">Month</th>
                          <th className="py-2.5 px-3">Due Date</th>
                          <th className="py-2.5 px-3 text-right">Amount</th>
                          <th className="py-2.5 px-3">Status</th>
                          <th className="py-2.5 px-3.5 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
                        {(planModalInvoice.monthlyBreakdown || []).map(m => {
                          const rem = Math.max(0, m.amount - m.paidAmount);
                          const act = evaluateDueDateActivation(m.dueDate);
                          const rowStatus =
                            m.status === 'Paid' || rem === 0
                              ? 'Paid'
                              : act.isPastDue
                                ? 'Overdue'
                                : 'Pending';
                          const isCurrentSel = m.monthKey === selectedFeeMonth;

                          return (
                            <tr
                              key={m.monthKey}
                              className={
                                isCurrentSel
                                  ? 'bg-indigo-50/40 dark:bg-indigo-950/30'
                                  : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                              }
                            >
                              <td className="py-2 px-3.5 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                {m.monthLabel}
                                {isCurrentSel && (
                                  <span className="ml-1.5 px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-100 dark:bg-indigo-900 text-indigo-700 dark:text-indigo-300">
                                    Active
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                {formatDisplayDate(m.dueDate)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                {formatPKR(m.amount)}
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap">
                                <span
                                  className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                    rowStatus === 'Paid'
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                                      : rowStatus === 'Overdue'
                                        ? 'bg-rose-50 text-rose-700 border border-rose-200/80'
                                        : 'bg-amber-50 text-amber-700 border border-amber-200/80'
                                  }`}
                                >
                                  {rowStatus}
                                </span>
                              </td>
                              <td className="py-2 px-3.5 text-right whitespace-nowrap">
                                {rem > 0 && canManageFees ? (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenPayment(planModalInvoice, m.monthKey)}
                                    className="px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-[11px] cursor-pointer transition-colors"
                                  >
                                    Collect
                                  </button>
                                ) : (
                                  <span className="text-[11px] font-medium text-emerald-600">
                                    Settled
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-2">
                      Select Number of Installments
                    </label>
                    <div className="grid grid-cols-4 gap-2.5">
                      {[2, 3, 4, 6].map(num => (
                        <button
                          key={num}
                          type="button"
                          onClick={() => setInstallmentCount(num)}
                          className={`py-2.5 px-3 rounded-xl border font-bold text-xs transition-all cursor-pointer ${
                            installmentCount === num
                              ? 'border-indigo-600 bg-indigo-50/60 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 ring-2 ring-indigo-500/15'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {num} Parts
                          <span className="block text-[11px] font-normal text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                            {formatPKR(Math.round(planModalInvoice.netAmount / num))}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setPlanModalInvoice(null)}
                  className="px-4 py-2 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 rounded-lg font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg cursor-pointer shadow-xs"
                >
                  Apply {planMode === 'monthly' ? 'Month-Wise System' : 'Installment System'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: COLLECT / ADJUST FEE MODAL (Compact Single-Screen Layout with Zero Vertical Scroll) */}
      {paymentModalOpen && selectedInvoiceForPay && previewAdjustedPayState && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Collect or Adjust Student Fee"
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setPaymentModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 w-full max-w-xl overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            {(() => {
              const { previewMetrics } = previewAdjustedPayState;
              const cleanName = formatStudentDisplayName(selectedInvoiceForPay.studentName);
              const matchedMonth = monthOptions.find(m => m.monthKey === payTargetMonthKey);
              const shortPeriodBadge = matchedMonth
                ? `${matchedMonth.monthShort} ${matchedMonth.year}`
                : previewMetrics.periodLabel;
              return (
                <>
                  {/* Clean Modal Header with Short Period Badge (No Em-Dash) */}
                  <div className="px-5 py-3.5 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                          Collect / Adjust Fee
                        </h3>
                        <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/60 text-xs font-semibold font-mono whitespace-nowrap">
                          {shortPeriodBadge}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                        {selectedInvoiceForPay.invoiceNumber} • {cleanName} ({selectedInvoiceForPay.className})
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPaymentModalOpen(false)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      aria-label="Close modal"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <form
                    onSubmit={handleSubmitPayment}
                    className="p-5 space-y-3 text-xs"
                  >
                    {paymentError && (
                      <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/80 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300 flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                        <span>{paymentError}</span>
                      </div>
                    )}

                    {/* Single Compact 4-Column Top Summary Strip (p-3.5) */}
                    <div className="bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-700 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block text-[11px] whitespace-nowrap">
                          Base Fee
                        </span>
                        <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100 text-sm">
                          {formatPKR(previewMetrics.baseBilledAmount)}
                        </strong>
                        {previewMetrics.studentDiscountAmount > 0 && (
                          <span className="block text-[10px] font-mono text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                            -{formatPKR(previewMetrics.studentDiscountAmount)} off
                          </span>
                        )}
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block text-[11px] whitespace-nowrap">
                          Late Fine
                        </span>
                        <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100 text-sm">
                          {formatPKR(previewMetrics.lateFine)}
                        </strong>
                        {previewMetrics.isLateFineWaived && (
                          <span className="block text-[10px] text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                            Waived
                          </span>
                        )}
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block text-[11px] whitespace-nowrap">
                          Already Paid
                        </span>
                        <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100 text-sm">
                          {formatPKR(previewMetrics.paidAmount)}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block text-[11px] font-semibold whitespace-nowrap">
                          Net Payable
                        </span>
                        <strong className="font-mono tabular-nums font-bold text-indigo-600 dark:text-indigo-400 text-sm">
                          {formatPKR(previewMetrics.pendingAmount)}
                        </strong>
                      </div>
                    </div>

                    {/* COMPACT DISCOUNTS & WAIVERS BOX (No Sparkle Icon, No Live Recalculation Label, Inline Pill Checkboxes) */}
                    <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                          Discounts &amp; Waivers
                        </span>

                        {/* 2 Compact Single-Line Pill Checkboxes on the Same Header Row */}
                        <div className="flex flex-wrap items-center gap-2">
                          <label
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                              waiveLateFine
                                ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={waiveLateFine}
                              onChange={e => setWaiveLateFine(e.target.checked)}
                              className="rounded text-emerald-600 focus:ring-emerald-500"
                            />
                            <span>Waive Late Fine</span>
                          </label>

                          <label
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                              waiveFullFee
                                ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-800 dark:text-indigo-300'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={waiveFullFee}
                              onChange={e => setWaiveFullFee(e.target.checked)}
                              className="rounded text-indigo-600 focus:ring-indigo-500"
                            />
                            <span>Waive Full Fee (100%)</span>
                          </label>
                        </div>
                      </div>

                      {/* Custom Discount & Discount Scope on a Single Compact Row */}
                      {!waiveFullFee && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1 text-[11px]">
                              Custom Discount
                            </label>
                            <div className="flex items-center gap-1.5">
                              <select
                                aria-label="Discount Type"
                                value={studentDiscountType}
                                onChange={e =>
                                  setStudentDiscountType(e.target.value as StudentDiscountType)
                                }
                                className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold"
                              >
                                <option value="PKR">PKR</option>
                                <option value="PERCENT">%</option>
                              </select>
                              <div className="relative flex-1">
                                <input
                                  type="number"
                                  min={0}
                                  max={studentDiscountType === 'PERCENT' ? 100 : undefined}
                                  aria-label="Custom Discount Value"
                                  value={studentDiscountValue}
                                  onChange={e =>
                                    setStudentDiscountValue(Math.max(0, Number(e.target.value) || 0))
                                  }
                                  placeholder={studentDiscountType === 'PERCENT' ? 'e.g. 25' : 'e.g. 1000'}
                                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono tabular-nums font-semibold"
                                />
                                {studentDiscountType === 'PERCENT' && (
                                  <Percent className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-2" />
                                )}
                              </div>
                            </div>
                          </div>

                          <div>
                            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1 text-[11px]">
                              Discount Scope
                            </label>
                            <select
                              aria-label="Discount Scope"
                              value={studentDiscountScope}
                              onChange={e =>
                                setStudentDiscountScope(e.target.value as StudentDiscountScope)
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold"
                            >
                              <option value="single_month">
                                Single Month ({shortPeriodBadge})
                              </option>
                              <option value="academic_year">
                                Full Academic Year (12 Months)
                              </option>
                            </select>
                          </div>
                        </div>
                      )}

                      {/* Compact Optional Reason Input */}
                      <div>
                        <input
                          type="text"
                          aria-label="Reason for Waiver or Discount"
                          value={waiverOrDiscountReason}
                          onChange={e => setWaiverOrDiscountReason(e.target.value)}
                          placeholder="Reason for discount or waiver (Optional, e.g., Sibling concession)"
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 placeholder:text-slate-400"
                        />
                      </div>
                    </div>

                    {/* Collection Amount & Payment Channel */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1 text-[11px]">
                          Collection Amount (PKR)
                        </label>
                        <input
                          type="number"
                          step="any"
                          min={0}
                          required
                          value={payAmount}
                          onChange={e => setPayAmount(Number(e.target.value))}
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono tabular-nums font-bold text-sm"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1 text-[11px]">
                          Payment Channel
                        </label>
                        <select
                          value={payMethod}
                          onChange={e => setPayMethod(e.target.value as any)}
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200"
                        >
                          <option value="Bank Transfer">Bank Transfer (1Link / Raast / HBL / Meezan)</option>
                          <option value="Online Gateway">Online Gateway (1Bill / Kuickpay)</option>
                          <option value="Credit Card">PayPak / Debit / Credit Card</option>
                          <option value="Cash">Cash at Bursary Counter</option>
                          <option value="Cheque">Bank Pay Order / Cheque</option>
                        </select>
                      </div>
                    </div>

                    {/* Compact Notes & Advance Toggle Row */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                      <div className="sm:col-span-7">
                        <input
                          type="text"
                          aria-label="Reference or Collection Notes"
                          value={payNotes}
                          onChange={e => setPayNotes(e.target.value)}
                          placeholder="Reference / collection notes (e.g. Bank Challan #98214)"
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200"
                        />
                      </div>
                      <label className="sm:col-span-5 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 cursor-pointer whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={isAdvancePayment}
                          onChange={e => setIsAdvancePayment(e.target.checked)}
                          className="rounded text-indigo-600 focus:ring-indigo-500"
                        />
                        <span className="font-semibold text-slate-700 dark:text-slate-300 text-[11px]">
                          Allow Advance / Surplus
                        </span>
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        disabled={isSubmittingPayment}
                        onClick={handleSaveAdjustmentOnly}
                        className="px-3 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/80 dark:bg-indigo-950/60 hover:bg-indigo-100 disabled:opacity-50 disabled:cursor-not-allowed text-indigo-700 dark:text-indigo-300 font-semibold cursor-pointer transition-colors"
                      >
                        Save Waiver / Discount Only
                      </button>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isSubmittingPayment}
                          onClick={() => setPaymentModalOpen(false)}
                          className="px-3.5 py-1.5 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={isSubmittingPayment}
                          className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-lg cursor-pointer shadow-xs"
                        >
                          {isSubmittingPayment
                            ? 'Processing...'
                            : waiveFullFee
                              ? 'Confirm Full Fee Waiver'
                              : 'Confirm Collection'}
                        </button>
                      </div>
                    </div>
                  </form>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* MODAL 4: GENERATE CHALLANS MODAL (Clean white header) */}
      {generateChallansOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Generate Monthly Challans"
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setGenerateChallansOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 w-full max-w-md overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Generate Fee Challans ({activeMonthObj.label})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Issue and sync monthly fee vouchers and due dates for enrolled students
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGenerateChallansOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleGenerateChallansSubmit} className="p-6 space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Target Class Cohort
                </label>
                <select
                  value={challanTargetClass}
                  onChange={e => setChallanTargetClass(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-medium"
                >
                  <option value="All">All Classes ({enrichedInvoices.length} Active Student Ledgers)</option>
                  {institutionClassList.map(c => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Challan Due Date ({activeMonthObj.label})
                </label>
                <input
                  type="date"
                  required
                  value={challanDueDate}
                  onChange={e => setChallanDueDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono font-semibold"
                />
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between">
                <div>
                  <span className="text-[11px] text-slate-500 block">Billing Period</span>
                  <strong className="text-slate-900 dark:text-slate-100 font-semibold">
                    {activeMonthObj.label}
                  </strong>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-slate-500 block">Formatted Due Date</span>
                  <strong className="font-mono text-slate-900 dark:text-slate-100">
                    {formatDisplayDate(challanDueDate)}
                  </strong>
                </div>
              </div>

              <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setGenerateChallansOpen(false)}
                  className="px-4 py-2 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 rounded-lg font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg cursor-pointer shadow-xs"
                >
                  Issue Challans
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 5: PRINTABLE STUDENT FEE CHALLAN VOUCHER MODAL */}
      {activeChallanInvoice && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Student Fee Challan"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setActiveChallanInvoice(null)}
        >
          {(() => {
            const challanClassStruct = getStructureForClassName(activeChallanInvoice.className);
            const challanMetrics = getInvoicePeriodMetrics(activeChallanInvoice, selectedFeeMonth, {
              autoLateFineEnabled,
              lateFineRate,
              classFeeStructure: challanClassStruct,
              sessionStartYear,
              sessionStartMonth,
            });
            const matchedStudent = students.find(
              s =>
                s.id === activeChallanInvoice.studentId ||
                s.rollId === activeChallanInvoice.rollId
            );
            const cleanName = formatStudentDisplayName(activeChallanInvoice.studentName);
            const schoolInitials = getInstitutionCrestInitials(currentInstitution.name);
            const schoolTitleUpper = (currentInstitution.name || 'ABDULLAH PUBLIC SCHOOL').toUpperCase();
            const cleanChallanRef = formatCleanChallanReference(
              activeChallanInvoice.id,
              activeChallanInvoice.invoiceNumber
            );
            const classSectionLabel = matchedStudent
              ? `${matchedStudent.className.replace(/\s*-\s*sec.*$/i, '')} - Sec ${matchedStudent.section || 'A'}`
              : activeChallanInvoice.className.includes('Sec')
                ? activeChallanInvoice.className
                : `${activeChallanInvoice.className} - Sec A`;
            const guardianName = matchedStudent?.guardian?.name || 'Registered Guardian';
            const dueDateFormatted = formatDisplayDate(challanMetrics.dueDate);
            const payableTotal =
              challanMetrics.status === 'Paid'
                ? challanMetrics.paidAmount + challanMetrics.paidCustomFinesTotal
                : challanMetrics.pendingAmount;
            const challanCustomFines =
              challanMetrics.status === 'Paid'
                ? challanMetrics.monthCustomFines
                : challanMetrics.monthCustomFines.filter(f => f.status !== 'Paid');
            const amountInWords = convertPkrAmountToWords(payableTotal);
            const verificationHash = formatReceiptVerificationHash(cleanChallanRef);
            const lineItems = buildFeeVoucherItemizedLines({
              totalAmount: payableTotal,
              billingPeriod: challanMetrics.periodLabel,
              classFeeStructure: challanClassStruct,
              lateFine: challanMetrics.lateFine,
              discountAmount: challanMetrics.studentDiscountAmount,
              discountReason: challanMetrics.studentDiscountReason,
              customFines: challanCustomFines,
            });

            const exportPayload: FeeExportDocumentData = {
              type: 'challan',
              documentTitle: 'Official Tuition Fee Challan',
              referenceNumber: cleanChallanRef,
              institutionName: currentInstitution.name,
              institutionAddress: currentInstitution.address,
              crestInitials: schoolInitials,
              cycleLabel: `Billing Cycle: ${challanMetrics.periodLabel}`,
              studentName: cleanName,
              studentSubtext: `${activeChallanInvoice.rollId} • ${classSectionLabel}`,
              rollId: activeChallanInvoice.rollId,
              classAndSection: classSectionLabel,
              guardianName,
              challanReference: cleanChallanRef,
              dueDateFormatted,
              paymentChannel: '1Link / Bank Counter',
              dateLabel: 'Due Date',
              dateValue: `${dueDateFormatted} • 10:00 AM`,
              dateSubtext: formatDueStatusSubtext(challanMetrics),
              amountLabel: `Total Payable Amount (${challanMetrics.periodLabel})`,
              amountFormatted: formatPKR(payableTotal),
              amountInWords,
              statusText: challanMetrics.isFullFeeWaived
                ? 'Waived (100%)'
                : challanMetrics.status === 'Paid'
                  ? 'Verified & Cleared'
                  : challanMetrics.status,
              lineItems,
              verificationHash,
              stampDate: dueDateFormatted.toUpperCase(),
              signatoryName: authorizedSignatoryName,
              remarks: [
                challanMetrics.studentDiscountBadge,
                challanMetrics.isLateFineWaived ? 'Late Fine Waived (PKR 0)' : undefined,
                challanMetrics.studentDiscountReason
                  ? `Reason: ${challanMetrics.studentDiscountReason}`
                  : undefined,
              ]
                .filter(Boolean)
                .join(' • ') || undefined,
              footerLeft: `Issued by Bursary Directorate • ${currentInstitution.name}`,
              footerRight: `Challan Ref: ${cleanChallanRef}`,
              filenameBase: `Challan_${cleanChallanRef}_${cleanName.replace(/\s+/g, '_')}`,
            };

            const activeChallanCustomTemplate =
              selectedChallanTemplateId === 'standard'
                ? null
                : availableFeeTemplates.find(t => t.id === selectedChallanTemplateId) || null;

            const challanTemplateCtx: TemplateRenderDataContext = {
              institution: currentInstitution,
              student: matchedStudent || null,
              invoice: activeChallanInvoice,
              feeLineItems: lineItems,
              feeCycleLabel: challanMetrics.periodLabel,
              feeDueDate: dueDateFormatted,
              feeTotalAmount: payableTotal,
              feePaidAmount: challanMetrics.paidAmount,
              feeBalance: challanMetrics.pendingAmount,
              feeStatus: exportPayload.statusText,
            };

            return (
              <div
                className={`bg-white rounded-2xl shadow-2xl border border-slate-200 w-full ${
                  activeChallanCustomTemplate?.pageSettings.threeCopyMode ? 'max-w-5xl' : 'max-w-3xl'
                } overflow-hidden my-auto`}
                onClick={e => e.stopPropagation()}
              >
                {/* Modal Action Bar (Hidden when printing) */}
                <div className="px-6 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 print:hidden">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-indigo-600 shrink-0" />
                    <h3 className="text-sm font-bold text-slate-900">
                      Official Fee Challan Voucher
                    </h3>
                    <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-mono text-[11px] font-semibold text-slate-700">
                      {cleanChallanRef}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {availableFeeTemplates.length > 0 && (
                      <select
                        aria-label="Select challan template layout"
                        value={activeChallanCustomTemplate ? activeChallanCustomTemplate.id : 'standard'}
                        onChange={e => {
                          const nextId = e.target.value;
                          setSelectedChallanTemplateId(nextId);
                          const chosen = availableFeeTemplates.find(t => t.id === nextId);
                          addToast({
                            type: 'info',
                            title: chosen ? 'Custom Template Applied' : 'Standard Layout Restored',
                            message: chosen
                              ? `Converted challan preview & downloads to "${chosen.name}".`
                              : 'Switched back to the default fee challan layout.',
                          });
                        }}
                        className="px-2.5 py-1.5 bg-white hover:bg-slate-50 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-semibold cursor-pointer max-w-[215px]"
                      >
                        <option value="standard">Standard Layout</option>
                        {availableFeeTemplates.map(tpl => (
                          <option key={tpl.id} value={tpl.id}>
                            Custom: {tpl.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (activeChallanCustomTemplate) {
                          printCustomDocumentTemplate(activeChallanCustomTemplate, challanTemplateCtx);
                        } else {
                          window.print();
                        }
                        addToast({
                          type: 'info',
                          title: 'Print Dialog Opened',
                          message: activeChallanCustomTemplate
                            ? `Printing "${activeChallanCustomTemplate.name}" for ${cleanName}.`
                            : `Printing Fee Challan ${cleanChallanRef} for ${cleanName}.`,
                        });
                      }}
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shadow-2xs"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Print Challan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeChallanCustomTemplate) {
                          downloadCustomTemplatePdf(
                            activeChallanCustomTemplate,
                            challanTemplateCtx,
                            exportPayload.filenameBase
                          );
                        } else {
                          downloadFeeDocumentPdf(exportPayload);
                        }
                        addToast({
                          type: 'success',
                          title: 'PDF Downloaded',
                          message: `Saved ${exportPayload.filenameBase}.pdf`,
                        });
                      }}
                      className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5 text-slate-500" />
                      <span>Download PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeChallanCustomTemplate) {
                          downloadCustomTemplateImage(
                            activeChallanCustomTemplate,
                            challanTemplateCtx,
                            exportPayload.filenameBase
                          );
                        } else {
                          downloadFeeDocumentImage(exportPayload);
                        }
                        addToast({
                          type: 'success',
                          title: 'Image Downloaded',
                          message: `Saved ${exportPayload.filenameBase}.png`,
                        });
                      }}
                      className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-slate-500" />
                      <span>Download Image</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveChallanInvoice(null)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 cursor-pointer"
                      aria-label="Close modal"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Printable A4 / Voucher Institutional Document */}
                {activeChallanCustomTemplate ? (
                  <div className="max-h-[78vh] overflow-auto">
                    <CustomTemplatePreview
                      template={activeChallanCustomTemplate}
                      dataContext={challanTemplateCtx}
                      maxWidthPx={activeChallanCustomTemplate.pageSettings.threeCopyMode ? 940 : 680}
                    />
                  </div>
                ) : (
                <div id="printable-fee-document" className="bg-white text-slate-800 font-sans text-xs">
                  {/* Top Decorative Accent Strip */}
                  <div className="h-2.5 bg-gradient-to-r from-slate-900 via-indigo-600 to-slate-900" />

                  <div className="p-6 sm:p-7 space-y-5">
                    {/* 1. Official School Letterhead Header */}
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-200">
                      <div className="flex items-start gap-3.5">
                        <div className="w-12 h-12 rounded-xl bg-slate-900 text-white flex flex-col items-center justify-center shrink-0 shadow-xs border border-slate-800">
                          <span className="text-sm font-black tracking-wider leading-none">
                            {schoolInitials}
                          </span>
                          <span className="text-[8px] font-semibold uppercase tracking-widest text-indigo-300 mt-0.5">
                            ESTD
                          </span>
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-base sm:text-lg font-black tracking-tight uppercase text-slate-900">
                              {schoolTitleUpper}
                            </h4>
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-200">
                              Parent Copy
                            </span>
                          </div>
                          <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                            Main Educational Campus • Institutional Bursary &amp; Accounts Division
                          </p>
                        </div>
                      </div>

                      <div className="sm:text-right space-y-1 shrink-0">
                        <div className="inline-flex items-center px-2.5 py-1 rounded-md bg-slate-900 text-white font-mono text-xs font-bold tracking-wide">
                          {cleanChallanRef}
                        </div>
                        <div className="text-xs font-semibold text-slate-700">
                          Billing Cycle: <span className="text-indigo-700">{challanMetrics.periodLabel}</span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">
                          Due: {dueDateFormatted}
                        </div>
                      </div>
                    </div>

                    {/* 2. 4-Column Student & Challan Credential Strip */}
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 grid grid-cols-2 sm:grid-cols-4 gap-4">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Student &amp; Roll ID
                        </span>
                        <strong className="text-sm font-bold text-slate-900 capitalize block mt-0.5">
                          {cleanName}
                        </strong>
                        <span className="text-[11px] font-mono font-semibold text-slate-600 block">
                          {activeChallanInvoice.rollId}
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Class &amp; Guardian
                        </span>
                        <strong className="text-xs font-bold text-slate-900 block mt-0.5">
                          {classSectionLabel}
                        </strong>
                        <span className="text-[11px] text-slate-600 block truncate">
                          {guardianName}
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Challan Reference
                        </span>
                        <strong className="text-xs font-mono font-bold text-slate-900 block mt-0.5">
                          {cleanChallanRef}
                        </strong>
                        <span className="text-[11px] font-mono text-slate-600 block">
                          Due: {dueDateFormatted}
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Payment Channel
                        </span>
                        <strong className="text-xs font-bold text-slate-900 block mt-0.5">
                          1Link / Bank Counter
                        </strong>
                        <span
                          className={`text-[11px] font-bold inline-flex items-center gap-1 mt-0.5 ${
                            challanMetrics.status === 'Paid'
                              ? 'text-emerald-600'
                              : challanMetrics.status === 'Overdue'
                                ? 'text-rose-600'
                                : 'text-amber-600'
                          }`}
                        >
                          ● {challanMetrics.status === 'Paid' ? 'Verified & Cleared' : challanMetrics.status}
                        </span>
                      </div>
                    </div>

                    {/* 3. Itemized Fee Breakdown Table & Amount in Words */}
                    <div className="rounded-xl border border-slate-200 overflow-hidden">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-100/90 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                            <th className="py-2.5 px-3.5 w-14">S.No</th>
                            <th className="py-2.5 px-3.5">Fee Head / Description</th>
                            <th className="py-2.5 px-3.5 w-36">Billing Period</th>
                            <th className="py-2.5 px-4 text-right w-36">Amount (PKR)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/80 text-xs bg-white">
                          {lineItems.map(item => (
                            <tr key={item.sNo} className="hover:bg-slate-50/60">
                              <td className="py-2.5 px-3.5 font-mono font-bold text-slate-400">
                                {item.sNo}
                              </td>
                              <td className="py-2.5 px-3.5">
                                <div className="font-bold text-slate-900">{item.title}</div>
                                <div className="text-[11px] text-slate-500">{item.subtitle}</div>
                              </td>
                              <td className="py-2.5 px-3.5 font-medium text-slate-600 whitespace-nowrap">
                                {item.billingPeriod}
                              </td>
                              <td
                                className={`py-2.5 px-4 text-right font-mono font-bold whitespace-nowrap ${
                                  item.amount < 0
                                    ? 'text-emerald-600'
                                    : item.isAdjustment && item.amount > 0
                                      ? 'text-rose-600'
                                      : 'text-slate-900'
                                }`}
                              >
                                {item.amountFormatted}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>

                      {/* Dark Slate-900 Footer Row */}
                      <div className="bg-slate-900 text-white px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                            Amount in Words
                          </span>
                          <span className="text-xs font-semibold text-slate-100">
                            {amountInWords}
                          </span>
                        </div>
                        <div className="sm:text-right">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 block">
                            Total Payable Amount
                          </span>
                          <span className="text-lg font-black font-mono tabular-nums text-emerald-400">
                            {formatPKR(payableTotal)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* 4. Official Stamp, Admin Signature & QR Verification Footer */}
                    <div className="pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 items-center gap-4">
                      {/* Left: Compact Verification QR Code Box */}
                      <div className="flex items-center gap-2.5 bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                        <div className="w-11 h-11 rounded-lg bg-white border border-slate-200 p-1 flex items-center justify-center shrink-0">
                          <svg viewBox="0 0 36 36" className="w-full h-full text-slate-900 fill-current">
                            <path d="M2 2h10v10H2V2zm2 2v6h6V4H4zm2 2h2v2H6V6zm18-4h10v10H24V2zm2 2v6h6V4h-6zm2 2h2v2h-2V6zM2 24h10v10H2V24zm2 2v6h6v-6H4zm2 2h2v2H6v-2zm10-24h4v4h-4V4zm4 4h2v4h-2V8zm-4 4h2v4h-2v-4zm6 2h4v2h-4v-2zm-12 2h4v2H10v-2zm6 2h2v4h-2v-4zm4 2h4v4h-4v-4zm6-4h6v2h-6v-2zm-12 8h4v6h-4v-6zm6 4h6v4h-6v-4zm8-2h4v6h-4v-6z" />
                          </svg>
                        </div>
                        <div className="min-w-0">
                          <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block">
                            Verification Hash
                          </span>
                          <strong className="text-[11px] font-mono font-bold text-slate-900 block truncate">
                            {verificationHash}
                          </strong>
                          <span className="text-[10px] text-emerald-600 font-semibold block">
                            ✓ Digital Audit Verified
                          </span>
                        </div>
                      </div>

                      {/* Center: Realistic Slightly Rotated (-rotate-6) Official Double-Bordered Rubber Stamp */}
                      <div className="flex justify-center py-1">
                        {(() => {
                          const isPaid = challanMetrics.status === 'Paid';
                          const isWaived = challanMetrics.isFullFeeWaived;
                          const isOverdue = challanMetrics.status === 'Overdue';
                          const borderTone = isPaid
                            ? 'border-emerald-700/80 bg-emerald-50/20 text-emerald-800'
                            : isOverdue
                              ? 'border-rose-700/80 bg-rose-50/20 text-rose-800'
                              : 'border-amber-700/80 bg-amber-50/20 text-amber-800';
                          const innerBorder = isPaid
                            ? 'border-emerald-700/70'
                            : isOverdue
                              ? 'border-rose-700/70'
                              : 'border-amber-700/70';
                          const stampLabel = isWaived
                            ? '★ WAIVED (100%) ★'
                            : isPaid
                              ? '★ PAID & VERIFIED ★'
                              : isOverdue
                                ? '★ OVERDUE CHALLAN ★'
                                : '★ UNPAID CHALLAN ★';
                          return (
                            <div className={`transform -rotate-6 border-2 rounded-lg p-0.5 shadow-2xs select-none ${borderTone}`}>
                              <div className={`border border-dashed ${innerBorder} rounded-md px-3 py-1.5 text-center space-y-0.5`}>
                                <div className="text-[9px] font-black uppercase tracking-widest">
                                  {schoolTitleUpper}
                                </div>
                                <div className="text-[11px] font-black uppercase tracking-wider">
                                  {stampLabel}
                                </div>
                                <div className="text-[9px] font-mono font-bold uppercase opacity-90">
                                  {dueDateFormatted.toUpperCase()} • BURSARY OFFICE
                                </div>
                              </div>
                            </div>
                          );
                        })()}
                      </div>

                      {/* Right: Authorized Admin Signature Block */}
                      <div className="text-center sm:text-right flex flex-col items-center sm:items-end justify-end">
                        <div className="h-9 flex items-end justify-center sm:justify-end px-2">
                          <span className="font-serif italic text-xl text-slate-800 tracking-wide select-none">
                            {authorizedSignatoryName}
                          </span>
                        </div>
                        <div className="w-44 border-t border-slate-400 pt-1 text-center">
                          <span className="text-[11px] font-bold text-slate-900 block leading-tight">
                            Authorized Admin Signature
                          </span>
                          <span className="text-[10px] text-slate-500 block">
                            Bursary &amp; Accounts Office
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* MODAL 6: PRESTIGIOUS PRINTABLE OFFICIAL TUITION FEE RECEIPT / CHALLAN MODAL */}
      {activeReceipt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Payment Receipt"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setActiveReceipt(null)}
        >
          {(() => {
            const cleanReceiptStudent = formatStudentDisplayName(activeReceipt.studentName);
            const matchedInvoice = feeInvoices.find(
              inv =>
                inv.id === activeReceipt.invoiceId ||
                inv.invoiceNumber === activeReceipt.invoiceId ||
                inv.studentId === activeReceipt.studentId
            );
            const matchedStudent = students.find(
              s =>
                s.id === activeReceipt.studentId ||
                (matchedInvoice && s.id === matchedInvoice.studentId) ||
                formatStudentDisplayName(s.fullName).toLowerCase() ===
                  cleanReceiptStudent.toLowerCase()
            );

            const receiptClassName =
              matchedInvoice?.className || matchedStudent?.className || 'Class 8';
            const receiptClassStruct = getStructureForClassName(receiptClassName);
            const matchedMetrics = matchedInvoice
              ? getInvoicePeriodMetrics(matchedInvoice, selectedFeeMonth, {
                  autoLateFineEnabled,
                  lateFineRate,
                  classFeeStructure: receiptClassStruct,
                  sessionStartYear,
                  sessionStartMonth,
                })
              : null;

            const schoolInitials = getInstitutionCrestInitials(currentInstitution.name);
            const schoolTitleUpper = (currentInstitution.name || 'ABDULLAH PUBLIC SCHOOL').toUpperCase();
            const billingCycleText =
              activeReceipt.billingMonth || matchedMetrics?.periodLabel || activeMonthObj?.label || 'November 2026';
            const formattedTimestamp = formatReceiptTransactionTimestamp(activeReceipt.transactionDate);
            const studentRollId =
              matchedInvoice?.rollId || matchedStudent?.rollId || 'STU-101';
            const classSectionLabel = matchedStudent
              ? `${matchedStudent.className.replace(/\s*-\s*sec.*$/i, '')} - Sec ${matchedStudent.section || 'A'}`
              : receiptClassName.includes('Sec')
                ? receiptClassName
                : `${receiptClassName} - Sec A`;
            const guardianName = matchedStudent?.guardian?.name || 'Registered Guardian';
            const cleanChallanRef = formatCleanChallanReference(
              activeReceipt.invoiceId,
              matchedInvoice?.invoiceNumber
            );
            const dueDateFormatted = formatDisplayDate(
              matchedMetrics?.dueDate || activeReceipt.transactionDate || `${selectedFeeMonth}-10`
            );
            const stampDateUpper = formatDisplayDate(activeReceipt.transactionDate).toUpperCase();
            const verificationHash = formatReceiptVerificationHash(activeReceipt.receiptId);
            const amountInWords = convertPkrAmountToWords(activeReceipt.amount);

            const exactReceiptFines = (matchedInvoice?.customFines || []).filter(
              f => f.receiptId === activeReceipt.receiptId
            );
            const receiptCustomFines =
              exactReceiptFines.length > 0
                ? exactReceiptFines
                : (matchedMetrics?.monthCustomFines || []).filter(f => f.status === 'Paid');

            const lineItems = buildFeeVoucherItemizedLines({
              totalAmount: activeReceipt.amount,
              billingPeriod: billingCycleText,
              classFeeStructure: receiptClassStruct,
              lateFine: matchedMetrics?.lateFine || 0,
              discountAmount: matchedMetrics?.studentDiscountAmount || 0,
              discountReason: matchedMetrics?.studentDiscountReason || activeReceipt.notes,
              customFines: receiptCustomFines,
            });

            const receiptExportPayload: FeeExportDocumentData = {
              type: 'receipt',
              documentTitle: 'Official Tuition Fee Receipt',
              referenceNumber: activeReceipt.receiptId,
              institutionName: currentInstitution.name,
              institutionAddress: currentInstitution.address,
              crestInitials: schoolInitials,
              cycleLabel: `Billing Cycle: ${billingCycleText}`,
              studentName: cleanReceiptStudent,
              studentSubtext: `${studentRollId} • ${classSectionLabel}`,
              rollId: studentRollId,
              classAndSection: classSectionLabel,
              guardianName,
              challanReference: cleanChallanRef,
              dueDateFormatted,
              paymentChannel: activeReceipt.paymentMethod,
              dateLabel: 'Transaction Date',
              dateValue: formattedTimestamp,
              dateSubtext: `Channel: ${activeReceipt.paymentMethod}`,
              amountLabel: `Total Amount Received (${billingCycleText})`,
              amountFormatted: formatPKR(activeReceipt.amount),
              amountInWords,
              statusText: 'Verified & Cleared',
              lineItems,
              verificationHash,
              stampDate: stampDateUpper,
              signatoryName: activeReceipt.collectedBy || authorizedSignatoryName,
              remarks:
                activeReceipt.notes || 'Full tuition and monthly fee payment acknowledged.',
              footerLeft: `Authorized Signatory: ${activeReceipt.collectedBy || authorizedSignatoryName}`,
              footerRight: `Verification: ${verificationHash}`,
              filenameBase: `Receipt_${activeReceipt.receiptId}_${cleanReceiptStudent.replace(/\s+/g, '_')}`,
            };

            const activeReceiptCustomTemplate =
              selectedReceiptTemplateId === 'standard'
                ? null
                : availableFeeTemplates.find(t => t.id === selectedReceiptTemplateId) || null;

            const receiptTemplateCtx: TemplateRenderDataContext = {
              institution: currentInstitution,
              student: matchedStudent || null,
              invoice: matchedInvoice || null,
              payment: activeReceipt,
              feeLineItems: lineItems,
              feeCycleLabel: billingCycleText,
              feeDueDate: dueDateFormatted,
              feeTotalAmount: activeReceipt.amount,
              feePaidAmount: activeReceipt.amount,
              feeBalance: 0,
              feeStatus: 'Paid & Verified',
            };

            return (
              <div
                className={`bg-white rounded-2xl shadow-2xl border border-slate-200 w-full ${
                  activeReceiptCustomTemplate?.pageSettings.threeCopyMode ? 'max-w-5xl' : 'max-w-3xl'
                } overflow-hidden my-auto`}
                onClick={e => e.stopPropagation()}
              >
                {/* Modal Top Action Bar (Hidden when printing) */}
                <div className="px-6 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 print:hidden">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    <h3 className="text-sm font-bold text-slate-900">
                      Official Tuition Fee Receipt
                    </h3>
                    <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-mono text-[11px] font-semibold text-slate-700">
                      {activeReceipt.receiptId}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {availableFeeTemplates.length > 0 && (
                      <select
                        aria-label="Select receipt template layout"
                        value={activeReceiptCustomTemplate ? activeReceiptCustomTemplate.id : 'standard'}
                        onChange={e => {
                          const nextId = e.target.value;
                          setSelectedReceiptTemplateId(nextId);
                          const chosen = availableFeeTemplates.find(t => t.id === nextId);
                          addToast({
                            type: 'info',
                            title: chosen ? 'Custom Template Applied' : 'Standard Layout Restored',
                            message: chosen
                              ? `Converted receipt preview & downloads to "${chosen.name}".`
                              : 'Switched back to the default fee receipt layout.',
                          });
                        }}
                        className="px-2.5 py-1.5 bg-white hover:bg-slate-50 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-semibold cursor-pointer max-w-[215px]"
                      >
                        <option value="standard">Standard Layout</option>
                        {availableFeeTemplates.map(tpl => (
                          <option key={tpl.id} value={tpl.id}>
                            Custom: {tpl.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (activeReceiptCustomTemplate) {
                          printCustomDocumentTemplate(activeReceiptCustomTemplate, receiptTemplateCtx);
                        } else {
                          window.print();
                        }
                        addToast({
                          type: 'info',
                          title: 'Print Dialog Opened',
                          message: activeReceiptCustomTemplate
                            ? `Printing "${activeReceiptCustomTemplate.name}" for ${cleanReceiptStudent}.`
                            : `Printing Official Receipt ${activeReceipt.receiptId}.`,
                        });
                      }}
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shadow-2xs"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Print Receipt</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeReceiptCustomTemplate) {
                          downloadCustomTemplatePdf(
                            activeReceiptCustomTemplate,
                            receiptTemplateCtx,
                            receiptExportPayload.filenameBase
                          );
                        } else {
                          downloadFeeDocumentPdf(receiptExportPayload);
                        }
                        addToast({
                          type: 'success',
                          title: 'PDF Downloaded',
                          message: `Saved ${receiptExportPayload.filenameBase}.pdf`,
                        });
                      }}
                      className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5 text-slate-500" />
                      <span>Download PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeReceiptCustomTemplate) {
                          downloadCustomTemplateImage(
                            activeReceiptCustomTemplate,
                            receiptTemplateCtx,
                            receiptExportPayload.filenameBase
                          );
                        } else {
                          downloadFeeDocumentImage(receiptExportPayload);
                        }
                        addToast({
                          type: 'success',
                          title: 'Image Downloaded',
                          message: `Saved ${receiptExportPayload.filenameBase}.png`,
                        });
                      }}
                      className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-slate-500" />
                      <span>Download Image</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveReceipt(null)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 cursor-pointer"
                      aria-label="Close modal"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Printable A4 / Voucher Institutional Financial Document */}
                {activeReceiptCustomTemplate ? (
                  <div className="max-h-[78vh] overflow-auto">
                    <CustomTemplatePreview
                      template={activeReceiptCustomTemplate}
                      dataContext={receiptTemplateCtx}
                      maxWidthPx={activeReceiptCustomTemplate.pageSettings.threeCopyMode ? 940 : 680}
                    />
                  </div>
                ) : (
                <div id="printable-fee-document" className="bg-white text-slate-800 font-sans text-xs">
                  {/* Top Decorative Accent Strip */}
                  <div className="h-2.5 bg-gradient-to-r from-slate-900 via-indigo-600 to-slate-900" />

                  <div className="p-6 sm:p-7 space-y-5">
                    {/* 1. Official School Letterhead Header */}
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-200">
                      <div className="flex items-start gap-3.5">
                        <div className="w-12 h-12 rounded-xl bg-slate-900 text-white flex flex-col items-center justify-center shrink-0 shadow-xs border border-slate-800">
                          <span className="text-sm font-black tracking-wider leading-none">
                            {schoolInitials}
                          </span>
                          <span className="text-[8px] font-semibold uppercase tracking-widest text-indigo-300 mt-0.5">
                            ESTD
                          </span>
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base sm:text-lg font-black tracking-tight uppercase text-slate-900">
                              {schoolTitleUpper}
                            </h3>
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-200">
                              Parent Copy
                            </span>
                          </div>
                          <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                            Main Educational Campus • Institutional Bursary &amp; Accounts Division
                          </p>
                        </div>
                      </div>

                      <div className="sm:text-right space-y-1 shrink-0">
                        <div className="inline-flex items-center px-2.5 py-1 rounded-md bg-slate-900 text-white font-mono text-xs font-bold tracking-wide">
                          {activeReceipt.receiptId}
                        </div>
                        <div className="text-xs font-semibold text-slate-700">
                          Billing Cycle: <span className="text-indigo-700">{billingCycleText}</span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {formattedTimestamp}
                        </div>
                      </div>
                    </div>

                    {/* 2. 4-Column Student & Challan Credential Strip */}
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 grid grid-cols-2 sm:grid-cols-4 gap-4">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Student &amp; Roll ID
                        </span>
                        <strong className="text-sm font-bold text-slate-900 capitalize block mt-0.5">
                          {cleanReceiptStudent}
                        </strong>
                        <span className="text-[11px] font-mono font-semibold text-slate-600 block">
                          {studentRollId}
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Class &amp; Guardian
                        </span>
                        <strong className="text-xs font-bold text-slate-900 block mt-0.5">
                          {classSectionLabel}
                        </strong>
                        <span className="text-[11px] text-slate-600 block truncate">
                          {guardianName}
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Challan Reference
                        </span>
                        <strong className="text-xs font-mono font-bold text-slate-900 block mt-0.5">
                          {cleanChallanRef}
                        </strong>
                        <span className="text-[11px] font-mono text-slate-600 block">
                          Due: {dueDateFormatted}
                        </span>
                      </div>

                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Payment Channel
                        </span>
                        <strong className="text-xs font-bold text-slate-900 block mt-0.5">
                          {activeReceipt.paymentMethod}
                        </strong>
                        <span className="text-[11px] font-bold text-emerald-600 inline-flex items-center gap-1 mt-0.5">
                          ● Verified &amp; Cleared
                        </span>
                      </div>
                    </div>

                    {/* 3. Itemized Fee Breakdown Table & Amount in Words */}
                    <div className="rounded-xl border border-slate-200 overflow-hidden">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-100/90 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                            <th className="py-2.5 px-3.5 w-14">S.No</th>
                            <th className="py-2.5 px-3.5">Fee Head / Description</th>
                            <th className="py-2.5 px-3.5 w-36">Billing Period</th>
                            <th className="py-2.5 px-4 text-right w-36">Amount (PKR)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/80 text-xs bg-white">
                          {lineItems.map(item => (
                            <tr key={item.sNo} className="hover:bg-slate-50/60">
                              <td className="py-2.5 px-3.5 font-mono font-bold text-slate-400">
                                {item.sNo}
                              </td>
                              <td className="py-2.5 px-3.5">
                                <div className="font-bold text-slate-900">{item.title}</div>
                                <div className="text-[11px] text-slate-500">{item.subtitle}</div>
                              </td>
                              <td className="py-2.5 px-3.5 font-medium text-slate-600 whitespace-nowrap">
                                {item.billingPeriod}
                              </td>
                              <td
                                className={`py-2.5 px-4 text-right font-mono font-bold whitespace-nowrap ${
                                  item.amount < 0
                                    ? 'text-emerald-600'
                                    : item.isAdjustment && item.amount > 0
                                      ? 'text-rose-600'
                                      : 'text-slate-900'
                                }`}
                              >
                                {item.amountFormatted}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>

                      {/* Dark Slate-900 Footer Row with Total Amount Received & Amount in Words */}
                      <div className="bg-slate-900 text-white px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                            Amount in Words
                          </span>
                          <span className="text-xs font-semibold text-slate-100">
                            {amountInWords}
                          </span>
                        </div>
                        <div className="sm:text-right">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 block">
                            Total Amount Received
                          </span>
                          <span className="text-lg font-black font-mono tabular-nums text-emerald-400">
                            {formatPKR(activeReceipt.amount)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* 4. Official Stamp, Admin Signature & QR Verification Footer */}
                    <div className="pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 items-center gap-4">
                      {/* Left: Compact Verification QR Code Box */}
                      <div className="flex items-center gap-2.5 bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                        <div className="w-11 h-11 rounded-lg bg-white border border-slate-200 p-1 flex items-center justify-center shrink-0">
                          <svg viewBox="0 0 36 36" className="w-full h-full text-slate-900 fill-current">
                            <path d="M2 2h10v10H2V2zm2 2v6h6V4H4zm2 2h2v2H6V6zm18-4h10v10H24V2zm2 2v6h6V4h-6zm2 2h2v2h-2V6zM2 24h10v10H2V24zm2 2v6h6v-6H4zm2 2h2v2H6v-2zm10-24h4v4h-4V4zm4 4h2v4h-2V8zm-4 4h2v4h-2v-4zm6 2h4v2h-4v-2zm-12 2h4v2H10v-2zm6 2h2v4h-2v-4zm4 2h4v4h-4v-4zm6-4h6v2h-6v-2zm-12 8h4v6h-4v-6zm6 4h6v4h-6v-4zm8-2h4v6h-4v-6z" />
                          </svg>
                        </div>
                        <div className="min-w-0">
                          <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block">
                            Verification Hash
                          </span>
                          <strong className="text-[11px] font-mono font-bold text-slate-900 block truncate">
                            {verificationHash}
                          </strong>
                          <span className="text-[10px] text-emerald-600 font-semibold block">
                            ✓ Digital Audit Verified
                          </span>
                        </div>
                      </div>

                      {/* Center: Realistic Slightly Rotated (-rotate-6) Official Double-Bordered Emerald Rubber Stamp */}
                      <div className="flex justify-center py-1">
                        <div className="transform -rotate-6 border-2 border-emerald-700/80 rounded-lg p-0.5 bg-emerald-50/30 shadow-2xs select-none">
                          <div className="border border-dashed border-emerald-700/70 rounded-md px-3 py-1.5 text-center space-y-0.5">
                            <div className="text-[9px] font-black uppercase tracking-widest text-emerald-800">
                              {schoolTitleUpper}
                            </div>
                            <div className="text-[11px] font-black uppercase tracking-wider text-emerald-700">
                              ★ PAID &amp; VERIFIED ★
                            </div>
                            <div className="text-[9px] font-mono font-bold uppercase text-emerald-800/90">
                              {stampDateUpper} • BURSARY OFFICE
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Right: Authorized Admin Signature Block */}
                      <div className="text-center sm:text-right flex flex-col items-center sm:items-end justify-end">
                        <div className="h-9 flex items-end justify-center sm:justify-end px-2">
                          <span className="font-serif italic text-xl text-slate-800 tracking-wide select-none">
                            {activeReceipt.collectedBy || authorizedSignatoryName}
                          </span>
                        </div>
                        <div className="w-44 border-t border-slate-400 pt-1 text-center">
                          <span className="text-[11px] font-bold text-slate-900 block leading-tight">
                            Authorized Admin Signature
                          </span>
                          <span className="text-[10px] text-slate-500 block">
                            Bursary &amp; Accounts Office
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* MODAL 7: MANAGE CUSTOM FINES POPUP MODAL */}
      {activeFineModalInvoice && (() => {
        const allFines = [...(activeFineModalInvoice.customFines || [])].sort((a, b) =>
          (b.date || '').localeCompare(a.date || '')
        );
        const unpaidTotal = allFines
          .filter(f => f.status !== 'Paid')
          .reduce((acc, f) => acc + (Number(f.amount) || 0), 0);
        const cleanFineStudentName = formatStudentDisplayName(activeFineModalInvoice.studentName);

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Manage Custom Fines"
            className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in"
            onClick={() => setFineModalInvoiceId(null)}
          >
            <div
              className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg overflow-hidden my-auto"
              onClick={e => e.stopPropagation()}
            >
              <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-amber-400" />
                  <div>
                    <h3 className="text-sm font-bold">Manage Custom Fines</h3>
                    <p className="text-xs text-slate-300">
                      {cleanFineStudentName} ({activeFineModalInvoice.rollId} • {activeFineModalInvoice.className})
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setFineModalInvoiceId(null)}
                  className="text-white/70 hover:text-white cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-5 text-xs">
                {/* Summary Strip */}
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 block">
                      Unpaid Custom Fines Balance
                    </span>
                    <span className="text-[11px] text-amber-700/80 dark:text-amber-400/80">
                      Automatically added to pending balance &amp; fee challans
                    </span>
                  </div>
                  <span className="font-mono text-base font-extrabold text-amber-900 dark:text-amber-200">
                    {formatPKR(unpaidTotal)}
                  </span>
                </div>

                {/* Add Fine Form */}
                <form
                  onSubmit={handleAddCustomFineSubmit}
                  className="space-y-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700"
                >
                  <div className="font-bold text-slate-800 dark:text-slate-100 text-xs">
                    Add New Custom Fine
                  </div>

                  {fineFormError && (
                    <div className="px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-[11px] font-medium">
                      {fineFormError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Amount (PKR)
                      </label>
                      <input
                        type="number"
                        min={1}
                        required
                        value={newFineAmount}
                        onChange={e => setNewFineAmount(e.target.value)}
                        placeholder="e.g. 500"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Category
                      </label>
                      <select
                        value={newFineCategory}
                        onChange={e => setNewFineCategory(e.target.value as CustomFine['category'])}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs"
                      >
                        <option value="Late">Late</option>
                        <option value="Discipline">Discipline</option>
                        <option value="Library">Library</option>
                        <option value="Lab Damage">Lab Damage</option>
                        <option value="Property Damage">Property Damage</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Billing Month
                      </label>
                      <select
                        value={newFineMonthKey}
                        onChange={e => setNewFineMonthKey(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs"
                      >
                        {monthOptions.map(m => (
                          <option key={m.monthKey} value={m.monthKey}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Reason / Description
                    </label>
                    <input
                      type="text"
                      required
                      value={newFineReason}
                      onChange={e => setNewFineReason(e.target.value)}
                      placeholder="e.g. Overdue library book or broken lab apparatus"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 text-xs"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold shadow-2xs transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Custom Fine</span>
                    </button>
                  </div>
                </form>

                {/* Existing Custom Fines List */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-800 dark:text-slate-100">
                      Recorded Custom Fines ({allFines.length})
                    </span>
                  </div>

                  {allFines.length === 0 ? (
                    <div className="py-6 text-center text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
                      No custom fines recorded for this student yet.
                    </div>
                  ) : (
                    <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl">
                      {allFines.map(fine => {
                        const isPaid = fine.status === 'Paid';
                        const monthMeta = monthOptions.find(m => m.monthKey === fine.monthKey);
                        return (
                          <div
                            key={fine.id}
                            className="p-3 flex items-start justify-between gap-3 bg-white dark:bg-slate-900"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-bold text-slate-900 dark:text-white">
                                  {formatPKR(fine.amount)}
                                </span>
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold text-[10px] border border-slate-200 dark:border-slate-700">
                                  {fine.category}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                    isPaid
                                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                      : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                                  }`}
                                >
                                  {fine.status}
                                </span>
                              </div>
                              <p className="text-slate-700 dark:text-slate-300 text-[11px] leading-snug">
                                {fine.reason}
                              </p>
                              <div className="text-[10px] text-slate-400 font-mono">
                                {monthMeta ? monthMeta.label : fine.monthKey || 'General'} • Added{' '}
                                {formatDisplayDate(fine.date)}
                                {isPaid && fine.paidDate ? ` • Paid ${formatDisplayDate(fine.paidDate)}` : ''}
                              </div>
                            </div>

                            {!isPaid && (
                              <button
                                type="button"
                                onClick={() => removeCustomFine(activeFineModalInvoice.id, fine.id)}
                                title="Remove unpaid custom fine"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/70 border border-rose-200 dark:border-rose-800/70 transition-colors cursor-pointer shrink-0"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Remove</span>
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setFineModalInvoiceId(null)}
                    className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 text-white font-semibold cursor-pointer"
                  >
                    Done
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
