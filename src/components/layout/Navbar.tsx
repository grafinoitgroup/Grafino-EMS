import React, { useState, useRef, useEffect, useMemo } from 'react';
import { useEMS } from '../../context/EMSContext';
import {
  Search,
  Bell,
  ChevronDown,
  Check,
  Menu,
  Sun,
  Moon,
  LogIn,
  LogOut,
  KeyRound,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getDefaultModuleForRole } from '../../utils/rbac';

interface NavbarProps {
  onOpenMobileMenu: () => void;
  onOpenSearch: () => void;
  activeModule: string;
  onNavigate: (module: string) => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  onOpenMobileMenu,
  onOpenSearch,
  onNavigate,
}) => {
  const {
    currentRole,
    setCurrentRole,
    currentInstitution,
    notices,
    isDarkMode,
    toggleDarkMode,
  } = useEMS();

  const {
    userProfile,
    openAuthModal,
    openChangePasswordModal,
    logOut,
  } = useAuth();

  const [notifDropdownOpen, setNotifDropdownOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [unreadNotifs, setUnreadNotifs] = useState(0);

  const notifRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);

  const scopedNotices = useMemo(() => {
    if (currentRole === 'super_admin') return notices;
    return notices.filter(
      n => !n.institutionId || n.institutionId === currentInstitution?.id
    );
  }, [notices, currentRole, currentInstitution?.id]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifDropdownOpen(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);



  return (
    <header className="sticky top-0 z-30 bg-slate-900 border-b border-slate-800 text-white shadow-md">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2 sm:gap-4">
        {/* Left: Mobile hamburger + Brand logo & Institution switcher */}
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="lg:hidden p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 focus:outline-none"
            aria-label="Open navigation menu"
          >
            <Menu className="w-5 h-5" />
          </button>

          {/* Logo */}
          <div
            onClick={() => onNavigate(getDefaultModuleForRole(currentRole))}
            className="flex items-center gap-2.5 cursor-pointer select-none"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-indigo-600 to-indigo-500 flex items-center justify-center font-bold text-white shadow-inner">
              G
            </div>
            <div className="hidden min-[420px]:block">
              <div className="flex items-center gap-1.5 leading-none">
                <span className="font-bold tracking-tight text-sm text-white">GRAFINO</span>
                <span className="text-[10px] uppercase font-semibold px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
                  EMS
                </span>
              </div>
              <div className="text-[10px] text-slate-400 leading-tight mt-0.5">Education Management</div>
            </div>
          </div>

        </div>

        {/* Center / Right: Search trigger + Notification + Theme + Profile */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Search trigger */}
          <button
            type="button"
            onClick={onOpenSearch}
            className="flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700/70 border border-slate-700/80 text-xs text-slate-300 transition-colors cursor-pointer"
            aria-label="Open search"
          >
            <Search className="w-3.5 h-3.5 text-slate-400" />
            <span className="hidden md:inline text-slate-400">Quick search...</span>
            <kbd className="hidden md:inline-block text-[10px] bg-slate-900 px-1.5 py-0.5 rounded text-slate-400 font-mono border border-slate-700">
              ⌘K
            </kbd>
          </button>

          {/* Notifications Center */}
          <div className="relative" ref={notifRef}>
            <button
              type="button"
              onClick={() => {
                setNotifDropdownOpen(prev => !prev);
                setUnreadNotifs(0);
              }}
              className="relative p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 border border-slate-700/60 transition-colors"
              aria-label="Notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifs > 0 && (
                <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
              )}
            </button>

            {notifDropdownOpen && (
              <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl p-3 z-50 text-xs divide-y divide-slate-800">
                <div className="flex items-center justify-between pb-2">
                  <span className="font-semibold text-slate-200">Campus Bulletins &amp; Alerts</span>
                  <span className="text-[10px] text-slate-400 font-mono">Campus Sync</span>
                </div>
                <div className="py-2 space-y-2 max-h-72 overflow-y-auto">
                  {scopedNotices.length === 0 ? (
                    <div className="py-4 text-center text-slate-400">No active campus bulletins.</div>
                  ) : (
                    scopedNotices.slice(0, 5).map(n => (
                      <div key={n.id} className="p-2.5 rounded-lg bg-slate-800/60 border border-slate-700/50">
                        <div className="flex items-center justify-between text-[11px] font-medium text-indigo-300">
                          <span>{n.category}</span>
                          <span className="text-slate-400 text-[10px]">{n.publishedDate}</span>
                        </div>
                        <div className="font-semibold text-slate-200 mt-1">{n.title}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5 line-clamp-2">{n.content}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Theme Toggle: Dark / Light Mode */}
          <button
            type="button"
            onClick={toggleDarkMode}
            className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 border border-slate-700/60 transition-colors cursor-pointer flex items-center justify-center"
            title={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            {isDarkMode ? (
              <Sun className="w-4 h-4 text-amber-400 hover:text-amber-300 transition-transform hover:rotate-45" />
            ) : (
              <Moon className="w-4 h-4 text-indigo-300 hover:text-indigo-200 transition-transform hover:-rotate-12" />
            )}
          </button>

          {/* FIREBASE AUTH USER SECTION */}
          {userProfile ? (
            <div className="relative" ref={userMenuRef}>
              <button
                type="button"
                onClick={() => setUserMenuOpen(prev => !prev)}
                className="flex items-center gap-2 p-1 pl-1.5 pr-2.5 rounded-xl bg-slate-800/90 hover:bg-slate-700/80 border border-slate-700 text-xs transition-colors cursor-pointer group"
                aria-label="User account menu"
              >
                <div className="w-7 h-7 rounded-lg bg-indigo-600 text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-sm relative">
                  {(userProfile.displayName || userProfile.email || 'U').charAt(0).toUpperCase()}
                  <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-slate-900" />
                </div>
                <div className="text-left hidden sm:block max-w-[140px] truncate">
                  <div className="font-semibold text-white text-xs truncate">
                    {userProfile.displayName || userProfile.email?.split('@')[0]}
                  </div>
                  <div className="text-[10px] text-emerald-400 font-mono uppercase tracking-wider truncate">
                    {userProfile.authorities && userProfile.authorities.length > 1
                      ? userProfile.authorities.join(' + ')
                      : userProfile.role.replace('_', ' ')}
                  </div>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 group-hover:text-white shrink-0" />
              </button>

              {userMenuOpen && (
                <div className="absolute right-0 mt-2 w-72 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl p-3 z-50 text-xs">
                  {/* Account Header */}
                  <div className="pb-3 border-b border-slate-800">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white font-bold text-sm flex items-center justify-center shrink-0">
                        {(userProfile.displayName || userProfile.email || 'U').charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-white truncate text-sm">
                          {userProfile.displayName}
                        </div>
                        <div className="text-slate-400 text-xs truncate">{userProfile.email}</div>
                      </div>
                    </div>

                    <div className="mt-2.5 flex items-center justify-between text-[11px] pt-2 border-t border-slate-800/80">
                      <span className="text-slate-400">Authority:</span>
                      <span className="px-2 py-0.5 rounded-full font-semibold bg-emerald-950/80 text-emerald-400 border border-emerald-800/80 uppercase">
                        {userProfile.role === 'student'
                          ? 'Student (View Only)'
                          : userProfile.authorities && userProfile.authorities.length > 0
                            ? userProfile.authorities.join(' + ')
                            : userProfile.role.replace('_', ' ')}
                      </span>
                    </div>
                    {userProfile.loginId && (
                      <div className="mt-1 flex items-center justify-between text-[11px]">
                        <span className="text-slate-400">
                          {userProfile.role === 'student' ? 'Student ID:' : 'Login ID:'}
                        </span>
                        <span className="font-mono text-indigo-300 font-bold">
                          {userProfile.loginId}
                        </span>
                      </div>
                    )}
                    {userProfile.studentId && !userProfile.loginId && (
                      <div className="mt-1 flex items-center justify-between text-[11px]">
                        <span className="text-slate-400">Student ID:</span>
                        <span className="font-mono text-indigo-300 font-bold">
                          {userProfile.studentId}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Dual Authority Workspace Switcher if user has multiple authorities (e.g. Teacher + Admin) */}
                  {userProfile.authorities && userProfile.authorities.length > 1 && (
                    <div className="py-2 border-b border-slate-800 space-y-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1 mb-1">
                        Active Authority Mode
                      </div>
                      {userProfile.authorities.includes('admin') && (
                        <button
                          type="button"
                          onClick={() => {
                            setCurrentRole('institution_admin');
                            setUserMenuOpen(false);
                          }}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between text-xs transition-colors cursor-pointer ${
                            currentRole === 'institution_admin'
                              ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/40 font-semibold'
                              : 'text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          <span>Institutional Admin Mode</span>
                          {currentRole === 'institution_admin' && <Check className="w-3.5 h-3.5 text-indigo-400" />}
                        </button>
                      )}
                      {userProfile.authorities.includes('teacher') && (
                        <button
                          type="button"
                          onClick={() => {
                            setCurrentRole('teacher');
                            setUserMenuOpen(false);
                          }}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between text-xs transition-colors cursor-pointer ${
                            currentRole === 'teacher'
                              ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/40 font-semibold'
                              : 'text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          <span>Teacher / Faculty Mode</span>
                          {currentRole === 'teacher' && <Check className="w-3.5 h-3.5 text-indigo-400" />}
                        </button>
                      )}
                      {userProfile.authorities.includes('staff') && (
                        <button
                          type="button"
                          onClick={() => {
                            setCurrentRole('registrar');
                            setUserMenuOpen(false);
                          }}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between text-xs transition-colors cursor-pointer ${
                            currentRole === 'registrar'
                              ? 'bg-indigo-600/20 text-indigo-300 border border-indigo-500/40 font-semibold'
                              : 'text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          <span>Admin Staff / Registrar Mode</span>
                          {currentRole === 'registrar' && <Check className="w-3.5 h-3.5 text-indigo-400" />}
                        </button>
                      )}
                    </div>
                  )}

                  {/* Actions */}
                  <div className="py-2 space-y-1">
                    {userProfile.role !== 'student' && (
                      <button
                        type="button"
                        onClick={() => {
                          setUserMenuOpen(false);
                          openChangePasswordModal();
                        }}
                        className="w-full text-left p-2 rounded-lg hover:bg-slate-800 text-slate-200 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <KeyRound className="w-4 h-4 text-indigo-400" />
                        <span>Change / Update Password</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setUserMenuOpen(false);
                        logOut();
                      }}
                      className="w-full text-left p-2 rounded-lg hover:bg-rose-950/50 text-rose-300 hover:text-rose-200 flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <LogOut className="w-4 h-4 text-rose-400" />
                      <span>Log Out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={openAuthModal}
                className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs shadow-sm transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Log In</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
