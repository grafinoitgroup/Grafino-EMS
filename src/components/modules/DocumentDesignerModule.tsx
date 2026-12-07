import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Type,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Tag,
  Image as ImageIcon,
  UserSquare2,
  Minus,
  Square,
  QrCode,
  PenTool,
  Table2,
  Printer,
  Download,
  Save,
  Plus,
  Copy,
  Trash2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
  Grid3X3,
  Eye,
  PencilRuler,
  ArrowUp,
  ArrowDown,
  Layers,
  Sliders,
  Check,
  FileText,
} from 'lucide-react';
import { useEMS } from '../../context/EMSContext';
import {
  DocumentTemplate,
  DocumentTemplateCategory,
  PaperPreset,
  TemplateElement,
  TemplateElementStyle,
  TemplateElementType,
  TemplateTableVariant,
} from '../../types';
import {
  PAPER_PRESETS,
  TEMPLATE_CATEGORIES,
  TEMPLATE_VARIABLES,
  TemplateRenderDataContext,
  createStarterTemplates,
  downloadCustomTemplatePdf,
  generateVerificationQrSvg,
  getResolvedExamRows,
  getResolvedFeeRows,
  getResolvedScheduleRows,
  isSafeMediaUri,
  printCustomDocumentTemplate,
  resolveTemplateVariables,
} from '../../utils/customTemplateRenderer';
import { getInstitutionCrestInitials, getStudentEnrolledSubjects } from '../../utils/academicCalculations';

type InteractionMode = 'design' | 'preview';
type LeftTab = 'elements' | 'variables';
type RightTab = 'element' | 'page';

interface DragState {
  elementId: string;
  mode: 'move' | 'resize';
  startClientX: number;
  startClientY: number;
  origX: number;
  origY: number;
  origW: number;
  origH: number;
}

const ELEMENT_PALETTE: {
  type: TemplateElementType;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  tableVariant?: TemplateTableVariant;
}[] = [
  { type: 'heading', label: 'Heading', subtitle: 'Title or banner text', icon: Type },
  { type: 'paragraph', label: 'Paragraph', subtitle: 'Multi-line notes or body', icon: AlignLeft },
  { type: 'data_tag', label: 'Dynamic Data Tag', subtitle: 'Styled {{variable}} block', icon: Tag },
  { type: 'institution_logo', label: 'Institution Logo', subtitle: 'Campus crest / logo', icon: ImageIcon },
  { type: 'student_photo', label: 'Student Photo', subtitle: 'Candidate portrait box', icon: UserSquare2 },
  { type: 'data_table', label: 'Fee Breakdown Table', subtitle: 'Dynamic itemized dues', icon: Table2, tableVariant: 'fee_breakdown' },
  { type: 'data_table', label: 'Subject Marks Table', subtitle: 'Dynamic exam grades', icon: Table2, tableVariant: 'exam_marks' },
  { type: 'data_table', label: 'Exam Schedule Table', subtitle: 'Admit card date sheet', icon: Table2, tableVariant: 'exam_schedule' },
  { type: 'qr_code', label: 'QR Verification', subtitle: 'Dynamic verification matrix', icon: QrCode },
  { type: 'signature_block', label: 'Signature Block', subtitle: 'Signatory line & title', icon: PenTool },
  { type: 'divider', label: 'Divider Line', subtitle: 'Horizontal rule separator', icon: Minus },
  { type: 'box', label: 'Box / Border', subtitle: 'Decorative frame or band', icon: Square },
];

