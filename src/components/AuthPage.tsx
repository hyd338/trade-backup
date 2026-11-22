import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  MessageSquare,
  Phone,
  User,
} from 'lucide-react';
import type { MarketPair, TradingState, UserProfile } from '../types/trading';
import { apiFetch, setStoredToken } from '../utils/api';
import { TradeEngineLogo } from './TradeEngineLogo';
import { UidInput, formatUidWithPrefix } from './UidInput';

const PublicLeenaModal = lazy(() =>
  import('./PublicLeenaModal').then((m) => ({ default: m.PublicLeenaModal }))
);

const COUNTRY_CODES = [
  { code: '+1', label: 'US / CA (+1)' },
  { code: '+91', label: 'India (+91)' },
  { code: '+44', label: 'UK (+44)' },
  { code: '+971', label: 'UAE (+971)' },
  { code: '+65', label: 'Singapore (+65)' },
  { code: '+61', label: 'Australia (+61)' },
  { code: '+49', label: 'Germany (+49)' },
  { code: '+33', label: 'France (+33)' },
  { code: '+81', label: 'Japan (+81)' },
  { code: '+82', label: 'South Korea (+82)' },
  { code: '+86', label: 'China (+86)' },
  { code: '+60', label: 'Malaysia (+60)' },
  { code: '+62', label: 'Indonesia (+62)' },
  { code: '+63', label: 'Philippines (+63)' },
  { code: '+66', label: 'Thailand (+66)' },
  { code: '+84', label: 'Vietnam (+84)' },
  { code: '+92', label: 'Pakistan (+92)' },
  { code: '+880', label: 'Bangladesh (+880)' },
  { code: '+94', label: 'Sri Lanka (+94)' },
  { code: '+977', label: 'Nepal (+977)' },
  { code: '+966', label: 'Saudi Arabia (+966)' },
  { code: '+55', label: 'Brazil (+55)' },
  { code: '+234', label: 'Nigeria (+234)' },
  { code: '+27', label: 'South Africa (+27)' },
];

interface AuthPageProps {
  tickers: MarketPair[];
  initialMode?: 'login' | 'register';
  initialReferralCode?: string;
  activeSessionUid?: string;
  onReturnToDashboard?: () => void;
  onAuthenticated: (
    user: UserProfile,
    isNewRegistration?: boolean,
    initialState?: TradingState
  ) => Promise<void> | void;
}

interface RecoveryResult {
  found: true;
  tradeEngineUid: string;
  fullName: string;
  email: string;
  fullMobile?: string;
  reset?: boolean;
}

function getReferralParamFromLocation(): { isRegisterPath: boolean; refCode: string } {
  if (typeof window === 'undefined') {
    return { isRegisterPath: false, refCode: '' };
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('ref') || params.get('referral') || params.get('invite') || '';
    const isRegisterPath = /^\/register\/?$/i.test(window.location.pathname);
    return { isRegisterPath, refCode: raw.trim() };
  } catch {
    return { isRegisterPath: false, refCode: '' };
  }
}

