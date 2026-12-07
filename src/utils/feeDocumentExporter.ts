import { jsPDF } from 'jspdf';
import type { FeeVoucherLineItem } from './academicCalculations';

export interface FeeExportDocumentData {
  type: 'challan' | 'receipt';
  documentTitle: string;
  referenceNumber: string;
  institutionName: string;
  institutionAddress: string;
  crestInitials?: string;
  signatoryName?: string;
  cycleLabel: string;
  studentName: string;
  studentSubtext: string;
  rollId?: string;
  classAndSection?: string;
  guardianName?: string;
  challanReference?: string;
  dueDateFormatted?: string;
  paymentChannel?: string;
  dateLabel: string;
  dateValue: string;
  dateSubtext: string;
  amountLabel: string;
  amountFormatted: string;
  amountInWords?: string;
  statusText: string;
  remarks?: string;
  lineItems?: FeeVoucherLineItem[];
  verificationHash?: string;
  stampDate?: string;
  footerLeft: string;
  footerRight: string;
  filenameBase: string;
}

/**
 * Generates and downloads a high-resolution vector PDF for an Official Tuition Fee Receipt or Challan Voucher.
 * Correctly branches labels, colors, and stamps based on data.type ('receipt' vs 'challan'),
 * uses dynamic height so >5 line items never clip, and renders the institutional signatory dynamically.
 */
