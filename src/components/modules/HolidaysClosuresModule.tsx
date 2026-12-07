import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  Plus,
  AlertTriangle,
  Pencil,
  Trash2,
  X,
  Sparkles,
  CalendarOff,
  CheckCircle2,
} from 'lucide-react';
import { useEMS } from '../../context/EMSContext';
import {
  ClosureCategory,
  HolidayClassification,
  HolidayEntryKind,
  SchoolHolidayRecord,
} from '../../types';
import {
  calculateWorkingDaysSummary,
  countInclusiveHolidayDays,
  formatHolidayDateRange,
  getLocalISODate,
} from '../../utils/academicCalculations';

const HOLIDAY_CLASSIFICATIONS: HolidayClassification[] = [
  'Public Holiday',
  'School Holiday',
  'Religious Holiday',
  'Academic Break',
  'Sports / Event Holiday',
];

const CLOSURE_CATEGORIES: ClosureCategory[] = [
  'Weather Closure',
  'District Administration Order',
  'Health & Safety Closure',
  'Security / Civic Closure',
  'Facility / Utility Closure',
  'Other Emergency',
];

export const HolidaysClosuresModule: React.FC = () => {
  const {
    schoolHolidays,
    saveSchoolHoliday,
    deleteSchoolHoliday,
    currentInstitution,
    currentRole,
    addToast,
  } = useEMS();

  const canManage = currentRole === 'institution_admin' || currentRole === 'super_admin';

  // Active sub-tab & filters
  const [activeTab, setActiveTab] = useState<HolidayEntryKind>('holiday');
  const [selectedYear, setSelectedYear] = useState<number>(() => {
    const match = (currentInstitution?.activeAcademicYear || '').match(/\d{4}/);
    return match ? Number(match[0]) : 2026;
  });
  const [typeFilter, setTypeFilter] = useState<string>('ALL');

  // Add / Edit Modal state
  const [modalMode, setModalMode] = useState<HolidayEntryKind | null>(null);
  const [editingRecord, setEditingRecord] = useState<SchoolHolidayRecord | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<HolidayClassification | ClosureCategory>('Public Holiday');
  const [startDate, setStartDate] = useState(() => getLocalISODate());
  const [endDate, setEndDate] = useState(() => getLocalISODate());
  const [notes, setNotes] = useState('');

  // In-app delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<SchoolHolidayRecord | null>(null);

  // Available years dropdown (always includes 2025, 2026, 2027 + any recorded years)
  const availableYears = useMemo(() => {
    const set = new Set<number>([2025, 2026, 2027, selectedYear]);
    schoolHolidays.forEach(h => {
      const sy = Number((h.startDate || '').slice(0, 4));
      const ey = Number((h.endDate || '').slice(0, 4));
      if (sy >= 2020 && sy <= 2040) set.add(sy);
      if (ey >= 2020 && ey <= 2040) set.add(ey);
    });
    return Array.from(set).sort((a, b) => b - a);
  }, [schoolHolidays, selectedYear]);

  // Filter records overlapping the selected calendar year
  const recordsForYear = useMemo(() => {
    const yearStr = String(selectedYear);
    return schoolHolidays.filter(h => {
      const sy = (h.startDate || '').slice(0, 4);
      const ey = (h.endDate || h.startDate || '').slice(0, 4);
      return sy === yearStr || ey === yearStr || (sy < yearStr && ey > yearStr);
    });
  }, [schoolHolidays, selectedYear]);

  const holidayCountForYear = useMemo(
    () => recordsForYear.filter(h => h.kind === 'holiday').length,
    [recordsForYear]
  );

  const closureCountForYear = useMemo(
    () => recordsForYear.filter(h => h.kind === 'closure').length,
    [recordsForYear]
  );

  const workingDaysSummary = useMemo(
    () => calculateWorkingDaysSummary(selectedYear, recordsForYear),
    [selectedYear, recordsForYear]
  );

  const availableTypeOptions = activeTab === 'holiday' ? HOLIDAY_CLASSIFICATIONS : CLOSURE_CATEGORIES;

  const filteredRecords = useMemo(() => {
    return recordsForYear
      .filter(r => r.kind === activeTab)
      .filter(r => typeFilter === 'ALL' || r.category === typeFilter)
      .sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
  }, [recordsForYear, activeTab, typeFilter]);

  const openCreateModal = (kind: HolidayEntryKind) => {
    const today = getLocalISODate();
    setEditingRecord(null);
    setModalMode(kind);
    setTitle('');
    setCategory(kind === 'closure' ? 'Weather Closure' : 'Public Holiday');
    setStartDate(today);
    setEndDate(today);
    setNotes('');
  };

  const openEditModal = (rec: SchoolHolidayRecord) => {
    setEditingRecord(rec);
    setModalMode(rec.kind);
    setTitle(rec.title);
    setCategory(rec.category);
    setStartDate(rec.startDate);
    setEndDate(rec.endDate || rec.startDate);
    setNotes(rec.notes || '');
  };

  const closeModal = () => {
    setModalMode(null);
    setEditingRecord(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalMode) return;
    if (!title.trim()) {
      addToast({
        type: 'warning',
        title: 'Title Required',
        message:
          modalMode === 'closure'
            ? 'Please enter the reason for school closure.'
            : 'Please enter the official holiday title.',
      });
      return;
    }
    if (!startDate) {
      addToast({
        type: 'warning',
        title: 'Start Date Required',
        message: 'Please select a valid start date.',
      });
      return;
    }

    const finalEnd = endDate && endDate >= startDate ? endDate : startDate;
    saveSchoolHoliday({
      id: editingRecord?.id,
      institutionId: editingRecord?.institutionId || currentInstitution.id,
      createdAt: editingRecord?.createdAt,
      kind: modalMode,
      title: title.trim(),
      category,
      startDate,
      endDate: finalEnd,
      notes: notes.trim(),
    });

    const savedYear = Number(startDate.slice(0, 4));
    if (Number.isFinite(savedYear) && savedYear >= 2020 && savedYear <= 2040) {
      setSelectedYear(savedYear);
    }
    setActiveTab(modalMode);
    setTypeFilter('ALL');
    closeModal();
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    deleteSchoolHoliday(deleteTarget.id);
    setDeleteTarget(null);
  };

  return (
    <div className="space-y-5 pb-10">
      {/* 1. Header, Actions & Filter Strip Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden">
        {/* Top Row: Title + Primary Actions */}
        <div className="p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-violet-50 dark:bg-violet-950/50 border border-violet-200/70 dark:border-violet-800/60 flex items-center justify-center text-violet-600 dark:text-violet-400 shrink-0 mt-0.5">
              <CalendarDays className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                Official Holidays &amp; School Closures
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                Holidays automatically exempt students from absence records and deduct from working day calculations.
              </p>
            </div>
          </div>

          {canManage && (
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => openCreateModal('holiday')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-violet-600 hover:bg-violet-700 shadow-xs transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
                <span>Add Holiday</span>
              </button>
              <button
                type="button"
                onClick={() => openCreateModal('closure')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 shadow-xs transition-colors cursor-pointer whitespace-nowrap"
              >
                <AlertTriangle className="w-4 h-4" />
                <span>Record Closure</span>
              </button>
            </div>
          )}
        </div>

        {/* Sub-Tabs & Year/Type Filters */}
        <div className="px-5 sm:px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/40 dark:bg-slate-900/60">
          <div className="flex items-center gap-2" role="tablist" aria-label="Holiday and closure categories">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'holiday'}
              onClick={() => {
                setActiveTab('holiday');
                setTypeFilter('ALL');
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                activeTab === 'holiday'
                  ? 'bg-violet-100 dark:bg-violet-950/70 text-violet-700 dark:text-violet-300'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              Academic Holidays ({holidayCountForYear})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'closure'}
              onClick={() => {
                setActiveTab('closure');
                setTypeFilter('ALL');
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                activeTab === 'closure'
                  ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              Emergency Closures ({closureCountForYear})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter by calendar year"
              value={selectedYear}
              onChange={e => setSelectedYear(Number(e.target.value))}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 cursor-pointer tabular-nums"
            >
              {availableYears.map(yr => (
                <option key={yr} value={yr}>
                  Year {yr}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by holiday or closure type"
              value={typeFilter}
              onChange={e => setTypeFilter(e.target.value)}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 cursor-pointer"
            >
              <option value="ALL">All Types</option>
              {availableTypeOptions.map(opt => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* 2. Academic Calculation Integrity Rules Callout & Live Working-Day Summary */}
      <div className="rounded-2xl border border-violet-200/80 dark:border-violet-900/60 bg-violet-50/50 dark:bg-violet-950/25 px-5 py-4 space-y-2.5">
        <div className="flex items-center gap-2 text-violet-900 dark:text-violet-200">
          <Sparkles className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
          <h2 className="text-xs sm:text-sm font-bold">Academic Calculation Integrity Rules</h2>
        </div>
        <p className="text-xs sm:text-[13px] text-violet-800/90 dark:text-violet-300/90 leading-relaxed">
          When dates fall under official holidays or school closures, students are protected from being counted absent. These days are automatically omitted from &ldquo;Total Working Days&rdquo; across all monthly, term, and annual attendance report generation.
        </p>
        <div className="pt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300 tabular-nums border-t border-violet-200/60 dark:border-violet-800/50">
          <span>
            <strong className="text-slate-900 dark:text-white font-semibold">
              {workingDaysSummary.totalWorkingDays}
            </strong>{' '}
            Net Working Days ({selectedYear})
          </span>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
          <span>
            <strong className="text-violet-700 dark:text-violet-300 font-semibold">
              {workingDaysSummary.deductedHolidayDays}
            </strong>{' '}
            Holiday Days Deducted
          </span>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
          <span>
            <strong className="text-amber-700 dark:text-amber-300 font-semibold">
              {workingDaysSummary.deductedClosureDays}
            </strong>{' '}
            Emergency Closure Days Deducted
          </span>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
          <span>
            {workingDaysSummary.weekendDays} Sundays Excluded
          </span>
        </div>
      </div>

      {/* 3. Holidays / Closures List Surface */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden">
        {filteredRecords.length === 0 ? (
          <div className="py-14 px-6 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
              <CalendarOff className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                No {activeTab === 'closure' ? 'Emergency Closures' : 'Academic Holidays'} Found for {selectedYear}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                {typeFilter !== 'ALL'
                  ? `No entries match "${typeFilter}" in ${selectedYear}. Switch to "All Types" or add a new record.`
                  : `Add an official ${activeTab === 'closure' ? 'emergency closure' : 'holiday'} so attendance reports automatically protect students and adjust working days.`}
              </p>
            </div>
            {canManage && (
              <button
                type="button"
                onClick={() => openCreateModal(activeTab)}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white cursor-pointer transition-colors ${
                  activeTab === 'closure'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-violet-600 hover:bg-violet-700'
                }`}
              >
                {activeTab === 'closure' ? (
                  <AlertTriangle className="w-3.5 h-3.5" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>{activeTab === 'closure' ? 'Record Emergency Closure' : 'Add Official Holiday'}</span>
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredRecords.map(rec => {
              const dayCount = countInclusiveHolidayDays(rec.startDate, rec.endDate);
              const isClosure = rec.kind === 'closure';
              return (
                <li
                  key={rec.id}
                  className="px-5 sm:px-6 py-4 flex items-start sm:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="flex items-start gap-4 min-w-0">
                    <div
                      className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                        isClosure
                          ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 border border-amber-200/70 dark:border-amber-800/50'
                          : 'bg-violet-50 dark:bg-violet-950/50 text-violet-600 dark:text-violet-400 border border-violet-200/70 dark:border-violet-800/50'
                      }`}
                    >
                      {isClosure ? (
                        <AlertTriangle className="w-5 h-5" />
                      ) : (
                        <CalendarDays className="w-5 h-5" />
                      )}
                    </div>

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                        <h3 className="text-sm sm:text-[15px] font-bold text-slate-900 dark:text-white">
                          {rec.title}
                        </h3>
                        <span
                          className={`text-xs font-semibold ${
                            isClosure
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-violet-700 dark:text-violet-400'
                          }`}
                        >
                          {rec.category}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 text-xs font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                        <span>{formatHolidayDateRange(rec.startDate, rec.endDate)}</span>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                        <span className="text-slate-500 dark:text-slate-400">
                          {dayCount === 1 ? '1 day' : `${dayCount} days`}
                        </span>
                      </div>

                      {rec.notes && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                          {rec.notes}
                        </p>
                      )}
                    </div>
                  </div>

                  {canManage && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(rec)}
                        title={`Edit ${rec.title}`}
                        aria-label={`Edit ${rec.title}`}
                        className="p-2 rounded-lg text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition-colors cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(rec)}
                        title={`Delete ${rec.title}`}
                        aria-label={`Delete ${rec.title}`}
                        className="p-2 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* 4. Add / Edit Official Holiday or Emergency Closure Modal */}
      {modalMode && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            modalMode === 'closure'
              ? editingRecord
                ? 'Edit Emergency Closure'
                : 'Record Emergency Closure'
              : editingRecord
                ? 'Edit Official Holiday'
                : 'Add Official Holiday'
          }
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={closeModal}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg overflow-hidden my-auto"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tracking-tight">
                {modalMode === 'closure'
                  ? editingRecord
                    ? 'Edit Emergency Closure'
                    : 'Record Emergency Closure'
                  : editingRecord
                    ? 'Edit Official Holiday'
                    : 'Add Official Holiday'}
              </h2>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div>
                <label htmlFor="holiday-title-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {modalMode === 'closure' ? 'Reason for Closure *' : 'Holiday Name / Title *'}
                </label>
                <input
                  id="holiday-title-input"
                  type="text"
                  required
                  maxLength={160}
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                  placeholder={
                    modalMode === 'closure'
                      ? 'e.g. Severe Fog & Cold Wave or Heavy Rainfall'
                      : 'e.g. Eid-ul-Fitr Holidays'
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500/30 focus:border-violet-500"
                />
              </div>

              <div>
                <label htmlFor="holiday-category-select" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {modalMode === 'closure' ? 'Closure Category' : 'Holiday Classification'}
                </label>
                <select
                  id="holiday-category-select"
                  value={category}
                  onChange={e =>
                    setCategory(e.target.value as HolidayClassification | ClosureCategory)
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500/30 focus:border-violet-500 cursor-pointer"
                >
                  {(modalMode === 'closure' ? CLOSURE_CATEGORIES : HOLIDAY_CLASSIFICATIONS).map(
                    opt => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    )
                  )}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="holiday-start-date" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Start Date *
                  </label>
                  <input
                    id="holiday-start-date"
                    type="date"
                    required
                    value={startDate}
                    onChange={e => {
                      const nextStart = e.target.value;
                      setStartDate(nextStart);
                      if (!endDate || endDate < nextStart) {
                        setEndDate(nextStart);
                      }
                    }}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-violet-500/30 focus:border-violet-500"
                  />
                </div>
                <div>
                  <label htmlFor="holiday-end-date" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {modalMode === 'closure' ? 'End Date *' : 'End Date * (Single or Range)'}
                  </label>
                  <input
                    id="holiday-end-date"
                    type="date"
                    required
                    min={startDate || undefined}
                    value={endDate}
                    onChange={e => setEndDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-violet-500/30 focus:border-violet-500"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="holiday-notes-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {modalMode === 'closure' ? 'Official Details' : 'Notes / Circular Reference'}
                </label>
                <textarea
                  id="holiday-notes-input"
                  rows={3}
                  maxLength={600}
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder={
                    modalMode === 'closure'
                      ? 'e.g. Ordered by District Administration'
                      : 'e.g. Government gazette notification ref #104'
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500/30 focus:border-violet-500 resize-y"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={closeModal}
                  className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-bold text-white shadow-xs transition-colors cursor-pointer ${
                    modalMode === 'closure'
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-violet-600 hover:bg-violet-700'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    {modalMode === 'closure'
                      ? editingRecord
                        ? 'Update Closure'
                        : 'Log Closure'
                      : editingRecord
                        ? 'Update Holiday'
                        : 'Save Holiday'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 5. In-App Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Delete holiday or closure confirmation"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-6 space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/60 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Delete {deleteTarget.kind === 'closure' ? 'Emergency Closure' : 'Official Holiday'}?
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                  Are you sure you want to remove{' '}
                  <strong className="text-slate-900 dark:text-white">{deleteTarget.title}</strong> (
                  {formatHolidayDateRange(deleteTarget.startDate, deleteTarget.endDate)})? These dates will be restored to regular working days.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 cursor-pointer"
              >
                Delete Record
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