export const AuthPage: React.FC<AuthPageProps> = ({
  initialMode,
  initialReferralCode,
  activeSessionUid,
  onReturnToDashboard,
  onAuthenticated,
}) => {
  const initialLocationRef = getReferralParamFromLocation();
  const resolvedInitialRef = formatUidWithPrefix(
    initialReferralCode || initialLocationRef.refCode || ''
  );

  const [mode, setMode] = useState<'login' | 'register' | 'recover'>(() => {
    if (initialMode) return initialMode;
    if (resolvedInitialRef || initialLocationRef.isRegisterPath) return 'register';
    return 'login';
  });
  const [loginMethod, setLoginMethod] = useState<'uid' | 'email' | 'mobile'>('uid');
  const [loginUid, setLoginUid] = useState('');
  const [loginMobileCode, setLoginMobileCode] = useState('+91');
  const [loginMobile, setLoginMobile] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [countryCode, setCountryCode] = useState('+91');
  const [mobileNumber, setMobileNumber] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [referralCode, setReferralCode] = useState(() => resolvedInitialRef);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Recovery / Lost UID & Forgot Password state (Dual-factor: Email + Mobile)
  const [recoverTab, setRecoverTab] = useState<'member' | 'admin'>('member');
  const [recoverEmail, setRecoverEmail] = useState('');
  const [recoverMobile, setRecoverMobile] = useState('');
  const [recoveryAccount, setRecoveryAccount] = useState<RecoveryResult | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [copiedUid, setCopiedUid] = useState(false);
  const [recoveryMsg, setRecoveryMsg] = useState<string | null>(null);

  // Super Admin password reset (backed by ADMIN_PASSWORD_RESET_KEY / SUPER_ADMIN_PASSWORD env vars)
  const [adminResetKey, setAdminResetKey] = useState('');
  const [adminNewPass, setAdminNewPass] = useState('');
  const [adminConfirmPass, setAdminConfirmPass] = useState('');
  const [adminResetStatus, setAdminResetStatus] = useState<{
    envPasswordOverrideActive: boolean;
    resetKeyConfigured: boolean;
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leenaOpen, setLeenaOpen] = useState(false);

  const authCardRef = useRef<HTMLDivElement | null>(null);
  const switchAuthMode = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    setError(null);
    setRecoveryMsg(null);
    authCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  useEffect(() => {
    const formatted = formatUidWithPrefix(initialReferralCode || '');
    if (formatted) {
      setMode('register');
      setReferralCode(formatted);
    } else if (initialMode === 'register') {
      setMode('register');
    }
  }, [initialMode, initialReferralCode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'register') {
      if (password !== confirmPassword) {
        setError('Password and Confirm Password do not match.');
        return;
      }
      const digits = mobileNumber.replace(/\D/g, '');
      if (digits.length < 6 || digits.length > 15) {
        setError('Please enter a valid mobile number (6 to 15 digits).');
        return;
      }
    }

    let loginIdentifier = '';
    if (mode === 'login') {
      if (loginMethod === 'uid') {
        const cleanUid = formatUidWithPrefix(loginUid);
        if (!cleanUid) {
          setError('Please enter the numeric digits of your Trade Engine User ID.');
          return;
        }
        loginIdentifier = cleanUid;
      } else if (loginMethod === 'email') {
        if (!email.trim()) {
          setError('Please enter your registered Email ID.');
          return;
        }
        loginIdentifier = email.trim();
      } else {
        const mobileDigits = loginMobile.replace(/\D/g, '');
        if (mobileDigits.length < 6) {
          setError('Please enter your registered Mobile Number (at least 6 digits).');
          return;
        }
        loginIdentifier = `${loginMobileCode}${mobileDigits}`;
      }
    }

    setLoading(true);
    try {
      if (mode === 'register') {
        const res = await apiFetch<{ user: UserProfile; token: string; state?: TradingState }>(
          '/api/auth/register',
          {
            method: 'POST',
            body: JSON.stringify({
              fullName,
              email: email.trim(),
              countryCode,
              mobileNumber,
              password,
              confirmPassword,
              referralCode: formatUidWithPrefix(referralCode),
            }),
          }
        );
        setStoredToken(res.token);
        await onAuthenticated(res.user, true, res.state);
      } else {
        const res = await apiFetch<{ user: UserProfile; token: string; state?: TradingState }>(
          '/api/auth/login',
          {
            method: 'POST',
            body: JSON.stringify({ email: loginIdentifier, password }),
          }
        );
        setStoredToken(res.token);
        await onAuthenticated(res.user, false, res.state);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleLookupAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setRecoveryMsg(null);
    setLoading(true);
    try {
      const res = await apiFetch<RecoveryResult>('/api/auth/recover', {
        method: 'POST',
        body: JSON.stringify({
          email: recoverEmail.trim(),
          mobile: recoverMobile.trim(),
          action: 'LOOKUP',
        }),
      });
      setRecoveryAccount(res);
    } catch (err) {
      setRecoveryAccount(null);
      setError(err instanceof Error ? err.message : 'Unable to locate account.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setRecoveryMsg(null);
    if (newPassword !== confirmNewPassword) {
      setError('New Password and Confirm Password do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<RecoveryResult>('/api/auth/recover', {
        method: 'POST',
        body: JSON.stringify({
          email: recoverEmail.trim(),
          mobile: recoverMobile.trim(),
          action: 'RESET',
          newPassword,
          confirmPassword: confirmNewPassword,
        }),
      });
      setRecoveryAccount(res);
      setRecoveryMsg(
        `Password updated for ${res.tradeEngineUid}. Previous active sessions were revoked — sign in with your new password.`
      );
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (mode !== 'recover' || recoverTab !== 'admin') return;
    let active = true;
    apiFetch<{ envPasswordOverrideActive: boolean; resetKeyConfigured: boolean }>(
      '/api/auth/admin-reset/status'
    )
      .then((res) => {
        if (active) setAdminResetStatus(res);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [mode, recoverTab]);

  const handleAdminPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setRecoveryMsg(null);
    if (adminNewPass.length < 8) {
      setError('New Super Admin password must be at least 8 characters.');
      return;
    }
    if (adminNewPass !== adminConfirmPass) {
      setError('New Password and Confirm Password do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ ok: true; tradeEngineUid: string }>('/api/auth/admin-reset', {
        method: 'POST',
        body: JSON.stringify({
          resetKey: adminResetKey.trim(),
          newPassword: adminNewPass,
          confirmPassword: adminConfirmPass,
        }),
      });
      setRecoveryMsg(
        `Super Admin (${res.tradeEngineUid}) password reset successfully. Sign in using your new password.`
      );
      setAdminResetKey('');
      setAdminNewPass('');
      setAdminConfirmPass('');
      setLoginMethod('uid');
      setLoginUid('TE-0001');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset Super Admin password.');
    } finally {
      setLoading(false);
    }
  };


  return (
    <div className="min-h-screen bg-[#0B0E11] text-[#EAECEF] flex flex-col overflow-x-hidden">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#2B3139] bg-[#181A20] px-2.5 sm:px-8 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
        <div className="min-w-0 shrink">
          <div className="sm:hidden">
            <TradeEngineLogo size="sm" />
          </div>
          <div className="hidden sm:block">
            <TradeEngineLogo size="md" />
          </div>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setLeenaOpen(true)}
            aria-label="Chat with Lucia"
            title="Chat with Lucia"
            className="inline-flex items-center justify-center gap-1.5 px-2 sm:px-3 py-1.5 sm:py-2 rounded-lg bg-[#0ECB81]/10 border border-[#0ECB81]/40 text-xs sm:text-sm font-semibold text-[#0ECB81] hover:bg-[#0ECB81]/20 transition-colors whitespace-nowrap cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Lucia</span>
          </button>
          <button
            type="button"
            onClick={() => switchAuthMode('login')}
            className={`px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer touch-manipulation ${
              mode === 'login'
                ? 'bg-[#F0B90B] text-[#0B0E11]'
                : 'text-[#EAECEF] bg-[#2B3139]/50 hover:bg-[#2B3139]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => switchAuthMode('register')}
            className={`px-2.5 sm:px-4 py-1.5 sm:py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer touch-manipulation ${
              mode === 'register'
                ? 'bg-[#F0B90B] text-[#0B0E11]'
                : 'bg-[#0B0E11] border border-[#F0B90B]/60 text-[#F0B90B] hover:bg-[#F0B90B] hover:text-[#0B0E11]'
            }`}
          >
            Register
          </button>
        </div>
      </header>

      {/* Main Front-Centered Auth Form */}
      <main className="flex-1 w-full max-w-md mx-auto px-3 sm:px-4 pt-4 pb-20 sm:py-8 flex flex-col justify-start sm:justify-center">
        <section className="w-full" ref={authCardRef}>
          <div className="bg-[#181A20] border border-[#2B3139] rounded-2xl p-4 sm:p-7 w-full shadow-2xl">
            {mode !== 'recover' ? (
              <div className="flex items-center gap-1 p-1 bg-[#0B0E11] border border-[#2B3139] rounded-xl mb-5">
                <button
                  type="button"
                  onClick={() => switchAuthMode('login')}
                  className={`flex-1 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer touch-manipulation ${
                    mode === 'login'
                      ? 'bg-[#2B3139] text-[#EAECEF]'
                      : 'text-[#848E9C] hover:text-[#EAECEF]'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => switchAuthMode('register')}
                  className={`flex-1 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors cursor-pointer touch-manipulation ${
                    mode === 'register'
                      ? 'bg-[#2B3139] text-[#EAECEF]'
                      : 'text-[#848E9C] hover:text-[#EAECEF]'
                  }`}
                >
                  Sign Up
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                  setRecoveryMsg(null);
                }}
                className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#F0B90B] hover:underline"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Sign In
              </button>
            )}

            <div className="mb-5">
              <h2 className="text-xl font-bold text-[#EAECEF]">
                {mode === 'register'
                  ? 'Create Public Account'
                  : mode === 'recover'
                  ? 'Retrieve Lost UID & Reset Password'
                  : 'Sign in to Trade Engine'}
              </h2>
              <p className="text-xs text-[#848E9C] mt-1">
                {mode === 'register'
                  ? 'Register with your email and mobile number to receive your unique Trade Engine UID.'
                  : mode === 'recover'
                  ? 'Dual-verification security: enter BOTH your registered Email Address and Mobile Number to retrieve your UID or reset your password.'
                  : 'Sign in easily with your Email ID, Mobile Number, or Trade Engine UID.'}
              </p>
            </div>

            {activeSessionUid && onReturnToDashboard && (
              <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-[#0B0E11] border border-[#2B3139] flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[#848E9C]">
                  Active session: <strong className="font-mono text-[#EAECEF]">{activeSessionUid}</strong>
                </span>
                <button
                  type="button"
                  onClick={onReturnToDashboard}
                  className="text-[#F0B90B] hover:underline font-semibold cursor-pointer"
                >
                  Back to Dashboard
                </button>
              </div>
            )}

            {mode === 'register' && resolvedInitialRef && (
              <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-[#0ECB81]/10 border border-[#0ECB81]/35 text-xs text-[#0ECB81] flex items-center justify-between gap-2">
                <span>
                  Referral link detected · Sponsor UID:{' '}
                  <strong className="font-mono">{resolvedInitialRef}</strong>
                </span>
              </div>
            )}

            {error && (
              <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-[#F6465D]/10 border border-[#F6465D]/30 text-xs text-[#F6465D]">
                {error}
              </div>
            )}

            {recoveryMsg && (
              <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-[#0ECB81]/10 border border-[#0ECB81]/30 text-xs text-[#0ECB81]">
                {recoveryMsg}
              </div>
            )}

            {mode === 'recover' ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B0E11] border border-[#2B3139] rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setRecoverTab('member');
                      setError(null);
                      setRecoveryMsg(null);
                    }}
                    className={`h-8 rounded-lg text-xs font-semibold transition-colors ${
                      recoverTab === 'member'
                        ? 'bg-[#2B3139] text-[#F0B90B]'
                        : 'text-[#848E9C] hover:text-[#EAECEF]'
                    }`}
                  >
                    Member Recovery
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRecoverTab('admin');
                      setError(null);
                      setRecoveryMsg(null);
                    }}
                    className={`h-8 rounded-lg text-xs font-semibold transition-colors ${
                      recoverTab === 'admin'
                        ? 'bg-[#2B3139] text-[#F0B90B]'
                        : 'text-[#848E9C] hover:text-[#EAECEF]'
                    }`}
                  >
                    Super Admin Reset
                  </button>
                </div>

                {recoverTab === 'admin' ? (
                  <form onSubmit={handleAdminPasswordReset} className="space-y-3.5">
                    <div className="p-3 rounded-xl bg-[#0B0E11] border border-[#2B3139] text-[11px] text-[#848E9C] space-y-1.5">
                      <div className="font-bold text-[#F0B90B]">
                        Environment Variable Reset (TE-ADMIN-0001)
                      </div>
                      <p>
                        Enter your server-configured <code className="text-[#EAECEF]">ADMIN_PASSWORD_RESET_KEY</code> variable from Secrets to set a new Super Admin password.
                      </p>
                      {adminResetStatus && (
                        <div className="flex flex-wrap gap-2 pt-1 text-[10px] font-mono">
                          <span
                            className={`px-2 py-0.5 rounded border ${
                              adminResetStatus.resetKeyConfigured
                                ? 'border-[#0ECB81]/40 text-[#0ECB81] bg-[#0ECB81]/10'
                                : 'border-[#F6465D]/40 text-[#F6465D] bg-[#F6465D]/10'
                            }`}
                          >
                            ADMIN_PASSWORD_RESET_KEY: {adminResetStatus.resetKeyConfigured ? 'CONFIGURED' : 'NOT SET'}
                          </span>
                          {adminResetStatus.envPasswordOverrideActive && (
                            <span className="px-2 py-0.5 rounded border border-[#F0B90B]/40 text-[#F0B90B] bg-[#F0B90B]/10">
                              SUPER_ADMIN_PASSWORD OVERRIDE ACTIVE
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#848E9C] mb-1.5">
                        ADMIN_PASSWORD_RESET_KEY
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={adminResetKey}
                        onChange={(e) => setAdminResetKey(e.target.value)}
                        placeholder="Enter server ADMIN_PASSWORD_RESET_KEY"
                        className="w-full h-11 px-3.5 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm font-mono text-[#EAECEF] outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#848E9C] mb-1.5">
                        New Super Admin Password
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        maxLength={128}
                        value={adminNewPass}
                        onChange={(e) => setAdminNewPass(e.target.value)}
                        placeholder="Minimum 8 characters"
                        className="w-full h-11 px-3.5 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm text-[#EAECEF] outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#848E9C] mb-1.5">
                        Confirm New Password
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        maxLength={128}
                        value={adminConfirmPass}
                        onChange={(e) => setAdminConfirmPass(e.target.value)}
                        placeholder="Re-enter new Super Admin password"
                        className="w-full h-11 px-3.5 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm text-[#EAECEF] outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full h-10 rounded-lg bg-[#F0B90B] hover:bg-[#FCD535] disabled:opacity-60 text-[#0B0E11] font-bold text-sm transition-colors"
                    >
                      {loading ? 'Resetting Admin Password...' : 'Reset Super Admin Password'}
                    </button>
                  </form>
                ) : (
                <>
                <form onSubmit={handleLookupAccount} className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-[#848E9C] mb-1.5">
                      Registered Email Address
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#848E9C] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        value={recoverEmail}
                        onChange={(e) => setRecoverEmail(e.target.value)}
                        placeholder="trader@example.com"
                        className="w-full h-11 pl-10 pr-3.5 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm text-[#EAECEF] outline-none transition-colors"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#848E9C] mb-1.5">
                      Registered Mobile Number
                    </label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-[#848E9C] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        required
                        value={recoverMobile}
                        onChange={(e) => setRecoverMobile(e.target.value)}
                        placeholder="+14158902417 or 9876543210"
                        className="w-full h-11 pl-10 pr-3.5 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm font-mono text-[#EAECEF] outline-none transition-colors"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full h-10 rounded-lg bg-[#F0B90B] hover:bg-[#FCD535] disabled:opacity-60 text-[#0B0E11] font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                  >
                    {loading ? 'Verifying Account...' : 'Verify Both & Retrieve UID'}
                  </button>
                </form>

                {recoveryAccount && (
                  <div className="space-y-4 pt-3 border-t border-[#2B3139]">
                    <div className="rounded-xl bg-[#0B0E11] border border-[#0ECB81]/40 p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[#848E9C]">Retrieved Trade Engine UID</span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(recoveryAccount.tradeEngineUid).catch(() => undefined);
                            setCopiedUid(true);
                            setTimeout(() => setCopiedUid(false), 1800);
                          }}
                          className="text-[11px] font-semibold text-[#F0B90B] inline-flex items-center gap-1"
                        >
                          {copiedUid ? <Check className="w-3.5 h-3.5 text-[#0ECB81]" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiedUid ? 'Copied' : 'Copy UID'}
                        </button>
                      </div>
                      <div className="text-lg font-mono font-extrabold text-[#0ECB81]">
                        {recoveryAccount.tradeEngineUid}
                      </div>
                      <div className="text-[11px] text-[#848E9C] space-y-0.5">
                        <div>Name: <span className="text-[#EAECEF]">{recoveryAccount.fullName}</span></div>
                        <div>Email: <span className="text-[#EAECEF] font-mono">{recoveryAccount.email}</span></div>
                        {recoveryAccount.fullMobile && (
                          <div>Mobile: <span className="text-[#EAECEF] font-mono">{recoveryAccount.fullMobile}</span></div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setLoginMethod('uid');
                          setLoginUid(formatUidWithPrefix(recoveryAccount.tradeEngineUid));
                          setPassword('');
                          setMode('login');
                          setError(null);
                        }}
                        className="w-full h-9 mt-1 rounded-lg bg-[#0ECB81]/15 hover:bg-[#0ECB81]/25 text-[#0ECB81] text-xs font-bold transition-colors"
                      >
                        Sign In Using UID ({recoveryAccount.tradeEngineUid})
                      </button>
                    </div>

                    <form onSubmit={handleResetPassword} className="space-y-3 pt-2 border-t border-[#2B3139]">
                      <div className="text-xs font-semibold text-[#EAECEF]">
                        Forgot Password? Set a New Password
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#848E9C] mb-1">New Password</label>
                        <input
                          type="password"
                          required
                          minLength={6}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Minimum 6 characters"
                          className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm text-[#EAECEF] outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#848E9C] mb-1">Confirm New Password</label>
                        <input
                          type="password"
                          required
                          minLength={6}
                          value={confirmNewPassword}
                          onChange={(e) => setConfirmNewPassword(e.target.value)}
                          placeholder="Re-enter new password"
                          className="w-full h-10 px-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm text-[#EAECEF] outline-none"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full h-10 rounded-lg bg-[#2B3139] hover:bg-[#363C46] text-[#EAECEF] font-semibold text-xs transition-colors"
                      >
                        {loading ? 'Updating Password...' : 'Reset Password'}
                      </button>
                    </form>
                  </div>
                )}
                </>
                )}
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'register' && (
                  <div>
                    <label className="block text-xs font-medium text-[#848E9C] mb-1.5">Full Name</label>
                    <div className="relative">
                      <User className="w-4 h-4 text-[#848E9C] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Jordan Taylor"
                        className="w-full h-11 pl-10 pr-3.5 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm text-[#EAECEF] outline-none transition-colors"
                      />
                    </div>
                  </div>
                )}

                {mode === 'login' ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-1 p-1 bg-[#0B0E11] border border-[#2B3139] rounded-xl">
                      {(
                        [
                          { id: 'uid', label: 'User ID (UID)' },
                          { id: 'email', label: 'Email ID' },
                          { id: 'mobile', label: 'Mobile' },
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setLoginMethod(m.id);
                            setError(null);
                          }}
                          className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                            loginMethod === m.id
                              ? 'bg-[#2B3139] text-[#F0B90B]'
                              : 'text-[#848E9C] hover:text-[#EAECEF]'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>

                    {loginMethod === 'uid' && (
                      <div>
                        <label className="block text-xs font-medium text-[#848E9C] mb-1.5">
                          Trade Engine User ID (Numbers Only)
                        </label>
                        <UidInput
                          value={loginUid}
                          onChange={setLoginUid}
                          required
                          name="uid"
                          autoComplete="username"
                          placeholder="71210731"
                          className="h-11"
                        />
                      </div>
                    )}

                    {loginMethod === 'email' && (
                      <div>
                        <label className="block text-xs font-medium text-[#848E9C] mb-1.5">
                          Registered Email ID
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-[#848E9C] absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="email"
                            name="email"
                            autoComplete="email"
                            required
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="trader@example.com"
                            className="w-full h-11 pl-10 pr-3.5 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm text-[#EAECEF] outline-none transition-colors"
                          />
                        </div>
                      </div>
                    )}

                    {loginMethod === 'mobile' && (
                      <div>
                        <label className="block text-xs font-medium text-[#848E9C] mb-1.5">
                          Registered Mobile Number
                        </label>
                        <div className="flex gap-2">
                          <select
                            value={loginMobileCode}
                            onChange={(e) => setLoginMobileCode(e.target.value)}
                            aria-label="Login country dial code"
                            className="w-[140px] shrink-0 h-11 px-2.5 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-xs font-mono text-[#EAECEF] outline-none"
                          >
                            {COUNTRY_CODES.map((c) => (
                              <option key={c.code} value={c.code}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                          <div className="relative flex-1 min-w-0">
                            <Phone className="w-4 h-4 text-[#848E9C] absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="tel"
                              inputMode="numeric"
                              required
                              value={loginMobile}
                              onChange={(e) => setLoginMobile(e.target.value.replace(/\D/g, ''))}
                              placeholder="9876543210"
                              className="w-full h-11 pl-9 pr-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm font-mono text-[#EAECEF] outline-none transition-colors"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-[#848E9C] mb-1.5">
                      Email Address
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#848E9C] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        name="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="trader@example.com"
                        className="w-full h-11 pl-10 pr-3.5 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm text-[#EAECEF] outline-none transition-colors"
                      />
                    </div>
                  </div>
                )}

                {mode === 'register' && (
                  <div>
                    <label className="block text-xs font-medium text-[#848E9C] mb-1.5">
                      Mobile Number (with Country Code)
                    </label>
                    <div className="flex gap-2">
                      <select
                        value={countryCode}
                        onChange={(e) => setCountryCode(e.target.value)}
                        aria-label="Country dial code"
                        className="w-[140px] shrink-0 h-11 px-2.5 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-xs font-mono text-[#EAECEF] outline-none"
                      >
                        {COUNTRY_CODES.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                      <div className="relative flex-1 min-w-0">
                        <Phone className="w-4 h-4 text-[#848E9C] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="tel"
                          required
                          value={mobileNumber}
                          onChange={(e) => setMobileNumber(e.target.value.replace(/[^\d\s-]/g, ''))}
                          className="w-full h-11 pl-9 pr-3 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm font-mono text-[#EAECEF] outline-none transition-colors"
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-medium text-[#848E9C]">Password</label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('recover');
                          setError(null);
                          setRecoveryMsg(null);
                          setRecoveryAccount(null);
                          if (loginMethod === 'email' && email.includes('@')) {
                            setRecoverEmail(email);
                          } else if (loginMethod === 'mobile' && loginMobile) {
                            setRecoverMobile(`${loginMobileCode}${loginMobile}`);
                          }
                        }}
                        className="text-[11px] font-semibold text-[#F0B90B] hover:underline"
                      >
                        Forgot Password / Lost UID?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#848E9C] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      name="password"
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="w-full h-11 pl-10 pr-10 bg-[#0B0E11] border border-[#2B3139] focus:border-[#F0B90B] rounded-lg text-sm text-[#EAECEF] outline-none transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#848E9C] hover:text-[#EAECEF] p-1"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {mode === 'register' && (
                  <div>
                    <label className="block text-xs font-medium text-[#848E9C] mb-1.5">
                      Confirm Password
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#848E9C] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type={showConfirmPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className={`w-full h-11 pl-10 pr-10 bg-[#0B0E11] border rounded-lg text-sm text-[#EAECEF] outline-none transition-colors ${
                          confirmPassword && confirmPassword !== password
                            ? 'border-[#F6465D]'
                            : 'border-[#2B3139] focus:border-[#F0B90B]'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#848E9C] hover:text-[#EAECEF] p-1"
                        aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                      >
                        {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    {confirmPassword && confirmPassword !== password && (
                      <p className="text-[11px] text-[#F6465D] mt-1">Passwords do not match.</p>
                    )}
                  </div>
                )}

                {mode === 'register' && (
                  <div>
                    <label className="block text-xs font-medium text-[#848E9C] mb-1.5">
                      Sponsor Referral UID (Optional — Numbers Only)
                    </label>
                    <UidInput
                      value={referralCode}
                      onChange={setReferralCode}
                      placeholder=""
                      className="h-11"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-11 rounded-lg bg-[#F0B90B] hover:bg-[#FCD535] disabled:opacity-60 text-[#0B0E11] font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                >
                  {loading
                    ? 'Authenticating...'
                    : mode === 'register'
                    ? 'Create Account'
                    : 'Sign In to Terminal'}
                  {!loading && <ArrowRight className="w-4 h-4" />}
                </button>
              </form>
            )}
          </div>
        </section>
      </main>

      <button
        type="button"
        onClick={() => setLeenaOpen(true)}
        aria-label="Chat with Lucia"
        className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-4 py-3 rounded-full bg-[#0ECB81] text-[#0B0E11] font-bold text-xs shadow-2xl shadow-[#0ECB81]/25 hover:bg-[#0ECB81]/90 transition-transform active:scale-95 cursor-pointer"
      >
        <MessageSquare className="w-4 h-4" />
        <span>Ask Lucia</span>
      </button>

      {leenaOpen && (
        <Suspense fallback={null}>
          <PublicLeenaModal open={leenaOpen} onClose={() => setLeenaOpen(false)} />
        </Suspense>
      )}
    </div>
  );
};