export function downloadFeeDocumentPdf(data: FeeExportDocumentData): void {
  const isReceipt = data.type === 'receipt';
  const items = data.lineItems || [];
  const dynamicCardHeight = Math.max(540, 390 + items.length * 30);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: dynamicCardHeight + 80 > 842 ? [595.28, dynamicCardHeight + 80] : 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 36;
  const cardWidth = pageWidth - margin * 2;
  let y = 40;

  // Outer Document Border (dynamically sized to fit all line items)
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(margin, y, cardWidth, dynamicCardHeight, 12, 12, 'FD');

  // Top Decorative Accent Strip
  doc.setFillColor(15, 23, 42);
  doc.rect(margin, y, cardWidth, 8, 'F');
  doc.setFillColor(isReceipt ? 5 : 79, isReceipt ? 150 : 70, isReceipt ? 105 : 229);
  doc.rect(margin + cardWidth * 0.25, y, cardWidth * 0.5, 8, 'F');

  const innerX = margin + 24;
  const innerRight = margin + cardWidth - 24;
  y += 32;

  const schoolTitle = (data.institutionName || 'EDUCATIONAL INSTITUTION').toUpperCase();
  const signatoryLabel = data.signatoryName?.trim() || 'Authorized Bursary Officer';

  // 1. Official School Letterhead Header
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(innerX, y - 14, 38, 38, 8, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(255, 255, 255);
  doc.text(data.crestInitials || 'EMS', innerX + 19, y + 9, { align: 'center' });

  const titleX = innerX + 48;
  const headerMaxW = Math.max(180, cardWidth - 220);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(schoolTitle, titleX, y, { maxWidth: headerMaxW });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `${data.institutionAddress || 'Main Educational Campus'} • Institutional Bursary & Accounts Division`,
    titleX,
    y + 14,
    { maxWidth: headerMaxW }
  );

  // Right Header: Reference Badge, Billing Cycle & Timestamp
  doc.setFillColor(238, 242, 255);
  doc.setDrawColor(199, 210, 254);
  const refBadgeWidth = Math.max(115, doc.getTextWidth(data.referenceNumber) + 20);
  doc.roundedRect(innerRight - refBadgeWidth, y - 12, refBadgeWidth, 20, 5, 5, 'FD');
  doc.setFont('courier', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(55, 48, 163);
  doc.text(data.referenceNumber, innerRight - refBadgeWidth / 2, y + 1, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(data.cycleLabel, innerRight, y + 19, { align: 'right' });

  doc.setFont('courier', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(data.dateValue, innerRight, y + 31, { align: 'right' });

  y += 46;
  doc.setDrawColor(226, 232, 240);
  doc.line(innerX, y, innerRight, y);

  // 2. 4-Column Student & Challan Credential Strip
  y += 14;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(innerX, y, cardWidth - 48, 56, 8, 8, 'FD');

  const colW = (cardWidth - 48) / 4;
  const cols = [
    {
      label: 'STUDENT & ROLL ID',
      primary: data.studentName,
      secondary: data.rollId || data.studentSubtext.split('•')[0]?.trim() || 'N/A',
    },
    {
      label: 'CLASS & GUARDIAN',
      primary: data.classAndSection || 'Enrolled Cohort',
      secondary: data.guardianName || 'Registered Guardian',
    },
    {
      label: 'CHALLAN & DUE DATE',
      primary: data.challanReference || data.referenceNumber,
      secondary: `Due: ${data.dueDateFormatted || data.dateValue}`,
    },
    {
      label: isReceipt ? 'CHANNEL & STATUS' : 'VOUCHER STATUS',
      primary: isReceipt ? data.paymentChannel || 'Bank Transfer' : data.statusText || 'Payment Due',
      secondary: isReceipt ? data.statusText || 'Verified & Cleared' : 'Payable at Bursary / Bank',
    },
  ];

  cols.forEach((c, idx) => {
    const cx = innerX + idx * colW + 10;
    const colMaxW = Math.max(80, colW - 16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(c.label, cx, y + 16, { maxWidth: colMaxW });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text(c.primary, cx, y + 30, { maxWidth: colMaxW });

    doc.setFont('courier', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(c.secondary, cx, y + 43, { maxWidth: colMaxW });
  });

  // 3. Itemized Fee Breakdown Table
  y += 72;
  const tableWidth = cardWidth - 48;
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.rect(innerX, y, tableWidth, 22, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('S.NO', innerX + 10, y + 14);
  doc.text('FEE HEAD / DESCRIPTION', innerX + 52, y + 14);
  doc.text('BILLING PERIOD', innerX + 275, y + 14);
  doc.text('AMOUNT (PKR)', innerRight - 10, y + 14, { align: 'right' });

  y += 22;
  items.forEach(item => {
    doc.setDrawColor(226, 232, 240);
    doc.rect(innerX, y, tableWidth, 30, 'S');

    doc.setFont('courier', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(item.sNo, innerX + 10, y + 18);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text(item.title, innerX + 52, y + 13, { maxWidth: 215 });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(item.subtitle, innerX + 52, y + 24, { maxWidth: 215 });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text(item.billingPeriod, innerX + 275, y + 18, { maxWidth: 110 });

    doc.setFont('courier', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(item.amountFormatted, innerRight - 10, y + 18, { align: 'right' });

    y += 30;
  });

  // Dark Slate-900 Footer Row with Total & Amount in Words
  doc.setFillColor(15, 23, 42);
  doc.rect(innerX, y, tableWidth, 44, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text('AMOUNT IN WORDS', innerX + 12, y + 14);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text(data.amountInWords || data.amountFormatted, innerX + 12, y + 26, {
    maxWidth: Math.max(180, tableWidth - 175),
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  if (isReceipt) {
    doc.setTextColor(167, 243, 208);
    doc.text(data.amountLabel || 'TOTAL AMOUNT RECEIVED', innerRight - 12, y + 14, { align: 'right' });
    doc.setFont('courier', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(52, 211, 153);
  } else {
    doc.setTextColor(253, 230, 138);
    doc.text(data.amountLabel || 'TOTAL AMOUNT PAYABLE', innerRight - 12, y + 14, { align: 'right' });
    doc.setFont('courier', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(251, 191, 36);
  }
  doc.text(data.amountFormatted, innerRight - 12, y + 30, { align: 'right' });

  // 4. Official Stamp, Authorized Signature & QR Verification Footer
  y += 58;
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(innerX, y, 135, 62, 6, 6, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('QR VERIFICATION HASH', innerX + 10, y + 18);
  doc.setFont('courier', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(data.verificationHash || data.referenceNumber, innerX + 10, y + 34);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text(isReceipt ? 'Digital Audit Verified' : 'Official Fee Challan', innerX + 10, y + 48);

  // Center: Official Stamp (strictly branches between PAID & VERIFIED vs UNPAID FEE CHALLAN)
  const stampX = innerX + tableWidth / 2 - 75;
  if (isReceipt) {
    doc.setDrawColor(5, 150, 105);
    doc.setTextColor(5, 150, 105);
  } else {
    doc.setDrawColor(180, 83, 9);
    doc.setTextColor(180, 83, 9);
  }
  doc.setLineWidth(1.5);
  doc.roundedRect(stampX, y + 2, 150, 58, 6, 6, 'S');
  doc.setLineWidth(0.6);
  doc.roundedRect(stampX + 3, y + 5, 144, 52, 4, 4, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.text(schoolTitle, stampX + 75, y + 18, { align: 'center', maxWidth: 136 });
  doc.setFontSize(9);
  doc.text(
    isReceipt ? '* PAID & VERIFIED *' : '* FEE CHALLAN • PAYABLE *',
    stampX + 75,
    y + 32,
    { align: 'center', maxWidth: 136 }
  );
  doc.setFont('courier', 'bold');
  doc.setFontSize(7.5);
  doc.text(
    `${(data.stampDate || data.dateValue || '').toUpperCase()} • BURSARY OFFICE`,
    stampX + 75,
    y + 46,
    { align: 'center' }
  );

  // Right: Authorized Bursary Signatory (Dynamic — never hardcoded to a single tenant)
  const sigRight = innerRight;
  doc.setFont('times', 'italic');
  doc.setFontSize(13);
  doc.setTextColor(30, 41, 59);
  doc.text(signatoryLabel, sigRight - 65, y + 28, { align: 'center' });

  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.8);
  doc.line(sigRight - 130, y + 36, sigRight, y + 36);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('Authorized Admin Signature', sigRight - 65, y + 48, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text('Bursary & Accounts Office', sigRight - 65, y + 58, { align: 'center' });

  doc.save(`${data.filenameBase}.pdf`);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Generates and downloads a crisp 2x Retina PNG image for a Fee Challan or Official Payment Receipt.
 * Dynamically sizes height to fit any number of line items and never stamps unpaid challans as PAID.
 */
export function downloadFeeDocumentImage(data: FeeExportDocumentData): void {
  const isReceipt = data.type === 'receipt';
  const items = data.lineItems || [];
  const width = 1200;
  const height = Math.max(860, 600 + items.length * 54);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const schoolTitle = (data.institutionName || 'EDUCATIONAL INSTITUTION').toUpperCase();
  const signatoryLabel = data.signatoryName?.trim() || 'Authorized Bursary Officer';

  // Background Canvas
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, width, height);

  // Outer Card Container
  const cardX = 44;
  const cardY = 36;
  const cardW = width - 88;
  const cardH = height - 72;

  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 20);
  ctx.fill();
  ctx.stroke();

  // Top Gradient Strip
  const grad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY);
  grad.addColorStop(0, '#0F172A');
  grad.addColorStop(0.5, isReceipt ? '#059669' : '#4F46E5');
  grad.addColorStop(1, '#0F172A');
  ctx.fillStyle = grad;
  ctx.fillRect(cardX + 2, cardY + 2, cardW - 4, 12);

  const leftX = cardX + 40;
  const rightX = cardX + cardW - 40;
  let curY = cardY + 56;

  // Crest Badge
  ctx.fillStyle = '#0F172A';
  drawRoundedRect(ctx, leftX, curY - 26, 56, 56, 12);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 20px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(data.crestInitials || 'EMS', leftX + 28, curY + 9);

  // School Title & Subtitle
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 24px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(schoolTitle, leftX + 72, curY - 2);

  ctx.fillStyle = '#64748B';
  ctx.font = '500 15px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(
    `${data.institutionAddress || 'Main Educational Campus'} • Institutional Bursary & Accounts Division`,
    leftX + 72,
    curY + 22
  );

  // Right Reference Badge
  ctx.font = 'bold 16px "Courier New", monospace';
  const refWidth = Math.max(170, ctx.measureText(data.referenceNumber).width + 32);
  ctx.fillStyle = '#EEF2FF';
  ctx.strokeStyle = '#C7D2FE';
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, rightX - refWidth, curY - 28, refWidth, 34, 8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#3730A3';
  ctx.textAlign = 'center';
  ctx.fillText(data.referenceNumber, rightX - refWidth / 2, curY - 5);

  ctx.fillStyle = '#334155';
  ctx.font = 'bold 14px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(data.cycleLabel, rightX, curY + 24);

  ctx.fillStyle = '#64748B';
  ctx.font = '500 13px "Courier New", monospace';
  ctx.fillText(data.dateValue, rightX, curY + 44);

  // 4-Column Credential Strip
  curY += 66;
  ctx.fillStyle = '#F8FAFC';
  ctx.strokeStyle = '#E2E8F0';
  drawRoundedRect(ctx, leftX, curY, rightX - leftX, 92, 14);
  ctx.fill();
  ctx.stroke();

  const colW = (rightX - leftX) / 4;
  const stripCols = [
    {
      label: 'STUDENT & ROLL ID',
      primary: data.studentName,
      secondary: data.rollId || 'N/A',
    },
    {
      label: 'CLASS & GUARDIAN',
      primary: data.classAndSection || 'Enrolled Cohort',
      secondary: data.guardianName || 'Registered Guardian',
    },
    {
      label: 'CHALLAN & DUE DATE',
      primary: data.challanReference || data.referenceNumber,
      secondary: `Due: ${data.dueDateFormatted || data.dateValue}`,
    },
    {
      label: isReceipt ? 'PAYMENT CHANNEL' : 'VOUCHER STATUS',
      primary: isReceipt ? data.paymentChannel || 'Bank Transfer' : data.statusText || 'Payment Due',
      secondary: isReceipt ? `● ${data.statusText || 'Verified & Cleared'}` : '● Payable Before Due Date',
    },
  ];

  stripCols.forEach((c, idx) => {
    const cx = leftX + idx * colW + 20;
    ctx.fillStyle = '#64748B';
    ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(c.label, cx, curY + 26);

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 16px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(c.primary, cx, curY + 52);

    ctx.fillStyle = idx === 3 ? (isReceipt ? '#059669' : '#B45309') : '#475569';
    ctx.font = '600 13px "Courier New", monospace';
    ctx.fillText(c.secondary, cx, curY + 74);
  });

  // Itemized Fee Table
  curY += 116;
  const tableW = rightX - leftX;
  ctx.fillStyle = '#F1F5F9';
  ctx.strokeStyle = '#CBD5E1';
  ctx.fillRect(leftX, curY, tableW, 38);
  ctx.strokeRect(leftX, curY, tableW, 38);

  ctx.fillStyle = '#475569';
  ctx.font = 'bold 13px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('S.NO', leftX + 18, curY + 24);
  ctx.fillText('FEE HEAD / DESCRIPTION', leftX + 90, curY + 24);
  ctx.fillText('BILLING PERIOD', leftX + 620, curY + 24);
  ctx.textAlign = 'right';
  ctx.fillText('AMOUNT (PKR)', rightX - 18, curY + 24);

  curY += 38;
  items.forEach(item => {
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#E2E8F0';
    ctx.fillRect(leftX, curY, tableW, 52);
    ctx.strokeRect(leftX, curY, tableW, 52);

    ctx.fillStyle = '#64748B';
    ctx.font = 'bold 14px "Courier New", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(item.sNo, leftX + 18, curY + 31);

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 15px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(item.title, leftX + 90, curY + 23);

    ctx.fillStyle = '#64748B';
    ctx.font = '400 13px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(item.subtitle, leftX + 90, curY + 42);

    ctx.fillStyle = '#334155';
    ctx.font = '500 14px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(item.billingPeriod, leftX + 620, curY + 31);

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 16px "Courier New", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(item.amountFormatted, rightX - 18, curY + 31);

    curY += 52;
  });

  // Dark Slate-900 Footer Row
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(leftX, curY, tableW, 64);

  ctx.fillStyle = '#94A3B8';
  ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('AMOUNT IN WORDS', leftX + 20, curY + 24);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 15px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(data.amountInWords || data.amountFormatted, leftX + 20, curY + 46);

  ctx.fillStyle = isReceipt ? '#A7F3D0' : '#FDE68A';
  ctx.font = 'bold 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(
    isReceipt ? data.amountLabel || 'TOTAL AMOUNT RECEIVED' : data.amountLabel || 'TOTAL AMOUNT PAYABLE',
    rightX - 20,
    curY + 24
  );

  ctx.fillStyle = isReceipt ? '#34D399' : '#FBBF24';
  ctx.font = 'bold 22px "Courier New", monospace';
  ctx.fillText(data.amountFormatted, rightX - 20, curY + 48);

  // Bottom Stamp & Signature Row
  curY += 96;
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 14px "Courier New", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`VERIFY: ${data.verificationHash || data.referenceNumber}`, leftX, curY + 20);

  ctx.fillStyle = isReceipt ? '#059669' : '#B45309';
  ctx.font = 'bold 16px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    isReceipt
      ? `${schoolTitle} • ★ PAID & VERIFIED ★ • BURSARY OFFICE`
      : `${schoolTitle} • FEE CHALLAN PAYABLE • BURSARY OFFICE`,
    leftX + tableW / 2,
    curY + 20
  );

  ctx.fillStyle = '#0F172A';
  ctx.font = 'italic 22px Georgia, serif';
  ctx.textAlign = 'right';
  ctx.fillText(signatoryLabel, rightX - 20, curY + 10);

  ctx.fillStyle = '#475569';
  ctx.font = 'bold 13px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Authorized Admin Signature • Bursary & Accounts Office', rightX, curY + 34);

  const dataUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `${data.filenameBase}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
