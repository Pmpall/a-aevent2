import React, { useState } from 'react';
import { ArrowLeft, KeyRound, Lock, LogIn, Mail, Phone, ShieldAlert, ShieldCheck } from 'lucide-react';
import { motion } from 'motion/react';
import {
  ACCOUNTING_STAFF_EMAIL,
  ACCOUNTING_STAFF_PASSCODE,
  ADMIN_PRIMARY_EMAIL,
  CUSTOMER_SERVICE_EMAIL,
  CUSTOMER_SERVICE_PHONE,
  EVENT_MANAGER_EMAIL,
  EVENT_MANAGER_PASSCODE,
  LOCAL_DEMO_ADMIN_PASSCODE,
} from '../constants/support';
import type { StaffRole } from '../types';
import { STAFF_ROLE_DESCRIPTIONS, STAFF_ROLE_LABELS } from '../utils/rbac';

const STAFF_LOGIN_PRESETS: {
  role: StaffRole;
  email: string;
  passcode: string;
}[] = [
  {
    role: 'administrator',
    email: ADMIN_PRIMARY_EMAIL,
    passcode: LOCAL_DEMO_ADMIN_PASSCODE,
  },
  {
    role: 'event_manager',
    email: EVENT_MANAGER_EMAIL,
    passcode: EVENT_MANAGER_PASSCODE,
  },
  {
    role: 'accounting_staff',
    email: ACCOUNTING_STAFF_EMAIL,
    passcode: ACCOUNTING_STAFF_PASSCODE,
  },
];

interface AdminAuthGateProps {
  isCloudMode: boolean;
  cloudUserEmail?: string | null;
  cloudIsAdmin: boolean;
  authError?: string | null;
  onGoogleSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onLocalAdminSignIn: (email: string, passcode: string) => Promise<boolean>;
  onReturnToClient: () => void;
  onSuccess?: () => void;
}

export function AdminAuthGate({
  isCloudMode,
  cloudUserEmail,
  cloudIsAdmin,
  authError,
  onGoogleSignIn,
  onSignOut,
  onLocalAdminSignIn,
  onReturnToClient,
  onSuccess,
}: AdminAuthGateProps) {
  const [email, setEmail] = useState('');
  const [passcode, setPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onLocalAdminSignIn(email, passcode);
      onSuccess?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to authorize admin access.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="max-w-lg mx-auto my-6"
    >
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950 text-white px-6 py-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
              {isCloudMode && cloudUserEmail && !cloudIsAdmin ? (
                <ShieldAlert className="w-5 h-5 text-amber-300" />
              ) : (
                <Lock className="w-5 h-5 text-emerald-300" />
              )}
            </div>
            <div>
              <h2 className="text-base font-semibold font-display">
                Admin &amp; Staff Login Required
              </h2>
              <p className="text-xs text-slate-300 mt-0.5">
                Role-based access for A&amp;A events Administrators, Event Managers, and Accounting Staff
              </p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {isCloudMode && cloudUserEmail && !cloudIsAdmin ? (
            <div className="space-y-4">
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-1.5">
                <p className="font-semibold">Access Restricted for {cloudUserEmail}</p>
                <p className="leading-relaxed">
                  You are signed in as a client account. Admin operations require an authorized admin account ({ADMIN_PRIMARY_EMAIL}).
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <button
                  type="button"
                  onClick={onSignOut}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Sign Out &amp; Switch Account
                </button>
                <button
                  type="button"
                  onClick={onReturnToClient}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Client Portal
                </button>
              </div>
            </div>
          ) : (
            <>
              {(error || authError) && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                  {error || authError}
                </div>
              )}

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={onGoogleSignIn}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
                >
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  Sign in with Google ({ADMIN_PRIMARY_EMAIL})
                </button>
              </div>

              {!isCloudMode && (
                <>
                  <div className="relative">
                    <div className="absolute inset-0 flex items-center">
                      <span className="w-full border-t border-slate-200" />
                    </div>
                    <div className="relative flex justify-center text-xs">
                      <span className="bg-white px-2.5 text-slate-400">
                        Or sign in by staff role
                      </span>
                    </div>
                  </div>

                  <form onSubmit={handleSubmit} className="space-y-3.5">
                    <div>
                      <label htmlFor="admin-email" className="block text-xs font-medium text-slate-700 mb-1">
                        Authorized Staff Email
                      </label>
                      <input
                        id="admin-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={ADMIN_PRIMARY_EMAIL}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                      />
                    </div>
                    <div>
                      <label htmlFor="admin-passcode" className="block text-xs font-medium text-slate-700 mb-1">
                        Role Access Passcode
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          id="admin-passcode"
                          type="password"
                          required
                          value={passcode}
                          onChange={(e) => setPasscode(e.target.value)}
                          placeholder="Enter staff passcode"
                          className="w-full pl-9 pr-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                        />
                      </div>
                    </div>

                    <div className="bg-slate-50 border border-slate-200 rounded-lg divide-y divide-slate-200 text-xs">
                      {STAFF_LOGIN_PRESETS.map((preset) => (
                        <div
                          key={preset.role}
                          className="p-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900">
                              {STAFF_ROLE_LABELS[preset.role]}{' '}
                              <span className="font-mono font-normal text-slate-500">
                                ({preset.passcode})
                              </span>
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {preset.email} · {STAFF_ROLE_DESCRIPTIONS[preset.role]}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setEmail(preset.email);
                              setPasscode(preset.passcode);
                            }}
                            className="text-blue-700 hover:text-blue-900 font-medium whitespace-nowrap shrink-0"
                          >
                            Fill
                          </button>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center gap-2.5 pt-1">
                      <button
                        type="submit"
                        disabled={submitting}
                        className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 transition-colors"
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        {submitting ? 'Verifying...' : 'Authorize Staff Access'}
                      </button>
                      <button
                        type="button"
                        onClick={onReturnToClient}
                        className="px-3.5 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
                      >
                        Client Portal
                      </button>
                    </div>
                  </form>
                </>
              )}
            </>
          )}

          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <Phone className="w-3.5 h-3.5 text-slate-400" />
              Customer Service:{' '}
              <a href={`tel:${CUSTOMER_SERVICE_PHONE}`} className="font-mono text-slate-700 hover:underline">
                {CUSTOMER_SERVICE_PHONE}
              </a>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-slate-400" />
              <a href={`mailto:${CUSTOMER_SERVICE_EMAIL}`} className="text-slate-700 hover:underline">
                {CUSTOMER_SERVICE_EMAIL}
              </a>
            </span>
          </div>
        </div>
      </section>
    </motion.div>
  );
}
