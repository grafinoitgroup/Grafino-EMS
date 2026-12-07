import { jsPDF } from 'jspdf';
import { Student, Exam, ExamScore, GradingPreset, GradingBoundary } from '../types';
import {
  buildTranscriptAcademicSummary,
  formatClassTeacherSignatureTitle,
  formatStudentDisplayName,
  formatTranscriptSerialNumber,
  getInstitutionCrestInitials,
  getStudentEnrolledSubjects,
} from './academicCalculations';

export interface ReportCardExportOptions {
  student: Student;
  institutionName: string;
  exams: Exam[];
  scores: ExamScore[];
  attendancePercentage: number;
  gradingPreset?: GradingPreset;
  customBoundaries?: GradingBoundary[];
  academicYear?: string;
  activeTerm?: string;
  classTeacherName?: string;
  enrolledSubjects?: string[];
}

/**
 * Safe print helper that avoids doc.write() HTML interpolation (preventing DOM XSS)
 * by cloning sanitized DOM nodes into an isolated print iframe and cleaning it up after print.
 */
export const printReportCardDocument = (
  reportCardElementId: string,
  title: string = 'Student Report Card'
) => {
  const element = document.getElementById(reportCardElementId);
  if (!element) {
    window.print();
    return;
  }

  const plainTitle = String(title || 'Student Report Card').trim() || 'Student Report Card';

  try {
    const existingFrame = document.getElementById('__report_card_print_frame__');
    if (existingFrame) {
      existingFrame.remove();
    }

    const iframe = document.createElement('iframe');
    iframe.id = '__report_card_print_frame__';
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    document.body.appendChild(iframe);

    const frameDoc = iframe.contentWindow?.document;
    if (!frameDoc) {
      iframe.remove();
      window.print();
      return;
    }

    const head = frameDoc.head || frameDoc.createElement('head');
    const titleEl = frameDoc.createElement('title');
    titleEl.textContent = plainTitle;
    head.appendChild(titleEl);

    const styleEl = frameDoc.createElement('style');
    styleEl.textContent = `
      @page { size: A4 portrait; margin: 15mm; }
      * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; margin: 0; padding: 20px; color: #0f172a; background: #ffffff; font-size: 12px; }
      .print-hidden { display: none !important; }
      table { width: 100%; border-collapse: collapse; }
      th, td { border: 1px solid #cbd5e1; padding: 8px 10px; }
      th { background-color: #f8fafc; font-weight: 700; text-transform: uppercase; font-size: 10px; }
      .text-center { text-align: center; }
      .text-right { text-align: right; }
      .font-bold { font-weight: 700; }
      .font-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
    `;
    head.appendChild(styleEl);

    // Clone node safely via importNode and strip any script tags defensively
    const clonedContent = frameDoc.importNode(element, true) as HTMLElement;
    clonedContent.querySelectorAll('script').forEach(s => s.remove());
    frameDoc.body.innerHTML = '';
    frameDoc.body.appendChild(clonedContent);

    const cleanup = () => {
      setTimeout(() => {
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
      }, 500);
    };

    if (iframe.contentWindow) {
      iframe.contentWindow.onafterprint = cleanup;
      iframe.contentWindow.focus();
      setTimeout(() => {
        try {
          iframe.contentWindow?.print();
        } catch {
          window.print();
        } finally {
          cleanup();
        }
      }, 250);
    } else {
      cleanup();
    }
  } catch {
    try {
      window.focus();
      window.print();
    } catch {
      // Ignore if print dialog is blocked
    }
  }
};

/**
 * Generates an official, publication-quality A4 PDF academic transcript & report card
 * using the student's actual subjects and recorded exam scores.
 */
