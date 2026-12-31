import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ExternalLink,
  Menu,
  X,
} from 'lucide-react';
import { api, formatRelativeTime } from '../lib/api';
import type { AccountRole, PublicMetrics } from '../shared/types';
import { BrandMark } from './BrandMark';
import { RadarHeroVisual } from './RadarHeroVisual';

interface LandingPageProps {
  onNavigateAuth: (mode: 'login' | 'register', defaultRole?: AccountRole) => void;
  onEnterDashboard?: () => void;
  isAuthenticated: boolean;
}

const HOW_IT_WORKS_STEPS = [
  {
    num: '01',
    title: 'Define your target roles and guardrails',
    detail:
      'Subscribe to multiple roles such as SDE I, Backend Engineer, Security Engineer, or Research Engineer with include keywords, seniority exclusions, and company filters.',
  },
  {
    num: '02',
    title: 'Continuous official ATS monitoring',
    detail:
      'Open2Work polls structured Greenhouse, Lever, Ashby, and compliant career-page endpoints on scheduled intervals without brittle scraping.',
  },
  {
    num: '03',
    title: 'Deduplication, change diffs, and classification',
    detail:
      'Every posting is normalized, hashed to detect updates or closures, mapped to standardized engineering tracks, and scored against your subscriptions.',
  },
  {
    num: '04',
    title: 'Direct alerts before listings go stale',
    detail:
      'Receive deduplicated in-app, email, or browser alerts with direct links straight to the company’s official application portal.',
  },
];

const CAPABILITIES = [
  {
    title: 'Near-real-time ATS ingestion',
    description:
      'Monitors Greenhouse, Lever, Ashby, and structured career endpoints directly so new openings surface minutes after publication.',
    span: 'lg:col-span-2',
  },
  {
    title: 'Direct official career-page links',
    description:
      'Zero aggregator redirects or expired reposts. Every card links straight to the verified employer application URL.',
    span: 'lg:col-span-1',
  },
  {
    title: 'Hybrid role classification',
    description:
      'Deterministic title normalization, seniority detection, and skill extraction across 17 technical tracks, with optional AI refinement.',
    span: 'lg:col-span-1',
  },
  {
    title: 'Multi-role subscriptions with exclusions',
    description:
      'Track SDE I while strictly excluding Senior, Staff, Principal, and Manager titles—plus location, remote/hybrid, and company filters.',
    span: 'lg:col-span-2',
  },
  {
    title: 'Freshness and version tracking',
    description:
      'See exact first-discovered timestamps, verified posting dates when supplied by the ATS, and content-hash change histories.',
    span: 'lg:col-span-1',
  },
  {
    title: 'Personalized alert cadence',
    description:
      'Choose instant notifications, 30-minute digests, or daily summaries with strict deduplication so you are never alerted twice for the same version.',
    span: 'lg:col-span-2',
  },
];

const FAQ_ITEMS = [
  {
    q: 'Where does Open2Work.ai source job postings?',
    a: 'Jobs are collected directly from official company applicant tracking systems (Greenhouse, Lever, Ashby, and structured Workday/career-page endpoints) using compliant public APIs.',
  },
  {
    q: 'How do you handle posting dates and freshness?',
    a: 'We never invent posting dates. Open2Work records the exact UTC timestamp when a job is first discovered by our crawler and separately displays the original posting date only when verified by the ATS.',
  },
  {
    q: 'Can I exclude senior or management roles from my alerts?',
    a: 'Yes. Each subscription supports include keywords, alternative title aliases, and strict exclude keywords (for example, excluding Senior, Staff, Principal, or Engineering Manager when tracking SDE I roles).',
  },
  {
    q: 'Is billing required right now?',
    a: 'No. During the initial MVP release, billing is optional and all core tracking, discovery, and alerting workflows are accessible without a credit card.',
  },
];

