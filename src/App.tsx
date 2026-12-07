import React, { useState, useEffect, useCallback } from 'react';
import { EMSProvider, useEMS } from './context/EMSContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { Navbar } from './components/layout/Navbar';
import { Sidebar } from './components/layout/Sidebar';
import { MobileNav } from './components/layout/MobileNav';
import { ToastContainer } from './components/common/ToastContainer';
import { GlobalSearchModal } from './components/common/GlobalSearchModal';
import { AuthModal } from './components/auth/AuthModal';
import { FirestoreRulesModal } from './components/auth/FirestoreRulesModal';
import { canAccessModule, getDefaultModuleForRole } from './utils/rbac';

// Modules
import { SuperAdminDashboard } from './components/modules/SuperAdminDashboard';
import { InstitutionAdminDashboard } from './components/modules/InstitutionAdminDashboard';
import { StudentModule } from './components/modules/StudentModule';
import { TeacherStaffModule } from './components/modules/TeacherStaffModule';
import { TimetableModule } from './components/modules/TimetableModule';
import { AttendanceModule } from './components/modules/AttendanceModule';
import { FeeModule } from './components/modules/FeeModule';
import { ExamModule } from './components/modules/ExamModule';
import { AuditTrailModule } from './components/modules/AuditTrailModule';
import { StudentParentPortal } from './components/modules/StudentParentPortal';
import { ClassSectionModule } from './components/modules/ClassSectionModule';
import { InstitutionProfileModule } from './components/modules/InstitutionProfileModule';
import { DocumentDesignerModule } from './components/modules/DocumentDesignerModule';
import { HolidaysClosuresModule } from './components/modules/HolidaysClosuresModule';
import { AttendanceReportsModule } from './components/modules/AttendanceReportsModule';

