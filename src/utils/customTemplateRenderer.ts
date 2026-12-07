import { jsPDF } from 'jspdf';
import {
  DocumentTemplate,
  DocumentTemplateCategory,
  Exam,
  ExamScore,
  FeeInvoice,
  FeePayment,
  GradingBoundary,
  GradingPreset,
  Institution,
  PaperPreset,
  Student,
  TemplateElement,
} from '../types';
import {
  FeeVoucherLineItem,
  buildTranscriptAcademicSummary,
  formatPKR,
  formatStudentDisplayName,
  getInstitutionCrestInitials,
  getStudentEnrolledSubjects,
} from './academicCalculations';

export interface PaperPresetSpec {
  id: PaperPreset;
  label: string;
  shortLabel: string;
  widthPx: number;
  heightPx: number;
  cssPageSize: string;
  dimensionsMm: string;
}

export const PAPER_PRESETS: Record<PaperPreset, PaperPresetSpec> = {
  a4_portrait: {
    id: 'a4_portrait',
    label: 'A4 Portrait',
    shortLabel: 'A4',
    widthPx: 794,
    heightPx: 1123,
    cssPageSize: 'A4 portrait',
    dimensionsMm: '210 × 297 mm',
  },
  a4_landscape: {
    id: 'a4_landscape',
    label: 'A4 Landscape',
    shortLabel: 'A4 Land.',
    widthPx: 1123,
    heightPx: 794,
    cssPageSize: 'A4 landscape',
    dimensionsMm: '297 × 210 mm',
  },
  a5: {
    id: 'a5',
    label: 'A5 Portrait',
    shortLabel: 'A5',
    widthPx: 559,
    heightPx: 794,
    cssPageSize: 'A5 portrait',
    dimensionsMm: '148 × 210 mm',
  },
  thermal_80mm: {
    id: 'thermal_80mm',
    label: '80mm Thermal Receipt',
    shortLabel: '80mm POS',
    widthPx: 302,
    heightPx: 620,
    cssPageSize: '80mm 165mm',
    dimensionsMm: '80 × 165 mm',
  },
  id_card_cr80: {
    id: 'id_card_cr80',
    label: 'ID Card (CR80)',
    shortLabel: 'CR80 ID',
    widthPx: 342,
    heightPx: 216,
    cssPageSize: '85.6mm 54mm',
    dimensionsMm: '85.6 × 54 mm',
  },
};

export interface TemplateCategoryMeta {
  id: DocumentTemplateCategory;
  label: string;
  shortLabel: string;
  description: string;
  defaultPaper: PaperPreset;
}

export const TEMPLATE_CATEGORIES: TemplateCategoryMeta[] = [
  {
    id: 'fee_challan',
    label: 'Fee Challan / Receipt',
    shortLabel: 'Fee Challan',
    description: '3-copy bank/school/student challan or single thermal/A4 receipt',
    defaultPaper: 'a4_landscape',
  },
  {
    id: 'marksheet',
    label: 'Exam Marksheet / Transcript',
    shortLabel: 'Marksheet',
    description: 'Dynamic subject marks table, GPA/percentage & official signatures',
    defaultPaper: 'a4_portrait',
  },
  {
    id: 'student_id',
    label: 'Student ID Card',
    shortLabel: 'Student ID',
    description: 'CR80 standard 85.6mm × 54mm campus identity card with QR verification',
    defaultPaper: 'id_card_cr80',
  },
  {
    id: 'admit_card',
    label: 'Admit Card / Roll Number Slip',
    shortLabel: 'Admit Card',
    description: 'Exam schedule table, candidate photo, and examination hall instructions',
    defaultPaper: 'a5',
  },
  {
    id: 'certificate',
    label: 'Bonafide / Character / Leaving Certificate',
    shortLabel: 'Certificate',
    description: 'Formal institutional certificate with seal, principal signature & issue date',
    defaultPaper: 'a4_landscape',
  },
];

export interface DynamicVariableItem {
  token: string;
  label: string;
  group: 'Institution' | 'Student' | 'Fee' | 'Exam';
  sample: string;
}

export const TEMPLATE_VARIABLES: DynamicVariableItem[] = [
  { token: '{{institution.name}}', label: 'Institution Name', group: 'Institution', sample: 'Oakridge Academy' },
  { token: '{{institution.address}}', label: 'Campus Address', group: 'Institution', sample: '124 Civic Boulevard, Lahore' },
  { token: '{{institution.phone}}', label: 'Campus Phone', group: 'Institution', sample: '+92 42 3571 0044' },
  { token: '{{institution.email}}', label: 'Official Email', group: 'Institution', sample: 'admin@oakridge.edu.pk' },
  { token: '{{institution.tagline}}', label: 'Motto / Tagline', group: 'Institution', sample: 'Excellence in Learning & Character' },
  { token: '{{institution.affiliationCode}}', label: 'Affiliation / Reg No.', group: 'Institution', sample: 'BISE-REG-2049' },
  { token: '{{institution.principalName}}', label: 'Principal Name', group: 'Institution', sample: 'Dr. Tariq Mehmood' },
  { token: '{{institution.principalPhone}}', label: 'Principal Phone', group: 'Institution', sample: '+92 300 8421190' },
  { token: '{{institution.academicYear}}', label: 'Academic Year', group: 'Institution', sample: '2026-27' },
  { token: '{{institution.activeTerm}}', label: 'Active Term', group: 'Institution', sample: 'Spring Term' },
  { token: '{{institution.logo}}', label: 'Institution Logo', group: 'Institution', sample: '[Logo]' },

  { token: '{{student.fullName}}', label: 'Student Full Name', group: 'Student', sample: 'Amina Tariq' },
  { token: '{{student.rollNumber}}', label: 'Roll Number', group: 'Student', sample: 'STU-101' },
  { token: '{{student.fatherName}}', label: 'Father / Guardian Name', group: 'Student', sample: 'Tariq Siddiqui' },
  { token: '{{student.guardianPhone}}', label: 'Guardian Phone', group: 'Student', sample: '+92 321 4455667' },
  { token: '{{student.className}}', label: 'Class / Grade', group: 'Student', sample: 'Grade 10' },
  { token: '{{student.section}}', label: 'Section', group: 'Student', sample: 'Section A' },
  { token: '{{student.dob}}', label: 'Date of Birth', group: 'Student', sample: '2011-05-14' },
  { token: '{{student.bloodGroup}}', label: 'Blood Group', group: 'Student', sample: 'O+' },
  { token: '{{student.enrollmentDate}}', label: 'Enrollment Date', group: 'Student', sample: '2024-08-10' },
  { token: '{{student.address}}', label: 'Student Address', group: 'Student', sample: 'House 18-B, Model Town' },

  { token: '{{fee.invoiceNo}}', label: 'Invoice / Challan No.', group: 'Fee', sample: 'INV-2026-1004' },
  { token: '{{fee.receiptNo}}', label: 'Receipt Number', group: 'Fee', sample: 'RCPT-88241' },
  { token: '{{fee.billingMonth}}', label: 'Billing Cycle / Month', group: 'Fee', sample: 'May 2026' },
  { token: '{{fee.dueDate}}', label: 'Due Date', group: 'Fee', sample: '2026-05-10' },
  { token: '{{fee.totalAmount}}', label: 'Total Amount', group: 'Fee', sample: 'PKR 18,500' },
  { token: '{{fee.paidAmount}}', label: 'Paid Amount', group: 'Fee', sample: 'PKR 18,500' },
  { token: '{{fee.balance}}', label: 'Balance Due', group: 'Fee', sample: 'PKR 0' },
  { token: '{{fee.status}}', label: 'Payment Status', group: 'Fee', sample: 'Paid' },

  { token: '{{exam.title}}', label: 'Exam / Term Title', group: 'Exam', sample: 'Annual Examination 2026' },
  { token: '{{exam.percentage}}', label: 'Aggregate Percentage', group: 'Exam', sample: '88.4%' },
  { token: '{{exam.grade}}', label: 'Overall Grade', group: 'Exam', sample: 'A+' },
  { token: '{{exam.totalObtained}}', label: 'Marks Obtained', group: 'Exam', sample: '442 / 500' },
  { token: '{{exam.resultStatus}}', label: 'Result Status', group: 'Exam', sample: 'PASS' },
  { token: '{{document.issueDate}}', label: 'Issue Date', group: 'Exam', sample: '2026-05-01' },
];

export interface TemplateRenderDataContext {
  institution: Institution;
  student?: Student | null;
  invoice?: FeeInvoice | null;
  payment?: FeePayment | null;
  feeLineItems?: FeeVoucherLineItem[];
  feeCycleLabel?: string;
  feeDueDate?: string;
  feeTotalAmount?: number;
  feePaidAmount?: number;
  feeBalance?: number;
  feeStatus?: string;
  exams?: Exam[];
  examScores?: ExamScore[];
  enrolledSubjects?: string[];
  gradingPreset?: GradingPreset;
  customBoundaries?: GradingBoundary[];
  examTitle?: string;
  issueDate?: string;
  copyLabel?: string;
}

export function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isSafeMediaUri(uri?: string | null): boolean {
  if (!uri || typeof uri !== 'string') return false;
  const trimmed = uri.trim();
  if (!trimmed) return false;
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) return true;
  return false;
}

