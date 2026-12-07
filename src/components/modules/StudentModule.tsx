import React, { useState, useMemo, useEffect } from 'react';
import { useEMS } from '../../context/EMSContext';
import { useAuth } from '../../context/AuthContext';
import { Student } from '../../types';
import {
  estimateDataUrlBinaryBytes,
  MAX_IMAGE_UPLOAD_BYTES,
  MAX_IMAGE_UPLOAD_KB,
  validateImageUploadFile,
} from '../../utils/imageUploadPolicy';
import {
  GraduationCap,
  Users,
  Search,
  Filter,
  Download,
  Upload,
  UserPlus,
  ArrowUpDown,
  Phone,
  Mail,
  ShieldAlert,
  Calendar,
  CalendarCheck,
  BookOpen,
  FileText,
  Printer,
  ChevronRight,
  X,
  CheckCircle2,
  AlertCircle,
  Eye,
  Plus,
  FolderOpen,
  CreditCard,
  History,
  Camera,
  Pencil,
  ArrowLeft,
  Trash2,
  Image as ImageIcon,
  User,
  MapPin,
  FileDown,
  FileType,
  Copy,
  Check,
  ChevronDown,
  MoreVertical,
  MessageCircle,
  QrCode,
  AlertTriangle,
  Archive,
} from 'lucide-react';
import {
  calculateAttendanceStats,
  exportToCsv,
  calculateGrade,
  formatPKR,
  getLocalISODate,
  getInvoicePeriodMetrics,
  buildTranscriptAcademicSummary,
  formatStudentDisplayName,
  formatTranscriptSerialNumber,
  getInstitutionCrestInitials,
  formatClassTeacherSignatureTitle,
  getStudentEnrolledSubjects,
} from '../../utils/academicCalculations';
import {
  printReportCardDocument,
  downloadReportCardPDF,
  downloadReportCardImage,
} from '../../utils/reportCardExporter';
import {
  createStarterTemplates,
  downloadCustomTemplateImage,
  downloadCustomTemplatePdf,
  printCustomDocumentTemplate,
  TemplateRenderDataContext,
} from '../../utils/customTemplateRenderer';
import { CustomTemplatePreview } from '../common/CustomTemplatePreview';

interface StudentModuleProps {
  initialStudentId?: string;
  onSelectStudent?: (id: string) => void;
}

