import React from 'react';
import { useEMS } from '../../context/EMSContext';
import { useAuth } from '../../context/AuthContext';
import {
  LayoutDashboard,
  GraduationCap,
  Users2,
  CalendarDays,
  CheckCircle,
  CreditCard,
  FileSpreadsheet,
  History,
  ShieldCheck,
  Building,
  User,
  ChevronLeft,
  ChevronRight,
  BookOpen,
  Building2,
  FilePenLine,
  CalendarOff,
  BarChart3,
} from 'lucide-react';

import { canAccessModule, hasAdminBadge } from '../../utils/rbac';

interface SidebarProps {
  activeModule: string;
  onNavigate: (module: string) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeModule,
  onNavigate,
  collapsed,
  onToggleCollapse,
}) => {
  const { currentRole, currentInstitution, institutions } = useEMS();
  const { userProfile } = useAuth();
  const activeInstitutionsCount = institutions.filter(i => i.status === 'active').length;
  const hasAdminAuthority = hasAdminBadge({
    role: currentRole,
    authorities: userProfile?.authorities,
  });

  const getNavItems = () => {
    switch (currentRole) {
      case 'super_admin':
        return [
          { id: 'super_admin', label: 'Platform Overview', icon: ShieldCheck, badge: 'Multi-Tenant' },
          { id: 'institutions', label: 'Institutions Directory', icon: Building, badge: `${activeInstitutionsCount} Active` },
          { id: 'audit_trail', label: 'Platform Audit Logs', icon: History },
        ];

      case 'registrar':
        return [
          ...(hasAdminAuthority
            ? [{ id: 'dashboard', label: 'Admin Dashboard', icon: LayoutDashboard }]
            : []),
          { id: 'students', label: 'Admissions & Directory', icon: GraduationCap, badge: 'Active' },
          ...(hasAdminAuthority
            ? [
                { id: 'classes', label: 'Classes & Sections', icon: BookOpen },
                { id: 'fees', label: 'Fee & Financial Management', icon: CreditCard },
              ]
            : []),
          { id: 'attendance', label: 'Smart Attendance', icon: CheckCircle },
          { id: 'attendance_reports', label: 'Attendance Reports', icon: BarChart3 },
          { id: 'timetable', label: 'Class Schedules', icon: CalendarDays },
          { id: 'audit_trail', label: 'Admissions Audit Trail', icon: History },
        ];

      case 'teacher':
        return [
          ...(hasAdminAuthority
            ? [{ id: 'dashboard', label: 'Admin Dashboard', icon: LayoutDashboard }]
            : []),
          { id: 'attendance', label: 'Smart Attendance', icon: CheckCircle, badge: 'Daily' },
          { id: 'attendance_reports', label: 'Attendance Reports', icon: BarChart3 },
          { id: 'students', label: 'My Class Rosters', icon: GraduationCap },
          ...(hasAdminAuthority
            ? [
                { id: 'classes', label: 'Classes & Sections', icon: BookOpen },
                { id: 'fees', label: 'Fee & Financial Management', icon: CreditCard },
              ]
            : []),
          { id: 'timetable', label: 'Faculty Timetable', icon: CalendarDays },
          { id: 'exams', label: 'Marks & Grading Entry', icon: FileSpreadsheet, badge: 'Active' },
        ];

      case 'student':
      case 'parent':
        return [
          { id: 'portal', label: currentRole === 'student' ? 'My Student Portal' : 'Parent Family Portal', icon: User, badge: 'Personal' },
          { id: 'timetable', label: 'Class Timetable', icon: CalendarDays },
          { id: 'exams', label: 'Report Cards & Results', icon: FileSpreadsheet },
          { id: 'fees', label: 'Fee Invoices & Receipts', icon: CreditCard },
        ];

      case 'finance_officer':
        return [
          { id: 'fees', label: 'Fee & Financial Management', icon: CreditCard, badge: 'Core' },
          { id: 'attendance', label: 'Smart Attendance', icon: CheckCircle },
          { id: 'students', label: 'Student Directory', icon: GraduationCap },
          { id: 'audit_trail', label: 'Financial Audit Trail', icon: History },
        ];

      case 'institution_admin':
      default:
        return [
          { id: 'dashboard', label: 'Admin Dashboard', icon: LayoutDashboard },
          { id: 'classes', label: 'Classes & Sections', icon: BookOpen },
          { id: 'students', label: 'Students Directory', icon: GraduationCap, badge: 'Directory' },
          { id: 'staff', label: 'Teachers & Staff', icon: Users2 },
          { id: 'timetable', label: 'Timetable Scheduling', icon: CalendarDays },
          { id: 'attendance', label: 'Smart Attendance', icon: CheckCircle },
          { id: 'attendance_reports', label: 'Attendance Reports', icon: BarChart3 },
          { id: 'fees', label: 'Fee & Financial Management', icon: CreditCard },
          { id: 'exams', label: 'Exams & Grading Rules', icon: FileSpreadsheet },
          { id: 'holidays_closures', label: 'Holidays & Closures', icon: CalendarOff },
          { id: 'institution_profile', label: 'Institution Profile', icon: Building2 },
          { id: 'document_designer', label: 'Document Designer', icon: FilePenLine },
          { id: 'audit_trail', label: 'Real-Time Audit Trail', icon: History },
        ];
    }
  };

  const navItems = getNavItems().filter(item =>
    canAccessModule(item.id, { role: currentRole, authorities: userProfile?.authorities })
  );

  return (
    <aside
      className={`hidden lg:flex flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 transition-all duration-300 relative select-none ${
        collapsed ? 'w-20' : 'w-64'
      }`}
    >
      {/* Institution Mini Badge on Sidebar */}
      {!collapsed ? (
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/50">
          <div className="text-[10px] uppercase font-bold text-slate-400 dark:text-slate-500 tracking-wider">
            {currentRole === 'super_admin' ? 'Cloud Platform Engine' : 'Active Institution'}
          </div>
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate mt-0.5">
            {currentRole === 'super_admin' ? 'Grafino Multi-Tenant Core' : currentInstitution.name}
          </div>
        </div>
      ) : (
        <div className="py-4 flex justify-center border-b border-slate-100 dark:border-slate-800">
          <Building className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
        </div>
      )}

      {/* Navigation Links */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {navItems.map(item => {
          const isActive = activeModule === item.id;
          const Icon = item.icon;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-all group cursor-pointer ${
                isActive
                  ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-500/20 font-semibold'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100/80 dark:hover:bg-slate-800/80'
              }`}
              title={collapsed ? item.label : undefined}
            >
              <Icon
                className={`w-4 h-4 shrink-0 transition-transform ${
                  isActive ? 'text-white' : 'text-slate-500 dark:text-slate-400 group-hover:text-indigo-600 dark:group-hover:text-indigo-400'
                }`}
              />
              {!collapsed && (
                <div className="flex-1 flex items-center justify-between min-w-0">
                  <span className="truncate">{item.label}</span>
                  {item.badge && (
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-100 dark:border-indigo-800/60'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </div>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom Collapse Toggle */}
      <div className="p-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
        {!collapsed && (
          <div className="text-[11px] text-slate-400 dark:text-slate-500 font-mono">
            v2.6 Commercial
          </div>
        )}
        <button
          type="button"
          onClick={onToggleCollapse}
          className="p-1.5 rounded-lg text-slate-400 dark:text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors mx-auto lg:mx-0 cursor-pointer"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>
    </aside>
  );
};