const MainAppContent: React.FC = () => {
  const { currentRole, setCurrentRole, currentInstitution, setCurrentInstitutionId } = useEMS();
  const { userProfile } = useAuth();

  const profileRole = userProfile?.role;
  const profileInstitutionId = userProfile?.institutionId;
  const currentInstitutionId = currentInstitution?.id;
  const profileAuthoritiesKey = Array.isArray(userProfile?.authorities)
    ? userProfile.authorities.join(',')
    : '';
  const isAuthenticated = Boolean(userProfile);

  // Sync role and institution if authenticated
  useEffect(() => {
    if (profileRole && currentRole !== profileRole) {
      setCurrentRole(profileRole);
    }
    if (profileInstitutionId && currentInstitutionId !== profileInstitutionId) {
      setCurrentInstitutionId(profileInstitutionId);
    }
  }, [profileRole, profileInstitutionId, currentRole, currentInstitutionId, setCurrentRole, setCurrentInstitutionId]);

  const [activeModule, setActiveModule] = useState<string>(() =>
    getDefaultModuleForRole(currentRole)
  );
  const [selectedEntityId, setSelectedEntityId] = useState<string | undefined>(undefined);

  // Layout UI states
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchModalOpen, setSearchModalOpen] = useState(false);

  const rbacContext = {
    role: currentRole,
    authorities: userProfile?.authorities,
  };

  // RBAC-guarded module navigation
  const handleNavigate = useCallback(
    (targetModule: string) => {
      const authorities = profileAuthoritiesKey
        ? (profileAuthoritiesKey.split(',') as ('admin' | 'teacher' | 'staff')[])
        : undefined;
      if (canAccessModule(targetModule, { role: currentRole, authorities })) {
        setActiveModule(targetModule);
      } else {
        setActiveModule(getDefaultModuleForRole(currentRole));
      }
    },
    [currentRole, profileAuthoritiesKey]
  );

  // Enforce RBAC whenever role or authorities change
  useEffect(() => {
    const authorities = profileAuthoritiesKey
      ? (profileAuthoritiesKey.split(',') as ('admin' | 'teacher' | 'staff')[])
      : undefined;
    if (!canAccessModule(activeModule, { role: currentRole, authorities })) {
      const fallback = getDefaultModuleForRole(currentRole);
      setActiveModule(prev => (prev === fallback ? prev : fallback));
    }
  }, [currentRole, profileAuthoritiesKey, activeModule]);

  // Global Cmd+K / Ctrl+K shortcut for Quick Search
  useEffect(() => {
    if (!isAuthenticated) return;
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchModalOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [isAuthenticated]);

  // Global search navigation handler (strictly RBAC guarded)
  const handleSearchNavigate = (module: string, entityId?: string) => {
    if (!canAccessModule(module, rbacContext)) return;
    setActiveModule(module);
    if (entityId) {
      setSelectedEntityId(entityId);
    }
  };

  // Enforce strict authentication gate
  if (!userProfile) {
    return (
      <div className="min-h-screen bg-slate-950 font-sans antialiased">
        <AuthModal forceOpen={true} />
        <ToastContainer />
      </div>
    );
  }

  const effectiveModule = canAccessModule(activeModule, rbacContext)
    ? activeModule
    : getDefaultModuleForRole(currentRole);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col font-sans text-slate-900 dark:text-slate-100 antialiased selection:bg-indigo-500 selection:text-white transition-colors duration-200">
      <Navbar
        onOpenMobileMenu={() => setMobileMenuOpen(true)}
        onOpenSearch={() => setSearchModalOpen(true)}
        activeModule={effectiveModule}
        onNavigate={handleNavigate}
      />

      <div className="flex-1 flex w-full">
        <Sidebar
          activeModule={effectiveModule}
          onNavigate={handleNavigate}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed(prev => !prev)}
        />

        <main
          className={`flex-1 min-w-0 p-3 sm:p-6 lg:p-8 pb-24 lg:pb-12 mx-auto w-full ${
            effectiveModule === 'document_designer' ? 'max-w-[1600px]' : 'max-w-7xl'
          }`}
        >
          {effectiveModule === 'super_admin' ? (
            <SuperAdminDashboard activeView="overview" onNavigate={handleNavigate} />
          ) : effectiveModule === 'institutions' ? (
            <SuperAdminDashboard activeView="institutions" onNavigate={handleNavigate} />
          ) : effectiveModule === 'dashboard' ? (
            <InstitutionAdminDashboard onNavigate={handleNavigate} />
          ) : effectiveModule === 'classes' ? (
            <ClassSectionModule
              onSelectStudent={setSelectedEntityId}
              onNavigate={handleNavigate}
            />
          ) : effectiveModule === 'students' ? (
            <StudentModule
              initialStudentId={selectedEntityId}
              onSelectStudent={setSelectedEntityId}
            />
          ) : effectiveModule === 'staff' ? (
            <TeacherStaffModule onNavigate={handleNavigate} />
          ) : effectiveModule === 'timetable' ? (
            <TimetableModule />
          ) : effectiveModule === 'attendance' ? (
            <AttendanceModule />
          ) : effectiveModule === 'attendance_reports' ? (
            <AttendanceReportsModule />
          ) : effectiveModule === 'fees' ? (
            <FeeModule />
          ) : effectiveModule === 'exams' ? (
            <ExamModule />
          ) : effectiveModule === 'holidays_closures' ? (
            <HolidaysClosuresModule />
          ) : effectiveModule === 'institution_profile' ? (
            <InstitutionProfileModule
              onOpenDocumentDesigner={() => handleNavigate('document_designer')}
            />
          ) : effectiveModule === 'document_designer' ? (
            <DocumentDesignerModule />
          ) : effectiveModule === 'audit_trail' ? (
            <AuditTrailModule />
          ) : effectiveModule === 'portal' ? (
            <StudentParentPortal onNavigate={handleNavigate} />
          ) : (
            <StudentParentPortal onNavigate={handleNavigate} />
          )}
        </main>
      </div>

      <MobileNav
        isOpen={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        activeModule={effectiveModule}
        onNavigate={handleNavigate}
      />

      <GlobalSearchModal
        isOpen={searchModalOpen}
        onClose={() => setSearchModalOpen(false)}
        onNavigate={handleSearchNavigate}
      />

      <ToastContainer />
      <AuthModal />
      <FirestoreRulesModal />
    </div>
  );
};

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <EMSProvider>
          <MainAppContent />
        </EMSProvider>
      </AuthProvider>
    </ToastProvider>
  );
}