export function LandingPage({ onNavigateAuth, onEnterDashboard, isAuthenticated }: LandingPageProps) {
  const [metrics, setMetrics] = useState<PublicMetrics | null>(null);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [audienceTab, setAudienceTab] = useState<'seeker' | 'recruiter'>('seeker');

  useEffect(() => {
    api
      .getPublicMetrics()
      .then(setMetrics)
      .catch(() => {});
  }, []);

  const primaryAction = (role: AccountRole = 'job_seeker') => {
    if (isAuthenticated && onEnterDashboard) {
      onEnterDashboard();
    } else {
      onNavigateAuth('register', role);
    }
  };

  return (
    <div className="min-h-screen bg-[#081016] text-slate-100">
      {/* Top Bar — Strict 3-Zone Contract */}
      <header className="sticky top-0 z-40 border-b border-slate-800/70 bg-[#0b151d]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-4">
          <a href="#top" className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded-md">
            <BrandMark />
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300" aria-label="Primary navigation">
            <a href="#features" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              How It Works
            </a>
            <a href="#audiences" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              For Teams
            </a>
            <a href="#pricing" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Pricing
            </a>
            {!isAuthenticated && (
              <button
                type="button"
                onClick={() => onNavigateAuth('login')}
                className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Login
              </button>
            )}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => primaryAction('job_seeker')}
              className="rounded-lg bg-[#1ED760] px-4 py-2 text-sm font-semibold text-[#06130d] hover:bg-[#22e568] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
            >
              {isAuthenticated ? 'Open Dashboard' : 'Get Started'}
            </button>
            <button
              type="button"
              aria-label="Toggle navigation menu"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden rounded-lg border border-slate-700 p-2 text-slate-300 hover:text-white"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-slate-800 bg-[#0b151d] px-6 py-4 flex flex-col gap-3 text-sm text-slate-300">
            <a href="#features" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-white">Features</a>
            <a href="#how-it-works" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-white">How It Works</a>
            <a href="#audiences" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-white">For Teams</a>
            <a href="#pricing" onClick={() => setMobileMenuOpen(false)} className="py-1.5 hover:text-white">Pricing</a>
            {!isAuthenticated && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onNavigateAuth('login');
                }}
                className="text-left py-1.5 text-emerald-400 font-medium"
              >
                Login
              </button>
            )}
          </div>
        )}
      </header>

      <main id="top">
        {/* Hero Section */}
        <section className="hero-atmosphere border-b border-slate-800/70">
          <div className="mx-auto max-w-7xl px-6 py-16 lg:py-24">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
              <div className="lg:col-span-6">
                <p className="text-sm font-medium text-emerald-300/90 mb-4">
                  Built for job seekers and hiring teams
                </p>
                <h1
                  className="font-display font-extrabold tracking-tight text-white leading-[1.08]"
                  style={{ fontSize: 'clamp(2.35rem, 4.1vw, 3.65rem)', textWrap: 'balance' }}
                >
                  Where top <span className="text-[#1ED760]">candidates</span> and recruiters meet directly.
                </h1>
                <p className="mt-6 max-w-xl text-base lg:text-lg leading-relaxed text-slate-200/85">
                  Job seekers discover verified ATS openings and apply faster. Recruiters publish direct roles,
                  manage applicants through structured stages, and reach opted-in talent with zero noise.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => primaryAction('job_seeker')}
                    className="inline-flex items-center gap-2 rounded-full bg-[#1ED760] px-7 py-3.5 text-sm font-bold text-[#06130d] hover:bg-[#22e568] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
                  >
                    Find a Job
                    <ArrowRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => primaryAction('recruiter')}
                    className="inline-flex items-center gap-2 rounded-full border border-slate-400/35 bg-slate-900/30 px-6 py-3.5 text-sm font-semibold text-white hover:bg-slate-800/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Hire Talent
                  </button>
                </div>

                <p className="mt-7 text-xs text-slate-300/75">
                  Direct employer postings · Greenhouse · Lever · Ashby · Workday
                </p>
              </div>

              <div className="lg:col-span-6">
                <RadarHeroVisual />
              </div>
            </div>
          </div>
        </section>

        {/* Real Platform Metrics Strip (Strictly Real DB Data — Never Fabricated) */}
        <section className="border-b border-slate-800/70 bg-[#0b141c]">
          <div className="mx-auto max-w-7xl px-6 py-8">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 lg:divide-x lg:divide-slate-800/80">
              <div className="lg:pr-6">
                <p className="text-xs text-slate-400">Configured companies</p>
                <p className="mt-1.5 font-mono text-2xl font-semibold text-white tabular-nums">
                  {metrics ? metrics.trackedCompanies : '—'}
                </p>
                <p className="mt-1 text-xs text-slate-500">Live registry count</p>
              </div>
              <div className="lg:px-6">
                <p className="text-xs text-slate-400">Active indexed openings</p>
                <p className="mt-1.5 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
                  {metrics ? metrics.discoveredJobs.toLocaleString() : '—'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {metrics && metrics.discoveredJobs === 0
                    ? 'Awaiting first crawl run'
                    : 'Verified from official ATS'}
                </p>
              </div>
              <div className="lg:px-6">
                <p className="text-xs text-slate-400">Discovered today (UTC)</p>
                <p className="mt-1.5 font-mono text-2xl font-semibold text-blue-400 tabular-nums">
                  {metrics ? metrics.jobsDiscoveredToday.toLocaleString() : '—'}
                </p>
                <p className="mt-1 text-xs text-slate-500">New roles ingested</p>
              </div>
              <div className="lg:pl-6">
                <p className="text-xs text-slate-400">Latest successful scan</p>
                <p className="mt-1.5 font-mono text-xl font-semibold text-slate-100 tabular-nums">
                  {metrics?.lastSuccessfulScanAt ? formatRelativeTime(metrics.lastSuccessfulScanAt) : 'Pending'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {metrics ? `${metrics.activeSources} active ATS sources` : 'Checking scheduler'}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="mx-auto max-w-7xl px-6 py-20 border-b border-slate-800/70">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl font-bold tracking-tight text-white">
              How Open2Work discovers roles faster
            </h2>
            <p className="mt-3 text-base text-slate-400 leading-relaxed">
              Instead of waiting for secondary job aggregators to re-index postings hours later, Open2Work monitors
              employer ATS feeds directly and matches against your exact criteria.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
            {HOW_IT_WORKS_STEPS.map((step) => (
              <div key={step.num} className="border-t border-slate-800 pt-6">
                <span className="font-mono text-xs font-semibold text-emerald-400 tabular-nums">{step.num}.</span>
                <h3 className="mt-3 font-display text-lg font-semibold text-white">{step.title}</h3>
                <p className="mt-2.5 text-sm leading-relaxed text-slate-400">{step.detail}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Features — Asymmetric Bento Grid */}
        <section id="features" className="mx-auto max-w-7xl px-6 py-20 border-b border-slate-800/70">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl font-bold tracking-tight text-white">
              Built for freshness, accuracy, and signal clarity
            </h2>
            <p className="mt-3 text-base text-slate-400">
              Every pipeline stage is engineered to eliminate duplicate alerts, expired listings, and irrelevant title matches.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 lg:grid-cols-3 gap-5">
            {CAPABILITIES.map((cap) => (
              <div
                key={cap.title}
                className={`${cap.span} rounded-xl border border-slate-800/90 bg-[#0e1720] p-6 transition-colors hover:border-slate-700`}
              >
                <h3 className="font-display text-lg font-semibold text-white">{cap.title}</h3>
                <p className="mt-2.5 text-sm leading-relaxed text-slate-400 max-w-xl">{cap.description}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Dual-Audience Showcase (Job Seekers & Recruiters) */}
        <section id="audiences" className="mx-auto max-w-7xl px-6 py-20 border-b border-slate-800/70">
          <div className="flex flex-wrap items-end justify-between gap-6 mb-10">
            <div className="max-w-2xl">
              <h2 className="font-display text-3xl font-bold tracking-tight text-white">
                Two tailored workspaces in one platform
              </h2>
              <p className="mt-3 text-base text-slate-400 leading-relaxed">
                Sign up as a job seeker, a recruiter, or both—and switch workspaces anytime from your sidebar without
                managing separate accounts.
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-slate-800 bg-[#0b131b] p-1" role="tablist" aria-label="Workspace preview selector">
              <button
                type="button"
                role="tab"
                aria-selected={audienceTab === 'seeker'}
                onClick={() => setAudienceTab('seeker')}
                className={`rounded-md px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  audienceTab === 'seeker' ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400 hover:text-white'
                }`}
              >
                For Job Seekers
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={audienceTab === 'recruiter'}
                onClick={() => setAudienceTab('recruiter')}
                className={`rounded-md px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  audienceTab === 'recruiter' ? 'bg-blue-500/20 text-blue-300' : 'text-slate-400 hover:text-white'
                }`}
              >
                For Recruiters
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-5">
              {audienceTab === 'seeker' ? (
                <>
                  <h3 className="font-display text-2xl font-bold tracking-tight text-white">
                    One workspace for every role you are tracking
                  </h3>
                  <p className="mt-4 text-sm leading-relaxed text-slate-400">
                    Create dedicated subscriptions, inspect eligibility checks, store your master resume PDF, tailor
                    applications with the agent, apply directly to employers on Open2Work, and optionally let recruiters
                    reach out with relevant invites.
                  </p>
                  <dl className="mt-7 space-y-3.5 border-t border-slate-800 pt-6 text-sm">
                    <div className="flex justify-between gap-4">
                      <dt className="text-slate-400">Privacy control</dt>
                      <dd className="text-slate-200 font-medium">Opt-in recruiter discovery</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-slate-400">Change detection</dt>
                      <dd className="text-slate-200 font-medium">SHA-256 content hashing</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-slate-400">Direct employer apply</dt>
                      <dd className="text-slate-200 font-medium">Live stage updates</dd>
                    </div>
                  </dl>
                  <div className="mt-8">
                    <button
                      type="button"
                      onClick={() => primaryAction('job_seeker')}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#1ED760] px-5 py-2.5 text-sm font-semibold text-[#06130d] hover:bg-[#22e568] transition-colors cursor-pointer"
                    >
                      Start as Job Seeker
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <h3 className="font-display text-2xl font-bold tracking-tight text-white">
                    Publish roles directly and hire from opted-in talent
                  </h3>
                  <p className="mt-4 text-sm leading-relaxed text-slate-400">
                    Post open positions directly into the live Open2Work feed, score and advance applicants across
                    Applied, Reviewing, Shortlisted, Interview, and Offer stages, preview shared resume PDFs, and invite
                    matching candidates who opted in to outreach.
                  </p>
                  <dl className="mt-7 space-y-3.5 border-t border-slate-800 pt-6 text-sm">
                    <div className="flex justify-between gap-4">
                      <dt className="text-slate-400">Job distribution</dt>
                      <dd className="text-slate-200 font-medium">Instant feed + seeker alerts</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-slate-400">Applicant pipeline</dt>
                      <dd className="text-slate-200 font-medium">6-stage ATS workflow</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="text-slate-400">Talent outreach</dt>
                      <dd className="text-slate-200 font-medium">Privacy-safe invites</dd>
                    </div>
                  </dl>
                  <div className="mt-8">
                    <button
                      type="button"
                      onClick={() => primaryAction('recruiter')}
                      className="inline-flex items-center gap-2 rounded-lg bg-blue-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-400 transition-colors cursor-pointer"
                    >
                      Start Hiring
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </>
              )}
            </div>

            <div className="lg:col-span-7">
              {audienceTab === 'seeker' ? (
                <div className="rounded-2xl border border-slate-800 bg-[#0d1720] p-6">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-4">
                    <span className="font-display text-sm font-semibold text-white">Candidate Signal Workspace</span>
                    <span className="font-mono text-xs text-slate-400">Illustrative layout preview</span>
                  </div>
                  <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="rounded-lg bg-[#13202c] p-3.5">
                      <p className="font-mono text-lg font-semibold text-emerald-400 tabular-nums">
                        {metrics ? metrics.trackedCompanies : 8}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-400">Monitored ATS</p>
                    </div>
                    <div className="rounded-lg bg-[#13202c] p-3.5">
                      <p className="font-mono text-lg font-semibold text-blue-400 tabular-nums">17</p>
                      <p className="mt-1 text-[11px] text-slate-400">Role Tracks</p>
                    </div>
                    <div className="rounded-lg bg-[#13202c] p-3.5">
                      <p className="font-mono text-lg font-semibold text-violet-400 tabular-nums">15m</p>
                      <p className="mt-1 text-[11px] text-slate-400">Poll Cadence</p>
                    </div>
                    <div className="rounded-lg bg-[#13202c] p-3.5">
                      <p className="font-mono text-lg font-semibold text-amber-400 tabular-nums">3</p>
                      <p className="mt-1 text-[11px] text-slate-400">Alert Channels</p>
                    </div>
                  </div>
                  <div className="mt-6 space-y-3">
                    <div className="flex items-center justify-between text-xs text-slate-400">
                      <span>Active Ingestion Pipeline</span>
                      <span className="font-mono text-blue-400">Deduplicated & Classified</span>
                    </div>
                    {[
                      { label: 'Official ATS Polling', pct: '92%', color: 'bg-blue-500' },
                      { label: 'Normalized & Hashed', pct: '86%', color: 'bg-violet-500' },
                      { label: 'Role & Skill Classified', pct: '74%', color: 'bg-emerald-500' },
                      { label: 'Matched to Subscriptions', pct: '61%', color: 'bg-amber-400' },
                    ].map((bar) => (
                      <div key={bar.label} className="grid grid-cols-12 items-center gap-3 text-xs">
                        <span className="col-span-5 text-slate-300 truncate">{bar.label}</span>
                        <div className="col-span-7 h-2 rounded-full bg-slate-800 overflow-hidden">
                          <div className={`h-full rounded-full ${bar.color}`} style={{ width: bar.pct }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-slate-800 bg-[#0d1720] p-6">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-4">
                    <span className="font-display text-sm font-semibold text-white">Recruiter Hiring Workspace</span>
                    <span className="font-mono text-xs text-slate-400">Illustrative layout preview</span>
                  </div>
                  <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="rounded-lg bg-[#13202c] p-3.5">
                      <p className="font-mono text-lg font-semibold text-blue-400 tabular-nums">6</p>
                      <p className="mt-1 text-[11px] text-slate-400">Hiring Stages</p>
                    </div>
                    <div className="rounded-lg bg-[#13202c] p-3.5">
                      <p className="font-mono text-lg font-semibold text-emerald-400 tabular-nums">Live</p>
                      <p className="mt-1 text-[11px] text-slate-400">Direct Job Posts</p>
                    </div>
                    <div className="rounded-lg bg-[#13202c] p-3.5">
                      <p className="font-mono text-lg font-semibold text-violet-400 tabular-nums">Opt-in</p>
                      <p className="mt-1 text-[11px] text-slate-400">Talent Discovery</p>
                    </div>
                    <div className="rounded-lg bg-[#13202c] p-3.5">
                      <p className="font-mono text-lg font-semibold text-amber-400 tabular-nums">PDF</p>
                      <p className="mt-1 text-[11px] text-slate-400">Resume Preview</p>
                    </div>
                  </div>
                  <div className="mt-6 space-y-3">
                    <div className="flex items-center justify-between text-xs text-slate-400">
                      <span>Hiring Pipeline Stages</span>
                      <span className="font-mono text-emerald-400">Real-time seeker updates</span>
                    </div>
                    {[
                      { label: 'Applied (Scored Fit)', pct: '96%', color: 'bg-slate-400' },
                      { label: 'Reviewing & Notes', pct: '72%', color: 'bg-blue-500' },
                      { label: 'Shortlisted Candidates', pct: '48%', color: 'bg-violet-500' },
                      { label: 'Interviews & Offers', pct: '28%', color: 'bg-emerald-500' },
                    ].map((bar) => (
                      <div key={bar.label} className="grid grid-cols-12 items-center gap-3 text-xs">
                        <span className="col-span-5 text-slate-300 truncate">{bar.label}</span>
                        <div className="col-span-7 h-2 rounded-full bg-slate-800 overflow-hidden">
                          <div className={`h-full rounded-full ${bar.color}`} style={{ width: bar.pct }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Pricing Section (Optional Billing in MVP) */}
        <section id="pricing" className="mx-auto max-w-7xl px-6 py-20 border-b border-slate-800/70">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl font-bold tracking-tight text-white">
              Simple, transparent plans
            </h2>
            <p className="mt-3 text-base text-slate-400">
              Start tracking immediately. Billing is optional during the initial MVP—no credit card required to create
              an account.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 md:grid-cols-2 gap-6 max-w-4xl">
            <div className="rounded-xl border border-slate-800 bg-[#0e1720] p-7 flex flex-col justify-between">
              <div>
                <p className="text-xs font-medium text-emerald-400">For job seekers</p>
                <h3 className="mt-1 font-display text-2xl font-bold text-white">Candidate</h3>
                <p className="mt-3 font-mono text-3xl font-bold text-white tabular-nums">
                  $0 <span className="text-sm font-sans font-normal text-slate-400">/ month</span>
                </p>
                <ul className="mt-6 space-y-3 text-sm text-slate-300 border-t border-slate-800 pt-6">
                  <li>Unlimited ATS discovery & role subscriptions</li>
                  <li>Master resume PDF preview & agentic tailoring</li>
                  <li>Direct in-app applications to hiring teams</li>
                  <li>Optional opt-in discovery for recruiter invites</li>
                  <li>Real-time alerts with deduplication</li>
                </ul>
              </div>
              <button
                type="button"
                onClick={() => primaryAction('job_seeker')}
                className="mt-8 w-full rounded-lg border border-slate-700 bg-slate-800/70 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Join as Job Seeker
              </button>
            </div>

            <div className="rounded-xl border border-blue-500/40 bg-[#0d1722] p-7 flex flex-col justify-between">
              <div>
                <p className="text-xs font-medium text-blue-400">For recruiters & hiring teams</p>
                <h3 className="mt-1 font-display text-2xl font-bold text-white">Recruiter</h3>
                <p className="mt-3 font-mono text-3xl font-bold text-white tabular-nums">
                  $0 <span className="text-sm font-sans font-normal text-slate-400">/ month · Free during MVP</span>
                </p>
                <ul className="mt-6 space-y-3 text-sm text-slate-200 border-t border-slate-800 pt-6">
                  <li>Publish direct roles straight into the live job feed</li>
                  <li>6-stage applicant pipeline with private hiring notes</li>
                  <li>Skill-scored matching & protected resume PDF previews</li>
                  <li>Search opted-in talent & send direct interview invites</li>
                  <li>Automatic real-time status notifications to applicants</li>
                </ul>
              </div>
              <button
                type="button"
                onClick={() => primaryAction('recruiter')}
                className="mt-8 w-full rounded-lg bg-[#1ED760] py-2.5 text-sm font-bold text-[#06130d] hover:bg-[#22e568] transition-colors cursor-pointer"
              >
                Join as Recruiter
              </button>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section className="mx-auto max-w-4xl px-6 py-20">
          <h2 className="font-display text-3xl font-bold tracking-tight text-white">
            Frequently asked questions
          </h2>
          <div className="mt-8 divide-y divide-slate-800 border-t border-b border-slate-800">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 py-5 text-left text-base font-medium text-white hover:text-emerald-300 transition-colors cursor-pointer"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                    />
                  </button>
                  {isOpen && (
                    <p className="pb-5 text-sm leading-relaxed text-slate-400 max-w-3xl">{item.a}</p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-800/80 bg-[#070e13]">
        <div className="mx-auto max-w-7xl px-6 py-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div>
            <BrandMark size="sm" />
            <p className="mt-2 text-xs text-slate-500">
              Discover opportunities before everyone else.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-slate-400">
            <a href="#features" className="hover:text-white transition-colors">Features</a>
            <a href="#how-it-works" className="hover:text-white transition-colors">How It Works</a>
            <a href="#pricing" className="hover:text-white transition-colors">Pricing</a>
            <a href="/api/v1/health" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-white transition-colors">
              API Health
              <ExternalLink className="h-3 w-3" />
            </a>
            <span className="text-slate-600">© {new Date().getFullYear()} Open2Work.ai</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
