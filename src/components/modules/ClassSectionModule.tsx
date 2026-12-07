import React, { useState, useMemo, useEffect } from 'react';
import { useEMS } from '../../context/EMSContext';
import { useAuth } from '../../context/AuthContext';
import { ClassGroup, ClassSection, CurriculumStreamType } from '../../types';
import {
  getDefaultSectionStream,
  getSectionStreamMeta,
  formatCompactSubjectLabel,
  formatStudentDisplayName,
  sortAcademicClassesNumerically,
  getClassLevelBadge,
  getCompactSectionStreamBadge,
  addSubjectToSectionList,
  removeSubjectFromSectionList,
} from '../../utils/academicCalculations';
import {
  GraduationCap,
  Plus,
  Pencil,
  Trash2,
  Building2,
  Users,
  X,
  CheckCircle2,
  BookOpen,
  UserCheck,
  Search,
  Layers,
  ArrowRight,
  AlertTriangle,
} from 'lucide-react';

interface ClassSectionModuleProps {
  onSelectStudent?: (studentId: string) => void;
  onNavigate?: (module: string) => void;
}

// Helper to normalize section labels so "A" and "Section A" match seamlessly
const normalizeSectionCode = (val: string): string => {
  return (val || '').replace(/^section\s+/i, '').trim().toLowerCase();
};

const formatSectionDisplay = (val: string): string => {
  const trimmed = (val || '').trim();
  if (!trimmed) return 'Section A';
  if (/^section\s+/i.test(trimmed)) return trimmed;
  return `Section ${trimmed}`;
};

