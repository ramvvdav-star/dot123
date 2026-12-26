import { findDemoLogin } from '../../services/accountProvisioning';
import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
  UserX,
} from 'lucide-react';
import { motion } from 'motion/react';
import { SchoolCrest } from '../../components/SchoolCrest';
import { SeoHead } from '../../components/SeoHead';
import {
  getPortalPathForRole,
  resolveDemoRoleFromIdentifier,
  useAuth,
} from '../../context/AuthContext';
import { useSchoolData } from '../../context/SchoolDataContext';
import {
  classifyAuthErrorMessage,
  type AuthFailureKind,
} from '../../services/privacyAndAuthHelpers';
import type { UserRole } from '../../types/school';

type LoginViewMode = 'signin' | 'reset' | 'activate';

const ROLE_DISPLAY: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Administrator',
  principal: 'Principal',
  accountant: 'Accountant',
  teacher: 'Teacher',
  parent: 'Parent',
  student: 'Student',
  librarian: 'Librarian',
  employee: 'Employee',
};

export const PortalLoginPage: React.FC = () => {
  const { data, logSecurityLoginAttempt } = useSchoolData();
  const {
    user,
    isSupabaseMode,
    sessionExpiredReason,
    passwordRecoveryMode,
    mfaChallenge,
    claimedCredentials,
    clearSessionExpiredReason,
    signInWithSupabase,
    signInWithGoogle,
    verifyMfaLogin,
    cancelMfaChallenge,
    requestPasswordReset,
    updatePassword,
    claimSessionCredentials,
    signInSessionPassphrase,
  } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [viewMode, setViewMode] = useState<LoginViewMode>(() =>
    searchParams.get('mode') === 'activate'
      ? 'activate'
      : searchParams.get('mode') === 'reset'
      ? 'reset'
      : 'signin'
  );
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<AuthFailureKind | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (user && !searchParams.get('switch')) {
      navigate(getPortalPathForRole(user.role), { replace: true });
    }
  }, [user, navigate, searchParams]);

  // If a session expiry or linked-record failure happened during restoration, classify it cleanly
  useEffect(() => {
    if (sessionExpiredReason && !errorMsg) {
      const kind = classifyAuthErrorMessage(sessionExpiredReason);
      if (kind === 'suspended' || kind === 'unlinked' || kind === 'access_denied') {
        setErrorKind(kind);
      }
    }
  }, [sessionExpiredReason, errorMsg]);

  const clearFeedback = () => {
    setErrorMsg(null);
    setErrorKind(null);
    setStatusMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setSubmitting(true);

    try {
      if (viewMode === 'reset') {
        await requestPasswordReset(identifier.trim());
        setStatusMsg(
          'If an account matches that email address, a password reset link has been sent.'
        );
        return;
      }

      if (viewMode === 'activate') {
        if (!isSupabaseMode) {
          const detected = resolveDemoRoleFromIdentifier(identifier) || 'admin';
          if (newPassword !== confirmPassword) {
            throw new Error('Passwords do not match.');
          }
          const emailForDemo = identifier.includes('@')
            ? identifier.trim()
            : `${detected}.sample@royalinternationalschooldelhi.in`;
          const loggedIn = await claimSessionCredentials(detected, emailForDemo, newPassword);
          await logSecurityLoginAttempt({
            id: `sec-${Date.now()}`,
            email: emailForDemo,
            attempted_role: detected,
            status: 'Success',
            ip_hint: 'browser-client',
            user_agent_hint:
              typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 60) : 'web',
            reason: 'First-time account activation completed (Demo Mode)',
            created_at: new Date().toISOString(),
          });
          navigate(getPortalPathForRole(loggedIn.role), { replace: true });
          return;
        }
        await requestPasswordReset(identifier.trim());
        setStatusMsg(
          'Activation email sent if your school account has been invited. Open the link to create your password.'
        );
        return;
      }

      // Standard sign-in: AUTOMATICALLY detects the user's role — no pre-login role picker
      if (isSupabaseMode) {
        const result = await signInWithSupabase(identifier.trim(), password);
        if (!result.user && !result.mfaRequired) return;
        if (result.mfaRequired) {
          setStatusMsg(
            'Enter the 6-digit verification code from your authenticator app to finish signing in.'
          );
          return;
        }
        if (result.user) {
          await logSecurityLoginAttempt({
            id: `sec-${Date.now()}`,
            email: identifier.trim(),
            attempted_role: result.user.role,
            status: 'Success',
            ip_hint: 'browser-client',
            user_agent_hint:
              typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 60) : 'web',
            reason: 'Authenticated via Supabase Auth (automatic role resolution)',
            created_at: new Date().toISOString(),
          });
          navigate(getPortalPathForRole(result.user.role), { replace: true });
        }
      } else {
        // Demo Mode: resolve role from email or assigned school login ID
        const matchedRole = resolveDemoRoleFromIdentifier(identifier);
        if (!matchedRole) {
          throw new Error(
            'Account not found in Demo directory. Enter a school login ID (e.g. admin, principal, teacher, accountant, parent, student) or open Demo Accounts.'
          );
        }
        const normalizedEmail = findDemoLogin(identifier)?.email || (identifier.includes('@')
          ? identifier.trim().toLowerCase()
          : `${matchedRole}.sample@royalinternationalschooldelhi.in`);

        const hasClaimed = Boolean(claimedCredentials[matchedRole]);
        const loggedIn = hasClaimed
          ? await signInSessionPassphrase(matchedRole, normalizedEmail, password)
          : await claimSessionCredentials(matchedRole, normalizedEmail, password);

        await logSecurityLoginAttempt({
          id: `sec-${Date.now()}`,
          email: normalizedEmail,
          attempted_role: matchedRole,
          status: 'Success',
          ip_hint: 'browser-client',
          user_agent_hint:
            typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 60) : 'web',
          reason: hasClaimed
            ? 'Demo Mode passphrase verified (auto-routed)'
            : 'Demo Mode passphrase claimed (auto-routed)',
          created_at: new Date().toISOString(),
        });
        navigate(getPortalPathForRole(loggedIn.role), { replace: true });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in. Please try again.';
      const kind = classifyAuthErrorMessage(msg);
      await logSecurityLoginAttempt({
        id: `sec-${Date.now()}`,
        email: identifier || 'unknown',
        attempted_role: resolveDemoRoleFromIdentifier(identifier) || 'admin',
        status: 'Failed',
        ip_hint: 'browser-client',
        user_agent_hint:
          typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 60) : 'web',
        reason: msg,
        created_at: new Date().toISOString(),
      });
      setErrorMsg(msg);
      setErrorKind(kind);
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    clearFeedback();
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start Google sign-in.';
      setErrorMsg(msg);
      setErrorKind('generic');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaChallenge) return;
    clearFeedback();
    setSubmitting(true);
    try {
      const verified = await verifyMfaLogin(mfaChallenge.factorId, totpCode);
      setTotpCode('');
      await logSecurityLoginAttempt({
        id: `sec-${Date.now()}`,
        email: verified.email,
        attempted_role: verified.role,
        status: 'Success',
        ip_hint: 'browser-client',
        user_agent_hint:
          typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 60) : 'web',
        reason: 'Authenticated via Supabase session + TOTP MFA (aal2)',
        created_at: new Date().toISOString(),
      });
      navigate(getPortalPathForRole(verified.role), { replace: true });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid verification code.');
      setErrorKind('invalid_credentials');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecoveryPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (newPassword !== confirmPassword) {
      setErrorMsg('New passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await updatePassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      setStatusMsg('Password updated. You can now sign in with your new password.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setSubmitting(false);
    }
  };

  const renderSpecialErrorScreen = () => {
    if (!errorKind || errorKind === 'invalid_credentials' || errorKind === 'generic') return null;

    const configs = {
      suspended: {
        title: 'Account Suspended or Inactive',
        icon: UserX,
        body:
          errorMsg ||
          sessionExpiredReason ||
          'This school account has been deactivated by administration. Contact the school office to restore access.',
      },
      unlinked: {
        title: 'Account Not Linked to a School Record',
        icon: AlertTriangle,
        body:
          errorMsg ||
          sessionExpiredReason ||
          'Your sign-in succeeded, but no active student, parent, teacher, or staff profile is linked to this login yet.',
      },
      access_denied: {
        title: 'Access Denied',
        icon: ShieldAlert,
        body:
          errorMsg ||
          sessionExpiredReason ||
          'You do not have permission to open this portal. Sign in with an authorized account or contact administration.',
      },
    } as const;

    const cfg = configs[errorKind];
    const Icon = cfg.icon;

    return (
      <div
        role="alert"
        className="rounded-xl border border-rose-200 bg-rose-50/80 p-5 space-y-3 text-sm"
      >
        <div className="flex items-start gap-3">
          <Icon className="w-5 h-5 text-rose-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="font-semibold text-rose-950">{cfg.title}</h2>
            <p className="text-xs text-rose-900/90 leading-relaxed">{cfg.body}</p>
            <p className="text-xs text-rose-900/75 pt-1">
              School office assistance: {data.settings.email} · {data.settings.phone}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            clearFeedback();
            clearSessionExpiredReason();
          }}
          className="px-3.5 py-2 rounded-lg text-xs font-semibold border border-rose-300 bg-white text-rose-900 hover:bg-rose-100 cursor-pointer"
        >
          Try Another Account
        </button>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#F7F6F1] text-[#1E242B] flex flex-col">
      <SeoHead
        title={`ERP Sign In | ${data.settings.school_name}`}
        description={`Secure institutional portal sign-in for students, parents, faculty, and staff of ${data.settings.school_name}.`}
      />

      {/* Minimal Top Bar */}
      <header className="w-full px-6 sm:px-10 h-16 flex items-center justify-between border-b border-[#0F294A]/10 bg-white">
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-sm font-medium text-[#0F294A] hover:text-[#1B4170] transition-colors whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>School Website</span>
        </Link>

        <nav className="flex items-center gap-6 text-sm font-medium">
          {!isSupabaseMode && (
            <Link
              to="/demo-accounts"
              className="text-[#0F294A] hover:text-[#B68F43] transition-colors whitespace-nowrap shrink-0"
            >
              Demo Directory
            </Link>
          )}
          <Link
            to="/config"
            className="text-[#525B66] hover:text-[#0F294A] transition-colors whitespace-nowrap shrink-0"
          >
            Setup
          </Link>
        </nav>
      </header>

      {/* Main Split Institutional Canvas */}
      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 lg:px-10 py-10">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 bg-white border border-[#0F294A]/12 rounded-2xl overflow-hidden shadow-sm"
        >
          {/* Left Institutional Panel */}
          <section className="lg:col-span-5 bg-[#091B33] text-[#F7F6F1] p-8 sm:p-10 flex flex-col justify-between gap-10">
            <div className="space-y-6">
              <div className="flex items-center gap-3.5">
                <SchoolCrest className="w-12 h-12 shrink-0" />
                <div className="min-w-0">
                  <p className="font-serif text-xl font-semibold text-white leading-tight">
                    {data.settings.school_name}
                  </p>
                  <p className="text-xs text-[#D4AD60] mt-0.5">
                    Kotla Vihar Phase II · New Delhi
                  </p>
                </div>
              </div>

              <div className="space-y-3 pt-4 border-t border-white/10">
                <h1 className="font-serif text-3xl font-semibold text-white leading-tight text-balance">
                  One secure entrance for every school workspace.
                </h1>
                <p className="text-sm text-[#F7F6F1]/75 leading-relaxed">
                  Sign in once with your school email or assigned login ID. We route you straight to
                  your authorized portal—no manual role selection required.
                </p>
              </div>
            </div>

            <div className="space-y-4 text-xs text-[#F7F6F1]/70 border-t border-white/10 pt-5">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-[#D4AD60] shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Automatic role-based routing, idle session timeout, and MFA for administrator and
                  finance accounts.
                </span>
              </div>
              <p className="font-mono text-[11px] text-[#F7F6F1]/55">
                CBSE Aff. {data.settings.affiliation_number} · DOE ID {data.settings.doe_school_id}
              </p>
            </div>
          </section>

          {/* Right Sign-In Form */}
          <section className="lg:col-span-7 p-8 sm:p-10 flex flex-col justify-between gap-8">
            <div className="space-y-6">
              <div className="space-y-1">
                <p className="text-xs text-[#B68F43] font-medium">
                  {isSupabaseMode
                    ? 'Production Authentication · Supabase Auth'
                    : 'Demo Environment · Local Persistent Data'}
                </p>
                <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#0F294A]">
                  {passwordRecoveryMode
                    ? 'Create new password'
                    : mfaChallenge
                    ? 'Two-factor verification'
                    : viewMode === 'reset'
                    ? 'Reset your password'
                    : viewMode === 'activate'
                    ? 'Activate your account'
                    : 'Sign in to School ERP'}
                </h2>
              </div>

              {/* Segmented mode switcher for normal auth views */}
              {!passwordRecoveryMode && !mfaChallenge && (
                <div
                  role="tablist"
                  aria-label="Account access options"
                  className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#F7F6F1] border border-[#0F294A]/10 text-xs font-medium"
                >
                  {(
                    [
                      { id: 'signin', label: 'Sign in' },
                      { id: 'activate', label: 'Activate account' },
                      { id: 'reset', label: 'Reset password' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={viewMode === tab.id}
                      onClick={() => {
                        setViewMode(tab.id);
                        clearFeedback();
                      }}
                      className={`px-3.5 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        viewMode === tab.id
                          ? 'bg-white text-[#0F294A] shadow-sm font-semibold'
                          : 'text-[#525B66] hover:text-[#0F294A]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              )}

              {renderSpecialErrorScreen()}

              {sessionExpiredReason &&
                (!errorKind || errorKind === 'invalid_credentials' || errorKind === 'generic') && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-start justify-between gap-3"
                  >
                    <span>{sessionExpiredReason}</span>
                    <button
                      type="button"
                      onClick={clearSessionExpiredReason}
                      className="font-semibold underline shrink-0 cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

              {errorMsg &&
                (!errorKind || errorKind === 'invalid_credentials' || errorKind === 'generic') && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-900"
                  >
                    {errorMsg}
                  </div>
                )}

              {statusMsg && (
                <div
                  role="status"
                  className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2.5"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{statusMsg}</span>
                </div>
              )}

              {passwordRecoveryMode ? (
                <form onSubmit={handleRecoveryPasswordSubmit} className="space-y-4">
                  <p className="text-xs text-[#525B66]">
                    Enter a new password of at least 10 characters to complete recovery.
                  </p>
                  <div>
                    <label
                      htmlFor="recovery-password"
                      className="block text-xs font-medium text-[#1E242B] mb-1.5"
                    >
                      New password
                    </label>
                    <input
                      id="recovery-password"
                      type="password"
                      required
                      minLength={10}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 10 characters"
                      className="w-full px-3.5 py-2.5 rounded-lg text-sm border border-[#0F294A]/20 bg-white focus:border-[#0F294A] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="recovery-confirm"
                      className="block text-xs font-medium text-[#1E242B] mb-1.5"
                    >
                      Confirm new password
                    </label>
                    <input
                      id="recovery-confirm"
                      type="password"
                      required
                      minLength={10}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full px-3.5 py-2.5 rounded-lg text-sm border border-[#0F294A]/20 bg-white focus:border-[#0F294A] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3 px-5 rounded-lg text-sm font-semibold bg-[#0F294A] text-white hover:bg-[#1B4170] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {submitting ? 'Saving...' : 'Save new password'}
                  </button>
                </form>
              ) : mfaChallenge ? (
                <form onSubmit={handleMfaSubmit} className="space-y-4">
                  <div className="p-4 rounded-lg bg-[#F7F6F1] border border-[#0F294A]/12 text-xs space-y-1">
                    <p className="font-semibold text-[#0F294A]">Authenticator app required</p>
                    <p className="text-[#525B66]">
                      Verifying <span className="font-mono">{mfaChallenge.email}</span> ·{' '}
                      {ROLE_DISPLAY[mfaChallenge.role]}
                    </p>
                  </div>
                  <div>
                    <label
                      htmlFor="mfa-code"
                      className="block text-xs font-medium text-[#1E242B] mb-1.5"
                    >
                      6-digit verification code
                    </label>
                    <input
                      id="mfa-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      required
                      maxLength={6}
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="000000"
                      className="w-full px-4 py-3 rounded-lg text-center text-xl font-mono tabular-nums tracking-[0.4em] border border-[#0F294A]/20 bg-white focus:border-[#0F294A] focus:outline-none"
                    />
                  </div>
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => void cancelMfaChallenge()}
                      className="px-4 py-2.5 rounded-lg text-sm font-medium border border-[#0F294A]/20 text-[#0F294A] hover:bg-[#F7F6F1] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submitting || totpCode.length !== 6}
                      className="flex-1 py-2.5 px-5 rounded-lg text-sm font-semibold bg-[#0F294A] text-white hover:bg-[#1B4170] disabled:opacity-60 cursor-pointer"
                    >
                      {submitting ? 'Verifying...' : 'Verify and continue'}
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="erp-identifier"
                      className="block text-xs font-medium text-[#1E242B] mb-1.5"
                    >
                      {isSupabaseMode
                        ? 'School email address'
                        : 'Email or school login ID'}
                    </label>
                    <input
                      id="erp-identifier"
                      type={viewMode === 'reset' || isSupabaseMode ? 'email' : 'text'}
                      autoComplete="username"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={
                        isSupabaseMode
                          ? 'name@royalinternationalschooldelhi.in'
                          : 'e.g. principal, teacher, admin, or email'
                      }
                      className="w-full px-3.5 py-2.5 rounded-lg text-sm border border-[#0F294A]/20 bg-white focus:border-[#0F294A] focus:outline-none"
                    />
                    {!isSupabaseMode && viewMode === 'signin' && (
                      <p className="mt-1.5 text-xs text-[#525B66]">
                        Role is detected automatically from your email or ID.
                      </p>
                    )}
                  </div>

                  {viewMode === 'signin' && (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="erp-password"
                          className="block text-xs font-medium text-[#1E242B]"
                        >
                          {isSupabaseMode ? 'Password' : 'Session passphrase'}
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setViewMode('reset');
                            clearFeedback();
                          }}
                          className="text-xs font-medium text-[#1B4170] hover:underline cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      </div>
                      <div className="relative">
                        <input
                          id="erp-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          required
                          minLength={isSupabaseMode ? 6 : 8}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder={
                            isSupabaseMode
                              ? 'Enter your password'
                              : 'Minimum 8 characters (local demo session)'
                          }
                          className="w-full pl-3.5 pr-11 py-2.5 rounded-lg text-sm border border-[#0F294A]/20 bg-white focus:border-[#0F294A] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-[#525B66] hover:text-[#0F294A] cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {viewMode === 'activate' && !isSupabaseMode && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="act-password"
                          className="block text-xs font-medium text-[#1E242B] mb-1.5"
                        >
                          Create passphrase
                        </label>
                        <input
                          id="act-password"
                          type="password"
                          required
                          minLength={8}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Min. 8 characters"
                          className="w-full px-3.5 py-2.5 rounded-lg text-sm border border-[#0F294A]/20 bg-white focus:border-[#0F294A] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="act-confirm"
                          className="block text-xs font-medium text-[#1E242B] mb-1.5"
                        >
                          Confirm passphrase
                        </label>
                        <input
                          id="act-confirm"
                          type="password"
                          required
                          minLength={8}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter passphrase"
                          className="w-full px-3.5 py-2.5 rounded-lg text-sm border border-[#0F294A]/20 bg-white focus:border-[#0F294A] focus:outline-none"
                        />
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3 px-5 rounded-lg text-sm font-semibold bg-[#0F294A] text-white hover:bg-[#1B4170] disabled:opacity-60 transition-colors cursor-pointer inline-flex items-center justify-center gap-2"
                  >
                    {viewMode === 'signin' ? (
                      <Lock className="w-4 h-4 text-[#D4AD60]" aria-hidden="true" />
                    ) : (
                      <KeyRound className="w-4 h-4 text-[#D4AD60]" aria-hidden="true" />
                    )}
                    <span>
                      {submitting
                        ? 'Please wait...'
                        : viewMode === 'reset'
                        ? 'Send reset link'
                        : viewMode === 'activate'
                        ? isSupabaseMode
                          ? 'Send activation link'
                          : 'Activate demo session'
                        : 'Sign in'}
                    </span>
                  </button>

                  {viewMode === 'signin' && (
                    <div className="space-y-3 pt-1">
                      <div className="relative flex items-center py-1">
                        <div className="flex-grow border-t border-[#0F294A]/10" />
                        <span className="shrink-0 px-3 text-xs text-[#525B66]">
                          Authorized staff
                        </span>
                        <div className="flex-grow border-t border-[#0F294A]/10" />
                      </div>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleGoogleSignIn()}
                        className="w-full py-2.5 px-4 rounded-lg text-sm font-medium border border-[#0F294A]/20 bg-white text-[#0F294A] hover:bg-[#F7F6F1] disabled:opacity-60 transition-colors cursor-pointer inline-flex items-center justify-center gap-2.5"
                      >
                        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                          <path
                            fill="#4285F4"
                            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                          />
                          <path
                            fill="#EA4335"
                            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                          />
                        </svg>
                        <span>Continue with Google Workspace</span>
                      </button>
                    </div>
                  )}
                </form>
              )}
            </div>

            {/* Strictly separate Demo Entry — never rendered in Production Mode */}
            <div className="pt-5 border-t border-[#0F294A]/10 flex flex-wrap items-center justify-between gap-4">
              {!isSupabaseMode ? (
                <>
                  <div className="text-xs text-[#525B66]">
                    <p className="font-semibold text-[#0F294A]">Evaluating the ERP demo?</p>
                    <p>Explore all 9 role portals with persistent sample data.</p>
                  </div>
                  <Link
                    to="/demo-accounts"
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-[#D4AD60] text-[#091B33] hover:bg-[#e1bd74] transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Open demo accounts</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </>
              ) : (
                <p className="text-xs text-[#525B66]">
                  Role-based access control and Row Level Security are enforced on every portal.
                  Support: {data.settings.email}
                </p>
              )}
            </div>
          </section>
        </motion.div>
      </main>

      <footer className="py-5 px-6 text-center text-xs text-[#525B66]">
        © {new Date().getFullYear()} {data.settings.school_name} · Kotla Vihar Phase II, New Delhi
      </footer>
    </div>
  );
};
