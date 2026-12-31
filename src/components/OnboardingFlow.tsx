import { useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type {
  EmploymentType,
  ExperienceLevel,
  NotificationFrequency,
  User,
  WorkplaceType,
} from '../shared/types';
import { BrandMark } from './BrandMark';

interface OnboardingFlowProps {
  user: User;
  localVerificationToken?: string;
  onComplete: (updatedUser: User) => void;
}

const ROLE_PRESETS = [
  'Software Development Engineer I',
  'Software Engineer',
  'Backend Engineer',
  'Frontend Engineer',
  'Full Stack Developer',
  'Security Engineer',
  'Research Engineer',
  'Machine Learning Engineer',
  'DevOps Engineer',
  'Data Engineer',
];

const COMPANY_PRESETS = ['Stripe', 'Cloudflare', 'Discord', 'Vercel', 'Linear', 'Ramp', 'Notion', 'Palantir'];
const SKILL_PRESETS = ['TypeScript', 'Python', 'Go', 'Rust', 'React', 'PostgreSQL', 'Kubernetes', 'AWS', 'Distributed Systems', 'Security'];

const HIRING_FOCUS_PRESETS = [
  'Backend Engineering',
  'Frontend Engineering',
  'Full Stack',
  'Machine Learning / AI',
  'Security',
  'DevOps / SRE',
  'Data Engineering',
  'Product Management',
  'Design',
];

const COMPANY_SIZES = ['1–10', '11–50', '51–200', '201–1,000', '1,000+'];

export function OnboardingFlow({ user, localVerificationToken, onComplete }: OnboardingFlowProps) {
  const isRecruiterOnly = user.accountRole === 'recruiter';
  const [step, setStep] = useState(1);
  const [fullName, setFullName] = useState(user.fullName);
  const [preferredTitles, setPreferredTitles] = useState<string[]>(['Software Development Engineer I', 'Backend Engineer']);
  const [customTitle, setCustomTitle] = useState('');
  const [experienceLevel, setExperienceLevel] = useState<ExperienceLevel | ''>('entry');
  const [locationsText, setLocationsText] = useState('Remote, San Francisco, Seattle');
  const [workplacePreference, setWorkplacePreference] = useState<WorkplaceType | 'any'>('any');
  const [preferredCompanies, setPreferredCompanies] = useState<string[]>([]);
  const [skills, setSkills] = useState<string[]>(['TypeScript', 'Python']);
  const [employmentType, setEmploymentType] = useState<EmploymentType | 'any'>('full_time');
  const [notificationFrequency, setNotificationFrequency] = useState<NotificationFrequency>('instant');
  const [verifying, setVerifying] = useState(false);
  const [verifiedNow, setVerifiedNow] = useState(user.emailVerified);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Recruiter onboarding state
  const [companyName, setCompanyName] = useState('');
  const [companyWebsite, setCompanyWebsite] = useState('');
  const [companySize, setCompanySize] = useState('11–50');
  const [industry, setIndustry] = useState('Software / Technology');
  const [headquarters, setHeadquarters] = useState('');
  const [hiringTitle, setHiringTitle] = useState('Technical Recruiter');
  const [companyDescription, setCompanyDescription] = useState('');
  const [hiringFocus, setHiringFocus] = useState<string[]>(['Backend Engineering', 'Full Stack']);

  const toggleItem = (list: string[], setList: (next: string[]) => void, value: string) => {
    setList(list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
  };

  const addCustomTitle = () => {
    const clean = customTitle.trim();
    if (clean && !preferredTitles.includes(clean)) {
      setPreferredTitles([...preferredTitles, clean]);
      setCustomTitle('');
    }
  };

  const handleQuickVerify = async () => {
    if (!localVerificationToken) return;
    setVerifying(true);
    try {
      await api.verifyEmail(localVerificationToken);
      setVerifiedNow(true);
    } finally {
      setVerifying(false);
    }
  };

  const submitRecruiterOnboarding = async (skipOptional = false) => {
    const name = companyName.trim();
    if (!skipOptional && name.length < 2) {
      setError('Please enter your company name to continue.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await api.updateRecruiterProfile({
        companyName: name || `${user.fullName || 'Hiring'} Team`,
        companyWebsite: skipOptional ? '' : companyWebsite.trim(),
        companySize: skipOptional ? '' : companySize,
        industry: skipOptional ? '' : industry.trim(),
        headquarters: skipOptional ? '' : headquarters.trim(),
        companyDescription: skipOptional ? '' : companyDescription.trim(),
        hiringTitle: skipOptional ? '' : hiringTitle.trim(),
        hiringFocus: skipOptional ? [] : hiringFocus,
        completeOnboarding: true,
      });
      onComplete(res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save company profile.');
    } finally {
      setSaving(false);
    }
  };

  const submitOnboarding = async (skipOptional = false) => {
    setSaving(true);
    setError(null);
    try {
      const locs = skipOptional
        ? []
        : locationsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);

      const res = await api.updateProfile({
        fullName: fullName.trim() || user.fullName,
        preferredTitles: skipOptional && preferredTitles.length === 0 ? ['Software Engineer'] : preferredTitles,
        experienceLevel: skipOptional ? '' : experienceLevel,
        preferredLocations: locs,
        workplacePreference: skipOptional ? 'any' : workplacePreference,
        preferredCompanies: skipOptional ? [] : preferredCompanies,
        skills: skipOptional ? [] : skills,
        employmentType: skipOptional ? 'any' : employmentType,
        notificationFrequency,
        completeOnboarding: true,
        createInitialSubscription: true,
      });
      onComplete(res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save onboarding preferences.');
    } finally {
      setSaving(false);
    }
  };

  if (isRecruiterOnly) {
    return (
      <div className="min-h-screen bg-[#081016] text-slate-100 flex flex-col">
        <header className="border-b border-slate-800 px-6 py-4 flex items-center justify-between">
          <BrandMark size="sm" />
          <button
            type="button"
            onClick={() => submitRecruiterOnboarding(true)}
            disabled={saving}
            className="text-xs font-medium text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            Skip optional setup
          </button>
        </header>

        <main className="flex-1 mx-auto w-full max-w-3xl px-6 py-10">
          {localVerificationToken && !verifiedNow && (
            <div className="mb-6 rounded-xl border border-blue-500/30 bg-blue-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
              <span className="text-blue-200">
                Confirm your email address (<span className="font-mono text-xs">{user.email}</span>) for applicant alerts.
              </span>
              <button
                type="button"
                onClick={handleQuickVerify}
                disabled={verifying}
                className="rounded-lg bg-blue-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-400 cursor-pointer"
              >
                {verifying ? 'Verifying...' : 'Verify Email Now'}
              </button>
            </div>
          )}

          <div className="mb-6">
            <p className="font-mono text-xs text-blue-400">Recruiter Setup</p>
            <h1 className="mt-1 font-display text-2xl font-bold text-white">Set up your company hiring workspace</h1>
            <p className="mt-1 text-sm text-slate-400">
              Publish roles directly to job seekers, review applicants, and connect with opted-in talent.
            </p>
          </div>

          {error && (
            <div role="alert" className="mb-5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
              {error}
            </div>
          )}

          <div className="rounded-2xl border border-slate-800 bg-[#0e1720] p-6 sm:p-8 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="rec-ob-company" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Company name *
                </label>
                <input
                  id="rec-ob-company"
                  type="text"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Acme Labs"
                  className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="rec-ob-website" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Company website
                </label>
                <input
                  id="rec-ob-website"
                  type="url"
                  value={companyWebsite}
                  onChange={(e) => setCompanyWebsite(e.target.value)}
                  placeholder="https://acmelabs.com"
                  className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="rec-ob-industry" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Industry
                </label>
                <input
                  id="rec-ob-industry"
                  type="text"
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  placeholder="Software / FinTech"
                  className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="rec-ob-size" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Company size
                </label>
                <select
                  id="rec-ob-size"
                  value={companySize}
                  onChange={(e) => setCompanySize(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3.5 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
                >
                  {COMPANY_SIZES.map((sz) => (
                    <option key={sz} value={sz}>{sz} employees</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="rec-ob-hq" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Headquarters
                </label>
                <input
                  id="rec-ob-hq"
                  type="text"
                  value={headquarters}
                  onChange={(e) => setHeadquarters(e.target.value)}
                  placeholder="San Francisco / Remote"
                  className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="rec-ob-title" className="block text-xs font-medium text-slate-300 mb-1.5">
                Your hiring title
              </label>
              <input
                id="rec-ob-title"
                type="text"
                value={hiringTitle}
                onChange={(e) => setHiringTitle(e.target.value)}
                placeholder="Engineering Manager / Talent Lead"
                className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
              />
            </div>

            <div>
              <p className="text-xs font-medium text-slate-300 mb-2">Primary hiring focus</p>
              <div className="flex flex-wrap gap-2">
                {HIRING_FOCUS_PRESETS.map((focus) => {
                  const active = hiringFocus.includes(focus);
                  return (
                    <button
                      key={focus}
                      type="button"
                      onClick={() => toggleItem(hiringFocus, setHiringFocus, focus)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'border-blue-400/70 bg-blue-500/15 text-blue-200'
                          : 'border-slate-700 bg-[#091117] text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      {focus}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label htmlFor="rec-ob-desc" className="block text-xs font-medium text-slate-300 mb-1.5">
                Short company overview (optional)
              </label>
              <textarea
                id="rec-ob-desc"
                rows={3}
                value={companyDescription}
                onChange={(e) => setCompanyDescription(e.target.value)}
                placeholder="What your team builds and why engineers enjoy working there..."
                className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between border-t border-slate-800 pt-5">
              <span className="text-xs text-slate-500">You can switch to Job Seeker mode anytime</span>
              <button
                type="button"
                disabled={saving}
                onClick={() => submitRecruiterOnboarding(false)}
                className="inline-flex items-center gap-2 rounded-lg bg-[#1ED760] px-5 py-2.5 text-sm font-bold text-[#06130d] hover:bg-[#22e568] disabled:opacity-50 cursor-pointer"
              >
                <Check className="h-4 w-4" />
                {saving ? 'Saving...' : 'Open Hiring Workspace'}
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#081016] text-slate-100 flex flex-col">
      <header className="border-b border-slate-800 px-6 py-4 flex items-center justify-between">
        <BrandMark size="sm" />
        <button
          type="button"
          onClick={() => submitOnboarding(true)}
          disabled={saving}
          className="text-xs font-medium text-slate-400 hover:text-white transition-colors cursor-pointer"
        >
          Skip optional setup
        </button>
      </header>

      <main className="flex-1 mx-auto w-full max-w-3xl px-6 py-10">
        {localVerificationToken && !verifiedNow && (
          <div className="mb-6 rounded-xl border border-blue-500/30 bg-blue-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="text-blue-200">
              Confirm your email address (<span className="font-mono text-xs">{user.email}</span>) for alert delivery.
            </span>
            <button
              type="button"
              onClick={handleQuickVerify}
              disabled={verifying}
              className="rounded-lg bg-blue-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-400 cursor-pointer"
            >
              {verifying ? 'Verifying...' : 'Verify Email Now'}
            </button>
          </div>
        )}

        <div className="flex items-center justify-between mb-6">
          <div>
            <p className="font-mono text-xs text-emerald-400 tabular-nums">Step {step} of 3</p>
            <h1 className="mt-1 font-display text-2xl font-bold text-white">
              {step === 1 && 'Target roles and experience level'}
              {step === 2 && 'Locations, workplace, and companies'}
              {step === 3 && 'Skills and alert cadence'}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            {[1, 2, 3].map((n) => (
              <span
                key={n}
                className={`h-1.5 w-10 rounded-full ${n <= step ? 'bg-[#1ED760]' : 'bg-slate-800'}`}
              />
            ))}
          </div>
        </div>

        {error && (
          <div role="alert" className="mb-5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        <div className="rounded-2xl border border-slate-800 bg-[#0e1720] p-6 sm:p-8 space-y-6">
          {step === 1 && (
            <>
              <div>
                <label htmlFor="ob-name" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Full name
                </label>
                <input
                  id="ob-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3.5 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
                />
              </div>

              <div>
                <p className="text-xs font-medium text-slate-300 mb-2">
                  Preferred job titles (creates your first active subscription)
                </p>
                <div className="flex flex-wrap gap-2">
                  {ROLE_PRESETS.map((role) => {
                    const active = preferredTitles.includes(role);
                    return (
                      <button
                        key={role}
                        type="button"
                        onClick={() => toggleItem(preferredTitles, setPreferredTitles, role)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-200'
                            : 'border-slate-700 bg-[#091117] text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        {role}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-3 flex gap-2">
                  <input
                    type="text"
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addCustomTitle();
                      }
                    }}
                    placeholder="Add custom role title..."
                    className="flex-1 rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={addCustomTitle}
                    className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="ob-exp" className="block text-xs font-medium text-slate-300 mb-1.5">
                    Experience level
                  </label>
                  <select
                    id="ob-exp"
                    value={experienceLevel}
                    onChange={(e) => setExperienceLevel(e.target.value as ExperienceLevel | '')}
                    className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3.5 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
                  >
                    <option value="">Any level</option>
                    <option value="intern">Intern / Co-op</option>
                    <option value="entry">Entry Level (0–2 yrs / SDE I)</option>
                    <option value="mid">Mid Level (2–5 yrs / SDE II)</option>
                    <option value="senior">Senior (5+ yrs)</option>
                    <option value="staff">Staff / Principal</option>
                    <option value="lead">Lead / Manager</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="ob-emp" className="block text-xs font-medium text-slate-300 mb-1.5">
                    Employment type
                  </label>
                  <select
                    id="ob-emp"
                    value={employmentType}
                    onChange={(e) => setEmploymentType(e.target.value as EmploymentType | 'any')}
                    className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3.5 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
                  >
                    <option value="any">Any employment type</option>
                    <option value="full_time">Full-time</option>
                    <option value="internship">Internship</option>
                    <option value="contract">Contract</option>
                    <option value="part_time">Part-time</option>
                  </select>
                </div>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div>
                <label htmlFor="ob-locs" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Preferred locations (comma-separated, optional)
                </label>
                <input
                  id="ob-locs"
                  type="text"
                  value={locationsText}
                  onChange={(e) => setLocationsText(e.target.value)}
                  placeholder="Remote, Seattle, New York, London"
                  className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                />
              </div>

              <div>
                <p className="text-xs font-medium text-slate-300 mb-2">Workplace preference</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(['any', 'remote', 'hybrid', 'onsite'] as const).map((wp) => (
                    <button
                      key={wp}
                      type="button"
                      onClick={() => setWorkplacePreference(wp)}
                      className={`rounded-lg border py-2 text-xs font-medium capitalize transition-colors cursor-pointer ${
                        workplacePreference === wp
                          ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-200'
                          : 'border-slate-700 bg-[#091117] text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      {wp}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-300 mb-2">Preferred companies (optional)</p>
                <div className="flex flex-wrap gap-2">
                  {COMPANY_PRESETS.map((comp) => {
                    const active = preferredCompanies.includes(comp);
                    return (
                      <button
                        key={comp}
                        type="button"
                        onClick={() => toggleItem(preferredCompanies, setPreferredCompanies, comp)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'border-blue-400/70 bg-blue-500/15 text-blue-200'
                            : 'border-slate-700 bg-[#091117] text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        {comp}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <div>
                <p className="text-xs font-medium text-slate-300 mb-2">Skills and technologies (optional)</p>
                <div className="flex flex-wrap gap-2">
                  {SKILL_PRESETS.map((skill) => {
                    const active = skills.includes(skill);
                    return (
                      <button
                        key={skill}
                        type="button"
                        onClick={() => toggleItem(skills, setSkills, skill)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-200'
                            : 'border-slate-700 bg-[#091117] text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        {skill}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label htmlFor="ob-freq" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Notification frequency
                </label>
                <select
                  id="ob-freq"
                  value={notificationFrequency}
                  onChange={(e) => setNotificationFrequency(e.target.value as NotificationFrequency)}
                  className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3.5 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none"
                >
                  <option value="instant">Instant alerts as jobs are discovered</option>
                  <option value="digest_30m">Digest every 30 minutes</option>
                  <option value="daily">Daily digest</option>
                  <option value="weekly">Weekly digest</option>
                </select>
              </div>
            </>
          )}

          <div className="flex items-center justify-between border-t border-slate-800 pt-5">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep(step - 1)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
              >
                Back
              </button>
            ) : (
              <span className="text-xs text-slate-500">All fields except name can be edited anytime</span>
            )}

            {step < 3 ? (
              <button
                type="button"
                onClick={() => setStep(step + 1)}
                className="inline-flex items-center gap-2 rounded-lg bg-[#1ED760] px-5 py-2.5 text-sm font-bold text-[#06130d] hover:bg-[#22e568] cursor-pointer"
              >
                Continue
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => submitOnboarding(false)}
                className="inline-flex items-center gap-2 rounded-lg bg-[#1ED760] px-5 py-2.5 text-sm font-bold text-[#06130d] hover:bg-[#22e568] disabled:opacity-50 cursor-pointer"
              >
                <Check className="h-4 w-4" />
                {saving ? 'Saving...' : 'Finish & Open Dashboard'}
              </button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
