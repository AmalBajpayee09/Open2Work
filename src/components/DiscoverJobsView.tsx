import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, RotateCcw, Search } from 'lucide-react';
import { api } from '../lib/api';
import type { JobRecord } from '../shared/types';
import { JobCard } from './JobCard';

interface DiscoverJobsViewProps {
  onInspectJob: (job: JobRecord) => void;
  onToggleSave: (job: JobRecord) => Promise<void>;
  onAgentApply: (job: JobRecord) => void;
  onDirectApply?: (job: JobRecord) => void;
  refreshTick: number;
}

export function DiscoverJobsView({ onInspectJob, onToggleSave, onAgentApply, onDirectApply, refreshTick }: DiscoverJobsViewProps) {
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [company, setCompany] = useState('');
  const [location, setLocation] = useState('');
  const [experience, setExperience] = useState('any');
  const [workplace, setWorkplace] = useState('any');
  const [employment, setEmployment] = useState('any');
  const [statusFilter, setStatusFilter] = useState('');
  const [discoveredDays, setDiscoveredDays] = useState('');
  const [postedDays, setPostedDays] = useState('');
  const [postedFrom, setPostedFrom] = useState('');
  const [postedTo, setPostedTo] = useState('');
  const [sortBy, setSortBy] = useState<'newest_discovered' | 'newest_posted'>('newest_discovered');
  const [verifiedPosting, setVerifiedPosting] = useState(false);
  const [directOnly, setDirectOnly] = useState(false);
  const [minMatchScore, setMinMatchScore] = useState(0);

  useEffect(() => {
    api
      .getCategories()
      .then((res) => setCategories(res.categories.map((c) => c.name)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .getJobs({
        page,
        pageSize: 12,
        q: q.trim() || undefined,
        role: role || undefined,
        company: company.trim() || undefined,
        location: location.trim() || undefined,
        experience: experience !== 'any' ? experience : undefined,
        workplace: workplace !== 'any' ? workplace : undefined,
        employment: employment !== 'any' ? employment : undefined,
        status: statusFilter || undefined,
        discoveredDays: discoveredDays ? Number(discoveredDays) : undefined,
        postedDays: postedDays && postedDays !== 'custom' ? Number(postedDays) : undefined,
        postedFrom: postedDays === 'custom' && postedFrom ? postedFrom : undefined,
        postedTo: postedDays === 'custom' && postedTo ? postedTo : undefined,
        sortBy: sortBy !== 'newest_discovered' ? sortBy : undefined,
        verifiedPosting: verifiedPosting || undefined,
        directOnly: directOnly || undefined,
        minMatchScore: minMatchScore > 0 ? minMatchScore : undefined,
      })
      .then((res) => {
        if (!active) return;
        setJobs(res.jobs);
        setTotal(res.pagination.total);
        setTotalPages(res.pagination.totalPages);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    page,
    q,
    role,
    company,
    location,
    experience,
    workplace,
    employment,
    statusFilter,
    discoveredDays,
    postedDays,
    postedFrom,
    postedTo,
    sortBy,
    verifiedPosting,
    directOnly,
    minMatchScore,
    refreshTick,
  ]);

  const resetFilters = () => {
    setQ('');
    setRole('');
    setCompany('');
    setLocation('');
    setExperience('any');
    setWorkplace('any');
    setEmployment('any');
    setStatusFilter('');
    setDiscoveredDays('');
    setPostedDays('');
    setPostedFrom('');
    setPostedTo('');
    setSortBy('newest_discovered');
    setVerifiedPosting(false);
    setDirectOnly(false);
    setMinMatchScore(0);
    setPage(1);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">Discover Jobs</h1>
          <p className="mt-1 text-sm text-slate-400">
            Search verified openings from official employer ATS boards and direct employer postings.
          </p>
        </div>
        <span className="font-mono text-xs text-slate-400 tabular-nums">
          {loading ? 'Searching...' : `${total.toLocaleString()} matching openings`}
        </span>
      </div>

      {/* Filter Panel */}
      <div className="rounded-xl border border-slate-800/90 bg-[#0e1720] p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5 relative">
            <label htmlFor="jobs-search" className="sr-only">Search titles, skills, keywords, or companies</label>
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
            <input
              id="jobs-search"
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Search title, skill, keyword, or company..."
              className="w-full rounded-lg border border-slate-700 bg-[#091117] pl-9 pr-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
            />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="jobs-company" className="sr-only">Filter by company</label>
            <input
              id="jobs-company"
              type="text"
              value={company}
              onChange={(e) => {
                setCompany(e.target.value);
                setPage(1);
              }}
              placeholder="Company"
              className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
            />
          </div>
          <div className="md:col-span-3">
            <label htmlFor="jobs-location" className="sr-only">Filter by location</label>
            <input
              id="jobs-location"
              type="text"
              value={location}
              onChange={(e) => {
                setLocation(e.target.value);
                setPage(1);
              }}
              placeholder="Location (e.g. Remote, Seattle)"
              className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
            />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="jobs-role" className="sr-only">Role category</label>
            <select
              id="jobs-role"
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-sm text-white focus:border-emerald-400 focus:outline-none"
            >
              <option value="">All roles</option>
              {categories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 items-center">
          <select
            aria-label="Experience level"
            value={experience}
            onChange={(e) => {
              setExperience(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-xs text-slate-200 focus:border-emerald-400 focus:outline-none"
          >
            <option value="any">Any experience</option>
            <option value="intern">Intern</option>
            <option value="entry">Entry / SDE I</option>
            <option value="mid">Mid / SDE II</option>
            <option value="senior">Senior</option>
            <option value="staff">Staff / Principal</option>
            <option value="lead">Lead / Manager</option>
          </select>

          <select
            aria-label="Workplace type"
            value={workplace}
            onChange={(e) => {
              setWorkplace(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-xs text-slate-200 focus:border-emerald-400 focus:outline-none"
          >
            <option value="any">Any workplace</option>
            <option value="remote">Remote</option>
            <option value="hybrid">Hybrid</option>
            <option value="onsite">Onsite</option>
          </select>

          <select
            aria-label="Employment type"
            value={employment}
            onChange={(e) => {
              setEmployment(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-xs text-slate-200 focus:border-emerald-400 focus:outline-none"
          >
            <option value="any">Any employment</option>
            <option value="full_time">Full-time</option>
            <option value="internship">Internship</option>
            <option value="contract">Contract</option>
            <option value="part_time">Part-time</option>
          </select>

          <select
            aria-label="Posted date"
            value={postedDays}
            onChange={(e) => {
              const val = e.target.value;
              setPostedDays(val);
              if (val !== 'custom') {
                setPostedFrom('');
                setPostedTo('');
              }
              setPage(1);
            }}
            className="rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-xs text-slate-200 focus:border-emerald-400 focus:outline-none"
          >
            <option value="">Any posted date</option>
            <option value="1">Posted last 24h</option>
            <option value="3">Posted last 3 days</option>
            <option value="7">Posted last 7 days</option>
            <option value="14">Posted last 14 days</option>
            <option value="30">Posted last 30 days</option>
            <option value="90">Posted last 90 days</option>
            <option value="custom">Custom date range</option>
          </select>

          <select
            aria-label="Discovery window"
            value={discoveredDays}
            onChange={(e) => {
              setDiscoveredDays(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-xs text-slate-200 focus:border-emerald-400 focus:outline-none"
          >
            <option value="">Any discovery date</option>
            <option value="1">Last 24 hours</option>
            <option value="3">Last 3 days</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
          </select>

          <select
            aria-label="Status filter"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-xs text-slate-200 focus:border-emerald-400 focus:outline-none"
          >
            <option value="">All statuses</option>
            <option value="new">Newly discovered</option>
            <option value="updated">Updated postings</option>
          </select>

          <select
            aria-label="Minimum match score"
            value={minMatchScore}
            onChange={(e) => {
              setMinMatchScore(Number(e.target.value));
              setPage(1);
            }}
            className="rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-xs text-slate-200 focus:border-emerald-400 focus:outline-none"
          >
            <option value={0}>Any match score</option>
            <option value={40}>Match 40%+</option>
            <option value={60}>Match 60%+</option>
            <option value={75}>Match 75%+</option>
            <option value={85}>Match 85%+</option>
          </select>
        </div>

        {postedDays === 'custom' && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-800 bg-[#091117]/80 px-3.5 py-2.5 text-xs">
            <span className="text-slate-400 font-medium">Posted between:</span>
            <label className="inline-flex items-center gap-2 text-slate-300">
              <span className="text-slate-500">From</span>
              <input
                type="date"
                aria-label="Posted from date"
                value={postedFrom}
                max={postedTo || undefined}
                onChange={(e) => {
                  setPostedFrom(e.target.value);
                  setPage(1);
                }}
                className="rounded-md border border-slate-700 bg-[#0b131b] px-2.5 py-1 text-xs text-white focus:border-emerald-400 focus:outline-none"
              />
            </label>
            <label className="inline-flex items-center gap-2 text-slate-300">
              <span className="text-slate-500">To</span>
              <input
                type="date"
                aria-label="Posted to date"
                value={postedTo}
                min={postedFrom || undefined}
                onChange={(e) => {
                  setPostedTo(e.target.value);
                  setPage(1);
                }}
                className="rounded-md border border-slate-700 bg-[#0b131b] px-2.5 py-1 text-xs text-white focus:border-emerald-400 focus:outline-none"
              />
            </label>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-800/80 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={verifiedPosting}
                onChange={(e) => {
                  setVerifiedPosting(e.target.checked);
                  setPage(1);
                }}
                className="rounded border-slate-600 bg-[#091117] text-emerald-500 focus:ring-emerald-400"
              />
              Verified original posting date only
            </label>
            <label className="inline-flex items-center gap-2 text-emerald-300 cursor-pointer">
              <input
                type="checkbox"
                checked={directOnly}
                onChange={(e) => {
                  setDirectOnly(e.target.checked);
                  setPage(1);
                }}
                className="rounded border-slate-600 bg-[#091117] text-emerald-500 focus:ring-emerald-400"
              />
              Direct Employer only
            </label>
            <label className="inline-flex items-center gap-2 text-slate-400">
              <span>Sort:</span>
              <select
                aria-label="Sort jobs"
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value as 'newest_discovered' | 'newest_posted');
                  setPage(1);
                }}
                className="rounded-md border border-slate-700 bg-[#091117] px-2.5 py-1 text-xs text-slate-200 focus:border-emerald-400 focus:outline-none"
              >
                <option value="newest_discovered">Recently discovered</option>
                <option value="newest_posted">Recently posted</option>
              </select>
            </label>
          </div>
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1.5 text-slate-400 hover:text-white cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset filters
          </button>
        </div>
      </div>

      {/* Results List */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 rounded-xl border border-slate-800 bg-[#0e1720] animate-pulse" />
          ))}
        </div>
      ) : jobs.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#0e1720] p-10 text-center">
          <p className="text-base font-semibold text-white">No jobs match your current filters</p>
          <p className="mt-1.5 text-sm text-slate-400">
            Try clearing search filters or lowering the minimum match score.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-4 rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            Clear All Filters
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {jobs.map((job) => (
            <JobCard
              key={job.id}
              job={job}
              onInspect={onInspectJob}
              onToggleSave={onToggleSave}
              onAgentApply={onAgentApply}
              onDirectApply={onDirectApply}
            />
          ))}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-slate-800 pt-4 text-xs text-slate-400">
          <span className="font-mono tabular-nums">
            Page {page} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-slate-200 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
