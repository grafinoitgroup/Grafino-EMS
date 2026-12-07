import { jsPDF } from 'jspdf';
import type { Institution } from '../types';
import type {
  DailyAttendanceReport,
  MonthlyAttendanceMatrix,
} from './attendanceReportEngine';

export interface AttendanceReportPdfMeta {
  institution: Pick<Institution, 'name' | 'address' | 'phone' | 'principalName'>;
  className: string;
  sectionLabel: string;
  inChargeName?: string;
  lowAttendanceThreshold: number;
}

function getSafeFilename(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

/**
 * Generates and directly downloads a Landscape A4 PDF for the Monthly Attendance Register Matrix (1-31).
 */
export function exportMonthlyAttendancePdf(
  matrix: MonthlyAttendanceMatrix,
  meta: AttendanceReportPdfMeta
): void {
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = pdf.internal.pageSize.getWidth(); // 297mm
  const pageH = pdf.internal.pageSize.getHeight(); // 210mm
  const marginX = 10;
  const usableW = pageW - marginX * 2;

  const drawHeader = (pageNum: number) => {
    // Top indigo bar
    pdf.setFillColor(79, 70, 229);
    pdf.rect(0, 0, pageW, 3, 'F');

    pdf.setTextColor(15, 23, 42);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(13);
    pdf.text(meta.institution.name || 'Educational Institution', marginX, 11);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(71, 85, 105);
    const subline = [meta.institution.address, meta.institution.phone].filter(Boolean).join('  •  ');
    if (subline) {
      pdf.text(subline.slice(0, 110), marginX, 15.5);
    }

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11);
    pdf.setTextColor(79, 70, 229);
    pdf.text('MONTHLY ATTENDANCE REGISTER (1–31)', pageW - marginX, 11, { align: 'right' });

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(71, 85, 105);
    pdf.text(
      `${matrix.monthLabel}  •  ${meta.className} (${meta.sectionLabel})  •  Page ${pageNum}`,
      pageW - marginX,
      15.5,
      { align: 'right' }
    );

    // Metadata strip
    pdf.setFillColor(248, 250, 252);
    pdf.setDrawColor(226, 232, 240);
    pdf.roundedRect(marginX, 18.5, usableW, 8, 1.5, 1.5, 'FD');

    pdf.setFontSize(7.5);
    pdf.setTextColor(30, 41, 59);
    pdf.setFont('helvetica', 'bold');
    pdf.text(`Class: ${meta.className} (${meta.sectionLabel})`, marginX + 3, 23.5);
    pdf.setFont('helvetica', 'normal');
    pdf.text(
      `In-Charge: ${meta.inChargeName || 'Assigned Faculty'}   |   Total Working Days: ${matrix.totalWorkingDays}   |   Enrolled: ${matrix.enrolledCount}   |   Low Attendance (<${meta.lowAttendanceThreshold}%): ${matrix.lowAttendanceCount}`,
      marginX + 62,
      23.5
    );
    pdf.setFontSize(7);
    pdf.setTextColor(100, 116, 139);
    pdf.text('Legend: P=Present  A=Absent  L=Leave/Late  H=Holiday  C=Closure  W=Weekend', pageW - marginX - 3, 23.5, {
      align: 'right',
    });
  };

  // Column widths (total = 277mm)
  const rollW = 10;
  const nameW = 40;
  const statsW = 8.5; // P, A, L, % => 34mm
  const dayCount = matrix.days.length;
  const dayW = (usableW - rollW - nameW - statsW * 4) / dayCount;
  const rowH = 6.2;

  const drawTableHeader = (y: number) => {
    pdf.setFillColor(241, 245, 249);
    pdf.setDrawColor(203, 213, 225);
    pdf.rect(marginX, y, usableW, 9, 'FD');

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7);
    pdf.setTextColor(51, 65, 85);
    pdf.text('Roll', marginX + 1.5, y + 5.5);
    pdf.text('Student Name', marginX + rollW + 1.5, y + 5.5);

    matrix.days.forEach((d, i) => {
      const x = marginX + rollW + nameW + i * dayW;
      if (d.dayType === 'closure') {
        pdf.setFillColor(224, 242, 254);
        pdf.rect(x, y, dayW, 9, 'F');
      } else if (d.dayType === 'holiday') {
        pdf.setFillColor(237, 233, 254);
        pdf.rect(x, y, dayW, 9, 'F');
      } else if (d.dayType === 'weekend') {
        pdf.setFillColor(241, 245, 249);
        pdf.rect(x, y, dayW, 9, 'F');
      }
      pdf.setDrawColor(226, 232, 240);
      pdf.line(x, y, x, y + 9);
      pdf.setTextColor(30, 41, 59);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(6.5);
      pdf.text(d.dayPadded, x + dayW / 2, y + 3.8, { align: 'center' });
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(5.5);
      pdf.setTextColor(100, 116, 139);
      pdf.text(d.weekdayInitial, x + dayW / 2, y + 7.4, { align: 'center' });
    });

    const statsStart = marginX + rollW + nameW + dayCount * dayW;
    const statLabels = ['P', 'A', 'L', '%'];
    statLabels.forEach((lbl, idx) => {
      const sx = statsStart + idx * statsW;
      pdf.setDrawColor(203, 213, 225);
      pdf.line(sx, y, sx, y + 9);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7);
      pdf.setTextColor(
        idx === 0 ? 5 : idx === 1 ? 190 : idx === 2 ? 180 : 30,
        idx === 0 ? 150 : idx === 1 ? 18 : idx === 2 ? 83 : 41,
        idx === 0 ? 105 : idx === 1 ? 60 : idx === 2 ? 9 : 59
      );
      pdf.text(lbl, sx + statsW / 2, y + 5.5, { align: 'center' });
    });

    return y + 9;
  };

  let pageNum = 1;
  drawHeader(pageNum);
  let y = drawTableHeader(29);

  matrix.rows.forEach((row, idx) => {
    if (y + rowH > pageH - 18) {
      pdf.addPage();
      pageNum++;
      drawHeader(pageNum);
      y = drawTableHeader(29);
    }

    if (row.isLowAttendance) {
      pdf.setFillColor(255, 241, 242);
      pdf.rect(marginX, y, usableW, rowH, 'F');
    } else if (idx % 2 === 1) {
      pdf.setFillColor(248, 250, 252);
      pdf.rect(marginX, y, usableW, rowH, 'F');
    }

    pdf.setDrawColor(226, 232, 240);
    pdf.rect(marginX, y, usableW, rowH, 'S');

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(6.8);
    pdf.setTextColor(79, 70, 229);
    pdf.text(row.shortRoll, marginX + 1.5, y + 4.2);

    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(15, 23, 42);
    pdf.text(row.fullName.slice(0, 24), marginX + rollW + 1.5, y + 4.2);

    row.cells.forEach((cell, cIdx) => {
      const cx = marginX + rollW + nameW + cIdx * dayW;
      if (cell.code === 'P') {
        pdf.setFillColor(220, 252, 231);
        pdf.rect(cx + 0.3, y + 0.5, dayW - 0.6, rowH - 1, 'F');
        pdf.setTextColor(21, 128, 61);
      } else if (cell.code === 'A') {
        pdf.setFillColor(255, 228, 230);
        pdf.rect(cx + 0.3, y + 0.5, dayW - 0.6, rowH - 1, 'F');
        pdf.setTextColor(190, 18, 60);
      } else if (cell.code === 'L') {
        pdf.setFillColor(254, 243, 199);
        pdf.rect(cx + 0.3, y + 0.5, dayW - 0.6, rowH - 1, 'F');
        pdf.setTextColor(180, 83, 9);
      } else if (cell.code === 'H') {
        pdf.setFillColor(237, 233, 254);
        pdf.rect(cx + 0.3, y + 0.5, dayW - 0.6, rowH - 1, 'F');
        pdf.setTextColor(109, 40, 217);
      } else if (cell.code === 'C') {
        pdf.setFillColor(224, 242, 254);
        pdf.rect(cx + 0.3, y + 0.5, dayW - 0.6, rowH - 1, 'F');
        pdf.setTextColor(3, 105, 161);
      } else {
        pdf.setTextColor(148, 163, 184);
      }

      pdf.setFont('helvetica', cell.code === '-' || cell.code === 'W' ? 'normal' : 'bold');
      pdf.setFontSize(6.5);
      pdf.text(cell.code, cx + dayW / 2, y + 4.2, { align: 'center' });
    });

    const statsStart = marginX + rollW + nameW + dayCount * dayW;
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(6.8);

    pdf.setTextColor(21, 128, 61);
    pdf.text(String(row.presentCount), statsStart + statsW * 0.5, y + 4.2, { align: 'center' });

    pdf.setTextColor(190, 18, 60);
    pdf.text(String(row.absentCount), statsStart + statsW * 1.5, y + 4.2, { align: 'center' });

    pdf.setTextColor(180, 83, 9);
    pdf.text(String(row.leaveCount), statsStart + statsW * 2.5, y + 4.2, { align: 'center' });

    pdf.setTextColor(row.isLowAttendance ? 190 : 15, row.isLowAttendance ? 18 : 23, row.isLowAttendance ? 60 : 42);
    pdf.text(
      row.attendancePercentage !== null ? `${Math.round(row.attendancePercentage)}%` : '—',
      statsStart + statsW * 3.5,
      y + 4.2,
      { align: 'center' }
    );

    y += rowH;
  });

  // Footer signatures
  const footY = pageH - 9;
  pdf.setDrawColor(148, 163, 184);
  pdf.line(marginX, footY - 4, marginX + 55, footY - 4);
  pdf.line(pageW - marginX - 55, footY - 4, pageW - marginX, footY - 4);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.5);
  pdf.setTextColor(71, 85, 105);
  pdf.text(`Class In-Charge (${meta.inChargeName || 'Signature'})`, marginX, footY);
  pdf.text(
    `Principal / Campus Admin${meta.institution.principalName ? ` (${meta.institution.principalName})` : ''}`,
    pageW - marginX,
    footY,
    { align: 'right' }
  );

  const filename = `${getSafeFilename(meta.className)}_${getSafeFilename(meta.sectionLabel)}_Attendance_${matrix.monthKey}.pdf`;
  pdf.save(filename);
}

