import React from 'react';
import { useEMS } from '../../context/EMSContext';
import { useAuth } from '../../context/AuthContext';
import { canAccessModule, hasAdminBadge } from '../../utils/rbac';
import {
  LayoutDashboard,
  GraduationCap,
  CalendarDays,
  CreditCard,
  X,
  Building,
  Users2,
  CheckCircle,
  FileSpreadsheet,
  History,
  ShieldCheck,
  User,
  Sun,
  Moon,
  BookOpen,
  Building2,
  FilePenLine,
  CalendarOff,
  BarChart3,
} from 'lucide-react';

interface MobileNavProps {
  isOpen: boolean;
  onClose: () => void;
  activeModule: string;
  onNavigate: (module: string) => void;
}

export const MobileNav: React.FC<MobileNavProps> = ({
  isOpen,
  onClose,
  activeModule,
  onNavigate,
}) => {
  const { currentRole, currentInstitution, isDarkMode, toggleDarkMode } = useEMS();
  const { userProfile } = useAuth();
  const rbacCtx = { role: currentRole, authorities: userProfile?.authorities };

  const getBottomNavItems = () => {
    if (currentRole === 'super_admin') {
      return [
        { id: 'super_admin', label: 'Platform', icon: ShieldCheck },
        { id: 'institutions', label: 'Campuses', icon: Building },
        { id: 'audit_trail', label: 'Audit', icon: History },
      ];
    }
    if (currentRole === 'student' || currentRole === 'parent') {
      return [
        { id: 'portal', label: 'Overview', icon: User },
        { id: 'timetable', label: 'Schedule', icon: CalendarDays },
        { id: 'exams', label: 'Report', icon: FileSpreadsheet },
        { id: 'fees', label: 'Fees', icon: CreditCard },
      ];
    }
    const isDualAdmin = hasAdminBadge(rbacCtx);
    if (currentRole === 'teacher') {
      return isDualAdmin
        ? [
            { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
            { id: 'attendance', label: 'Attendance', icon: CheckCircle },
            { id: 'students', label: 'Students', icon: GraduationCap },
            { id: 'exams', label: 'Marks', icon: FileSpreadsheet },
          ]
        : [
            { id: 'attendance', label: 'Attendance', icon: CheckCircle },
            { id: 'students', label: 'Students', icon: GraduationCap },
            { id: 'timetable', label: 'Schedule', icon: CalendarDays },
            { id: 'exams', label: 'Marks', icon: FileSpreadsheet },
          ];
    }
    if (currentRole === 'registrar') {
      return isDualAdmin
        ? [
            { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
            { id: 'students', label: 'Admissions', icon: GraduationCap },
            { id: 'attendance', label: 'Attendance', icon: CheckCircle },
            { id: 'audit_trail', label: 'Audit', icon: History },
          ]
        : [
            { id: 'students', label: 'Admissions', icon: GraduationCap },
            { id: 'attendance', label: 'Attendance', icon: CheckCircle },
            { id: 'timetable', label: 'Schedule', icon: CalendarDays },
            { id: 'audit_trail', label: 'Audit', icon: History },
          ];
    }
    if (currentRole === 'finance_officer') {
      return isDualAdmin
        ? [
            { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
            { id: 'fees', label: 'Ledger', icon: CreditCard },
            { id: 'students', label: 'Students', icon: GraduationCap },
            { id: 'audit_trail', label: 'Audit', icon: History },
          ]
        : [
            { id: 'fees', label: 'Ledger', icon: CreditCard },
            { id: 'attendance', label: 'Attendance', icon: CheckCircle },
            { id: 'students', label: 'Students', icon: GraduationCap },
            { id: 'audit_trail', label: 'Audit', icon: History },
          ];
    }

    return [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'students', label: 'Students', icon: GraduationCap },
      { id: 'attendance', label: 'Attendance', icon: CheckCircle },
      { id: 'fees', label: 'Financials', icon: CreditCard },
    ];
  };

  const bottomItems = getBottomNavItems().filter(m => canAccessModule(m.id, rbacCtx));

  const allModules = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'classes', label: 'Classes & Sections', icon: BookOpen },
    { id: 'super_admin', label: 'Super Admin Platform', icon: ShieldCheck },
    { id: 'institutions', label: 'Institutions Directory', icon: Building },
    { id: 'portal', label: 'My Personal Portal', icon: User },
    { id: 'students', label: 'Students & 360° Profiles', icon: GraduationCap },
    { id: 'staff', label: 'Faculty & Staff Directory', icon: Users2 },
    { id: 'timetable', label: 'Timetable & Scheduling', icon: CalendarDays },
    { id: 'attendance', label: 'Smart Attendance', icon: CheckCircle },
    { id: 'attendance_reports', label: 'Attendance Reports & Analytics', icon: BarChart3 },
    { id: 'fees', label: 'Fee & Financial Management', icon: CreditCard },
    { id: 'exams', label: 'Exams, Marks & Report Cards', icon: FileSpreadsheet },
    { id: 'holidays_closures', label: 'Holidays & School Closures', icon: CalendarOff },
    { id: 'institution_profile', label: 'Institution Profile & Branding', icon: Building2 },
    { id: 'document_designer', label: 'Document & PDF Designer', icon: FilePenLine },
    { id: 'audit_trail', label: 'Real-Time Audit Trail', icon: History },
  ];

  const allowedModules = allModules.filter(m => canAccessModule(m.id, rbacCtx));

  return (
    <>
      {/* 1. Slide-over Mobile Drawer */}
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation drawer"
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm lg:hidden flex"
          onClick={onClose}
        >
          <div
            className="w-4/5 max-w-xs bg-white dark:bg-slate-900 h-full shadow-2xl flex flex-col overflow-hidden animate-in slide-in-from-left duration-200"
            onClick={e => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center font-bold text-white text-sm">
                  G
                </div>
                <div>
                  <div className="font-bold text-sm tracking-tight">GRAFINO EMS</div>
                  <div className="text-[10px] text-slate-400 truncate max-w-[170px]">
                    {currentInstitution.name}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Body */}
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              <div className="text-[10px] uppercase font-bold text-slate-400 dark:text-slate-500 px-3 py-1.5">
                Menu Modules
              </div>
              {allowedModules.map(item => {
                const isActive = activeModule === item.id;
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onNavigate(item.id);
                      onClose();
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors ${
                      isActive
                        ? 'bg-indigo-600 text-white shadow-sm font-semibold'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Drawer Footer with Theme Toggle */}
            <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-[11px] text-slate-500 dark:text-slate-400 space-y-2.5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    Role: <span className="capitalize">{currentRole.replace('_', ' ')}</span>
                  </div>
                  <div className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
                    Grafino EMS v2.6
                  </div>
                </div>
                <button
                  type="button"
                  onClick={toggleDarkMode}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer shadow-xs"
                >
                  {isDarkMode ? (
                    <>
                      <Sun className="w-3.5 h-3.5 text-amber-400" />
                      <span>Light</span>
                    </>
                  ) : (
                    <>
                      <Moon className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Dark</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. Persistent 4-Item Bottom Navigation Bar (Mobile Viewport Only) */}
      <nav
        aria-label="Mobile bottom navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-2 py-1.5 flex items-center justify-around shadow-lg"
      >
        {bottomItems.map(item => {
          const isActive = activeModule === item.id;
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`flex flex-col items-center justify-center min-w-[64px] min-h-[44px] px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                isActive ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
              }`}
            >
              <Icon className={`w-5 h-5 ${isActive ? 'stroke-[2.5]' : 'stroke-2'}`} />
              <span className={`text-[10px] mt-0.5 ${isActive ? 'font-bold' : 'font-medium'}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </>
  );
};
