import React, { useMemo } from 'react';
import { DocumentTemplate, TemplateElement } from '../../types';
import {
  PAPER_PRESETS,
  TemplateRenderDataContext,
  generateVerificationQrSvg,
  getResolvedExamRows,
  getResolvedFeeRows,
  getResolvedScheduleRows,
  isSafeMediaUri,
  resolveTemplateVariables,
} from '../../utils/customTemplateRenderer';
import { getInstitutionCrestInitials } from '../../utils/academicCalculations';

interface CustomTemplatePreviewProps {
  template: DocumentTemplate;
  dataContext: TemplateRenderDataContext;
  maxWidthPx?: number;
}

const SingleTemplateSheet: React.FC<{
  template: DocumentTemplate;
  dataContext: TemplateRenderDataContext;
}> = ({ template, dataContext }) => {
  const spec = PAPER_PRESETS[template.pageSettings.paperPreset] || PAPER_PRESETS.a4_portrait;
  const accentColor = template.pageSettings.accentColor || '#4f46e5';

  const sortedElements = useMemo(
    () => [...template.elements].sort((a, b) => (a.zIndex || 1) - (b.zIndex || 1)),
    [template.elements]
  );

  const renderElement = (el: TemplateElement) => {
    const s = el.style || {};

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
      const resolved = el.content ? resolveTemplateVariables(el.content, dataContext) : '';
      return <div className="w-full h-full overflow-hidden">{resolved}</div>;
    }

    if (el.type === 'institution_logo') {
      if (isSafeMediaUri(dataContext.institution.logoUrl)) {
        return (
          <div className="w-full h-full flex items-center justify-center">
            <img
              src={dataContext.institution.logoUrl}
              alt={dataContext.institution.name}
              className="max-w-full max-h-full object-contain"
            />
          </div>
        );
      }
      return (
        <div
          className="w-full h-full flex items-center justify-center font-extrabold text-white"
          style={{
            backgroundColor:
              s.backgroundColor && s.backgroundColor !== 'transparent'
                ? s.backgroundColor
                : accentColor,
            borderRadius: s.borderRadius ?? 8,
            fontSize: Math.max(11, Math.round(Math.min(el.width, el.height) * 0.34)),
          }}
        >
          {getInstitutionCrestInitials(dataContext.institution.name)}
        </div>
      );
    }

    if (el.type === 'student_photo') {
      const photo = dataContext.student?.photoUrl || dataContext.student?.avatar;
      if (isSafeMediaUri(photo)) {
        return (
          <img
            src={photo}
            alt={dataContext.student?.fullName || 'Student'}
            className="w-full h-full object-cover"
            style={{ borderRadius: Math.max(0, (s.borderRadius ?? 6) - 1) }}
          />
        );
      }
      const initials = (dataContext.student?.fullName || 'ST')
        .split(/\s+/)
        .map(p => p[0] || '')
        .join('')
        .slice(0, 2)
        .toUpperCase();
      return (
        <div className="w-full h-full flex items-center justify-center bg-slate-200 text-slate-600 font-bold text-sm">
          {initials}
        </div>
      );
    }

    if (el.type === 'qr_code') {
      const payload = resolveTemplateVariables(
        el.content || '{{institution.code}}|{{student.rollNumber}}|{{fee.invoiceNo}}',
        dataContext
      );
      const qrSize = Math.max(32, Math.min(el.width, el.height) - (s.padding || 0) * 2);
      const svgMarkup = generateVerificationQrSvg(payload, qrSize, s.color || '#0f172a');
      return (
        <div className="w-full h-full flex items-center justify-center">
          <img
            src={`data:image/svg+xml;utf8,${encodeURIComponent(svgMarkup)}`}
            alt="Verification QR"
            style={{ width: qrSize, height: qrSize }}
          />
        </div>
      );
    }

    if (el.type === 'signature_block') {
      const label = resolveTemplateVariables(el.content || 'Authorized Signatory', dataContext);
      const sub = resolveTemplateVariables(el.subtitle || '', dataContext);
      return (
        <div className="w-full h-full flex flex-col justify-end items-center">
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
        const rows = getResolvedFeeRows(dataContext);
        const totalLabel = resolveTemplateVariables('{{fee.totalAmount}}', dataContext);
        const statusLabel = resolveTemplateVariables('{{fee.status}}', dataContext);
        return (
          <table className="w-full border-collapse" style={{ fontSize }}>
            <thead>
              <tr style={{ backgroundColor: accentColor, color: '#ffffff' }}>
                <th className="text-left px-2 py-1 font-bold">Fee Head</th>
                <th className="text-right px-2 py-1 font-bold">Amount</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => (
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
                <td className="px-2 py-1.5">Total Payable ({statusLabel})</td>
                <td className="px-2 py-1.5 text-right font-mono">{totalLabel}</td>
              </tr>
            </tfoot>
          </table>
        );
      }

      if (variant === 'exam_schedule') {
        const rows = getResolvedScheduleRows(dataContext);
        return (
          <table className="w-full border-collapse" style={{ fontSize }}>
            <thead>
              <tr style={{ backgroundColor: accentColor, color: '#ffffff' }}>
                <th className="text-left px-2 py-1 font-bold">Subject</th>
                <th className="text-center px-2 py-1 font-bold">Date</th>
                <th className="text-center px-2 py-1 font-bold">Time</th>
                <th className="text-center px-2 py-1 font-bold">Venue</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => (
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

      const summary = getResolvedExamRows(dataContext);
      return (
        <table className="w-full border-collapse" style={{ fontSize }}>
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
            {summary.rows.slice(0, 12).map((row, idx) => (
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
                <td
                  className={`px-1.5 py-1 border border-slate-200 text-center font-semibold ${
                    row.hasResult
                      ? row.isPass
                        ? 'text-emerald-700'
                        : 'text-rose-600'
                      : 'text-amber-700'
                  }`}
                >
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

    const resolved = resolveTemplateVariables(el.content || '', dataContext);
    return <div className="w-full h-full whitespace-pre-wrap break-words">{resolved}</div>;
  };

  return (
    <div
      style={{
        width: spec.widthPx,
        height: spec.heightPx,
        backgroundColor: template.pageSettings.backgroundColor || '#ffffff',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {template.pageSettings.watermarkText?.trim() && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden z-0">
          <div
            className="font-extrabold uppercase tracking-[0.2em] text-slate-900 whitespace-nowrap"
            style={{
              transform: 'rotate(-32deg)',
              fontSize: Math.max(22, Math.round(spec.widthPx * 0.08)),
              opacity: template.pageSettings.watermarkOpacity ?? 0.05,
            }}
          >
            {resolveTemplateVariables(template.pageSettings.watermarkText, dataContext)}
          </div>
        </div>
      )}

      {sortedElements.map(el => {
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
              overflow: 'hidden',
            }}
          >
            {renderElement(el)}
          </div>
        );
      })}
    </div>
  );
};

export const CustomTemplatePreview: React.FC<CustomTemplatePreviewProps> = ({
  template,
  dataContext,
  maxWidthPx = 700,
}) => {
  const spec = PAPER_PRESETS[template.pageSettings.paperPreset] || PAPER_PRESETS.a4_portrait;
  const isThreeCopy = Boolean(
    template.pageSettings.threeCopyMode && template.category === 'fee_challan'
  );

  if (isThreeCopy) {
    const labels = template.pageSettings.copyLabels || [
      'BANK COPY',
      'SCHOOL COPY',
      'STUDENT COPY',
    ];
    const slipWidth = Math.floor((maxWidthPx - 36) / 3);
    const scale = Math.min(1, slipWidth / spec.widthPx);
    const scaledW = Math.round(spec.widthPx * scale);
    const scaledH = Math.round(spec.heightPx * scale);

    return (
      <div className="p-4 bg-slate-100 overflow-x-auto">
        <div
          className="mx-auto bg-white border border-slate-200 rounded-xl shadow-sm p-3 grid grid-cols-3 gap-2"
          style={{ minWidth: Math.max(660, maxWidthPx) }}
        >
          {labels.map((label, idx) => (
            <div
              key={label}
              className={`flex flex-col items-center px-1.5 ${
                idx < 2 ? 'border-r border-dashed border-slate-300' : ''
              }`}
            >
              <div
                className="w-full text-center text-[9px] font-extrabold tracking-widest uppercase text-white py-1 rounded mb-2"
                style={{ backgroundColor: template.pageSettings.accentColor || '#1e3a8a' }}
              >
                {label}
              </div>
              <div
                style={{
                  width: scaledW,
                  height: scaledH,
                  overflow: 'hidden',
                  position: 'relative',
                }}
              >
                <div
                  style={{
                    transform: `scale(${scale})`,
                    transformOrigin: 'top left',
                    width: spec.widthPx,
                    height: spec.heightPx,
                  }}
                >
                  <SingleTemplateSheet
                    template={template}
                    dataContext={{ ...dataContext, copyLabel: label }}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const scale = Math.min(1, maxWidthPx / spec.widthPx);
  const scaledW = Math.round(spec.widthPx * scale);
  const scaledH = Math.round(spec.heightPx * scale);

  return (
    <div className="p-5 bg-slate-100 flex justify-center overflow-auto">
      <div
        className="bg-white shadow-md border border-slate-200 overflow-hidden shrink-0"
        style={{
          width: scaledW,
          height: scaledH,
          position: 'relative',
        }}
      >
        <div
          style={{
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
            width: spec.widthPx,
            height: spec.heightPx,
          }}
        >
          <SingleTemplateSheet template={template} dataContext={dataContext} />
        </div>
      </div>
    </div>
  );
};
