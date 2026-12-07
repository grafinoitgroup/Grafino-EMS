import React, { useState, useMemo, useEffect } from 'react';
import { useEMS } from '../../context/EMSContext';
import { useAuth } from '../../context/AuthContext';
import { Exam, Student } from '../../types';
import {
  Trophy,
  Sliders,
  Plus,
  Save,
  Printer,
  Download,
  Calendar,
  AlertCircle,
  CheckCircle2,
  X,
  MessageCircle,
  BookOpen,
  Users,
  ClipboardCheck,
  TrendingUp,
  ArrowLeft,
  ArrowRight,
  ShieldAlert,
  Search,
  Layers,
  FileText,
  Lock,
  Building2,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import {
  calculateAttendanceStats,
  calculatePassingThresholdBadge,
  calculateExamRosterMetrics,
  calculateMasterBroadsheetMetrics,
  ExamRosterEntryInput,
  formatDisplayDate,
  formatCompactSubjectLabel,
  formatBroadsheetColumnHeader,
  formatCohortInChargeBadge,
  getClassSubjectSelectionConfig,
  resolveExamTargetSubjects,
  getAuthorizedClassSectionsForUser,
  AuthorizedCohortOption,
  getSectionStreamMeta,
  buildTranscriptAcademicSummary,
  getStudentEnrolledSubjects,
  formatTranscriptSerialNumber,
  getInstitutionCrestInitials,
  formatClassTeacherSignatureTitle,
  formatStudentDisplayName,
  resolveExamBooksFromSectionState,
  getSectionConfiguredSubjects,
  resolveLoggedInStudent,
  buildStudentConsolidatedExamResults,
  StudentConsolidatedExamResult,
} from '../../utils/academicCalculations';
import { downloadReportCardPDF } from '../../utils/reportCardExporter';
import {
  createStarterTemplates,
  downloadCustomTemplatePdf,
  printCustomDocumentTemplate,
  TemplateRenderDataContext,
} from '../../utils/customTemplateRenderer';
import { CustomTemplatePreview } from '../common/CustomTemplatePreview';

const normalizeSecCode = (val?: string): string => {
  return (val || '').replace(/^section\s+/i, '').trim().toUpperCase() || 'A';
};

const normalizeClassBase = (val?: string): string => {
  return (val || '').replace(/\s*-\s*sec(?:tion)?\s+[a-z0-9]+$/i, '').trim();
};

export const ExamModule: React.FC = () => {
  const {
    exams,
    examScores,
    students,
    attendance,
    classes,
    staff,
    createExam,
    createBulkExams,
    recordExamMarks,
    deleteExam,
    deleteExamScore,
    gradingPreset,
    setGradingPreset,
    customBoundaries,
    currentInstitution,
    currentRole,
    documentTemplates,
    addToast,
  } = useEMS();

  const availableMarksheetTemplates = useMemo(() => {
    const saved = documentTemplates.filter(t => t.category === 'marksheet');
    const starter = createStarterTemplates(currentInstitution.id).filter(
      t => t.category === 'marksheet' && !saved.some(s => s.id === t.id)
    );
    return [...saved, ...starter];
  }, [documentTemplates, currentInstitution.id]);

  const [selectedMarksheetTemplateId, setSelectedMarksheetTemplateId] = useState<string>('standard');

  const { userProfile } = useAuth();

  // 1. Silent Role-Based Access Control from Logged-In User (Admin vs. Class In-Charge Teacher)
  const baseAuthority = useMemo(() => {
    return getAuthorizedClassSectionsForUser({
      currentRole,
      userProfile,
      classes,
      staff,
    });
  }, [currentRole, userProfile, classes, staff]);

  const effectiveIsAdmin = baseAuthority.isAdmin;
  const authorizedCohorts = baseAuthority.authorizedCohorts;
  const hasAnyAuthority = baseAuthority.hasAnyAuthority;

  // 2. Master-Detail State: null = Examination List View, string = Selected Exam ID for Result Entry
  const [selectedExamId, setSelectedExamId] = useState<string | null>(null);
  const [activeBookTab, setActiveBookTab] = useState<string>('MASTER_BROADSHEET');
  const [reportCardStudent, setReportCardStudent] = useState<Student | null>(null);
  const [examToDelete, setExamToDelete] = useState<Exam | null>(null);
  const [scoreDeleteTarget, setScoreDeleteTarget] = useState<{
    examId: string;
    examName: string;
    studentId: string;
    studentName: string;
    subjectLabel: string;
    marksSummary: string;
    scoreIds: string[];
    singleSubjectKey?: string;
  } | null>(null);

  // 3. Exam List Filter Bar State (3 Controls + Interactive Curriculum Pill Strip)
  const [selectedTermFilter, setSelectedTermFilter] = useState<string>('ALL');
  const [selectedCohortFilter, setSelectedCohortFilter] = useState<string>('ALL');
  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Enforce section-only lock when in "In-Charge Authority — Assigned Section Only" mode
  useEffect(() => {
    if (!effectiveIsAdmin && authorizedCohorts.length > 0) {
      const isValidSelection = authorizedCohorts.some(
        c => c.cohortLabel.toLowerCase() === selectedCohortFilter.toLowerCase()
      );
      if (!isValidSelection && authorizedCohorts[0].cohortLabel !== selectedCohortFilter) {
        setSelectedCohortFilter(authorizedCohorts[0].cohortLabel);
      }
    } else if (
      selectedCohortFilter !== 'ALL' &&
      !authorizedCohorts.some(c => c.cohortLabel.toLowerCase() === selectedCohortFilter.toLowerCase())
    ) {
      const nextFilter = effectiveIsAdmin ? 'ALL' : authorizedCohorts[0]?.cohortLabel || 'ALL';
      if (nextFilter !== selectedCohortFilter) {
        setSelectedCohortFilter(nextFilter);
      }
    }
  }, [effectiveIsAdmin, authorizedCohorts, selectedCohortFilter]);

  // Active cohort metadata for the filter bar
  const selectedFilterCohortMeta = useMemo<AuthorizedCohortOption | null>(() => {
    if (selectedCohortFilter === 'ALL') {
      return authorizedCohorts[0] || null;
    }
    return (
      authorizedCohorts.find(c => c.cohortLabel.toLowerCase() === selectedCohortFilter.toLowerCase()) ||
      authorizedCohorts[0] ||
      null
    );
  }, [authorizedCohorts, selectedCohortFilter]);

  // Subject configuration for the currently selected filter class/section (respecting section's stream!)
  const filterSubjectConfig = useMemo(() => {
    const className = selectedFilterCohortMeta?.className || 'Class 8';
    return getClassSubjectSelectionConfig(className, selectedFilterCohortMeta?.subjects);
  }, [selectedFilterCohortMeta]);

  const filterStreamBooks = useMemo(() => {
    if (selectedFilterCohortMeta && selectedFilterCohortMeta.subjects.length > 0) {
      return selectedFilterCohortMeta.subjects;
    }
    return filterSubjectConfig.allSubjects;
  }, [selectedFilterCohortMeta, filterSubjectConfig]);

  // Reset subject filter if it no longer applies to the newly chosen class
  useEffect(() => {
    if (selectedSubjectFilter === 'ALL' || selectedSubjectFilter === 'FULL_TERM_BUNDLE') return;
    const validValues = new Set<string>([
      'ALL',
      'FULL_TERM_BUNDLE',
      ...filterSubjectConfig.bundleOptions.map(b => b.value),
      ...filterSubjectConfig.bundleOptions.map(b => b.shortLabel),
      ...filterStreamBooks,
    ]);
    if (!validValues.has(selectedSubjectFilter)) {
      setSelectedSubjectFilter('ALL');
    }
  }, [filterSubjectConfig, filterStreamBooks, selectedSubjectFilter]);

  // Panels & Modals
  const [gradingRulesPanelOpen, setGradingRulesPanelOpen] = useState(false);
  const [createExamModalOpen, setCreateExamModalOpen] = useState(false);
  const [actionBanner, setActionBanner] = useState<{
    type: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);

  // 4. 3-Mode Schedule Examination / Assessment Modal State
  // Mode A: 'single' ("📘 Single Subject Test")
  // Mode B: 'class_bundle' ("📚 Class All-Subjects Exam")
  // Mode C: 'bulk_all_classes' ("🏫 All Classes Bulk Examination — Admin Only")
  const [examScopeMode, setExamScopeMode] = useState<'single' | 'class_bundle' | 'bulk_all_classes'>('single');
  const [examName, setExamName] = useState('');
  const [examType, setExamType] = useState<Exam['type']>('Unit Test');
  const [modalClassName, setModalClassName] = useState<string>('');
  const [modalSectionCode, setModalSectionCode] = useState<string>('A');
  const [examSubjectSelection, setExamSubjectSelection] = useState<string>('Mathematics');
  const [examMaxMarks, setExamMaxMarks] = useState<number>(50);
  const [examPassingMarks, setExamPassingMarks] = useState<number>(25);
  const [examDate, setExamDate] = useState('2026-11-20');
  const [examTerm] = useState('Fall Term 2026–27');

  // If user switches out of Admin mode while Mode C is selected, revert modal scope to Mode B
  useEffect(() => {
    if (!effectiveIsAdmin && examScopeMode === 'bulk_all_classes') {
      setExamScopeMode('class_bundle');
    }
  }, [effectiveIsAdmin, examScopeMode]);

  // Unique authorized Class names for the split Class dropdown in the modal
  const authorizedClassNames = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    authorizedCohorts.forEach(c => {
      const key = c.className.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(c.className);
      }
    });
    return list;
  }, [authorizedCohorts]);

  // Sections available for the selected Class in the modal
  const modalSectionsForClass = useMemo(() => {
    if (!modalClassName) return [];
    return authorizedCohorts.filter(c => c.className.toLowerCase() === modalClassName.toLowerCase());
  }, [authorizedCohorts, modalClassName]);

  // Keep modal Class & Section initialized and valid
  useEffect(() => {
    if (authorizedClassNames.length === 0) {
      if (modalClassName !== '') setModalClassName('');
      return;
    }
    if (
      !modalClassName ||
      !authorizedClassNames.some(cn => cn.toLowerCase() === modalClassName.toLowerCase())
    ) {
      const preferredClass =
        selectedFilterCohortMeta?.className &&
        authorizedClassNames.some(
          cn => cn.toLowerCase() === selectedFilterCohortMeta.className.toLowerCase()
        )
          ? selectedFilterCohortMeta.className
          : authorizedClassNames[0];
      if (preferredClass && preferredClass !== modalClassName) {
        setModalClassName(preferredClass);
      }
    }
  }, [authorizedClassNames, modalClassName, selectedFilterCohortMeta]);

  useEffect(() => {
    if (modalSectionsForClass.length === 0) return;
    if (!modalSectionsForClass.some(s => s.section.toUpperCase() === modalSectionCode.toUpperCase())) {
      const nextSection = modalSectionsForClass[0]?.section;
      if (nextSection && nextSection !== modalSectionCode) {
        setModalSectionCode(nextSection);
      }
    }
  }, [modalSectionsForClass, modalSectionCode]);

  const modalSelectedCohort = useMemo<AuthorizedCohortOption | null>(() => {
    return (
      modalSectionsForClass.find(s => s.section.toUpperCase() === modalSectionCode.toUpperCase()) ||
      modalSectionsForClass[0] ||
      authorizedCohorts[0] ||
      null
    );
  }, [modalSectionsForClass, modalSectionCode, authorizedCohorts]);

  // Stream metadata & books for the currently selected Class Section in the modal
  const modalSectionStreamMeta = useMemo(() => {
    const targetClassName = modalSelectedCohort?.className || modalClassName || 'Class 8';
    const sectionSubjects = getSectionConfiguredSubjects(
      classes,
      modalSelectedCohort?.classId || targetClassName,
      modalSelectedCohort?.section || modalSectionCode
    );
    return getSectionStreamMeta(
      targetClassName,
      modalSelectedCohort?.curriculumStream,
      undefined,
      sectionSubjects
    );
  }, [classes, modalSelectedCohort, modalClassName, modalSectionCode]);

  // Keep single-subject book selection valid when switching section in Mode A
  useEffect(() => {
    if (examScopeMode === 'single') {
      const streamBooks = modalSectionStreamMeta.books;
      if (streamBooks.length > 0 && !streamBooks.includes(examSubjectSelection)) {
        const preferred = streamBooks.includes('Mathematics')
          ? 'Mathematics'
          : streamBooks[0] || 'English';
        if (preferred !== examSubjectSelection) {
          setExamSubjectSelection(preferred);
        }
      }
    }
  }, [examScopeMode, modalSectionStreamMeta, examSubjectSelection]);

  const handleSwitchScopeMode = (mode: 'single' | 'class_bundle' | 'bulk_all_classes') => {
    setExamScopeMode(mode);
    if (mode === 'single') {
      setExamType('Unit Test');
      setExamMaxMarks(50);
      setExamPassingMarks(25);
      const preferred = modalSectionStreamMeta.books.includes('Mathematics')
        ? 'Mathematics'
        : modalSectionStreamMeta.books[0] || 'English';
      setExamSubjectSelection(preferred);
    } else if (mode === 'class_bundle') {
      setExamType('Midterm');
      setExamMaxMarks(50);
      setExamPassingMarks(25);
    } else {
      setExamType('Midterm');
      setExamMaxMarks(50);
      setExamPassingMarks(25);
    }
  };

  // Helper to check if an Exam belongs to one of the user's authorized Class + Section cohorts
  const isExamAuthorizedForUser = (exam: Exam): boolean => {
    if (!hasAnyAuthority) return false;
    if (effectiveIsAdmin) return true;
    const examClassBase = normalizeClassBase(exam.className).toLowerCase();
    const examSec = exam.section
      ? normalizeSecCode(exam.section)
      : exam.className.match(/sec(?:tion)?\s+([a-z0-9]+)/i)?.[1]?.toUpperCase() || 'A';

    return authorizedCohorts.some(
      c => c.className.toLowerCase() === examClassBase && c.section.toUpperCase() === examSec
    );
  };

  // If user switches to In-Charge mode while viewing an unauthorized exam, return to list
  useEffect(() => {
    if (!selectedExamId) return;
    const found = exams.find(e => e.id === selectedExamId);
    if (!found || !isExamAuthorizedForUser(found)) {
      setSelectedExamId(null);
    }
  }, [effectiveIsAdmin, authorizedCohorts, selectedExamId, exams]);

  // Helper to get ONLY the actual enrolled students belonging to a specific Exam's Class & Section
  const getEnrolledStudentsForExam = (exam: Exam) => {
    const examClassBase = normalizeClassBase(exam.className).toLowerCase();
    const examSec = exam.section
      ? normalizeSecCode(exam.section)
      : exam.className.match(/sec(?:tion)?\s+([a-z0-9]+)/i)?.[1]?.toUpperCase() || 'A';

    return students.filter(s => {
      if (s.enrollmentStatus !== 'Active') return false;
      const matchesClass =
        (exam.classId && s.classId === exam.classId) ||
        normalizeClassBase(s.className).toLowerCase() === examClassBase;
      if (!matchesClass) return false;
      const studentSec = normalizeSecCode(s.section);
      return studentSec === examSec;
    });
  };

  // Helper to resolve the list of books/subjects covered by an Exam strictly from section.subjects in Classes & Sections
  const getExamBooksList = (exam: Exam): string[] => {
    return resolveExamBooksFromSectionState(exam, classes);
  };

  // Helper to compute summary metrics for ANY Exam (both Single-Subject and All-Subjects Bundle exams)
  const computeExamOverviewMetrics = (exam: Exam) => {
    const cohortStudents = getEnrolledStudentsForExam(exam);
    const books = getExamBooksList(exam);
    const isMultiBook = books.length > 1 || exam.examScope === 'class_bundle' || exam.examScope === 'bulk_all_classes';
    const singleBookMax = exam.maxMarks > 0 ? exam.maxMarks : 50;
    const singleBookPass =
      typeof exam.passingMarks === 'number' && Number.isFinite(exam.passingMarks) && exam.passingMarks >= 0
        ? exam.passingMarks
        : Math.round(singleBookMax * 0.5);
    const totalMax = isMultiBook ? singleBookMax * books.length : singleBookMax;
    const totalPass = isMultiBook ? singleBookPass * books.length : singleBookPass;

    const scoresForExam = examScores.filter(sc => sc.examId === exam.id);
    const normSubj = (v?: string) => (v || '').trim().toLowerCase();

    const scoresByStudent = new Map<string, typeof scoresForExam>();
    const gradedSubjectsSet = new Set<string>();
    scoresForExam.forEach(sc => {
      const list = scoresByStudent.get(sc.studentId);
      if (list) list.push(sc);
      else scoresByStudent.set(sc.studentId, [sc]);
      if (sc.marksObtained !== null && sc.marksObtained !== undefined) {
        gradedSubjectsSet.add(normSubj(sc.subject || exam.subject));
      }
    });

    // Count how many subjects in the bundle have at least 1 graded student
    let gradedSubjectsCount = 0;
    books.forEach(book => {
      if (gradedSubjectsSet.has(normSubj(book))) gradedSubjectsCount++;
    });

    // Multi-book exams compute averages, pass/fail, and top scorer strictly against graded books only (matching Master Broadsheet)
    if (isMultiBook) {
      const bookMarksMatrix: Record<string, Record<string, number | null>> = {};
      cohortStudents.forEach(stu => {
        const stuScores = scoresByStudent.get(stu.id) || [];
        const stuBookMap = new Map(stuScores.map(sc => [normSubj(sc.subject), sc]));
        const rowMap: Record<string, number | null> = {};
        books.forEach(book => {
          const bookScore = stuBookMap.get(normSubj(book));
          rowMap[book] = bookScore ? bookScore.marksObtained : null;
        });
        bookMarksMatrix[stu.id] = rowMap;
      });

      const broadsheetMetrics = calculateMasterBroadsheetMetrics({
        students: cohortStudents,
        books,
        bookMarksMatrix,
        perBookMaxMarks: singleBookMax,
        perBookPassingMarks: singleBookPass,
        gradingPreset,
        customBoundaries,
      });

      return {
        cohortStudents,
        books,
        isMultiBook,
        totalMax,
        totalPass,
        gradedSubjectsCount,
        metrics: broadsheetMetrics,
      };
    }

    const entries: ExamRosterEntryInput[] = cohortStudents.map(stu => {
      const stuScores = scoresByStudent.get(stu.id) || [];
      if (stuScores.length === 0) {
        return {
          studentId: stu.id,
          studentName: stu.fullName,
          rollId: stu.rollId,
          className: normalizeClassBase(exam.className),
          section: exam.section || normalizeSecCode(stu.section),
          attendance: 'P',
          marks: null,
          remarks: '',
        };
      }

      const sc = stuScores[0];
      return {
        studentId: stu.id,
        studentName: stu.fullName,
        rollId: stu.rollId,
        className: normalizeClassBase(exam.className),
        section: exam.section || normalizeSecCode(stu.section),
        attendance: sc.attendance || 'P',
        marks: sc.marksObtained,
        remarks: sc.remarks || '',
      };
    });

    const metrics = calculateExamRosterMetrics(
      entries,
      totalMax,
      totalPass,
      gradingPreset,
      customBoundaries
    );

    return {
      cohortStudents,
      books,
      isMultiBook,
      totalMax,
      totalPass,
      gradedSubjectsCount,
      metrics,
    };
  };

  // Filtered list of authorized exams for the Exam List View
  const visibleExams = useMemo(() => {
    return exams.filter(exam => {
      if (!isExamAuthorizedForUser(exam)) return false;

      // Cohort filter
      if (selectedCohortFilter !== 'ALL') {
        const examClassBase = normalizeClassBase(exam.className);
        const examSec = exam.section
          ? normalizeSecCode(exam.section)
          : exam.className.match(/sec(?:tion)?\s+([a-z0-9]+)/i)?.[1]?.toUpperCase() || 'A';
        const examCohortLabel = `${examClassBase} - Sec ${examSec}`;
        if (examCohortLabel.toLowerCase() !== selectedCohortFilter.toLowerCase()) {
          return false;
        }
      }

      // Term filter
      if (selectedTermFilter !== 'ALL') {
        if ((exam.academicPeriod || '').toLowerCase() !== selectedTermFilter.toLowerCase()) {
          return false;
        }
      }

      // Subject Dropdown Filter ("All Subjects", "Full-Term Bundle", or specific subject)
      if (selectedSubjectFilter !== 'ALL') {
        const books = getExamBooksList(exam).map(b => b.toLowerCase());
        const compactBooks = getExamBooksList(exam).map(b =>
          formatCompactSubjectLabel(b).toLowerCase()
        );
        const filterLower = selectedSubjectFilter.toLowerCase();
        const filterCompact = formatCompactSubjectLabel(selectedSubjectFilter).toLowerCase();
        const isMultiBookExam =
          books.length > 1 ||
          exam.examScope === 'class_bundle' ||
          exam.examScope === 'bulk_all_classes';

        if (
          filterLower === 'full_term_bundle' ||
          filterLower === 'all_subjects' ||
          filterLower === 'all subjects'
        ) {
          if (!isMultiBookExam && exam.streamGroup !== 'all') return false;
        } else if (filterLower === 'biology_all_subjects' || filterLower === 'biology all subjects') {
          if (exam.streamGroup !== 'biology' && !books.includes('biology')) return false;
        } else if (
          filterLower === 'computer_all_subjects' ||
          filterLower === 'computer all subjects'
        ) {
          if (exam.streamGroup !== 'computer' && !books.includes('computer science')) return false;
        } else {
          const matchesSubject =
            exam.subject.toLowerCase() === filterLower ||
            formatCompactSubjectLabel(exam.subject).toLowerCase() === filterCompact ||
            books.includes(filterLower) ||
            compactBooks.includes(filterCompact);
          if (!matchesSubject) return false;
        }
      }

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const inName = exam.name.toLowerCase().includes(q);
        const inSubj = exam.subject.toLowerCase().includes(q);
        const inClass = exam.className.toLowerCase().includes(q);
        if (!inName && !inSubj && !inClass) return false;
      }

      return true;
    });
  }, [
    exams,
    hasAnyAuthority,
    effectiveIsAdmin,
    authorizedCohorts,
    selectedCohortFilter,
    selectedTermFilter,
    selectedSubjectFilter,
    searchQuery,
    classes,
  ]);

  // Pagination for Scheduled Examinations List & Student Marks Tables (25 rows/page)
  const EXAM_LIST_PAGE_SIZE = 25;
  const ROSTER_PAGE_SIZE = 25;
  const [examListPage, setExamListPage] = useState(1);
  const [rosterPage, setRosterPage] = useState(1);

  useEffect(() => {
    setExamListPage(1);
  }, [selectedCohortFilter, selectedTermFilter, selectedSubjectFilter, searchQuery, currentInstitution?.id]);

  const totalExamListPages = Math.max(1, Math.ceil(visibleExams.length / EXAM_LIST_PAGE_SIZE));
  const safeExamListPage = Math.min(examListPage, totalExamListPages);
  const paginatedVisibleExams = useMemo(() => {
    const startIdx = (safeExamListPage - 1) * EXAM_LIST_PAGE_SIZE;
    return visibleExams.slice(startIdx, startIdx + EXAM_LIST_PAGE_SIZE);
  }, [visibleExams, safeExamListPage]);

  // Currently selected exam for the Detail View
  const selectedExam = useMemo(() => {
    if (!selectedExamId) return null;
    const found = exams.find(e => e.id === selectedExamId);
    if (!found || !isExamAuthorizedForUser(found)) return null;
    return found;
  }, [exams, selectedExamId, hasAnyAuthority, effectiveIsAdmin, authorizedCohorts]);

  const selectedExamBooks = useMemo(() => {
    if (!selectedExam) return [];
    return getExamBooksList(selectedExam);
  }, [selectedExam, classes]);

  const isSelectedExamMultiBook = useMemo(() => {
    if (!selectedExam) return false;
    return (
      selectedExamBooks.length > 1 ||
      selectedExam.examScope === 'class_bundle' ||
      selectedExam.examScope === 'bulk_all_classes'
    );
  }, [selectedExam, selectedExamBooks]);

  // When opening an exam in Detail View, default to MASTER_BROADSHEET for multi-book exams, or the single subject
  useEffect(() => {
    if (!selectedExam) return;
    const books = getExamBooksList(selectedExam);
    if (
      books.length > 1 ||
      selectedExam.examScope === 'class_bundle' ||
      selectedExam.examScope === 'bulk_all_classes'
    ) {
      setActiveBookTab('MASTER_BROADSHEET');
    } else {
      setActiveBookTab(books[0] || selectedExam.subject);
    }
  }, [selectedExam?.id]);

  // Enrolled students for the selected exam's specific Class & Section
  const selectedExamStudents = useMemo(() => {
    if (!selectedExam) return [];
    return getEnrolledStudentsForExam(selectedExam);
  }, [selectedExam, students]);

  // Editable Multi-Column Matrix State for Master Broadsheet (`bookMarksMatrix[studentId][book] = number | null`)
  const [broadsheetMatrix, setBroadsheetMatrix] = useState<
    Record<string, Record<string, number | null>>
  >({});
  const [isBroadsheetDirty, setIsBroadsheetDirty] = useState(false);

  // Editable Single-Book Roster State for single-subject tab (`rosterEntries`)
  const [rosterEntries, setRosterEntries] = useState<ExamRosterEntryInput[]>([]);
  const [isRosterDirty, setIsRosterDirty] = useState(false);

  // In-app Unsaved Marks Confirmation Guard (never uses window.confirm)
  const [pendingNavigationAction, setPendingNavigationAction] = useState<(() => void) | null>(null);
  const hasUnsavedMarks = isBroadsheetDirty || isRosterDirty;
  const requestSafeNavigation = (action: () => void) => {
    if (hasUnsavedMarks) {
      setPendingNavigationAction(() => action);
      return;
    }
    action();
  };

  const handleSelectBookTab = (nextTab: string) => {
    if (nextTab === activeBookTab) return;
    requestSafeNavigation(() => setActiveBookTab(nextTab));
  };

  const findStoredScoreForStudentBook = (exam: Exam, studentId: string, subjectName?: string) => {
    const targetSubj = (subjectName || exam.subject || '').trim().toLowerCase();
    return examScores.find(sc => {
      if (sc.examId !== exam.id || sc.studentId !== studentId) return false;
      const scSubj = (sc.subject || exam.subject || '').trim().toLowerCase();
      return !targetSubj || scSubj === targetSubj;
    });
  };

  const handleConfirmDeleteExam = () => {
    if (!examToDelete) return;
    const target = examToDelete;
    const res = deleteExam(target.id);
    if (res.success) {
      if (selectedExamId === target.id) {
        setSelectedExamId(null);
        setIsBroadsheetDirty(false);
        setIsRosterDirty(false);
      }
      setExamToDelete(null);
    }
  };

  const handleConfirmDeleteScore = () => {
    if (!scoreDeleteTarget) return;
    const target = scoreDeleteTarget;
    target.scoreIds.forEach(scoreId => {
      deleteExamScore(scoreId);
    });
    if (target.singleSubjectKey) {
      setRosterEntries(prev =>
        prev.map(entry =>
          entry.studentId === target.studentId
            ? { ...entry, marks: null, remarks: '' }
            : entry
        )
      );
      setBroadsheetMatrix(prev => {
        const studentRow = prev[target.studentId];
        if (!studentRow) return prev;
        return {
          ...prev,
          [target.studentId]: {
            ...studentRow,
            [target.singleSubjectKey!]: null,
          },
        };
      });
    } else {
      setBroadsheetMatrix(prev => {
        const studentRow = prev[target.studentId];
        if (!studentRow) return prev;
        const clearedRow: Record<string, number | null> = {};
        Object.keys(studentRow).forEach(k => {
          clearedRow[k] = null;
        });
        return {
          ...prev,
          [target.studentId]: clearedRow,
        };
      });
    }
    setScoreDeleteTarget(null);
  };

  // Reset dirty flags and roster pagination when switching exams or tabs
  useEffect(() => {
    setIsBroadsheetDirty(false);
    setIsRosterDirty(false);
    setRosterPage(1);
  }, [selectedExam?.id, activeBookTab]);

  // Sync Broadsheet Matrix whenever selectedExam or examScores changes (unless user has unsaved edits)
  useEffect(() => {
    if (!selectedExam) {
      setBroadsheetMatrix(prev => (Object.keys(prev).length === 0 ? prev : {}));
      return;
    }
    if (isBroadsheetDirty) return;
    const normSubj = (v?: string) => (v || '').trim().toLowerCase();
    const scoreMap = new Map<string, number>();
    examScores.forEach(sc => {
      if (sc.examId === selectedExam.id) {
        scoreMap.set(`${sc.studentId}::${normSubj(sc.subject || selectedExam.subject)}`, sc.marksObtained);
      }
    });

    const nextMatrix: Record<string, Record<string, number | null>> = {};
    selectedExamStudents.forEach(stu => {
      nextMatrix[stu.id] = {};
      selectedExamBooks.forEach(book => {
        const val = scoreMap.get(`${stu.id}::${normSubj(book)}`);
        nextMatrix[stu.id][book] = val !== undefined ? val : null;
      });
    });

    setBroadsheetMatrix(prev => {
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(nextMatrix);
      if (prevKeys.length === nextKeys.length) {
        let identical = true;
        for (const stuId of nextKeys) {
          const prevRow = prev[stuId];
          const nextRow = nextMatrix[stuId];
          if (!prevRow) {
            identical = false;
            break;
          }
          const prevBooks = Object.keys(prevRow);
          const nextBooks = Object.keys(nextRow);
          if (prevBooks.length !== nextBooks.length) {
            identical = false;
            break;
          }
          for (const book of nextBooks) {
            if (prevRow[book] !== nextRow[book]) {
              identical = false;
              break;
            }
          }
          if (!identical) break;
        }
        if (identical) return prev;
      }
      return nextMatrix;
    });
  }, [selectedExam, selectedExamStudents, selectedExamBooks, examScores, isBroadsheetDirty]);

  // Sync Single-Book Roster whenever activeBookTab or examScores changes (unless user has unsaved edits)
  useEffect(() => {
    if (!selectedExam || activeBookTab === 'MASTER_BROADSHEET') {
      setRosterEntries(prev => (prev.length === 0 ? prev : []));
      return;
    }
    if (isRosterDirty) return;

    const targetBook = activeBookTab || selectedExam.subject;
    const normSubj = (v?: string) => (v || '').trim().toLowerCase();
    const scoreByStudent = new Map<string, typeof examScores[number]>();
    examScores.forEach(sc => {
      if (
        sc.examId === selectedExam.id &&
        normSubj(sc.subject || selectedExam.subject) === normSubj(targetBook)
      ) {
        scoreByStudent.set(sc.studentId, sc);
      }
    });

    const nextEntries: ExamRosterEntryInput[] = selectedExamStudents.map(stu => {
      const existingScore = scoreByStudent.get(stu.id);

      return {
        studentId: stu.id,
        studentName: stu.fullName,
        rollId: stu.rollId,
        className: normalizeClassBase(selectedExam.className),
        section: selectedExam.section || normalizeSecCode(stu.section),
        attendance: existingScore?.attendance || 'P',
        marks: existingScore ? existingScore.marksObtained : null,
        remarks: existingScore?.remarks || '',
      };
    });

    setRosterEntries(prev => {
      if (prev.length === nextEntries.length) {
        let identical = true;
        for (let i = 0; i < nextEntries.length; i++) {
          const a = prev[i];
          const b = nextEntries[i];
          if (
            a.studentId !== b.studentId ||
            a.studentName !== b.studentName ||
            a.rollId !== b.rollId ||
            a.className !== b.className ||
            a.section !== b.section ||
            a.attendance !== b.attendance ||
            a.marks !== b.marks ||
            a.remarks !== b.remarks
          ) {
            identical = false;
            break;
          }
        }
        if (identical) return prev;
      }
      return nextEntries;
    });
  }, [selectedExam, activeBookTab, selectedExamStudents, examScores, isRosterDirty]);

  // Pre-indexed Map for O(1) student lookup in broadsheet rows
  const selectedExamStudentsById = useMemo(
    () => new Map(selectedExamStudents.map(s => [s.id, s])),
    [selectedExamStudents]
  );

  // Master Broadsheet computed metrics (live as user types in any subject cell!)
  const masterBroadsheetData = useMemo(() => {
    if (!selectedExam) return null;
    return calculateMasterBroadsheetMetrics({
      students: selectedExamStudents,
      books: selectedExamBooks,
      bookMarksMatrix: broadsheetMatrix,
      perBookMaxMarks: selectedExam.maxMarks,
      perBookPassingMarks: selectedExam.passingMarks,
      gradingPreset,
      customBoundaries,
    });
  }, [
    selectedExam,
    selectedExamStudents,
    selectedExamBooks,
    broadsheetMatrix,
    gradingPreset,
    customBoundaries,
  ]);

  // Single-subject computed metrics
  const singleBookMetrics = useMemo(() => {
    if (!selectedExam || activeBookTab === 'MASTER_BROADSHEET') return null;
    return calculateExamRosterMetrics(
      rosterEntries,
      selectedExam.maxMarks,
      selectedExam.passingMarks,
      gradingPreset,
      customBoundaries
    );
  }, [selectedExam, activeBookTab, rosterEntries, gradingPreset, customBoundaries]);

  const activeKpis =
    activeBookTab === 'MASTER_BROADSHEET'
      ? masterBroadsheetData?.kpis
      : singleBookMetrics?.kpis;

  // Handlers for editing Master Broadsheet Matrix cells
  const handleBroadsheetCellChange = (studentId: string, book: string, rawVal: string) => {
    if (!hasAnyAuthority || !selectedExam) return;
    setIsBroadsheetDirty(true);
    setBroadsheetMatrix(prev => {
      const stuMap = { ...(prev[studentId] || {}) };
      if (rawVal.trim() === '') {
        stuMap[book] = null;
      } else {
        const parsed = Number(rawVal);
        if (!Number.isNaN(parsed)) {
          stuMap[book] = Math.max(0, Math.min(selectedExam.maxMarks, parsed));
        }
      }
      return { ...prev, [studentId]: stuMap };
    });
  };

  // Handlers for editing Single-Subject Roster cells
  const handleToggleAttendance = (studentId: string, nextStatus: 'P' | 'A') => {
    if (!hasAnyAuthority) return;
    setIsRosterDirty(true);
    setRosterEntries(prev =>
      prev.map(entry => {
        if (entry.studentId !== studentId) return entry;
        return {
          ...entry,
          attendance: nextStatus,
          marks: nextStatus === 'A' ? 0 : entry.marks,
          remarks:
            nextStatus === 'A'
              ? 'Absent from examination'
              : entry.remarks === 'Absent from examination'
                ? ''
                : entry.remarks,
        };
      })
    );
  };

  const handleMarksChange = (studentId: string, rawVal: string) => {
    if (!hasAnyAuthority || !selectedExam) return;
    setIsRosterDirty(true);
    setRosterEntries(prev =>
      prev.map(entry => {
        if (entry.studentId !== studentId) return entry;
        if (rawVal.trim() === '') {
          return { ...entry, marks: null };
        }
        const parsed = Number(rawVal);
        if (Number.isNaN(parsed)) return entry;
        const clamped = Math.max(0, Math.min(selectedExam.maxMarks, parsed));
        return {
          ...entry,
          attendance: 'P',
          marks: clamped,
        };
      })
    );
  };

  const handleRemarksChange = (studentId: string, remarksText: string) => {
    if (!hasAnyAuthority) return;
    setIsRosterDirty(true);
    setRosterEntries(prev =>
      prev.map(entry => (entry.studentId === studentId ? { ...entry, remarks: remarksText } : entry))
    );
  };

  // Save Marks Sheet (works for both Master Broadsheet matrix AND single-subject roster!)
  const handleSaveMarksSheet = () => {
    if (!selectedExam || !hasAnyAuthority) return;

    if (activeBookTab === 'MASTER_BROADSHEET') {
      const normSubj = (v?: string) => (v || '').trim().toLowerCase();
      const existingCellMap = new Map<string, typeof examScores[number]>();
      examScores.forEach(sc => {
        if (sc.examId === selectedExam.id) {
          existingCellMap.set(`${sc.studentId}::${normSubj(sc.subject || selectedExam.subject)}`, sc);
        }
      });

      const payload: {
        studentId: string;
        marks: number;
        remarks?: string;
        subject?: string;
        attendance?: 'P' | 'A';
      }[] = [];

      selectedExamStudents.forEach(stu => {
        const stuRow = broadsheetMatrix[stu.id] || {};
        selectedExamBooks.forEach(book => {
          const val = stuRow[book];
          if (val !== null && val !== undefined && !Number.isNaN(Number(val))) {
            const numericMarks = Number(val);
            const existingCell = existingCellMap.get(`${stu.id}::${normSubj(book)}`);
            // Typing positive marks for a previously Absent student automatically marks them Present ('P')
            const resolvedAttendance: 'P' | 'A' =
              numericMarks > 0 ? 'P' : (existingCell?.attendance ?? 'P');
            const resolvedRemarks =
              resolvedAttendance === 'P' && existingCell?.remarks === 'Absent from examination'
                ? ''
                : (existingCell?.remarks ?? '');
            payload.push({
              studentId: stu.id,
              marks: numericMarks,
              subject: book,
              attendance: resolvedAttendance,
              remarks: resolvedRemarks,
            });
          }
        });
      });

      const res = recordExamMarks(selectedExam.id, payload);
      if (res.success) {
        setIsBroadsheetDirty(false);
        setActionBanner({
          type: 'success',
          message: `Saved Master Broadsheet (${payload.length} subject score entries across ${selectedExamBooks.length} books) for ${selectedExam.name}.`,
        });
      } else {
        setActionBanner({
          type: 'error',
          message: res.message,
        });
      }
      setTimeout(() => setActionBanner(null), 4000);
      return;
    }

    const targetBook = activeBookTab || selectedExam.subject;
    const gradedEntries = rosterEntries.filter(
      e =>
        e.attendance === 'A' ||
        (e.marks !== null && e.marks !== undefined && !Number.isNaN(Number(e.marks)))
    );

    const payload = gradedEntries.map(e => {
      const numericMarks = e.marks !== null && e.marks !== undefined ? Number(e.marks) : 0;
      const resolvedAttendance: 'P' | 'A' = numericMarks > 0 ? 'P' : e.attendance;
      return {
        studentId: e.studentId,
        marks: resolvedAttendance === 'A' ? 0 : numericMarks,
        remarks:
          resolvedAttendance === 'P' && e.remarks === 'Absent from examination'
            ? ''
            : e.remarks,
        subject: targetBook,
        attendance: resolvedAttendance,
      };
    });

    const res = recordExamMarks(selectedExam.id, payload, targetBook);
    if (res.success) {
      setIsRosterDirty(false);
      setActionBanner({
        type: 'success',
        message: `Saved ${payload.length} student result(s) for ${selectedExam.name} (${formatCompactSubjectLabel(targetBook)}).`,
      });
    } else {
      setActionBanner({
        type: 'error',
        message: res.message,
      });
    }
    setTimeout(() => setActionBanner(null), 4000);
  };

  const handlePrintBlankSheet = () => {
    window.print();
  };

  const handleWhatsAppParents = () => {
    if (!selectedExam || !activeKpis) return;
    const text = encodeURIComponent(
      `*${currentInstitution?.name || 'Campus'} • Official Assessment Update*\n` +
        `Assessment: ${selectedExam.name} (${
          activeBookTab === 'MASTER_BROADSHEET'
            ? `All ${selectedExamBooks.length} Stream Books`
            : formatCompactSubjectLabel(activeBookTab)
        })\n` +
        `Class & Section: ${normalizeClassBase(selectedExam.className)} - Sec ${selectedExam.section || 'A'}\n` +
        `Grading Progress: ${activeKpis.progressLabel}\n` +
        `Class Average: ${activeKpis.classAverageFormatted}\n` +
        `Top Scorer: ${
          activeKpis.topScorer
            ? `${activeKpis.topScorer.studentName} (${activeKpis.topScorer.rollId}) • ${activeKpis.topScorer.summaryText}`
            : 'No result announced yet'
        }`
    );
    const link = document.createElement('a');
    link.href = `https://wa.me/?text=${text}`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // 3-Mode Schedule Examination Submit Handler
  const handleCreateExam = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasAnyAuthority || !examName.trim()) return;

    const resolvedMaxMarks = Number(examMaxMarks) > 0 ? Number(examMaxMarks) : 50;
    const rawPassingStr = String(examPassingMarks ?? '').trim();
    const parsedPassing = rawPassingStr === '' ? NaN : Number(rawPassingStr);
    const resolvedPassingMarks =
      Number.isFinite(parsedPassing) && parsedPassing >= 0
        ? Math.min(resolvedMaxMarks, parsedPassing)
        : Math.round(resolvedMaxMarks * 0.4);

    // Mode C: All Classes Bulk Examination — Admin Only
    if (examScopeMode === 'bulk_all_classes' && effectiveIsAdmin) {
      const bulkPayload = baseAuthority.allCohorts.map(cohort => ({
        institutionId: currentInstitution?.id || '',
        name: examName.trim(),
        type: examType,
        academicPeriod: examTerm,
        classId: cohort.classId,
        className: cohort.className,
        section: cohort.section,
        subject: `All Subjects (${cohort.subjects.length} Books)`,
        subjects: [...cohort.subjects],
        examScope: 'bulk_all_classes' as const,
        curriculumStream: cohort.curriculumStream,
        streamGroup:
          cohort.curriculumStream === 'matric_biology'
            ? ('biology' as const)
            : cohort.curriculumStream === 'matric_computer'
              ? ('computer' as const)
              : ('all' as const),
        maxMarks: resolvedMaxMarks,
        passingMarks: resolvedPassingMarks,
        examDate,
      }));

      createBulkExams(bulkPayload);
      setCreateExamModalOpen(false);
      setExamName('');
      setActionBanner({
        type: 'success',
        message: `Scheduled "${examName.trim()}" across all ${bulkPayload.length} active class section(s), mapped to each section's Curriculum Stream and Class In-Charge.`,
      });
      setTimeout(() => setActionBanner(null), 4500);
      return;
    }

    if (!modalSelectedCohort) return;

    // Mode B: Class All-Subjects Exam (automatically loads all stream books for the selected section)
    if (examScopeMode === 'class_bundle') {
      const sectionBooks = modalSectionStreamMeta.books;
      createExam({
        institutionId: currentInstitution?.id || '',
        name: examName.trim(),
        type: examType,
        academicPeriod: examTerm,
        classId: modalSelectedCohort.classId,
        className: modalSelectedCohort.className,
        section: modalSelectedCohort.section,
        subject: `All Subjects (${sectionBooks.length} Books)`,
        subjects: [...sectionBooks],
        examScope: 'class_bundle',
        curriculumStream: modalSectionStreamMeta.stream,
        streamGroup:
          modalSectionStreamMeta.stream === 'matric_biology'
            ? 'biology'
            : modalSectionStreamMeta.stream === 'matric_computer'
              ? 'computer'
              : 'all',
        maxMarks: resolvedMaxMarks,
        passingMarks: resolvedPassingMarks,
        examDate,
      });

      setCreateExamModalOpen(false);
      setExamName('');
      setActionBanner({
        type: 'success',
        message: `Scheduled Class All-Subjects Exam "${examName.trim()}" (${sectionBooks.length} Stream Books) for ${modalSelectedCohort.cohortLabel}.`,
      });
      setTimeout(() => setActionBanner(null), 4000);
      return;
    }

    // Mode A: Single Subject Test
    const cleanBook =
      (examSubjectSelection || '').trim() || modalSectionStreamMeta.books[0] || 'Mathematics';

    createExam({
      institutionId: currentInstitution?.id || '',
      name: examName.trim(),
      type: examType,
      academicPeriod: examTerm,
      classId: modalSelectedCohort.classId,
      className: modalSelectedCohort.className,
      section: modalSelectedCohort.section,
      subject: cleanBook,
      subjects: [cleanBook],
      examScope: 'single',
      curriculumStream: modalSectionStreamMeta.stream,
      streamGroup: 'single',
      maxMarks: resolvedMaxMarks,
      passingMarks: resolvedPassingMarks,
      examDate,
    });

    setCreateExamModalOpen(false);
    setExamName('');
    setActionBanner({
      type: 'success',
      message: `Scheduled Single-Subject Test "${examName.trim()}" (${formatCompactSubjectLabel(cleanBook)}) for ${modalSelectedCohort.cohortLabel}.`,
    });
    setTimeout(() => setActionBanner(null), 4000);
  };

  const passingThresholdHelper = useMemo(
    () => calculatePassingThresholdBadge(examMaxMarks, examPassingMarks),
    [examMaxMarks, examPassingMarks]
  );

  // Official Report Card Modal Data for a student clicked from the Master Broadsheet
  const reportCardModalData = useMemo(() => {
    if (!reportCardStudent) return null;
    const studentScores = examScores.filter(sc => sc.studentId === reportCardStudent.id);
    const enrolledSubjects = getStudentEnrolledSubjects(
      reportCardStudent,
      classes,
      exams,
      studentScores
    );
    const summary = buildTranscriptAcademicSummary(
      studentScores,
      exams,
      gradingPreset,
      enrolledSubjects,
      customBoundaries
    );
    const attStats = calculateAttendanceStats(attendance, reportCardStudent.id);
    return {
      student: reportCardStudent,
      studentScores,
      enrolledSubjects,
      summary,
      attendancePercentage: attStats.percentage,
      serialNumber: formatTranscriptSerialNumber(reportCardStudent.rollId),
      crestInitials: getInstitutionCrestInitials(currentInstitution?.name),
      teacherSignature: formatClassTeacherSignatureTitle(reportCardStudent.classTeacherName),
    };
  }, [reportCardStudent, examScores, attendance, classes, exams, gradingPreset, customBoundaries, currentInstitution?.name]);

  const activeMarksheetTemplate = useMemo(() => {
    if (selectedMarksheetTemplateId === 'standard') return null;
    return availableMarksheetTemplates.find(t => t.id === selectedMarksheetTemplateId) || null;
  }, [selectedMarksheetTemplateId, availableMarksheetTemplates]);

  const marksheetTemplateCtx = useMemo<TemplateRenderDataContext | null>(() => {
    if (!reportCardModalData) return null;
    return {
      institution: currentInstitution,
      student: reportCardModalData.student,
      exams,
      examScores: reportCardModalData.studentScores,
      enrolledSubjects: reportCardModalData.enrolledSubjects,
      gradingPreset,
      customBoundaries,
    };
  }, [reportCardModalData, currentInstitution, exams, gradingPreset, customBoundaries]);

  const isStudentOrParentRole =
    currentRole === 'student' ||
    currentRole === 'parent' ||
    userProfile?.role === 'student' ||
    userProfile?.role === 'parent';

  const studentPortalTarget = useMemo(() => {
    if (!isStudentOrParentRole) return null;
    return resolveLoggedInStudent(students, userProfile);
  }, [isStudentOrParentRole, students, userProfile]);

  const studentConsolidatedResults = useMemo(() => {
    if (!studentPortalTarget) return [];
    return buildStudentConsolidatedExamResults({
      studentId: studentPortalTarget.id,
      studentClassName: studentPortalTarget.className,
      studentSection: studentPortalTarget.section,
      exams,
      examScores,
      classes,
      gradingPreset,
      customBoundaries,
    });
  }, [studentPortalTarget, exams, examScores, classes, gradingPreset, customBoundaries]);

  const [selectedStudentResultPopup, setSelectedStudentResultPopup] =
    useState<StudentConsolidatedExamResult | null>(null);

  // Close active modals on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (pendingNavigationAction) setPendingNavigationAction(null);
      else if (selectedStudentResultPopup) setSelectedStudentResultPopup(null);
      else if (reportCardStudent) setReportCardStudent(null);
      else if (createExamModalOpen) setCreateExamModalOpen(false);
      else if (gradingRulesPanelOpen) setGradingRulesPanelOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    pendingNavigationAction,
    selectedStudentResultPopup,
    reportCardStudent,
    createExamModalOpen,
    gradingRulesPanelOpen,
  ]);

  if (isStudentOrParentRole) {
    if (!studentPortalTarget) {
      return (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-3">
          <ShieldAlert className="w-10 h-10 text-amber-500 mx-auto" />
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">
            No Student Record Linked
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Your account is not yet linked to an enrolled student profile in this campus. Please contact the school registrar to link your Student Roll ID.
          </p>
        </div>
      );
    }

    const cleanStuName = formatStudentDisplayName(
      studentPortalTarget.fullName || userProfile?.displayName || 'Student'
    );

    return (
      <div className="space-y-6 pb-10 text-slate-900 dark:text-slate-100">
        {/* Student Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              My Examination Results &amp; Report Cards
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Academic performance and official report card for{' '}
              <strong className="capitalize text-slate-800 dark:text-slate-200">
                {cleanStuName}
              </strong>{' '}
              ({studentPortalTarget.rollId} • {normalizeClassBase(studentPortalTarget.className)}{' '}
              - Sec {normalizeSecCode(studentPortalTarget.section)}).
            </p>
          </div>

          <button
            type="button"
            onClick={() => setReportCardStudent(studentPortalTarget)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-all cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-4 h-4" />
            <span>Print Official Report Card</span>
          </button>
        </div>

        {/* My Examination Results List */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden">
          <div className="px-5 py-3.5 bg-slate-50/80 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                My Examination Results ({studentConsolidatedResults.length})
              </h2>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400 hidden sm:inline">
              Click any examination row to view full subject-wise marks &amp; remarks
            </span>
          </div>

          {studentConsolidatedResults.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                No Examination Results Announced Yet
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Your completed examinations and test results will appear here once graded by your
                class faculty.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {studentConsolidatedResults.map(res => (
                <div
                  key={res.examId}
                  onClick={() => setSelectedStudentResultPopup(res)}
                  className="px-5 py-4 hover:bg-slate-50/80 dark:hover:bg-slate-800/60 transition-colors cursor-pointer group flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors capitalize">
                        {res.displayTitle}
                      </span>
                      <span className="px-2 py-0.5 rounded-md text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                        {normalizeClassBase(res.className)} - Sec {normalizeSecCode(res.section)}
                      </span>
                      {res.isBundle ? (
                        <span className="px-2.5 py-0.5 rounded-md text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 whitespace-nowrap">
                          📚 Full Term ({res.booksCount} Books • {res.maxTotal} pts)
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-md text-xs font-semibold bg-sky-50 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800/70 whitespace-nowrap">
                          📘 {res.subjectBreakdown[0]?.compactSubject || 'Single Subject'} ({res.maxTotal} pts)
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70">
                        {res.examType}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>{res.formattedDate}</span>
                      <span>•</span>
                      <span>{res.academicPeriod}</span>
                      <span>•</span>
                      <span>{res.subtitleText}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="inline-flex items-center divide-x divide-slate-200 dark:divide-slate-700 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg text-xs overflow-hidden">
                      <span className="px-2.5 py-1.5 font-mono font-bold text-indigo-950 dark:text-indigo-200 whitespace-nowrap">
                        {res.grandTotal}{' '}
                        <span className="text-slate-400 font-normal">/ {res.maxTotal}</span>
                      </span>
                      <span className="px-2.5 py-1.5 font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        Grade: {res.overallGrade} ({res.percentage.toFixed(1)}%)
                      </span>
                    </div>

                    <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-indigo-600 dark:text-indigo-400 group-hover:bg-indigo-600 group-hover:text-white group-hover:border-indigo-600 transition-all shadow-2xs whitespace-nowrap">
                      <span>View Details</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Result Details Popup Modal for Student */}
        {selectedStudentResultPopup && studentPortalTarget && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Examination Result Details"
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
            onClick={() => setSelectedStudentResultPopup(null)}
          >
            <div
              className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-2xl overflow-hidden my-auto"
              onClick={e => e.stopPropagation()}
            >
              <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-slate-900 dark:text-white capitalize">
                      {selectedStudentResultPopup.displayTitle}
                    </h3>
                    <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70">
                      {selectedStudentResultPopup.isBundle
                        ? `📚 ${selectedStudentResultPopup.booksCount} Books Bundle`
                        : '📘 Single Subject'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Student:{' '}
                    <strong className="capitalize text-slate-800 dark:text-slate-200">
                      {cleanStuName}
                    </strong>{' '}
                    ({studentPortalTarget.rollId}) • {selectedStudentResultPopup.formattedDate}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedStudentResultPopup(null)}
                  aria-label="Close modal"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-6 space-y-5 text-xs">
                {selectedStudentResultPopup.isBundle ? (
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
                        {selectedStudentResultPopup.subjectBreakdown.map(sub => (
                          <tr
                            key={sub.subject}
                            className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50"
                          >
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

                    <div className="bg-indigo-50/70 dark:bg-indigo-950/40 border-t border-indigo-100 dark:border-indigo-800/60 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <Trophy className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        <span className="font-bold text-indigo-950 dark:text-indigo-200">
                          Grand Total ({selectedStudentResultPopup.booksCount} Subjects)
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-sm font-extrabold font-mono text-indigo-950 dark:text-indigo-200">
                          {selectedStudentResultPopup.grandTotal}{' '}
                          <span className="text-slate-500 text-xs font-semibold">
                            / {selectedStudentResultPopup.maxTotal}
                          </span>
                        </span>
                        <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/60">
                          Overall Grade: {selectedStudentResultPopup.overallGrade} (
                          {selectedStudentResultPopup.percentage.toFixed(1)}%)
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                      <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Subject &amp; Topic
                        </span>
                        <strong className="text-sm font-bold text-slate-900 dark:text-white block mt-1">
                          {selectedStudentResultPopup.subjectBreakdown[0]?.compactSubject}
                        </strong>
                        <span className="text-[11px] text-slate-500 block mt-0.5 capitalize">
                          {selectedStudentResultPopup.displayTitle}
                        </span>
                      </div>

                      <div className="p-4 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-800/60">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-300 block">
                          Score Obtained
                        </span>
                        <strong className="text-lg font-black font-mono text-indigo-950 dark:text-indigo-200 block mt-1">
                          {selectedStudentResultPopup.grandTotal} / {selectedStudentResultPopup.maxTotal}
                        </strong>
                        <span className="text-[11px] font-mono text-slate-500 block mt-0.5">
                          Passing: {selectedStudentResultPopup.passingTotal} pts
                        </span>
                      </div>

                      <div className="p-4 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/60">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 block">
                          Computed Grade
                        </span>
                        <strong className="text-lg font-black text-emerald-700 dark:text-emerald-300 block mt-1">
                          Grade {selectedStudentResultPopup.overallGrade} (
                          {selectedStudentResultPopup.percentage.toFixed(1)}%)
                        </strong>
                        <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 block mt-0.5">
                          {selectedStudentResultPopup.isPass ? 'Passed' : 'Requires Retest'}
                        </span>
                      </div>
                    </div>

                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        Teacher / Faculty Remarks
                      </span>
                      <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        {selectedStudentResultPopup.remarks}
                      </p>
                    </div>
                  </>
                )}

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400">
                    {currentInstitution.name} • Academic Examination Record
                  </span>
                  <div className="flex items-center gap-2">
                    {selectedStudentResultPopup.isBundle && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedStudentResultPopup(null);
                          setReportCardStudent(studentPortalTarget);
                        }}
                        className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold flex items-center gap-1.5 cursor-pointer shadow-2xs transition-colors"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Print Official Report Card</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedStudentResultPopup(null)}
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

        {/* Official Transcript & Report Card Modal */}
        {reportCardModalData && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Official Transcript & Report Card"
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
            onClick={() => setReportCardStudent(null)}
          >
            <div
              className="bg-slate-100 rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl overflow-hidden my-6"
              onClick={e => e.stopPropagation()}
            >
              <div className="px-6 py-4 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Official Transcript &amp; Report Card
                    </h3>
                    <p className="text-xs text-slate-500 capitalize">
                      Candidate: {formatStudentDisplayName(reportCardModalData.student.fullName)} (
                      {reportCardModalData.student.rollId})
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {availableMarksheetTemplates.length > 0 && (
                    <select
                      aria-label="Select report card template layout"
                      value={activeMarksheetTemplate ? activeMarksheetTemplate.id : 'standard'}
                      onChange={e => {
                        const nextId = e.target.value;
                        setSelectedMarksheetTemplateId(nextId);
                        const chosen = availableMarksheetTemplates.find(t => t.id === nextId);
                        addToast({
                          type: 'info',
                          title: chosen ? 'Custom Template Applied' : 'Standard Layout Restored',
                          message: chosen
                            ? `Converted report card preview & downloads to "${chosen.name}".`
                            : 'Switched back to the default report card layout.',
                        });
                      }}
                      className="px-2.5 py-2 rounded-xl text-xs font-semibold bg-white text-indigo-700 border border-indigo-200 hover:bg-slate-50 cursor-pointer max-w-[215px]"
                    >
                      <option value="standard">Standard Layout</option>
                      {availableMarksheetTemplates.map(tpl => (
                        <option key={tpl.id} value={tpl.id}>
                          Custom: {tpl.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const cleanName = formatStudentDisplayName(reportCardModalData.student.fullName);
                      const fileBase = `ReportCard_${reportCardModalData.student.rollId}_${cleanName.replace(/\s+/g, '_')}`;
                      if (activeMarksheetTemplate && marksheetTemplateCtx) {
                        downloadCustomTemplatePdf(activeMarksheetTemplate, marksheetTemplateCtx, fileBase);
                      } else {
                        downloadReportCardPDF({
                          student: reportCardModalData.student,
                          institutionName: currentInstitution?.name || 'Institution',
                          exams,
                          scores: reportCardModalData.studentScores,
                          attendancePercentage: reportCardModalData.attendancePercentage,
                          gradingPreset,
                          customBoundaries,
                          academicYear: currentInstitution?.activeAcademicYear,
                          activeTerm: currentInstitution?.activeTerm,
                          classTeacherName: reportCardModalData.teacherSignature,
                          enrolledSubjects: reportCardModalData.enrolledSubjects,
                        });
                      }
                      addToast({
                        type: 'success',
                        title: 'PDF Downloaded',
                        message: `Saved ${fileBase}.pdf`,
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 shadow-2xs transition-all cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-slate-500" />
                    <span>Download PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (activeMarksheetTemplate && marksheetTemplateCtx) {
                        printCustomDocumentTemplate(activeMarksheetTemplate, marksheetTemplateCtx);
                      } else {
                        window.print();
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-all cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print Transcript</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setReportCardStudent(null)}
                    className="p-2 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="overflow-y-auto max-h-[80vh]">
                {activeMarksheetTemplate && marksheetTemplateCtx ? (
                  <CustomTemplatePreview
                    template={activeMarksheetTemplate}
                    dataContext={marksheetTemplateCtx}
                    maxWidthPx={740}
                  />
                ) : (
                <div className="p-6">
                <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden max-w-3xl mx-auto">
                  <div className="h-1.5 bg-gradient-to-r from-slate-900 via-indigo-700 to-indigo-500" />
                  <div className="p-6 sm:p-8 space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200">
                      <div className="flex items-center gap-3.5">
                        <div className="w-12 h-12 rounded-xl bg-slate-900 text-white font-black text-base flex items-center justify-center shrink-0">
                          {reportCardModalData.crestInitials}
                        </div>
                        <div>
                          <h2 className="text-lg font-black tracking-tight text-slate-900 uppercase">
                            {currentInstitution?.name || 'ABDULLAH PUBLIC SCHOOL'}
                          </h2>
                          <p className="text-xs text-slate-500">
                            National Curriculum Framework (NCF) • Official Academic Transcript
                          </p>
                        </div>
                      </div>
                      <div className="text-right font-mono text-xs text-slate-500">
                        <div className="font-bold text-slate-800">
                          {reportCardModalData.serialNumber}
                        </div>
                        <div>Session 2026–27</div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Candidate Name
                        </span>
                        <span className="font-bold text-slate-900 capitalize">
                          {formatStudentDisplayName(reportCardModalData.student.fullName)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Roll / Matric ID
                        </span>
                        <span className="font-mono font-bold text-indigo-600">
                          {reportCardModalData.student.rollId}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Class &amp; Cohort
                        </span>
                        <span className="font-bold text-slate-900">
                          {normalizeClassBase(reportCardModalData.student.className)} - Sec{' '}
                          {normalizeSecCode(reportCardModalData.student.section)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Overall Result
                        </span>
                        <span
                          className={`font-bold ${
                            reportCardModalData.summary.overallStatusLabel === 'PASS'
                              ? 'text-emerald-600'
                              : reportCardModalData.summary.overallStatusLabel === 'FAIL'
                                ? 'text-rose-600'
                                : 'text-slate-500'
                          }`}
                        >
                          {reportCardModalData.summary.overallStatusLabel}
                        </span>
                      </div>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                            <th className="py-2.5 px-4">Subject / Book</th>
                            <th className="py-2.5 px-3 text-center">Max Marks</th>
                            <th className="py-2.5 px-3 text-center">Obtained</th>
                            <th className="py-2.5 px-3 text-center">Percentage</th>
                            <th className="py-2.5 px-3 text-center">Grade</th>
                            <th className="py-2.5 px-4 text-right">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {reportCardModalData.summary.rows.map(r => (
                            <tr key={r.id}>
                              <td className="py-2.5 px-4 font-semibold text-slate-900">
                                {formatCompactSubjectLabel(r.subject)}
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono text-slate-600">
                                {r.maxMarks ?? '—'}
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-900">
                                {r.hasResult ? r.marksObtained : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono text-slate-700">
                                {r.hasResult && r.percentage !== null ? `${r.percentage}%` : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-center font-bold text-indigo-600">
                                {r.grade}
                              </td>
                              <td className="py-2.5 px-4 text-right">
                                <span
                                  className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold ${
                                    r.resultLabel === 'PASS'
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : r.resultLabel === 'FAIL'
                                        ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                        : 'bg-slate-100 text-slate-500'
                                  }`}
                                >
                                  {r.resultLabel}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        {reportCardModalData.summary.hasAnyResult && (
                          <tfoot>
                            <tr className="bg-slate-50 border-t border-slate-200 font-bold text-slate-900">
                              <td className="py-3 px-4">Grand Total &amp; Overall Standing</td>
                              <td className="py-3 px-3 text-center font-mono">
                                {reportCardModalData.summary.totalMax}
                              </td>
                              <td className="py-3 px-3 text-center font-mono text-indigo-600">
                                {reportCardModalData.summary.totalObtained}
                              </td>
                              <td className="py-3 px-3 text-center font-mono">
                                {reportCardModalData.summary.overallPercentage}%
                              </td>
                              <td className="py-3 px-3 text-center text-indigo-700">
                                {reportCardModalData.summary.overallGrade}
                              </td>
                              <td className="py-3 px-4 text-right">
                                {reportCardModalData.summary.overallStatusLabel}
                              </td>
                            </tr>
                          </tfoot>
                        )}
                      </table>
                    </div>

                    <div className="pt-6 grid grid-cols-3 gap-6 text-center text-xs text-slate-500">
                      <div className="border-t border-slate-300 pt-2 font-semibold text-slate-700">
                        {reportCardModalData.teacherSignature}
                      </div>
                      <div className="border-t border-slate-300 pt-2 font-semibold text-slate-700">
                        Controller of Examinations
                      </div>
                      <div className="border-t border-slate-300 pt-2 font-semibold text-slate-700">
                        Principal / Head of Institution
                      </div>
                    </div>
                  </div>
                </div>
                </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (!hasAnyAuthority) {
    return (
      <div className="space-y-6 pb-10">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center max-w-2xl mx-auto mt-8 shadow-xs">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto mb-4">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-slate-900">
            Class In-Charge or Admin Authority Required
          </h2>
          <p className="text-sm text-slate-600 mt-2 leading-relaxed">
            Only the Institutional Admin and the assigned Section Class In-Charge have authority to
            view class examination lists, create examinations, and enter or save student marks.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-10 text-slate-900">
      {/* Top Page Header (No RBAC Toggle UI — Role Rules Enforced Silently in State) */}
      <div className="space-y-3">
        {selectedExam && (
          <button
            type="button"
            onClick={() => requestSafeNavigation(() => setSelectedExamId(null))}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Exam List</span>
          </button>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Exam Engine, Marks & Grading Rules
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              {selectedExam
                ? `Viewing full result details and mark sheets for ${selectedExam.name} (${normalizeClassBase(selectedExam.className)} - Sec ${selectedExam.section || 'A'}).`
                : 'Schedule examinations, manage student mark sheets, and review academic performance.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {effectiveIsAdmin && (
              <button
                type="button"
                onClick={() => setGradingRulesPanelOpen(!gradingRulesPanelOpen)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-all whitespace-nowrap cursor-pointer ${
                  gradingRulesPanelOpen
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60 shadow-2xs'
                }`}
              >
                <Sliders className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>
                  Config Grading Scale ({gradingPreset === 'university_gpa' ? '4.0 GPA' : 'K-12 Letter'})
                </span>
              </button>
            )}

            {selectedExam && isExamAuthorizedForUser(selectedExam) && (
              <button
                type="button"
                onClick={() => setExamToDelete(selectedExam)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70 dark:hover:bg-rose-900/70 shadow-2xs transition-all whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Exam</span>
              </button>
            )}

            {!selectedExam && (
              <button
                type="button"
                onClick={() => setCreateExamModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-all whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Schedule New Exam</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      {actionBanner && (
        <div
          className={`flex items-center justify-between px-4 py-3 rounded-xl border text-xs font-semibold ${
            actionBanner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : actionBanner.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-indigo-50 border-indigo-200 text-indigo-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{actionBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            className="text-slate-400 hover:text-slate-600 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Collapsible Grading Rules Configuration Drawer */}
      {gradingRulesPanelOpen && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Sliders className="w-4 h-4 text-indigo-600" />
                Grading Scale & Threshold Boundaries
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Switch between K-12 Letter Grades (A+ to F) and University 4.0 GPA evaluation rules.
              </p>
            </div>
            <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
              <button
                type="button"
                onClick={() => setGradingPreset('k12_letter')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  gradingPreset === 'k12_letter'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                K-12 Letter (A+ – F)
              </button>
              <button
                type="button"
                onClick={() => setGradingPreset('university_gpa')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  gradingPreset === 'university_gpa'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                University 4.0 GPA
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {customBoundaries.map((b, idx) => (
              <div
                key={idx}
                className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col justify-between"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-black text-slate-900">{b.letter}</span>
                  <span className="text-[11px] font-semibold text-indigo-600">
                    GPA {b.gpa.toFixed(1)}
                  </span>
                </div>
                <div className="mt-2 text-xs font-mono font-semibold text-slate-700">
                  {b.minPercentage}% – {b.maxPercentage}%
                </div>
                <div className="text-[10px] text-slate-500 mt-0.5 truncate">{b.description}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* =====================================================================
          VIEW 1: EXAMINATION LIST VIEW (Default when Exam Page is opened)
          ===================================================================== */}
      {!selectedExam && (
        <>
          {/* Clean Single-Row, 4-Column Filter Card (Academic Term, Class & Section, Subject Dropdown, Search Exam List) */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Column 1: Academic Term */}
              <div>
                <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  Academic Term
                </label>
                <select
                  value={selectedTermFilter}
                  onChange={e => setSelectedTermFilter(e.target.value)}
                  aria-label="Academic Term"
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50/80 border border-slate-200 text-sm font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
                >
                  <option value="ALL">All Academic Terms</option>
                  <option value="Fall Term 2026–27">Fall Term 2026–27</option>
                  <option value="Midterm Session 2026–27">Midterm Session 2026–27</option>
                  <option value="Spring Term 2027">Spring Term 2027</option>
                  <option value="Term 1">Term 1</option>
                </select>
              </div>

              {/* Column 2: Class & Section */}
              <div>
                <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                  <Users className="w-3.5 h-3.5 text-slate-400" />
                  Class & Section
                </label>
                <select
                  value={selectedCohortFilter}
                  disabled={!effectiveIsAdmin && authorizedCohorts.length <= 1}
                  onChange={e => setSelectedCohortFilter(e.target.value)}
                  aria-label="Class & Section"
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50/80 border border-slate-200 text-sm font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all disabled:opacity-80"
                >
                  {effectiveIsAdmin && <option value="ALL">All Classes & Sections</option>}
                  {authorizedCohorts.map(c => (
                    <option key={c.cohortLabel} value={c.cohortLabel}>
                      {c.cohortLabel} ({formatCohortInChargeBadge(c.inChargeName)})
                    </option>
                  ))}
                </select>
              </div>

              {/* Column 3: Subject (Dropdown dynamically listing "All Subjects", "Full-Term Bundle", and specific subjects) */}
              <div>
                <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-slate-400" />
                  Subject
                </label>
                <select
                  value={selectedSubjectFilter}
                  onChange={e => setSelectedSubjectFilter(e.target.value)}
                  aria-label="Subject"
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50/80 border border-slate-200 text-sm font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
                >
                  <option value="ALL">All Subjects ({filterStreamBooks.length})</option>
                  <option value="FULL_TERM_BUNDLE">Full-Term Bundle (All Books)</option>
                  {filterStreamBooks.map(book => (
                    <option key={book} value={book}>
                      {formatCompactSubjectLabel(book)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Column 4: Search Exam List */}
              <div>
                <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                  <Search className="w-3.5 h-3.5 text-slate-400" />
                  Search Exam List
                </label>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Filter by exam name or book..."
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50/80 border border-slate-200 text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
                />
              </div>
            </div>
          </div>

          {/* Scheduled Examinations List with Single-Subject vs Full-Term Bundle Badges */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Scheduled Examinations List
                </h2>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                  {visibleExams.length} {visibleExams.length === 1 ? 'Exam' : 'Exams'}
                </span>
                {selectedSubjectFilter !== 'ALL' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                    Filtered:{' '}
                    {selectedSubjectFilter === 'FULL_TERM_BUNDLE'
                      ? 'Full-Term Bundle'
                      : formatCompactSubjectLabel(selectedSubjectFilter)}
                    <button
                      type="button"
                      onClick={() => setSelectedSubjectFilter('ALL')}
                      className="ml-1 hover:text-indigo-900 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400 hidden sm:inline">
                Click any row to open full student marks & results
              </span>
            </div>

            {visibleExams.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center mx-auto">
                  <ClipboardCheck className="w-6 h-6" />
                </div>
                <div className="max-w-md mx-auto">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    No Examinations Found
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                    No scheduled examinations match the active filter. Use the{' '}
                    <strong>+ Schedule New Exam</strong> button in the top right to create a
                    Single-Subject Test, Class All-Subjects Exam, or All Classes Bulk Examination.
                  </p>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {paginatedVisibleExams.map(exam => {
                  const overview = computeExamOverviewMetrics(exam);
                  const { kpis } = overview.metrics;
                  const examSec = exam.section || 'A';
                  const cohortLabel = `${normalizeClassBase(exam.className)} - Sec ${examSec}`;
                  const matchedCohort = baseAuthority.allCohorts.find(
                    c => c.cohortLabel.toLowerCase() === cohortLabel.toLowerCase()
                  );

                  return (
                    <div
                      key={exam.id}
                      onClick={() => setSelectedExamId(exam.id)}
                      className="px-5 py-3.5 hover:bg-slate-50/80 dark:hover:bg-slate-800/60 transition-colors cursor-pointer group flex flex-col xl:flex-row xl:items-center justify-between gap-3"
                    >
                      {/* Left Block: Clean 2-Line Structure (Line 1: Title + Badges, Line 2: Single-Row Metadata) */}
                      <div className="min-w-0 space-y-1">
                        {/* Line 1: Title, Class Badge, Scope Badge, Exam Type Pill */}
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors capitalize whitespace-nowrap">
                            {exam.name}
                          </span>
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 whitespace-nowrap">
                            {cohortLabel}
                          </span>

                          {/* Scope Badge: Full Term vs Single Subject */}
                          {overview.isMultiBook ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 whitespace-nowrap">
                              📚 Full Term ({overview.books.length} Books • {overview.totalMax} pts)
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-sky-50 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800/70 whitespace-nowrap">
                              📘 {formatCompactSubjectLabel(exam.subject)} ({exam.maxMarks} pts)
                            </span>
                          )}

                          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 whitespace-nowrap">
                            {exam.type}
                          </span>
                        </div>

                        {/* Line 2: All 4 Metadata Items on One Clean Horizontal Line */}
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                          <span className="whitespace-nowrap">{formatDisplayDate(exam.examDate)}</span>
                          <span className="text-slate-300 dark:text-slate-600">•</span>
                          <span className="whitespace-nowrap">{exam.academicPeriod}</span>
                          <span className="text-slate-300 dark:text-slate-600">•</span>
                          <span className="font-mono whitespace-nowrap">
                            Per Book Max: {exam.maxMarks} pts (Pass: {exam.passingMarks})
                          </span>
                          {matchedCohort && (
                            <>
                              <span className="text-slate-300 dark:text-slate-600">•</span>
                              <span className="whitespace-nowrap">
                                In-Charge:{' '}
                                <strong className="font-semibold text-slate-700 dark:text-slate-300">
                                  {formatCohortInChargeBadge(matchedCohort.inChargeName)}
                                </strong>
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Right Block: Unified Divided Stat Strip + "Marks & Results →" Button */}
                      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                        <div className="inline-flex items-center divide-x divide-slate-200 dark:divide-slate-700 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg text-xs overflow-hidden">
                          {/* Stat 1: Graded Books (Multi-Book) OR Marked Students (Single-Subject) */}
                          <span className="px-2.5 py-1.5 font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {overview.isMultiBook ? (
                              <>
                                Graded:{' '}
                                <strong className="font-semibold text-slate-900 dark:text-white font-mono">
                                  {overview.gradedSubjectsCount}/{overview.books.length}
                                </strong>{' '}
                                Books
                              </>
                            ) : (
                              <>
                                Marked:{' '}
                                <strong className="font-semibold text-slate-900 dark:text-white font-mono">
                                  {kpis.markedCount}/{kpis.totalCount}
                                </strong>
                              </>
                            )}
                          </span>

                          {/* Stat 2: Class Average & Grade */}
                          <span className="px-2.5 py-1.5 font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {kpis.markedCount > 0 ? (
                              <>
                                Avg:{' '}
                                <strong className="font-semibold text-indigo-700 dark:text-indigo-300 font-mono">
                                  {Number(kpis.classAveragePercentage.toFixed(1))}% ({kpis.classAverageGrade})
                                </strong>
                              </>
                            ) : (
                              <span className="text-slate-400">Avg: Pending</span>
                            )}
                          </span>

                          {/* Stat 3: Top Scorer */}
                          {kpis.topScorer && (
                            <span className="px-2.5 py-1.5 font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                              🏆 Top:{' '}
                              <strong className="font-semibold text-slate-900 dark:text-white">
                                {kpis.topScorer.studentName}
                              </strong>{' '}
                              <span className="font-mono text-slate-600 dark:text-slate-400">
                                ({kpis.topScorer.marks}/{kpis.topScorer.maxMarks})
                              </span>
                            </span>
                          )}
                        </div>

                        {/* Action Buttons */}
                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-indigo-600 dark:text-indigo-400 group-hover:bg-indigo-600 group-hover:text-white group-hover:border-indigo-600 transition-all shadow-2xs whitespace-nowrap">
                          <span>Marks & Results</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </span>
                        {isExamAuthorizedForUser(exam) && (
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              setExamToDelete(exam);
                            }}
                            title={`Delete ${exam.name} and all recorded scores`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70 dark:hover:bg-rose-900/70 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {totalExamListPages > 1 && (
              <div className="px-5 py-3 bg-slate-50/80 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                <span>
                  Showing {(safeExamListPage - 1) * EXAM_LIST_PAGE_SIZE + 1}-
                  {Math.min(safeExamListPage * EXAM_LIST_PAGE_SIZE, visibleExams.length)} of{' '}
                  {visibleExams.length} examinations
                </span>
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeExamListPage <= 1}
                    onClick={() => setExamListPage(Math.max(1, safeExamListPage - 1))}
                    className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    Prev
                  </button>
                  <span className="font-mono text-[11px] px-1">
                    Page {safeExamListPage} / {totalExamListPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeExamListPage >= totalExamListPages}
                    onClick={() => setExamListPage(Math.min(totalExamListPages, safeExamListPage + 1))}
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

      {/* =====================================================================
          VIEW 2: FULL EXAM RESULT DETAILS & MARKS ASSESSMENT ROSTER
          - Shows ONLY the 4 KPI summary cards and the Master Broadsheet (or Single-Subject Roster) table directly below them
          ===================================================================== */}
      {selectedExam && activeKpis && (
        <>
          {/* 4 Live Assessment KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* KPI 1: Grading Progress */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Grading Progress
                </span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20">
                  {activeKpis.progressPercentage}%
                </span>
              </div>
              <div className="mt-3 flex items-baseline justify-between">
                <span className="text-2xl font-black tracking-tight text-slate-900 dark:text-slate-100 font-mono">
                  {activeKpis.progressLabel}
                </span>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {isSelectedExamMultiBook && masterBroadsheetData
                    ? masterBroadsheetData.subjectsGradedBadge
                    : activeKpis.markedCount === activeKpis.totalCount && activeKpis.totalCount > 0
                      ? 'Complete'
                      : 'Pending Marks'}
                </span>
              </div>
            </div>

            {/* KPI 2: Class Average */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Class Average
                </span>
                {activeKpis.markedCount > 0 && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-300 dark:border-indigo-500/20">
                    Grade {activeKpis.classAverageGrade}
                  </span>
                )}
              </div>
              <div className="mt-3 flex items-baseline justify-between">
                <span
                  className={`${
                    activeKpis.markedCount > 0 ? 'text-2xl font-mono' : 'text-sm'
                  } font-black tracking-tight text-slate-900 dark:text-slate-100`}
                >
                  {activeKpis.classAverageFormatted}
                </span>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
                  Cohort Mean
                </span>
              </div>
            </div>

            {/* KPI 3: Pass / Fail Ratio */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Pass / Fail Ratio
                </span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-300 dark:border-indigo-500/20 font-mono">
                  Pass ≥{' '}
                  {activeBookTab === 'MASTER_BROADSHEET'
                    ? selectedExam.passingMarks * selectedExamBooks.length
                    : selectedExam.passingMarks}{' '}
                  pts
                </span>
              </div>
              <div className="mt-3 flex items-baseline justify-between">
                <span
                  className={`${
                    activeKpis.markedCount > 0 ? 'text-2xl' : 'text-sm'
                  } font-black tracking-tight text-slate-900 dark:text-slate-100`}
                >
                  {activeKpis.passFailRatioLabel}
                </span>
                {activeKpis.markedCount > 0 && (
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {activeKpis.failCount === 0 ? 'All Passed' : `${activeKpis.failCount} Retest`}
                  </span>
                )}
              </div>
            </div>

            {/* KPI 4: Top Scorer */}
            <div className="bg-amber-50/70 dark:bg-amber-500/5 border border-amber-200/80 dark:border-amber-500/20 rounded-2xl p-4 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  Top Scorer
                </span>
                {activeKpis.topScorer && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-100/80 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-300/70 dark:border-amber-500/20 font-mono">
                    {activeKpis.topScorer.summaryText}
                  </span>
                )}
              </div>
              <div className="mt-3 flex items-baseline justify-between gap-2">
                <span
                  className={`${
                    activeKpis.topScorer ? 'text-xl' : 'text-sm'
                  } font-black tracking-tight text-slate-900 dark:text-slate-100 truncate`}
                >
                  {activeKpis.topScorer
                    ? activeKpis.topScorer.studentName
                    : 'No result announced yet'}
                </span>
                {activeKpis.topScorer && (
                  <span className="text-xs font-mono font-semibold text-amber-700 dark:text-amber-400 shrink-0">
                    {activeKpis.topScorer.rollId}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* =================================================================
              ROSTER TABLE CONTAINER:
              - Mode 1: MASTER BROADSHEET (Multi-Column Subject Matrix Table)
              - Mode 2: SINGLE-SUBJECT ROSTER TABLE
             ================================================================= */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
            {/* Roster Table Header Bar — Clean Non-Overlapping Layout */}
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white">
              <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                <h2 className="text-base font-bold text-slate-900 dark:text-white whitespace-nowrap">
                  {activeBookTab === 'MASTER_BROADSHEET'
                    ? 'Master Broadsheet'
                    : 'Marks Assessment Roster'}
                </h2>
                <span className="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 font-mono whitespace-nowrap">
                  {activeBookTab === 'MASTER_BROADSHEET'
                    ? `${selectedExamBooks.length} Subjects • Max: ${selectedExam.maxMarks * selectedExamBooks.length} pts • Pass: ${selectedExam.passingMarks * selectedExamBooks.length} pts`
                    : `${formatCompactSubjectLabel(activeBookTab || selectedExam.subject)} • Max: ${selectedExam.maxMarks} pts • Pass: ${selectedExam.passingMarks} pts`}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handlePrintBlankSheet}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 transition-all shadow-2xs cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  <span>Print Blank Sheet</span>
                </button>

                <button
                  type="button"
                  onClick={handleWhatsAppParents}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20 dark:hover:bg-emerald-500/20 transition-all cursor-pointer whitespace-nowrap"
                >
                  <MessageCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>WhatsApp Parents</span>
                </button>

                <button
                  type="button"
                  onClick={handleSaveMarksSheet}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-all cursor-pointer whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    {activeBookTab === 'MASTER_BROADSHEET'
                      ? 'Save Broadsheet Marks'
                      : 'Save Marks Sheet'}
                  </span>
                </button>
              </div>
            </div>

            {/* Subject Tab Switcher for Multi-Book Exams (Guarded by Unsaved Marks Confirmation) */}
            {isSelectedExamMultiBook && selectedExamBooks.length > 1 && (
              <div className="px-5 py-2.5 bg-slate-50/80 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1.5 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => handleSelectBookTab('MASTER_BROADSHEET')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer border ${
                    activeBookTab === 'MASTER_BROADSHEET'
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Master Broadsheet ({selectedExamBooks.length})
                </button>
                {selectedExamBooks.map(book => (
                  <button
                    key={book}
                    type="button"
                    onClick={() => handleSelectBookTab(book)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer border ${
                      activeBookTab === book
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {formatCompactSubjectLabel(book)}
                  </button>
                ))}
              </div>
            )}

            {selectedExamStudents.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <div className="text-sm font-bold text-slate-900">
                  No Enrolled Students in {normalizeClassBase(selectedExam.className)} - Section{' '}
                  {selectedExam.section || 'A'}
                </div>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Only students enrolled in {normalizeClassBase(selectedExam.className)} (Section{' '}
                  {selectedExam.section || 'A'}) appear in this examination roster. Enroll students
                  into this class & section in the Students Directory to record their marks.
                </p>
              </div>
            ) : activeBookTab === 'MASTER_BROADSHEET' && masterBroadsheetData ? (
              /* ===============================================================
                 MULTI-COLUMN MASTER BROADSHEET MATRIX TABLE (All Stream Books)
                 =============================================================== */
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50/90 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 px-3 sticky left-0 bg-slate-50 z-10 min-w-[165px] border-r border-slate-200 dark:border-slate-700">
                        Student & Roll ID
                      </th>
                      {selectedExamBooks.map(book => (
                        <th key={book} className="py-2.5 px-2 text-center whitespace-nowrap">
                          <div className="text-slate-800 dark:text-slate-200 font-bold leading-tight whitespace-nowrap">
                            {formatBroadsheetColumnHeader(book)}
                          </div>
                          <div className="text-[9px] font-mono text-slate-400 mt-0.5">
                            /{selectedExam.maxMarks}
                          </div>
                        </th>
                      ))}
                      <th className="py-2.5 px-2.5 text-center bg-indigo-50/80 dark:bg-indigo-950/40 text-indigo-950 dark:text-indigo-200 font-bold border-x border-indigo-100 dark:border-indigo-800/60 min-w-[92px] whitespace-nowrap">
                        Grand Total
                      </th>
                      <th className="py-2.5 px-2 text-center min-w-[74px] whitespace-nowrap">Overall %</th>
                      <th className="py-2.5 px-2 text-center min-w-[64px] whitespace-nowrap">Grade</th>
                      <th className="py-2.5 px-3 text-right min-w-[110px] whitespace-nowrap">Report Card</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {(() => {
                      const totalPages = Math.max(1, Math.ceil(masterBroadsheetData.rows.length / ROSTER_PAGE_SIZE));
                      const safePage = Math.min(rosterPage, totalPages);
                      const startIdx = (safePage - 1) * ROSTER_PAGE_SIZE;
                      return masterBroadsheetData.rows.slice(startIdx, startIdx + ROSTER_PAGE_SIZE);
                    })().map(row => {
                      const gradeBadgeClasses =
                        row.gradeTone === 'emerald'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20'
                          : row.gradeTone === 'indigo'
                            ? 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-300 dark:border-indigo-500/20'
                            : row.gradeTone === 'amber'
                              ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20'
                              : row.gradeTone === 'rose'
                                ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/10 dark:text-rose-400 dark:border-rose-500/20'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700';

                      const stuObj = selectedExamStudentsById.get(row.studentId);

                      return (
                        <tr
                          key={row.studentId}
                          className="hover:bg-slate-50/70 transition-colors group"
                        >
                          {/* Sticky Student Column */}
                          <td className="py-2.5 px-3 sticky left-0 bg-white group-hover:bg-slate-50/90 z-10 border-r border-slate-200 dark:border-slate-700">
                            <div className="flex items-center gap-2">
                              <div className="w-7 h-7 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-xs font-bold text-slate-700 shrink-0">
                                {row.displayName.charAt(0).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1">
                                  <span className="font-bold text-xs text-slate-900 truncate">
                                    {row.displayName}
                                  </span>
                                  {row.isTopScorer && (
                                    <span className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/10 dark:text-amber-400 dark:border-amber-500/20">
                                      <Trophy className="w-2.5 h-2.5 text-amber-500 dark:text-amber-400" />
                                      #1
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] text-slate-500 font-mono whitespace-nowrap">
                                  {row.rollId} • {row.cohortLabel}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Per-Subject Compact Numeric Input Columns */}
                          {selectedExamBooks.map(book => {
                            const val = row.subjectMarks[book];
                            const isFailingBook =
                              val !== null && val !== undefined && val < selectedExam.passingMarks;
                            return (
                              <td key={book} className="py-2 px-1 text-center">
                                <input
                                  type="number"
                                  min={0}
                                  max={selectedExam.maxMarks}
                                  placeholder="-"
                                  aria-label={`${row.displayName} ${formatCompactSubjectLabel(book)} Marks`}
                                  value={val === null || val === undefined ? '' : val}
                                  onChange={e =>
                                    handleBroadsheetCellChange(row.studentId, book, e.target.value)
                                  }
                                  className={`w-13 px-1.5 py-1 rounded-lg border text-center font-mono text-xs font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 ${
                                    isFailingBook
                                      ? 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-400'
                                      : val !== null && val !== undefined
                                        ? 'border-slate-200 bg-white text-slate-900'
                                        : 'border-slate-200 bg-slate-50/60 text-slate-400'
                                  }`}
                                />
                              </td>
                            );
                          })}

                          {/* Auto-Calculated Grand Total */}
                          <td className="py-2.5 px-2.5 text-center bg-indigo-50/40 dark:bg-indigo-950/30 border-x border-indigo-100 dark:border-indigo-800/60 font-mono whitespace-nowrap">
                            {row.isAnyBookGraded ? (
                              <span className="text-indigo-950 dark:text-indigo-300 font-extrabold text-sm">
                                {row.grandTotal}{' '}
                                <span className="text-slate-400 text-xs font-semibold">
                                  / {row.maxTotal}
                                </span>
                              </span>
                            ) : (
                              <span className="text-slate-400 text-xs">
                                0 <span className="text-slate-400 text-xs">/ {row.maxTotal}</span>
                              </span>
                            )}
                          </td>

                          {/* Auto-Calculated Overall Percentage */}
                          <td className="py-2.5 px-2 text-center font-mono whitespace-nowrap">
                            {row.isAnyBookGraded ? (
                              <span className="text-xs font-bold text-slate-900">
                                {row.overallPercentage.toFixed(1)}%
                              </span>
                            ) : (
                              <span className="text-[11px] italic text-slate-400 font-sans">
                                No result yet
                              </span>
                            )}
                          </td>

                          {/* Auto-Calculated Overall Grade */}
                          <td className="py-2.5 px-2 text-center">
                            <span
                              className={`inline-flex items-center justify-center min-w-[2rem] px-2 py-0.5 rounded-md text-xs font-bold border ${gradeBadgeClasses}`}
                            >
                              {row.overallGrade}
                            </span>
                          </td>

                          {/* Official Report Card & Delete Result Buttons */}
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {stuObj && (
                                <button
                                  type="button"
                                  onClick={() => setReportCardStudent(stuObj)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-indigo-50 text-indigo-600 border border-slate-200 hover:border-indigo-200 transition-all shadow-2xs cursor-pointer"
                                >
                                  <FileText className="w-3.5 h-3.5" />
                                  <span>Report Card</span>
                                </button>
                              )}
                              {(() => {
                                const studentExamScores = examScores.filter(
                                  sc => sc.examId === selectedExam.id && sc.studentId === row.studentId
                                );
                                if (studentExamScores.length === 0 || !isExamAuthorizedForUser(selectedExam)) {
                                  return null;
                                }
                                return (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setScoreDeleteTarget({
                                        examId: selectedExam.id,
                                        examName: selectedExam.name,
                                        studentId: row.studentId,
                                        studentName: row.displayName,
                                        subjectLabel: `All ${studentExamScores.length} graded subject(s)`,
                                        marksSummary: `${row.grandTotal} / ${row.maxTotal} (${row.overallPercentage.toFixed(1)}%)`,
                                        scoreIds: studentExamScores.map(sc => sc.id),
                                      })
                                    }
                                    title={`Delete recorded results for ${row.displayName}`}
                                    className="inline-flex items-center justify-center p-1.5 rounded-lg text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-400 dark:border-rose-800/70 transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                );
                              })()}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {masterBroadsheetData.rows.length > ROSTER_PAGE_SIZE && (() => {
                  const totalPages = Math.max(1, Math.ceil(masterBroadsheetData.rows.length / ROSTER_PAGE_SIZE));
                  const safePage = Math.min(rosterPage, totalPages);
                  return (
                    <div className="px-5 py-3 bg-slate-50/80 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                      <span>
                        Showing {(safePage - 1) * ROSTER_PAGE_SIZE + 1}-
                        {Math.min(safePage * ROSTER_PAGE_SIZE, masterBroadsheetData.rows.length)} of{' '}
                        {masterBroadsheetData.rows.length} students
                      </span>
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={safePage <= 1}
                          onClick={() => setRosterPage(Math.max(1, safePage - 1))}
                          className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                        >
                          Prev
                        </button>
                        <span className="font-mono text-[11px] px-1">
                          Page {safePage} / {totalPages}
                        </span>
                        <button
                          type="button"
                          disabled={safePage >= totalPages}
                          onClick={() => setRosterPage(Math.min(totalPages, safePage + 1))}
                          className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </div>
            ) : (
              /* ===============================================================
                 SINGLE-SUBJECT 1-COLUMN MARKS ASSESSMENT ROSTER TABLE
                 =============================================================== */
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-5">Student & Roll ID</th>
                      <th className="py-3 px-4 text-center">Attendance</th>
                      <th className="py-3 px-4">
                        Marks Obtained (0 – {selectedExam.maxMarks})
                      </th>
                      <th className="py-3 px-4">Percentage</th>
                      <th className="py-3 px-4 text-center">Computed Grade</th>
                      <th className="py-3 px-4 text-center">Status</th>
                      <th className="py-3 px-5">Faculty Remarks</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {(() => {
                      const rows = singleBookMetrics?.rows || [];
                      const totalPages = Math.max(1, Math.ceil(rows.length / ROSTER_PAGE_SIZE));
                      const safePage = Math.min(rosterPage, totalPages);
                      const startIdx = (safePage - 1) * ROSTER_PAGE_SIZE;
                      return rows.slice(startIdx, startIdx + ROSTER_PAGE_SIZE);
                    })().map(row => {
                      const gradeBadgeClasses =
                        row.gradeTone === 'emerald'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : row.gradeTone === 'indigo'
                            ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                            : row.gradeTone === 'amber'
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : row.gradeTone === 'rose'
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200';

                      const barColorClass = !row.isMarked
                        ? 'bg-slate-200'
                        : row.gradeTone === 'emerald'
                          ? 'bg-emerald-500'
                          : row.gradeTone === 'indigo'
                            ? 'bg-indigo-600'
                            : row.gradeTone === 'amber'
                              ? 'bg-amber-500'
                              : 'bg-rose-500';

                      return (
                        <tr
                          key={row.studentId}
                          className="hover:bg-slate-50/70 transition-colors group"
                        >
                          <td className="py-3.5 px-5">
                            <div className="flex items-center gap-3">
                              <div className="w-9 h-9 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-xs font-bold text-slate-700 shrink-0">
                                {row.displayName.charAt(0).toUpperCase()}
                              </div>
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-slate-900">{row.displayName}</span>
                                  {row.isTopScorer && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-300/80 shadow-2xs">
                                      <Trophy className="w-3 h-3 text-amber-600" />
                                      #1 Top
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-slate-500 font-mono mt-0.5">
                                  {row.rollId} • {row.cohortLabel}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="py-3.5 px-4 text-center">
                            <div className="inline-flex items-center rounded-lg bg-slate-100 p-0.5 border border-slate-200">
                              <button
                                type="button"
                                onClick={() => handleToggleAttendance(row.studentId, 'P')}
                                className={`px-2.5 py-1 rounded-md text-xs font-bold transition-all cursor-pointer ${
                                  row.attendance === 'P'
                                    ? 'bg-emerald-600 text-white shadow-2xs'
                                    : 'text-slate-500 hover:text-slate-800'
                                }`}
                              >
                                P
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleAttendance(row.studentId, 'A')}
                                className={`px-2.5 py-1 rounded-md text-xs font-bold transition-all cursor-pointer ${
                                  row.attendance === 'A'
                                    ? 'bg-rose-600 text-white shadow-2xs'
                                    : 'text-slate-500 hover:text-slate-800'
                                }`}
                              >
                                A
                              </button>
                            </div>
                          </td>

                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min={0}
                                max={row.maxMarks}
                                disabled={row.attendance === 'A'}
                                placeholder="-"
                                value={row.marks === null ? '' : row.marks}
                                onChange={e => handleMarksChange(row.studentId, e.target.value)}
                                className="w-24 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-right font-mono text-sm font-bold text-slate-900 placeholder:text-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 disabled:bg-slate-100 disabled:text-slate-400"
                              />
                              <span className="text-xs font-mono font-semibold text-slate-400">
                                / {row.maxMarks}
                              </span>
                            </div>
                          </td>

                          <td className="py-3.5 px-4">
                            {row.isMarked ? (
                              <div className="w-28 space-y-1.5">
                                <div className="flex items-center justify-between text-xs font-mono font-bold text-slate-800">
                                  <span>{row.percentage}%</span>
                                </div>
                                <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-all ${barColorClass}`}
                                    style={{ width: `${Math.min(100, Math.max(0, row.percentage))}%` }}
                                  />
                                </div>
                              </div>
                            ) : (
                              <span className="text-xs italic text-slate-400">
                                No result announced yet
                              </span>
                            )}
                          </td>

                          <td className="py-3.5 px-4 text-center">
                            <span
                              className={`inline-flex items-center justify-center min-w-[2.25rem] px-2.5 py-0.5 rounded-md text-xs font-bold border ${gradeBadgeClasses}`}
                            >
                              {row.grade}
                            </span>
                          </td>

                          <td className="py-3.5 px-4 text-center">
                            {!row.isMarked ? (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                                No result announced yet
                              </span>
                            ) : (
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-bold tracking-wide border ${
                                  row.isPass
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-rose-50 text-rose-700 border-rose-200'
                                }`}
                              >
                                {row.statusLabel}
                              </span>
                            )}
                          </td>

                          <td className="py-3.5 px-5">
                            <input
                              type="text"
                              value={row.remarks}
                              onChange={e => handleRemarksChange(row.studentId, e.target.value)}
                              placeholder="No result announced yet"
                              className="w-full min-w-[200px] px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 focus:bg-white text-xs text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
                            />
                          </td>

                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            {(() => {
                              const activeSubj = activeBookTab || selectedExam.subject;
                              const storedScore = findStoredScoreForStudentBook(
                                selectedExam,
                                row.studentId,
                                activeSubj
                              );
                              if (!storedScore || !isExamAuthorizedForUser(selectedExam)) {
                                return <span className="text-[11px] text-slate-300">-</span>;
                              }
                              return (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setScoreDeleteTarget({
                                      examId: selectedExam.id,
                                      examName: selectedExam.name,
                                      studentId: row.studentId,
                                      studentName: row.displayName,
                                      subjectLabel: formatCompactSubjectLabel(activeSubj),
                                      marksSummary: `${storedScore.marksObtained} / ${selectedExam.maxMarks}`,
                                      scoreIds: [storedScore.id],
                                      singleSubjectKey: activeSubj,
                                    })
                                  }
                                  title={`Delete ${row.displayName}'s result for ${formatCompactSubjectLabel(activeSubj)}`}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Clear</span>
                                </button>
                              );
                            })()}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {(singleBookMetrics?.rows || []).length > ROSTER_PAGE_SIZE && (() => {
                  const totalRows = (singleBookMetrics?.rows || []).length;
                  const totalPages = Math.max(1, Math.ceil(totalRows / ROSTER_PAGE_SIZE));
                  const safePage = Math.min(rosterPage, totalPages);
                  return (
                    <div className="px-5 py-3 bg-slate-50/80 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                      <span>
                        Showing {(safePage - 1) * ROSTER_PAGE_SIZE + 1}-
                        {Math.min(safePage * ROSTER_PAGE_SIZE, totalRows)} of {totalRows} students
                      </span>
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={safePage <= 1}
                          onClick={() => setRosterPage(Math.max(1, safePage - 1))}
                          className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                        >
                          Prev
                        </button>
                        <span className="font-mono text-[11px] px-1">
                          Page {safePage} / {totalPages}
                        </span>
                        <button
                          type="button"
                          disabled={safePage >= totalPages}
                          onClick={() => setRosterPage(Math.min(totalPages, safePage + 1))}
                          className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        </>
      )}

      {/* =====================================================================
          3-MODE SCHEDULE EXAMINATION / ASSESSMENT MODAL
          - Mode A: "📘 Single Subject Test"
          - Mode B: "📚 Class All-Subjects Exam" (Auto-loads section's stream books as preview chips)
          - Mode C: "🏫 All Classes Bulk Examination — Admin Only" (Generates full-term exam for all active class sections)
          ===================================================================== */}
      {createExamModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-6">
            {/* Clean White Modal Header */}
            <div className="px-6 py-4 bg-white border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
                  <Calendar className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Schedule Examination / Assessment
                  </h3>
                  <p className="text-xs text-slate-500">
                    Select scope: Single-Subject Test, Class All-Subjects Stream Bundle, or School-Wide Bulk Exam
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCreateExamModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateExam} className="p-6 space-y-4">
              {/* 3-Card Scope Selector at Top of Modal */}
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                  Select Examination Scope Mode
                </label>
                <div
                  className={`grid grid-cols-1 ${
                    effectiveIsAdmin ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
                  } gap-2.5`}
                >
                  {/* Mode A: Single Subject Test */}
                  <button
                    type="button"
                    onClick={() => handleSwitchScopeMode('single')}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      examScopeMode === 'single'
                        ? 'border-indigo-600 bg-indigo-50/50 ring-2 ring-indigo-500/20'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-900">
                      📘 Single Subject Test
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                      Pick 1 Class Section and 1 specific book from its stream.
                    </p>
                  </button>

                  {/* Mode B: Class All-Subjects Exam */}
                  <button
                    type="button"
                    onClick={() => handleSwitchScopeMode('class_bundle')}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      examScopeMode === 'class_bundle'
                        ? 'border-indigo-600 bg-indigo-50/50 ring-2 ring-indigo-500/20'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-900">
                      📚 Class All-Subjects Exam
                    </div>
                    <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                      Auto-loads ALL stream books for the selected Class Section.
                    </p>
                  </button>

                  {/* Mode C: All Classes Bulk Examination — Admin Only */}
                  {effectiveIsAdmin && (
                    <button
                      type="button"
                      onClick={() => handleSwitchScopeMode('bulk_all_classes')}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        examScopeMode === 'bulk_all_classes'
                          ? 'border-indigo-600 bg-indigo-50/50 ring-2 ring-indigo-500/20'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-xs font-bold text-slate-900">
                        🏫 All Classes Bulk Examination — Admin Only
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                        Generates full multi-subject exams for ALL active classes at once.
                      </p>
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Assessment Title <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={examName}
                  onChange={e => setExamName(e.target.value)}
                  placeholder={
                    examScopeMode === 'single'
                      ? 'e.g., Unit Test 2 - Algebra'
                      : 'e.g., First Term Examination 2026'
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>

              {/* Mode A & Mode B: Target Class, Section & Assessment Type */}
              {examScopeMode !== 'bulk_all_classes' ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Target Class
                    </label>
                    <select
                      value={modalClassName}
                      onChange={e => setModalClassName(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    >
                      {authorizedClassNames.map(cn => (
                        <option key={cn} value={cn}>
                          {cn}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Section
                    </label>
                    <select
                      value={modalSectionCode}
                      onChange={e => setModalSectionCode(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    >
                      {modalSectionsForClass.map(sec => {
                        const inChargeBadge = formatCohortInChargeBadge(sec.inChargeName);
                        return (
                          <option key={sec.section} value={sec.section}>
                            Sec {sec.section} ({inChargeBadge})
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Assessment Type
                    </label>
                    <select
                      value={examType}
                      onChange={e => setExamType(e.target.value as Exam['type'])}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    >
                      <option value="Unit Test">Unit Test</option>
                      <option value="Midterm">Midterm</option>
                      <option value="Final Exam">Final Exam</option>
                    </select>
                  </div>
                </div>
              ) : (
                /* Mode C: All Active Classes Target Selector + Assessment Type */
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Target Scope
                    </label>
                    <div className="px-3.5 py-2.5 rounded-xl border border-indigo-200 bg-indigo-50/60 text-sm font-bold text-indigo-900 flex items-center justify-between">
                      <span>All Active Classes ({baseAuthority.allCohorts.length} Sections)</span>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-indigo-600 text-white">
                        School-Wide
                      </span>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Assessment Type
                    </label>
                    <select
                      value={examType}
                      onChange={e => setExamType(e.target.value as Exam['type'])}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    >
                      <option value="Midterm">Midterm</option>
                      <option value="Final Exam">Final Exam</option>
                      <option value="Unit Test">Unit Test</option>
                    </select>
                  </div>
                </div>
              )}

              {/* Mode-Specific Curriculum Stream Books Preview / Selector */}
              {examScopeMode === 'single' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Specific Subject ({modalSectionStreamMeta.shortBadge})
                    </label>
                    <select
                      value={examSubjectSelection}
                      onChange={e => setExamSubjectSelection(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    >
                      {modalSectionStreamMeta.books.map(subj => (
                        <option key={subj} value={subj}>
                          {formatCompactSubjectLabel(subj)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Examination Date
                    </label>
                    <input
                      type="date"
                      required
                      value={examDate}
                      onChange={e => setExamDate(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                  </div>
                </div>
              )}

              {examScopeMode === 'class_bundle' && (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-xl bg-indigo-50/50 border border-indigo-200/80 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-bold text-indigo-950">
                          Auto-Loaded Stream Books for {modalSelectedCohort?.cohortLabel}
                        </span>
                        <p className="text-[11px] text-slate-600">
                          {modalSectionStreamMeta.streamLabel}
                        </p>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-md text-xs font-bold bg-indigo-600 text-white font-mono">
                        {modalSectionStreamMeta.books.length} Books •{' '}
                        {modalSectionStreamMeta.books.length * (Number(examMaxMarks) || 50)} Total
                        Marks
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {modalSectionStreamMeta.books.map(book => (
                        <span
                          key={book}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-white text-slate-800 border border-indigo-200/80 shadow-2xs"
                        >
                          <span>{formatCompactSubjectLabel(book)}</span>
                          <span className="text-[10px] font-mono text-indigo-600 font-bold">
                            {examMaxMarks} pts
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Examination Date
                    </label>
                    <input
                      type="date"
                      required
                      value={examDate}
                      onChange={e => setExamDate(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                  </div>
                </div>
              )}

              {examScopeMode === 'bulk_all_classes' && effectiveIsAdmin && (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 max-h-44 overflow-y-auto">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                      <span>Class Sections & Stream Mapping Preview</span>
                      <span className="text-indigo-600">
                        {baseAuthority.allCohorts.length} Multi-Subject Bundles
                      </span>
                    </div>
                    <div className="divide-y divide-slate-200/70 text-xs">
                      {baseAuthority.allCohorts.map(cohort => (
                        <div
                          key={cohort.cohortLabel}
                          className="py-1.5 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900">{cohort.cohortLabel}</span>
                            <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                              {cohort.streamShortBadge}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-600">
                            In-Charge:{' '}
                            <strong className="text-slate-900">
                              {formatCohortInChargeBadge(cohort.inChargeName)}
                            </strong>{' '}
                            • {cohort.subjects.length} Books
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Examination Date
                    </label>
                    <input
                      type="date"
                      required
                      value={examDate}
                      onChange={e => setExamDate(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                  </div>
                </div>
              )}

              {/* Maximum Marks & Passing Threshold with Live Calculated Helper Badge */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    {examScopeMode === 'single'
                      ? 'Scoring & Passing Criteria'
                      : 'Per-Subject Scoring & Passing Criteria'}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold border ${
                      passingThresholdHelper.isValid
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}
                  >
                    {passingThresholdHelper.isValid ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                    )}
                    {passingThresholdHelper.label}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Maximum Marks ({examMaxMarks})
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      required
                      value={examMaxMarks}
                      onChange={e => setExamMaxMarks(Number(e.target.value) || 0)}
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-white font-mono text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Passing Threshold ({examPassingMarks})
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={examMaxMarks}
                      required
                      value={examPassingMarks}
                      onChange={e => setExamPassingMarks(Number(e.target.value) || 0)}
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-white font-mono text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCreateExamModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!passingThresholdHelper.isValid}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 shadow-xs transition-all cursor-pointer"
                >
                  {examScopeMode === 'bulk_all_classes'
                    ? `Generate Bulk Exams (${baseAuthority.allCohorts.length} Sections)`
                    : examScopeMode === 'class_bundle'
                      ? `Schedule All-Subjects Exam (${modalSectionStreamMeta.books.length} Books)`
                      : 'Schedule Assessment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          MULTI-SUBJECT OFFICIAL REPORT CARD MODAL (Opened from Master Broadsheet)
          ===================================================================== */}
      {reportCardModalData && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Official Transcript & Report Card"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setReportCardStudent(null)}
        >
          <div
            className="bg-slate-100 rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl overflow-hidden my-6"
            onClick={e => e.stopPropagation()}
          >
            {/* Top Modal Action Toolbar */}
            <div className="px-6 py-4 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Official Transcript & Report Card
                  </h3>
                  <p className="text-xs text-slate-500">
                    Candidate: {formatStudentDisplayName(reportCardModalData.student.fullName)} (
                    {reportCardModalData.student.rollId})
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {availableMarksheetTemplates.length > 0 && (
                  <select
                    aria-label="Select marksheet template layout"
                    value={activeMarksheetTemplate ? activeMarksheetTemplate.id : 'standard'}
                    onChange={e => {
                      const nextId = e.target.value;
                      setSelectedMarksheetTemplateId(nextId);
                      const chosen = availableMarksheetTemplates.find(t => t.id === nextId);
                      addToast({
                        type: 'info',
                        title: chosen ? 'Custom Template Applied' : 'Standard Layout Restored',
                        message: chosen
                          ? `Converted report card preview & downloads to "${chosen.name}".`
                          : 'Switched back to the default report card layout.',
                      });
                    }}
                    className="px-2.5 py-2 rounded-xl text-xs font-semibold bg-white text-indigo-700 border border-indigo-200 hover:bg-slate-50 cursor-pointer max-w-[215px]"
                  >
                    <option value="standard">Standard Layout</option>
                    {availableMarksheetTemplates.map(tpl => (
                      <option key={tpl.id} value={tpl.id}>
                        Custom: {tpl.name}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const cleanName = formatStudentDisplayName(reportCardModalData.student.fullName);
                    const fileBase = `ReportCard_${reportCardModalData.student.rollId}_${cleanName.replace(/\s+/g, '_')}`;
                    if (activeMarksheetTemplate && marksheetTemplateCtx) {
                      downloadCustomTemplatePdf(activeMarksheetTemplate, marksheetTemplateCtx, fileBase);
                    } else {
                      downloadReportCardPDF({
                        student: reportCardModalData.student,
                        institutionName: currentInstitution?.name || 'Institution',
                        exams,
                        scores: reportCardModalData.studentScores,
                        attendancePercentage: reportCardModalData.attendancePercentage,
                        gradingPreset,
                        customBoundaries,
                        academicYear: currentInstitution?.activeAcademicYear,
                        activeTerm: currentInstitution?.activeTerm,
                        classTeacherName: reportCardModalData.teacherSignature,
                        enrolledSubjects: reportCardModalData.enrolledSubjects,
                      });
                    }
                    addToast({
                      type: 'success',
                      title: 'PDF Downloaded',
                      message: `Saved ${fileBase}.pdf`,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 shadow-2xs transition-all cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-slate-500" />
                  <span>Download PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (activeMarksheetTemplate && marksheetTemplateCtx) {
                      printCustomDocumentTemplate(activeMarksheetTemplate, marksheetTemplateCtx);
                    } else {
                      window.print();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-all cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Transcript</span>
                </button>
                <button
                  type="button"
                  onClick={() => setReportCardStudent(null)}
                  className="p-2 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* A4 Paper Sheet Presentation */}
            <div className="overflow-y-auto max-h-[80vh]">
              {activeMarksheetTemplate && marksheetTemplateCtx ? (
                <CustomTemplatePreview
                  template={activeMarksheetTemplate}
                  dataContext={marksheetTemplateCtx}
                  maxWidthPx={740}
                />
              ) : (
              <div className="p-6">
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden max-w-3xl mx-auto">
                <div className="h-1.5 bg-gradient-to-r from-slate-900 via-indigo-700 to-indigo-500" />
                <div className="p-6 sm:p-8 space-y-6">
                  {/* School Letterhead */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200">
                    <div className="flex items-center gap-3.5">
                      <div className="w-12 h-12 rounded-xl bg-slate-900 text-white font-black text-base flex items-center justify-center shrink-0">
                        {reportCardModalData.crestInitials}
                      </div>
                      <div>
                        <h2 className="text-lg font-black tracking-tight text-slate-900 uppercase">
                          {currentInstitution?.name || 'ABDULLAH PUBLIC SCHOOL'}
                        </h2>
                        <p className="text-xs text-slate-500">
                          National Curriculum Framework (NCF) • Official Academic Transcript
                        </p>
                      </div>
                    </div>
                    <div className="text-right font-mono text-xs text-slate-500">
                      <div className="font-bold text-slate-800">
                        {reportCardModalData.serialNumber}
                      </div>
                      <div>Session {currentInstitution?.activeAcademicYear || '2026-27'}</div>
                    </div>
                  </div>

                  {/* 4-Column Student Credential Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        Candidate Name
                      </span>
                      <span className="font-bold text-slate-900">
                        {formatStudentDisplayName(reportCardModalData.student.fullName)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        Roll / Matric ID
                      </span>
                      <span className="font-mono font-bold text-indigo-600">
                        {reportCardModalData.student.rollId}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        Class & Cohort
                      </span>
                      <span className="font-bold text-slate-900">
                        {normalizeClassBase(reportCardModalData.student.className)} - Sec{' '}
                        {normalizeSecCode(reportCardModalData.student.section)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        Overall Result
                      </span>
                      <span
                        className={`font-bold ${
                          reportCardModalData.summary.overallStatusLabel === 'PASS'
                            ? 'text-emerald-600'
                            : reportCardModalData.summary.overallStatusLabel === 'FAIL'
                              ? 'text-rose-600'
                              : 'text-slate-500'
                        }`}
                      >
                        {reportCardModalData.summary.overallStatusLabel}
                      </span>
                    </div>
                  </div>

                  {/* Subject-Wise Performance Table */}
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          <th className="py-2.5 px-4">Subject / Book</th>
                          <th className="py-2.5 px-3 text-center">Max Marks</th>
                          <th className="py-2.5 px-3 text-center">Obtained</th>
                          <th className="py-2.5 px-3 text-center">Percentage</th>
                          <th className="py-2.5 px-3 text-center">Grade</th>
                          <th className="py-2.5 px-4 text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {reportCardModalData.summary.rows.map(r => (
                          <tr key={r.id}>
                            <td className="py-2.5 px-4 font-semibold text-slate-900">
                              {formatCompactSubjectLabel(r.subject)}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono text-slate-600">
                              {r.maxMarks ?? '—'}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-900">
                              {r.hasResult ? r.marksObtained : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono text-slate-700">
                              {r.hasResult && r.percentage !== null ? `${r.percentage}%` : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-center font-bold text-indigo-600">
                              {r.grade}
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              <span
                                className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold ${
                                  r.resultLabel === 'PASS'
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : r.resultLabel === 'FAIL'
                                      ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                      : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {r.resultLabel}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      {reportCardModalData.summary.hasAnyResult && (
                        <tfoot>
                          <tr className="bg-slate-50 border-t border-slate-200 font-bold text-slate-900">
                            <td className="py-3 px-4">Grand Total & Overall Standing</td>
                            <td className="py-3 px-3 text-center font-mono">
                              {reportCardModalData.summary.totalMax}
                            </td>
                            <td className="py-3 px-3 text-center font-mono text-indigo-600">
                              {reportCardModalData.summary.totalObtained}
                            </td>
                            <td className="py-3 px-3 text-center font-mono">
                              {reportCardModalData.summary.overallPercentage}%
                            </td>
                            <td className="py-3 px-3 text-center text-indigo-700">
                              {reportCardModalData.summary.overallGrade}
                            </td>
                            <td className="py-3 px-4 text-right">
                              {reportCardModalData.summary.overallStatusLabel}
                            </td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>

                  {/* Signature Footer */}
                  <div className="pt-6 grid grid-cols-3 gap-6 text-center text-xs text-slate-500">
                    <div className="border-t border-slate-300 pt-2 font-semibold text-slate-700">
                      {reportCardModalData.teacherSignature}
                    </div>
                    <div className="border-t border-slate-300 pt-2 font-semibold text-slate-700">
                      Controller of Examinations
                    </div>
                    <div className="border-t border-slate-300 pt-2 font-semibold text-slate-700">
                      Principal / Head of Institution
                    </div>
                  </div>
                </div>
              </div>
              </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* In-App Unsaved Marks Confirmation Modal */}
      {pendingNavigationAction && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Unsaved Marks Confirmation"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPendingNavigationAction(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl w-full max-w-md p-6 space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Unsaved Marks Detected
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                  You have unsaved mark sheet changes for this examination. Save your edits before
                  leaving, or discard them to return to the exam list.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setPendingNavigationAction(null)}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = pendingNavigationAction;
                  setPendingNavigationAction(null);
                  setIsBroadsheetDirty(false);
                  setIsRosterDirty(false);
                  next();
                }}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-950 border border-rose-200 dark:border-rose-800 transition-colors cursor-pointer"
              >
                Discard &amp; Leave
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = pendingNavigationAction;
                  handleSaveMarksSheet();
                  setPendingNavigationAction(null);
                  next();
                }}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 transition-colors cursor-pointer shadow-xs"
              >
                Save &amp; Continue
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE ENTIRE EXAM MODAL */}
      {examToDelete && (() => {
        const linkedCount = examScores.filter(sc => sc.examId === examToDelete.id).length;
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Confirm Delete Examination"
            className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
            onClick={() => setExamToDelete(null)}
          >
            <div
              className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md overflow-hidden"
              onClick={e => e.stopPropagation()}
            >
              <div className="px-6 py-4 bg-rose-600 text-white flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <AlertTriangle className="w-5 h-5" />
                  <div>
                    <h3 className="text-sm font-bold">Delete Examination</h3>
                    <p className="text-xs text-rose-100">Removes exam &amp; all linked results</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setExamToDelete(null)}
                  className="text-white/80 hover:text-white cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4 text-xs">
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Are you sure you want to permanently delete{' '}
                  <strong className="text-slate-900 dark:text-white">{examToDelete.name}</strong> (
                  {normalizeClassBase(examToDelete.className)} - Sec {examToDelete.section || 'A'})?
                </p>

                <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-800 dark:text-rose-200 space-y-1">
                  <p className="font-bold">Impact Summary:</p>
                  <p className="text-[11px]">
                    This will permanently delete the examination schedule and{' '}
                    <strong>
                      {linkedCount} recorded student {linkedCount === 1 ? 'score' : 'scores'}
                    </strong>{' '}
                    from Firestore and local state.
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setExamToDelete(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmDeleteExam}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold shadow-xs cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Exam &amp; Results</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* CONFIRM DELETE STUDENT EXAM RESULT MODAL */}
      {scoreDeleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Delete Student Exam Result"
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
          onClick={() => setScoreDeleteTarget(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-rose-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-5 h-5" />
                <div>
                  <h3 className="text-sm font-bold">Delete Student Exam Result</h3>
                  <p className="text-xs text-rose-100">{scoreDeleteTarget.examName}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setScoreDeleteTarget(null)}
                className="text-white/80 hover:text-white cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                Are you sure you want to delete the recorded exam result for{' '}
                <strong className="text-slate-900 dark:text-white">{scoreDeleteTarget.studentName}</strong>?
              </p>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-500">Subject:</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {scoreDeleteTarget.subjectLabel}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Recorded Score:</span>
                  <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                    {scoreDeleteTarget.marksSummary}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setScoreDeleteTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteScore}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold shadow-xs cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Result</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
