import React, { useState, useMemo, useEffect } from 'react';
import { useEMS } from '../../context/EMSContext';
import { useAuth } from '../../context/AuthContext';
import { canAccessModule } from '../../utils/rbac';
import { filterStudentPersonalFeeInvoices, formatPKR, resolveLoggedInStudent } from '../../utils/academicCalculations';
import { Search, GraduationCap, FileText, ArrowRight, X } from 'lucide-react';

interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate: (module: string, entityId?: string) => void;
}

interface FlatSearchItem {
  key: string;
  group: 'Students' | 'Staff & Faculty' | 'Classes' | 'Financial Invoices';
  title: string;
  subtitle: string;
  avatar?: string;
  avatarTone?: 'indigo' | 'teal';
  icon?: 'class' | 'invoice';
  targetModule: string;
  entityId?: string;
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({ isOpen, onClose, onNavigate }) => {
  const { students, staff, classes, feeInvoices, currentRole, currentInstitution } = useEMS();
  const { userProfile } = useAuth();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  const rbacCtx = useMemo(
    () => ({ role: currentRole, authorities: userProfile?.authorities }),
    [currentRole, userProfile?.authorities]
  );

  const isStudentOrParent = currentRole === 'student' || currentRole === 'parent';

  // Scope collections strictly by active tenant & role privacy boundaries
  const scopedData = useMemo(() => {
    const instId = currentInstitution?.id;
    const tenantStudents =
      currentRole === 'super_admin'
        ? students
        : instId
          ? students.filter(s => s.institutionId === instId)
          : [];
    const tenantStaff =
      currentRole === 'super_admin'
        ? staff
        : instId
          ? staff.filter(st => st.institutionId === instId)
          : [];
    const tenantClasses =
      currentRole === 'super_admin'
        ? classes
        : instId
          ? classes.filter(c => c.institutionId === instId)
          : [];
    const tenantInvoices =
      currentRole === 'super_admin'
        ? feeInvoices
        : instId
          ? feeInvoices.filter(inv => inv.institutionId === instId)
          : [];

    if (isStudentOrParent) {
      const linkedSet = new Set<string>(
        (userProfile?.linkedStudentIds || []).map(id => id.trim().toLowerCase())
      );
      const userEmailNorm = (userProfile?.email || '').trim().toLowerCase();
      const activeStu = resolveLoggedInStudent(tenantStudents, userProfile);
      const ownStudents = tenantStudents.filter(
        s =>
          (activeStu && s.id === activeStu.id) ||
          linkedSet.has(s.id.toLowerCase()) ||
          linkedSet.has(s.rollId.toLowerCase()) ||
          (currentRole === 'parent' &&
            Boolean(userEmailNorm) &&
            (s.guardian?.email || '').trim().toLowerCase() === userEmailNorm)
      );
      const ownStudentIds = new Set(ownStudents.map(s => s.id));
      const ownRollIds = new Set(ownStudents.map(s => s.rollId.toLowerCase()));
      const personalViaHelper = filterStudentPersonalFeeInvoices(tenantInvoices, activeStu, userProfile);
      const personalMap = new Map(personalViaHelper.map(inv => [inv.id, inv]));
      tenantInvoices.forEach(inv => {
        if (
          ownStudentIds.has(inv.studentId) ||
          (inv.rollId && ownRollIds.has(inv.rollId.toLowerCase()))
        ) {
          personalMap.set(inv.id, inv);
        }
      });
      const ownInvoices = Array.from(personalMap.values());
      const ownClassNames = new Set(ownStudents.map(s => s.className.toLowerCase()));
      const ownClasses = tenantClasses.filter(c => ownClassNames.has(c.name.toLowerCase()));
      return {
        students: ownStudents,
        staff: [], // Students & parents cannot search internal faculty directory
        classes: ownClasses,
        invoices: ownInvoices,
      };
    }

    return {
      students: canAccessModule('students', rbacCtx) ? tenantStudents : [],
      staff: canAccessModule('staff', rbacCtx) ? tenantStaff : [],
      classes: canAccessModule('classes', rbacCtx) || canAccessModule('students', rbacCtx) ? tenantClasses : [],
      invoices: canAccessModule('fees', rbacCtx) ? tenantInvoices : [],
    };
  }, [
    students,
    staff,
    classes,
    feeInvoices,
    currentRole,
    currentInstitution?.id,
    isStudentOrParent,
    userProfile,
    rbacCtx,
  ]);

  const flatResults = useMemo<FlatSearchItem[]>(() => {
    const q = query.toLowerCase().trim();
    if (!q) return [];

    const items: FlatSearchItem[] = [];

    scopedData.students
      .filter(
        s =>
          s.fullName.toLowerCase().includes(q) ||
          s.rollId.toLowerCase().includes(q) ||
          s.className.toLowerCase().includes(q)
      )
      .slice(0, 4)
      .forEach(s => {
        items.push({
          key: `stu-${s.id}`,
          group: 'Students',
          title: s.fullName,
          subtitle: `${s.rollId} • ${s.className} (Sec ${s.section})`,
          avatar: s.fullName.charAt(0).toUpperCase(),
          avatarTone: 'indigo',
          targetModule: isStudentOrParent ? 'portal' : 'students',
          entityId: s.id,
        });
      });

    scopedData.staff
      .filter(
        st =>
          st.fullName.toLowerCase().includes(q) ||
          st.staffId.toLowerCase().includes(q) ||
          st.department.toLowerCase().includes(q) ||
          st.designation.toLowerCase().includes(q)
      )
      .slice(0, 3)
      .forEach(st => {
        items.push({
          key: `stf-${st.id}`,
          group: 'Staff & Faculty',
          title: st.fullName,
          subtitle: `${st.staffId} • ${st.designation} (${st.department})`,
          avatar: st.fullName.charAt(0).toUpperCase(),
          avatarTone: 'teal',
          targetModule: 'staff',
          entityId: st.id,
        });
      });

    scopedData.classes
      .filter(
        c =>
          c.name.toLowerCase().includes(q) ||
          (c.program || '').toLowerCase().includes(q) ||
          (c.classTeacherName || '').toLowerCase().includes(q)
      )
      .slice(0, 3)
      .forEach(c => {
        items.push({
          key: `cls-${c.id}`,
          group: 'Classes',
          title: c.name,
          subtitle: `${c.program} • Room: ${c.room}`,
          icon: 'class',
          targetModule: canAccessModule('classes', rbacCtx) ? 'classes' : isStudentOrParent ? 'timetable' : 'students',
        });
      });

    scopedData.invoices
      .filter(
        i =>
          i.invoiceNumber.toLowerCase().includes(q) ||
          i.studentName.toLowerCase().includes(q) ||
          i.category.toLowerCase().includes(q)
      )
      .slice(0, 3)
      .forEach(inv => {
        items.push({
          key: `inv-${inv.id}`,
          group: 'Financial Invoices',
          title: `${inv.invoiceNumber} • ${inv.studentName}`,
          subtitle: `${inv.category} • ${formatPKR(inv.netAmount)} (${inv.status})`,
          icon: 'invoice',
          targetModule: 'fees',
        });
      });

    return items;
  }, [query, scopedData, isStudentOrParent, rbacCtx]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, isOpen]);

