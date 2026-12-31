import { useEffect, useState } from 'react';
import { ArrowRight, Briefcase, Plus, UserCheck, Users } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, formatEnumLabel, formatRelativeTime } from '../lib/api';
import type { RecruiterDashboardStats } from '../shared/types';

interface RecruiterHubViewProps {
  onNavigateTab: (tab: string) => void;
  onJumpToApplicants: (jobId?: number) => void;
  onOpenNewJob: () => void;
  refreshTick: number;
}

const STAGE_COLOR: Record<string, string> = {
  applied: 'text-slate-300',
  reviewing: 'text-blue-400',
  shortlisted: 'text-emerald-400',
  interview: 'text-amber-300',
  offer: 'text-[#1ED760]',
  rejected: 'text-rose-400',
};

export function RecruiterHubView({
  onNavigateTab,
  onJumpToApplicants,
  onOpenNewJob,
  refreshTick,
}: RecruiterHubViewProps) {
  const [stats, setStats] = useState<RecruiterDashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .getRecruiterStats()
      .then((res) => {
        if (!active) return;
        setStats(res.stats);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load hiring overview.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshTick]);

  if (loading && !stats) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-xl border border-slate-800 bg-[#0e1720] animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="h-24 rounded-xl border border-slate-800 bg-[#0e1720] animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const pipelineData = stats
    ? [
        { stage: 'Applied', count: stats.appliedCount },
        { stage: 'Reviewing', count: stats.reviewingCount },
        { stage: 'Shortlisted', count: stats.shortlistedCount },
        { stage: 'Interview', count: stats.interviewCount },
        { stage: 'Offer', count: stats.offerCount },
        { stage: 'Rejected', count: stats.rejectedCount },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">Hiring Hub</h1>
          <p className="mt-1 text-sm text-slate-400">
            Track direct role postings, applicant stages, and outreach across opted-in candidates.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigateTab('rec_talent')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Users className="h-3.5 w-3.5" />
            Search Talent
          </button>
          <button
            type="button"
            onClick={onOpenNewJob}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ED760] px-4 py-2 text-xs font-bold text-[#06130d] hover:bg-[#22e568] cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Post a Role
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {stats && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
            {[
              { label: 'Active Roles', value: stats.activeJobsCount, sub: `${stats.closedJobsCount} closed` },
              { label: 'Total Applicants', value: stats.totalApplicants, sub: `${stats.appliedCount} new applied` },
              { label: 'Shortlisted', value: stats.shortlistedCount, sub: `${stats.reviewingCount} reviewing` },
              { label: 'Interviews', value: stats.interviewCount, sub: `${stats.offerCount} offers` },
              { label: 'Invites Accepted', value: stats.invitesAcceptedCount, sub: `of ${stats.invitesSentCount} sent` },
            ].map((kpi) => (
              <div key={kpi.label} className="rounded-xl border border-slate-800/90 bg-[#0e1720] p-4">
                <p className="text-xs text-slate-400">{kpi.label}</p>
                <p className="mt-2 font-mono text-2xl font-bold text-white tabular-nums">{kpi.value}</p>
                <p className="mt-1 text-[11px] text-slate-500 tabular-nums">{kpi.sub}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-7 rounded-xl border border-slate-800/90 bg-[#0e1720] p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-white">Hiring Pipeline</h2>
                  <p className="text-xs text-slate-400">Applicants grouped by current review stage</p>
                </div>
                <button
                  type="button"
                  onClick={() => onJumpToApplicants()}
                  className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer"
                >
                  Open Pipeline
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={pipelineData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                    <XAxis dataKey="stage" tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip
                      cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
                      contentStyle={{
                        backgroundColor: '#0b131b',
                        borderColor: '#334155',
                        borderRadius: '8px',
                        fontSize: '12px',
                        color: '#f1f5f9',
                      }}
                    />
                    <Bar dataKey="count" fill="#1ED760" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="lg:col-span-5 rounded-xl border border-slate-800/90 bg-[#0e1720] p-5 flex flex-col">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-display text-base font-semibold text-white">Active Role Snapshot</h2>
                <button
                  type="button"
                  onClick={() => onNavigateTab('rec_jobs')}
                  className="text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
                >
                  Manage all
                </button>
              </div>

              {stats.topJobs.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center py-8">
                  <Briefcase className="h-6 w-6 text-slate-600 mb-2" />
                  <p className="text-sm font-medium text-slate-200">No roles published yet</p>
                  <p className="mt-1 text-xs text-slate-500 max-w-xs">
                    Publish your first role directly to Discover Jobs so candidates can apply in-app.
                  </p>
                  <button
                    type="button"
                    onClick={onOpenNewJob}
                    className="mt-4 rounded-lg bg-[#1ED760] px-4 py-2 text-xs font-bold text-[#06130d] hover:bg-[#22e568] cursor-pointer"
                  >
                    Post First Role
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-800/80">
                  {stats.topJobs.map((job) => (
                    <button
                      key={job.id}
                      type="button"
                      onClick={() => onJumpToApplicants(job.id)}
                      className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-800/30 rounded-lg px-2 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-white truncate">{job.title}</p>
                        <p className="text-[11px] text-slate-400 capitalize">{job.status}</p>
                      </div>
                      <span className="font-mono text-xs text-emerald-400 tabular-nums shrink-0">
                        {job.applicantCount} {job.applicantCount === 1 ? 'applicant' : 'applicants'}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div className="mt-auto pt-4 border-t border-slate-800/80 flex items-center justify-between text-xs">
                <span className="text-slate-400 flex items-center gap-1.5">
                  <UserCheck className="h-3.5 w-3.5 text-blue-400" />
                  <span className="tabular-nums">{stats.optedInTalentCount}</span> opted-in candidates
                </span>
                <button
                  type="button"
                  onClick={() => onNavigateTab('rec_talent')}
                  className="font-medium text-blue-400 hover:text-blue-300 cursor-pointer"
                >
                  Browse →
                </button>
              </div>
            </section>
          </div>

          <section className="rounded-xl border border-slate-800/90 bg-[#0e1720] p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-base font-semibold text-white">Recent Applicants</h2>
              <button
                type="button"
                onClick={() => onJumpToApplicants()}
                className="text-xs font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer"
              >
                View all →
              </button>
            </div>
            {stats.recentApplicants.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                Direct applications from job seekers will appear here in real time.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2.5 pr-4 font-medium">Candidate</th>
                      <th className="py-2.5 pr-4 font-medium">Role</th>
                      <th className="py-2.5 pr-4 font-medium">Stage</th>
                      <th className="py-2.5 pr-4 text-right font-medium">Fit Score</th>
                      <th className="py-2.5 text-right font-medium">Applied</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {stats.recentApplicants.map((app) => (
                      <tr
                        key={app.id}
                        onClick={() => onJumpToApplicants(app.jobId)}
                        className="hover:bg-slate-800/30 cursor-pointer"
                      >
                        <td className="py-3 pr-4">
                          <p className="font-medium text-white">{app.applicantName}</p>
                          <p className="text-[11px] text-slate-400 truncate max-w-[200px]">
                            {app.applicantHeadline || app.applicantLocation || 'Direct applicant'}
                          </p>
                        </td>
                        <td className="py-3 pr-4 text-slate-200">{app.jobTitle}</td>
                        <td className={`py-3 pr-4 font-medium ${STAGE_COLOR[app.stage] ?? 'text-slate-300'}`}>
                          {formatEnumLabel(app.stage)}
                        </td>
                        <td className="py-3 pr-4 text-right font-mono text-slate-200 tabular-nums">
                          {app.matchScore !== null ? `${app.matchScore}%` : '—'}
                        </td>
                        <td className="py-3 text-right font-mono text-slate-400 tabular-nums">
                          {formatRelativeTime(app.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
