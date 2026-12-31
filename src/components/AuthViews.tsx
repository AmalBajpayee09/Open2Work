import { useState, type FormEvent } from 'react';
import { ArrowLeft, CheckCircle2, Mail, ShieldCheck } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { AccountRole, User } from '../shared/types';
import { BrandMark } from './BrandMark';

export type AuthMode = 'login' | 'register' | 'forgot' | 'reset' | 'verify';

interface AuthViewsProps {
  initialMode: AuthMode;
  defaultRole?: AccountRole;
  onAuthenticated: (user: User, localVerificationToken?: string) => void;
  onBackToLanding: () => void;
}

export function AuthViews({ initialMode, defaultRole = 'job_seeker', onAuthenticated, onBackToLanding }: AuthViewsProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [accountRole, setAccountRole] = useState<AccountRole>(defaultRole);
  const [tokenInput, setTokenInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [googleNotice, setGoogleNotice] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      if (mode === 'register') {
        const res = await api.register({ email, password, fullName, accountRole });
        onAuthenticated(res.user, res.localVerificationToken);
      } else if (mode === 'login') {
        const res = await api.login({ email, password });
        onAuthenticated(res.user);
      } else if (mode === 'forgot') {
        const res = await api.forgotPassword(email);
        setNotice(res.message);
        if (res.localResetToken) {
          setTokenInput(res.localResetToken);
          setMode('reset');
        }
      } else if (mode === 'reset') {
        const res = await api.resetPassword(tokenInput, password);
        setNotice(res.message);
        setPassword('');
        setMode('login');
      } else if (mode === 'verify') {
        await api.verifyEmail(tokenInput);
        setNotice('Email verified. You may now sign in.');
        setMode('login');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#081016] text-slate-100 flex flex-col">
      <header className="border-b border-slate-800/80 px-6 py-4 flex items-center justify-between">
        <button
          type="button"
          onClick={onBackToLanding}
          className="inline-flex items-center gap-2 text-sm text-slate-300 hover:text-white transition-colors cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Home
        </button>
        <BrandMark size="sm" />
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#0e1720] p-8">
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            {mode === 'register' && 'Create your Open2Work account'}
            {mode === 'login' && 'Sign in to Open2Work'}
            {mode === 'forgot' && 'Reset your password'}
            {mode === 'reset' && 'Choose a new password'}
            {mode === 'verify' && 'Verify your email address'}
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            {mode === 'register' && 'Start monitoring official company ATS career pages in minutes.'}
            {mode === 'login' && 'Access your personalized job feed, subscriptions, and alerts.'}
            {mode === 'forgot' && 'Enter your account email to receive a password reset token.'}
            {mode === 'reset' && 'Enter the reset token and your new password below.'}
            {mode === 'verify' && 'Paste the verification token sent to your email.'}
          </p>

          {error && (
            <div role="alert" className="mt-5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
              {error}
            </div>
          )}
          {notice && (
            <div className="mt-5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200 flex items-start gap-2.5">
              <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0 text-emerald-400" />
              <span>{notice}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {mode === 'register' && (
              <>
                <fieldset>
                  <legend className="block text-xs font-medium text-slate-300 mb-1.5">I am using Open2Work as a</legend>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'job_seeker', label: 'Job Seeker' },
                        { id: 'recruiter', label: 'Recruiter' },
                        { id: 'both', label: 'Both' },
                      ] as const
                    ).map((opt) => {
                      const active = accountRole === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setAccountRole(opt.id)}
                          aria-pressed={active}
                          className={`rounded-lg border py-2 px-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                            active
                              ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-200'
                              : 'border-slate-700 bg-[#091117] text-slate-300 hover:border-slate-600'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
                <div>
                  <label htmlFor="auth-fullname" className="block text-xs font-medium text-slate-300 mb-1.5">
                    Full name
                  </label>
                  <input
                    id="auth-fullname"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Alex Rivera"
                    className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                  />
                </div>
              </>
            )}

            {(mode === 'register' || mode === 'login' || mode === 'forgot') && (
              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Email address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@domain.com"
                  className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                />
              </div>
            )}

            {(mode === 'reset' || mode === 'verify') && (
              <div>
                <label htmlFor="auth-token" className="block text-xs font-medium text-slate-300 mb-1.5">
                  {mode === 'reset' ? 'Reset token' : 'Verification token'}
                </label>
                <input
                  id="auth-token"
                  type="text"
                  required
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="Paste token"
                  className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3.5 py-2.5 font-mono text-xs text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                />
              </div>
            )}

            {(mode === 'register' || mode === 'login' || mode === 'reset') && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="auth-password" className="block text-xs font-medium text-slate-300">
                    {mode === 'reset' ? 'New password' : 'Password'}
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setNotice(null);
                        setMode('forgot');
                      }}
                      className="text-xs text-emerald-400 hover:text-emerald-300 cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={mode === 'login' ? 1 : 8}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'login' ? 'Enter password' : 'At least 8 characters'}
                  className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-[#1ED760] py-2.5 text-sm font-bold text-[#06130d] hover:bg-[#22e568] disabled:opacity-50 transition-colors cursor-pointer"
            >
              {loading
                ? 'Please wait...'
                : mode === 'register'
                  ? 'Create Account'
                  : mode === 'login'
                    ? 'Sign In'
                    : mode === 'forgot'
                      ? 'Send Reset Link'
                      : mode === 'reset'
                        ? 'Update Password'
                        : 'Verify Email'}
            </button>
          </form>

          {(mode === 'login' || mode === 'register') && (
            <div className="mt-6 border-t border-slate-800 pt-5">
              <button
                type="button"
                onClick={() => setGoogleNotice(true)}
                className="w-full rounded-lg border border-slate-700 bg-[#0b131b] py-2.5 px-4 text-sm font-medium text-slate-200 hover:bg-slate-800/70 transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <ShieldCheck className="h-4 w-4 text-blue-400" />
                Continue with Google
              </button>
              {googleNotice && (
                <p className="mt-2.5 text-xs text-slate-400 leading-relaxed">
                  Google OAuth architecture is ready—configure <span className="font-mono text-slate-300">GOOGLE_OAUTH_CLIENT_ID</span> in your environment to enable Google Sign-In. Email and password sign-in is active now.
                </p>
              )}
            </div>
          )}

          <div className="mt-6 flex items-center justify-between text-xs text-slate-400">
            {mode === 'login' ? (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode('register');
                }}
                className="text-emerald-400 hover:text-emerald-300 cursor-pointer"
              >
                Need an account? Register
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode('login');
                }}
                className="text-emerald-400 hover:text-emerald-300 cursor-pointer"
              >
                Already have an account? Sign in
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setError(null);
                setMode('verify');
              }}
              className="inline-flex items-center gap-1 hover:text-slate-200 cursor-pointer"
            >
              <Mail className="h-3.5 w-3.5" />
              Verify email
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