function createDefaultElement(
  type: TemplateElementType,
  paperW: number,
  paperH: number,
  nextZ: number,
  tableVariant?: TemplateTableVariant
): TemplateElement {
  const id = `el-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
  const centerX = Math.max(16, Math.round(paperW / 2 - 110));
  const centerY = Math.max(16, Math.round(paperH / 2 - 24));

  switch (type) {
    case 'heading':
      return {
        id,
        type,
        label: 'Heading',
        x: Math.max(16, Math.round(paperW / 2 - 140)),
        y: Math.max(24, Math.round(paperH * 0.14)),
        width: Math.min(280, paperW - 32),
        height: 32,
        zIndex: nextZ,
        content: '{{institution.name}}',
        style: { fontSize: 18, fontWeight: 'bold', color: '#0f172a', textAlign: 'left' },
      };
    case 'paragraph':
      return {
        id,
        type,
        label: 'Paragraph',
        x: centerX,
        y: centerY,
        width: Math.min(300, paperW - 32),
        height: 60,
        zIndex: nextZ,
        content: 'Enter official instructions or remarks here. Issued on {{document.issueDate}}.',
        style: { fontSize: 11, fontWeight: 'normal', color: '#334155', lineHeight: 1.5 },
      };
    case 'data_tag':
      return {
        id,
        type,
        label: 'Data Tag',
        x: centerX,
        y: centerY,
        width: Math.min(220, paperW - 32),
        height: 44,
        zIndex: nextZ,
        content: 'Student: {{student.fullName}}\nRoll No: {{student.rollNumber}}',
        style: {
          fontSize: 10.5,
          fontWeight: 'semibold',
          color: '#0f172a',
          backgroundColor: '#f8fafc',
          borderWidth: 1,
          borderColor: '#cbd5e1',
          borderRadius: 6,
          padding: 8,
        },
      };
    case 'institution_logo':
      return {
        id,
        type,
        label: 'Institution Logo',
        x: 28,
        y: 28,
        width: 64,
        height: 64,
        zIndex: nextZ,
        style: { borderRadius: 10, backgroundColor: '#1e3a8a' },
      };
    case 'student_photo':
      return {
        id,
        type,
        label: 'Student Photo',
        x: Math.max(20, paperW - 104),
        y: 28,
        width: 76,
        height: 88,
        zIndex: nextZ,
        style: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8 },
      };
    case 'divider':
      return {
        id,
        type,
        label: 'Divider',
        x: 24,
        y: centerY,
        width: Math.max(120, paperW - 48),
        height: 8,
        zIndex: nextZ,
        style: { borderColor: '#cbd5e1', borderWidth: 1 },
      };
    case 'box':
      return {
        id,
        type,
        label: 'Box / Border',
        x: 24,
        y: centerY,
        width: Math.min(260, paperW - 48),
        height: 80,
        zIndex: nextZ,
        style: {
          backgroundColor: '#f8fafc',
          borderWidth: 1,
          borderColor: '#cbd5e1',
          borderRadius: 8,
          padding: 8,
        },
      };
    case 'qr_code':
      return {
        id,
        type,
        label: 'QR Code',
        x: Math.max(20, paperW - 104),
        y: Math.max(20, paperH - 120),
        width: 78,
        height: 78,
        zIndex: nextZ,
        content: '{{institution.code}}|{{student.rollNumber}}|{{fee.invoiceNo}}',
        style: {
          backgroundColor: '#ffffff',
          borderWidth: 1,
          borderColor: '#cbd5e1',
          borderRadius: 6,
          padding: 4,
          color: '#0f172a',
        },
      };
    case 'signature_block':
      return {
        id,
        type,
        label: 'Signature Block',
        x: centerX,
        y: Math.max(40, paperH - 96),
        width: Math.min(200, paperW - 40),
        height: 58,
        zIndex: nextZ,
        content: '{{institution.principalName}}',
        subtitle: 'Principal • {{institution.name}}',
        style: { fontSize: 10.5, borderColor: '#64748b', color: '#0f172a' },
      };
    case 'data_table':
      return {
        id,
        type,
        label:
          tableVariant === 'exam_marks'
            ? 'Subject Marks Table'
            : tableVariant === 'exam_schedule'
              ? 'Exam Schedule Table'
              : 'Fee Breakdown Table',
        x: 24,
        y: Math.max(80, Math.round(paperH * 0.3)),
        width: Math.max(220, paperW - 48),
        height: Math.min(280, Math.max(150, Math.round(paperH * 0.34))),
        zIndex: nextZ,
        tableVariant: tableVariant || 'fee_breakdown',
        style: { fontSize: 10.5 },
      };
  }
}

export const DocumentDesignerModule: React.FC = () => {
  const {
    currentInstitution,
    students,
    classes,
    feeInvoices,
    feePayments,
    exams,
    examScores,
    gradingPreset,
    customBoundaries,
    documentTemplates,
    saveDocumentTemplate,
    deleteDocumentTemplate,
    duplicateDocumentTemplate,
    addToast,
  } = useEMS();

  const starterTemplates = useMemo(
    () => createStarterTemplates(currentInstitution.id),
    [currentInstitution.id]
  );

  // Merge saved campus templates with built-in starter fallbacks per category
  const allAvailableTemplates = useMemo(() => {
    const savedById = new Map(documentTemplates.map(t => [t.id, t]));
    const combined: DocumentTemplate[] = [...documentTemplates];
    starterTemplates.forEach(st => {
      if (!savedById.has(st.id)) {
        combined.push(st);
      }
    });
    return combined;
  }, [documentTemplates, starterTemplates]);

  const [activeCategory, setActiveCategory] = useState<DocumentTemplateCategory>('fee_challan');
  const [draft, setDraft] = useState<DocumentTemplate>(() => {
    const initial =
      documentTemplates.find(t => t.category === 'fee_challan') ||
      starterTemplates.find(t => t.category === 'fee_challan') ||
      starterTemplates[0];
    return JSON.parse(JSON.stringify(initial));
  });
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [mode, setMode] = useState<InteractionMode>('design');
  const [leftTab, setLeftTab] = useState<LeftTab>('elements');
  const [rightTab, setRightTab] = useState<RightTab>('element');
  const [zoom, setZoom] = useState<number>(0.65);
  const [autoFit, setAutoFit] = useState<boolean>(true);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 600,
    height: 700,
  });
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [showMargins, setShowMargins] = useState<boolean>(true);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);
  const [selectedPreviewStudentId, setSelectedPreviewStudentId] = useState<string>('');
  const [variableFilter, setVariableFilter] = useState<string>('');
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const dragRef = useRef<DragState | null>(null);
  const canvasViewportRef = useRef<HTMLDivElement | null>(null);

  const activeStudents = useMemo(
    () => students.filter(s => s.enrollmentStatus !== 'Archived'),
    [students]
  );

  useEffect(() => {
    if (!selectedPreviewStudentId && activeStudents.length > 0) {
      setSelectedPreviewStudentId(activeStudents[0].id);
    }
  }, [activeStudents, selectedPreviewStudentId]);

  // Reset active template when institution changes
  useEffect(() => {
    const match =
      documentTemplates.find(t => t.category === activeCategory) ||
      starterTemplates.find(t => t.category === activeCategory) ||
      starterTemplates[0];
    if (match) {
      setDraft(JSON.parse(JSON.stringify(match)));
      setSelectedElementId(null);
      setHasUnsavedChanges(false);
    }
  }, [currentInstitution.id]);

  const categoryTemplates = useMemo(
    () => allAvailableTemplates.filter(t => t.category === activeCategory),
    [allAvailableTemplates, activeCategory]
  );

  const paperSpec = PAPER_PRESETS[draft.pageSettings.paperPreset] || PAPER_PRESETS.a4_portrait;

  // Observe canvas viewport dimensions so the full sheet fits cleanly without scrollbars
  useEffect(() => {
    const el = canvasViewportRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        setStageSize(prev =>
          Math.abs(prev.width - w) >= 2 || Math.abs(prev.height - h) >= 2
            ? { width: w, height: h }
            : prev
        );
      }
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Recompute fitted zoom whenever viewport size or paper preset changes in Auto-Fit mode
  useEffect(() => {
    if (!autoFit) return;
    const availW = Math.max(200, stageSize.width - 32);
    const availH = Math.max(240, stageSize.height - 32);
    const rawScale = Math.min(availW / paperSpec.widthPx, availH / paperSpec.heightPx, 1.25);
    const clamped = Math.max(0.25, Math.floor(rawScale * 1000) / 1000);
    setZoom(prev => (Math.abs(prev - clamped) >= 0.002 ? clamped : prev));
  }, [autoFit, stageSize.width, stageSize.height, paperSpec.widthPx, paperSpec.heightPx]);

  const selectedElement = useMemo(
    () => draft.elements.find(el => el.id === selectedElementId) || null,
    [draft.elements, selectedElementId]
  );

  // Build Live Data Preview context from real EMSContext records
  const previewDataContext = useMemo<TemplateRenderDataContext>(() => {
    const stu =
      activeStudents.find(s => s.id === selectedPreviewStudentId) || activeStudents[0] || null;
    const stuInvoice = stu
      ? feeInvoices.find(inv => inv.studentId === stu.id) || null
      : feeInvoices[0] || null;
    const stuPayment = stu
      ? feePayments.find(p => p.studentId === stu.id) || null
      : feePayments[0] || null;
    const stuScores = stu ? examScores.filter(sc => sc.studentId === stu.id) : examScores;
    const stuSubjects = stu
      ? getStudentEnrolledSubjects(stu, classes, exams, stuScores)
      : undefined;

    return {
      institution: currentInstitution,
      student: stu,
      invoice: stuInvoice,
      payment: stuPayment,
      exams,
      examScores: stuScores,
      enrolledSubjects: stuSubjects,
      gradingPreset,
      customBoundaries,
    };
  }, [
    currentInstitution,
    activeStudents,
    selectedPreviewStudentId,
    feeInvoices,
    feePayments,
    exams,
    examScores,
    classes,
    gradingPreset,
    customBoundaries,
  ]);

  const handleSelectCategory = (cat: DocumentTemplateCategory) => {
    setActiveCategory(cat);
    const match =
      allAvailableTemplates.find(t => t.category === cat) ||
      starterTemplates.find(t => t.category === cat);
    if (match) {
      setDraft(JSON.parse(JSON.stringify(match)));
      setSelectedElementId(null);
      setHasUnsavedChanges(false);
      // Adjust default zoom comfortably for small ID cards vs large landscape sheets
      const preset = match.pageSettings.paperPreset;
      if (preset === 'id_card_cr80') setZoom(1.4);
      else if (preset === 'a4_landscape') setZoom(0.68);
      else if (preset === 'thermal_80mm') setZoom(1.1);
      else setZoom(0.82);
    }
  };

  const handleSelectTemplateById = (tplId: string) => {
    const match = allAvailableTemplates.find(t => t.id === tplId);
    if (!match) return;
    setDraft(JSON.parse(JSON.stringify(match)));
    setActiveCategory(match.category);
    setSelectedElementId(null);
    setHasUnsavedChanges(false);
  };

  const handleCreateNewTemplate = () => {
    const catMeta = TEMPLATE_CATEGORIES.find(c => c.id === activeCategory) || TEMPLATE_CATEGORIES[0];
    const now = new Date().toISOString();
    const newTpl: DocumentTemplate = {
      id: `tpl-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      institutionId: currentInstitution.id,
      name: `Custom ${catMeta.shortLabel} ${documentTemplates.filter(t => t.category === activeCategory).length + 1}`,
      category: activeCategory,
      description: `Custom ${catMeta.label} template`,
      pageSettings: {
        paperPreset: catMeta.defaultPaper,
        marginPx: 24,
        backgroundColor: '#ffffff',
        accentColor: '#4f46e5',
        threeCopyMode: activeCategory === 'fee_challan',
        copyLabels: ['BANK COPY', 'SCHOOL COPY', 'STUDENT COPY'],
      },
      elements: [
        {
          id: `el-logo-${Date.now()}`,
          type: 'institution_logo',
          label: 'Institution Logo',
          x: 24,
          y: 24,
          width: 56,
          height: 56,
          zIndex: 1,
          style: { borderRadius: 10, backgroundColor: '#4f46e5' },
        },
        {
          id: `el-title-${Date.now() + 1}`,
          type: 'heading',
          label: 'Institution Name',
          x: 92,
          y: 26,
          width: 360,
          height: 28,
          zIndex: 2,
          content: '{{institution.name}}',
          style: { fontSize: 18, fontWeight: 'extrabold', color: '#0f172a', textTransform: 'uppercase' },
        },
        {
          id: `el-addr-${Date.now() + 2}`,
          type: 'paragraph',
          label: 'Address Line',
          x: 92,
          y: 54,
          width: 360,
          height: 24,
          zIndex: 2,
          content: '{{institution.address}} • {{institution.phone}}',
          style: { fontSize: 10, color: '#475569' },
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    setDraft(newTpl);
    setSelectedElementId(null);
    setHasUnsavedChanges(true);
    setRightTab('page');
  };

  const handleResetToStarter = () => {
    const starter = starterTemplates.find(t => t.category === activeCategory);
    if (!starter) return;
    setDraft(prev => ({
      ...JSON.parse(JSON.stringify(starter)),
      id: prev.id,
      name: prev.name,
    }));
    setSelectedElementId(null);
    setHasUnsavedChanges(true);
    addToast({
      type: 'info',
      title: 'Starter Layout Loaded',
      message: 'Click Save Template to persist this layout.',
    });
  };

  const updateDraft = useCallback((updater: (prev: DocumentTemplate) => DocumentTemplate) => {
    setDraft(prev => updater(prev));
    setHasUnsavedChanges(true);
  }, []);

  const updateSelectedElement = useCallback(
    (patch: Partial<TemplateElement>) => {
      if (!selectedElementId) return;
      updateDraft(prev => ({
        ...prev,
        elements: prev.elements.map(el =>
          el.id === selectedElementId ? { ...el, ...patch } : el
        ),
      }));
    },
    [selectedElementId, updateDraft]
  );

  const updateSelectedElementStyle = useCallback(
    (stylePatch: Partial<TemplateElementStyle>) => {
      if (!selectedElementId) return;
      updateDraft(prev => ({
        ...prev,
        elements: prev.elements.map(el =>
          el.id === selectedElementId ? { ...el, style: { ...el.style, ...stylePatch } } : el
        ),
      }));
    },
    [selectedElementId, updateDraft]
  );

  const handleAddElement = (type: TemplateElementType, tableVariant?: TemplateTableVariant) => {
    const maxZ = draft.elements.reduce((acc, el) => Math.max(acc, el.zIndex || 1), 0);
    const created = createDefaultElement(
      type,
      paperSpec.widthPx,
      paperSpec.heightPx,
      maxZ + 1,
      tableVariant
    );
    updateDraft(prev => ({
      ...prev,
      elements: [...prev.elements, created],
    }));
    setSelectedElementId(created.id);
    setRightTab('element');
    setMode('design');
  };

  const handleInsertVariable = (token: string) => {
    if (
      selectedElement &&
      ['heading', 'paragraph', 'data_tag', 'signature_block', 'qr_code', 'box'].includes(
        selectedElement.type
      )
    ) {
      const existing = selectedElement.content || '';
      const sep = existing && !existing.endsWith(' ') && !existing.endsWith('\n') ? ' ' : '';
      updateSelectedElement({ content: `${existing}${sep}${token}` });
      return;
    }

    const maxZ = draft.elements.reduce((acc, el) => Math.max(acc, el.zIndex || 1), 0);
    const created: TemplateElement = {
      id: `el-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      type: 'data_tag',
      label: token.replace(/[{}]/g, ''),
      x: Math.max(20, Math.round(paperSpec.widthPx / 2 - 100)),
      y: Math.max(20, Math.round(paperSpec.heightPx / 2 - 18)),
      width: Math.min(220, paperSpec.widthPx - 40),
      height: 36,
      zIndex: maxZ + 1,
      content: token,
      style: {
        fontSize: 11,
        fontWeight: 'semibold',
        color: '#0f172a',
        backgroundColor: '#f8fafc',
        borderWidth: 1,
        borderColor: '#cbd5e1',
        borderRadius: 6,
        padding: 7,
      },
    };
    updateDraft(prev => ({ ...prev, elements: [...prev.elements, created] }));
    setSelectedElementId(created.id);
    setRightTab('element');
  };

  const handleDeleteSelectedElement = useCallback(() => {
    if (!selectedElementId) return;
    updateDraft(prev => ({
      ...prev,
      elements: prev.elements.filter(el => el.id !== selectedElementId),
    }));
    setSelectedElementId(null);
  }, [selectedElementId, updateDraft]);

  const handleDuplicateSelectedElement = () => {
    if (!selectedElement) return;
    const maxZ = draft.elements.reduce((acc, el) => Math.max(acc, el.zIndex || 1), 0);
    const copy: TemplateElement = {
      ...JSON.parse(JSON.stringify(selectedElement)),
      id: `el-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      label: `${selectedElement.label} Copy`,
      x: Math.min(paperSpec.widthPx - 20, selectedElement.x + 16),
      y: Math.min(paperSpec.heightPx - 20, selectedElement.y + 16),
      zIndex: maxZ + 1,
    };
    updateDraft(prev => ({ ...prev, elements: [...prev.elements, copy] }));
    setSelectedElementId(copy.id);
  };

  const handleLayerShift = (delta: 1 | -1) => {
    if (!selectedElement) return;
    updateSelectedElement({ zIndex: Math.max(1, (selectedElement.zIndex || 1) + delta) });
  };

  // Pointer drag-to-move and corner resize handlers
  const handleElementPointerDown = (
    e: React.PointerEvent,
    el: TemplateElement,
    dragMode: 'move' | 'resize'
  ) => {
    if (mode !== 'design') return;
    e.stopPropagation();
    e.preventDefault();
    setSelectedElementId(el.id);
    setRightTab('element');
    dragRef.current = {
      elementId: el.id,
      mode: dragMode,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: el.x,
      origY: el.y,
      origW: el.width,
      origH: el.height,
    };
  };

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const active = dragRef.current;
      if (!active) return;
      const dx = (e.clientX - active.startClientX) / zoom;
      const dy = (e.clientY - active.startClientY) / zoom;

      setDraft(prev => {
        const spec = PAPER_PRESETS[prev.pageSettings.paperPreset] || PAPER_PRESETS.a4_portrait;
        return {
          ...prev,
          elements: prev.elements.map(el => {
            if (el.id !== active.elementId) return el;
            if (active.mode === 'move') {
              const nextX = Math.max(0, Math.min(spec.widthPx - 16, Math.round(active.origX + dx)));
              const nextY = Math.max(0, Math.min(spec.heightPx - 12, Math.round(active.origY + dy)));
              return { ...el, x: nextX, y: nextY };
            }
            const nextW = Math.max(24, Math.min(spec.widthPx - el.x, Math.round(active.origW + dx)));
            const nextH = Math.max(6, Math.min(spec.heightPx - el.y, Math.round(active.origH + dy)));
            return { ...el, width: nextW, height: nextH };
          }),
        };
      });
      setHasUnsavedChanges(true);
    };

    const onPointerUp = () => {
      dragRef.current = null;
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [zoom]);

  // Keyboard nudge & delete support when canvas element is selected
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!selectedElementId || mode !== 'design') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const step = e.shiftKey ? 10 : 1;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteSelectedElement();
        return;
      }
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        setDraft(prev => {
          const spec = PAPER_PRESETS[prev.pageSettings.paperPreset] || PAPER_PRESETS.a4_portrait;
          return {
            ...prev,
            elements: prev.elements.map(el => {
              if (el.id !== selectedElementId) return el;
              let { x, y } = el;
              if (e.key === 'ArrowLeft') x = Math.max(0, x - step);
              if (e.key === 'ArrowRight') x = Math.min(spec.widthPx - 16, x + step);
              if (e.key === 'ArrowUp') y = Math.max(0, y - step);
              if (e.key === 'ArrowDown') y = Math.min(spec.heightPx - 12, y + step);
              return { ...el, x, y };
            }),
          };
        });
        setHasUnsavedChanges(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedElementId, mode, handleDeleteSelectedElement]);

  const handleSave = () => {
    const saved = saveDocumentTemplate(draft);
    if (saved.success) {
      setDraft(saved.template);
      setHasUnsavedChanges(false);
    }
  };

  const handleDuplicateTemplate = () => {
    const isPersisted = documentTemplates.some(t => t.id === draft.id);
    if (isPersisted) {
      const res = duplicateDocumentTemplate(draft.id);
      if (res.success && res.template) {
        setDraft(JSON.parse(JSON.stringify(res.template)));
        setHasUnsavedChanges(false);
      }
      return;
    }
    const now = new Date().toISOString();
    const copy: DocumentTemplate = {
      ...JSON.parse(JSON.stringify(draft)),
      id: `tpl-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      name: `${draft.name} (Copy)`,
      isDefault: false,
      createdAt: now,
      updatedAt: now,
    };
    const res = saveDocumentTemplate(copy);
    if (res.success) {
      setDraft(res.template);
      setHasUnsavedChanges(false);
    }
  };

  const handleConfirmDeleteTemplate = () => {
    if (!deleteConfirmId) return;
    deleteDocumentTemplate(deleteConfirmId);
    setDeleteConfirmId(null);
    const fallback =
      allAvailableTemplates.find(t => t.category === activeCategory && t.id !== deleteConfirmId) ||
      starterTemplates.find(t => t.category === activeCategory) ||
      starterTemplates[0];
    if (fallback) {
      setDraft(JSON.parse(JSON.stringify(fallback)));
      setSelectedElementId(null);
      setHasUnsavedChanges(false);
    }
  };

  const handlePrintNow = () => {
    printCustomDocumentTemplate(draft, previewDataContext);
    addToast({
      type: 'info',
      title: 'Print Dialog Ready',
      message: `Prepared "${draft.name}" for printing.`,
    });
  };

  const handleDownloadPdf = () => {
    downloadCustomTemplatePdf(draft, previewDataContext);
    addToast({
      type: 'success',
      title: 'PDF Downloaded',
      message: `Downloaded "${draft.name}" as a PDF document.`,
    });
  };

  const isSavedInCampus = documentTemplates.some(t => t.id === draft.id);

  const filteredVariables = useMemo(() => {
    const q = variableFilter.trim().toLowerCase();
    if (!q) return TEMPLATE_VARIABLES;
    return TEMPLATE_VARIABLES.filter(
      v =>
        v.label.toLowerCase().includes(q) ||
        v.token.toLowerCase().includes(q) ||
        v.group.toLowerCase().includes(q)
    );
  }, [variableFilter]);

  const variableGroups = useMemo(() => {
    const groups: ('Institution' | 'Student' | 'Fee' | 'Exam')[] = [
      'Institution',
      'Student',
      'Fee',
      'Exam',
    ];
    return groups
      .map(g => ({ group: g, items: filteredVariables.filter(v => v.group === g) }))
      .filter(g => g.items.length > 0);
  }, [filteredVariables]);

  // Render an individual canvas element in either Design or Live Preview mode
  const renderCanvasElementContent = (el: TemplateElement) => {
    const s = el.style || {};
    const accentColor = draft.pageSettings.accentColor || '#4f46e5';

    if (el.type === 'divider') {
      return (
        <div className="w-full h-full flex items-center">
          <div
            style={{
              width: '100%',
              height: Math.max(1, s.borderWidth || 1),
              backgroundColor: s.borderColor || '#cbd5e1',
            }}
          />
        </div>
      );
    }

    if (el.type === 'box') {
      const text =
        mode === 'preview'
          ? resolveTemplateVariables(el.content, previewDataContext)
          : el.content || '';
      return <div className="w-full h-full overflow-hidden">{text}</div>;
    }

    if (el.type === 'institution_logo') {
      if (isSafeMediaUri(currentInstitution.logoUrl)) {
        return (
          <div className="w-full h-full flex items-center justify-center">
            <img
              src={currentInstitution.logoUrl}
              alt={currentInstitution.name}
              className="max-w-full max-h-full object-contain pointer-events-none"
            />
          </div>
        );
      }
      return (
        <div
          className="w-full h-full flex items-center justify-center font-extrabold text-white select-none"
          style={{
            backgroundColor:
              s.backgroundColor && s.backgroundColor !== 'transparent'
                ? s.backgroundColor
                : accentColor,
            borderRadius: s.borderRadius ?? 8,
            fontSize: Math.max(11, Math.round(Math.min(el.width, el.height) * 0.34)),
          }}
        >
          {getInstitutionCrestInitials(currentInstitution.name)}
        </div>
      );
    }

    if (el.type === 'student_photo') {
      const stu = previewDataContext.student;
      const photo = stu?.photoUrl || stu?.avatar;
      if (mode === 'preview' && isSafeMediaUri(photo)) {
        return (
          <img
            src={photo}
            alt={stu?.fullName || 'Student'}
            className="w-full h-full object-cover pointer-events-none"
            style={{ borderRadius: Math.max(0, (s.borderRadius ?? 6) - 1) }}
          />
        );
      }
      const initials = (stu?.fullName || 'ST')
        .split(/\s+/)
        .map(p => p[0] || '')
        .join('')
        .slice(0, 2)
        .toUpperCase();
      return (
        <div className="w-full h-full flex flex-col items-center justify-center bg-slate-100 text-slate-500 select-none">
          <UserSquare2 className="w-5 h-5 mb-0.5 text-slate-400" />
          <span className="text-[9px] font-bold uppercase tracking-wider">
            {mode === 'preview' ? initials : 'Photo'}
          </span>
        </div>
      );
    }

    if (el.type === 'qr_code') {
      const payload =
        mode === 'preview'
          ? resolveTemplateVariables(
              el.content || '{{institution.code}}|{{student.rollNumber}}',
              previewDataContext
            )
          : el.content || 'QR-PREVIEW';
      const qrSize = Math.max(32, Math.min(el.width, el.height) - (s.padding || 0) * 2);
      const svgMarkup = generateVerificationQrSvg(payload, qrSize, s.color || '#0f172a');
      const encoded = `data:image/svg+xml;utf8,${encodeURIComponent(svgMarkup)}`;
      return (
        <div className="w-full h-full flex items-center justify-center">
          <img
            src={encoded}
            alt="Verification QR"
            style={{ width: qrSize, height: qrSize }}
            className="pointer-events-none"
          />
        </div>
      );
    }

    if (el.type === 'signature_block') {
      const label =
        mode === 'preview'
          ? resolveTemplateVariables(el.content || 'Authorized Signatory', previewDataContext)
          : el.content || 'Authorized Signatory';
      const sub =
        mode === 'preview'
          ? resolveTemplateVariables(el.subtitle || '', previewDataContext)
          : el.subtitle || '';
      return (
        <div className="w-full h-full flex flex-col justify-end items-center select-none">
          <div
            className="w-[92%] mb-1"
            style={{ borderTop: `1px solid ${s.borderColor || '#64748b'}` }}
          />
          <div
            className="font-bold text-center truncate max-w-full"
            style={{ fontSize: s.fontSize || 10, color: s.color || '#0f172a' }}
          >
            {label}
          </div>
          {sub && (
            <div
              className="text-slate-500 text-center truncate max-w-full"
              style={{ fontSize: Math.max(8, (s.fontSize || 10) - 2) }}
            >
              {sub}
            </div>
          )}
        </div>
      );
    }

    if (el.type === 'data_table') {
      const variant = el.tableVariant || 'fee_breakdown';
      const fontSize = s.fontSize || 10;

      if (variant === 'fee_breakdown') {
        const rows = getResolvedFeeRows(previewDataContext);
        const totalLabel = resolveTemplateVariables('{{fee.totalAmount}}', previewDataContext);
        return (
          <table className="w-full border-collapse select-none" style={{ fontSize }}>
            <thead>
              <tr style={{ backgroundColor: accentColor, color: '#ffffff' }}>
                <th className="text-left px-2 py-1 font-bold">Fee Head</th>
                <th className="text-right px-2 py-1 font-bold">Amount</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 7).map((r, idx) => (
                <tr key={idx} className={idx % 2 === 1 ? 'bg-slate-50' : 'bg-white'}>
                  <td className="px-2 py-1 border border-slate-200 text-slate-800">{r.label}</td>
                  <td className="px-2 py-1 border border-slate-200 text-right font-mono font-semibold text-slate-900">
                    {r.amount}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-slate-900 text-white font-bold">
                <td className="px-2 py-1.5">Total Payable</td>
                <td className="px-2 py-1.5 text-right font-mono">{totalLabel}</td>
              </tr>
            </tfoot>
          </table>
        );
      }

      if (variant === 'exam_schedule') {
        const rows = getResolvedScheduleRows(previewDataContext);
        return (
          <table className="w-full border-collapse select-none" style={{ fontSize }}>
            <thead>
              <tr style={{ backgroundColor: accentColor, color: '#ffffff' }}>
                <th className="text-left px-2 py-1 font-bold">Subject</th>
                <th className="text-center px-2 py-1 font-bold">Date</th>
                <th className="text-center px-2 py-1 font-bold">Time</th>
                <th className="text-center px-2 py-1 font-bold">Venue</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 6).map((r, idx) => (
                <tr key={idx} className={idx % 2 === 1 ? 'bg-slate-50' : 'bg-white'}>
                  <td className="px-2 py-1 border border-slate-200 font-semibold text-slate-900">
                    {r.subject}
                  </td>
                  <td className="px-2 py-1 border border-slate-200 text-center text-slate-700">
                    {r.date}
                  </td>
                  <td className="px-2 py-1 border border-slate-200 text-center text-slate-700">
                    {r.time}
                  </td>
                  <td className="px-2 py-1 border border-slate-200 text-center text-slate-700">
                    {r.room}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      }

      // Subject Marks Table
      const summary = getResolvedExamRows(previewDataContext);
      return (
        <table className="w-full border-collapse select-none" style={{ fontSize }}>
          <thead>
            <tr style={{ backgroundColor: accentColor, color: '#ffffff' }}>
              <th className="text-left px-2 py-1 font-bold">Subject</th>
              <th className="text-center px-1.5 py-1 font-bold">Max</th>
              <th className="text-center px-1.5 py-1 font-bold">Obt.</th>
              <th className="text-center px-1.5 py-1 font-bold">%</th>
              <th className="text-center px-1.5 py-1 font-bold">Grade</th>
              <th className="text-center px-1.5 py-1 font-bold">Status</th>
            </tr>
          </thead>
          <tbody>
            {summary.rows.slice(0, 9).map((row, idx) => (
              <tr key={idx} className={idx % 2 === 1 ? 'bg-slate-50' : 'bg-white'}>
                <td className="px-2 py-1 border border-slate-200 font-semibold text-slate-900">
                  {row.subject}
                </td>
                <td className="px-1.5 py-1 border border-slate-200 text-center font-mono text-slate-700">
                  {row.maxMarks ?? '—'}
                </td>
                <td className="px-1.5 py-1 border border-slate-200 text-center font-mono font-bold text-slate-900">
                  {row.hasResult && row.marksObtained !== null ? row.marksObtained : '—'}
                </td>
                <td className="px-1.5 py-1 border border-slate-200 text-center font-mono text-slate-700">
                  {row.hasResult && row.percentage !== null ? `${row.percentage}%` : '—'}
                </td>
                <td
                  className="px-1.5 py-1 border border-slate-200 text-center font-bold"
                  style={{ color: accentColor }}
                >
                  {row.grade}
                </td>
                <td className="px-1.5 py-1 border border-slate-200 text-center font-semibold text-slate-700">
                  {row.hasResult ? row.resultLabel : 'Pending'}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-slate-900 text-white font-bold">
              <td className="px-2 py-1.5">Grand Aggregate</td>
              <td className="px-1.5 py-1.5 text-center font-mono">
                {summary.hasAnyResult ? summary.totalMax : '—'}
              </td>
              <td className="px-1.5 py-1.5 text-center font-mono">
                {summary.hasAnyResult ? summary.totalObtained : '—'}
              </td>
              <td className="px-1.5 py-1.5 text-center font-mono">
                {summary.hasAnyResult && summary.overallPercentage !== null
                  ? `${summary.overallPercentage}%`
                  : '—'}
              </td>
              <td className="px-1.5 py-1.5 text-center">{summary.overallGrade}</td>
              <td className="px-1.5 py-1.5 text-center">
                {summary.hasAnyResult ? summary.overallStatusLabel : 'Pending'}
              </td>
            </tr>
          </tfoot>
        </table>
      );
    }

    // Heading, Paragraph, Data Tag
    const displayText =
      mode === 'preview'
        ? resolveTemplateVariables(el.content || '', previewDataContext)
        : el.content || '';
    return <div className="w-full h-full whitespace-pre-wrap break-words">{displayText}</div>;
  };

  return (
    <div className="space-y-4">
      {/* Top Category Strip & Studio Header */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/70 dark:border-indigo-800 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-bold text-slate-900 dark:text-white truncate">
                Document & PDF Template Designer
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Visual studio for Fee Challans, Marksheets, Student ID Cards, Admit Cards & Certificates
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Download PDF</span>
            </button>
            <button
              type="button"
              onClick={handlePrintNow}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 transition-colors cursor-pointer whitespace-nowrap shadow-xs"
            >
              {hasUnsavedChanges ? <Save className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
              <span>{hasUnsavedChanges ? 'Save Template' : 'Saved'}</span>
            </button>
          </div>
        </div>

        {/* Category Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 dark:border-slate-800 pt-2.5">
          {TEMPLATE_CATEGORIES.map(cat => {
            const active = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleSelectCategory(cat.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {cat.shortLabel}
              </button>
            );
          })}
        </div>

        {/* Secondary Control Bar: Template Picker, Mode Toggle, Paper Preset, Zoom */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 dark:border-slate-800 pt-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select template"
              value={draft.id}
              onChange={e => handleSelectTemplateById(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white max-w-[220px]"
            >
              {categoryTemplates.map(t => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
              {!categoryTemplates.some(t => t.id === draft.id) && (
                <option value={draft.id}>{draft.name} (Unsaved)</option>
              )}
            </select>

            <button
              type="button"
              onClick={handleCreateNewTemplate}
              title="Create blank template in this category"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New</span>
            </button>

            <button
              type="button"
              onClick={handleDuplicateTemplate}
              title="Duplicate current template"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Duplicate</span>
            </button>

            <button
              type="button"
              onClick={handleResetToStarter}
              title="Reset layout to default starter template"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Starter</span>
            </button>

            {isSavedInCampus && (
              <button
                type="button"
                onClick={() => setDeleteConfirmId(draft.id)}
                title="Delete saved template"
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Design vs Live Preview Segmented Toggle */}
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5">
              <button
                type="button"
                onClick={() => setMode('design')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  mode === 'design'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <PencilRuler className="w-3.5 h-3.5" />
                <span>Design</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('preview');
                  setSelectedElementId(null);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  mode === 'preview'
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Live Data</span>
              </button>
            </div>

            {mode === 'preview' && activeStudents.length > 0 && (
              <select
                aria-label="Preview student record"
                value={selectedPreviewStudentId}
                onChange={e => setSelectedPreviewStudentId(e.target.value)}
                className="px-2 py-1.5 text-xs font-medium rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200 max-w-[180px]"
              >
                {activeStudents.map(stu => (
                  <option key={stu.id} value={stu.id}>
                    {stu.fullName} ({stu.rollId})
                  </option>
                ))}
              </select>
            )}

            {/* Paper Preset Selector */}
            <select
              aria-label="Paper preset"
              value={draft.pageSettings.paperPreset}
              onChange={e => {
                const nextPreset = e.target.value as PaperPreset;
                updateDraft(prev => ({
                  ...prev,
                  pageSettings: { ...prev.pageSettings, paperPreset: nextPreset },
                }));
                setAutoFit(true);
              }}
              className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200"
            >
              {Object.values(PAPER_PRESETS).map(p => (
                <option key={p.id} value={p.id}>
                  {p.label} ({p.dimensionsMm})
                </option>
              ))}
            </select>

            {/* Zoom & Guides */}
            <div className="inline-flex items-center gap-1 border border-slate-200 dark:border-slate-700 rounded-lg px-1.5 py-1 bg-white dark:bg-slate-800">
              <button
                type="button"
                onClick={() => {
                  setAutoFit(false);
                  setZoom(z => Math.max(0.3, Number((z - 0.1).toFixed(2))));
                }}
                className="p-0.5 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                aria-label="Zoom out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setAutoFit(true)}
                title="Fit entire document in view without scrollbars"
                className={`text-[11px] font-mono font-semibold px-1 rounded tabular-nums cursor-pointer transition-colors ${
                  autoFit
                    ? 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                {autoFit ? 'Fit' : `${Math.round(zoom * 100)}%`}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAutoFit(false);
                  setZoom(z => Math.min(1.5, Number((z + 0.1).toFixed(2))));
                }}
                className="p-0.5 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                aria-label="Zoom in"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowGrid(g => !g)}
              title="Toggle studio grid & margin guides"
              className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                showGrid
                  ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400'
                  : 'border-slate-200 dark:border-slate-700 text-slate-500'
              }`}
            >
              <Grid3X3 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* 3-Pane Visual Studio */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT PANE: Elements & Dynamic Variables */}
        <aside className="lg:col-span-3 xl:col-span-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[760px]">
          <div className="grid grid-cols-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
            <button
              type="button"
              onClick={() => setLeftTab('elements')}
              className={`py-2.5 text-xs font-bold transition-colors cursor-pointer ${
                leftTab === 'elements'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 border-b-2 border-indigo-600'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Elements
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('variables')}
              className={`py-2.5 text-xs font-bold transition-colors cursor-pointer ${
                leftTab === 'variables'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 border-b-2 border-indigo-600'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Dynamic Variables
            </button>
          </div>

          <div className="p-3 overflow-y-auto space-y-2 flex-1">
            {leftTab === 'elements' ? (
              <>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 px-1 pb-1">
                  Click any block to add it onto the canvas. Drag to reposition or resize from the corner handle.
                </p>
                <div className="grid grid-cols-1 gap-1.5">
                  {ELEMENT_PALETTE.map(item => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={`${item.type}-${item.tableVariant || 'base'}`}
                        type="button"
                        onClick={() => handleAddElement(item.type, item.tableVariant)}
                        className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 hover:bg-indigo-50/40 dark:hover:bg-indigo-950/30 text-left transition-colors cursor-pointer"
                      >
                        <div className="w-7 h-7 rounded-md bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 text-slate-700 dark:text-slate-300">
                          <Icon className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                            {item.label}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            {item.subtitle}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="space-y-3">
                <input
                  type="text"
                  value={variableFilter}
                  onChange={e => setVariableFilter(e.target.value)}
                  placeholder="Filter variables (e.g. student, fee)..."
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 px-0.5">
                  Click a tag to insert into the selected text block or spawn a new dynamic tag on the sheet.
                </p>
                {variableGroups.map(group => (
                  <div key={group.group} className="space-y-1">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1">
                      {group.group}
                    </div>
                    {group.items.map(item => (
                      <button
                        key={item.token}
                        type="button"
                        onClick={() => handleInsertVariable(item.token)}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 hover:bg-indigo-50/40 dark:hover:bg-indigo-950/30 text-left transition-colors cursor-pointer"
                      >
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                          {item.label}
                        </div>
                        <div className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400 truncate">
                          {item.token}
                        </div>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>

        {/* CENTER PANE: WYSIWYG Paper Canvas */}
        <section className="lg:col-span-6 xl:col-span-6 bg-slate-100 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
          <div className="px-3.5 py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-2 font-mono tabular-nums">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {paperSpec.label}
              </span>
              <span>•</span>
              <span>{paperSpec.dimensionsMm}</span>
              <span>•</span>
              <span>{draft.elements.length} layers</span>
            </div>
            {draft.category === 'fee_challan' && draft.pageSettings.threeCopyMode && (
              <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                3-Copy Print Active (Bank · School · Student)
              </span>
            )}
          </div>

          <div
            ref={canvasViewportRef}
            className={`${
              autoFit
                ? 'overflow-hidden flex items-center justify-center'
                : 'overflow-auto'
            } p-4 h-[calc(100vh-230px)] min-h-[560px] max-h-[820px]`}
            style={{
              backgroundImage: showGrid
                ? 'radial-gradient(rgba(100,116,139,0.22) 1px, transparent 1px)'
                : undefined,
              backgroundSize: showGrid ? '18px 18px' : undefined,
            }}
            onClick={() => setSelectedElementId(null)}
          >
            <div
              className={autoFit ? '' : 'mx-auto'}
              style={{
                width: Math.floor(paperSpec.widthPx * zoom),
                height: Math.floor(paperSpec.heightPx * zoom),
                position: 'relative',
                flexShrink: 0,
              }}
            >
              {/* Scaled Paper Surface */}
              <div
                style={{
                  width: paperSpec.widthPx,
                  height: paperSpec.heightPx,
                  transform: `scale(${zoom})`,
                  transformOrigin: 'top left',
                  backgroundColor: draft.pageSettings.backgroundColor || '#ffffff',
                  position: 'relative',
                  boxShadow: '0 12px 32px -8px rgba(15,23,42,0.22), 0 0 0 1px rgba(15,23,42,0.08)',
                  overflow: 'hidden',
                }}
                onClick={e => {
                  e.stopPropagation();
                  setSelectedElementId(null);
                }}
              >
                {/* Margin Guide Overlay */}
                {mode === 'design' && showMargins && draft.pageSettings.marginPx > 0 && (
                  <div
                    className="pointer-events-none absolute border border-dashed border-indigo-300/60"
                    style={{
                      inset: draft.pageSettings.marginPx,
                      zIndex: 0,
                    }}
                  />
                )}

                {/* Watermark Preview */}
                {draft.pageSettings.watermarkText?.trim() && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden z-0">
                    <div
                      className="font-extrabold uppercase tracking-[0.2em] text-slate-900 select-none whitespace-nowrap"
                      style={{
                        transform: 'rotate(-32deg)',
                        fontSize: Math.max(22, Math.round(paperSpec.widthPx * 0.08)),
                        opacity: draft.pageSettings.watermarkOpacity ?? 0.05,
                      }}
                    >
                      {draft.pageSettings.watermarkText}
                    </div>
                  </div>
                )}

                {/* Canvas Elements */}
                {[...draft.elements]
                  .sort((a, b) => (a.zIndex || 1) - (b.zIndex || 1))
                  .map(el => {
                    const isSelected = mode === 'design' && el.id === selectedElementId;
                    const s = el.style || {};
                    const fontFamilyCss =
                      s.fontFamily === 'serif'
                        ? 'Georgia, "Times New Roman", serif'
                        : s.fontFamily === 'mono'
                          ? 'ui-monospace, SFMono-Regular, Menlo, monospace'
                          : '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif';
                    const fontWeightNum =
                      s.fontWeight === 'extrabold'
                        ? 800
                        : s.fontWeight === 'bold'
                          ? 700
                          : s.fontWeight === 'semibold'
                            ? 600
                            : s.fontWeight === 'medium'
                              ? 500
                              : 400;

                    return (
                      <div
                        key={el.id}
                        onPointerDown={e => handleElementPointerDown(e, el, 'move')}
                        onClick={e => {
                          e.stopPropagation();
                          if (mode === 'design') {
                            setSelectedElementId(el.id);
                            setRightTab('element');
                          }
                        }}
                        style={{
                          position: 'absolute',
                          left: el.x,
                          top: el.y,
                          width: el.width,
                          height: el.height,
                          zIndex: el.zIndex || 1,
                          fontFamily: fontFamilyCss,
                          fontSize: s.fontSize || 12,
                          fontWeight: fontWeightNum,
                          textAlign: s.textAlign || 'left',
                          color: s.color || '#0f172a',
                          backgroundColor: s.backgroundColor || 'transparent',
                          border:
                            s.borderWidth && s.borderWidth > 0
                              ? `${s.borderWidth}px solid ${s.borderColor || '#cbd5e1'}`
                              : undefined,
                          borderRadius: s.borderRadius || 0,
                          padding: s.padding ?? 0,
                          opacity: s.opacity ?? 1,
                          lineHeight: s.lineHeight ?? 1.35,
                          textTransform: s.textTransform || 'none',
                          boxSizing: 'border-box',
                          cursor: mode === 'design' ? 'move' : 'default',
                          outline: isSelected
                            ? '2px solid #4f46e5'
                            : mode === 'design'
                              ? '1px dashed rgba(148,163,184,0.45)'
                              : 'none',
                          outlineOffset: isSelected ? '1px' : '0px',
                        }}
                      >
                        {renderCanvasElementContent(el)}

                        {/* Corner Resize Handle */}
                        {isSelected && (
                          <div
                            onPointerDown={e => handleElementPointerDown(e, el, 'resize')}
                            title="Drag to resize"
                            className="absolute -right-1.5 -bottom-1.5 w-3.5 h-3.5 rounded-xs bg-indigo-600 border-2 border-white shadow-sm cursor-nwse-resize"
                            style={{ zIndex: 999 }}
                          />
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        </section>

        {/* RIGHT PANE: Properties Inspector */}
        <aside className="lg:col-span-3 xl:col-span-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[760px]">
          <div className="grid grid-cols-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50">
            <button
              type="button"
              onClick={() => setRightTab('element')}
              className={`py-2.5 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                rightTab === 'element'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 border-b-2 border-indigo-600'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Element</span>
            </button>
            <button
              type="button"
              onClick={() => setRightTab('page')}
              className={`py-2.5 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                rightTab === 'page'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 border-b-2 border-indigo-600'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Page Settings</span>
            </button>
          </div>

          <div className="p-3.5 overflow-y-auto space-y-4 flex-1 text-xs">
            {rightTab === 'element' ? (
              selectedElement ? (
                <>
                  {/* Element Header & Layer Controls */}
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 dark:text-white truncate">
                        {selectedElement.label}
                      </div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-400 font-mono">
                        {selectedElement.type} • Z:{selectedElement.zIndex}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleLayerShift(1)}
                        title="Bring forward"
                        className="p-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleLayerShift(-1)}
                        title="Send backward"
                        className="p-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={handleDuplicateSelectedElement}
                        title="Duplicate element"
                        className="p-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={handleDeleteSelectedElement}
                        title="Delete element"
                        className="p-1 rounded border border-rose-200 dark:border-rose-900 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Content / Table Variant */}
                  {selectedElement.type === 'data_table' ? (
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Dynamic Table Source
                      </label>
                      <select
                        value={selectedElement.tableVariant || 'fee_breakdown'}
                        onChange={e =>
                          updateSelectedElement({
                            tableVariant: e.target.value as TemplateTableVariant,
                          })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                      >
                        <option value="fee_breakdown">Fee Breakdown (Invoices & Dues)</option>
                        <option value="exam_marks">Subject Marks & Grades</option>
                        <option value="exam_schedule">Exam Date Sheet / Schedule</option>
                      </select>
                    </div>
                  ) : (
                    !['institution_logo', 'student_photo', 'divider'].includes(selectedElement.type) && (
                      <div className="space-y-2">
                        <div>
                          <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            {selectedElement.type === 'qr_code'
                              ? 'QR Payload / Variables'
                              : selectedElement.type === 'signature_block'
                                ? 'Signatory Name / Variable'
                                : 'Text / Dynamic Variables'}
                          </label>
                          <textarea
                            rows={selectedElement.type === 'paragraph' || selectedElement.type === 'data_tag' ? 4 : 2}
                            value={selectedElement.content || ''}
                            onChange={e => updateSelectedElement({ content: e.target.value })}
                            className="w-full px-2.5 py-1.5 font-mono text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white resize-y"
                          />
                        </div>
                        {selectedElement.type === 'signature_block' && (
                          <div>
                            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                              Subtitle / Designation
                            </label>
                            <input
                              type="text"
                              value={selectedElement.subtitle || ''}
                              onChange={e => updateSelectedElement({ subtitle: e.target.value })}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                            />
                          </div>
                        )}
                      </div>
                    )
                  )}

                  {/* Position & Size */}
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                      Position & Dimensions (px)
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {(['x', 'y', 'width', 'height'] as const).map(prop => (
                        <label key={prop} className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                          <span className="uppercase text-[10px] font-bold text-slate-400">
                            {prop === 'width' ? 'W' : prop === 'height' ? 'H' : prop}
                          </span>
                          <input
                            type="number"
                            value={Math.round(selectedElement[prop])}
                            onChange={e => {
                              const val = Number(e.target.value);
                              if (!Number.isFinite(val)) return;
                              updateSelectedElement({ [prop]: Math.max(prop === 'x' || prop === 'y' ? 0 : 6, val) });
                            }}
                            className="w-16 text-right font-mono tabular-nums bg-transparent text-slate-900 dark:text-white focus:outline-none"
                          />
                        </label>
                      ))}
                    </div>
                  </div>

                  {/* Typography */}
                  <div className="space-y-2">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Typography
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={selectedElement.style.fontFamily || 'sans'}
                        onChange={e =>
                          updateSelectedElementStyle({
                            fontFamily: e.target.value as TemplateElementStyle['fontFamily'],
                          })
                        }
                        className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                      >
                        <option value="sans">Sans-Serif</option>
                        <option value="serif">Classic Serif</option>
                        <option value="mono">Monospace</option>
                      </select>

                      <select
                        value={selectedElement.style.fontWeight || 'normal'}
                        onChange={e =>
                          updateSelectedElementStyle({
                            fontWeight: e.target.value as TemplateElementStyle['fontWeight'],
                          })
                        }
                        className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                      >
                        <option value="normal">Regular</option>
                        <option value="medium">Medium</option>
                        <option value="semibold">Semibold</option>
                        <option value="bold">Bold</option>
                        <option value="extrabold">Extra Bold</option>
                      </select>
                    </div>

                    <div className="flex items-center gap-2">
                      <label className="flex items-center gap-1.5 flex-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                        <span className="text-[10px] font-bold text-slate-400">SIZE</span>
                        <input
                          type="number"
                          min={6}
                          max={64}
                          value={selectedElement.style.fontSize || 12}
                          onChange={e =>
                            updateSelectedElementStyle({ fontSize: Math.max(6, Number(e.target.value) || 12) })
                          }
                          className="w-full text-right font-mono tabular-nums bg-transparent text-slate-900 dark:text-white focus:outline-none"
                        />
                      </label>

                      <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
                        {(
                          [
                            { val: 'left', icon: AlignLeft },
                            { val: 'center', icon: AlignCenter },
                            { val: 'right', icon: AlignRight },
                          ] as const
                        ).map(opt => {
                          const Icon = opt.icon;
                          const active = (selectedElement.style.textAlign || 'left') === opt.val;
                          return (
                            <button
                              key={opt.val}
                              type="button"
                              onClick={() => updateSelectedElementStyle({ textAlign: opt.val })}
                              className={`p-1.5 cursor-pointer ${
                                active
                                  ? 'bg-indigo-600 text-white'
                                  : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Colors & Border */}
                  <div className="space-y-2">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Colors & Borders
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="flex items-center justify-between px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700">
                        <span className="text-[11px] text-slate-600 dark:text-slate-300">Text</span>
                        <input
                          type="color"
                          value={selectedElement.style.color || '#0f172a'}
                          onChange={e => updateSelectedElementStyle({ color: e.target.value })}
                          className="w-6 h-5 rounded cursor-pointer bg-transparent border-0"
                        />
                      </label>

                      <label className="flex items-center justify-between px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700">
                        <span className="text-[11px] text-slate-600 dark:text-slate-300">Fill</span>
                        <div className="flex items-center gap-1">
                          <input
                            type="color"
                            value={
                              selectedElement.style.backgroundColor &&
                              selectedElement.style.backgroundColor !== 'transparent'
                                ? selectedElement.style.backgroundColor
                                : '#ffffff'
                            }
                            onChange={e =>
                              updateSelectedElementStyle({ backgroundColor: e.target.value })
                            }
                            className="w-6 h-5 rounded cursor-pointer bg-transparent border-0"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateSelectedElementStyle({ backgroundColor: 'transparent' })
                            }
                            className="text-[10px] text-slate-400 hover:text-slate-700 cursor-pointer"
                            title="Set transparent background"
                          >
                            Clear
                          </button>
                        </div>
                      </label>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5">
                      <label className="flex flex-col px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                        <span className="text-[9px] font-bold uppercase text-slate-400">Border</span>
                        <input
                          type="number"
                          min={0}
                          max={12}
                          value={selectedElement.style.borderWidth ?? 0}
                          onChange={e =>
                            updateSelectedElementStyle({
                              borderWidth: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="font-mono tabular-nums bg-transparent text-slate-900 dark:text-white focus:outline-none"
                        />
                      </label>

                      <label className="flex flex-col px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                        <span className="text-[9px] font-bold uppercase text-slate-400">Radius</span>
                        <input
                          type="number"
                          min={0}
                          max={48}
                          value={selectedElement.style.borderRadius ?? 0}
                          onChange={e =>
                            updateSelectedElementStyle({
                              borderRadius: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="font-mono tabular-nums bg-transparent text-slate-900 dark:text-white focus:outline-none"
                        />
                      </label>

                      <label className="flex flex-col px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                        <span className="text-[9px] font-bold uppercase text-slate-400">Pad</span>
                        <input
                          type="number"
                          min={0}
                          max={40}
                          value={selectedElement.style.padding ?? 0}
                          onChange={e =>
                            updateSelectedElementStyle({
                              padding: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="font-mono tabular-nums bg-transparent text-slate-900 dark:text-white focus:outline-none"
                        />
                      </label>
                    </div>

                    <label className="flex items-center justify-between px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
                      <span className="text-[11px] text-slate-600 dark:text-slate-300">Border Color</span>
                      <input
                        type="color"
                        value={selectedElement.style.borderColor || '#cbd5e1'}
                        onChange={e => updateSelectedElementStyle({ borderColor: e.target.value })}
                        className="w-6 h-5 rounded cursor-pointer bg-transparent border-0"
                      />
                    </label>
                  </div>
                </>
              ) : (
                <div className="py-10 text-center space-y-2">
                  <Layers className="w-8 h-8 text-slate-300 dark:text-slate-700 mx-auto" />
                  <p className="font-semibold text-slate-700 dark:text-slate-300">
                    No Element Selected
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 px-3">
                    Click any element on the paper canvas to edit its text, position, typography, or border.
                  </p>
                </div>
              )
            ) : (
              /* PAGE SETTINGS TAB */
              <div className="space-y-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Template Name
                  </label>
                  <input
                    type="text"
                    value={draft.name}
                    onChange={e => updateDraft(prev => ({ ...prev, name: e.target.value }))}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Template Category
                  </label>
                  <select
                    value={draft.category}
                    onChange={e => {
                      const cat = e.target.value as DocumentTemplateCategory;
                      setActiveCategory(cat);
                      updateDraft(prev => ({ ...prev, category: cat }));
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  >
                    {TEMPLATE_CATEGORIES.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="flex items-center justify-between px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
                    <span className="text-[11px] text-slate-600 dark:text-slate-300">Accent</span>
                    <input
                      type="color"
                      value={draft.pageSettings.accentColor || '#4f46e5'}
                      onChange={e =>
                        updateDraft(prev => ({
                          ...prev,
                          pageSettings: { ...prev.pageSettings, accentColor: e.target.value },
                        }))
                      }
                      className="w-6 h-5 rounded cursor-pointer border-0"
                    />
                  </label>

                  <label className="flex items-center justify-between px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
                    <span className="text-[11px] text-slate-600 dark:text-slate-300">Paper</span>
                    <input
                      type="color"
                      value={draft.pageSettings.backgroundColor || '#ffffff'}
                      onChange={e =>
                        updateDraft(prev => ({
                          ...prev,
                          pageSettings: { ...prev.pageSettings, backgroundColor: e.target.value },
                        }))
                      }
                      className="w-6 h-5 rounded cursor-pointer border-0"
                    />
                  </label>
                </div>

                <div>
                  <label className="flex items-center justify-between font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    <span>Margin Guide (px)</span>
                    <span className="font-mono tabular-nums">{draft.pageSettings.marginPx}px</span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={64}
                    value={draft.pageSettings.marginPx}
                    onChange={e =>
                      updateDraft(prev => ({
                        ...prev,
                        pageSettings: { ...prev.pageSettings, marginPx: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-indigo-600"
                  />
                  <label className="inline-flex items-center gap-2 mt-1 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showMargins}
                      onChange={e => setShowMargins(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600"
                    />
                    <span>Show margin guide border</span>
                  </label>
                </div>

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Watermark Text
                  </label>
                  <input
                    type="text"
                    value={draft.pageSettings.watermarkText || ''}
                    onChange={e =>
                      updateDraft(prev => ({
                        ...prev,
                        pageSettings: { ...prev.pageSettings, watermarkText: e.target.value },
                      }))
                    }
                    placeholder="e.g. OFFICIAL COPY"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                  <label className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>Watermark Opacity</span>
                    <span className="font-mono tabular-nums">
                      {Math.round((draft.pageSettings.watermarkOpacity ?? 0.05) * 100)}%
                    </span>
                  </label>
                  <input
                    type="range"
                    min={0.02}
                    max={0.25}
                    step={0.01}
                    value={draft.pageSettings.watermarkOpacity ?? 0.05}
                    onChange={e =>
                      updateDraft(prev => ({
                        ...prev,
                        pageSettings: {
                          ...prev.pageSettings,
                          watermarkOpacity: Number(e.target.value),
                        },
                      }))
                    }
                    className="w-full accent-indigo-600"
                  />
                </div>

                {draft.category === 'fee_challan' && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(draft.pageSettings.threeCopyMode)}
                        onChange={e =>
                          updateDraft(prev => ({
                            ...prev,
                            pageSettings: {
                              ...prev.pageSettings,
                              threeCopyMode: e.target.checked,
                              copyLabels: prev.pageSettings.copyLabels || [
                                'BANK COPY',
                                'SCHOOL COPY',
                                'STUDENT COPY',
                              ],
                            },
                          }))
                        }
                        className="mt-0.5 rounded border-slate-300 text-indigo-600"
                      />
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">
                          3-Copy Bank / School / Student Layout
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Automatically prints 3 side-by-side perforated slips on A4 Landscape.
                        </div>
                      </div>
                    </label>
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Delete Template Confirmation Modal */}
      {deleteConfirmId && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDeleteConfirmId(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 max-w-sm w-full p-5 space-y-4 shadow-xl"
            onClick={e => e.stopPropagation()}
          >
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Delete Saved Template?
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                "{draft.name}" will be permanently removed from {currentInstitution.name}. Built-in starter templates remain available.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmId(null)}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteTemplate}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 cursor-pointer"
              >
                Delete Template
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