export const ClassSectionModule: React.FC<ClassSectionModuleProps> = ({
  onSelectStudent,
  onNavigate,
}) => {
  const {
    classes,
    students,
    staff,
    exams,
    timetable,
    classFeeStructures,
    currentInstitution,
    currentRole,
    addClass,
    updateClass,
    deleteClass,
    addSection,
    updateSection,
    deleteSection,
  } = useEMS();

  const { userProfile } = useAuth();

  const canManageClasses =
    currentRole === 'institution_admin' ||
    currentRole === 'super_admin' ||
    currentRole === 'registrar' ||
    userProfile?.role === 'institution_admin' ||
    Boolean(userProfile?.authorities?.includes('admin'));

  // Strictly scoped classes, sorted in proper numerical order (Class 7, Class 8, Class 9, Class 10)
  const instClasses = useMemo(() => {
    const raw = classes.filter(
      c => Boolean(currentInstitution.id) && c.institutionId === currentInstitution.id
    );
    return sortAcademicClassesNumerically(raw);
  }, [classes, currentInstitution.id]);

  const instStudents = useMemo(
    () =>
      students.filter(
        s => Boolean(currentInstitution.id) && s.institutionId === currentInstitution.id
      ),
    [students, currentInstitution.id]
  );

  const availableTeachers = useMemo(
    () =>
      staff.filter(
        s =>
          Boolean(currentInstitution.id) &&
          s.institutionId === currentInstitution.id &&
          (s.roleType === 'Teaching' || s.authorities?.includes('teacher'))
      ),
    [staff, currentInstitution.id]
  );

  // Selected Class ID & View Tab ('overview' = Classes & Sections, 'incharge' = Dedicated Class In-Charge Section)
  const [activeSubTab, setActiveSubTab] = useState<'overview' | 'incharge'>('overview');
  const [selectedClassId, setSelectedClassId] = useState<string>(() => {
    const class8 = instClasses.find(c => c.name.toLowerCase().includes('class 8'));
    return class8?.id || instClasses[0]?.id || '';
  });

  // Keep selectedClassId valid when classes list changes or institution switches
  useEffect(() => {
    if (instClasses.length === 0) {
      setSelectedClassId('');
    } else if (!instClasses.some(c => c.id === selectedClassId)) {
      const class8 = instClasses.find(c => c.name.toLowerCase().includes('class 8'));
      setSelectedClassId(class8?.id || instClasses[0].id);
    }
  }, [instClasses, selectedClassId]);

  const selectedClass = useMemo(
    () => instClasses.find(c => c.id === selectedClassId) || instClasses[0] || null,
    [instClasses, selectedClassId]
  );

  // Helper to get sections of any ClassGroup (with fallback if legacy class has no sections array yet)
  const getSectionsForClass = (cls: ClassGroup | null): ClassSection[] => {
    if (!cls) return [];
    const defaultStream = getDefaultSectionStream(cls.name);
    if (cls.sections && cls.sections.length > 0) {
      return cls.sections.map(sec => ({
        ...sec,
        curriculumStream: sec.curriculumStream || defaultStream,
      }));
    }
    return [
      {
        id: `sec-default-${cls.id}`,
        name: 'Section A',
        room: '',
        capacity: cls.capacity || 40,
        curriculumStream: defaultStream,
      },
    ];
  };

  const selectedClassSections = useMemo(
    () => getSectionsForClass(selectedClass),
    [selectedClass]
  );

  // Helper to get students belonging to a specific class
  const getStudentsForClass = (cls: ClassGroup | null) => {
    if (!cls) return [];
    return instStudents.filter(
      s => s.classId === cls.id || s.className.toLowerCase() === cls.name.toLowerCase()
    );
  };

  // =========================================================================
  // INTERACTIVE SECTION DETAILS POPUP MODAL STATE
  // =========================================================================
  const [detailSectionId, setDetailSectionId] = useState<string | null>(null);
  const [detailStream, setDetailStream] = useState<CurriculumStreamType>('middle_level');
  const [detailBooks, setDetailBooks] = useState<string[]>([]);
  const [customSubjectInput, setCustomSubjectInput] = useState<string>('');
  const [detailInChargeId, setDetailInChargeId] = useState<string>('');
  const [detailSectionName, setDetailSectionName] = useState<string>('');
  const [detailSectionCapacity, setDetailSectionCapacity] = useState<number>(40);
  const [detailStudentSearch, setDetailStudentSearch] = useState<string>('');

  const activeDetailSection = useMemo(() => {
    if (!detailSectionId || !selectedClass) return null;
    return selectedClassSections.find(s => s.id === detailSectionId) || null;
  }, [detailSectionId, selectedClass, selectedClassSections]);

  const handleOpenSectionDetailsModal = (sec: ClassSection) => {
    if (!selectedClass) return;
    const initialStream = sec.curriculumStream || getDefaultSectionStream(selectedClass.name);
    const streamMeta = getSectionStreamMeta(
      selectedClass.name,
      initialStream,
      undefined,
      sec.subjects ?? sec.customSubjects
    );
    setDetailSectionId(sec.id);
    setDetailStream(initialStream);
    setDetailBooks(streamMeta.books);
    setCustomSubjectInput('');
    setDetailInChargeId(sec.inChargeId || '');
    setDetailSectionName(formatSectionDisplay(sec.name));
    setDetailSectionCapacity(sec.capacity || 40);
    setDetailStudentSearch('');
  };

  const handleChangeDetailStream = (nextStream: CurriculumStreamType) => {
    if (!selectedClass) return;
    setDetailStream(nextStream);
    const defaultMeta = getSectionStreamMeta(
      selectedClass.name,
      nextStream,
      undefined
    );
    setDetailBooks(defaultMeta.books);
    if (activeDetailSection && canManageClasses) {
      updateSection(
        selectedClass.id,
        activeDetailSection.id,
        {
          curriculumStream: nextStream,
          subjects: defaultMeta.books,
          customSubjects: defaultMeta.books,
        },
        { silent: true }
      );
    }
  };

  const handleRemoveDetailSubject = (subjectToRemove: string) => {
    if (!canManageClasses) return;
    const nextBooks = removeSubjectFromSectionList(detailBooks, subjectToRemove);
    setDetailBooks(nextBooks);
    if (selectedClass && activeDetailSection) {
      updateSection(
        selectedClass.id,
        activeDetailSection.id,
        { subjects: nextBooks, customSubjects: nextBooks },
        { silent: true }
      );
    }
  };

  const handleAddDetailSubject = () => {
    if (!canManageClasses || !customSubjectInput.trim()) return;
    const nextBooks = addSubjectToSectionList(detailBooks, customSubjectInput);
    setDetailBooks(nextBooks);
    setCustomSubjectInput('');
    if (selectedClass && activeDetailSection) {
      updateSection(
        selectedClass.id,
        activeDetailSection.id,
        { subjects: nextBooks, customSubjects: nextBooks },
        { silent: true }
      );
    }
  };

  const handleResetStreamDefaultBooks = () => {
    if (!canManageClasses || !selectedClass) return;
    const defaultMeta = getSectionStreamMeta(
      selectedClass.name,
      detailStream,
      undefined
    );
    setDetailBooks(defaultMeta.defaultBooks);
    if (activeDetailSection) {
      updateSection(
        selectedClass.id,
        activeDetailSection.id,
        {
          subjects: defaultMeta.defaultBooks,
          customSubjects: defaultMeta.defaultBooks,
        },
        { silent: true }
      );
    }
  };

  const handleSaveSectionDetailsModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClass || !activeDetailSection) return;

    const chosenTeacher = availableTeachers.find(t => t.id === detailInChargeId);
    const formattedName = formatSectionDisplay(detailSectionName || activeDetailSection.name);

    updateSection(selectedClass.id, activeDetailSection.id, {
      name: formattedName,
      capacity: Math.max(1, Number(detailSectionCapacity) || 40),
      curriculumStream: detailStream,
      subjects: [...detailBooks],
      customSubjects: [...detailBooks],
      inChargeId: chosenTeacher ? chosenTeacher.id : undefined,
      inChargeName: chosenTeacher ? chosenTeacher.fullName : undefined,
    });

    setDetailSectionId(null);
  };

  // =========================================================================
  // DELETE CONFIRMATION MODAL STATE (Class & Section with dependency checks)
  // =========================================================================
  const [deleteConfirm, setDeleteConfirm] = useState<
    | { type: 'class'; cls: ClassGroup }
    | { type: 'section'; cls: ClassGroup; sec: ClassSection }
    | null
  >(null);

  const handleRequestDeleteActiveDetailSection = () => {
    if (!selectedClass || !activeDetailSection) return;
    setDeleteConfirm({ type: 'section', cls: selectedClass, sec: activeDetailSection });
  };

  const handleConfirmDelete = () => {
    if (!deleteConfirm) return;
    if (deleteConfirm.type === 'class') {
      deleteClass(deleteConfirm.cls.id);
    } else {
      deleteSection(deleteConfirm.cls.id, deleteConfirm.sec.id);
      setDetailSectionId(null);
    }
    setDeleteConfirm(null);
  };

  // Total enrolled students in the active section (unfiltered by search)
  const totalEnrolledInDetailSection = useMemo(() => {
    if (!selectedClass || !activeDetailSection) return 0;
    return getStudentsForClass(selectedClass).filter(
      s => normalizeSectionCode(s.section) === normalizeSectionCode(activeDetailSection.name)
    ).length;
  }, [selectedClass, activeDetailSection, instStudents]);

  // Students enrolled in the currently opened Section Details modal
  const detailSectionStudents = useMemo(() => {
    if (!selectedClass || !activeDetailSection) return [];
    const inSec = getStudentsForClass(selectedClass).filter(
      s => normalizeSectionCode(s.section) === normalizeSectionCode(activeDetailSection.name)
    );
    if (!detailStudentSearch.trim()) return inSec;
    const q = detailStudentSearch.toLowerCase().trim();
    return inSec.filter(
      s =>
        s.fullName.toLowerCase().includes(q) ||
        s.rollId.toLowerCase().includes(q) ||
        s.guardian.name.toLowerCase().includes(q)
    );
  }, [selectedClass, activeDetailSection, instStudents, detailStudentSearch]);

  const isCollegeInstitution = useMemo(() => {
    const instType = (currentInstitution.type || '').toLowerCase();
    const instName = (currentInstitution.name || '').toLowerCase();
    return (
      instType === 'college' ||
      instType === 'university' ||
      instName.includes('college') ||
      instName.includes('university')
    );
  }, [currentInstitution.type, currentInstitution.name]);

  const [suggestionMode, setSuggestionMode] = useState<'school' | 'college'>(
    isCollegeInstitution ? 'college' : 'school'
  );

  useEffect(() => {
    setSuggestionMode(isCollegeInstitution ? 'college' : 'school');
  }, [isCollegeInstitution]);

  const schoolClassPresets = useMemo(
    () => [
      {
        name: 'Playgroup (PG)',
        prog: 'Early Childhood Education (Playgroup • NCF)',
        subjects:
          'English Phonics, Numbers & Shapes, Urdu Oral, General Awareness, Art & Craft, Rhymes',
        group: 'Early Years',
      },
      {
        name: 'Nursery',
        prog: 'Early Childhood Education (Nursery Foundation • NCF)',
        subjects:
          'English Reading & Tracing, Counting & Numbers, Urdu Qaida, Islamiyat Oral, Drawing & Coloring',
        group: 'Early Years',
      },
      {
        name: 'KG',
        prog: 'Early Childhood Education (Kindergarten • NCF)',
        subjects: 'English, Mathematics, Urdu, General Knowledge, Islamiyat Oral, Art & Activity',
        group: 'Early Years',
      },
      {
        name: 'Prep',
        prog: 'Pre-Primary Preparation (Prep Class • NCF)',
        subjects: 'English, Mathematics, Urdu, General Knowledge, Islamiyat, Nazra Quran, Drawing',
        group: 'Early Years',
      },
      {
        name: 'Class 1',
        prog: 'Primary School — Grade 1 (National Curriculum Framework)',
        subjects: 'English, Mathematics, Urdu, General Knowledge, Islamiyat, Computer Basics, Arts',
        group: 'Classes 1–10',
      },
      {
        name: 'Class 2',
        prog: 'Primary School — Grade 2 (National Curriculum Framework)',
        subjects: 'English, Mathematics, Urdu, General Knowledge, Islamiyat, Computer Basics, Arts',
        group: 'Classes 1–10',
      },
      {
        name: 'Class 3',
        prog: 'Primary School — Grade 3 (National Curriculum Framework)',
        subjects:
          'English, Mathematics, Urdu, General Science, Social Studies, Islamiyat, Computer',
        group: 'Classes 1–10',
      },
      {
        name: 'Class 4',
        prog: 'Primary School — Grade 4 (National Curriculum Framework)',
        subjects:
          'English, Mathematics, Urdu, General Science, Social Studies, Islamiyat, Computer',
        group: 'Classes 1–10',
      },
      {
        name: 'Class 5',
        prog: 'Primary School — Grade 5 (National Curriculum Framework)',
        subjects:
          'English, Mathematics, Urdu, General Science, Social Studies, Islamiyat, Computer',
        group: 'Classes 1–10',
      },
      {
        name: 'Class 6',
        prog: 'Middle School — Grade 6 (National Curriculum Framework)',
        subjects:
          'English, Urdu, Mathematics, General Science, History, Geography, Islamiat (or Ethics for non-Muslim students), Tarjumat-ul-Quran Majeed, Computer Education',
        group: 'Classes 1–10',
      },
      {
        name: 'Class 7',
        prog: 'Middle School — Grade 7 (National Curriculum Framework)',
        subjects:
          'English, Urdu, Mathematics, General Science, History, Geography, Islamiat (or Ethics for non-Muslim students), Tarjumat-ul-Quran Majeed, Computer Education',
        group: 'Classes 1–10',
      },
      {
        name: 'Class 8',
        prog: 'Middle School — Grade 8 (National Curriculum Framework)',
        subjects:
          'English, Urdu, Mathematics, General Science, History, Geography, Islamiat (or Ethics for non-Muslim students), Tarjumat-ul-Quran Majeed, Computer Education',
        group: 'Classes 1–10',
      },
      {
        name: 'Class 9',
        prog: 'Secondary School Certificate — Part I (Matriculation — Biology & Computer Streams)',
        subjects:
          'English, Urdu, Islamiat (or Ethics for non-Muslim students), Pakistan Studies, Tarjumat-ul-Quran Majeed, Mathematics, Physics, Chemistry, Biology, Computer Science',
        group: 'Classes 1–10',
      },
      {
        name: 'Class 10',
        prog: 'Secondary School Certificate — Part II (Matriculation — Biology & Computer Streams)',
        subjects:
          'English, Urdu, Islamiat (or Ethics for non-Muslim students), Pakistan Studies, Tarjumat-ul-Quran Majeed, Mathematics, Physics, Chemistry, Biology, Computer Science',
        group: 'Classes 1–10',
      },
    ],
    []
  );

  const collegeClassPresets = useMemo(
    () => [
      {
        name: 'Class 9',
        prog: 'Secondary School Certificate — Part I (Matriculation — Biology & Computer Streams)',
        subjects:
          'English, Urdu, Islamiat (or Ethics for non-Muslim students), Pakistan Studies, Tarjumat-ul-Quran Majeed, Mathematics, Physics, Chemistry, Biology, Computer Science',
        group: '9th & 10th (SSC)',
      },
      {
        name: 'Class 10',
        prog: 'Secondary School Certificate — Part II (Matriculation — Biology & Computer Streams)',
        subjects:
          'English, Urdu, Islamiat (or Ethics for non-Muslim students), Pakistan Studies, Tarjumat-ul-Quran Majeed, Mathematics, Physics, Chemistry, Biology, Computer Science',
        group: '9th & 10th (SSC)',
      },
      {
        name: 'Class 11 (FSc Pre-Medical)',
        prog: 'Higher Secondary School Certificate — Part I (Pre-Medical)',
        subjects: 'Biology, Physics, Chemistry, English, Urdu, Islamiyat',
        group: '11th & 12th (HSSC)',
      },
      {
        name: 'Class 11 (FSc Pre-Engineering)',
        prog: 'Higher Secondary School Certificate — Part I (Pre-Engineering)',
        subjects: 'Mathematics, Physics, Chemistry, English, Urdu, Islamiyat',
        group: '11th & 12th (HSSC)',
      },
      {
        name: 'Class 11 (ICS)',
        prog: 'Higher Secondary School Certificate — Part I (Computer Science)',
        subjects: 'Computer Science, Mathematics, Physics, English, Urdu, Islamiyat',
        group: '11th & 12th (HSSC)',
      },
      {
        name: 'Class 12 (FSc Pre-Medical)',
        prog: 'Higher Secondary School Certificate — Part II (Pre-Medical)',
        subjects: 'Biology, Physics, Chemistry, English, Urdu, Pak Study',
        group: '11th & 12th (HSSC)',
      },
      {
        name: 'Class 12 (FSc Pre-Engineering)',
        prog: 'Higher Secondary School Certificate — Part II (Pre-Engineering)',
        subjects: 'Mathematics, Physics, Chemistry, English, Urdu, Pak Study',
        group: '11th & 12th (HSSC)',
      },
      {
        name: 'Class 12 (ICS)',
        prog: 'Higher Secondary School Certificate — Part II (Computer Science)',
        subjects: 'Computer Science, Mathematics, Physics, English, Urdu, Pak Study',
        group: '11th & 12th (HSSC)',
      },
    ],
    []
  );

  // =========================================================================
  // MODAL 1: ADD / EDIT CLASS STATE
  // =========================================================================
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassGroup | null>(null);
  const [classNameInput, setClassNameInput] = useState('');
  const [classProgramInput, setClassProgramInput] = useState('');
  const [classSubjectsInput, setClassSubjectsInput] = useState(
    'Mathematics, English, Computer Science, Physics, Chemistry, Urdu, Islamiyat, Pak Study'
  );
  const [initialSectionCount, setInitialSectionCount] = useState<number>(3);
  const [defaultSectionCapacity, setDefaultSectionCapacity] = useState<number>(40);

  const handleOpenAddClass = () => {
    setEditingClass(null);
    const mode = isCollegeInstitution ? 'college' : 'school';
    setSuggestionMode(mode);

    const activePresets = mode === 'college' ? collegeClassPresets : schoolClassPresets;
    const existingNames = new Set(instClasses.map(c => c.name.toLowerCase().trim()));
    const nextSuggested =
      activePresets.find(p => !existingNames.has(p.name.toLowerCase())) || activePresets[0];

    setClassNameInput(nextSuggested.name);
    setClassProgramInput(nextSuggested.prog);
    setClassSubjectsInput(nextSuggested.subjects);
    setInitialSectionCount(3);
    setDefaultSectionCapacity(40);
    setClassModalOpen(true);
  };

  const handleOpenEditClass = (cls: ClassGroup, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingClass(cls);
    setSuggestionMode(isCollegeInstitution ? 'college' : 'school');
    setClassNameInput(cls.name);
    setClassProgramInput(cls.program);
    setClassSubjectsInput((cls.subjects || []).join(', '));
    setClassModalOpen(true);
  };

  const handleSaveClass = (e: React.FormEvent) => {
    e.preventDefault();
    if (!classNameInput.trim()) return;

    const subjectsList = classSubjectsInput
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);

    if (editingClass) {
      updateClass(editingClass.id, {
        name: classNameInput.trim(),
        program: classProgramInput.trim() || 'National Curriculum Framework (NCF)',
        subjects: subjectsList,
      });
    } else {
      const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
      const count = Math.max(1, Math.min(6, Number(initialSectionCount) || 1));
      const defaultStream = getDefaultSectionStream(classNameInput.trim());
      const generatedSections: ClassSection[] = Array.from({ length: count }).map((_, idx) => ({
        id: `sec-${Date.now()}-${idx}`,
        name: `Section ${letters[idx] || idx + 1}`,
        room: '',
        capacity: Number(defaultSectionCapacity) || 40,
        curriculumStream: defaultStream,
      }));

      const created = addClass({
        institutionId: currentInstitution.id,
        name: classNameInput.trim(),
        program:
          classProgramInput.trim() ||
          currentInstitution.curriculum ||
          'Secondary School Certificate - Part I (Science & Arts)',
        room: '',
        capacity: generatedSections[0]?.capacity || 40,
        classTeacherId: '',
        classTeacherName: 'Unassigned',
        subjects: subjectsList,
        sections: generatedSections,
      });
      setSelectedClassId(created.id);
    }

    setClassModalOpen(false);
  };

  // =========================================================================
  // MODAL 2: ADD NEW SECTION IN SELECTED CLASS
  // =========================================================================
  const [sectionModalOpen, setSectionModalOpen] = useState(false);
  const [sectionNameInput, setSectionNameInput] = useState('');
  const [sectionCapacityInput, setSectionCapacityInput] = useState<number>(40);
  const [sectionInChargeIdInput, setSectionInChargeIdInput] = useState('');
  const [sectionStreamInput, setSectionStreamInput] = useState<CurriculumStreamType>('middle_level');

  const handleOpenAddSection = () => {
    if (!selectedClass) return;
    const existingSecs = getSectionsForClass(selectedClass);
    const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const nextLetter = letters[existingSecs.length] || String(existingSecs.length + 1);
    setSectionNameInput(`Section ${nextLetter}`);
    setSectionCapacityInput(40);
    setSectionInChargeIdInput('');
    setSectionStreamInput(getDefaultSectionStream(selectedClass.name));
    setSectionModalOpen(true);
  };

  const handleSaveNewSection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClass || !sectionNameInput.trim()) return;

    const formattedName = formatSectionDisplay(sectionNameInput);
    const chosenTeacher = availableTeachers.find(t => t.id === sectionInChargeIdInput);
    const resolvedStream = sectionStreamInput || getDefaultSectionStream(selectedClass.name);

    addSection(selectedClass.id, {
      name: formattedName,
      room: '',
      capacity: Number(sectionCapacityInput) || 40,
      inChargeId: chosenTeacher ? chosenTeacher.id : undefined,
      inChargeName: chosenTeacher ? chosenTeacher.fullName : undefined,
      curriculumStream: resolvedStream,
    });

    setSectionModalOpen(false);
  };

  // Close topmost modal on Escape key
  useEffect(() => {
    const anyModalOpen =
      Boolean(deleteConfirm) || Boolean(detailSectionId) || classModalOpen || sectionModalOpen;
    if (!anyModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (deleteConfirm) {
        setDeleteConfirm(null);
      } else if (sectionModalOpen) {
        setSectionModalOpen(false);
      } else if (classModalOpen) {
        setClassModalOpen(false);
      } else if (detailSectionId) {
        setDetailSectionId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [deleteConfirm, detailSectionId, classModalOpen, sectionModalOpen]);

  return (
    <div className="bg-slate-50 dark:bg-slate-950/60 text-slate-900 dark:text-slate-100 rounded-2xl p-4 sm:p-6 border border-slate-200/80 dark:border-slate-800 space-y-6">
      {/* =====================================================================
          TOP HEADER BANNER CARD
         ===================================================================== */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs p-5 sm:px-6 sm:py-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-100 dark:border-indigo-800/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                Classes & Academic Sections
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                Configure academic grade levels, curriculum streams, capacity limits, and section In-Charges.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 shrink-0">
          {/* Section Switcher: Classes & Sections vs Class In-Charge */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setActiveSubTab('overview')}
              className={`px-3.5 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                activeSubTab === 'overview'
                  ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-2xs font-bold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Classes & Sections</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('incharge')}
              className={`px-3.5 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                activeSubTab === 'incharge'
                  ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-2xs font-bold'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Class In-Charge ({instClasses.length})</span>
            </button>
          </div>

          {canManageClasses && (
            <button
              type="button"
              onClick={handleOpenAddClass}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs sm:text-sm shadow-xs transition-all cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Add Class</span>
            </button>
          )}
        </div>
      </div>

      {/* =====================================================================
          EMPTY STATE WHEN NO CLASSES EXIST YET
         ===================================================================== */}
      {instClasses.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs p-12 text-center">
          <div className="w-14 h-14 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-100 dark:border-indigo-800/60 flex items-center justify-center mx-auto text-indigo-600 dark:text-indigo-400 mb-3">
            <GraduationCap className="w-7 h-7" />
          </div>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            No Academic Classes Configured Yet
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mt-1">
            Create your first academic class (e.g. Class 7, Class 8, Class 9, Class 10) and configure its sections and student intake capacities.
          </p>
          {canManageClasses && (
            <button
              type="button"
              onClick={handleOpenAddClass}
              className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs shadow-xs transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add First Class</span>
            </button>
          )}
        </div>
      ) : activeSubTab === 'incharge' ? (
        /* ===================================================================
           DEDICATED SEPARATE SECTION: SECTION-ONLY CLASS IN-CHARGE MANAGEMENT
           =================================================================== */
        <div className="space-y-5">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                <UserCheck className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                  Section Class In-Charge Directory
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Each academic section has its own dedicated Class In-Charge teacher. Assign or update section In-Charges below.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setActiveSubTab('overview')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer self-start sm:self-auto"
            >
              <span>← Back to Classes & Sections</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {instClasses.map(cls => {
              const clsSections = getSectionsForClass(cls);
              const clsStudents = getStudentsForClass(cls);
              const totalCapacity = clsSections.reduce((acc, s) => acc + (s.capacity || 40), 0);
              const levelBadge = getClassLevelBadge(cls.name);

              return (
                <div
                  key={cls.id}
                  className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-2xs flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{cls.name}</h3>
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                          {levelBadge.label}
                        </span>
                      </div>

                      <span className="px-2.5 py-0.5 rounded-md text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/60 shrink-0 font-mono">
                        {clsStudents.length} / {totalCapacity}
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {clsSections.map(sec => {
                        const secTitle = formatSectionDisplay(sec.name);
                        const hasAssigned = Boolean(
                          sec.inChargeId && sec.inChargeName && sec.inChargeName !== 'Unassigned'
                        );

                        return (
                          <div
                            key={sec.id}
                            className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                                <UserCheck className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                                <span>{secTitle}</span>
                              </span>
                              {hasAssigned ? (
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60">
                                  {sec.inChargeName}
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60">
                                  Not assigned yet
                                </span>
                              )}
                            </div>

                            {canManageClasses ? (
                              <select
                                value={sec.inChargeId || ''}
                                onChange={e => {
                                  const chosen = availableTeachers.find(
                                    t => t.id === e.target.value
                                  );
                                  updateSection(cls.id, sec.id, {
                                    inChargeId: chosen ? chosen.id : undefined,
                                    inChargeName: chosen ? chosen.fullName : undefined,
                                  });
                                }}
                                aria-label={`Assign Class In-Charge for ${cls.name} ${secTitle}`}
                                className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 cursor-pointer"
                              >
                                <option value="">Select Teacher as {secTitle} In-Charge</option>
                                {availableTeachers.map(t => (
                                  <option key={t.id} value={t.id}>
                                    {t.fullName} ({t.loginId || t.staffId} • {t.department})
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                                {sec.inChargeName || 'Not assigned yet'}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* ===================================================================
           MAIN 2-COLUMN MINIMALIST LAYOUT:
           - Left Sidebar: Numerically Sorted Academic Classes List
           - Right Area: Minimalist 4-Item Section Cards (No Clutter, No Bottom Table)
           =================================================================== */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* 1. LEFT SIDEBAR: ACADEMIC CLASSES LIST (Sorted Numerically: Class 7, Class 8, Class 9, Class 10) */}
          <div className="lg:col-span-4 space-y-2.5">
            <div className="px-1 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                ACADEMIC CLASSES ({instClasses.length})
              </span>
              <span className="text-[11px] text-slate-400 font-medium">Sorted Numerically</span>
            </div>

            <div className="space-y-2.5">
              {instClasses.map(cls => {
                const isSelected = selectedClass?.id === cls.id;
                const clsSections = getSectionsForClass(cls);
                const clsStudents = getStudentsForClass(cls);
                const activeStudentCount = clsStudents.filter(
                  s => s.enrollmentStatus === 'Active'
                ).length;
                const levelBadge = getClassLevelBadge(cls.name);

                const badgeStyle =
                  levelBadge.tone === 'indigo'
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-800/60'
                    : levelBadge.tone === 'emerald'
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/60'
                      : levelBadge.tone === 'sky'
                        ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200/80 dark:border-sky-800/60'
                        : levelBadge.tone === 'amber'
                          ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/60'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';

                return (
                  <div
                    key={cls.id}
                    onClick={() => setSelectedClassId(cls.id)}
                    className={`rounded-xl border px-4 py-3.5 transition-all cursor-pointer select-none group ${
                      isSelected
                        ? 'border-indigo-600 dark:border-indigo-500 bg-white dark:bg-slate-900 shadow-xs ring-2 ring-indigo-600/15 dark:ring-indigo-500/20'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50/50 dark:hover:bg-slate-800/60 shadow-2xs'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            isSelected ? 'bg-indigo-600 dark:bg-indigo-400' : 'bg-slate-300 dark:bg-slate-600'
                          }`}
                        />
                        <h3
                          className={`text-sm sm:text-base font-bold truncate ${
                            isSelected ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {cls.name}
                        </h3>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {/* Level Badge ("Middle" or "Matric") */}
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${badgeStyle}`}
                        >
                          {levelBadge.label}
                        </span>

                        {canManageClasses && (
                          <div className="flex items-center gap-0.5 opacity-80 group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={e => handleOpenEditClass(cls, e)}
                              className="p-1 rounded-md text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                              title={`Edit ${cls.name}`}
                              aria-label={`Edit ${cls.name}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                setDeleteConfirm({ type: 'class', cls });
                              }}
                              className="p-1 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer"
                              title={`Delete ${cls.name}`}
                              aria-label={`Delete ${cls.name}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Concise Section & Student Summary ("4 Sections • 1 Active Student") */}
                    <div className="mt-1.5 pl-4 text-xs text-slate-500 dark:text-slate-400 font-medium flex items-center gap-1.5">
                      <span>
                        {clsSections.length} {clsSections.length === 1 ? 'Section' : 'Sections'}
                      </span>
                      <span>•</span>
                      <span>
                        {activeStudentCount} Active{' '}
                        {activeStudentCount === 1 ? 'Student' : 'Students'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 2. RIGHT MAIN PANEL: MINIMALIST SECTION CARDS ONLY */}
          {selectedClass && (
            <div className="lg:col-span-8">
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs p-5 sm:p-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-5 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                        Sections in {selectedClass.name}
                      </h2>
                      <span className="px-2.5 py-0.5 rounded-md text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                        {selectedClassSections.length}{' '}
                        {selectedClassSections.length === 1 ? 'Section' : 'Sections'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Click any section card to configure its curriculum stream, view included books, or inspect enrolled students.
                    </p>
                  </div>

                  {canManageClasses && (
                    <button
                      type="button"
                      onClick={handleOpenAddSection}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs shadow-2xs transition-colors cursor-pointer self-start sm:self-auto shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Section</span>
                    </button>
                  )}
                </div>

                {/* Minimalist Section Cards Grid (4 Clean Items per Card) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-5">
                  {selectedClassSections.map(sec => {
                    const enrolledInSec = getStudentsForClass(selectedClass).filter(
                      s => normalizeSectionCode(s.section) === normalizeSectionCode(sec.name)
                    ).length;
                    const capacity = sec.capacity || 40;
                    const capacityPercent = Math.min(
                      100,
                      Math.round((enrolledInSec / Math.max(1, capacity)) * 100)
                    );

                    const secTitle = formatSectionDisplay(sec.name);
                    const compactStreamBadge = getCompactSectionStreamBadge(
                      selectedClass.name,
                      sec.curriculumStream
                    );
                    const hasInCharge = Boolean(
                      sec.inChargeName && sec.inChargeName !== 'Unassigned'
                    );

                    const isMatricBio = compactStreamBadge.includes('Biology');
                    const isMatricComp = compactStreamBadge.includes('Computer');
                    const isMatricArts = compactStreamBadge.includes('Arts');

                    const streamPillStyle = isMatricBio
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60'
                      : isMatricComp
                        ? 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800/60'
                        : isMatricArts
                          ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/60'
                          : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-800/60';

                    return (
                      <div
                        key={sec.id}
                        onClick={() => handleOpenSectionDetailsModal(sec)}
                        className="group rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-indigo-500 dark:hover:border-indigo-500 hover:shadow-md p-5 transition-all cursor-pointer flex flex-col justify-between space-y-4"
                      >
                        {/* Item (a) Section Name & Item (b) Stream Badge in top-right corner */}
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                            {secTitle}
                          </h3>

                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold border shrink-0 ${streamPillStyle}`}
                          >
                            {compactStreamBadge}
                          </span>
                        </div>

                        {/* Item (c) Class Section In-Charge ("Ahmed" or "+ Assign In-Charge") */}
                        <div className="flex items-center justify-between text-xs py-2 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                          <span className="text-slate-500 dark:text-slate-400 font-medium flex items-center gap-1.5">
                            <UserCheck className="w-3.5 h-3.5 text-slate-400" />
                            <span>In-Charge:</span>
                          </span>
                          {hasInCharge ? (
                            <span className="font-bold text-slate-900 dark:text-slate-100">{sec.inChargeName}</span>
                          ) : (
                            <span className="font-semibold text-indigo-600 dark:text-indigo-400 group-hover:underline">
                              + Assign In-Charge
                            </span>
                          )}
                        </div>

                        {/* Item (d) Enrolled Students count + Slim 6px Indigo Progress Bar */}
                        <div className="space-y-2 pt-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-500 dark:text-slate-400 font-medium">Enrolled Capacity</span>
                            <span className="font-bold font-mono text-slate-900 dark:text-slate-100">
                              {enrolledInSec} / {capacity} Students
                            </span>
                          </div>

                          {/* Slim 6px (h-1.5) Indigo Capacity Progress Bar */}
                          <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-indigo-600 dark:bg-indigo-500 transition-all duration-300"
                              style={{ width: `${Math.max(enrolledInSec > 0 ? 6 : 0, capacityPercent)}%` }}
                            />
                          </div>

                          <div className="pt-2 flex items-center justify-between text-[11px] font-semibold text-slate-400 dark:text-slate-500 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                            <span>Click to view books & students →</span>
                            <ArrowRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 transition-opacity" />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          3. INTERACTIVE SECTION DETAILS POPUP MODAL
          Opens when clicking any Section Card (e.g., "Section A")
         ===================================================================== */}
      {activeDetailSection && selectedClass && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedClass.name} ${formatSectionDisplay(activeDetailSection.name)} Details`}
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in"
          onClick={() => setDetailSectionId(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-2xl overflow-hidden my-8"
            onClick={e => e.stopPropagation()}
          >
            {/* 1. Clean Modal Header (Dark-Indigo Icon Badge + Dark-Emerald Student Count Badge + Close ✕ Only) */}
            <div className="px-6 py-4 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 flex items-center justify-center shrink-0">
                  <Layers className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      {selectedClass.name} • {formatSectionDisplay(activeDetailSection.name)}
                    </h3>
                    <span className="px-2.5 py-0.5 rounded-md text-xs font-semibold font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                      {totalEnrolledInDetailSection} / {detailSectionCapacity || 40} Students
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Manage stream preset, customize section subjects, and assign Class In-Charge.
                  </p>
                </div>
              </div>

              <div className="flex items-center shrink-0">
                <button
                  type="button"
                  onClick={() => setDetailSectionId(null)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  aria-label="Close modal"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <form onSubmit={handleSaveSectionDetailsModal} className="p-6 space-y-5 text-xs">
              {/* (a) Stream Selector Dropdown & Class Section In-Charge Selector */}
              {(() => {
                const streamMeta = getSectionStreamMeta(
                  selectedClass.name,
                  detailStream,
                  selectedClass.subjects,
                  detailBooks
                );

                return (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                          Curriculum Track / Stream
                        </label>
                        <select
                          value={streamMeta.stream}
                          disabled={!canManageClasses}
                          onChange={e =>
                            handleChangeDetailStream(e.target.value as CurriculumStreamType)
                          }
                          aria-label="Curriculum Track / Stream"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/80 text-slate-900 dark:text-slate-100 font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 disabled:opacity-75"
                        >
                          {streamMeta.availableStreams.map(opt => {
                            const count =
                              opt.value === streamMeta.stream
                                ? detailBooks.length
                                : opt.books.length;
                            return (
                              <option key={opt.value} value={opt.value}>
                                {opt.label.split(' (')[0]} ({count} Books)
                              </option>
                            );
                          })}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                          Class Section In-Charge
                        </label>
                        <select
                          value={detailInChargeId}
                          disabled={!canManageClasses}
                          onChange={e => setDetailInChargeId(e.target.value)}
                          aria-label="Class Section In-Charge"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/80 text-slate-900 dark:text-slate-100 font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 disabled:opacity-75"
                        >
                          <option value="">Not assigned yet</option>
                          {availableTeachers.map(t => (
                            <option key={t.id} value={t.id}>
                              {t.fullName} ({t.loginId || t.staffId} • {t.department})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* (b) Interactive Included Curriculum Books Box (Add / Remove / Reset Subjects Per Section) */}
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/90 dark:border-slate-700/80 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                          <BookOpen className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />
                          <span>
                            Included Curriculum Books ({detailBooks.length}{' '}
                            {detailBooks.length === 1 ? 'Book' : 'Books'})
                          </span>
                        </span>

                        {canManageClasses ? (
                          <button
                            type="button"
                            onClick={handleResetStreamDefaultBooks}
                            className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-500 dark:hover:text-indigo-300 hover:underline transition-colors cursor-pointer"
                          >
                            ↺ Reset to Stream Default
                          </button>
                        ) : (
                          <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                            {streamMeta.shortBadge}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {detailBooks.length === 0 ? (
                          <span className="text-xs text-slate-400 italic py-1">
                            No subjects configured for this section. Add a subject below or reset to stream default.
                          </span>
                        ) : (
                          detailBooks.map(book => {
                            const compactLabel = formatCompactSubjectLabel(book);
                            return (
                              <span
                                key={book}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 shadow-2xs"
                              >
                                <span>{compactLabel}</span>
                                {canManageClasses && (
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveDetailSubject(book)}
                                    aria-label={`Remove ${compactLabel}`}
                                    title={`Remove ${compactLabel}`}
                                    className="text-slate-400 hover:text-rose-500 dark:text-slate-400 dark:hover:text-rose-400 font-bold leading-none px-0.5 rounded transition-colors cursor-pointer"
                                  >
                                    ×
                                  </button>
                                )}
                              </span>
                            );
                          })
                        )}
                      </div>

                      {canManageClasses && (
                        <div className="pt-2.5 border-t border-slate-200/70 dark:border-slate-700/60 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                          <input
                            type="text"
                            value={customSubjectInput}
                            onChange={e => setCustomSubjectInput(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddDetailSubject();
                              }
                            }}
                            placeholder="Add custom subject (e.g., Arabic, Drawing, Social Studies)..."
                            aria-label="Add custom subject"
                            className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                          />
                          <button
                            type="button"
                            onClick={handleAddDetailSubject}
                            className="inline-flex items-center justify-center gap-1 px-3.5 py-1.5 rounded-lg bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 text-xs font-semibold transition-colors cursor-pointer shrink-0"
                          >
                            <span>+ Add Subject</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                );
              })()}

              {/* (c) Enrolled Students Table for that Specific Section (Removed duplicate 1/40 pill, polished typography) */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                      Enrolled Students in {formatSectionDisplay(activeDetailSection.name)}
                    </h4>
                  </div>

                  <div className="relative w-full sm:w-60">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={detailStudentSearch}
                      onChange={e => setDetailStudentSearch(e.target.value)}
                      placeholder="Search section students..."
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 max-h-56 overflow-y-auto">
                  <table className="w-full text-left text-xs divide-y divide-slate-100 dark:divide-slate-800">
                    <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider text-[10px] sticky top-0">
                      <tr>
                        <th className="py-2.5 px-4">Roll #</th>
                        <th className="py-2.5 px-4">Student Name</th>
                        <th className="py-2.5 px-4">Guardian</th>
                        <th className="py-2.5 px-4 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {detailSectionStudents.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-7 px-4 text-center text-slate-400">
                            No students enrolled in {selectedClass.name} ({formatSectionDisplay(activeDetailSection.name)}) yet.
                          </td>
                        </tr>
                      ) : (
                        detailSectionStudents.map(stu => (
                          <tr
                            key={stu.id}
                            onClick={() => {
                              if (onSelectStudent && onNavigate) {
                                setDetailSectionId(null);
                                onSelectStudent(stu.id);
                                onNavigate('students');
                              }
                            }}
                            className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
                          >
                            <td className="py-2.5 px-4 font-mono font-bold text-indigo-600 dark:text-indigo-400">
                              {stu.rollId}
                            </td>
                            <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-white">
                              {formatStudentDisplayName(stu.fullName)}
                            </td>
                            <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                              <span className="font-semibold text-slate-800 dark:text-slate-100">
                                {formatStudentDisplayName(stu.guardian.name)}
                              </span>
                              {stu.guardian.phone && (
                                <span className="ml-1.5 text-[11px] font-mono text-slate-400">
                                  ({stu.guardian.phone})
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              <span
                                className={`inline-flex px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${
                                  stu.enrollmentStatus === 'Active'
                                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                    : 'bg-slate-500/10 text-slate-400 border border-slate-500/20'
                                }`}
                              >
                                {stu.enrollmentStatus}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* (d) Modal Footer: "🗑️ Delete Section" on bottom-left opposite "Close" and "Save Changes" */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                <div>
                  {canManageClasses && (
                    <button
                      type="button"
                      onClick={handleRequestDeleteActiveDetailSection}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-500/20 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 dark:text-rose-400 font-semibold cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete Section</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2.5 ml-auto">
                  <button
                    type="button"
                    onClick={() => setDetailSectionId(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer transition-colors"
                  >
                    Close
                  </button>
                  {canManageClasses && (
                    <button
                      type="submit"
                      className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold shadow-xs cursor-pointer flex items-center gap-1.5 transition-colors"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Save Changes</span>
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL: ADD / EDIT ACADEMIC CLASS (Light Mode Header)
         ===================================================================== */}
      {classModalOpen && canManageClasses && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingClass ? 'Edit Academic Class' : 'Add Academic Class'}
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in"
          onClick={() => setClassModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-100 dark:border-indigo-800/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                  <GraduationCap className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {editingClass ? `Edit ${editingClass.name}` : 'Add New Academic Class'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Configure grade level, academic stream, and initial sections
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setClassModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveClass} className="p-6 space-y-4 text-xs">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Class / Grade Level Name <span className="text-rose-500">*</span>
                  </label>
                  <div className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setSuggestionMode('school')}
                      className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer ${
                        suggestionMode === 'school'
                          ? 'bg-indigo-600 text-white shadow-2xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      School (PG–10)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSuggestionMode('college')}
                      className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer ${
                        suggestionMode === 'college'
                          ? 'bg-indigo-600 text-white shadow-2xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      College (9th+)
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  required
                  value={classNameInput}
                  onChange={e => setClassNameInput(e.target.value)}
                  placeholder="e.g. Class 7, Class 8, Class 9, Class 10"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />

                {suggestionMode === 'school' ? (
                  <div className="mt-2.5 space-y-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80">
                    <div>
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-1">
                        Early Years (Playgroup to Prep)
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {schoolClassPresets
                          .filter(p => p.group === 'Early Years')
                          .map(preset => {
                            const isSelected = classNameInput === preset.name;
                            return (
                              <button
                                key={preset.name}
                                type="button"
                                onClick={() => {
                                  setClassNameInput(preset.name);
                                  setClassProgramInput(preset.prog);
                                  setClassSubjectsInput(preset.subjects);
                                }}
                                className={`px-2 py-1 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer ${
                                  isSelected
                                    ? 'bg-indigo-600 text-white border-indigo-600'
                                    : 'bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 border-slate-200 dark:border-slate-700'
                                }`}
                              >
                                + {preset.name}
                              </button>
                            );
                          })}
                      </div>
                    </div>
                    <div>
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-1">
                        School Classes (1 to 10)
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {schoolClassPresets
                          .filter(p => p.group === 'Classes 1–10')
                          .map(preset => {
                            const isSelected = classNameInput === preset.name;
                            return (
                              <button
                                key={preset.name}
                                type="button"
                                onClick={() => {
                                  setClassNameInput(preset.name);
                                  setClassProgramInput(preset.prog);
                                  setClassSubjectsInput(preset.subjects);
                                }}
                                className={`px-2 py-1 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer ${
                                  isSelected
                                    ? 'bg-indigo-600 text-white border-indigo-600'
                                    : 'bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 border-slate-200 dark:border-slate-700'
                                }`}
                              >
                                + {preset.name}
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="mt-2.5 space-y-1.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      College & Higher Secondary Classes (9th & Higher)
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {collegeClassPresets.map(preset => {
                        const isSelected = classNameInput === preset.name;
                        return (
                          <button
                            key={preset.name}
                            type="button"
                            onClick={() => {
                              setClassNameInput(preset.name);
                              setClassProgramInput(preset.prog);
                              setClassSubjectsInput(preset.subjects);
                            }}
                            className={`px-2 py-1 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            + {preset.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Academic Program Description <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={classProgramInput}
                  onChange={e => setClassProgramInput(e.target.value)}
                  placeholder="e.g. Middle School (Grade 8 • National Curriculum Framework)"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>

              {!editingClass && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Initial Sections
                    </label>
                    <select
                      value={initialSectionCount}
                      onChange={e => setInitialSectionCount(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold"
                    >
                      <option value={1}>1 Section (A)</option>
                      <option value={2}>2 Sections (A, B)</option>
                      <option value={3}>3 Sections (A, B, C)</option>
                      <option value={4}>4 Sections (A–D)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Section Capacity
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={200}
                      value={defaultSectionCapacity}
                      onChange={e => setDefaultSectionCapacity(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono font-semibold"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setClassModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{editingClass ? 'Save Class Changes' : 'Create Class'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL: ADD NEW SECTION IN SELECTED CLASS
         ===================================================================== */}
      {sectionModalOpen && selectedClass && canManageClasses && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Add Section"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in"
          onClick={() => setSectionModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-100 dark:border-indigo-800/60 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                  <BookOpen className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Add Section to {selectedClass.name}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Configure division name, stream, and intake capacity
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSectionModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveNewSection} className="p-6 space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Section Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={sectionNameInput}
                  onChange={e => setSectionNameInput(e.target.value)}
                  placeholder="e.g. Section A, Section B, Section C"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {['Section A', 'Section B', 'Section C', 'Section D'].map(preset => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setSectionNameInput(preset)}
                      className="px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 text-[10px] font-medium border border-slate-200 dark:border-slate-700 cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Intake Capacity <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={500}
                  value={sectionCapacityInput}
                  onChange={e => setSectionCapacityInput(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono font-semibold"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Curriculum Track / Stream <span className="text-rose-500">*</span>
                </label>
                {(() => {
                  const streamMeta = getSectionStreamMeta(
                    selectedClass.name,
                    sectionStreamInput,
                    selectedClass.subjects
                  );
                  return (
                    <select
                      value={streamMeta.stream}
                      onChange={e => setSectionStreamInput(e.target.value as CurriculumStreamType)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold"
                    >
                      {streamMeta.availableStreams.map(opt => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label} ({opt.books.length} Books)
                        </option>
                      ))}
                    </select>
                  );
                })()}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Section Class In-Charge Teacher (Optional)
                </label>
                <select
                  value={sectionInChargeIdInput}
                  onChange={e => setSectionInChargeIdInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold"
                >
                  <option value="">Not assigned yet</option>
                  {availableTeachers.map(t => (
                    <option key={t.id} value={t.id}>
                      {t.fullName} ({t.loginId || t.staffId} • {t.department})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setSectionModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Add Section</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL: CONFIRM CLASS / SECTION DELETION WITH DEPENDENCY SUMMARY
         ===================================================================== */}
      {deleteConfirm && canManageClasses && (() => {
        const isClassDelete = deleteConfirm.type === 'class';
        const targetClass = deleteConfirm.cls;
        const classStudents = getStudentsForClass(targetClass);
        const affectedStudents = isClassDelete
          ? classStudents.length
          : classStudents.filter(
              s => normalizeSectionCode(s.section) === normalizeSectionCode(deleteConfirm.sec.name)
            ).length;
        const affectedExams = isClassDelete
          ? exams.filter(
              ex => ex.classId === targetClass.id || ex.className.toLowerCase() === targetClass.name.toLowerCase()
            ).length
          : 0;
        const affectedSlots = isClassDelete
          ? timetable.filter(
              sl => sl.classId === targetClass.id || sl.className.toLowerCase() === targetClass.name.toLowerCase()
            ).length
          : 0;
        const hasFeeStructure = isClassDelete
          ? classFeeStructures.some(
              f => f.className.toLowerCase() === targetClass.name.toLowerCase()
            )
          : false;

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={isClassDelete ? 'Confirm Delete Class' : 'Confirm Delete Section'}
            className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
            onClick={() => setDeleteConfirm(null)}
          >
            <div
              className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md overflow-hidden"
              onClick={e => e.stopPropagation()}
            >
              <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {isClassDelete
                        ? `Delete ${targetClass.name}?`
                        : `Delete ${formatSectionDisplay(deleteConfirm.sec.name)} from ${targetClass.name}?`}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Review linked academic records before proceeding
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDeleteConfirm(null)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  aria-label="Close confirmation dialog"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4 text-xs">
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200 space-y-1.5">
                  <div className="font-bold text-[11px] uppercase tracking-wider text-amber-800 dark:text-amber-300">
                    Dependency Impact Summary
                  </div>
                  <ul className="space-y-1 text-xs">
                    <li>
                      • Enrolled students linked:{' '}
                      <strong className="font-mono">{affectedStudents}</strong>
                    </li>
                    {isClassDelete && (
                      <>
                        <li>
                          • Scheduled exams linked:{' '}
                          <strong className="font-mono">{affectedExams}</strong>
                        </li>
                        <li>
                          • Timetable slots linked:{' '}
                          <strong className="font-mono">{affectedSlots}</strong>
                        </li>
                        <li>
                          • Class fee structure configured:{' '}
                          <strong>{hasFeeStructure ? 'Yes' : 'No'}</strong>
                        </li>
                      </>
                    )}
                  </ul>
                </div>

                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  {affectedStudents > 0
                    ? 'Students currently assigned here will remain in the student directory, but you should reassign them to an active class or section afterward. You can also use Undo immediately after deleting.'
                    : 'No students are currently assigned here. This action can be undone immediately from the Undo toast.'}
                </p>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setDeleteConfirm(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmDelete}
                    className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold shadow-xs cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{isClassDelete ? 'Confirm Delete Class' : 'Confirm Delete Section'}</span>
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