export const downloadReportCardPDF = (options: ReportCardExportOptions) => {
  const {
    student,
    institutionName,
    exams,
    scores,
    attendancePercentage,
    gradingPreset,
    customBoundaries,
    academicYear,
    activeTerm,
    classTeacherName,
    enrolledSubjects,
  } = options;

  const displayName = formatStudentDisplayName(student.fullName);
  const schoolName = (institutionName || 'EDUCATIONAL INSTITUTION').toUpperCase();
  const crestInitials = getInstitutionCrestInitials(institutionName);
  const parsedYear = parseInt((academicYear || '').match(/\d{4}/)?.[0] || '', 10);
  const serialYear = Number.isFinite(parsedYear) ? parsedYear : new Date().getFullYear();
  const serialNumber = formatTranscriptSerialNumber(student.rollId, serialYear);
  const sessionBanner = `ACADEMIC SESSION: ${(academicYear || `${serialYear}-${serialYear + 1}`).toUpperCase()} • ${(activeTerm || 'CURRENT TERM').toUpperCase()}`;
  const resolvedSubjects =
    enrolledSubjects && enrolledSubjects.length > 0
      ? enrolledSubjects
      : getStudentEnrolledSubjects(student, [], exams, scores);
  const summary = buildTranscriptAcademicSummary(
    scores,
    exams,
    gradingPreset,
    resolvedSubjects,
    customBoundaries
  );
  const teacherSig = formatClassTeacherSignatureTitle(classTeacherName || student.classTeacherName);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  let currentY = 16;

  // Top 6px navy/indigo accent bar
  doc.setFillColor(30, 27, 75);
  doc.rect(0, 0, pageWidth * 0.55, 4, 'F');
  doc.setFillColor(79, 70, 229);
  doc.rect(pageWidth * 0.55, 0, pageWidth * 0.45, 4, 'F');

  // Crest Badge on left
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(14, currentY - 4, 14, 14, 2.5, 2.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(255, 255, 255);
  doc.text(crestInitials, 21, currentY + 4.5, { align: 'center' });

  // Institution Title & Subtitle
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(schoolName, 32, currentY + 1, { maxWidth: pageWidth - 90 });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text('National Curriculum Framework (NCF) • Official Academic Transcript', 32, currentY + 6, {
    maxWidth: pageWidth - 90,
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(79, 70, 229);
  doc.text(sessionBanner, 32, currentY + 10.5, { maxWidth: pageWidth - 90 });

  // Right Serial & Verification Box
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(pageWidth - 52, currentY - 4, 38, 14, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(100, 116, 139);
  doc.text('VERIFIED TRANSCRIPT', pageWidth - 33, currentY + 1, { align: 'center' });
  doc.setFont('courier', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text(serialNumber, pageWidth - 33, currentY + 6.5, { align: 'center' });

  currentY += 16;
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.4);
  doc.line(14, currentY, pageWidth - 14, currentY);

  // 4-Column Student Credential Strip
  currentY += 5;
  const boxWidth = pageWidth - 28;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(14, currentY, boxWidth, 18, 2, 2, 'FD');

  const colW = boxWidth / 4;
  const credentials = [
    { label: 'CANDIDATE NAME', value: displayName, isMono: false, color: [15, 23, 42] as [number, number, number] },
    { label: 'ROLL / MATRIC ID', value: student.rollId, isMono: true, color: [15, 23, 42] as [number, number, number] },
    { label: 'CLASS & COHORT', value: `${student.className} - Sec ${student.section}`, isMono: false, color: [15, 23, 42] as [number, number, number] },
    { label: 'ATTENDANCE RECORD', value: `${attendancePercentage}% Present`, isMono: false, color: [5, 150, 105] as [number, number, number] },
  ];

  credentials.forEach((item, idx) => {
    const x = 18 + idx * colW;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(item.label, x, currentY + 6.5);

    doc.setFont(item.isMono ? 'courier' : 'helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(item.color[0], item.color[1], item.color[2]);
    doc.text(item.value, x, currentY + 13);
  });

  currentY += 24;

  const renderMarksTableHeader = () => {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.rect(14, currentY, boxWidth, 8.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text('SUBJECT', 18, currentY + 5.6);
    doc.text('MAX MARKS', 88, currentY + 5.6, { align: 'center' });
    doc.text('MARKS OBTAINED', 114, currentY + 5.6, { align: 'center' });
    doc.text('PERCENTAGE', 138, currentY + 5.6, { align: 'center' });
    doc.text('GRADE', 156, currentY + 5.6, { align: 'center' });
    doc.text('RESULT', 180, currentY + 5.6, { align: 'center' });

    currentY += 8.5;
  };

  renderMarksTableHeader();

  // Subject Rows (with automatic multi-page pagination)
  summary.rows.forEach((row, idx) => {
    if (currentY + 10 > pageHeight - 22) {
      doc.addPage();
      currentY = 18;
      renderMarksTableHeader();
    }

    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(14, currentY, boxWidth, 8, 'F');
    }
    doc.setDrawColor(226, 232, 240);
    doc.rect(14, currentY, boxWidth, 8, 'S');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(row.subject, 18, currentY + 5.3, { maxWidth: 62 });

    doc.setFont('courier', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(row.maxMarks !== null ? String(row.maxMarks) : '-', 88, currentY + 5.3, { align: 'center' });

    doc.setFont('courier', 'bold');
    doc.setTextColor(row.hasResult ? 15 : 148, row.hasResult ? 23 : 163, row.hasResult ? 42 : 184);
    doc.text(row.hasResult && row.marksObtained !== null ? String(row.marksObtained) : '-', 114, currentY + 5.3, {
      align: 'center',
    });

    doc.setFont('courier', 'normal');
    doc.setTextColor(row.hasResult ? 51 : 148, row.hasResult ? 65 : 163, row.hasResult ? 85 : 184);
    doc.text(row.hasResult && row.percentage !== null ? `${row.percentage}%` : '-', 138, currentY + 5.3, {
      align: 'center',
    });

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(row.hasResult ? 67 : 148, row.hasResult ? 56 : 163, row.hasResult ? 202 : 184);
    doc.text(row.grade, 156, currentY + 5.3, { align: 'center' });

    if (row.hasResult) {
      doc.setFontSize(7.5);
      doc.setTextColor(row.isPass ? 5 : 225, row.isPass ? 150 : 29, row.isPass ? 105 : 72);
      doc.text(row.resultLabel, 180, currentY + 5.3, { align: 'center' });
    } else {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7);
      doc.setTextColor(180, 83, 9); // amber-700
      doc.text('No result announced yet', 180, currentY + 5.3, { align: 'center' });
    }

    currentY += 8;
  });

  // Ensure Aggregate Footer + Remarks + Signatures fit without clipping bottom margin
  if (currentY + 62 > pageHeight - 14) {
    doc.addPage();
    currentY = 20;
  }

  // Dark Slate-900 Grand Total / Aggregate Footer Row
  doc.setFillColor(15, 23, 42);
  doc.rect(14, currentY, boxWidth, 9.5, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text('GRAND TOTAL / AGGREGATE', 18, currentY + 6.2);

  doc.setFont('courier', 'bold');
  doc.text(summary.hasAnyResult ? String(summary.totalMax) : '-', 88, currentY + 6.2, { align: 'center' });
  doc.text(
    summary.hasAnyResult ? `${summary.totalObtained} / ${summary.totalMax}` : '-',
    114,
    currentY + 6.2,
    { align: 'center' }
  );
  doc.text(
    summary.hasAnyResult && summary.overallPercentage !== null ? `${summary.overallPercentage}%` : '-',
    138,
    currentY + 6.2,
    { align: 'center' }
  );

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(165, 180, 252);
  doc.text(summary.overallGrade, 156, currentY + 6.2, { align: 'center' });

  if (summary.hasAnyResult) {
    doc.setTextColor(summary.overallPass ? 110 : 253, summary.overallPass ? 231 : 164, summary.overallPass ? 183 : 175);
    doc.text(summary.overallStatusLabel, 180, currentY + 6.2, { align: 'center' });
  } else {
    doc.setFontSize(7);
    doc.setTextColor(253, 230, 138); // amber-200
    doc.text('No result announced yet', 180, currentY + 6.2, { align: 'center' });
  }

  currentY += 15;

  // Subtle Faculty Remarks Strip
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(14, currentY, boxWidth, 16, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text('FACULTY REMARKS:', 18, currentY + 5.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  doc.text(
    summary.hasAnyResult
      ? `${displayName} has completed ${summary.announcedCount} of ${summary.totalSubjects} subject evaluations. Aggregate score: ${summary.totalObtained}/${summary.totalMax} (${summary.overallPercentage}% • Grade ${summary.overallGrade}).`
      : `No result announced yet for ${displayName}. Academic evaluation and aggregate standing will be updated once assessments are graded.`,
    18,
    currentY + 11.5,
    { maxWidth: boxWidth - 8 }
  );

  currentY += 32;

  // Proper Signature Lines (Blank signature space ABOVE the line, titles BELOW the line)
  const sigLineY = currentY + 10;
  const col1 = 42;
  const col2 = pageWidth / 2;
  const col3 = pageWidth - 42;

  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.4);
  doc.line(col1 - 24, sigLineY, col1 + 24, sigLineY);
  doc.line(col2 - 24, sigLineY, col2 + 24, sigLineY);
  doc.line(col3 - 24, sigLineY, col3 + 24, sigLineY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text(teacherSig, col1, sigLineY + 5, { align: 'center' });
  doc.text('Academic Dean', col2, sigLineY + 5, { align: 'center' });
  doc.text('Registrar Seal & Stamp', col3, sigLineY + 5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Section In-Charge', col1, sigLineY + 8.5, { align: 'center' });
  doc.text('Controller of Examinations', col2, sigLineY + 8.5, { align: 'center' });
  doc.text('Official Institutional Registry', col3, sigLineY + 8.5, { align: 'center' });

  const filename = `${displayName.replace(/\s+/g, '_')}_Transcript_${student.rollId}.pdf`;
  doc.save(filename);
};

/**
 * Downloads the official transcript & report card directly as a high-resolution A4 PNG image
 * using the student's actual subjects and recorded exam scores.
 */
export const downloadReportCardImage = (options: ReportCardExportOptions) => {
  const {
    student,
    institutionName,
    exams,
    scores,
    attendancePercentage,
    gradingPreset,
    customBoundaries,
    academicYear,
    activeTerm,
    classTeacherName,
    enrolledSubjects,
  } = options;

  const displayName = formatStudentDisplayName(student.fullName);
  const schoolName = (institutionName || 'EDUCATIONAL INSTITUTION').toUpperCase();
  const crestInitials = getInstitutionCrestInitials(institutionName);
  const parsedYear = parseInt((academicYear || '').match(/\d{4}/)?.[0] || '', 10);
  const serialYear = Number.isFinite(parsedYear) ? parsedYear : new Date().getFullYear();
  const serialNumber = formatTranscriptSerialNumber(student.rollId, serialYear);
  const sessionBanner = `ACADEMIC SESSION ${(academicYear || `${serialYear}-${serialYear + 1}`).toUpperCase()} • ${(activeTerm || 'CURRENT TERM').toUpperCase()}`;
  const resolvedSubjects =
    enrolledSubjects && enrolledSubjects.length > 0
      ? enrolledSubjects
      : getStudentEnrolledSubjects(student, [], exams, scores);
  const summary = buildTranscriptAcademicSummary(
    scores,
    exams,
    gradingPreset,
    resolvedSubjects,
    customBoundaries
  );
  const teacherSig = formatClassTeacherSignatureTitle(classTeacherName || student.classTeacherName);

  const canvas = document.createElement('canvas');
  const scale = 2;
  const width = 840;
  const dynamicHeight = Math.max(960, 560 + summary.rows.length * 38);
  canvas.width = width * scale;
  canvas.height = dynamicHeight * scale;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.scale(scale, scale);

  // Crisp White Paper Sheet
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, dynamicHeight);

  // Top 6px Navy/Indigo Gradient Accent Bar
  const grad = ctx.createLinearGradient(0, 0, width, 0);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(0.5, '#312e81');
  grad.addColorStop(1, '#4f46e5');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, 8);

  // School Crest Badge (Left)
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(44, 34, 54, 54);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 20px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(crestInitials, 71, 68);

  // School Letterhead Text
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
  ctx.fillText(schoolName, 114, 54);

  ctx.fillStyle = '#475569';
  ctx.font = '500 13px system-ui, -apple-system, sans-serif';
  ctx.fillText('National Curriculum Framework (NCF) • Official Academic Transcript', 114, 74);

  ctx.fillStyle = '#4f46e5';
  ctx.font = 'bold 11px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(sessionBanner, 114, 92);

  // Verification Serial Box (Right)
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(width - 190, 34, 146, 54);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.strokeRect(width - 190, 34, 146, 54);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 9px system-ui, -apple-system, sans-serif';
  ctx.fillText('SERIAL NO.', width - 56, 54);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 13px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(serialNumber, width - 56, 74);

  // Divider
  ctx.strokeStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.moveTo(44, 112);
  ctx.lineTo(width - 44, 112);
  ctx.stroke();

  // 4-Column Student Credential Strip
  const stripY = 128;
  const stripW = width - 88;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(44, stripY, stripW, 68);
  ctx.strokeStyle = '#e2e8f0';
  ctx.strokeRect(44, stripY, stripW, 68);

  const colW = stripW / 4;
  const creds = [
    { label: 'CANDIDATE NAME', value: displayName, color: '#0f172a', mono: false },
    { label: 'ROLL / MATRIC ID', value: student.rollId, color: '#0f172a', mono: true },
    { label: 'CLASS & COHORT', value: `${student.className} - Sec ${student.section}`, color: '#0f172a', mono: false },
    { label: 'ATTENDANCE RECORD', value: `${attendancePercentage}% Present`, color: '#059669', mono: false },
  ];

  creds.forEach((c, idx) => {
    const x = 62 + idx * colW;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 10px system-ui, -apple-system, sans-serif';
    ctx.fillText(c.label, x, stripY + 25);

    ctx.fillStyle = c.color;
    ctx.font = c.mono
      ? 'bold 15px ui-monospace, SFMono-Regular, monospace'
      : 'bold 15px system-ui, -apple-system, sans-serif';
    ctx.fillText(c.value, x, stripY + 48);
  });

  // Marks Table
  let tableY = 220;
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(44, tableY, stripW, 38);
  ctx.strokeStyle = '#cbd5e1';
  ctx.strokeRect(44, tableY, stripW, 38);

  ctx.fillStyle = '#475569';
  ctx.font = 'bold 11px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('SUBJECT', 62, tableY + 23);
  ctx.textAlign = 'center';
  ctx.fillText('MAX MARKS', 340, tableY + 23);
  ctx.fillText('MARKS OBTAINED', 445, tableY + 23);
  ctx.fillText('PERCENTAGE', 545, tableY + 23);
  ctx.fillText('GRADE', 625, tableY + 23);
  ctx.fillText('RESULT', 725, tableY + 23);

  tableY += 38;

  summary.rows.forEach((row, idx) => {
    ctx.fillStyle = idx % 2 === 1 ? '#f8fafc' : '#ffffff';
    ctx.fillRect(44, tableY, stripW, 38);
    ctx.strokeStyle = '#e2e8f0';
    ctx.strokeRect(44, tableY, stripW, 38);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
    ctx.fillText(row.subject, 62, tableY + 24);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#475569';
    ctx.font = '13px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(row.maxMarks !== null ? String(row.maxMarks) : '—', 340, tableY + 24);

    ctx.fillStyle = row.hasResult ? '#0f172a' : '#94a3b8';
    ctx.font = 'bold 13px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(row.hasResult && row.marksObtained !== null ? String(row.marksObtained) : '—', 445, tableY + 24);

    ctx.fillStyle = row.hasResult ? '#334155' : '#94a3b8';
    ctx.font = '600 13px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(row.hasResult && row.percentage !== null ? `${row.percentage}%` : '—', 545, tableY + 24);

    ctx.fillStyle = row.hasResult ? '#4338ca' : '#94a3b8';
    ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
    ctx.fillText(row.grade, 625, tableY + 24);

    if (row.hasResult) {
      ctx.fillStyle = row.isPass ? '#059669' : '#e11d48';
      ctx.font = 'bold 12px system-ui, -apple-system, sans-serif';
      ctx.fillText(row.resultLabel, 725, tableY + 24);
    } else {
      ctx.fillStyle = '#b45309';
      ctx.font = 'italic 600 11px system-ui, -apple-system, sans-serif';
      ctx.fillText('No result announced yet', 725, tableY + 24);
    }

    tableY += 38;
  });

  // Dark Slate-900 Grand Total / Aggregate Footer Row
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(44, tableY, stripW, 44);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
  ctx.fillText('GRAND TOTAL / AGGREGATE', 62, tableY + 27);

  ctx.textAlign = 'center';
  ctx.font = 'bold 13px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(summary.hasAnyResult ? String(summary.totalMax) : '—', 340, tableY + 27);
  ctx.fillText(summary.hasAnyResult ? `${summary.totalObtained} / ${summary.totalMax}` : '—', 445, tableY + 27);
  ctx.fillText(
    summary.hasAnyResult && summary.overallPercentage !== null ? `${summary.overallPercentage}%` : '—',
    545,
    tableY + 27
  );

  ctx.fillStyle = '#a5b4fc';
  ctx.font = 'bold 14px system-ui, -apple-system, sans-serif';
  ctx.fillText(summary.overallGrade, 625, tableY + 27);

  if (summary.hasAnyResult) {
    ctx.fillStyle = summary.overallPass ? '#6ee7b7' : '#fda4af';
    ctx.font = 'bold 12px system-ui, -apple-system, sans-serif';
    ctx.fillText(summary.overallStatusLabel, 725, tableY + 27);
  } else {
    ctx.fillStyle = '#fde68a';
    ctx.font = 'italic 600 11px system-ui, -apple-system, sans-serif';
    ctx.fillText('No result announced yet', 725, tableY + 27);
  }

  tableY += 64;

  // Faculty Remarks Strip
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(44, tableY, stripW, 56);
  ctx.strokeStyle = '#e2e8f0';
  ctx.strokeRect(44, tableY, stripW, 56);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#475569';
  ctx.font = 'bold 11px system-ui, -apple-system, sans-serif';
  ctx.fillText('FACULTY REMARKS:', 62, tableY + 22);

  ctx.fillStyle = '#1e293b';
  ctx.font = '13px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    summary.hasAnyResult
      ? `${displayName} has completed ${summary.announcedCount} of ${summary.totalSubjects} subject evaluations. Aggregate: ${summary.totalObtained}/${summary.totalMax} (${summary.overallPercentage}% • Grade ${summary.overallGrade}).`
      : `No result announced yet for ${displayName}. Academic evaluation and aggregate standing will be updated once assessments are graded.`,
    62,
    tableY + 42
  );

  // Proper Signature Lines (Blank space ABOVE the lines, titles BELOW the lines)
  const sigLineY = tableY + 140;
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.2;

  ctx.beginPath();
  ctx.moveTo(64, sigLineY);
  ctx.lineTo(264, sigLineY);
  ctx.moveTo(320, sigLineY);
  ctx.lineTo(520, sigLineY);
  ctx.moveTo(576, sigLineY);
  ctx.lineTo(776, sigLineY);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 12px system-ui, -apple-system, sans-serif';
  ctx.fillText(teacherSig, 164, sigLineY + 20);
  ctx.fillText('Academic Dean', 420, sigLineY + 20);
  ctx.fillText('Registrar Seal & Stamp', 676, sigLineY + 20);

  ctx.fillStyle = '#64748b';
  ctx.font = '11px system-ui, -apple-system, sans-serif';
  ctx.fillText('Section In-Charge', 164, sigLineY + 36);
  ctx.fillText('Controller of Examinations', 420, sigLineY + 36);
  ctx.fillText('Official Institutional Registry', 676, sigLineY + 36);

  const imageUri = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = imageUri;
  a.download = `${displayName.replace(/\s+/g, '_')}_Transcript_${student.rollId}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
};