export function buildVariableDictionary(ctx: TemplateRenderDataContext): Record<string, string> {
  const inst = ctx.institution;
  const stu = ctx.student;
  const inv = ctx.invoice;
  const pay = ctx.payment;

  const exams = ctx.exams || [];
  const scores = ctx.examScores || [];
  const subjects =
    ctx.enrolledSubjects && ctx.enrolledSubjects.length > 0
      ? ctx.enrolledSubjects
      : stu
        ? getStudentEnrolledSubjects(stu, [], exams, scores)
        : [];

  const summary = buildTranscriptAcademicSummary(
    scores,
    exams,
    ctx.gradingPreset || 'k12_letter',
    subjects,
    ctx.customBoundaries
  );

  const totalAmount =
    ctx.feeTotalAmount !== undefined
      ? ctx.feeTotalAmount
      : inv
        ? inv.totalAmount + (inv.lateFineApplied || 0)
        : 0;
  const paidAmount =
    ctx.feePaidAmount !== undefined
      ? ctx.feePaidAmount
      : pay
        ? pay.amount
        : inv
          ? inv.paidAmount
          : 0;
  const balance =
    ctx.feeBalance !== undefined ? ctx.feeBalance : Math.max(0, totalAmount - paidAmount);

  const issueDate =
    ctx.issueDate ||
    new Date().toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

  const resolvedExamTitle =
    ctx.examTitle ||
    (exams.length > 0 ? exams[0].name : `${inst.activeTerm || 'Current Term'} Examination`);

  return {
    'institution.name': inst.name || 'Educational Institution',
    'institution.address': inst.address || 'Main Educational Campus',
    'institution.phone': inst.phone || '—',
    'institution.email': inst.email || '—',
    'institution.tagline': inst.tagline || 'Official Institutional Record',
    'institution.affiliationCode': inst.affiliationCode || inst.code || 'EMS',
    'institution.principalName': inst.principalName || 'Principal',
    'institution.principalPhone': inst.principalPhone || inst.phone || '—',
    'institution.academicYear': inst.activeAcademicYear || '2026-27',
    'institution.activeTerm': inst.activeTerm || 'Current Term',
    'institution.logo': inst.name ? getInstitutionCrestInitials(inst.name) : 'EMS',

    'student.fullName': stu ? formatStudentDisplayName(stu.fullName) : 'Sample Student',
    'student.rollNumber': stu?.rollId || 'STU-101',
    'student.fatherName': stu?.guardian?.name || 'Registered Guardian',
    'student.guardianPhone': stu?.guardian?.phone || '—',
    'student.className': stu?.className || 'Grade 10',
    'student.section': stu?.section || 'Section A',
    'student.dob': stu?.dob || '—',
    'student.bloodGroup': stu?.bloodGroup || '—',
    'student.enrollmentDate': stu?.enrollmentDate || '—',
    'student.address': stu?.address || stu?.guardian?.address || '—',

    'fee.invoiceNo': inv?.invoiceNumber || 'INV-2026-0001',
    'fee.receiptNo': pay?.receiptId || inv?.invoiceNumber || 'RCPT-0001',
    'fee.billingMonth': ctx.feeCycleLabel || inv?.academicPeriod || inst.activeTerm || 'Current Cycle',
    'fee.dueDate': ctx.feeDueDate || inv?.dueDate || issueDate,
    'fee.totalAmount': formatPKR(totalAmount),
    'fee.paidAmount': formatPKR(paidAmount),
    'fee.balance': formatPKR(balance),
    'fee.status': ctx.feeStatus || (pay ? 'Paid & Verified' : inv?.status || 'Pending'),

    'exam.title': resolvedExamTitle,
    'exam.percentage':
      summary.hasAnyResult && summary.overallPercentage !== null
        ? `${summary.overallPercentage}%`
        : 'Pending',
    'exam.grade': summary.hasAnyResult ? summary.overallGrade : '—',
    'exam.totalObtained': summary.hasAnyResult
      ? `${summary.totalObtained} / ${summary.totalMax}`
      : '—',
    'exam.resultStatus': summary.hasAnyResult ? summary.overallStatusLabel : 'Awaiting Results',
    'document.issueDate': issueDate,
    'document.copyLabel': ctx.copyLabel || 'Official Copy',
  };
}

export function resolveTemplateVariables(
  text: string | undefined,
  ctx: TemplateRenderDataContext
): string {
  if (!text) return '';
  const dict = buildVariableDictionary(ctx);
  return text.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_match, key: string) => {
    if (Object.prototype.hasOwnProperty.call(dict, key)) {
      return dict[key];
    }
    return `{{${key}}}`;
  });
}

/**
 * Generates a crisp deterministic inline SVG QR-like verification matrix for canvas & print.
 */
