import React, { useState, useEffect, useMemo } from 'react';
import {
  useAuth,
  MIN_PASSWORD_LENGTH,
  SUPER_ADMIN_CONFIG,
  validatePasswordStrength,
} from '../../context/AuthContext';
import { isFirebaseConfigured } from '../../firebase';
import {
  X,
  Mail,
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  LogIn,
  KeyRound,
  GraduationCap,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
} from 'lucide-react';

interface AuthModalProps {
  forceOpen?: boolean;
}

export const AuthModal: React.FC<AuthModalProps> = ({ forceOpen = false }) => {
  const {
    userProfile,
    isAuthModalOpen,
    closeAuthModal,
    isChangePasswordModalOpen,
    closeChangePasswordModal,
    needsSuperAdminBootstrap,
    bootstrapSuperAdminPassword,
    signIn,
    resetPassword,
    changePassword,
    authError,
    setAuthError,
    suspensionNotice,
  } = useAuth();

  const [mode, setMode] = useState<'signin' | 'forgot' | 'change_password' | 'bootstrap'>('signin');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [currentPass, setCurrentPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const isProductionUnconfigured = useMemo(() => {
    if (isFirebaseConfigured || import.meta.env.DEV) return false;
    if (typeof window === 'undefined') return false;
    const host = window.location.hostname;
    return host !== 'localhost' && host !== '127.0.0.1';
  }, []);

  const canShowLocalBootstrap = useMemo(() => {
    if (!needsSuperAdminBootstrap || isFirebaseConfigured || !import.meta.env.DEV) return false;
    if (typeof window === 'undefined') return false;
    const host = window.location.hostname;
    return host === 'localhost' || host === '127.0.0.1';
  }, [needsSuperAdminBootstrap]);

  const isLockedGate = forceOpen || !userProfile;
  const isModalVisible = isAuthModalOpen || isChangePasswordModalOpen || isLockedGate;

  const authProfileUid = userProfile?.uid || '';
  const authProfileIdentifier = userProfile?.loginId || userProfile?.email || '';

  useEffect(() => {
    if (isChangePasswordModalOpen && authProfileUid) {
      setMode('change_password');
      setIdentifier(authProfileIdentifier);
      setCurrentPass('');
      setNewPass('');
      setConfirmPass('');
      setSuccessMessage(null);
      setAuthError(null);
    } else if (canShowLocalBootstrap && !authProfileUid) {
      setMode('bootstrap');
      setIdentifier(SUPER_ADMIN_CONFIG.email);
      setNewPass('');
      setConfirmPass('');
      setSuccessMessage(null);
      setAuthError(null);
    } else if (isAuthModalOpen || !authProfileUid) {
      setMode('signin');
      setSuccessMessage(null);
      setAuthError(null);
    }
  }, [
    isChangePasswordModalOpen,
    isAuthModalOpen,
    canShowLocalBootstrap,
    authProfileUid,
    authProfileIdentifier,
    setAuthError,
  ]);

  useEffect(() => {
    if (!isModalVisible || (isLockedGate && !isChangePasswordModalOpen)) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isChangePasswordModalOpen) closeChangePasswordModal();
        if (!isLockedGate) closeAuthModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isModalVisible, isLockedGate, isChangePasswordModalOpen, closeChangePasswordModal, closeAuthModal]);

  // Purely syntactic prefix hint — never queries usersRegistry to avoid leaking account existence
  const isStudentIdentifier = useMemo(() => {
    const clean = identifier.trim();
    return /^STU-/i.test(clean);
  }, [identifier]);

  if (!isModalVisible) return null;

  const handleClose = () => {
    if (isChangePasswordModalOpen) {
      closeChangePasswordModal();
    }
    if (!isLockedGate) {
      closeAuthModal();
    }
  };

  const handleBootstrapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const strengthErr = validatePasswordStrength(newPass);
    if (strengthErr) {
      setAuthError(strengthErr);
      return;
    }
    if (newPass !== confirmPass) {
      setAuthError('Password and confirmation do not match.');
      return;
    }
    setIsSubmitting(true);
    const res = await bootstrapSuperAdminPassword(newPass);
    setIsSubmitting(false);
    if (res.success) {
      setNewPass('');
      setConfirmPass('');
    }
  };

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim()) {
      setAuthError('Please enter your Login ID, Email, or Student ID.');
      return;
    }
    if (!password.trim()) {
      setAuthError('Please enter your password or Student Access Code.');
      return;
    }
    setIsSubmitting(true);
    const res = await signIn(identifier, password);
    setIsSubmitting(false);
    if (res.success) {
      setIdentifier('');
      setPassword('');
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim()) {
      setAuthError('Please enter your registered email address.');
      return;
    }
    setIsSubmitting(true);
    setSuccessMessage(null);
    const res = await resetPassword(identifier);
    setIsSubmitting(false);
    if (res.success) {
      setSuccessMessage(res.message || 'Password reset link sent to your email.');
    }
  };

  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setSuccessMessage(null);

    if (!userProfile) {
      setAuthError('You must be signed in to change your password.');
      return;
    }
    if (!currentPass) {
      setAuthError('Please enter your current password.');
      return;
    }
    const strengthErr = validatePasswordStrength(newPass);
    if (strengthErr) {
      setAuthError(strengthErr);
      return;
    }
    if (newPass !== confirmPass) {
      setAuthError('New password and confirmation do not match.');
      return;
    }

    setIsSubmitting(true);
    const res = await changePassword({
      currentPassword: currentPass,
      newPassword: newPass,
    });
    setIsSubmitting(false);

    if (res.success) {
      setSuccessMessage(res.message || 'Password updated securely.');
      setCurrentPass('');
      setNewPass('');
      setConfirmPass('');
      if (isChangePasswordModalOpen) {
        setTimeout(() => {
          closeChangePasswordModal();
        }, 1200);
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150"
      onClick={isLockedGate && !isChangePasswordModalOpen ? undefined : handleClose}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md overflow-hidden my-auto flex flex-col transition-all"
        onClick={e => e.stopPropagation()}
      >
        <div className="relative px-6 pt-6 pb-4 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 to-indigo-500 flex items-center justify-center text-white shadow-md font-bold text-lg">
              G
            </div>
            <div>
              <h2 id="auth-modal-title" className="text-lg font-bold text-slate-900 dark:text-slate-100 leading-tight">
                {mode === 'bootstrap'
                  ? 'Initialize Super Admin Account'
                  : mode === 'signin'
                    ? 'Sign In to Grafino EMS'
                    : mode === 'change_password'
                      ? 'Change / Update Password'
                      : 'Reset Password'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {mode === 'bootstrap'
                  ? `Set a Super Admin password (minimum ${MIN_PASSWORD_LENGTH} characters)`
                  : mode === 'signin'
                    ? 'Use your institutional credentials or Student ID with Access Code'
                    : mode === 'change_password'
                      ? `Minimum ${MIN_PASSWORD_LENGTH} characters`
                      : 'Enter your registered email to receive a recovery link'}
              </p>
            </div>
          </div>
          {(!isLockedGate || isChangePasswordModalOpen) && (
            <button
              type="button"
              onClick={handleClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label="Close modal"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {suspensionNotice && (
          <div
            role="alert"
            className="mx-6 mt-4 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200 animate-in fade-in"
          >
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
            <div className="flex-1 space-y-0.5">
              <div className="font-bold text-rose-900 dark:text-rose-100">Institution Deactivated</div>
              <p className="font-medium leading-relaxed">{suspensionNotice}</p>
            </div>
          </div>
        )}

        {authError && authError !== suspensionNotice && (
          <div className="mx-6 mt-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300 animate-in fade-in">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
            <div className="flex-1 font-medium">{authError}</div>
          </div>
        )}

        {successMessage && (
          <div className="mx-6 mt-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 flex items-start gap-2.5 text-xs text-emerald-700 dark:text-emerald-300 animate-in fade-in">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
            <div className="flex-1 font-medium">{successMessage}</div>
          </div>
        )}

        {isProductionUnconfigured && (
          <div className="mx-6 mt-4 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200 animate-in fade-in">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div className="flex-1 space-y-1">
              <div className="font-bold">Firebase Configuration Missing in Deployment Build</div>
              <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
                <code className="font-mono font-semibold">VITE_FIREBASE_*</code> environment variables
                were not present when this production bundle was built. Add{' '}
                <code className="font-mono">VITE_FIREBASE_API_KEY</code>,{' '}
                <code className="font-mono">VITE_FIREBASE_AUTH_DOMAIN</code>,{' '}
                <code className="font-mono">VITE_FIREBASE_PROJECT_ID</code>, and{' '}
                <code className="font-mono">VITE_FIREBASE_APP_ID</code> in your hosting provider
                (e.g., Netlify) and trigger a fresh redeploy.
              </p>
            </div>
          </div>
        )}

        {mode === 'bootstrap' && canShowLocalBootstrap ? (
          <form onSubmit={handleBootstrapSubmit} className="p-6 space-y-4">
            <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/70 flex items-start gap-2.5 text-xs text-indigo-900 dark:text-indigo-200">
              <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">First-Time Workspace Security Setup</div>
                <div className="text-[11px] text-indigo-700 dark:text-indigo-300 mt-0.5">
                  No default passwords are stored in code. Set a password (minimum {MIN_PASSWORD_LENGTH} characters) for{' '}
                  <span className="font-mono font-semibold">{SUPER_ADMIN_CONFIG.email}</span>.
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Super Admin Password (Min {MIN_PASSWORD_LENGTH} chars)
              </label>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={MIN_PASSWORD_LENGTH}
                value={newPass}
                onChange={e => setNewPass(e.target.value)}
                placeholder={`Minimum ${MIN_PASSWORD_LENGTH} characters`}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Confirm Super Admin Password
              </label>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={MIN_PASSWORD_LENGTH}
                value={confirmPass}
                onChange={e => setConfirmPass(e.target.value)}
                placeholder="Repeat password"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={showPassword}
                onChange={e => setShowPassword(e.target.checked)}
                className="rounded text-indigo-600"
              />
              <span>Show passwords</span>
            </label>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{isSubmitting ? 'Initializing...' : 'Initialize & Sign In'}</span>
            </button>

            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setIdentifier('');
                  setAuthError(null);
                }}
                className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                Sign in with an existing account instead
              </button>
            </div>
          </form>
        ) : mode === 'signin' ? (
          <form onSubmit={handleSignInSubmit} className="p-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Login ID, Email Address, or Student ID
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={e => setIdentifier(e.target.value)}
                  placeholder={
                    isFirebaseConfigured
                      ? 'Registered Email or Student Roll ID (e.g. STU-101)'
                      : 'e.g. STU-101, TCH-101, ADM-101, or Email'
                  }
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 font-mono placeholder:font-sans placeholder:text-xs"
                />
              </div>
              <p className="text-[11px] text-slate-400 mt-1 flex items-center gap-1">
                <GraduationCap className="w-3 h-3 text-indigo-400 shrink-0" />
                <span>Students: Enter your Roll ID and the Student Access Code provided at admission.</span>
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {isStudentIdentifier ? 'Student Access Code' : 'Password'}
                </label>
                {!isStudentIdentifier && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('forgot');
                      setAuthError(null);
                      setSuccessMessage(null);
                    }}
                    className="text-xs text-slate-500 dark:text-slate-400 hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder={isStudentIdentifier ? 'Enter Student Access Code' : 'Enter your password'}
                  className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer mt-2"
            >
              {isSubmitting ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Signing In...</span>
                </>
              ) : (
                <>
                  <LogIn className="w-4 h-4" />
                  <span>{isStudentIdentifier ? 'Verify & Open Student Portal' : 'Log In'}</span>
                  <ArrowRight className="w-4 h-4 ml-0.5" />
                </>
              )}
            </button>

            {canShowLocalBootstrap && (
              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('bootstrap');
                    setIdentifier(SUPER_ADMIN_CONFIG.email);
                    setAuthError(null);
                  }}
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  First-Time Super Admin Setup
                </button>
              </div>
            )}
          </form>
        ) : mode === 'change_password' ? (
          <form onSubmit={handleChangePasswordSubmit} className="p-6 space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Authenticated Account
              </label>
              <input
                type="text"
                readOnly
                disabled
                value={userProfile?.loginId || userProfile?.email || ''}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/50 text-slate-900 dark:text-slate-100 text-xs sm:text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Current Password
              </label>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                value={currentPass}
                onChange={e => setCurrentPass(e.target.value)}
                placeholder="Enter current password"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  New Password
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={MIN_PASSWORD_LENGTH}
                  value={newPass}
                  onChange={e => setNewPass(e.target.value)}
                  placeholder={`Minimum ${MIN_PASSWORD_LENGTH} characters`}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Confirm New Password
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={MIN_PASSWORD_LENGTH}
                  value={confirmPass}
                  onChange={e => setConfirmPass(e.target.value)}
                  placeholder="Repeat new password"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showPassword}
                  onChange={e => setShowPassword(e.target.checked)}
                  className="rounded text-indigo-600"
                />
                <span>Show passwords</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              <span>{isSubmitting ? 'Updating Password...' : 'Update Password'}</span>
            </button>
          </form>
        ) : (
          <form onSubmit={handleResetSubmit} className="p-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Registered Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  required
                  value={identifier}
                  onChange={e => setIdentifier(e.target.value)}
                  placeholder="your.email@example.com"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Sending Link...</span>
                </>
              ) : (
                <>
                  <KeyRound className="w-4 h-4" />
                  <span>Send Recovery Email</span>
                </>
              )}
            </button>

            <div className="text-center pt-2">
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setSuccessMessage(null);
                  setAuthError(null);
                }}
                className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                ← Back to Log In
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