/**
 * Generates and directly downloads a Portrait A4 PDF for the Daily Session Breakdown audit sheet.
 */
export function exportDailyAttendancePdf(
  daily: DailyAttendanceReport,
  meta: AttendanceReportPdfMeta
): void {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = pdf.internal.pageSize.getWidth(); // 210mm
  const pageH = pdf.internal.pageSize.getHeight(); // 297mm
  const marginX = 12;
  const usableW = pageW - marginX * 2;

  const drawHeader = (pageNum: number) => {
    pdf.setFillColor(79, 70, 229);
    pdf.rect(0, 0, pageW, 3, 'F');

    pdf.setTextColor(15, 23, 42);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(13);
    pdf.text(meta.institution.name || 'Educational Institution', marginX, 12);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(71, 85, 105);
    const subline = [meta.institution.address, meta.institution.phone].filter(Boolean).join(' • ');
    if (subline) pdf.text(subline.slice(0, 90), marginX, 16.5);

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10.5);
    pdf.setTextColor(79, 70, 229);
    pdf.text('DAILY ATTENDANCE AUDIT SHEET', pageW - marginX, 12, { align: 'right' });

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(71, 85, 105);
    pdf.text(`${daily.formattedDate}  •  Page ${pageNum}`, pageW - marginX, 16.5, { align: 'right' });

    pdf.setFillColor(248, 250, 252);
    pdf.setDrawColor(226, 232, 240);
    pdf.roundedRect(marginX, 20, usableW, 11, 1.5, 1.5, 'FD');

    pdf.setFontSize(8);
    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(30, 41, 59);
    pdf.text(`Class: ${meta.className} (${meta.sectionLabel})`, marginX + 3, 24.5);
    pdf.setFont('helvetica', 'normal');
    pdf.text(
      `Enrolled: ${daily.enrolledCount}  |  Present: ${daily.presentCount}  |  Absent: ${daily.absentCount}  |  Leave/Late: ${daily.leaveCount}  |  Unmarked: ${daily.unmarkedCount}  |  Rate: ${daily.markedCount > 0 ? `${daily.attendanceRate}%` : '—'}`,
      marginX + 3,
      29
    );
  };

  const cols = [
    { label: 'Roll', w: 16 },
    { label: 'Student Name', w: 54 },
    { label: 'Sec', w: 14 },
    { label: 'Status', w: 26 },
    { label: 'Marked By', w: 34 },
    { label: 'Month %', w: 20 },
    { label: 'Remarks', w: usableW - (16 + 54 + 14 + 26 + 34 + 20) },
  ];

  const drawTableHeader = (y: number) => {
    pdf.setFillColor(241, 245, 249);
    pdf.setDrawColor(203, 213, 225);
    pdf.rect(marginX, y, usableW, 7.5, 'FD');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.5);
    pdf.setTextColor(51, 65, 85);
    let x = marginX;
    cols.forEach(c => {
      pdf.text(c.label, x + 2, y + 5);
      x += c.w;
    });
    return y + 7.5;
  };

  let pageNum = 1;
  drawHeader(pageNum);
  let y = drawTableHeader(34);
  const rowH = 6.8;

  daily.rows.forEach((row, idx) => {
    if (y + rowH > pageH - 22) {
      pdf.addPage();
      pageNum++;
      drawHeader(pageNum);
      y = drawTableHeader(34);
    }

    if (row.isLowAttendance) {
      pdf.setFillColor(255, 241, 242);
      pdf.rect(marginX, y, usableW, rowH, 'F');
    } else if (idx % 2 === 1) {
      pdf.setFillColor(248, 250, 252);
      pdf.rect(marginX, y, usableW, rowH, 'F');
    }
    pdf.setDrawColor(226, 232, 240);
    pdf.rect(marginX, y, usableW, rowH, 'S');

    let x = marginX;
    pdf.setFontSize(7.5);

    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(79, 70, 229);
    pdf.text(row.shortRoll, x + 2, y + 4.6);
    x += cols[0].w;

    pdf.setTextColor(15, 23, 42);
    pdf.text(row.fullName.slice(0, 28), x + 2, y + 4.6);
    x += cols[1].w;

    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(71, 85, 105);
    pdf.text(row.section, x + 2, y + 4.6);
    x += cols[2].w;

    pdf.setFont('helvetica', 'bold');
    if (row.code === 'P') pdf.setTextColor(21, 128, 61);
    else if (row.code === 'A') pdf.setTextColor(190, 18, 60);
    else if (row.code === 'L') pdf.setTextColor(180, 83, 9);
    else if (row.code === 'H') pdf.setTextColor(109, 40, 217);
    else if (row.code === 'C') pdf.setTextColor(3, 105, 161);
    else pdf.setTextColor(100, 116, 139);
    pdf.text(row.statusLabel, x + 2, y + 4.6);
    x += cols[3].w;

    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(71, 85, 105);
    pdf.text(row.recordedBy.slice(0, 18), x + 2, y + 4.6);
    x += cols[4].w;

    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(row.isLowAttendance ? 190 : 30, row.isLowAttendance ? 18 : 41, row.isLowAttendance ? 60 : 59);
    pdf.text(row.monthlyPercentage !== null ? `${row.monthlyPercentage}%` : '—', x + 2, y + 4.6);
    x += cols[5].w;

    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(100, 116, 139);
    pdf.text((row.note || '—').slice(0, 16), x + 2, y + 4.6);

    y += rowH;
  });

  const footY = pageH - 11;
  pdf.setDrawColor(148, 163, 184);
  pdf.line(marginX, footY - 4, marginX + 55, footY - 4);
  pdf.line(pageW - marginX - 55, footY - 4, pageW - marginX, footY - 4);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(71, 85, 105);
  pdf.text(`Class In-Charge (${meta.inChargeName || 'Signature'})`, marginX, footY);
  pdf.text('Principal / Campus Admin', pageW - marginX, footY, { align: 'right' });

  const filename = `${getSafeFilename(meta.className)}_${getSafeFilename(meta.sectionLabel)}_Daily_Attendance_${daily.date}.pdf`;
  pdf.save(filename);
}