export function generateVerificationQrSvg(payload: string, sizePx: number = 72, fg: string = '#0f172a'): string {
  const safePayload = String(payload || 'GRAFINO-VERIFIED');
  const grid = 21;
  let hash = 2166136261;
  for (let i = 0; i < safePayload.length; i++) {
    hash ^= safePayload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  const isFinder = (r: number, c: number) => {
    const inBox = (br: number, bc: number) => r >= br && r < br + 7 && c >= bc && c < bc + 7;
    return inBox(0, 0) || inBox(0, grid - 7) || inBox(grid - 7, 0);
  };

  const isFinderFill = (r: number, c: number) => {
    const check = (br: number, bc: number) => {
      const lr = r - br;
      const lc = c - bc;
      if (lr < 0 || lr >= 7 || lc < 0 || lc >= 7) return false;
      if (lr === 0 || lr === 6 || lc === 0 || lc === 6) return true;
      return lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4;
    };
    return check(0, 0) || check(0, grid - 7) || check(grid - 7, 0);
  };

  const rects: string[] = [];
  let seed = hash >>> 0;
  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      let filled = false;
      if (isFinder(r, c)) {
        filled = isFinderFill(r, c);
      } else if (r === 6 || c === 6) {
        filled = (r + c) % 2 === 0;
      } else {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        filled = ((seed >>> 24) & 1) === 1;
      }
      if (filled) {
        rects.push(`<rect x="${c}" y="${r}" width="1" height="1" fill="${escapeHtml(fg)}" />`);
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${grid} ${grid}" width="${sizePx}" height="${sizePx}" shape-rendering="crispEdges"><rect width="${grid}" height="${grid}" fill="#ffffff"/>${rects.join('')}</svg>`;
}

export function getResolvedFeeRows(ctx: TemplateRenderDataContext): { label: string; amount: string }[] {
  if (ctx.feeLineItems && ctx.feeLineItems.length > 0) {
    return ctx.feeLineItems.map(item => ({
      label: item.title,
      amount: item.amountFormatted,
    }));
  }
  const inv = ctx.invoice;
  if (!inv) {
    return [
      { label: 'Monthly Tuition Fee', amount: formatPKR(12500) },
      { label: 'Science & Computer Lab Fee', amount: formatPKR(2000) },
      { label: 'Examination & Activity Fund', amount: formatPKR(1500) },
    ];
  }
  const baseFee = inv.monthlyAmount || inv.netAmount || inv.totalAmount || 0;
  const rows: { label: string; amount: string }[] = [
    { label: `${inv.category || 'Tuition'} Fee (${inv.academicPeriod || 'Current Cycle'})`, amount: formatPKR(baseFee) },
  ];
  if (inv.lateFineApplied) rows.push({ label: 'Late Payment Fine', amount: formatPKR(inv.lateFineApplied) });
  if (inv.customFines && inv.customFines.length > 0) {
    inv.customFines.forEach(f => {
      rows.push({ label: `Fine: ${f.reason}`, amount: formatPKR(f.amount) });
    });
  }
  if (inv.discount) rows.push({ label: 'Concession / Discount', amount: `- ${formatPKR(inv.discount)}` });
  return rows;
}

export function getResolvedExamRows(ctx: TemplateRenderDataContext) {
  const exams = ctx.exams || [];
  const scores = ctx.examScores || [];
  const subjects =
    ctx.enrolledSubjects && ctx.enrolledSubjects.length > 0
      ? ctx.enrolledSubjects
      : ctx.student
        ? getStudentEnrolledSubjects(ctx.student, [], exams, scores)
        : ['Mathematics', 'English', 'Physics', 'Chemistry', 'Computer Science'];

  return buildTranscriptAcademicSummary(
    scores,
    exams,
    ctx.gradingPreset || 'k12_letter',
    subjects,
    ctx.customBoundaries
  );
}

export function getResolvedScheduleRows(ctx: TemplateRenderDataContext): { subject: string; date: string; time: string; room: string }[] {
  const exams = (ctx.exams || []).filter(e => !ctx.student || e.className === ctx.student.className);
  if (exams.length > 0) {
    return exams.slice(0, 8).map(e => ({
      subject: e.subject,
      date: e.examDate || 'TBA',
      time: '09:00 AM',
      room: e.className || 'Main Hall',
    }));
  }
  return [
    { subject: 'English Language', date: '18 May 2026', time: '09:00 AM', room: 'Hall A' },
    { subject: 'Mathematics', date: '20 May 2026', time: '09:00 AM', room: 'Hall A' },
    { subject: 'General Science', date: '22 May 2026', time: '09:00 AM', room: 'Hall B' },
    { subject: 'Computer Studies', date: '25 May 2026', time: '09:00 AM', room: 'Lab 02' },
  ];
}

function fontFamilyToCss(font?: TemplateElement['style']['fontFamily']): string {
  switch (font) {
    case 'serif':
      return 'Georgia, "Times New Roman", serif';
    case 'mono':
      return 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
    default:
      return '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  }
}

function fontWeightToCss(weight?: TemplateElement['style']['fontWeight']): number {
  switch (weight) {
    case 'medium':
      return 500;
    case 'semibold':
      return 600;
    case 'bold':
      return 700;
    case 'extrabold':
      return 800;
    default:
      return 400;
  }
}

function renderElementHtml(
  el: TemplateElement,
  ctx: TemplateRenderDataContext,
  accentColor: string
): string {
  const s = el.style || {};
  const borderCss =
    s.borderWidth && s.borderWidth > 0
      ? `${s.borderWidth}px solid ${escapeHtml(s.borderColor || '#cbd5e1')}`
      : 'none';
  const baseStyle = [
    `position:absolute`,
    `left:${Math.round(el.x)}px`,
    `top:${Math.round(el.y)}px`,
    `width:${Math.round(el.width)}px`,
    `height:${Math.round(el.height)}px`,
    `z-index:${el.zIndex || 1}`,
    `font-family:${fontFamilyToCss(s.fontFamily)}`,
    `font-size:${s.fontSize || 12}px`,
    `font-weight:${fontWeightToCss(s.fontWeight)}`,
    `text-align:${s.textAlign || 'left'}`,
    `color:${escapeHtml(s.color || '#0f172a')}`,
    `background-color:${escapeHtml(s.backgroundColor || 'transparent')}`,
    `border:${borderCss}`,
    `border-radius:${s.borderRadius || 0}px`,
    `padding:${s.padding ?? 0}px`,
    `opacity:${s.opacity ?? 1}`,
    `line-height:${s.lineHeight ?? 1.35}`,
    s.textTransform && s.textTransform !== 'none' ? `text-transform:${s.textTransform}` : '',
    `box-sizing:border-box`,
    `overflow:hidden`,
  ]
    .filter(Boolean)
    .join(';');

  if (el.type === 'divider') {
    const color = escapeHtml(s.borderColor || s.backgroundColor || '#cbd5e1');
    const thickness = Math.max(1, s.borderWidth || 1);
    return `<div style="${baseStyle};display:flex;align-items:center;"><div style="width:100%;height:${thickness}px;background:${color};"></div></div>`;
  }

  if (el.type === 'box') {
    const resolved = el.content ? escapeHtml(resolveTemplateVariables(el.content, ctx)) : '';
    return `<div style="${baseStyle}">${resolved}</div>`;
  }

  if (el.type === 'institution_logo') {
    const logoUri = ctx.institution.logoUrl;
    if (isSafeMediaUri(logoUri)) {
      return `<div style="${baseStyle};display:flex;align-items:center;justify-content:center;"><img src="${escapeHtml(logoUri!)}" alt="${escapeHtml(ctx.institution.name)}" style="max-width:100%;max-height:100%;object-fit:contain;" /></div>`;
    }
    const initials = escapeHtml(getInstitutionCrestInitials(ctx.institution.name));
    return `<div style="${baseStyle};display:flex;align-items:center;justify-content:center;background:${escapeHtml(s.backgroundColor && s.backgroundColor !== 'transparent' ? s.backgroundColor : accentColor)};color:#ffffff;font-weight:800;font-size:${Math.max(12, Math.round(Math.min(el.width, el.height) * 0.34))}px;border-radius:${s.borderRadius ?? 8}px;">${initials}</div>`;
  }

  if (el.type === 'student_photo') {
    const photoUri = ctx.student?.photoUrl || ctx.student?.avatar;
    if (isSafeMediaUri(photoUri)) {
      return `<div style="${baseStyle};display:flex;align-items:center;justify-content:center;"><img src="${escapeHtml(photoUri!)}" alt="${escapeHtml(ctx.student?.fullName || 'Student')}" style="width:100%;height:100%;object-fit:cover;border-radius:${Math.max(0, (s.borderRadius ?? 6) - 1)}px;" /></div>`;
    }
    const initials = escapeHtml(
      (ctx.student?.fullName || 'ST')
        .split(/\s+/)
        .map(p => p[0] || '')
        .join('')
        .slice(0, 2)
        .toUpperCase()
    );
    return `<div style="${baseStyle};display:flex;align-items:center;justify-content:center;background:#e2e8f0;color:#334155;font-weight:700;font-size:${Math.max(14, Math.round(Math.min(el.width, el.height) * 0.32))}px;">${initials}</div>`;
  }

  if (el.type === 'qr_code') {
    const payload = resolveTemplateVariables(
      el.content || '{{institution.code}}|{{student.rollNumber}}|{{fee.invoiceNo}}',
      ctx
    );
    const qrSize = Math.max(36, Math.min(el.width, el.height) - (s.padding || 0) * 2);
    const svg = generateVerificationQrSvg(payload, qrSize, s.color || '#0f172a');
    return `<div style="${baseStyle};display:flex;align-items:center;justify-content:center;">${svg}</div>`;
  }

  if (el.type === 'signature_block') {
    const label = escapeHtml(resolveTemplateVariables(el.content || 'Authorized Signatory', ctx));
    const sub = escapeHtml(resolveTemplateVariables(el.subtitle || '', ctx));
    return `<div style="${baseStyle};display:flex;flex-direction:column;justify-content:flex-end;align-items:center;">
      <div style="width:92%;border-top:1px solid ${escapeHtml(s.borderColor || '#64748b')};margin-bottom:4px;"></div>
      <div style="font-weight:700;font-size:${s.fontSize || 10}px;color:${escapeHtml(s.color || '#0f172a')};text-align:center;">${label}</div>
      ${sub ? `<div style="font-size:${Math.max(8, (s.fontSize || 10) - 2)}px;color:#64748b;text-align:center;">${sub}</div>` : ''}
    </div>`;
  }

  if (el.type === 'data_table') {
    const variant = el.tableVariant || 'fee_breakdown';
    const fontSize = s.fontSize || 10;
    if (variant === 'fee_breakdown') {
      const rows = getResolvedFeeRows(ctx);
      const dict = buildVariableDictionary(ctx);
      const rowsHtml = rows
        .map(
          (r, idx) =>
            `<tr style="background:${idx % 2 === 1 ? '#f8fafc' : '#ffffff'};"><td style="padding:5px 8px;border:1px solid #e2e8f0;">${escapeHtml(r.label)}</td><td style="padding:5px 8px;border:1px solid #e2e8f0;text-align:right;font-family:ui-monospace,monospace;font-weight:600;">${escapeHtml(r.amount)}</td></tr>`
        )
        .join('');
      return `<div style="${baseStyle};overflow:hidden;">
        <table style="width:100%;border-collapse:collapse;font-size:${fontSize}px;">
          <thead>
            <tr style="background:${escapeHtml(accentColor)};color:#ffffff;">
              <th style="padding:5px 8px;text-align:left;font-weight:700;">Fee Head</th>
              <th style="padding:5px 8px;text-align:right;font-weight:700;">Amount</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>
            <tr style="background:#0f172a;color:#ffffff;font-weight:700;">
              <td style="padding:6px 8px;">Total Payable (${escapeHtml(dict['fee.status'])})</td>
              <td style="padding:6px 8px;text-align:right;font-family:ui-monospace,monospace;">${escapeHtml(dict['fee.totalAmount'])}</td>
            </tr>
          </tfoot>
        </table>
      </div>`;
    }

    if (variant === 'exam_schedule') {
      const rows = getResolvedScheduleRows(ctx);
      const rowsHtml = rows
        .map(
          (r, idx) =>
            `<tr style="background:${idx % 2 === 1 ? '#f8fafc' : '#ffffff'};"><td style="padding:5px 7px;border:1px solid #e2e8f0;font-weight:600;">${escapeHtml(r.subject)}</td><td style="padding:5px 7px;border:1px solid #e2e8f0;text-align:center;">${escapeHtml(r.date)}</td><td style="padding:5px 7px;border:1px solid #e2e8f0;text-align:center;">${escapeHtml(r.time)}</td><td style="padding:5px 7px;border:1px solid #e2e8f0;text-align:center;">${escapeHtml(r.room)}</td></tr>`
        )
        .join('');
      return `<div style="${baseStyle};overflow:hidden;">
        <table style="width:100%;border-collapse:collapse;font-size:${fontSize}px;">
          <thead>
            <tr style="background:${escapeHtml(accentColor)};color:#ffffff;">
              <th style="padding:5px 7px;text-align:left;">Subject</th>
              <th style="padding:5px 7px;text-align:center;">Date</th>
              <th style="padding:5px 7px;text-align:center;">Time</th>
              <th style="padding:5px 7px;text-align:center;">Venue</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>`;
    }

    // Default: exam_marks
    const summary = getResolvedExamRows(ctx);
    const rowsHtml = summary.rows
      .slice(0, 12)
      .map(
        (row, idx) =>
          `<tr style="background:${idx % 2 === 1 ? '#f8fafc' : '#ffffff'};">
            <td style="padding:5px 8px;border:1px solid #e2e8f0;font-weight:600;">${escapeHtml(row.subject)}</td>
            <td style="padding:5px 8px;border:1px solid #e2e8f0;text-align:center;font-family:ui-monospace,monospace;">${row.maxMarks !== null ? row.maxMarks : '—'}</td>
            <td style="padding:5px 8px;border:1px solid #e2e8f0;text-align:center;font-family:ui-monospace,monospace;font-weight:700;">${row.hasResult && row.marksObtained !== null ? row.marksObtained : '—'}</td>
            <td style="padding:5px 8px;border:1px solid #e2e8f0;text-align:center;font-family:ui-monospace,monospace;">${row.hasResult && row.percentage !== null ? `${row.percentage}%` : '—'}</td>
            <td style="padding:5px 8px;border:1px solid #e2e8f0;text-align:center;font-weight:700;color:${escapeHtml(accentColor)};">${escapeHtml(row.grade)}</td>
            <td style="padding:5px 8px;border:1px solid #e2e8f0;text-align:center;font-weight:600;color:${row.hasResult ? (row.isPass ? '#059669' : '#dc2626') : '#b45309'};">${escapeHtml(row.hasResult ? row.resultLabel : 'Pending')}</td>
          </tr>`
      )
      .join('');
    return `<div style="${baseStyle};overflow:hidden;">
      <table style="width:100%;border-collapse:collapse;font-size:${fontSize}px;">
        <thead>
          <tr style="background:${escapeHtml(accentColor)};color:#ffffff;">
            <th style="padding:6px 8px;text-align:left;">Subject</th>
            <th style="padding:6px 8px;text-align:center;">Max</th>
            <th style="padding:6px 8px;text-align:center;">Obtained</th>
            <th style="padding:6px 8px;text-align:center;">%</th>
            <th style="padding:6px 8px;text-align:center;">Grade</th>
            <th style="padding:6px 8px;text-align:center;">Status</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr style="background:#0f172a;color:#ffffff;font-weight:700;">
            <td style="padding:6px 8px;">Grand Aggregate</td>
            <td style="padding:6px 8px;text-align:center;font-family:ui-monospace,monospace;">${summary.hasAnyResult ? summary.totalMax : '—'}</td>
            <td style="padding:6px 8px;text-align:center;font-family:ui-monospace,monospace;">${summary.hasAnyResult ? summary.totalObtained : '—'}</td>
            <td style="padding:6px 8px;text-align:center;font-family:ui-monospace,monospace;">${summary.hasAnyResult && summary.overallPercentage !== null ? `${summary.overallPercentage}%` : '—'}</td>
            <td style="padding:6px 8px;text-align:center;">${escapeHtml(summary.overallGrade)}</td>
            <td style="padding:6px 8px;text-align:center;">${escapeHtml(summary.hasAnyResult ? summary.overallStatusLabel : 'Pending')}</td>
          </tr>
        </tfoot>
      </table>
    </div>`;
  }

  // Heading, paragraph, data_tag
  const resolvedText = escapeHtml(resolveTemplateVariables(el.content || '', ctx)).replace(/\n/g, '<br/>');
  return `<div style="${baseStyle};white-space:pre-wrap;word-break:break-word;">${resolvedText}</div>`;
}

function renderSinglePageBody(
  template: DocumentTemplate,
  ctx: TemplateRenderDataContext,
  widthPx: number,
  heightPx: number,
  overrideCopyLabel?: string
): string {
  const effectiveCtx = overrideCopyLabel ? { ...ctx, copyLabel: overrideCopyLabel } : ctx;
  const sortedElements = [...template.elements].sort((a, b) => (a.zIndex || 1) - (b.zIndex || 1));
  const elementsHtml = sortedElements
    .map(el => renderElementHtml(el, effectiveCtx, template.pageSettings.accentColor || '#4f46e5'))
    .join('');

  const wmText = template.pageSettings.watermarkText?.trim();
  const wmOpacity = template.pageSettings.watermarkOpacity ?? 0.06;
  const watermarkHtml = wmText
    ? `<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:0;overflow:hidden;"><div style="transform:rotate(-32deg);font-size:${Math.max(24, Math.round(widthPx * 0.08))}px;font-weight:800;letter-spacing:0.18em;text-transform:uppercase;color:#0f172a;opacity:${wmOpacity};white-space:nowrap;">${escapeHtml(resolveTemplateVariables(wmText, effectiveCtx))}</div></div>`
    : '';

  return `<div style="position:relative;width:${widthPx}px;height:${heightPx}px;background:${escapeHtml(template.pageSettings.backgroundColor || '#ffffff')};overflow:hidden;box-sizing:border-box;">
    ${watermarkHtml}
    ${elementsHtml}
  </div>`;
}

/**
 * Generates a complete, standalone, XSS-safe HTML document ready for clean @media print / PDF output.
 * Supports 3-copy side-by-side bank/school/student layout for Fee Challans when enabled.
 */
export function renderTemplateToPrintHtml(
  template: DocumentTemplate,
  ctx: TemplateRenderDataContext
): string {
  const spec = PAPER_PRESETS[template.pageSettings.paperPreset] || PAPER_PRESETS.a4_portrait;
  const title = escapeHtml(`${template.name} — ${ctx.institution.name}`);
  const isThreeCopy = Boolean(
    template.pageSettings.threeCopyMode && template.category === 'fee_challan'
  );

  let bodyContent = '';
  let pageSize = spec.cssPageSize;

  if (isThreeCopy) {
    pageSize = 'A4 landscape';
    const labels = template.pageSettings.copyLabels || [
      'BANK COPY',
      'SCHOOL / OFFICE COPY',
      'STUDENT / GUARDIAN COPY',
    ];
    const slipWidth = 360;
    const scale = slipWidth / spec.widthPx;
    const scaledHeight = Math.round(spec.heightPx * scale);

    const panels = labels
      .map((label, idx) => {
        const inner = renderSinglePageBody(template, ctx, spec.widthPx, spec.heightPx, label);
        const borderRight = idx < 2 ? 'border-right:1.5px dashed #94a3b8;' : '';
        return `<div style="flex:1;padding:8px 10px;${borderRight}box-sizing:border-box;display:flex;flex-direction:column;align-items:center;">
          <div style="width:100%;text-align:center;font-size:9px;font-weight:800;letter-spacing:0.14em;color:#ffffff;background:${escapeHtml(template.pageSettings.accentColor || '#0f172a')};padding:4px 6px;border-radius:4px;margin-bottom:6px;">${escapeHtml(label)}</div>
          <div style="width:${slipWidth}px;height:${scaledHeight}px;overflow:hidden;position:relative;">
            <div style="transform:scale(${scale.toFixed(4)});transform-origin:top left;width:${spec.widthPx}px;height:${spec.heightPx}px;">
              ${inner}
            </div>
          </div>
        </div>`;
      })
      .join('');

    bodyContent = `<div style="display:flex;width:1123px;min-height:760px;background:#ffffff;box-sizing:border-box;">${panels}</div>`;
  } else {
    bodyContent = renderSinglePageBody(template, ctx, spec.widthPx, spec.heightPx);
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${title}</title>
  <style>
    @page { size: ${pageSize}; margin: 0; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    html, body { margin: 0; padding: 0; background: #ffffff; color: #0f172a; font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    .sheet-wrapper { display: flex; justify-content: center; align-items: flex-start; min-height: 100vh; }
    @media print {
      .sheet-wrapper { display: block; min-height: auto; }
    }
  </style>
</head>
<body>
  <div class="sheet-wrapper">${bodyContent}</div>
</body>
</html>`;
}

/**
 * Triggers clean @media print / Save-as-PDF via an isolated hidden iframe.
 * Never calls window.open or window.alert so it works safely inside sandboxed iframes.
 */
export function printCustomDocumentTemplate(
  template: DocumentTemplate,
  ctx: TemplateRenderDataContext
): void {
  if (typeof document === 'undefined') return;
  const html = renderTemplateToPrintHtml(template, ctx);

  const existingFrame = document.getElementById('__grafino_custom_template_print_frame__');
  if (existingFrame) {
    existingFrame.remove();
  }

  const iframe = document.createElement('iframe');
  iframe.id = '__grafino_custom_template_print_frame__';
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 800);
  };

  iframe.onload = () => {
    try {
      const win = iframe.contentWindow;
      if (!win) {
        cleanup();
        return;
      }
      win.onafterprint = cleanup;
      win.focus();
      setTimeout(() => {
        try {
          win.print();
        } catch {
          window.print();
        } finally {
          cleanup();
        }
      }, 220);
    } catch {
      cleanup();
    }
  };

  iframe.srcdoc = html;
}

function parseHexToRgb(hex: string | undefined, fallback: [number, number, number] = [15, 23, 42]): [number, number, number] {
  if (!hex || typeof hex !== 'string') return fallback;
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return fallback;
}

function computeQrMatrix(payload: string): boolean[][] {
  const safePayload = String(payload || 'GRAFINO-VERIFIED');
  const grid = 21;
  let hash = 2166136261;
  for (let i = 0; i < safePayload.length; i++) {
    hash ^= safePayload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const isFinder = (r: number, c: number) => {
    const inBox = (br: number, bc: number) => r >= br && r < br + 7 && c >= bc && c < bc + 7;
    return inBox(0, 0) || inBox(0, grid - 7) || inBox(grid - 7, 0);
  };
  const isFinderFill = (r: number, c: number) => {
    const check = (br: number, bc: number) => {
      const lr = r - br;
      const lc = c - bc;
      if (lr < 0 || lr >= 7 || lc < 0 || lc >= 7) return false;
      if (lr === 0 || lr === 6 || lc === 0 || lc === 6) return true;
      return lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4;
    };
    return check(0, 0) || check(0, grid - 7) || check(grid - 7, 0);
  };

  let seed = hash >>> 0;
  const matrix: boolean[][] = [];
  for (let r = 0; r < grid; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < grid; c++) {
      let filled = false;
      if (isFinder(r, c)) {
        filled = isFinderFill(r, c);
      } else if (r === 6 || c === 6) {
        filled = (r + c) % 2 === 0;
      } else {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        filled = ((seed >>> 24) & 1) === 1;
      }
      row.push(filled);
    }
    matrix.push(row);
  }
  return matrix;
}

function mapJsPdfFont(fontFamily?: TemplateElement['style']['fontFamily']): 'helvetica' | 'times' | 'courier' {
  if (fontFamily === 'serif') return 'times';
  if (fontFamily === 'mono') return 'courier';
  return 'helvetica';
}

function mapJsPdfWeight(weight?: TemplateElement['style']['fontWeight']): 'normal' | 'bold' {
  if (weight === 'semibold' || weight === 'bold' || weight === 'extrabold') return 'bold';
  return 'normal';
}

function drawTemplateCopyToJsPdf(
  doc: jsPDF,
  template: DocumentTemplate,
  ctx: TemplateRenderDataContext,
  offsetX: number,
  offsetY: number,
  scale: number
) {
  const spec = PAPER_PRESETS[template.pageSettings.paperPreset] || PAPER_PRESETS.a4_portrait;
  const accentRgb = parseHexToRgb(template.pageSettings.accentColor, [79, 70, 229]);
  const bgRgb = parseHexToRgb(template.pageSettings.backgroundColor, [255, 255, 255]);

  // Paper background
  doc.setFillColor(bgRgb[0], bgRgb[1], bgRgb[2]);
  doc.rect(offsetX, offsetY, spec.widthPx * scale, spec.heightPx * scale, 'F');

  // Subtle watermark
  const wmText = template.pageSettings.watermarkText?.trim();
  if (wmText) {
    const resolvedWm = resolveTemplateVariables(wmText, ctx).toUpperCase();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(Math.max(18, Math.round(spec.widthPx * 0.06 * scale)));
    doc.setTextColor(226, 232, 240);
    doc.text(
      resolvedWm,
      offsetX + (spec.widthPx * scale) / 2,
      offsetY + (spec.heightPx * scale) / 2,
      { align: 'center', angle: 32 }
    );
  }

  const sorted = [...template.elements].sort((a, b) => (a.zIndex || 1) - (b.zIndex || 1));

  for (const el of sorted) {
    const s = el.style || {};
    const x = offsetX + el.x * scale;
    const y = offsetY + el.y * scale;
    const w = el.width * scale;
    const h = el.height * scale;
    const radius = Math.min((s.borderRadius || 0) * scale, w / 2, h / 2);
    const pad = (s.padding || 0) * scale;
    const hasBg = Boolean(s.backgroundColor && s.backgroundColor !== 'transparent');
    const hasBorder = Boolean(s.borderWidth && s.borderWidth > 0);

    // Draw background / border container (skip for divider and signature_block)
    if (el.type !== 'divider' && el.type !== 'signature_block' && (hasBg || hasBorder)) {
      if (hasBg) {
        const bg = parseHexToRgb(s.backgroundColor, [255, 255, 255]);
        doc.setFillColor(bg[0], bg[1], bg[2]);
      }
      if (hasBorder) {
        const bc = parseHexToRgb(s.borderColor, [203, 213, 225]);
        doc.setDrawColor(bc[0], bc[1], bc[2]);
        doc.setLineWidth(Math.max(0.4, (s.borderWidth || 1) * scale));
      }
      const mode = hasBg && hasBorder ? 'FD' : hasBg ? 'F' : 'S';
      if (radius > 0.5) {
        doc.roundedRect(x, y, w, h, radius, radius, mode);
      } else {
        doc.rect(x, y, w, h, mode);
      }
    }

    if (el.type === 'divider') {
      const lc = parseHexToRgb(s.borderColor || s.backgroundColor, [203, 213, 225]);
      doc.setDrawColor(lc[0], lc[1], lc[2]);
      doc.setLineWidth(Math.max(0.5, (s.borderWidth || 1) * scale));
      doc.line(x, y + h / 2, x + w, y + h / 2);
      continue;
    }

    if (el.type === 'institution_logo') {
      const logoUri = ctx.institution.logoUrl;
      let drewImg = false;
      if (logoUri && /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(logoUri)) {
        try {
          const fmt = /image\/(jpeg|jpg)/i.test(logoUri) ? 'JPEG' : 'PNG';
          doc.addImage(logoUri, fmt, x + pad, y + pad, Math.max(4, w - pad * 2), Math.max(4, h - pad * 2));
          drewImg = true;
        } catch {
          drewImg = false;
        }
      }
      if (!drewImg) {
        const fillRgb = hasBg ? parseHexToRgb(s.backgroundColor, accentRgb) : accentRgb;
        doc.setFillColor(fillRgb[0], fillRgb[1], fillRgb[2]);
        if (radius > 0.5) {
          doc.roundedRect(x, y, w, h, radius, radius, 'F');
        } else {
          doc.rect(x, y, w, h, 'F');
        }
        const initials = getInstitutionCrestInitials(ctx.institution.name);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(Math.max(7, Math.min(w, h) * 0.36));
        doc.setTextColor(255, 255, 255);
        doc.text(initials, x + w / 2, y + h / 2 + Math.min(w, h) * 0.12, { align: 'center' });
      }
      continue;
    }

    if (el.type === 'student_photo') {
      const photoUri = ctx.student?.photoUrl || ctx.student?.avatar;
      let drewPhoto = false;
      if (photoUri && /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(photoUri)) {
        try {
          const fmt = /image\/(jpeg|jpg)/i.test(photoUri) ? 'JPEG' : 'PNG';
          doc.addImage(photoUri, fmt, x + 1, y + 1, Math.max(4, w - 2), Math.max(4, h - 2));
          drewPhoto = true;
        } catch {
          drewPhoto = false;
        }
      }
      if (!drewPhoto) {
        doc.setFillColor(226, 232, 240);
        doc.rect(x + 0.5, y + 0.5, Math.max(2, w - 1), Math.max(2, h - 1), 'F');
        const initials = (ctx.student?.fullName || 'ST')
          .split(/\s+/)
          .map(p => p[0] || '')
          .join('')
          .slice(0, 2)
          .toUpperCase();
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(Math.max(8, Math.min(w, h) * 0.3));
        doc.setTextColor(51, 65, 85);
        doc.text(initials, x + w / 2, y + h / 2 + Math.min(w, h) * 0.1, { align: 'center' });
      }
      continue;
    }

    if (el.type === 'qr_code') {
      const payload = resolveTemplateVariables(
        el.content || '{{institution.code}}|{{student.rollNumber}}|{{fee.invoiceNo}}',
        ctx
      );
      const matrix = computeQrMatrix(payload);
      const qrBox = Math.max(12, Math.min(w, h) - pad * 2);
      const qx = x + (w - qrBox) / 2;
      const qy = y + (h - qrBox) / 2;
      const cell = qrBox / matrix.length;
      const fg = parseHexToRgb(s.color, [15, 23, 42]);
      doc.setFillColor(255, 255, 255);
      doc.rect(qx, qy, qrBox, qrBox, 'F');
      doc.setFillColor(fg[0], fg[1], fg[2]);
      for (let r = 0; r < matrix.length; r++) {
        for (let c = 0; c < matrix[r].length; c++) {
          if (matrix[r][c]) {
            doc.rect(qx + c * cell, qy + r * cell, cell + 0.08, cell + 0.08, 'F');
          }
        }
      }
      continue;
    }

    if (el.type === 'signature_block') {
      const label = resolveTemplateVariables(el.content || 'Authorized Signatory', ctx);
      const sub = resolveTemplateVariables(el.subtitle || '', ctx);
      const lc = parseHexToRgb(s.borderColor, [100, 116, 139]);
      const tc = parseHexToRgb(s.color, [15, 23, 42]);
      const lineY = y + h - (sub ? 22 * scale : 14 * scale);
      doc.setDrawColor(lc[0], lc[1], lc[2]);
      doc.setLineWidth(Math.max(0.5, 0.9 * scale));
      doc.line(x + w * 0.04, lineY, x + w * 0.96, lineY);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(Math.max(6, (s.fontSize || 10) * scale * 0.92));
      doc.setTextColor(tc[0], tc[1], tc[2]);
      doc.text(label, x + w / 2, lineY + 10 * scale, { align: 'center', maxWidth: w });

      if (sub) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(Math.max(5.5, ((s.fontSize || 10) - 2) * scale * 0.92));
        doc.setTextColor(100, 116, 139);
        doc.text(sub, x + w / 2, lineY + 19 * scale, { align: 'center', maxWidth: w });
      }
      continue;
    }

    if (el.type === 'data_table') {
      const variant = el.tableVariant || 'fee_breakdown';
      const fs = Math.max(6, (s.fontSize || 10) * scale * 0.88);
      const rowH = Math.max(13, 21 * scale);
      let curY = y;

      if (variant === 'fee_breakdown') {
        const rows = getResolvedFeeRows(ctx);
        const dict = buildVariableDictionary(ctx);

        // Header
        doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
        doc.rect(x, curY, w, rowH, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(fs);
        doc.setTextColor(255, 255, 255);
        doc.text('Fee Head', x + 6 * scale, curY + rowH * 0.65);
        doc.text('Amount', x + w - 6 * scale, curY + rowH * 0.65, { align: 'right' });
        curY += rowH;

        rows.forEach((r, idx) => {
          if (curY + rowH * 2 > y + h + 20) return;
          if (idx % 2 === 1) {
            doc.setFillColor(248, 250, 252);
            doc.rect(x, curY, w, rowH, 'F');
          }
          doc.setDrawColor(226, 232, 240);
          doc.setLineWidth(0.4);
          doc.rect(x, curY, w, rowH, 'S');
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(fs);
          doc.setTextColor(15, 23, 42);
          doc.text(r.label, x + 6 * scale, curY + rowH * 0.65, { maxWidth: w * 0.68 });
          doc.setFont('courier', 'bold');
          doc.text(r.amount, x + w - 6 * scale, curY + rowH * 0.65, { align: 'right' });
          curY += rowH;
        });

        // Total footer
        doc.setFillColor(15, 23, 42);
        doc.rect(x, curY, w, rowH + 2 * scale, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(fs);
        doc.setTextColor(255, 255, 255);
        doc.text(`Total Payable (${dict['fee.status']})`, x + 6 * scale, curY + (rowH + 2 * scale) * 0.65);
        doc.setFont('courier', 'bold');
        doc.text(dict['fee.totalAmount'], x + w - 6 * scale, curY + (rowH + 2 * scale) * 0.65, { align: 'right' });
      } else if (variant === 'exam_schedule') {
        const rows = getResolvedScheduleRows(ctx);
        const col1 = x + 6 * scale;
        const col2 = x + w * 0.48;
        const col3 = x + w * 0.68;
        const col4 = x + w * 0.88;

        doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
        doc.rect(x, curY, w, rowH, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(fs);
        doc.setTextColor(255, 255, 255);
        doc.text('Subject', col1, curY + rowH * 0.65);
        doc.text('Date', col2, curY + rowH * 0.65, { align: 'center' });
        doc.text('Time', col3, curY + rowH * 0.65, { align: 'center' });
        doc.text('Venue', col4, curY + rowH * 0.65, { align: 'center' });
        curY += rowH;

        rows.forEach((r, idx) => {
          if (curY + rowH > y + h + 12) return;
          if (idx % 2 === 1) {
            doc.setFillColor(248, 250, 252);
            doc.rect(x, curY, w, rowH, 'F');
          }
          doc.setDrawColor(226, 232, 240);
          doc.setLineWidth(0.4);
          doc.rect(x, curY, w, rowH, 'S');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(fs);
          doc.setTextColor(15, 23, 42);
          doc.text(r.subject, col1, curY + rowH * 0.65, { maxWidth: w * 0.36 });
          doc.setFont('helvetica', 'normal');
          doc.text(r.date, col2, curY + rowH * 0.65, { align: 'center' });
          doc.text(r.time, col3, curY + rowH * 0.65, { align: 'center' });
          doc.text(r.room, col4, curY + rowH * 0.65, { align: 'center' });
          curY += rowH;
        });
      } else {
        // exam_marks
        const summary = getResolvedExamRows(ctx);
        const colSubj = x + 6 * scale;
        const colMax = x + w * 0.45;
        const colObt = x + w * 0.58;
        const colPct = x + w * 0.7;
        const colGrd = x + w * 0.8;
        const colSt = x + w * 0.92;

        doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
        doc.rect(x, curY, w, rowH, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(fs);
        doc.setTextColor(255, 255, 255);
        doc.text('Subject', colSubj, curY + rowH * 0.65);
        doc.text('Max', colMax, curY + rowH * 0.65, { align: 'center' });
        doc.text('Obt.', colObt, curY + rowH * 0.65, { align: 'center' });
        doc.text('%', colPct, curY + rowH * 0.65, { align: 'center' });
        doc.text('Grade', colGrd, curY + rowH * 0.65, { align: 'center' });
        doc.text('Status', colSt, curY + rowH * 0.65, { align: 'center' });
        curY += rowH;

        summary.rows.slice(0, 12).forEach((row, idx) => {
          if (curY + rowH * 2 > y + h + 20) return;
          if (idx % 2 === 1) {
            doc.setFillColor(248, 250, 252);
            doc.rect(x, curY, w, rowH, 'F');
          }
          doc.setDrawColor(226, 232, 240);
          doc.setLineWidth(0.4);
          doc.rect(x, curY, w, rowH, 'S');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(fs);
          doc.setTextColor(15, 23, 42);
          doc.text(row.subject, colSubj, curY + rowH * 0.65, { maxWidth: w * 0.36 });
          doc.setFont('courier', 'normal');
          doc.text(row.maxMarks !== null ? String(row.maxMarks) : '-', colMax, curY + rowH * 0.65, { align: 'center' });
          doc.setFont('courier', 'bold');
          doc.text(row.hasResult && row.marksObtained !== null ? String(row.marksObtained) : '-', colObt, curY + rowH * 0.65, { align: 'center' });
          doc.setFont('courier', 'normal');
          doc.text(row.hasResult && row.percentage !== null ? `${row.percentage}%` : '-', colPct, curY + rowH * 0.65, { align: 'center' });
          doc.setFont('helvetica', 'bold');
          doc.setTextColor(accentRgb[0], accentRgb[1], accentRgb[2]);
          doc.text(row.grade, colGrd, curY + rowH * 0.65, { align: 'center' });
          if (row.hasResult) {
            doc.setTextColor(row.isPass ? 5 : 220, row.isPass ? 150 : 38, row.isPass ? 105 : 38);
            doc.text(row.resultLabel, colSt, curY + rowH * 0.65, { align: 'center' });
          } else {
            doc.setTextColor(180, 83, 9);
            doc.text('Pending', colSt, curY + rowH * 0.65, { align: 'center' });
          }
          curY += rowH;
        });

        // Grand aggregate row
        doc.setFillColor(15, 23, 42);
        doc.rect(x, curY, w, rowH + 2 * scale, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(fs);
        doc.setTextColor(255, 255, 255);
        doc.text('Grand Aggregate', colSubj, curY + (rowH + 2 * scale) * 0.65);
        doc.setFont('courier', 'bold');
        doc.text(summary.hasAnyResult ? String(summary.totalMax) : '-', colMax, curY + (rowH + 2 * scale) * 0.65, { align: 'center' });
        doc.text(summary.hasAnyResult ? String(summary.totalObtained) : '-', colObt, curY + (rowH + 2 * scale) * 0.65, { align: 'center' });
        doc.text(
          summary.hasAnyResult && summary.overallPercentage !== null ? `${summary.overallPercentage}%` : '-',
          colPct,
          curY + (rowH + 2 * scale) * 0.65,
          { align: 'center' }
        );
        doc.setFont('helvetica', 'bold');
        doc.text(summary.overallGrade, colGrd, curY + (rowH + 2 * scale) * 0.65, { align: 'center' });
        doc.text(
          summary.hasAnyResult ? summary.overallStatusLabel : 'Pending',
          colSt,
          curY + (rowH + 2 * scale) * 0.65,
          { align: 'center' }
        );
      }
      continue;
    }

    // Text elements: heading, paragraph, data_tag, or box with content
    const rawResolved = resolveTemplateVariables(el.content || '', ctx);
    if (!rawResolved.trim()) continue;
    const finalText =
      s.textTransform === 'uppercase'
        ? rawResolved.toUpperCase()
        : s.textTransform === 'capitalize'
          ? rawResolved.replace(/\b\w/g, ch => ch.toUpperCase())
          : rawResolved;

    const fontSizePt = Math.max(5.5, (s.fontSize || 12) * scale * 0.85);
    const tc = parseHexToRgb(s.color, [15, 23, 42]);
    doc.setFont(mapJsPdfFont(s.fontFamily), mapJsPdfWeight(s.fontWeight));
    doc.setFontSize(fontSizePt);
    doc.setTextColor(tc[0], tc[1], tc[2]);

    const innerW = Math.max(10, w - pad * 2);
    const align = s.textAlign || 'left';
    const textX = align === 'center' ? x + w / 2 : align === 'right' ? x + w - pad : x + pad;
    const lineHeight = fontSizePt * (s.lineHeight || 1.35);

    const paragraphs = finalText.split('\n');
    let lineY = y + pad + fontSizePt * 0.92;
    for (const para of paragraphs) {
      const wrapped = doc.splitTextToSize(para, innerW) as string[];
      for (const line of wrapped) {
        if (lineY > y + h + fontSizePt * 0.5) break;
        doc.text(line, textX, lineY, { align });
        lineY += lineHeight;
      }
    }
  }
}

/**
 * Generates and directly downloads a vector PDF file (.pdf) from any custom DocumentTemplate
 * using jsPDF (works reliably inside sandboxed iframes, Netlify, desktop, and mobile browsers).
 */
export function downloadCustomTemplatePdf(
  template: DocumentTemplate,
  ctx: TemplateRenderDataContext,
  filenameBase?: string
): void {
  const spec = PAPER_PRESETS[template.pageSettings.paperPreset] || PAPER_PRESETS.a4_portrait;
  const isThreeCopy = Boolean(
    template.pageSettings.threeCopyMode && template.category === 'fee_challan'
  );
  const pxToPt = 0.75; // 96px -> 72pt

  let doc: jsPDF;
  if (isThreeCopy) {
    doc = new jsPDF({
      orientation: 'landscape',
      unit: 'pt',
      format: 'a4',
    });
    const pageW = doc.internal.pageSize.getWidth(); // ~841.89pt
    const pageH = doc.internal.pageSize.getHeight(); // ~595.28pt
    const labels = template.pageSettings.copyLabels || [
      'BANK COPY',
      'SCHOOL / OFFICE COPY',
      'STUDENT / GUARDIAN COPY',
    ];
    const accentRgb = parseHexToRgb(template.pageSettings.accentColor, [30, 58, 138]);
    const colW = pageW / 3;
    const innerPad = 12;
    const headerH = 20;
    const availW = colW - innerPad * 2;
    const availH = pageH - innerPad * 2 - headerH - 6;
    const scale = Math.min(availW / spec.widthPx, availH / spec.heightPx);
    const drawW = spec.widthPx * scale;

    labels.forEach((label, idx) => {
      const panelX = idx * colW;
      // Copy banner
      doc.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
      doc.roundedRect(panelX + innerPad, innerPad, colW - innerPad * 2, headerH, 3, 3, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(255, 255, 255);
      doc.text(label, panelX + colW / 2, innerPad + 13, { align: 'center' });

      // Copy sheet centered inside column
      const sheetX = panelX + (colW - drawW) / 2;
      const sheetY = innerPad + headerH + 6;
      drawTemplateCopyToJsPdf(doc, template, { ...ctx, copyLabel: label }, sheetX, sheetY, scale);

      // Dashed perforation divider between copies
      if (idx < 2) {
        doc.setDrawColor(148, 163, 184);
        doc.setLineWidth(0.8);
        doc.setLineDashPattern([4, 3], 0);
        doc.line(panelX + colW, 8, panelX + colW, pageH - 8);
        doc.setLineDashPattern([], 0);
      }
    });
  } else {
    const ptW = spec.widthPx * pxToPt;
    const ptH = spec.heightPx * pxToPt;
    doc = new jsPDF({
      orientation: ptW > ptH ? 'landscape' : 'portrait',
      unit: 'pt',
      format: [ptW, ptH],
    });
    drawTemplateCopyToJsPdf(doc, template, ctx, 0, 0, pxToPt);
  }

  const safeBase = (
    filenameBase ||
    `${template.name}_${ctx.student?.rollId || ctx.institution.code || 'Document'}`
  )
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');

  doc.save(`${safeBase || 'Custom_Document'}.pdf`);
}

/**
 * Exports any custom DocumentTemplate directly as a crisp 2x PNG image via offscreen canvas.
 */
export function downloadCustomTemplateImage(
  template: DocumentTemplate,
  ctx: TemplateRenderDataContext,
  filenameBase?: string
): void {
  if (typeof document === 'undefined') return;
  const html = renderTemplateToPrintHtml(template, ctx);
  const spec = PAPER_PRESETS[template.pageSettings.paperPreset] || PAPER_PRESETS.a4_portrait;
  const isThreeCopy = Boolean(
    template.pageSettings.threeCopyMode && template.category === 'fee_challan'
  );
  const width = isThreeCopy ? 1123 : spec.widthPx;
  const height = isThreeCopy ? 760 : spec.heightPx;

  const safeBase = (
    filenameBase ||
    `${template.name}_${ctx.student?.rollId || ctx.institution.code || 'Document'}`
  )
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');

  // Render clean SVG foreignObject to 2x PNG canvas (falls back cleanly to PDF download if tainted)
  const bodyMatch = html.match(/<div class="sheet-wrapper">([\s\S]*?)<\/div>\s*<\/body>/i);
  const innerMarkup = bodyMatch ? bodyMatch[1] : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="margin:0;padding:0;background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">${innerMarkup}</div></foreignObject></svg>`;

  const img = new Image();
  img.onload = () => {
    try {
      const canvas = document.createElement('canvas');
      const scale = 2;
      canvas.width = width * scale;
      canvas.height = height * scale;
      const c2d = canvas.getContext('2d');
      if (!c2d) return;
      c2d.scale(scale, scale);
      c2d.fillStyle = '#ffffff';
      c2d.fillRect(0, 0, width, height);
      c2d.drawImage(img, 0, 0, width, height);
      const uri = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = uri;
      a.download = `${safeBase || 'Custom_Document'}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      downloadCustomTemplatePdf(template, ctx, safeBase);
    }
  };
  img.onerror = () => {
    downloadCustomTemplatePdf(template, ctx, safeBase);
  };
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Pre-built starter templates for all 5 document categories so every campus immediately
 * has publication-grade templates ready to customize or print.
 */
export function createStarterTemplates(institutionId: string): DocumentTemplate[] {
  const now = new Date().toISOString();
  const scopeId = institutionId || 'default-inst';

  return [
    // 1. Fee Challan / Receipt (3-Copy Bank/School/Student)
    {
      id: `tpl-starter-fee-${scopeId}`,
      institutionId: scopeId,
      name: 'Standard 3-Copy Fee Challan',
      category: 'fee_challan',
      description: 'Official 3-copy bank/school/student fee challan with itemized dues table & QR verification',
      isDefault: true,
      pageSettings: {
        paperPreset: 'a5',
        marginPx: 20,
        backgroundColor: '#ffffff',
        accentColor: '#1e3a8a',
        watermarkText: 'FEE CHALLAN',
        watermarkOpacity: 0.04,
        threeCopyMode: true,
        copyLabels: ['BANK COPY', 'SCHOOL COPY', 'STUDENT COPY'],
      },
      elements: [
        {
          id: 'fc-band',
          type: 'box',
          label: 'Top Header Band',
          x: 0,
          y: 0,
          width: 559,
          height: 10,
          zIndex: 1,
          style: { backgroundColor: '#1e3a8a' },
        },
        {
          id: 'fc-logo',
          type: 'institution_logo',
          label: 'Institution Logo',
          x: 24,
          y: 26,
          width: 54,
          height: 54,
          zIndex: 2,
          style: { borderRadius: 10, backgroundColor: '#1e3a8a' },
        },
        {
          id: 'fc-inst-name',
          type: 'heading',
          label: 'Institution Name',
          x: 90,
          y: 24,
          width: 310,
          height: 26,
          zIndex: 3,
          content: '{{institution.name}}',
          style: { fontSize: 16, fontWeight: 'extrabold', color: '#0f172a', textTransform: 'uppercase' },
        },
        {
          id: 'fc-inst-addr',
          type: 'paragraph',
          label: 'Campus Address',
          x: 90,
          y: 50,
          width: 310,
          height: 30,
          zIndex: 3,
          content: '{{institution.address}} • Tel: {{institution.phone}}',
          style: { fontSize: 9.5, color: '#475569' },
        },
        {
          id: 'fc-ref-box',
          type: 'data_tag',
          label: 'Challan Number',
          x: 405,
          y: 26,
          width: 130,
          height: 46,
          zIndex: 3,
          content: 'CHALLAN NO.\n{{fee.invoiceNo}}',
          style: {
            fontFamily: 'mono',
            fontSize: 10,
            fontWeight: 'bold',
            textAlign: 'center',
            color: '#1e3a8a',
            backgroundColor: '#eff6ff',
            borderWidth: 1,
            borderColor: '#bfdbfe',
            borderRadius: 6,
            padding: 6,
          },
        },
        {
          id: 'fc-div-1',
          type: 'divider',
          label: 'Header Divider',
          x: 24,
          y: 92,
          width: 511,
          height: 6,
          zIndex: 2,
          style: { borderColor: '#cbd5e1', borderWidth: 1 },
        },
        {
          id: 'fc-stu-box',
          type: 'data_tag',
          label: 'Student Details',
          x: 24,
          y: 106,
          width: 511,
          height: 76,
          zIndex: 3,
          content:
            'Student: {{student.fullName}}  ({{student.rollNumber}})\nGuardian: {{student.fatherName}}  •  Class: {{student.className}} - {{student.section}}\nBilling Cycle: {{fee.billingMonth}}  •  Due Date: {{fee.dueDate}}  •  Status: {{fee.status}}',
          style: {
            fontSize: 10.5,
            fontWeight: 'medium',
            color: '#0f172a',
            backgroundColor: '#f8fafc',
            borderWidth: 1,
            borderColor: '#e2e8f0',
            borderRadius: 6,
            padding: 10,
            lineHeight: 1.55,
          },
        },
        {
          id: 'fc-table',
          type: 'data_table',
          label: 'Fee Breakdown Table',
          x: 24,
          y: 196,
          width: 511,
          height: 290,
          zIndex: 4,
          tableVariant: 'fee_breakdown',
          style: { fontSize: 10.5 },
        },
        {
          id: 'fc-summary',
          type: 'data_tag',
          label: 'Payment Totals',
          x: 24,
          y: 500,
          width: 345,
          height: 54,
          zIndex: 4,
          content:
            'Total Payable: {{fee.totalAmount}}\nPaid Amount: {{fee.paidAmount}}   |   Balance Due: {{fee.balance}}',
          style: {
            fontFamily: 'mono',
            fontSize: 10.5,
            fontWeight: 'bold',
            color: '#0f172a',
            backgroundColor: '#f1f5f9',
            borderWidth: 1,
            borderColor: '#cbd5e1',
            borderRadius: 6,
            padding: 10,
            lineHeight: 1.5,
          },
        },
        {
          id: 'fc-qr',
          type: 'qr_code',
          label: 'Verification QR',
          x: 458,
          y: 494,
          width: 74,
          height: 74,
          zIndex: 4,
          content: '{{institution.code}}|{{fee.invoiceNo}}|{{student.rollNumber}}|{{fee.totalAmount}}',
          style: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 6, padding: 4, backgroundColor: '#ffffff' },
        },
        {
          id: 'fc-note',
          type: 'paragraph',
          label: 'Payment Instructions',
          x: 24,
          y: 576,
          width: 511,
          height: 44,
          zIndex: 3,
          content:
            'Note: Please pay on or before {{fee.dueDate}} to avoid late payment surcharge. For queries contact Principal Office: {{institution.principalPhone}}.',
          style: { fontSize: 9, color: '#475569' },
        },
        {
          id: 'fc-sig-1',
          type: 'signature_block',
          label: 'Bursary Officer Signature',
          x: 34,
          y: 660,
          width: 190,
          height: 56,
          zIndex: 4,
          content: 'Bursary / Accounts Officer',
          subtitle: '{{institution.name}}',
          style: { fontSize: 10, borderColor: '#64748b' },
        },
        {
          id: 'fc-sig-2',
          type: 'signature_block',
          label: 'Bank Stamp & Cashier',
          x: 335,
          y: 660,
          width: 190,
          height: 56,
          zIndex: 4,
          content: 'Bank Cashier / Stamp',
          subtitle: 'Date: {{document.issueDate}}',
          style: { fontSize: 10, borderColor: '#64748b' },
        },
      ],
      createdAt: now,
      updatedAt: now,
    },

    // 2. Exam Marksheet / Academic Transcript
    {
      id: `tpl-starter-marksheet-${scopeId}`,
      institutionId: scopeId,
      name: 'Official Academic Marksheet',
      category: 'marksheet',
      description: 'A4 portrait exam marksheet with dynamic subject grades, aggregate summary & signatures',
      isDefault: true,
      pageSettings: {
        paperPreset: 'a4_portrait',
        marginPx: 32,
        backgroundColor: '#ffffff',
        accentColor: '#3730a3',
        watermarkText: 'OFFICIAL TRANSCRIPT',
        watermarkOpacity: 0.04,
      },
      elements: [
        {
          id: 'ms-top-bar',
          type: 'box',
          label: 'Top Accent Strip',
          x: 0,
          y: 0,
          width: 794,
          height: 12,
          zIndex: 1,
          style: { backgroundColor: '#3730a3' },
        },
        {
          id: 'ms-logo',
          type: 'institution_logo',
          label: 'Institution Crest',
          x: 36,
          y: 34,
          width: 68,
          height: 68,
          zIndex: 2,
          style: { borderRadius: 12, backgroundColor: '#3730a3' },
        },
        {
          id: 'ms-inst-title',
          type: 'heading',
          label: 'Institution Title',
          x: 118,
          y: 34,
          width: 520,
          height: 30,
          zIndex: 3,
          content: '{{institution.name}}',
          style: { fontSize: 21, fontWeight: 'extrabold', color: '#0f172a', textTransform: 'uppercase' },
        },
        {
          id: 'ms-inst-sub',
          type: 'paragraph',
          label: 'Campus Subtitle',
          x: 118,
          y: 66,
          width: 520,
          height: 36,
          zIndex: 3,
          content: '{{institution.address}} • Reg: {{institution.affiliationCode}}\n{{exam.title}} • Session {{institution.academicYear}}',
          style: { fontSize: 10.5, color: '#475569' },
        },
        {
          id: 'ms-photo',
          type: 'student_photo',
          label: 'Student Photo',
          x: 680,
          y: 32,
          width: 76,
          height: 84,
          zIndex: 3,
          style: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8 },
        },
        {
          id: 'ms-div-1',
          type: 'divider',
          label: 'Header Divider',
          x: 36,
          y: 128,
          width: 722,
          height: 6,
          zIndex: 2,
          style: { borderColor: '#cbd5e1', borderWidth: 1 },
        },
        {
          id: 'ms-banner',
          type: 'heading',
          label: 'Document Heading',
          x: 36,
          y: 142,
          width: 722,
          height: 28,
          zIndex: 3,
          content: 'STATEMENT OF MARKS & ACADEMIC TRANSCRIPT',
          style: { fontSize: 14, fontWeight: 'bold', textAlign: 'center', color: '#3730a3' },
        },
        {
          id: 'ms-student-card',
          type: 'data_tag',
          label: 'Candidate Credentials',
          x: 36,
          y: 180,
          width: 722,
          height: 76,
          zIndex: 3,
          content:
            'Candidate Name: {{student.fullName}}          Roll Number: {{student.rollNumber}}\nFather / Guardian: {{student.fatherName}}          Class / Section: {{student.className}} ({{student.section}})\nAggregate Standing: {{exam.percentage}} (Grade {{exam.grade}})          Result Status: {{exam.resultStatus}}',
          style: {
            fontSize: 11,
            fontWeight: 'medium',
            color: '#0f172a',
            backgroundColor: '#f8fafc',
            borderWidth: 1,
            borderColor: '#e2e8f0',
            borderRadius: 8,
            padding: 12,
            lineHeight: 1.6,
          },
        },
        {
          id: 'ms-table',
          type: 'data_table',
          label: 'Subject Marks Table',
          x: 36,
          y: 274,
          width: 722,
          height: 440,
          zIndex: 4,
          tableVariant: 'exam_marks',
          style: { fontSize: 11 },
        },
        {
          id: 'ms-remarks',
          type: 'paragraph',
          label: 'Remarks Box',
          x: 36,
          y: 734,
          width: 590,
          height: 74,
          zIndex: 3,
          content:
            'OFFICIAL REMARKS:\nIssued on {{document.issueDate}}. Aggregate Score: {{exam.totalObtained}} ({{exam.percentage}}, Grade {{exam.grade}}). Any alteration invalidates this transcript.',
          style: {
            fontSize: 10.5,
            color: '#334155',
            backgroundColor: '#f8fafc',
            borderWidth: 1,
            borderColor: '#e2e8f0',
            borderRadius: 8,
            padding: 12,
          },
        },
        {
          id: 'ms-qr',
          type: 'qr_code',
          label: 'Transcript QR',
          x: 664,
          y: 730,
          width: 92,
          height: 92,
          zIndex: 4,
          content: 'TRANSCRIPT|{{institution.code}}|{{student.rollNumber}}|{{exam.percentage}}|{{exam.grade}}',
          style: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 8, padding: 5, backgroundColor: '#ffffff' },
        },
        {
          id: 'ms-sig-1',
          type: 'signature_block',
          label: 'Class Teacher Signature',
          x: 42,
          y: 940,
          width: 200,
          height: 64,
          zIndex: 4,
          content: 'Class In-Charge',
          subtitle: '{{student.className}} - {{student.section}}',
          style: { fontSize: 11, borderColor: '#64748b' },
        },
        {
          id: 'ms-sig-2',
          type: 'signature_block',
          label: 'Controller of Examinations',
          x: 297,
          y: 940,
          width: 200,
          height: 64,
          zIndex: 4,
          content: 'Controller of Examinations',
          subtitle: 'Examination Cell',
          style: { fontSize: 11, borderColor: '#64748b' },
        },
        {
          id: 'ms-sig-3',
          type: 'signature_block',
          label: 'Principal Signature',
          x: 552,
          y: 940,
          width: 200,
          height: 64,
          zIndex: 4,
          content: '{{institution.principalName}}',
          subtitle: 'Principal • {{institution.principalPhone}}',
          style: { fontSize: 11, borderColor: '#64748b' },
        },
      ],
      createdAt: now,
      updatedAt: now,
    },

    // 3. Student ID Card (CR80 Standard 85.6mm x 54mm)
    {
      id: `tpl-starter-id-${scopeId}`,
      institutionId: scopeId,
      name: 'Campus Student ID Card (CR80)',
      category: 'student_id',
      description: 'Standard CR80 85.6mm × 54mm campus identity badge with student photo & QR code',
      isDefault: true,
      pageSettings: {
        paperPreset: 'id_card_cr80',
        marginPx: 10,
        backgroundColor: '#ffffff',
        accentColor: '#0f172a',
      },
      elements: [
        {
          id: 'id-header-bg',
          type: 'box',
          label: 'Header Banner',
          x: 0,
          y: 0,
          width: 342,
          height: 54,
          zIndex: 1,
          style: { backgroundColor: '#0f172a' },
        },
        {
          id: 'id-logo',
          type: 'institution_logo',
          label: 'School Logo',
          x: 12,
          y: 9,
          width: 36,
          height: 36,
          zIndex: 2,
          style: { borderRadius: 6, backgroundColor: '#4f46e5' },
        },
        {
          id: 'id-school',
          type: 'heading',
          label: 'School Name',
          x: 56,
          y: 10,
          width: 274,
          height: 18,
          zIndex: 2,
          content: '{{institution.name}}',
          style: { fontSize: 11.5, fontWeight: 'extrabold', color: '#ffffff', textTransform: 'uppercase' },
        },
        {
          id: 'id-sub',
          type: 'paragraph',
          label: 'Card Subtitle',
          x: 56,
          y: 28,
          width: 274,
          height: 16,
          zIndex: 2,
          content: 'STUDENT IDENTITY CARD • {{institution.academicYear}}',
          style: { fontSize: 8, fontWeight: 'semibold', color: '#cbd5e1' },
        },
        {
          id: 'id-photo',
          type: 'student_photo',
          label: 'Student Photo',
          x: 14,
          y: 66,
          width: 78,
          height: 94,
          zIndex: 3,
          style: { borderWidth: 2, borderColor: '#4f46e5', borderRadius: 8 },
        },
        {
          id: 'id-name',
          type: 'heading',
          label: 'Student Name',
          x: 104,
          y: 66,
          width: 162,
          height: 22,
          zIndex: 3,
          content: '{{student.fullName}}',
          style: { fontSize: 12.5, fontWeight: 'extrabold', color: '#0f172a' },
        },
        {
          id: 'id-meta',
          type: 'data_tag',
          label: 'Student Info',
          x: 104,
          y: 88,
          width: 162,
          height: 76,
          zIndex: 3,
          content:
            'Roll ID: {{student.rollNumber}}\nClass: {{student.className}} ({{student.section}})\nGuardian: {{student.fatherName}}\nBlood Group: {{student.bloodGroup}}',
          style: { fontSize: 8.8, color: '#334155', lineHeight: 1.5 },
        },
        {
          id: 'id-qr',
          type: 'qr_code',
          label: 'ID Verification QR',
          x: 272,
          y: 78,
          width: 58,
          height: 58,
          zIndex: 3,
          content: 'ID|{{institution.code}}|{{student.rollNumber}}|{{student.fullName}}',
          style: { borderWidth: 1, borderColor: '#e2e8f0', borderRadius: 4, padding: 2, backgroundColor: '#ffffff' },
        },
        {
          id: 'id-footer',
          type: 'box',
          label: 'Footer Strip',
          x: 0,
          y: 184,
          width: 342,
          height: 32,
          zIndex: 2,
          content: '{{institution.address}} • Emergency: {{institution.principalPhone}}',
          style: {
            backgroundColor: '#f1f5f9',
            color: '#475569',
            fontSize: 7.5,
            fontWeight: 'semibold',
            textAlign: 'center',
            padding: 9,
          },
        },
      ],
      createdAt: now,
      updatedAt: now,
    },

    // 4. Admit Card / Roll Number Slip
    {
      id: `tpl-starter-admit-${scopeId}`,
      institutionId: scopeId,
      name: 'Examination Roll Number Slip',
      category: 'admit_card',
      description: 'A5 admit card with candidate photo, exam schedule table & hall instructions',
      isDefault: true,
      pageSettings: {
        paperPreset: 'a5',
        marginPx: 22,
        backgroundColor: '#ffffff',
        accentColor: '#0f766e',
        watermarkText: 'ADMIT CARD',
        watermarkOpacity: 0.04,
      },
      elements: [
        {
          id: 'ac-bar',
          type: 'box',
          label: 'Header Bar',
          x: 0,
          y: 0,
          width: 559,
          height: 10,
          zIndex: 1,
          style: { backgroundColor: '#0f766e' },
        },
        {
          id: 'ac-logo',
          type: 'institution_logo',
          label: 'Logo',
          x: 24,
          y: 26,
          width: 54,
          height: 54,
          zIndex: 2,
          style: { borderRadius: 10, backgroundColor: '#0f766e' },
        },
        {
          id: 'ac-school',
          type: 'heading',
          label: 'School Name',
          x: 90,
          y: 24,
          width: 360,
          height: 24,
          zIndex: 3,
          content: '{{institution.name}}',
          style: { fontSize: 15.5, fontWeight: 'extrabold', color: '#0f172a', textTransform: 'uppercase' },
        },
        {
          id: 'ac-subtitle',
          type: 'paragraph',
          label: 'Exam Subtitle',
          x: 90,
          y: 50,
          width: 360,
          height: 30,
          zIndex: 3,
          content: 'ROLL NUMBER SLIP / ADMIT CARD • {{exam.title}}\n{{institution.address}}',
          style: { fontSize: 9.5, fontWeight: 'semibold', color: '#0f766e' },
        },
        {
          id: 'ac-photo',
          type: 'student_photo',
          label: 'Candidate Photo',
          x: 462,
          y: 24,
          width: 72,
          height: 82,
          zIndex: 3,
          style: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 6 },
        },
        {
          id: 'ac-info',
          type: 'data_tag',
          label: 'Candidate Info',
          x: 24,
          y: 118,
          width: 511,
          height: 70,
          zIndex: 3,
          content:
            'Candidate: {{student.fullName}}   •   Roll Number: {{student.rollNumber}}\nFather / Guardian: {{student.fatherName}}   •   Class: {{student.className}} ({{student.section}})\nAcademic Session: {{institution.academicYear}}   •   Issue Date: {{document.issueDate}}',
          style: {
            fontSize: 10,
            color: '#0f172a',
            backgroundColor: '#f0fdfa',
            borderWidth: 1,
            borderColor: '#99f6e4',
            borderRadius: 6,
            padding: 10,
            lineHeight: 1.55,
          },
        },
        {
          id: 'ac-table',
          type: 'data_table',
          label: 'Exam Schedule Table',
          x: 24,
          y: 204,
          width: 511,
          height: 290,
          zIndex: 4,
          tableVariant: 'exam_schedule',
          style: { fontSize: 10 },
        },
        {
          id: 'ac-instructions',
          type: 'paragraph',
          label: 'Hall Instructions',
          x: 24,
          y: 512,
          width: 511,
          height: 86,
          zIndex: 3,
          content:
            'EXAMINATION HALL INSTRUCTIONS:\n1. Bring this Roll Number Slip and Campus ID Card to every examination paper.\n2. Report to the examination hall at least 15 minutes before scheduled start time.\n3. Mobile phones, smartwatches, and unauthorized notes are strictly prohibited.',
          style: {
            fontSize: 9.5,
            color: '#334155',
            backgroundColor: '#f8fafc',
            borderWidth: 1,
            borderColor: '#e2e8f0',
            borderRadius: 6,
            padding: 10,
          },
        },
        {
          id: 'ac-sig-1',
          type: 'signature_block',
          label: 'Controller Signature',
          x: 34,
          y: 668,
          width: 190,
          height: 54,
          zIndex: 4,
          content: 'Controller of Examinations',
          subtitle: '{{institution.name}}',
          style: { fontSize: 10, borderColor: '#64748b' },
        },
        {
          id: 'ac-sig-2',
          type: 'signature_block',
          label: 'Principal Signature',
          x: 335,
          y: 668,
          width: 190,
          height: 54,
          zIndex: 4,
          content: '{{institution.principalName}}',
          subtitle: 'Principal',
          style: { fontSize: 10, borderColor: '#64748b' },
        },
      ],
      createdAt: now,
      updatedAt: now,
    },

    // 5. Bonafide / Character / Leaving Certificate
    {
      id: `tpl-starter-cert-${scopeId}`,
      institutionId: scopeId,
      name: 'Bonafide & Character Certificate',
      category: 'certificate',
      description: 'Formal landscape institutional certificate with border frame & principal verification',
      isDefault: true,
      pageSettings: {
        paperPreset: 'a4_landscape',
        marginPx: 36,
        backgroundColor: '#fffdf7',
        accentColor: '#92400e',
        watermarkText: 'CERTIFIED',
        watermarkOpacity: 0.04,
      },
      elements: [
        {
          id: 'ct-outer',
          type: 'box',
          label: 'Outer Decorative Frame',
          x: 24,
          y: 24,
          width: 1075,
          height: 746,
          zIndex: 1,
          style: { borderWidth: 4, borderColor: '#92400e', borderRadius: 12, backgroundColor: 'transparent' },
        },
        {
          id: 'ct-inner',
          type: 'box',
          label: 'Inner Frame',
          x: 36,
          y: 36,
          width: 1051,
          height: 722,
          zIndex: 1,
          style: { borderWidth: 1, borderColor: '#d97706', borderRadius: 8, backgroundColor: 'transparent' },
        },
        {
          id: 'ct-logo',
          type: 'institution_logo',
          label: 'Institution Emblem',
          x: 521,
          y: 62,
          width: 80,
          height: 80,
          zIndex: 3,
          style: { borderRadius: 16, backgroundColor: '#92400e' },
        },
        {
          id: 'ct-inst',
          type: 'heading',
          label: 'Institution Name',
          x: 80,
          y: 156,
          width: 963,
          height: 36,
          zIndex: 3,
          content: '{{institution.name}}',
          style: {
            fontFamily: 'serif',
            fontSize: 28,
            fontWeight: 'extrabold',
            textAlign: 'center',
            color: '#0f172a',
            textTransform: 'uppercase',
          },
        },
        {
          id: 'ct-addr',
          type: 'paragraph',
          label: 'Campus Address',
          x: 120,
          y: 196,
          width: 883,
          height: 24,
          zIndex: 3,
          content: '{{institution.address}} • Reg No: {{institution.affiliationCode}} • Tel: {{institution.phone}}',
          style: { fontSize: 11.5, textAlign: 'center', color: '#475569' },
        },
        {
          id: 'ct-title',
          type: 'heading',
          label: 'Certificate Title',
          x: 160,
          y: 252,
          width: 803,
          height: 44,
          zIndex: 3,
          content: 'BONAFIDE & CHARACTER CERTIFICATE',
          style: {
            fontFamily: 'serif',
            fontSize: 24,
            fontWeight: 'bold',
            textAlign: 'center',
            color: '#92400e',
          },
        },
        {
          id: 'ct-body',
          type: 'paragraph',
          label: 'Certificate Body',
          x: 110,
          y: 330,
          width: 903,
          height: 190,
          zIndex: 3,
          content:
            'This is to certify that {{student.fullName}}, son/daughter of {{student.fatherName}}, bearing Roll Number {{student.rollNumber}}, is a bonafide student of {{student.className}} ({{student.section}}) at {{institution.name}} for the academic session {{institution.academicYear}}.\n\nTo the best of our institutional record, the student has maintained exemplary conduct, discipline, and good moral character throughout their tenure. This certificate is issued on {{document.issueDate}} upon official request.',
          style: {
            fontFamily: 'serif',
            fontSize: 16,
            textAlign: 'center',
            color: '#1e293b',
            lineHeight: 1.75,
          },
        },
        {
          id: 'ct-qr',
          type: 'qr_code',
          label: 'Certificate QR',
          x: 521,
          y: 576,
          width: 82,
          height: 82,
          zIndex: 4,
          content: 'CERT|{{institution.code}}|{{student.rollNumber}}|{{document.issueDate}}',
          style: { borderWidth: 1, borderColor: '#d97706', borderRadius: 6, padding: 4, backgroundColor: '#ffffff' },
        },
        {
          id: 'ct-sig-1',
          type: 'signature_block',
          label: 'Registrar Signature',
          x: 110,
          y: 604,
          width: 240,
          height: 68,
          zIndex: 4,
          content: 'Academic Registrar',
          subtitle: 'Date: {{document.issueDate}}',
          style: { fontSize: 12, borderColor: '#78350f' },
        },
        {
          id: 'ct-sig-2',
          type: 'signature_block',
          label: 'Principal Signature',
          x: 773,
          y: 604,
          width: 240,
          height: 68,
          zIndex: 4,
          content: '{{institution.principalName}}',
          subtitle: 'Principal • {{institution.principalPhone}}',
          style: { fontSize: 12, borderColor: '#78350f' },
        },
      ],
      createdAt: now,
      updatedAt: now,
    },
  ];
}