  // Keyboard navigation: ESC, ArrowDown, ArrowUp, Enter
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (flatResults.length === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex(prev => (prev + 1) % flatResults.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex(prev => (prev - 1 + flatResults.length) % flatResults.length);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const chosen = flatResults[selectedIndex];
        if (chosen) {
          onNavigate(chosen.targetModule, chosen.entityId);
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, flatResults, selectedIndex, onNavigate]);

  if (!isOpen) return null;

  const groups: FlatSearchItem['group'][] = ['Students', 'Staff & Faculty', 'Classes', 'Financial Invoices'];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Global search"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-start justify-center pt-16 sm:pt-24 px-4 p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <Search className="w-5 h-5 text-slate-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={
              isStudentOrParent
                ? 'Search your classes and personal fee invoices...'
                : 'Search campus students, staff, classes, and invoices...'
            }
            className="w-full text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none bg-transparent"
          />
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-md cursor-pointer"
            aria-label="Close search"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-2 divide-y divide-slate-100 dark:divide-slate-800">
          {query.trim() === '' ? (
            <div className="p-8 text-center text-xs text-slate-400 dark:text-slate-500">
              {isStudentOrParent
                ? 'Type to search your personal academic and fee records.'
                : 'Type to search records within your active institution.'}
            </div>
          ) : flatResults.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400 dark:text-slate-500">
              No matching authorized records found for "{query}".
            </div>
          ) : (
            groups.map(groupName => {
              const groupItems = flatResults.filter(i => i.group === groupName);
              if (groupItems.length === 0) return null;
              return (
                <div key={groupName} className="py-2">
                  <div className="px-3 py-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                    {groupName}
                  </div>
                  {groupItems.map(item => {
                    const globalIdx = flatResults.findIndex(f => f.key === item.key);
                    const isHighlighted = globalIdx === selectedIndex;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onMouseEnter={() => setSelectedIndex(globalIdx)}
                        onClick={() => {
                          onNavigate(item.targetModule, item.entityId);
                          onClose();
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2 text-left rounded-lg transition-colors text-xs group cursor-pointer ${
                          isHighlighted
                            ? 'bg-indigo-50 dark:bg-indigo-950/60'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/80'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          {item.avatar ? (
                            <div
                              className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs border ${
                                item.avatarTone === 'teal'
                                  ? 'bg-teal-50 dark:bg-teal-950/60 border-teal-100 dark:border-teal-800/60 text-teal-700 dark:text-teal-300'
                                  : 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-100 dark:border-indigo-800/60 text-indigo-700 dark:text-indigo-300'
                              }`}
                            >
                              {item.avatar}
                            </div>
                          ) : item.icon === 'class' ? (
                            <GraduationCap className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                          ) : (
                            <FileText className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                          )}
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                              {item.title}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {item.subtitle}
                            </div>
                          </div>
                        </div>
                        <ArrowRight className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors" />
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>Use ↑ ↓ and Enter to navigate</span>
          <span className="font-mono">ESC to exit</span>
        </div>
      </div>
    </div>
  );
};