export const StudentModule: React.FC<StudentModuleProps> = ({ initialStudentId }) => {
  const {
    students,
    staff,
    classes,
    addClass,
    assignClassInCharge,
    enrollStudent,
    updateStudent,
    archiveStudent,
    deleteStudent,
    currentRole,
    currentInstitution,
    bulkImportStudents,
    attendance,
    feeInvoices,
    classFeeStructures,
    selectedFeeMonth,
    sessionStartYear,
    sessionStartMonth,
    autoLateFineEnabled,
    lateFineRate,
    examScores,
    exams,
    gradingPreset,
    customBoundaries,
    generateUniqueEntityId,
    getInstitutionNumber,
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

  const currentSchoolNumber = useMemo(
    () => getInstitutionNumber(currentInstitution.id),
    [getInstitutionNumber, currentInstitution.id]
  );

  const nextAutoStudentId = useMemo(
    () => generateUniqueEntityId('STU', currentInstitution.id),
    [generateUniqueEntityId, currentInstitution.id, students.length]
  );

  const [quickClassModalOpen, setQuickClassModalOpen] = useState(false);
  const [quickClassName, setQuickClassName] = useState('');
  const [quickClassRoom, setQuickClassRoom] = useState('Room 101');
  const [quickClassCapacity, setQuickClassCapacity] = useState(40);
  const [quickClassTeacherId, setQuickClassTeacherId] = useState('');

  const { createStudentUser, deleteUserAccountByMatch } = useAuth();
  const [createdStudentCreds, setCreatedStudentCreds] = useState<{
    fullName: string;
    rollId: string;
    accessCode: string;
    className: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);
  const [studentToDelete, setStudentToDelete] = useState<Student | null>(null);
  const [isDeletingStudent, setIsDeletingStudent] = useState(false);

  // Requirement 2: Edit profile and New Admission only accessible to institutional admin and registrar
  const canManageAdmissionsAndProfiles =
    currentRole === 'institution_admin' || currentRole === 'registrar' || currentRole === 'super_admin';

  // Permanent deletion restricted strictly to Campus Admin / Super Admin
  const canPermanentlyDeleteStudent =
    currentRole === 'institution_admin' || currentRole === 'super_admin';

  const handleConfirmDeleteStudent = async () => {
    if (!studentToDelete || isDeletingStudent) return;
    const target = studentToDelete;
    setIsDeletingStudent(true);
    try {
      const res = deleteStudent(target.id);
      if (res.success) {
        await deleteUserAccountByMatch({
          studentId: target.id,
          rollId: target.rollId,
          loginId: target.rollId,
          institutionId: target.institutionId,
        });
        if (selectedStudentId === target.id) {
          setSelectedStudentId(null);
          setViewMode('directory');
        }
        setStudentToDelete(null);
      }
    } finally {
      setIsDeletingStudent(false);
    }
  };

  // Active view: 'directory' | 'class_cards' | 'profile'
  const [viewMode, setViewMode] = useState<'directory' | 'class_cards' | 'profile'>(
    initialStudentId ? 'profile' : 'directory'
  );
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(
    initialStudentId || (students.length > 0 ? students[0].id : null)
  );

  // Class structure selected class
  const [selectedClassFilter, setSelectedClassFilter] = useState<string>('All');
  const [classRosterSortBy, setClassRosterSortBy] = useState<'name' | 'roll' | 'date'>('name');

  // Master Table Search, Filters & Pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Active' | 'Archived'>('Active');
  const [programFilter, setProgramFilter] = useState<string>('All');
  const [directoryPage, setDirectoryPage] = useState(1);
  const STUDENTS_PER_PAGE = 25;

  // Modals
  const [admissionModalOpen, setAdmissionModalOpen] = useState(false);
  const [isAdmitting, setIsAdmitting] = useState(false);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [csvInput, setCsvInput] = useState('');
  const [guardianModalStudent, setGuardianModalStudent] = useState<Student | null>(null);
  const [reportCardModalOpen, setReportCardModalOpen] = useState(false);
  const [transcriptActionNotice, setTranscriptActionNotice] = useState<string | null>(null);

  // Profile Active Tab (Anchored to Header Card: Overview & Bio, Attendance, Academic & Grades, Fee Ledger, Documents & ID)
  const [profileTab, setProfileTab] = useState<'overview' | 'attendance' | 'academics' | 'fees' | 'documents'>('overview');
  const [exportDropdownOpen, setExportDropdownOpen] = useState(false);
  const [moreOptionsOpen, setMoreOptionsOpen] = useState(false);
  const [copiedRoll, setCopiedRoll] = useState(false);

  const handleCopyRoll = (rollId: string) => {
    navigator.clipboard.writeText(rollId);
    setCopiedRoll(true);
    setTimeout(() => setCopiedRoll(false), 2000);
  };

  // New Student Admission Form state (Comprehensive: all fields from Edit Profile)
  const [admName, setAdmName] = useState('');
  const [admRoll, setAdmRoll] = useState('');
  const [admClass, setAdmClass] = useState('Grade 10-A');
  const [admSection, setAdmSection] = useState('A');
  const [admTeacher, setAdmTeacher] = useState('');
  const [admGender, setAdmGender] = useState<'Male' | 'Female' | 'Other'>('Female');
  const [admDob, setAdmDob] = useState('2010-05-18');
  const [admBlood, setAdmBlood] = useState('O+');
  const [admAddress, setAdmAddress] = useState('');
  const [admStatus, setAdmStatus] = useState<'Active' | 'Archived' | 'Suspended'>('Active');
  const [admAvatar, setAdmAvatar] = useState('');
  const [admGuardianName, setAdmGuardianName] = useState('');
  const [admGuardianRelation, setAdmGuardianRelation] = useState<'Father' | 'Mother' | 'Guardian' | 'Other'>('Mother');
  const [admGuardianPhone, setAdmGuardianPhone] = useState('');
  const [admGuardianEmail, setAdmGuardianEmail] = useState('');
  const [admGuardianOccupation, setAdmGuardianOccupation] = useState('');
  const [admGuardianAddress, setAdmGuardianAddress] = useState('');
  const [admSameAddress, setAdmSameAddress] = useState(true);

  // Editable Guardian State in Profile
  const [editingGuardian, setEditingGuardian] = useState(false);
  const [editGName, setEditGName] = useState('');
  const [editGPhone, setEditGPhone] = useState('');
  const [editGEmail, setEditGEmail] = useState('');
  const [editGOccupation, setEditGOccupation] = useState('');

  // Edit Profile Modal State
  const [editProfileModalOpen, setEditProfileModalOpen] = useState(false);
  const [editFullName, setEditFullName] = useState('');
  const [editRollId, setEditRollId] = useState('');
  const [editClass, setEditClass] = useState('');
  const [editSection, setEditSection] = useState('A');
  const [editTeacher, setEditTeacher] = useState('');
  const [editGender, setEditGender] = useState<'Male' | 'Female' | 'Other'>('Male');
  const [editDob, setEditDob] = useState('');
  const [editBloodGroup, setEditBloodGroup] = useState('O+');
  const [editAddress, setEditAddress] = useState('');
  const [editStatus, setEditStatus] = useState<'Active' | 'Archived' | 'Suspended'>('Active');
  const [editAvatar, setEditAvatar] = useState<string>('');
  const [editGuardianName, setEditGuardianName] = useState('');
  const [editGuardianRelation, setEditGuardianRelation] = useState<'Father' | 'Mother' | 'Guardian' | 'Other'>('Father');
  const [editGuardianPhone, setEditGuardianPhone] = useState('');
  const [editGuardianEmail, setEditGuardianEmail] = useState('');
  const [editGuardianOccupation, setEditGuardianOccupation] = useState('');
  const [editGuardianAddress, setEditGuardianAddress] = useState('');
  const [editSameAddress, setEditSameAddress] = useState(true);

  // Selected student entity
  const activeStudent = useMemo(() => {
    return students.find(s => s.id === selectedStudentId) || students[0];
  }, [students, selectedStudentId]);

  const isProvidedEmail = (val?: string | null): boolean => {
    if (!val) return false;
    const trimmed = val.trim().toLowerCase();
    if (!trimmed || trimmed === 'null' || trimmed === 'not provided') return false;
    if (trimmed === 'parent@example.com' || trimmed.endsWith('@example.com')) return false;
    return true;
  };

  const isAssignedTeacherName = (val?: string | null): boolean => {
    if (!val) return false;
    const trimmed = val.trim().toLowerCase();
    if (
      !trimmed ||
      trimmed === 'unassigned' ||
      trimmed === 'not assigned' ||
      trimmed === 'not assigned yet' ||
      trimmed === 'faculty in-charge' ||
      trimmed === 'none' ||
      trimmed === 'null' ||
      trimmed === '-'
    ) {
      return false;
    }
    return true;
  };

  const getSectionInChargeFromClass = React.useCallback(
    (className: string, sectionCode: string): string => {
      const targetClass = classes.find(c => c.name === className);
      if (!targetClass) return 'Not assigned yet';
      const normalizeSec = (val: string) =>
        (val || '').replace(/^section\s+/i, '').trim().toLowerCase();
      const matchedSec = (targetClass.sections || []).find(
        s => normalizeSec(s.name) === normalizeSec(sectionCode)
      );
      if (matchedSec && isAssignedTeacherName(matchedSec.inChargeName)) {
        return matchedSec.inChargeName!.trim();
      }
      return 'Not assigned yet';
    },
    [classes]
  );

  const getStudentClassInCharge = React.useCallback(
    (student: Student): string => {
      const targetClass = classes.find(c => c.name === student.className);
      if (targetClass && targetClass.sections && targetClass.sections.length > 0) {
        const normalizeSec = (val: string) =>
          (val || '').replace(/^section\s+/i, '').trim().toLowerCase();
        const matchedSec = targetClass.sections.find(
          s => normalizeSec(s.name) === normalizeSec(student.section)
        );
        if (matchedSec) {
          return isAssignedTeacherName(matchedSec.inChargeName)
            ? matchedSec.inChargeName!.trim()
            : 'Not assigned yet';
        }
      }
      if (isAssignedTeacherName(student.classTeacherName)) {
        return student.classTeacherName.trim();
      }
      return 'Not assigned yet';
    },
    [classes]
  );

  // Auto-select Class & Section In-Charge when New Admission modal opens or class/section changes
  React.useEffect(() => {
    if (!admissionModalOpen) return;
    if (classes.length > 0 && !classes.some(c => c.name === admClass)) {
      const firstClass = classes[0];
      const firstSec =
        firstClass.sections && firstClass.sections.length > 0
          ? firstClass.sections[0].name.replace(/^section\s+/i, '').trim() || 'A'
          : 'A';
      setAdmClass(firstClass.name);
      setAdmSection(firstSec);
      setAdmTeacher(getSectionInChargeFromClass(firstClass.name, firstSec));
      return;
    }
    setAdmTeacher(getSectionInChargeFromClass(admClass, admSection));
  }, [admissionModalOpen, admClass, admSection, classes, getSectionInChargeFromClass]);

  // Auto-select Class & Section In-Charge when Edit Profile class/section changes
  React.useEffect(() => {
    if (!editProfileModalOpen || !editClass) return;
    setEditTeacher(getSectionInChargeFromClass(editClass, editSection));
  }, [editProfileModalOpen, editClass, editSection, getSectionInChargeFromClass]);

  // Sync guardian edit form
  React.useEffect(() => {
    if (activeStudent) {
      setEditGName(activeStudent.guardian.name);
      setEditGPhone(activeStudent.guardian.phone);
      setEditGEmail(isProvidedEmail(activeStudent.guardian.email) ? activeStudent.guardian.email : '');
      setEditGOccupation(activeStudent.guardian.occupation);
    }
  }, [activeStudent]);

  // Filtered Master Table Students (strictly isolated to currentInstitution)
  const filteredStudents = useMemo(() => {
    return students.filter(s => {
      if (!currentInstitution.id || s.institutionId !== currentInstitution.id) {
        return false;
      }
      const q = searchQuery.toLowerCase().trim();
      const matchSearch =
        !q ||
        s.fullName.toLowerCase().includes(q) ||
        s.rollId.toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q);

      const matchStatus = statusFilter === 'All' || s.enrollmentStatus === statusFilter;
      const matchClass = selectedClassFilter === 'All' || s.className === selectedClassFilter;

      return matchSearch && matchStatus && matchClass;
    });
  }, [students, currentInstitution.id, searchQuery, statusFilter, selectedClassFilter]);

  const totalDirectoryPages = Math.max(1, Math.ceil(filteredStudents.length / STUDENTS_PER_PAGE));
  const safeDirectoryPage = Math.min(directoryPage, totalDirectoryPages);

  useEffect(() => {
    setDirectoryPage(1);
  }, [searchQuery, statusFilter, selectedClassFilter, currentInstitution.id]);

  useEffect(() => {
    if (directoryPage > totalDirectoryPages) {
      setDirectoryPage(totalDirectoryPages);
    }
  }, [directoryPage, totalDirectoryPages]);

  const paginatedStudents = useMemo(() => {
    const startIdx = (safeDirectoryPage - 1) * STUDENTS_PER_PAGE;
    return filteredStudents.slice(startIdx, startIdx + STUDENTS_PER_PAGE);
  }, [filteredStudents, safeDirectoryPage]);

  // Dismiss active modals on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (createdStudentCreds) setCreatedStudentCreds(null);
      else if (reportCardModalOpen) setReportCardModalOpen(false);
      else if (editProfileModalOpen) setEditProfileModalOpen(false);
      else if (guardianModalStudent) setGuardianModalStudent(null);
      else if (quickClassModalOpen) setQuickClassModalOpen(false);
      else if (csvModalOpen) setCsvModalOpen(false);
      else if (admissionModalOpen) setAdmissionModalOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    createdStudentCreds,
    reportCardModalOpen,
    editProfileModalOpen,
    guardianModalStudent,
    quickClassModalOpen,
    csvModalOpen,
    admissionModalOpen,
  ]);

  // Class Roster with sorting
  const classRosterStudents = useMemo(() => {
    const list = students.filter(s => selectedClassFilter === 'All' || s.className === selectedClassFilter);
    return [...list].sort((a, b) => {
      if (classRosterSortBy === 'roll') return a.rollId.localeCompare(b.rollId);
      if (classRosterSortBy === 'date') return b.enrollmentDate.localeCompare(a.enrollmentDate);
      return a.fullName.localeCompare(b.fullName);
    });
  }, [students, selectedClassFilter, classRosterSortBy]);

  // Export to CSV Feature 5
  const handleExportCsv = () => {
    const headers = ['Full Name', 'Roll ID', 'Class', 'Section', 'Gender', 'DOB', 'Blood Group', 'Status', 'Guardian Name', 'Guardian Phone', 'Guardian Email'];
    const rows = filteredStudents.map(s => [
      s.fullName,
      s.rollId,
      s.className,
      s.section,
      s.gender,
      s.dob,
      s.bloodGroup,
      s.enrollmentStatus,
      s.guardian.name,
      s.guardian.phone,
      s.guardian.email,
    ]);
    exportToCsv(`Students_Directory_${getLocalISODate()}`, headers, rows);
  };

  // Bulk CSV Import Simulator
  const handleBulkImport = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageAdmissionsAndProfiles) return;
    if (!csvInput.trim()) return;

    const res = bulkImportStudents(csvInput);
    if (res.count > 0) {
      setCsvInput('');
      setCsvModalOpen(false);
    }
  };

  // Admission Submit (Only Institutional Admin & Registrar)
  const handleAdmissionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageAdmissionsAndProfiles || isAdmitting) return;
    if (!admName.trim()) return;

    setIsAdmitting(true);
    try {
      const resolvedSectionInCharge = getSectionInChargeFromClass(admClass, admSection);
      const resolvedGrdAddress = admSameAddress
        ? admAddress.trim() || 'Sector F-7/2, Islamabad'
        : admGuardianAddress.trim() || admAddress.trim() || 'Sector F-7/2, Islamabad';

      const result = enrollStudent({
        fullName: admName.trim(),
        rollId: undefined,
        className: admClass,
        section: admSection,
        classTeacherName: isAssignedTeacherName(admTeacher)
          ? admTeacher.trim()
          : resolvedSectionInCharge,
        gender: admGender,
        dob: admDob,
        bloodGroup: admBlood,
        address: admAddress.trim() || 'Sector F-7/2, Islamabad',
        enrollmentStatus: admStatus,
        avatar: admAvatar.trim() ? admAvatar.trim() : undefined,
        guardian: {
          id: 'grd-' + Date.now(),
          name: admGuardianName.trim() || 'Primary Parent',
          relation: admGuardianRelation,
          phone: admGuardianPhone.trim(),
          email: admGuardianEmail.trim() || '',
          occupation: admGuardianOccupation.trim() || '',
          emergencyContact: true,
          address: resolvedGrdAddress,
        },
      });

      if (result.success) {
        // Register Unique Login Profile for Student with generated one-time Access Code
        const studentAccountRes = await createStudentUser({
          fullName: admName.trim(),
          rollId: result.rollId,
          institutionId: currentInstitution.id,
          email: admGuardianEmail.trim() ? `student.${result.rollId.toLowerCase()}@ems.edu` : undefined,
        });

        if (studentAccountRes.success && studentAccountRes.accessCode) {
          setCreatedStudentCreds({
            fullName: admName.trim(),
            rollId: result.rollId,
            accessCode: studentAccountRes.accessCode,
            className: admClass,
          });
        } else {
          addToast({
            type: 'warning',
            title: 'Portal Login Not Provisioned',
            message:
              studentAccountRes.error ||
              `Student ${result.rollId} was enrolled, but portal credentials could not be provisioned automatically.`,
          });
        }

        setSelectedStudentId(result.studentId);
        setViewMode('profile');
        setAdmissionModalOpen(false);
        // Reset form
        setAdmName('');
        setAdmRoll('');
        setAdmAddress('');
        setAdmAvatar('');
        setAdmTeacher('');
        setAdmGuardianName('');
        setAdmGuardianPhone('');
        setAdmGuardianEmail('');
        setAdmGuardianOccupation('');
        setAdmGuardianAddress('');
        setAdmSameAddress(true);
      }
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Admission Failed',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to complete student admission. Please try again.',
      });
    } finally {
      setIsAdmitting(false);
    }
  };

  // Save edited guardian
  const handleSaveGuardian = () => {
    if (!canManageAdmissionsAndProfiles || !activeStudent) return;
    updateStudent(activeStudent.id, {
      guardian: {
        ...activeStudent.guardian,
        name: editGName,
        phone: editGPhone,
        email: editGEmail,
        occupation: editGOccupation,
      },
    });
    setEditingGuardian(false);
  };

  // Open Edit Profile Modal (Only Institutional Admin & Registrar)
  const handleOpenEditModal = (student: Student) => {
    if (!canManageAdmissionsAndProfiles) return;
    setEditFullName(student.fullName);
    setEditRollId(student.rollId);
    setEditClass(student.className);
    setEditSection(student.section);
    setEditTeacher(getStudentClassInCharge(student));
    setEditGender(student.gender);
    setEditDob(student.dob);
    setEditBloodGroup(student.bloodGroup);
    setEditAddress(student.address);
    setEditStatus(student.enrollmentStatus);
    setEditAvatar(student.avatar || '');
    setEditGuardianName(student.guardian?.name || '');
    setEditGuardianRelation(student.guardian?.relation || 'Father');
    setEditGuardianPhone(student.guardian?.phone || '');
    setEditGuardianEmail(
      isProvidedEmail(student.guardian?.email) ? student.guardian.email : ''
    );
    setEditGuardianOccupation(student.guardian?.occupation || '');
    setEditGuardianAddress(student.guardian?.address || student.address || '');
    setEditSameAddress(
      !student.guardian?.address || student.guardian.address === student.address
    );
    setEditProfileModalOpen(true);
  };

  // Save full profile edits (Only Institutional Admin & Registrar)
  const handleSaveEditProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageAdmissionsAndProfiles || !activeStudent) return;
    const nextClass = editClass || activeStudent.className;
    const nextSection = editSection || activeStudent.section;
    const resolvedSectionInCharge = getSectionInChargeFromClass(nextClass, nextSection);
    const resolvedGrdAddress = editSameAddress
      ? editAddress.trim() || activeStudent.address
      : editGuardianAddress.trim() || editAddress.trim() || activeStudent.address;

    updateStudent(activeStudent.id, {
      fullName: editFullName.trim() || activeStudent.fullName,
      rollId: editRollId.trim() || activeStudent.rollId,
      className: nextClass,
      section: nextSection,
      classTeacherName: isAssignedTeacherName(editTeacher)
        ? editTeacher.trim()
        : resolvedSectionInCharge,
      gender: editGender,
      dob: editDob || activeStudent.dob,
      bloodGroup: editBloodGroup || activeStudent.bloodGroup,
      address: editAddress || activeStudent.address,
      enrollmentStatus: editStatus,
      avatar: editAvatar.trim() ? editAvatar.trim() : undefined,
      guardian: {
        ...activeStudent.guardian,
        name: editGuardianName.trim() || activeStudent.guardian.name,
        relation: editGuardianRelation,
        phone: editGuardianPhone.trim() || activeStudent.guardian.phone,
        email: editGuardianEmail.trim() || '',
        occupation: editGuardianOccupation.trim(),
        address: resolvedGrdAddress,
      },
    });
    setEditProfileModalOpen(false);
  };

  // Shared photo upload validator & canvas compressor (allowlist PNG/JPEG/WebP, strictly <=100KB)
  const validateAndCompressPhotoFile = (file: File, onSuccess: (compressedDataUrl: string) => void) => {
    const validation = validateImageUploadFile(file);
    if (!validation.valid) {
      addToast({
        type: 'error',
        title: validation.title,
        message: validation.message,
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawDataUrl) return;
      const img = new Image();
      img.onload = () => {
        const maxDim = 512;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          addToast({
            type: 'error',
            title: 'Image Processing Failed',
            message: 'Unable to initialize canvas compressor for the selected image.',
          });
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        let compressed = canvas.toDataURL('image/jpeg', 0.8);
        if (estimateDataUrlBinaryBytes(compressed) > MAX_IMAGE_UPLOAD_BYTES) {
          compressed = canvas.toDataURL('image/jpeg', 0.65);
        }
        if (estimateDataUrlBinaryBytes(compressed) > MAX_IMAGE_UPLOAD_BYTES) {
          compressed = canvas.toDataURL('image/jpeg', 0.5);
        }
        if (estimateDataUrlBinaryBytes(compressed) > MAX_IMAGE_UPLOAD_BYTES) {
          addToast({
            type: 'error',
            title: 'Image Exceeds 100 KB Limit',
            message: `Processed photo still exceeds ${MAX_IMAGE_UPLOAD_KB} KB. Please choose a smaller image.`,
          });
          return;
        }
        onSuccess(compressed);
      };
      img.onerror = () => {
        addToast({
          type: 'error',
          title: 'Invalid Image File',
          message: 'Could not decode the selected image file.',
        });
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  // Handle direct file upload for profile image
  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canManageAdmissionsAndProfiles) return;
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeStudent) return;
    validateAndCompressPhotoFile(file, compressed => {
      updateStudent(activeStudent.id, { avatar: compressed });
      setEditAvatar(compressed);
    });
  };

  // Pre-indexed Maps for O(1) per-student directory lookups
  const attendanceByStudentMap = useMemo(() => {
    const map = new Map<string, typeof attendance>();
    attendance.forEach(a => {
      const arr = map.get(a.targetId);
      if (arr) arr.push(a);
      else map.set(a.targetId, [a]);
    });
    return map;
  }, [attendance]);

  const invoicesByStudentMap = useMemo(() => {
    const map = new Map<string, typeof feeInvoices>();
    feeInvoices.forEach(inv => {
      const arr = map.get(inv.studentId);
      if (arr) arr.push(inv);
      else map.set(inv.studentId, [inv]);
    });
    return map;
  }, [feeInvoices]);

  const classFeeStructureMap = useMemo(() => {
    const map = new Map<string, typeof classFeeStructures[number]>();
    classFeeStructures.forEach(cs => {
      map.set(cs.className, cs);
    });
    return map;
  }, [classFeeStructures]);

  // Per-student active calculations
  const studentAttendanceRecords = useMemo(() => {
    return activeStudent ? attendanceByStudentMap.get(activeStudent.id) || [] : [];
  }, [attendanceByStudentMap, activeStudent]);

  const studentAttendanceStats = useMemo(() => {
    return calculateAttendanceStats(studentAttendanceRecords);
  }, [studentAttendanceRecords]);

  const getStudentFeeSummary = (studentId: string) => {
    const invs = invoicesByStudentMap.get(studentId) || [];
    if (invs.length === 0) {
      return {
        hasInvoices: false,
        totalNet: 0,
        totalPaid: 0,
        pendingBalance: 0,
        status: 'No Invoices' as const,
      };
    }

    let totalNet = 0;
    let totalPaid = 0;
    let pendingBalance = 0;
    let hasOverdue = false;
    let hasPending = false;

    invs.forEach(inv => {
      const classStructure = classFeeStructureMap.get(inv.className);
      const m = getInvoicePeriodMetrics(inv, selectedFeeMonth, {
        autoLateFineEnabled,
        lateFineRate,
        classFeeStructure: classStructure,
        sessionStartYear,
        sessionStartMonth,
      });
      totalNet += m.billedAmount;
      totalPaid += m.paidAmount;
      pendingBalance += m.pendingAmount;
      if (m.status === 'Overdue' && m.pendingAmount > 0) {
        hasOverdue = true;
      }
      if (m.pendingAmount > 0) {
        hasPending = true;
      }
    });

    let status: 'Paid' | 'Pending' | 'Partial' | 'Overdue' = 'Paid';
    if (pendingBalance > 0 || hasPending) {
      if (hasOverdue) {
        status = 'Overdue';
      } else if (totalPaid > 0) {
        status = 'Partial';
      } else {
        status = 'Pending';
      }
    }

    return {
      hasInvoices: true,
      totalNet,
      totalPaid,
      pendingBalance,
      status,
    };
  };

  const studentFeeInvoices = useMemo(() => {
    return activeStudent ? invoicesByStudentMap.get(activeStudent.id) || [] : [];
  }, [invoicesByStudentMap, activeStudent]);

  const activeStudentFeeSummary = useMemo(() => {
    return activeStudent ? getStudentFeeSummary(activeStudent.id) : null;
  }, [invoicesByStudentMap, classFeeStructureMap, activeStudent, selectedFeeMonth, autoLateFineEnabled, lateFineRate, sessionStartYear, sessionStartMonth]);

  const studentExamScores = useMemo(() => {
    return activeStudent ? examScores.filter(s => s.studentId === activeStudent.id) : [];
  }, [examScores, activeStudent]);

  const studentEnrolledSubjects = useMemo(() => {
    if (!activeStudent) return [];
    return getStudentEnrolledSubjects(activeStudent, classes, exams, studentExamScores);
  }, [activeStudent, classes, exams, studentExamScores]);

  const studentTranscriptSummary = useMemo(() => {
    if (!activeStudent) return null;
    return buildTranscriptAcademicSummary(
      studentExamScores,
      exams,
      gradingPreset,
      studentEnrolledSubjects,
      customBoundaries
    );
  }, [activeStudent, studentExamScores, exams, gradingPreset, studentEnrolledSubjects, customBoundaries]);

  return (
    <div className="space-y-5">
      {/* Top Header */}
      <div className="pb-4 border-b border-slate-200 dark:border-slate-800 space-y-4">
        {/* Requirement 6: Big and Centered Title */}
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100 text-center tracking-tight pt-1">
          Student Information & Admissions
        </h1>

        {/* View Switchers and Tools Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Dual Browse Views Switcher */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setViewMode('directory')}
              className={`px-3.5 py-1.5 rounded-md font-semibold transition-colors cursor-pointer min-h-[34px] ${
                viewMode === 'directory'
                  ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Master Directory
            </button>
          </div>

          {/* Feature 5: CSV Tools & New Admission */}
          <div className="flex items-center gap-1.5">
            {canManageAdmissionsAndProfiles && (
              <button
                type="button"
                onClick={() => setAdmissionModalOpen(true)}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-colors cursor-pointer min-h-[36px] flex items-center gap-1.5 shadow-xs"
                title="Register New Student Admission (Institutional Admin & Registrar)"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>New Admission</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleExportCsv}
              className="p-2 sm:px-3 sm:py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors cursor-pointer min-h-[36px] flex items-center gap-1.5 shadow-xs"
              title="Export Filtered CSV"
              aria-label="Export Filtered CSV"
            >
              <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span className="hidden sm:inline">Export CSV</span>
            </button>
            {canManageAdmissionsAndProfiles && (
              <button
                type="button"
                onClick={() => setCsvModalOpen(true)}
                className="p-2 sm:px-3 sm:py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors cursor-pointer min-h-[36px] flex items-center gap-1.5 shadow-xs"
                title="Bulk CSV Import Simulator"
                aria-label="Bulk CSV Import Simulator"
              >
                <Upload className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                <span className="hidden sm:inline">Bulk CSV</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* VIEW 1: MASTER STUDENT DETAIL DIRECTORY TABLE */}
      {viewMode === 'directory' && (
        <div className="space-y-4">
          {/* Search and Filters Bar */}
          <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search by student name, roll ID, or class..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 min-h-[44px]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {/* Class Filter */}
              <div className="flex items-center gap-1.5">
                <span className="text-slate-400 dark:text-slate-500 font-medium">Class:</span>
                <select
                  value={selectedClassFilter}
                  onChange={e => setSelectedClassFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 min-h-[44px] cursor-pointer"
                >
                  <option value="All">All Classes</option>
                  {classes.map(c => (
                    <option key={c.id} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>

              {/* Status Filter */}
              <div className="flex items-center gap-1.5">
                <span className="text-slate-400 dark:text-slate-500 font-medium">Status:</span>
                <select
                  value={statusFilter}
                  onChange={e => setStatusFilter(e.target.value as any)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 min-h-[44px] cursor-pointer"
                >
                  <option value="All">All Statuses</option>
                  <option value="Active">Active</option>
                  <option value="Archived">Archived</option>
                </select>
              </div>
            </div>
          </div>

          {/* Master Table */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs divide-y divide-slate-200 dark:divide-slate-800 min-w-[900px]">
                <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3 px-4">Student & Roll ID</th>
                    <th className="py-3 px-3">Class & Sec</th>
                    <th className="py-3 px-3">Class Teacher</th>
                    <th className="py-3 px-3">Gender / DOB</th>
                    <th className="py-3 px-3">Blood Grp</th>
                    <th className="py-3 px-3">Attendance</th>
                    <th className="py-3 px-3">Academic Hist.</th>
                    <th className="py-3 px-3">Fee Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredStudents.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-400 dark:text-slate-500">
                        No students found matching your search and filter criteria.
                      </td>
                    </tr>
                  ) : (
                    paginatedStudents.map(student => {
                      const attRecords = attendanceByStudentMap.get(student.id) || [];
                      const att = calculateAttendanceStats(attRecords);
                      const feeSum = getStudentFeeSummary(student.id);

                      return (
                        <tr key={student.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60 transition-colors">
                          <td className="py-3 px-4">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedStudentId(student.id);
                                setViewMode('profile');
                              }}
                              className="text-left font-semibold text-slate-900 dark:text-slate-100 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer flex items-center gap-2"
                            >
                              <div className="w-8 h-8 rounded-full overflow-hidden bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/60 flex items-center justify-center font-bold text-indigo-700 dark:text-indigo-300 text-xs shrink-0">
                                {student.avatar ? (
                                  <img src={student.avatar} alt={student.fullName} className="w-full h-full object-cover" />
                                ) : (
                                  formatStudentDisplayName(student.fullName).charAt(0)
                                )}
                              </div>
                              <div>
                                <div className="leading-tight">{formatStudentDisplayName(student.fullName)}</div>
                                <div className="text-[11px] font-mono text-slate-400 dark:text-slate-500 font-normal">
                                  {student.rollId}
                                </div>
                              </div>
                            </button>
                          </td>
                          <td className="py-3 px-3">
                            <span className="font-medium text-slate-800 dark:text-slate-200">{student.className}</span>
                            <span className="text-slate-400 dark:text-slate-500 ml-1">({student.section})</span>
                          </td>
                          <td className="py-3 px-3 text-slate-600 dark:text-slate-400">
                            {(() => {
                              const resolved = getStudentClassInCharge(student);
                              return resolved === 'Not assigned yet' ? (
                                <span className="italic text-slate-400 dark:text-slate-500">Not assigned yet</span>
                              ) : (
                                <span className="font-medium text-slate-700 dark:text-slate-300">{resolved}</span>
                              );
                            })()}
                          </td>
                          <td className="py-3 px-3 text-slate-600 dark:text-slate-400">
                            <div>{student.gender}</div>
                            <div className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">{student.dob}</div>
                          </td>
                          <td className="py-3 px-3 font-mono font-medium text-slate-700 dark:text-slate-300">
                            {student.bloodGroup}
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-1.5">
                              <span className={`font-mono font-bold ${att.percentage >= 85 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                                {att.percentage}%
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-slate-600 dark:text-slate-400">
                            {student.academicHistory?.[0] ? (
                              <span className="font-semibold text-slate-800 dark:text-slate-200">
                                {student.academicHistory[0].grade} ({student.academicHistory[0].percentage}%)
                              </span>
                            ) : (
                              <span className="text-slate-400 dark:text-slate-500">Current</span>
                            )}
                          </td>
                          <td className="py-3 px-3">
                            {feeSum.hasInvoices ? (
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                                  feeSum.status === 'Paid'
                                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60'
                                    : feeSum.status === 'Overdue'
                                      ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800/60'
                                      : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800/60'
                                }`}
                              >
                                {feeSum.status}
                              </span>
                            ) : (
                              <span className="text-slate-400 dark:text-slate-500">No Invoices</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedStudentId(student.id);
                                  setViewMode('profile');
                                }}
                                className="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 text-xs font-semibold border border-indigo-200 dark:border-indigo-800/60 transition-colors cursor-pointer inline-flex items-center gap-1.5 shadow-xs"
                                title="View Student Profile"
                              >
                                <User className="w-3.5 h-3.5" />
                                <span>Profile</span>
                              </button>
                              {canPermanentlyDeleteStudent && (
                                <button
                                  type="button"
                                  onClick={() => setStudentToDelete(student)}
                                  className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 text-xs font-semibold border border-rose-200 dark:border-rose-800/60 transition-colors cursor-pointer inline-flex items-center gap-1 shadow-xs"
                                  title={`Permanently delete ${student.fullName}`}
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

            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>
                Showing{' '}
                {filteredStudents.length === 0
                  ? 0
                  : `${(safeDirectoryPage - 1) * STUDENTS_PER_PAGE + 1}-${Math.min(
                      safeDirectoryPage * STUDENTS_PER_PAGE,
                      filteredStudents.length
                    )}`}{' '}
                of {filteredStudents.length} filtered ({students.length} total students)
              </span>
              <div className="flex items-center gap-2">
                {totalDirectoryPages > 1 && (
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safeDirectoryPage <= 1}
                      onClick={() => setDirectoryPage(Math.max(1, safeDirectoryPage - 1))}
                      className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    >
                      Prev
                    </button>
                    <span className="font-mono text-[11px] px-1">
                      Page {safeDirectoryPage} / {totalDirectoryPages}
                    </span>
                    <button
                      type="button"
                      disabled={safeDirectoryPage >= totalDirectoryPages}
                      onClick={() => setDirectoryPage(Math.min(totalDirectoryPages, safeDirectoryPage + 1))}
                      className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    >
                      Next
                    </button>
                  </div>
                )}
                <span className="font-mono">{selectedClassFilter} filter active</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: CLASS STRUCTURE VIEW */}
      {viewMode === 'class_cards' && (
        <div className="space-y-6">
          {/* Class Structure Action Bar */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Campus Classes & Class In-Charge Assignment
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Create classes and assign a specific Teacher as Class In-Charge for each cohort.
              </p>
            </div>
            {canManageAdmissionsAndProfiles && (
              <button
                type="button"
                onClick={() => setQuickClassModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer self-start sm:self-auto"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add New Class</span>
              </button>
            )}
          </div>

          {/* Quick Add Class Modal */}
          {quickClassModalOpen && (
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
              onClick={() => setQuickClassModalOpen(false)}
            >
              <div
                className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md overflow-hidden"
                onClick={e => e.stopPropagation()}
              >
                <div className="p-4 bg-slate-900 dark:bg-slate-950 text-white flex items-center justify-between border-b border-slate-800">
                  <h3 className="text-sm font-bold">Create Class & Assign In-Charge</h3>
                  <button
                    type="button"
                    onClick={() => setQuickClassModalOpen(false)}
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <form
                  onSubmit={e => {
                    e.preventDefault();
                    if (!quickClassName.trim()) return;
                    const chosenTeacher = staff.find(s => s.id === quickClassTeacherId);
                    addClass({
                      institutionId: currentInstitution.id,
                      name: quickClassName.trim(),
                      program: currentInstitution.curriculum || 'National Curriculum Framework (NCF)',
                      room: quickClassRoom.trim() || 'Room 101',
                      capacity: Number(quickClassCapacity) || 40,
                      classTeacherId: chosenTeacher ? chosenTeacher.id : '',
                      classTeacherName: chosenTeacher ? chosenTeacher.fullName : 'Unassigned',
                      subjects: ['Mathematics', 'English', 'Science'],
                    });
                    setQuickClassName('');
                    setQuickClassTeacherId('');
                    setQuickClassModalOpen(false);
                  }}
                  className="p-5 space-y-3.5 text-xs"
                >
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Class Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={quickClassName}
                      onChange={e => setQuickClassName(e.target.value)}
                      placeholder="e.g. Grade 10-A"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Room</label>
                      <input
                        type="text"
                        value={quickClassRoom}
                        onChange={e => setQuickClassRoom(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Capacity</label>
                      <input
                        type="number"
                        value={quickClassCapacity}
                        onChange={e => setQuickClassCapacity(Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Assign Class In-Charge Teacher
                    </label>
                    <select
                      value={quickClassTeacherId}
                      onChange={e => setQuickClassTeacherId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    >
                      <option value="">— Select Teacher as Class In-Charge —</option>
                      {staff
                        .filter(s => s.roleType === 'Teaching' || s.authorities?.includes('teacher'))
                        .map(t => (
                          <option key={t.id} value={t.id}>
                            {t.fullName} ({t.loginId || t.staffId})
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setQuickClassModalOpen(false)}
                      className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
                    >
                      Create Class
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Class Cards Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {classes.map(c => {
              const count = students.filter(s => s.className === c.name).length;
              const isSelected = selectedClassFilter === c.name;

              return (
                <div
                  key={c.id}
                  onClick={() => setSelectedClassFilter(c.name)}
                  className={`p-4 rounded-xl border transition-all cursor-pointer ${
                    isSelected
                      ? 'border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/40 ring-2 ring-indigo-200 dark:ring-indigo-800 shadow-sm'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 shadow-xs'
                  }`}
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">{c.name}</h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{c.program}</p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 border border-slate-200 dark:border-slate-700">
                      {count} / {c.capacity}
                    </span>
                  </div>

                  <div
                    className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs space-y-1.5"
                    onClick={e => e.stopPropagation()}
                  >
                    <div className="text-slate-600 dark:text-slate-300 flex flex-col gap-1">
                      <span className="text-slate-400 dark:text-slate-500 text-[11px] font-medium">
                        Class In-Charge:
                      </span>
                      {canManageAdmissionsAndProfiles ? (
                        <select
                          value={c.classTeacherId || ''}
                          onChange={e => assignClassInCharge(c.id, e.target.value)}
                          className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-semibold text-xs cursor-pointer"
                        >
                          <option value="">— Assign In-Charge —</option>
                          {staff
                            .filter(s => s.roleType === 'Teaching' || s.authorities?.includes('teacher'))
                            .map(t => (
                              <option key={t.id} value={t.id}>
                                {t.fullName}
                              </option>
                            ))}
                        </select>
                      ) : (
                        <strong className="text-slate-800 dark:text-slate-200">
                          {c.classTeacherName || 'Unassigned'}
                        </strong>
                      )}
                    </div>
                    <div className="text-slate-600 dark:text-slate-300 flex items-center justify-between pt-1">
                      <span className="text-slate-400 dark:text-slate-500">Classroom:</span>
                      <span className="font-mono text-slate-700 dark:text-slate-300">{c.room}</span>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between text-[11px]">
                    <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
                      {isSelected ? '✓ Viewing Roster' : 'Click to View Roster'}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Structured Class Roster Table */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
            <div className="p-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Cohort Roster: {selectedClassFilter === 'All' ? 'All Classes' : selectedClassFilter}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Sortable cohort roster linked directly to attendance, marksheets, and guardian records.
                </p>
              </div>

              {/* Sort By controls */}
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-medium">Sort by:</span>
                <select
                  value={classRosterSortBy}
                  onChange={e => setClassRosterSortBy(e.target.value as any)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 min-h-[44px] cursor-pointer"
                >
                  <option value="name">Full Name (A-Z)</option>
                  <option value="roll">Roll Number</option>
                  <option value="date">Profile Added Date</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs divide-y divide-slate-200 dark:divide-slate-800">
                <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3 px-4 sm:px-6">Roll ID</th>
                    <th className="py-3 px-4">Student Name</th>
                    <th className="py-3 px-4">Class</th>
                    <th className="py-3 px-4">Attendance Rate</th>
                    <th className="py-3 px-4">Fee Balance</th>
                    <th className="py-3 px-4">Guardian Contact</th>
                    <th className="py-3 px-4 text-right">Profile</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {classRosterStudents.map(student => {
                    const att = calculateAttendanceStats(attendanceByStudentMap.get(student.id) || []);
                    const feeSum = getStudentFeeSummary(student.id);
                    const pendingFee = feeSum.pendingBalance;

                    return (
                      <tr key={student.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60 transition-colors">
                        <td className="py-3.5 px-4 sm:px-6 font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {student.rollId}
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-slate-900 dark:text-slate-100">
                          {student.fullName}
                        </td>
                        <td className="py-3.5 px-4 text-slate-600 dark:text-slate-400">
                          {student.className}
                        </td>
                        <td className="py-3.5 px-4 font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          {att.percentage}%
                        </td>
                        <td className="py-3.5 px-4 font-mono">
                          {!feeSum.hasInvoices ? (
                            <span className="text-slate-400 dark:text-slate-500 font-medium">No Invoices</span>
                          ) : pendingFee > 0 ? (
                            <span className="text-rose-600 dark:text-rose-400 font-bold">{formatPKR(pendingFee)} Pending</span>
                          ) : (
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium">PKR 0 (Settled)</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-slate-600 dark:text-slate-400">
                          <div>{student.guardian.name} ({student.guardian.relation})</div>
                          <div className="text-[11px] font-mono text-slate-400 dark:text-slate-500">{student.guardian.phone}</div>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedStudentId(student.id);
                              setViewMode('profile');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 text-xs font-semibold border border-indigo-200 dark:border-indigo-800/60 transition-colors cursor-pointer inline-flex items-center gap-1.5 shadow-xs"
                          >
                            <User className="w-3.5 h-3.5" />
                            <span>Profile</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 3: STUDENT PROFILE VIEW */}
      {viewMode === 'profile' && activeStudent && (
        <div className="space-y-6">
          {/* Back Navigation Bar */}
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setViewMode('directory')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer shadow-xs transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Directory</span>
            </button>
            <span className="text-xs text-slate-400 dark:text-slate-500 font-mono">
              Student ID: {activeStudent.id}
            </span>
          </div>

          {/* Top Header Card (Enterprise Redesign matching Image 2) */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-xs overflow-visible">
            {/* Top Row: Identity & Actions */}
            <div className="p-5 sm:p-6 flex flex-col md:flex-row md:items-start justify-between gap-5">
              {/* Left Identity: Avatar + Badges + Info + Data Chips */}
              <div className="flex items-start gap-4 sm:gap-5 min-w-0">
                {/* Rounded-Square Avatar with Camera Icon Button on Bottom-Right */}
                <div className="relative shrink-0">
                  <div className="w-18 h-18 sm:w-20 sm:h-20 rounded-2xl overflow-hidden bg-gradient-to-tr from-indigo-600 to-indigo-700 text-white flex items-center justify-center font-bold text-3xl shadow-sm border border-indigo-200 dark:border-indigo-800">
                    {activeStudent.avatar ? (
                      <img
                        src={activeStudent.avatar}
                        alt={activeStudent.fullName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      activeStudent.fullName.charAt(0)
                    )}
                  </div>
                  {/* Camera icon button on bottom-right corner */}
                  {canManageAdmissionsAndProfiles && (
                    <>
                      <label
                        htmlFor="student-avatar-corner-input"
                        className="absolute -bottom-1 -right-1 w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 shadow-md border border-slate-200 dark:border-slate-700 flex items-center justify-center cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-700 transition-transform active:scale-90"
                        title={`Change Student Photo (Max ${MAX_IMAGE_UPLOAD_KB} KB)`}
                      >
                        <Camera className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                      </label>
                      <input
                        id="student-avatar-corner-input"
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleImageUpload}
                        className="hidden"
                      />
                    </>
                  )}
                </div>

                {/* Details */}
                <div className="space-y-1.5 min-w-0">
                  {/* Name + Roll Badge + Status Pill */}
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                      {activeStudent.fullName}
                    </h2>
                    <button
                      type="button"
                      onClick={() => handleCopyRoll(activeStudent.rollId)}
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-mono font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
                      title="Click to copy Roll / Matric ID"
                    >
                      <span>{activeStudent.rollId}</span>
                      {copiedRoll ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3 text-slate-400" />
                      )}
                    </button>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border border-emerald-200/60">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                      <span>ACTIVE</span>
                    </span>
                  </div>

                  {/* Subtitle */}
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-normal">
                    {activeStudent.className} (Sec {activeStudent.section}) • Class In-Charge: {getStudentClassInCharge(activeStudent)} • Enrolled Sep 2024
                  </p>

                  {/* Data Chips Row */}
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                    <span className="px-3 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium border border-slate-200/60 dark:border-slate-700">
                      Attendance: <strong className="text-slate-900 dark:text-slate-100 font-semibold">{studentAttendanceStats.percentage}%</strong>
                    </span>
                    {activeStudentFeeSummary && (
                      <span
                        className={`px-3 py-1 rounded-md font-medium border flex items-center gap-1.5 ${
                          activeStudentFeeSummary.status === 'Paid'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200/60 dark:border-emerald-800/60'
                            : activeStudentFeeSummary.status === 'Overdue'
                              ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200/60 dark:border-rose-800/60'
                              : activeStudentFeeSummary.status === 'No Invoices'
                                ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200/60 dark:border-slate-700'
                                : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200/60 dark:border-amber-800/60'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            activeStudentFeeSummary.status === 'Paid'
                              ? 'bg-emerald-500'
                              : activeStudentFeeSummary.status === 'Overdue'
                                ? 'bg-rose-500'
                                : activeStudentFeeSummary.status === 'No Invoices'
                                  ? 'bg-slate-400'
                                  : 'bg-amber-500'
                          }`}
                        ></span>
                        <span>
                          Fees:{' '}
                          {activeStudentFeeSummary.status === 'Paid'
                            ? 'Paid'
                            : activeStudentFeeSummary.status === 'No Invoices'
                              ? 'No Invoices'
                              : `${activeStudentFeeSummary.status} (${formatPKR(activeStudentFeeSummary.pendingBalance)})`}
                        </span>
                      </span>
                    )}
                    <span className="px-3 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium border border-slate-200/60 dark:border-slate-700">
                      Guardian: <strong className="text-slate-900 dark:text-slate-100 font-semibold">{activeStudent.guardian.name}</strong>
                    </span>
                  </div>
                </div>
              </div>

              {/* Right Action Buttons */}
              <div className="flex items-center gap-2.5 self-start shrink-0">
                {canManageAdmissionsAndProfiles && (
                  <button
                    type="button"
                    onClick={() => handleOpenEditModal(activeStudent)}
                    className="px-4 py-2 rounded-lg bg-[#4f46e5] hover:bg-[#4338ca] text-white text-xs font-semibold flex items-center gap-2 shadow-xs transition-colors cursor-pointer"
                    title="Edit Student Profile Information (Institutional Admin & Registrar)"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit Profile</span>
                  </button>
                )}

                {/* Neutral Export / Print Dropdown */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setExportDropdownOpen(!exportDropdownOpen);
                      setMoreOptionsOpen(false);
                    }}
                    className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-2 shadow-xs transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                    <span>Export / Print</span>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                  </button>

                  {exportDropdownOpen && (
                    <div className="absolute right-0 top-full mt-1.5 w-56 bg-white dark:bg-slate-800 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 p-1.5 z-30 animate-in fade-in slide-in-from-top-1 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setReportCardModalOpen(true);
                          setExportDropdownOpen(false);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors text-left cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5 text-indigo-600" />
                        <span>Print Report Card</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          downloadReportCardPDF({
                            student: activeStudent,
                            institutionName: currentInstitution?.name || 'Educational Institution',
                            exams,
                            scores: studentExamScores,
                            attendancePercentage: studentAttendanceStats.percentage,
                            gradingPreset,
                            customBoundaries,
                            academicYear: currentInstitution?.activeAcademicYear,
                            activeTerm: currentInstitution?.activeTerm,
                            enrolledSubjects: studentEnrolledSubjects,
                          });
                          setExportDropdownOpen(false);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors text-left cursor-pointer"
                      >
                        <FileDown className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Download PDF Report Card</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          downloadReportCardImage({
                            student: activeStudent,
                            institutionName: currentInstitution?.name || 'Educational Institution',
                            exams,
                            scores: studentExamScores,
                            attendancePercentage: studentAttendanceStats.percentage,
                            gradingPreset,
                            customBoundaries,
                            academicYear: currentInstitution?.activeAcademicYear,
                            activeTerm: currentInstitution?.activeTerm,
                            enrolledSubjects: studentEnrolledSubjects,
                          });
                          setExportDropdownOpen(false);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors text-left cursor-pointer"
                      >
                        <ImageIcon className="w-3.5 h-3.5 text-blue-600" />
                        <span>Download Image (PNG)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleExportCsv();
                          setExportDropdownOpen(false);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors text-left cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5 text-slate-500" />
                        <span>Export Student Data (CSV)</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Neutral 3-dots Menu */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOptionsOpen(!moreOptionsOpen);
                      setExportDropdownOpen(false);
                    }}
                    className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shadow-xs transition-colors cursor-pointer"
                    title="More Student Options"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>

                  {moreOptionsOpen && (
                    <div className="absolute right-0 top-full mt-1.5 w-52 bg-white dark:bg-slate-800 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 p-1.5 z-30 animate-in fade-in slide-in-from-top-1 text-xs">
                      {canManageAdmissionsAndProfiles && (
                        <button
                          type="button"
                          onClick={() => {
                            archiveStudent(activeStudent.id);
                            setMoreOptionsOpen(false);
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors text-left cursor-pointer"
                        >
                          <Archive className="w-3.5 h-3.5" />
                          <span>Archive Student</span>
                        </button>
                      )}
                      {canPermanentlyDeleteStudent && (
                        <button
                          type="button"
                          onClick={() => {
                            setStudentToDelete(activeStudent);
                            setMoreOptionsOpen(false);
                          }}
                          className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors text-left font-semibold cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete Permanently</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setProfileTab('documents');
                          setMoreOptionsOpen(false);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors text-left cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5 text-slate-500" />
                        <span>Attach Document</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          handleCopyRoll(activeStudent.rollId);
                          setMoreOptionsOpen(false);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors text-left cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5 text-slate-500" />
                        <span>Copy Matric ID</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Bottom Row: 5 Anchored Navigation Tabs directly attached to the bottom of the card */}
            <div className="border-t border-slate-200/80 dark:border-slate-800 px-5 sm:px-6 flex items-center gap-6 sm:gap-8 text-xs font-semibold overflow-x-auto bg-white dark:bg-slate-900">
              {[
                { id: 'overview', label: 'Overview & Bio' },
                { id: 'attendance', label: 'Attendance' },
                { id: 'academics', label: 'Academic & Grades' },
                { id: 'fees', label: 'Fee Ledger' },
                { id: 'documents', label: 'Documents & ID' },
              ].map(tab => {
                const isActive = profileTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setProfileTab(tab.id as any)}
                    className={`py-3.5 transition-all whitespace-nowrap cursor-pointer border-b-2 text-xs flex items-center gap-1.5 ${
                      isActive
                        ? 'border-indigo-600 text-indigo-700 dark:text-indigo-400 font-bold -mb-[1px]'
                        : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 font-medium'
                    }`}
                  >
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tab 1: OVERVIEW & BIO DASHBOARD COLUMNS (Matching Image 2 exactly) */}
          {profileTab === 'overview' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {/* 1. Student Academic & Personal Overview (2 Cols - Left) */}
              <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 shadow-xs p-5 space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                      <User className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                        Student Overview & Bio
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Official matriculation & institutional registration data
                      </p>
                    </div>
                  </div>
                  {canManageAdmissionsAndProfiles && (
                    <button
                      type="button"
                      onClick={() => handleOpenEditModal(activeStudent)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors shadow-2xs cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5 text-slate-500" />
                      <span>Edit Bio</span>
                    </button>
                  )}
                </div>

                {/* Structured Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div className="p-3.5 rounded-lg bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
                    <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 tracking-wider block">
                      FULL LEGAL NAME
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100 mt-1 block text-xs truncate" title={activeStudent.fullName}>
                      {activeStudent.fullName}
                    </span>
                  </div>

                  <div className="p-3.5 rounded-lg bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
                    <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 tracking-wider block">
                      ROLL / MATRIC NO
                    </span>
                    <span className="font-mono font-bold text-slate-900 dark:text-slate-100 mt-1 block text-xs">
                      {activeStudent.rollId}
                    </span>
                  </div>

                  <div className="p-3.5 rounded-lg bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
                    <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 tracking-wider block">
                      CLASS & COHORT
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100 mt-1 block text-xs">
                      {activeStudent.className} ({activeStudent.section})
                    </span>
                  </div>

                  <div className="p-3.5 rounded-lg bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
                    <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 tracking-wider block">
                      CLASS IN-CHARGE
                    </span>
                    {(() => {
                      const resolvedInCharge = getStudentClassInCharge(activeStudent);
                      const isUnassigned = resolvedInCharge === 'Not assigned yet';
                      return (
                        <span
                          className={`mt-1 block text-xs truncate ${
                            isUnassigned
                              ? 'italic font-medium text-slate-400 dark:text-slate-500'
                              : 'font-semibold text-slate-800 dark:text-slate-200'
                          }`}
                          title={resolvedInCharge}
                        >
                          {resolvedInCharge}
                        </span>
                      );
                    })()}
                  </div>

                  <div className="p-3.5 rounded-lg bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
                    <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 tracking-wider block">
                      DATE OF BIRTH & GENDER
                    </span>
                    <span className="font-medium text-slate-800 dark:text-slate-200 mt-1 block text-xs">
                      {activeStudent.dob} • {activeStudent.gender}
                    </span>
                  </div>

                  <div className="p-3.5 rounded-lg bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
                    <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 tracking-wider block">
                      BLOOD GROUP
                    </span>
                    <span className="font-mono font-bold text-slate-900 dark:text-slate-100 mt-1 block text-xs">
                      {activeStudent.bloodGroup}
                    </span>
                  </div>

                  <div className="p-3.5 rounded-lg bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
                    <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 tracking-wider block">
                      ENROLLMENT DATE
                    </span>
                    <span className="font-mono text-slate-700 dark:text-slate-300 mt-1 block text-xs">
                      {activeStudent.enrollmentDate || '2024-09-01'}
                    </span>
                  </div>

                  <div className="p-3.5 rounded-lg bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 sm:col-span-2">
                    <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 tracking-wider flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-slate-400" />
                      <span>RESIDENTIAL ADDRESS</span>
                    </span>
                    <span className="text-slate-700 dark:text-slate-300 mt-1 block text-xs truncate" title={activeStudent.address}>
                      {activeStudent.address}
                    </span>
                  </div>
                </div>
              </div>

              {/* 2. Guardian & Emergency Contact Card (1 Col - Right) */}
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 shadow-xs p-5 space-y-4 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                        <Users className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100">
                          Parent / Guardian
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Primary emergency contact
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-0.5 rounded text-[10px] font-bold uppercase bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60">
                      VERIFIED
                    </span>
                  </div>

                  <div className="space-y-3 pt-3">
                    {/* Guardian Name & Relation */}
                    <div className="p-3.5 rounded-lg bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 tracking-wider">GUARDIAN</span>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/50">
                          {activeStudent.guardian.relation}
                        </span>
                      </div>
                      <div className="font-bold text-slate-900 dark:text-slate-100 text-sm mt-1">
                        {activeStudent.guardian.name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {activeStudent.guardian.occupation || 'Professor of Literature'}
                      </div>
                    </div>

                    {/* Phone */}
                    <div className="flex items-center justify-between p-3.5 rounded-lg bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
                      <div className="flex items-center gap-2.5">
                        <Phone className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <div>
                          <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 block">EMERGENCY PHONE</span>
                          <span className="font-mono font-bold text-slate-800 dark:text-slate-200 text-xs">{activeStudent.guardian.phone}</span>
                        </div>
                      </div>
                      <a
                        href={`tel:${activeStudent.guardian.phone}`}
                        className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        Call Now
                      </a>
                    </div>

                    {/* Email */}
                    <div className="flex items-center justify-between p-3.5 rounded-lg bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Mail className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <div className="min-w-0">
                          <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 block">
                            EMAIL ADDRESS
                          </span>
                          {isProvidedEmail(activeStudent.guardian.email) ? (
                            <span className="font-medium text-slate-800 dark:text-slate-200 text-xs truncate block">
                              {activeStudent.guardian.email}
                            </span>
                          ) : (
                            <span className="italic text-slate-400 dark:text-slate-500 text-xs block">
                              Not Provided
                            </span>
                          )}
                        </div>
                      </div>
                      {isProvidedEmail(activeStudent.guardian.email) && (
                        <a
                          href={`mailto:${activeStudent.guardian.email}`}
                          className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0 ml-2 cursor-pointer"
                        >
                          Send Mail
                        </a>
                      )}
                    </div>

                    {/* Guardian Residential Address */}
                    <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-slate-50/90 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 text-xs">
                      <MapPin className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 block">GUARDIAN RESIDENTIAL ADDRESS</span>
                        <span className="text-slate-700 dark:text-slate-300 text-xs block truncate" title={activeStudent.guardian.address || activeStudent.address}>
                          {activeStudent.guardian.address || activeStudent.address}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {canManageAdmissionsAndProfiles && (
                  <button
                    type="button"
                    onClick={() => handleOpenEditModal(activeStudent)}
                    className="w-full mt-3 py-2.5 text-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold transition-colors cursor-pointer shadow-2xs"
                  >
                    Edit Guardian & Emergency Contact
                  </button>
                )}
              </div>
            </div>
          )}

          {/* When detailed tabs (Attendance, Academics, Fees, Documents) are active */}
          {profileTab !== 'overview' && (
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">

            {/* Tab 2: Attendance */}
            {profileTab === 'attendance' && (
              <div className="p-4 sm:p-6 space-y-5 text-xs">
                {/* Stats */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-100">
                    <span className="text-slate-400 block text-[10px] uppercase">Attendance Rate</span>
                    <span className="text-xl font-bold font-mono text-emerald-600">
                      {studentAttendanceStats.percentage}%
                    </span>
                  </div>
                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-100">
                    <span className="text-slate-400 block text-[10px] uppercase">Sessions Present</span>
                    <span className="text-xl font-bold font-mono text-slate-800">
                      {studentAttendanceStats.present}
                    </span>
                  </div>
                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-100">
                    <span className="text-slate-400 block text-[10px] uppercase">Absences Recorded</span>
                    <span className={`text-xl font-bold font-mono ${studentAttendanceStats.absent >= 3 ? 'text-rose-600' : 'text-slate-800'}`}>
                      {studentAttendanceStats.absent}
                    </span>
                  </div>
                  <div className="p-3 bg-slate-50 rounded-lg border border-slate-100">
                    <span className="text-slate-400 block text-[10px] uppercase">Late / Excused</span>
                    <span className="text-xl font-bold font-mono text-slate-800">
                      {studentAttendanceStats.late + studentAttendanceStats.excused}
                    </span>
                  </div>
                </div>

                {studentAttendanceStats.isChronicAbsentee && (
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-800 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>
                      <strong>Chronic Absence Alert:</strong> Student has accumulated 3 or more unexcused absences. Automatic parent notification flag active.
                    </span>
                  </div>
                )}

                {/* Absence Logs */}
                <div>
                  <h4 className="font-semibold text-slate-800 mb-2">Session History Log</h4>
                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <table className="w-full text-left text-xs divide-y divide-slate-100">
                      <thead className="bg-slate-50 text-slate-600">
                        <tr>
                          <th className="p-2.5">Date</th>
                          <th className="p-2.5">Status</th>
                          <th className="p-2.5">Recorded By</th>
                          <th className="p-2.5">Remarks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {studentAttendanceRecords.map(r => (
                          <tr key={r.id}>
                            <td className="p-2.5 font-mono">{r.date}</td>
                            <td className="p-2.5">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  r.status === 'Present'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : r.status === 'Absent'
                                      ? 'bg-rose-50 text-rose-700'
                                      : 'bg-amber-50 text-amber-700'
                                }`}
                              >
                                {r.status}
                              </span>
                            </td>
                            <td className="p-2.5 text-slate-600">{r.recordedBy}</td>
                            <td className="p-2.5 text-slate-500">{r.note || 'Regular class session'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* Tab 3: Academics & Results */}
            {profileTab === 'academics' && (
              <div className="p-4 sm:p-6 space-y-5 text-xs">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">Subject Assessments & Exam Scores</h3>
                    <p className="text-slate-500 text-[11px]">
                      Evaluated using {gradingPreset === 'university_gpa' ? 'University 4.0 GPA Scale' : 'K-12 Letter Grades'}.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReportCardModalOpen(true)}
                    className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold transition-colors flex items-center gap-1.5 cursor-pointer min-h-[38px]"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Generate Official Report Card</span>
                  </button>
                </div>

                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-left text-xs divide-y divide-slate-100">
                    <thead className="bg-slate-50 text-slate-600 font-semibold uppercase text-[10px]">
                      <tr>
                        <th className="p-3">Subject</th>
                        <th className="p-3">Examination / Assessment</th>
                        <th className="p-3">Marks Obtained</th>
                        <th className="p-3">Percentage</th>
                        <th className="p-3">Grade / GPA</th>
                        <th className="p-3">Status</th>
                        <th className="p-3">Faculty Remarks</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {!studentTranscriptSummary || studentTranscriptSummary.rows.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="p-6 text-center text-slate-400">
                            No subjects assigned yet for this student.
                          </td>
                        </tr>
                      ) : (
                        studentTranscriptSummary.rows.map(row => (
                          <tr key={row.id} className="hover:bg-slate-50">
                            <td className="p-3 font-semibold text-slate-900">{row.subject}</td>
                            <td className="p-3 text-slate-600">
                              {row.examName || (row.hasResult ? 'Official Assessment' : 'No exam scheduled yet')}
                            </td>
                            <td className="p-3 font-mono font-bold text-slate-900">
                              {row.hasResult && row.marksObtained !== null
                                ? `${row.marksObtained} / ${row.maxMarks ?? 100}`
                                : row.maxMarks !== null
                                  ? `— / ${row.maxMarks}`
                                  : '—'}
                            </td>
                            <td className="p-3 font-mono font-bold text-indigo-600">
                              {row.hasResult && row.percentage !== null ? `${row.percentage}%` : '—'}
                            </td>
                            <td className="p-3 font-bold text-slate-900">
                              {row.hasResult ? row.grade : '—'}
                            </td>
                            <td className="p-3">
                              {row.hasResult ? (
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                    row.isPass
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : 'bg-rose-50 text-rose-700 border border-rose-200'
                                  }`}
                                >
                                  {row.resultLabel}
                                </span>
                              ) : (
                                <span className="px-2.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                                  No result announced yet
                                </span>
                              )}
                            </td>
                            <td className="p-3 text-slate-500 italic">
                              {row.hasResult ? row.remarks || 'Evaluated' : 'No result announced yet'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Tab 4: Fees */}
            {profileTab === 'fees' && (
              <div className="p-4 sm:p-6 space-y-4 text-xs">
                <h3 className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                  Assigned Invoices, Month-Wise Division & Balance
                </h3>
                {studentFeeInvoices.length === 0 ? (
                  <div className="p-6 text-center text-slate-400 bg-slate-50 dark:bg-slate-800/40 rounded-lg">
                    No fee invoices issued for this student.
                  </div>
                ) : (
                  studentFeeInvoices.map(inv => {
                    const m = getInvoicePeriodMetrics(inv, selectedFeeMonth, {
                      autoLateFineEnabled,
                      lateFineRate,
                      classFeeStructure: classFeeStructureMap.get(inv.className),
                      sessionStartYear,
                      sessionStartMonth,
                    });
                    return (
                      <div key={inv.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{inv.invoiceNumber}</span>
                            <span className="text-slate-400 ml-2 font-medium">
                              ({m.billingMode === 'monthly' ? `Month-Wise • ${m.periodLabel}` : m.periodLabel})
                            </span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              m.status === 'Paid'
                                ? 'bg-emerald-50 text-emerald-700'
                                : m.status === 'Overdue'
                                  ? 'bg-rose-50 text-rose-700'
                                  : 'bg-amber-50 text-amber-700'
                            }`}
                          >
                            {m.status}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                          <div>
                            <span className="text-slate-400 block text-[10px]">
                              {m.billingMode === 'monthly' ? `Billed (${m.periodLabel})` : 'Total Billed'}
                            </span>
                            <strong className="font-mono text-slate-800 dark:text-slate-200">{formatPKR(m.billedAmount)}</strong>
                          </div>
                          <div>
                            <span className="text-slate-400 block text-[10px]">Paid Amount</span>
                            <strong className="font-mono text-emerald-600">{formatPKR(m.paidAmount)}</strong>
                          </div>
                          <div>
                            <span className="text-slate-400 block text-[10px]">
                              Pending ({m.billingMode === 'monthly' ? m.periodLabel : 'Balance'})
                            </span>
                            <strong className="font-mono text-rose-600">{formatPKR(m.pendingAmount)}</strong>
                          </div>
                          <div>
                            <span className="text-slate-400 block text-[10px]">Specific Due Date</span>
                            <span className="font-mono text-slate-600 dark:text-slate-300 font-bold">{m.dueDate}</span>
                            {m.isDueActivated && m.status !== 'Paid' && (
                              <span className="block text-[10px] font-bold text-rose-600">Due Date Activated</span>
                            )}
                          </div>
                        </div>

                        {m.billingMode === 'monthly' ? (
                          <div className="pt-2 border-t border-slate-200 dark:border-slate-700">
                            <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1.5">
                              12-Month Fee Division Schedule
                            </span>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                              {m.monthlyBreakdown.map(rec => (
                                <div
                                  key={rec.monthKey}
                                  className={`px-2.5 py-1.5 rounded border text-[10px] flex items-center justify-between ${
                                    rec.monthKey === m.monthKey
                                      ? 'bg-indigo-50/70 dark:bg-indigo-950/50 border-indigo-300 dark:border-indigo-700'
                                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                                  }`}
                                >
                                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                                    {rec.monthLabel.slice(0, 3)}: {formatPKR(rec.amount - rec.paidAmount)}
                                  </span>
                                  <span
                                    className={`px-1 py-0.2 rounded text-[9px] font-bold ${
                                      rec.status === 'Paid'
                                        ? 'text-emerald-700 bg-emerald-50'
                                        : rec.status === 'Overdue'
                                          ? 'text-rose-700 bg-rose-50'
                                          : 'text-amber-700 bg-amber-50'
                                    }`}
                                  >
                                    {rec.status}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : (
                          inv.installments.length > 0 && (
                            <div className="pt-2 border-t border-slate-200 dark:border-slate-700">
                              <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                                Installment Schedule
                              </span>
                              <div className="flex flex-wrap gap-2">
                                {inv.installments.map((inst, idx) => (
                                  <div
                                    key={idx}
                                    className="px-2.5 py-1.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] flex items-center gap-2"
                                  >
                                    <span>
                                      Part {inst.installmentNumber}: <strong>{formatPKR(inst.amount)}</strong>
                                    </span>
                                    <span className="text-slate-400 font-mono text-[10px]">Due: {inst.dueDate}</span>
                                    <span
                                      className={`px-1 py-0.2 rounded text-[9px] font-bold ${
                                        inst.status === 'Paid'
                                          ? 'text-emerald-700 bg-emerald-50'
                                          : 'text-amber-700 bg-amber-50'
                                      }`}
                                    >
                                      {inst.status}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* Tab 5: Documents */}
            {profileTab === 'documents' && (
              <div className="p-4 sm:p-6 space-y-4 text-xs">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <h3 className="font-bold text-slate-900 text-sm">Attached Student Documents</h3>
                  {canManageAdmissionsAndProfiles && (
                    <button
                      type="button"
                      onClick={() => {
                        updateStudent(activeStudent.id, {
                          documents: [
                            ...(activeStudent.documents || []),
                            {
                              id: 'doc-' + Date.now(),
                              name: 'Identity_Verification_Scan.pdf',
                              type: 'Official Identification',
                              uploadDate: getLocalISODate(),
                              fileSize: '1.4 MB',
                            },
                          ],
                        });
                      }}
                      className="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold border border-indigo-200 transition-colors flex items-center gap-1.5 cursor-pointer min-h-[38px]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Attach New Document</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(activeStudent.documents || []).map(doc => (
                    <div
                      key={doc.id}
                      className="p-3 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between"
                    >
                      <div className="flex items-center gap-2.5">
                        <FileText className="w-5 h-5 text-indigo-600 shrink-0" />
                        <div>
                          <div className="font-semibold text-slate-800">{doc.name}</div>
                          <div className="text-[10px] text-slate-400">
                            {doc.type} • {doc.fileSize} • Uploaded {doc.uploadDate}
                          </div>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Verified
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          )}
        </div>
      )}

      {/* MODAL 1: NEW STUDENT ADMISSION FORM (COMPREHENSIVE - MATCHES ALL EDIT PROFILE FIELDS) */}
      {admissionModalOpen && canManageAdmissionsAndProfiles && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="New Student Admission"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setAdmissionModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-2xl overflow-hidden animate-in fade-in max-h-[90vh] flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="p-4 sm:px-6 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-indigo-600 flex items-center justify-center text-white">
                  <UserPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold">New Student Admission</h3>
                  <p className="text-xs text-indigo-300">
                    Register a new student into class rosters, fee records & attendance tracking
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAdmissionModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAdmissionSubmit} className="p-4 sm:p-6 space-y-6 text-xs overflow-y-auto">
              {/* Photo Upload Section */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-3 flex items-center gap-2">
                  <Camera className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Student Photo / Avatar (Optional)</span>
                </h4>
                <div className="flex flex-col sm:flex-row items-center gap-4">
                  <div className="w-20 h-20 rounded-2xl overflow-hidden bg-gradient-to-tr from-indigo-600 to-indigo-800 flex items-center justify-center font-bold text-white text-3xl shadow-md border-2 border-indigo-200 dark:border-indigo-700 shrink-0">
                    {admAvatar ? (
                      <img src={admAvatar} alt="Admission Preview" className="w-full h-full object-cover" />
                    ) : (
                      admName ? admName.charAt(0) : <UserPlus className="w-8 h-8 opacity-60" />
                    )}
                  </div>

                  <div className="flex-1 space-y-2 w-full">
                    <div className="flex flex-wrap items-center gap-2">
                      <label
                        htmlFor="adm-photo-upload"
                        className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold cursor-pointer transition-colors inline-flex items-center gap-1.5 shadow-xs"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Upload Photo (Max {MAX_IMAGE_UPLOAD_KB} KB)</span>
                      </label>
                      <input
                        id="adm-photo-upload"
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) {
                            validateAndCompressPhotoFile(file, setAdmAvatar);
                          }
                        }}
                        className="hidden"
                      />

                      {admAvatar && (
                        <button
                          type="button"
                          onClick={() => setAdmAvatar('')}
                          className="px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 font-semibold hover:bg-rose-100 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Clear Photo</span>
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Max upload size: <strong>{MAX_IMAGE_UPLOAD_KB} KB</strong> (JPG, PNG, or WebP).
                    </p>

                    <div>
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                        Or enter direct Image URL:
                      </label>
                      <input
                        type="url"
                        value={admAvatar}
                        onChange={e => setAdmAvatar(e.target.value)}
                        placeholder="https://example.com/student-photo.jpg"
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-xs"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Personal & Academic Details */}
              <div>
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-3">
                  Academic & Personal Information
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Student Full Legal Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={admName}
                      onChange={e => setAdmName(e.target.value)}
                      placeholder="e.g. Gabriel Vance"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Unique Auto-Generated Student ID (School #{currentSchoolNumber})
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={nextAutoStudentId}
                      className="w-full px-3 py-2 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-mono font-bold cursor-not-allowed"
                    />
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                      Guaranteed unique for School #{currentSchoolNumber} ({currentSchoolNumber}01–{currentSchoolNumber}99, then {currentSchoolNumber}100+). Student logs in with this ID only (no password).
                    </p>
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Assigned Class <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={admClass}
                      onChange={e => {
                        const newClass = e.target.value;
                        setAdmClass(newClass);
                        const cObj = classes.find(c => c.name === newClass);
                        const firstSecCode =
                          cObj?.sections && cObj.sections.length > 0
                            ? cObj.sections[0].name.replace(/^section\s+/i, '').trim() || 'A'
                            : 'A';
                        setAdmSection(firstSecCode);
                        setAdmTeacher(getSectionInChargeFromClass(newClass, firstSecCode));
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                    >
                      {classes.length === 0 && (
                        <option value={admClass}>{admClass}</option>
                      )}
                      {classes.map(c => (
                        <option key={c.id} value={c.name}>{c.name} ({c.program})</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Section
                    </label>
                    <select
                      value={admSection}
                      onChange={e => {
                        const nextSec = e.target.value;
                        setAdmSection(nextSec);
                        setAdmTeacher(getSectionInChargeFromClass(admClass, nextSec));
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                    >
                      {(() => {
                        const targetCls = classes.find(c => c.name === admClass);
                        if (targetCls?.sections && targetCls.sections.length > 0) {
                          return targetCls.sections.map(sec => {
                            const code = sec.name.replace(/^section\s+/i, '').trim() || sec.name;
                            const label = /^section\s+/i.test(sec.name) ? sec.name : `Section ${sec.name}`;
                            return (
                              <option key={sec.id} value={code}>
                                {label}
                              </option>
                            );
                          });
                        }
                        return ['A', 'B', 'C', 'D'].map(code => (
                          <option key={code} value={code}>
                            Section {code}
                          </option>
                        ));
                      })()}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Class In-Charge (Auto-Selected by Section)
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={admTeacher || 'Not assigned yet'}
                      className={`w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 focus:outline-none cursor-not-allowed ${
                        !admTeacher || admTeacher === 'Not assigned yet'
                          ? 'italic text-slate-400 dark:text-slate-500 font-medium'
                          : 'text-emerald-700 dark:text-emerald-300 font-semibold'
                      }`}
                    />
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Enrollment Status
                    </label>
                    <select
                      value={admStatus}
                      onChange={e => setAdmStatus(e.target.value as any)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                    >
                      <option value="Active">Active</option>
                      <option value="Archived">Archived</option>
                      <option value="Suspended">Suspended</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Gender
                    </label>
                    <select
                      value={admGender}
                      onChange={e => setAdmGender(e.target.value as any)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                    >
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Date of Birth
                    </label>
                    <input
                      type="date"
                      value={admDob}
                      onChange={e => setAdmDob(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Blood Group
                    </label>
                    <select
                      value={admBlood}
                      onChange={e => setAdmBlood(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                    >
                      <option value="A+">A+</option>
                      <option value="A-">A-</option>
                      <option value="B+">B+</option>
                      <option value="B-">B-</option>
                      <option value="O+">O+</option>
                      <option value="O-">O-</option>
                      <option value="AB+">AB+</option>
                      <option value="AB-">AB-</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Residential Address
                    </label>
                    <input
                      type="text"
                      value={admAddress}
                      onChange={e => setAdmAddress(e.target.value)}
                      placeholder="e.g. Sector F-7/2, Islamabad"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>
              </div>

              {/* Guardian & Emergency Info */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-3">
                  Parent / Guardian & Emergency Profile
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Guardian Full Legal Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={admGuardianName}
                      onChange={e => setAdmGuardianName(e.target.value)}
                      placeholder="e.g. Eleanor Vance"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Relationship
                    </label>
                    <select
                      value={admGuardianRelation}
                      onChange={e => setAdmGuardianRelation(e.target.value as any)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                    >
                      <option value="Father">Father</option>
                      <option value="Mother">Mother</option>
                      <option value="Guardian">Legal Guardian</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Emergency Phone Number <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="tel"
                      required
                      value={admGuardianPhone}
                      onChange={e => setAdmGuardianPhone(e.target.value)}
                      placeholder="+92 300 1234567"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Primary Email Address (Optional)
                    </label>
                    <input
                      type="email"
                      value={admGuardianEmail}
                      onChange={e => setAdmGuardianEmail(e.target.value)}
                      placeholder="Leave blank if not provided"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Guardian Occupation
                    </label>
                    <input
                      type="text"
                      value={admGuardianOccupation}
                      onChange={e => setAdmGuardianOccupation(e.target.value)}
                      placeholder="e.g. Civil Engineer, Doctor, Professor"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="sm:col-span-2 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="block text-slate-600 dark:text-slate-300 font-medium">
                        Guardian Residential Address
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-xs text-indigo-600 dark:text-indigo-400 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={admSameAddress}
                          onChange={e => {
                            setAdmSameAddress(e.target.checked);
                            if (e.target.checked) setAdmGuardianAddress(admAddress);
                          }}
                          className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span>Same as student address</span>
                      </label>
                    </div>
                    <input
                      type="text"
                      disabled={admSameAddress}
                      value={admSameAddress ? admAddress : admGuardianAddress}
                      onChange={e => setAdmGuardianAddress(e.target.value)}
                      placeholder="e.g. Sector F-7/2, Islamabad"
                      className={`w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                        admSameAddress ? 'opacity-70 bg-slate-100 dark:bg-slate-800/40 cursor-not-allowed' : ''
                      }`}
                    />
                  </div>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setAdmissionModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isAdmitting}
                  className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold cursor-pointer transition-colors shadow-xs flex items-center gap-2"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{isAdmitting ? 'Admitting Student...' : 'Submit Admission'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: BULK CSV IMPORT SIMULATOR (FEATURE 5) */}
      {csvModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Bulk CSV Import Simulator"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setCsvModalOpen(false)}
        >
          <div
            className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-xl overflow-hidden animate-in fade-in"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">Bulk CSV Student Import Engine</h3>
                <p className="text-xs text-slate-300 mt-0.5">Paste comma-separated rows to ingest multiple student records.</p>
              </div>
              <button
                type="button"
                onClick={() => setCsvModalOpen(false)}
                className="text-slate-400 hover:text-white"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleBulkImport} className="p-4 sm:p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  CSV Content (Name, Roll ID, Class, Section, Gender, Guardian Name, Phone, Email)
                </label>
                <textarea
                  rows={6}
                  value={csvInput}
                  onChange={e => setCsvInput(e.target.value)}
                  placeholder={`Oliver Queen,STU-2026-0301,Grade 10-A,A,Male,Robert Queen,+1 555-8888,robert@queen.org\nFelicity Smoak,STU-2026-0302,Grade 10-A,A,Female,Donna Smoak,+1 555-9999,donna@smoak.net`}
                  className="w-full p-2.5 rounded-lg border border-slate-300 font-mono text-[11px] focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex justify-between items-center pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setCsvInput(
                      `Full Name,Roll ID,Class,Section,Gender,Guardian Name,Phone,Email\nAlexander Pierce,STU-2026-0401,Grade 10-A,A,Male,Arthur Pierce,+1 555-1234,a.pierce@example.com\nNatalie Vance,STU-2026-0402,Grade 10-B,B,Female,Eleanor Vance,+1 555-5678,eleanor@example.com`
                    );
                  }}
                  className="text-indigo-600 hover:underline font-semibold cursor-pointer"
                >
                  Load Sample CSV Rows
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setCsvModalOpen(false)}
                    className="px-3 py-1.5 border border-slate-300 text-slate-700 rounded-lg"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold rounded-lg"
                  >
                    Ingest CSV Data
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: GUARDIAN & EMERGENCY CONTACT POPUP */}
      {guardianModalStudent && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Guardian Contact"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setGuardianModalStudent(null)}
        >
          <div
            className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden animate-in fade-in"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">Guardian & Emergency Profile</h3>
                <p className="text-xs text-indigo-300">
                  {guardianModalStudent.fullName} ({guardianModalStudent.rollId})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGuardianModalStudent(null)}
                className="text-slate-400 hover:text-white"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs">
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-100 space-y-2">
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase">Primary Guardian</span>
                  <span className="font-bold text-slate-900 text-sm">{guardianModalStudent.guardian.name}</span>
                  <span className="text-indigo-600 ml-1 font-semibold">({guardianModalStudent.guardian.relation})</span>
                </div>
                <div className="flex items-center gap-2 text-slate-700">
                  <Phone className="w-3.5 h-3.5 text-slate-400" />
                  <a href={`tel:${guardianModalStudent.guardian.phone}`} className="font-mono font-semibold hover:underline">
                    {guardianModalStudent.guardian.phone}
                  </a>
                </div>
                <div className="flex items-center gap-2 text-slate-700">
                  <Mail className="w-3.5 h-3.5 text-slate-400" />
                  {isProvidedEmail(guardianModalStudent.guardian.email) ? (
                    <a href={`mailto:${guardianModalStudent.guardian.email}`} className="hover:underline">
                      {guardianModalStudent.guardian.email}
                    </a>
                  ) : (
                    <span className="italic text-slate-400">Not Provided</span>
                  )}
                </div>
                <div className="text-slate-600">
                  Occupation: <strong>{guardianModalStudent.guardian.occupation}</strong>
                </div>
                <div className="text-slate-600">
                  Address: {guardianModalStudent.guardian.address}
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setGuardianModalStudent(null)}
                  className="px-4 py-1.5 bg-slate-900 text-white rounded-lg font-medium"
                >
                  Close Window
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 6: OFFICIAL TRANSCRIPT & REPORT CARD MODAL */}
      {reportCardModalOpen && activeStudent && studentTranscriptSummary && (() => {
        const candidateName = formatStudentDisplayName(activeStudent.fullName);
        const rawSchoolName = currentInstitution?.name?.trim() || 'Educational Institution';
        const displaySchoolName = rawSchoolName.toUpperCase();
        const schoolInitials = getInstitutionCrestInitials(rawSchoolName);
        const transcriptSerial = formatTranscriptSerialNumber(activeStudent.rollId, 2026);
        const transcriptSummary = studentTranscriptSummary;
        const resolvedInCharge = getStudentClassInCharge(activeStudent);
        const classTeacherSigLabel = formatClassTeacherSignatureTitle(
          resolvedInCharge !== 'Not assigned yet' ? resolvedInCharge : activeStudent.classTeacherName
        );
        const cleanSection = (activeStudent.section || 'A').replace(/^section\s+/i, '').trim() || 'A';
        const activeMarksheetTemplate =
          selectedMarksheetTemplateId === 'standard'
            ? null
            : availableMarksheetTemplates.find(t => t.id === selectedMarksheetTemplateId) || null;
        const marksheetTemplateCtx: TemplateRenderDataContext = {
          institution: currentInstitution,
          student: activeStudent,
          exams,
          examScores: studentExamScores,
          enrolledSubjects: studentEnrolledSubjects,
          gradingPreset,
          customBoundaries,
        };
        const transcriptFileBase = `Transcript_${activeStudent.rollId}_${candidateName.replace(/\s+/g, '_')}`;

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Official Transcript & Report Card"
            className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
            onClick={() => {
              setReportCardModalOpen(false);
              setTranscriptActionNotice(null);
            }}
          >
            <div
              className="bg-slate-100 rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl overflow-hidden animate-in fade-in flex flex-col max-h-[94vh]"
              onClick={e => e.stopPropagation()}
            >
              {/* 1. Top Modal Action Toolbar (Light Mode, Non-Printable) */}
              <div className="bg-white border-b border-slate-200 px-5 sm:px-6 py-3.5 flex flex-wrap lg:flex-nowrap items-center justify-between gap-3 print:hidden shrink-0">
                {/* Left: Document Icon + Title & Candidate Subtitle */}
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight whitespace-nowrap">
                      Official Transcript & Report Card
                    </h2>
                    <p className="text-xs font-medium text-slate-500 truncate">
                      Candidate: <span className="font-semibold text-slate-700">{candidateName}</span> ({activeStudent.rollId})
                    </p>
                  </div>
                </div>

                {/* Right: Unified Button Hierarchy */}
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setTranscriptActionNotice(
                        `Transcript summary for ${candidateName} (${activeStudent.rollId}) queued for WhatsApp delivery to ${activeStudent.guardian.phone || 'parent contact'}.`
                      );
                      setTimeout(() => setTranscriptActionNotice(null), 4000);
                    }}
                    className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                    title="Send transcript summary to parent via WhatsApp"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>WhatsApp Parent</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (activeMarksheetTemplate) {
                        downloadCustomTemplateImage(
                          activeMarksheetTemplate,
                          marksheetTemplateCtx,
                          transcriptFileBase
                        );
                      } else {
                        downloadReportCardImage({
                          student: activeStudent,
                          institutionName: displaySchoolName,
                          exams,
                          scores: studentExamScores,
                          attendancePercentage: studentAttendanceStats.percentage,
                          gradingPreset,
                          customBoundaries,
                          academicYear: currentInstitution?.activeAcademicYear,
                          activeTerm: currentInstitution?.activeTerm,
                          classTeacherName: classTeacherSigLabel,
                          enrolledSubjects: studentEnrolledSubjects,
                        });
                      }
                      setTranscriptActionNotice(`Saved high-resolution transcript image for ${candidateName}.`);
                      setTimeout(() => setTranscriptActionNotice(null), 3500);
                    }}
                    className="px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-2xs transition-colors whitespace-nowrap"
                    title="Save high-resolution PNG transcript image"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-slate-500" />
                    <span>Save Image</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (activeMarksheetTemplate) {
                        downloadCustomTemplatePdf(
                          activeMarksheetTemplate,
                          marksheetTemplateCtx,
                          transcriptFileBase
                        );
                      } else {
                        downloadReportCardPDF({
                          student: activeStudent,
                          institutionName: displaySchoolName,
                          exams,
                          scores: studentExamScores,
                          attendancePercentage: studentAttendanceStats.percentage,
                          gradingPreset,
                          customBoundaries,
                          academicYear: currentInstitution?.activeAcademicYear,
                          activeTerm: currentInstitution?.activeTerm,
                          classTeacherName: classTeacherSigLabel,
                          enrolledSubjects: studentEnrolledSubjects,
                        });
                      }
                      setTranscriptActionNotice(
                        activeMarksheetTemplate
                          ? `Downloaded "${activeMarksheetTemplate.name}" PDF transcript for ${candidateName}.`
                          : `Downloaded official A4 PDF transcript for ${candidateName}.`
                      );
                      setTimeout(() => setTranscriptActionNotice(null), 3500);
                    }}
                    className="px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-2xs transition-colors whitespace-nowrap"
                    title="Download official PDF transcript"
                  >
                    <FileDown className="w-3.5 h-3.5 text-slate-500" />
                    <span>Download PDF</span>
                  </button>

                  {availableMarksheetTemplates.length > 0 && (
                    <select
                      aria-label="Select transcript template layout"
                      value={activeMarksheetTemplate ? activeMarksheetTemplate.id : 'standard'}
                      onChange={e => {
                        const nextId = e.target.value;
                        setSelectedMarksheetTemplateId(nextId);
                        const chosen = availableMarksheetTemplates.find(t => t.id === nextId);
                        setTranscriptActionNotice(
                          chosen
                            ? `Switched transcript preview & downloads to custom template "${chosen.name}".`
                            : 'Restored default official transcript layout.'
                        );
                        setTimeout(() => setTranscriptActionNotice(null), 3500);
                      }}
                      className="px-2.5 py-2 bg-white hover:bg-slate-50 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-semibold cursor-pointer max-w-[205px]"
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
                      if (activeMarksheetTemplate) {
                        printCustomDocumentTemplate(activeMarksheetTemplate, marksheetTemplateCtx);
                      } else {
                        printReportCardDocument(
                          'student-report-card-printable',
                          `${candidateName} (${activeStudent.rollId}) - Official Academic Transcript`
                        );
                      }
                    }}
                    className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors whitespace-nowrap"
                    title="Print official transcript"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print Transcript</span>
                  </button>

                  <div className="h-5 w-px bg-slate-200 mx-0.5 hidden sm:block" />

                  <button
                    type="button"
                    onClick={() => {
                      setReportCardModalOpen(false);
                      setTranscriptActionNotice(null);
                    }}
                    className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                    aria-label="Close transcript preview"
                    title="Close"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Non-intrusive Action Feedback Banner */}
              {transcriptActionNotice && (
                <div className="bg-emerald-50 border-b border-emerald-200 px-6 py-2 text-xs font-medium text-emerald-800 flex items-center justify-between print:hidden shrink-0">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{transcriptActionNotice}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTranscriptActionNotice(null)}
                    className="text-emerald-700 hover:text-emerald-900 font-semibold text-[11px]"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {/* 2. A4 Paper Sheet Presentation on Soft Slate-100 Backdrop */}
              <div className="bg-slate-100 overflow-y-auto flex-1">
                {activeMarksheetTemplate ? (
                  <CustomTemplatePreview
                    template={activeMarksheetTemplate}
                    dataContext={marksheetTemplateCtx}
                    maxWidthPx={760}
                  />
                ) : (
                <div className="p-4 sm:p-8">
                <div
                  id="student-report-card-printable"
                  className="max-w-[820px] mx-auto bg-white text-slate-900 rounded-xl shadow-md border border-slate-200/90 overflow-hidden font-sans"
                >
                  {/* Thin 6px Navy/Indigo Gradient Accent Bar */}
                  <div className="h-1.5 w-full bg-gradient-to-r from-slate-900 via-indigo-900 to-indigo-600" />

                  <div className="p-6 sm:p-9 space-y-6">
                    {/* School Letterhead */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200">
                      {/* Left: School Crest Badge + Title & Subtitle */}
                      <div className="flex items-center gap-4">
                        <div className="w-14 h-14 rounded-xl bg-slate-900 text-white flex flex-col items-center justify-center shadow-xs border border-slate-800 shrink-0">
                          <span className="text-base font-black tracking-wider leading-none">
                            {schoolInitials}
                          </span>
                          <span className="text-[8px] font-semibold uppercase tracking-widest text-indigo-300 mt-1">
                            OFFICIAL
                          </span>
                        </div>
                        <div>
                          <h1 className="text-lg sm:text-xl font-black tracking-tight uppercase text-slate-900">
                            {displaySchoolName}
                          </h1>
                          <p className="text-xs text-slate-600 font-medium mt-0.5">
                            {currentInstitution?.curriculum || 'National Curriculum Framework (NCF)'} • Official Academic Transcript
                          </p>
                          <p className="text-[11px] font-semibold text-indigo-600 font-mono mt-1">
                            ACADEMIC SESSION: {currentInstitution?.activeAcademicYear || '2026-2027'} • {currentInstitution?.activeTerm || 'FALL TERM'}
                          </p>
                        </div>
                      </div>

                      {/* Right: Small Verification QR Code + Transcript Serial Number */}
                      <div className="flex items-center gap-2.5 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 self-start sm:self-center shrink-0">
                        <div className="w-9 h-9 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-800 shrink-0">
                          <QrCode className="w-6 h-6 stroke-[1.75]" />
                        </div>
                        <div className="text-right sm:text-left">
                          <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
                            Verified Serial No.
                          </div>
                          <div className="text-xs font-mono font-bold text-slate-900">
                            {transcriptSerial}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 3. 4-Column Student Credential Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 bg-slate-50 border border-slate-200 rounded-xl">
                      <div>
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          Candidate Name
                        </div>
                        <div className="text-sm font-bold text-slate-900 mt-1 truncate">
                          {candidateName}
                        </div>
                      </div>

                      <div className="sm:border-l sm:border-slate-200 sm:pl-4">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          Roll / Matric ID
                        </div>
                        <div className="text-sm font-mono font-bold text-slate-900 mt-1">
                          {activeStudent.rollId}
                        </div>
                      </div>

                      <div className="sm:border-l sm:border-slate-200 sm:pl-4">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          Class & Cohort
                        </div>
                        <div className="text-sm font-bold text-slate-900 mt-1">
                          {activeStudent.className} - Sec {cleanSection}
                        </div>
                      </div>

                      <div className="sm:border-l sm:border-slate-200 sm:pl-4">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          Attendance Record
                        </div>
                        <div className="text-sm font-bold text-emerald-600 mt-1 flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                          <span>{studentAttendanceStats.percentage}% Present</span>
                        </div>
                      </div>
                    </div>

                    {/* 4. Actual Student Subjects & Marks Table */}
                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                            <th className="py-3 px-4">Subject</th>
                            <th className="py-3 px-3 text-center whitespace-nowrap">Max Marks</th>
                            <th className="py-3 px-3 text-center whitespace-nowrap">Marks Obtained</th>
                            <th className="py-3 px-3 text-center whitespace-nowrap">Percentage</th>
                            <th className="py-3 px-3 text-center whitespace-nowrap">Grade</th>
                            <th className="py-3 px-4 text-center whitespace-nowrap">Result</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 text-xs">
                          {transcriptSummary.rows.map(row => (
                            <tr key={row.id} className="hover:bg-slate-50/70 transition-colors">
                              <td className="py-3 px-4 font-semibold text-slate-900">
                                {row.subject}
                              </td>
                              <td className="py-3 px-3 text-center font-mono text-slate-600">
                                {row.maxMarks !== null ? row.maxMarks : '—'}
                              </td>
                              <td className="py-3 px-3 text-center font-mono font-bold text-slate-900">
                                {row.hasResult && row.marksObtained !== null ? (
                                  row.marksObtained
                                ) : (
                                  <span className="text-slate-400 font-normal">—</span>
                                )}
                              </td>
                              <td className="py-3 px-3 text-center font-mono font-semibold text-slate-700">
                                {row.hasResult && row.percentage !== null ? (
                                  `${row.percentage}%`
                                ) : (
                                  <span className="text-slate-400 font-normal">—</span>
                                )}
                              </td>
                              <td className="py-3 px-3 text-center">
                                {row.hasResult ? (
                                  <span
                                    className={`inline-flex items-center justify-center min-w-[32px] px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                                      row.grade.startsWith('A')
                                        ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                        : row.grade.startsWith('B')
                                          ? 'bg-blue-50 text-blue-700 border-blue-200'
                                          : 'bg-slate-100 text-slate-700 border-slate-200'
                                    }`}
                                  >
                                    {row.grade}
                                  </span>
                                ) : (
                                  <span className="text-slate-400 font-mono">—</span>
                                )}
                              </td>
                              <td className="py-3 px-4 text-center">
                                {row.hasResult ? (
                                  <span
                                    className={`inline-flex items-center justify-center px-2.5 py-0.5 rounded-md text-[10px] font-bold tracking-wider uppercase whitespace-nowrap ${
                                      row.isPass
                                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                        : 'bg-rose-50 text-rose-700 border border-rose-200'
                                    }`}
                                  >
                                    {row.resultLabel}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-md text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap">
                                    No result announced yet
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="bg-slate-900 text-white font-bold text-xs">
                            <td className="py-3.5 px-4 uppercase tracking-wider text-[11px] whitespace-nowrap">
                              Grand Total / Aggregate
                            </td>
                            <td className="py-3.5 px-3 text-center font-mono text-slate-300">
                              {transcriptSummary.hasAnyResult ? transcriptSummary.totalMax : '—'}
                            </td>
                            <td className="py-3.5 px-3 text-center font-mono text-sm text-white">
                              {transcriptSummary.hasAnyResult
                                ? `${transcriptSummary.totalObtained} / ${transcriptSummary.totalMax}`
                                : '—'}
                            </td>
                            <td className="py-3.5 px-3 text-center font-mono text-sm text-indigo-200">
                              {transcriptSummary.hasAnyResult && transcriptSummary.overallPercentage !== null
                                ? `${transcriptSummary.overallPercentage}%`
                                : '—'}
                            </td>
                            <td className="py-3.5 px-3 text-center">
                              {transcriptSummary.hasAnyResult ? (
                                <span className="inline-flex items-center justify-center min-w-[32px] px-2 py-0.5 rounded-md text-[11px] font-bold bg-indigo-500/25 text-indigo-200 border border-indigo-400/40">
                                  {transcriptSummary.overallGrade}
                                </span>
                              ) : (
                                <span className="text-slate-400 font-mono">—</span>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-center">
                              {transcriptSummary.hasAnyResult ? (
                                <span
                                  className={`inline-flex items-center justify-center px-2.5 py-0.5 rounded-md text-[10px] font-bold tracking-wider uppercase whitespace-nowrap ${
                                    transcriptSummary.overallPass
                                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                                      : 'bg-rose-500/20 text-rose-300 border border-rose-400/30'
                                  }`}
                                >
                                  {transcriptSummary.overallStatusLabel}
                                </span>
                              ) : (
                                <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-md text-[10px] font-semibold bg-amber-500/20 text-amber-200 border border-amber-400/30 whitespace-nowrap">
                                  No result announced yet
                                </span>
                              )}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {/* Subtle Faculty Remarks Strip */}
                    <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div className="flex items-start sm:items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 shrink-0">
                          Faculty Remarks:
                        </span>
                        <span className="text-slate-700 font-medium">
                          {transcriptSummary.hasAnyResult
                            ? `${candidateName} has completed ${transcriptSummary.announcedCount} of ${transcriptSummary.totalSubjects} subject evaluations with an aggregate score of ${transcriptSummary.totalObtained}/${transcriptSummary.totalMax} (${transcriptSummary.overallPercentage}%).`
                            : `No result announced yet for ${candidateName}. Subject marks and aggregate standing will appear here once examinations are graded.`}
                        </span>
                      </div>
                      <span
                        className={`text-[11px] font-semibold shrink-0 ${
                          transcriptSummary.hasAnyResult
                            ? transcriptSummary.overallPass
                              ? 'text-emerald-700'
                              : 'text-rose-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {transcriptSummary.hasAnyResult
                          ? transcriptSummary.overallPass
                            ? `Grade ${transcriptSummary.overallGrade} • Passed`
                            : `Grade ${transcriptSummary.overallGrade} • Needs Improvement`
                          : 'No result announced yet'}
                      </span>
                    </div>

                    {/* 5. Proper Signature Lines (Blank Space ABOVE lines, Titles BELOW lines) */}
                    <div className="pt-4 grid grid-cols-3 gap-6 sm:gap-10 text-center">
                      <div>
                        {/* Blank signature space ABOVE the horizontal line */}
                        <div className="h-12 border-b border-slate-300" />
                        <div className="mt-2 text-xs font-bold text-slate-900">
                          {classTeacherSigLabel}
                        </div>
                        <div className="text-[10px] text-slate-500 font-medium">
                          Section In-Charge
                        </div>
                      </div>

                      <div>
                        {/* Blank signature space ABOVE the horizontal line */}
                        <div className="h-12 border-b border-slate-300" />
                        <div className="mt-2 text-xs font-bold text-slate-900">
                          Academic Dean
                        </div>
                        <div className="text-[10px] text-slate-500 font-medium">
                          Controller of Examinations
                        </div>
                      </div>

                      <div>
                        {/* Blank stamp space ABOVE the horizontal line */}
                        <div className="h-12 border-b border-slate-300" />
                        <div className="mt-2 text-xs font-bold text-slate-900">
                          Registrar Seal & Stamp
                        </div>
                        <div className="text-[10px] text-slate-500 font-medium">
                          Official Institutional Registry
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
                </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Requirement 8 & 9: EDIT STUDENT PROFILE MODAL (Only Institutional Admin & Registrar) */}
      {editProfileModalOpen && canManageAdmissionsAndProfiles && activeStudent && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit Student Profile"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setEditProfileModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-2xl overflow-hidden animate-in fade-in max-h-[90vh] flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="p-4 sm:px-6 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-indigo-600 flex items-center justify-center text-white">
                  <Pencil className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-bold">Edit Student Profile</h3>
                  <p className="text-xs text-indigo-300">
                    {activeStudent.fullName} • {activeStudent.rollId}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditProfileModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                aria-label="Close dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSaveEditProfile} className="p-4 sm:p-6 overflow-y-auto space-y-6 text-xs">
              {/* Requirement 9: Image / Avatar Section */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-3 flex items-center gap-2">
                  <Camera className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Student Photo & Avatar</span>
                </h4>
                <div className="flex flex-col sm:flex-row items-center gap-4">
                  {/* Photo Preview */}
                  <div className="w-20 h-20 rounded-2xl overflow-hidden bg-gradient-to-tr from-indigo-600 to-indigo-800 flex items-center justify-center font-bold text-white text-3xl shadow-md border-2 border-indigo-200 dark:border-indigo-700 shrink-0">
                    {editAvatar ? (
                      <img
                        src={editAvatar}
                        alt="Preview"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      editFullName ? editFullName.charAt(0) : 'S'
                    )}
                  </div>

                  {/* Upload Controls */}
                  <div className="flex-1 space-y-2 w-full">
                    <div className="flex flex-wrap items-center gap-2">
                      <label
                        htmlFor="edit-modal-photo-upload"
                        className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold cursor-pointer transition-colors inline-flex items-center gap-1.5 shadow-xs"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Upload Photo (Max {MAX_IMAGE_UPLOAD_KB} KB)</span>
                      </label>
                      <input
                        id="edit-modal-photo-upload"
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) {
                            validateAndCompressPhotoFile(file, setEditAvatar);
                          }
                        }}
                        className="hidden"
                      />

                      {editAvatar && (
                        <button
                          type="button"
                          onClick={() => setEditAvatar('')}
                          className="px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 font-semibold hover:bg-rose-100 transition-colors inline-flex items-center gap-1.5"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Clear Photo</span>
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Max upload size: <strong>{MAX_IMAGE_UPLOAD_KB} KB</strong> (JPG, PNG, or WebP).
                    </p>

                    <div>
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                        Or enter direct Image URL:
                      </label>
                      <input
                        type="url"
                        value={editAvatar}
                        onChange={(e) => setEditAvatar(e.target.value)}
                        placeholder="https://example.com/student-photo.jpg"
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-xs"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Personal Details */}
              <div>
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-3">
                  Academic & Personal Information
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Full Legal Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={editFullName}
                      onChange={e => setEditFullName(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Assigned Unique Student ID (Auto-Generated)
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={editRollId}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/70 text-indigo-600 dark:text-indigo-300 font-mono font-bold cursor-not-allowed"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Enrolled Class <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={editClass}
                      onChange={e => {
                        const newClass = e.target.value;
                        setEditClass(newClass);
                        const cObj = classes.find(c => c.name === newClass);
                        const firstSecCode =
                          cObj?.sections && cObj.sections.length > 0
                            ? cObj.sections[0].name.replace(/^section\s+/i, '').trim() || 'A'
                            : 'A';
                        setEditSection(firstSecCode);
                        setEditTeacher(getSectionInChargeFromClass(newClass, firstSecCode));
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                    >
                      {classes.map(c => (
                        <option key={c.id} value={c.name}>{c.name} ({c.program})</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Section
                    </label>
                    <select
                      value={editSection}
                      onChange={e => {
                        const nextSec = e.target.value;
                        setEditSection(nextSec);
                        setEditTeacher(getSectionInChargeFromClass(editClass, nextSec));
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                    >
                      {(() => {
                        const targetCls = classes.find(c => c.name === editClass);
                        if (targetCls?.sections && targetCls.sections.length > 0) {
                          return targetCls.sections.map(sec => {
                            const code = sec.name.replace(/^section\s+/i, '').trim() || sec.name;
                            const label = /^section\s+/i.test(sec.name) ? sec.name : `Section ${sec.name}`;
                            return (
                              <option key={sec.id} value={code}>
                                {label}
                              </option>
                            );
                          });
                        }
                        return ['A', 'B', 'C', 'D'].map(code => (
                          <option key={code} value={code}>
                            Section {code}
                          </option>
                        ));
                      })()}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Class In-Charge (Auto-Selected by Section)
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={editTeacher || 'Not assigned yet'}
                      className={`w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 focus:outline-none cursor-not-allowed ${
                        !editTeacher || editTeacher === 'Not assigned yet'
                          ? 'italic text-slate-400 dark:text-slate-500 font-medium'
                          : 'text-emerald-700 dark:text-emerald-300 font-semibold'
                      }`}
                    />
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Enrollment Status
                    </label>
                    <select
                      value={editStatus}
                      onChange={e => setEditStatus(e.target.value as any)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                    >
                      <option value="Active">Active</option>
                      <option value="Archived">Archived</option>
                      <option value="Suspended">Suspended</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Gender
                    </label>
                    <select
                      value={editGender}
                      onChange={e => setEditGender(e.target.value as any)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                    >
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Date of Birth
                    </label>
                    <input
                      type="date"
                      value={editDob}
                      onChange={e => setEditDob(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Blood Group
                    </label>
                    <select
                      value={editBloodGroup}
                      onChange={e => setEditBloodGroup(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                    >
                      <option value="A+">A+</option>
                      <option value="A-">A-</option>
                      <option value="B+">B+</option>
                      <option value="B-">B-</option>
                      <option value="O+">O+</option>
                      <option value="O-">O-</option>
                      <option value="AB+">AB+</option>
                      <option value="AB-">AB-</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Residential Address
                    </label>
                    <input
                      type="text"
                      value={editAddress}
                      onChange={e => setEditAddress(e.target.value)}
                      placeholder="e.g. Sector F-7/2, Islamabad"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>
              </div>

              {/* Guardian & Emergency Info */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider mb-3">
                  Parent / Guardian Details
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Guardian Name
                    </label>
                    <input
                      type="text"
                      value={editGuardianName}
                      onChange={e => setEditGuardianName(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Relationship
                    </label>
                    <select
                      value={editGuardianRelation}
                      onChange={e => setEditGuardianRelation(e.target.value as any)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                    >
                      <option value="Father">Father</option>
                      <option value="Mother">Mother</option>
                      <option value="Guardian">Legal Guardian</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Emergency Phone
                    </label>
                    <input
                      type="tel"
                      value={editGuardianPhone}
                      onChange={e => setEditGuardianPhone(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Primary Email (Optional)
                    </label>
                    <input
                      type="email"
                      value={editGuardianEmail}
                      onChange={e => setEditGuardianEmail(e.target.value)}
                      placeholder="Leave blank if not provided"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-slate-600 dark:text-slate-300 font-medium mb-1">
                      Occupation
                    </label>
                    <input
                      type="text"
                      value={editGuardianOccupation}
                      onChange={e => setEditGuardianOccupation(e.target.value)}
                      placeholder="e.g. Civil Engineer, Doctor, Professor"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="sm:col-span-2 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="block text-slate-600 dark:text-slate-300 font-medium">
                        Guardian Residential Address
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-xs text-indigo-600 dark:text-indigo-400 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={editSameAddress}
                          onChange={e => {
                            setEditSameAddress(e.target.checked);
                            if (e.target.checked) setEditGuardianAddress(editAddress);
                          }}
                          className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span>Same as student address</span>
                      </label>
                    </div>
                    <input
                      type="text"
                      disabled={editSameAddress}
                      value={editSameAddress ? editAddress : editGuardianAddress}
                      onChange={e => setEditGuardianAddress(e.target.value)}
                      placeholder="e.g. Sector F-7/2, Islamabad"
                      className={`w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
                        editSameAddress ? 'opacity-70 bg-slate-100 dark:bg-slate-800/40 cursor-not-allowed' : ''
                      }`}
                    />
                  </div>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditProfileModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold cursor-pointer transition-colors shadow-xs flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Save Profile Changes</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Requirement 2: FLOATING NEW ADMISSION CTA (Accessible only to Institutional Admin & Registrar) */}
      {canManageAdmissionsAndProfiles && (
        <div className="fixed bottom-6 right-6 z-40">
          <button
            type="button"
            onClick={() => setAdmissionModalOpen(true)}
            className="group flex items-center gap-2.5 px-5 py-3 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm shadow-xl hover:shadow-2xl hover:scale-105 active:scale-95 transition-all duration-200 cursor-pointer ring-4 ring-indigo-500/20 focus:outline-none focus:ring-4 focus:ring-indigo-500/50"
            title="New Student Admission"
            aria-label="New Student Admission"
          >
            <UserPlus className="w-5 h-5 transition-transform group-hover:rotate-6" />
            <span>New Admission</span>
          </button>
        </div>
      )}
      {/* Student Account Created & Login Credentials Modal */}
      {createdStudentCreds && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
          onClick={() => setCreatedStudentCreds(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-6 overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/80 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 dark:text-slate-100 text-base">
                  Student Account & Login ID Generated
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Profile registered for {createdStudentCreds.fullName}
                </p>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-3 text-xs">
              <div>
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  Unique Student Roll ID
                </span>
                <div className="flex items-center justify-between mt-1 p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                  <span className="font-mono text-sm font-bold text-indigo-600 dark:text-indigo-400">
                    {createdStudentCreds.rollId}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(createdStudentCreds.rollId);
                      setCopiedCreds(true);
                      setTimeout(() => setCopiedCreds(false), 2000);
                    }}
                    className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    title="Copy Student ID"
                  >
                    {copiedCreds ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {createdStudentCreds.accessCode && (
                <div>
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    Student Access Code (Save Now • Shown Once)
                  </span>
                  <div className="flex items-center justify-between mt-1 p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                    <span className="font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400">
                      {createdStudentCreds.accessCode}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(createdStudentCreds.accessCode);
                        setCopiedCreds(true);
                        setTimeout(() => setCopiedCreds(false), 2000);
                      }}
                      className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      title="Copy Access Code"
                    >
                      {copiedCreds ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              <div>
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  Authentication &amp; Authority Mode
                </span>
                <div className="mt-1 p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-800 dark:text-emerald-300 font-semibold">
                  Verified Student Portal Login • View-Only Access (Zero Edit Authority)
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-700/80 text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <span>
                  The student signs in using Roll ID ({createdStudentCreds.rollId}) and their Access Code (or the last 4 digits of the registered guardian phone).
                </span>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(
                    `Student Portal Credentials\nName: ${createdStudentCreds.fullName}\nStudent ID: ${createdStudentCreds.rollId}${
                      createdStudentCreds.accessCode ? `\nAccess Code: ${createdStudentCreds.accessCode}` : ''
                    }\nAccess Mode: View-Only Portal`
                  );
                  setCopiedCreds(true);
                  setTimeout(() => setCopiedCreds(false), 2000);
                }}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer flex items-center gap-1.5"
              >
                {copiedCreds ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCreds ? 'Copied' : 'Copy Credentials'}</span>
              </button>

              <button
                type="button"
                onClick={() => setCreatedStudentCreds(null)}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-xs cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Permanent Delete Student Confirmation Modal */}
      {studentToDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Delete Student"
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
          onClick={() => setStudentToDelete(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-rose-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-5 h-5" />
                <div>
                  <h3 className="text-sm font-bold">Delete Student Permanently</h3>
                  <p className="text-xs text-rose-100">Irreversible record removal</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStudentToDelete(null)}
                className="text-white/80 hover:text-white cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                Are you sure you want to permanently delete{' '}
                <strong className="text-slate-900 dark:text-white">{studentToDelete.fullName}</strong>{' '}
                (<span className="font-mono">{studentToDelete.rollId}</span>, {studentToDelete.className})?
              </p>

              <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-800 dark:text-rose-200 space-y-1.5">
                <p className="font-bold">The following records will be permanently removed:</p>
                <ul className="list-disc list-inside space-y-0.5 text-[11px]">
                  <li>Student profile and student portal login account</li>
                  <li>
                    Attendance records (
                    {attendance.filter(a => a.targetId === studentToDelete.id).length})
                  </li>
                  <li>
                    Examination scores (
                    {examScores.filter(sc => sc.studentId === studentToDelete.id).length})
                  </li>
                  <li>
                    Unpaid fee invoices (
                    {
                      feeInvoices.filter(
                        inv => inv.studentId === studentToDelete.id && inv.paidAmount <= 0
                      ).length
                    }
                    )
                  </li>
                </ul>
                <p className="text-[11px] pt-1 text-slate-700 dark:text-slate-300 font-medium">
                  Historical fee payment receipts are preserved for financial audit integrity. Use{' '}
                  <strong>Archive Student</strong> instead if you want to keep academic history.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setStudentToDelete(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isDeletingStudent}
                  onClick={handleConfirmDeleteStudent}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold shadow-xs cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isDeletingStudent ? 'Deleting...' : 'Delete Permanently'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
