import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Lock, LogIn, MailCheck, RefreshCw, UserPlus, X } from 'lucide-react';
import { VerificationRequiredError } from '../../hooks/useEventBillingStore';
import type { ClientAccount, RegistrationVerificationChallenge } from '../../types';

interface ClientAuthModalProps {
  open: boolean;
  reason?: string | null;
  onClose: () => void;
  onSignIn: (email: string, password: string) => Promise<unknown>;
  onRegister: (input: {
    name: string;
    company: string;
    email: string;
    phone: string;
    billingAddress: string;
    password: string;
  }) => Promise<RegistrationVerificationChallenge>;
  onVerifyCode: (email: string, code: string) => Promise<ClientAccount>;
  onResendCode: (email: string) => Promise<RegistrationVerificationChallenge>;
  onGoogleSignIn: () => Promise<void>;
  onRegisterSuccess?: (account: ClientAccount) => void;
  onSuccess?: (meta?: { isNewAccount?: boolean }) => void;
}

export function ClientAuthModal({
  open,
  reason,
  onClose,
  onSignIn,
  onRegister,
  onVerifyCode,
  onResendCode,
  onGoogleSignIn,
  onRegisterSuccess,
  onSuccess,
}: ClientAuthModalProps) {
  const [tab, setTab] = useState<'signin' | 'register'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Registration fields
  const [name, setName] = useState('');
  const [company, setCompany] = useState('');
  const [phone, setPhone] = useState('+254 ');
  const [billingAddress, setBillingAddress] = useState('');
  const [regPassword, setRegPassword] = useState('');

  // Email verification challenge state
  const [pendingVerification, setPendingVerification] =
    useState<RegistrationVerificationChallenge | null>(null);
  const [verificationCode, setVerificationCode] = useState('');
  const [resendStatus, setResendStatus] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTab('signin');
    setPendingVerification(null);
    setVerificationCode('');
    setResendStatus(null);
    setError(null);
  }, [open]);

  useEffect(() => {
    setError(null);
  }, [tab]);

  if (!open) return null;

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onSignIn(email, password);
      onClose();
      onSuccess?.();
    } catch (err) {
      if (err instanceof VerificationRequiredError) {
        setPendingVerification(err.challenge);
        setVerificationCode('');
        setResendStatus(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to sign in.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResendStatus(null);
    setSubmitting(true);
    try {
      const challenge = await onRegister({
        name,
        company,
        email,
        phone,
        billingAddress,
        password: regPassword,
      });
      setPendingVerification(challenge);
      setVerificationCode('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create client account.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingVerification) return;
    setError(null);
    setSubmitting(true);
    try {
      const verifiedAccount = await onVerifyCode(pendingVerification.email, verificationCode);
      onClose();
      onRegisterSuccess?.(verifiedAccount);
      onSuccess?.({ isNewAccount: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (!pendingVerification) return;
    setError(null);
    setResendStatus(null);
    setSubmitting(true);
    try {
      const refreshed = await onResendCode(pendingVerification.email);
      setPendingVerification((prev) =>
        prev
          ? {
              ...prev,
              deliveryMode: refreshed.deliveryMode,
              expiresInMinutes: refreshed.expiresInMinutes,
              previewCode: refreshed.previewCode,
            }
          : refreshed
      );
      setVerificationCode('');
      setResendStatus(`A new verification code has been sent to ${pendingVerification.email}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resend verification code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await onGoogleSignIn();
      onClose();
      onSuccess?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="client-auth-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              {pendingVerification ? (
                <MailCheck className="w-4 h-4 text-emerald-700" />
              ) : (
                <Lock className="w-4 h-4 text-slate-700" />
              )}
              <h2 id="client-auth-title" className="text-base font-semibold text-slate-900">
                {pendingVerification ? 'Verify Your Email' : 'Client Account Required'}
              </h2>
            </div>
              <p className="text-xs text-slate-500 mt-1">
              {pendingVerification
                ? pendingVerification.smtpFallback
                  ? `Your account details for ${pendingVerification.email} are saved. Enter the 6-digit verification code below to activate your account.`
                  : `We sent a 6-digit verification code to ${pendingVerification.email}. Enter it below to activate your account.`
                : reason ||
                  'Sign in or register an A&A events client account to book Kenyan venues, settle invoices, and download PDF receipts.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!pendingVerification && (
          <div className="px-6 pt-4">
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'signin'}
                onClick={() => setTab('signin')}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                  tab === 'signin'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'register'}
                onClick={() => setTab('register')}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                  tab === 'register'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Create Account
              </button>
            </div>
          </div>
        )}

        <div className="p-6 overflow-y-auto space-y-4">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 space-y-2">
              <p>{error}</p>
              {tab === 'register' && error.toLowerCase().includes('already exists') && (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setTab('signin');
                  }}
                  className="font-semibold text-red-900 underline hover:no-underline"
                >
                  Switch to Sign In with {email}
                </button>
              )}
            </div>
          )}

          {pendingVerification ? (
            <form onSubmit={handleVerifySubmit} className="space-y-4">
              {resendStatus && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>{resendStatus}</span>
                </div>
              )}

              {pendingVerification.deliveryMode === 'preview' && pendingVerification.previewCode && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-950 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold">
                      {pendingVerification.smtpFallback
                        ? 'Verification Code Ready (Email Outbox Fallback)'
                        : 'Email Preview Outbox'}
                    </p>
                    <button
                      type="button"
                      onClick={() => setVerificationCode(pendingVerification.previewCode ?? '')}
                      className="px-2 py-1 text-[11px] font-semibold text-amber-950 bg-amber-200/80 hover:bg-amber-300 rounded-md transition-colors"
                    >
                      Fill Code
                    </button>
                  </div>
                  <p>
                    {pendingVerification.fallbackReason ||
                      'Enter this 6-digit verification code below to activate your account:'}{' '}
                    <span className="font-mono font-bold text-sm tracking-wider text-slate-900">
                      {pendingVerification.previewCode}
                    </span>
                  </p>
                </div>
              )}

              <div>
                <label htmlFor="verify-code" className="block text-xs font-medium text-slate-700 mb-1.5">
                  6-Digit Verification Code (expires in {pendingVerification.expiresInMinutes} min)
                </label>
                <input
                  id="verify-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  maxLength={6}
                  value={verificationCode}
                  onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full px-3 py-2.5 text-center font-mono text-lg tracking-[0.35em] border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || verificationCode.length < 6}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50"
              >
                <MailCheck className="w-3.5 h-3.5" />
                {submitting ? 'Verifying Code...' : 'Verify & Activate Account'}
              </button>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setPendingVerification(null);
                    setError(null);
                    setResendStatus(null);
                  }}
                  className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleResend}
                  className="inline-flex items-center gap-1 font-medium text-blue-700 hover:text-blue-900 disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Resend Code
                </button>
              </div>
            </form>
          ) : tab === 'signin' ? (
            <form onSubmit={handleSignInSubmit} className="space-y-3.5">
              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Email Address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="wanjiku@savannaharch.co.ke"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div>
                <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700 mb-1">
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
              >
                <LogIn className="w-3.5 h-3.5" />
                {submitting ? 'Signing in...' : 'Sign In to Client Portal'}
              </button>

              <div className="pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={handleGoogle}
                  disabled={submitting}
                  className="w-full px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
                >
                  Continue with Google Account
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleRegisterSubmit} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="reg-name" className="block text-xs font-medium text-slate-700 mb-1">
                    Full Name
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Grace Muthoni"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label htmlFor="reg-company" className="block text-xs font-medium text-slate-700 mb-1">
                    Company / Organization
                  </label>
                  <input
                    id="reg-company"
                    type="text"
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    placeholder="Optional"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="reg-email" className="block text-xs font-medium text-slate-700 mb-1">
                    Email Address
                  </label>
                  <input
                    id="reg-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="grace@company.co.ke"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label htmlFor="reg-phone" className="block text-xs font-medium text-slate-700 mb-1">
                    Phone Number
                  </label>
                  <input
                    id="reg-phone"
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+254 712 345 678"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="reg-address" className="block text-xs font-medium text-slate-700 mb-1">
                  Billing Address
                </label>
                <input
                  id="reg-address"
                  type="text"
                  value={billingAddress}
                  onChange={(e) => setBillingAddress(e.target.value)}
                  placeholder="Westlands / Kilimani / Nyali, Kenya"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div>
                <label htmlFor="reg-password" className="block text-xs font-medium text-slate-700 mb-1">
                  Create Password
                </label>
                <input
                  id="reg-password"
                  type="password"
                  required
                  minLength={4}
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="Minimum 4 characters"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
              >
                <UserPlus className="w-3.5 h-3.5" />
                {submitting ? 'Creating Account...' : 'Create Client Account'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
