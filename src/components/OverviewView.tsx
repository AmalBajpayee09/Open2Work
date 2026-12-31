import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Bot, Plus, RefreshCw } from 'lucide-react';
import { api, formatRelativeTime } from '../lib/api';
import type { DashboardStats, JobRecord, NotificationItem, Subscription } from '../shared/types';
import { JobCard } from './JobCard';

interface OverviewViewProps {
  onNavigateTab: (tab: string) => void;
  onInspectJob: (job: JobRecord) => void;
  onToggleSave: (job: JobRecord) => Promise<void>;
  onAgentApply: (job: JobRecord) => void;
  onDirectApply?: (job: JobRecord) => void;
  refreshTick: number;
}

export function OverviewView({
  onNavigateTab,
  onInspectJob,
  onToggleSave,
  onAgentApply,
  onDirectApply,
  refreshTick,
}: OverviewViewProps) {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [showingMatched, setShowingMatched] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [s, matchedRes, subs, notifs] = await Promise.all([
        api.getDashboardStats(),
        api.getJobs({ pageSize: 6, matchedOnly: true }),
        api.getSubscriptions(),
        api.getNotifications(),
      ]);
      setStats(s);
      if (matchedRes.jobs.length > 0) {
        setJobs(matchedRes.jobs);
        setShowingMatched(true);
      } else {
        const generalRes = await api.getJobs({ pageSize: 6 });
        setJobs(generalRes.jobs);
        setShowingMatched(false);
      }
      setSubscriptions(subs.subscriptions);
      setNotifications(notifs.notifications.slice(0, 5));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [refreshTick]);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">Overview</h1>
          <p className="mt-1 text-sm text-slate-400">
            Near-real-time ATS discoveries, subscription matches, and recent activity.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('subscriptions')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ED760] px-4 py-2 text-xs font-bold text-[#06130d] hover:bg-[#22e568] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            New Subscription
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: 'Matching Jobs', value: stats?.newMatchingJobs ?? 0, accent: 'text-emerald-400' },
          { label: 'Discovered Today', value: stats?.jobsDiscoveredToday ?? 0, accent: 'text-blue-400' },
          { label: 'Active Subscriptions', value: stats?.activeSubscriptions ?? 0, accent: 'text-violet-400' },
          { label: 'Saved Jobs', value: stats?.savedJobsCount ?? 0, accent: 'text-slate-100' },
          { label: 'Unread Alerts', value: stats?.unreadNotifications ?? 0, accent: 'text-amber-400' },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-xl border border-slate-800/90 bg-[#0e1720] p-4">
            <p className="text-xs text-slate-400">{kpi.label}</p>
            <p className={`mt-2 font-mono text-2xl font-bold tabular-nums ${kpi.accent}`}>
              {loading ? '—' : kpi.value.toLocaleString()}
            </p>
          </div>
        ))}
      </div>

      {/* Agentic Action Strip */}
      <div className="rounded-xl border border-emerald-500/25 bg-[#0d191e] p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="rounded-lg bg-emerald-500/15 p-2 text-emerald-400 shrink-0">
            <Bot className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white">
              {(stats?.awaitingInputCount ?? 0) > 0
                ? `${stats?.awaitingInputCount} application(s) paused waiting for your details`
                : 'Auto-Apply Agent ready to tailor resumes & prepare applications'}
            </p>
            <p className="text-xs text-slate-400 mt-0.5">
              {stats?.submittedApplicationsCount ?? 0} submitted · {stats?.activeAgentRuns ?? 0} in pipeline
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigateTab('vault')}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            Candidate Vault
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('agent')}
            className="rounded-lg bg-[#1ED760] px-3.5 py-1.5 text-xs font-bold text-[#06130d] hover:bg-[#22e568] cursor-pointer"
          >
            {(stats?.awaitingInputCount ?? 0) > 0 ? 'Answer Agent' : 'Open Agent'}
          </button>
        </div>
      </div>

      {/* Analytics Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-xl border border-slate-800/90 bg-[#0e1720] p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-sm font-semibold text-white">7-Day Job Discovery Velocity</h2>
              <p className="text-xs text-slate-400">Indexed ATS roles vs your matched opportunities</p>
            </div>
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              {stats ? `${stats.totalActiveJobs.toLocaleString()} total active` : ''}
            </span>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats?.discoverySeries ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" vertical={false} />
                <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#94a3b8" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0c141c',
                    borderColor: '#334155',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="discovered" name="Discovered" fill="#3B82F6" radius={[4, 4, 0, 0]} />
                <Bar dataKey="matched" name="Matched" fill="#1ED760" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-800/90 bg-[#0e1720] p-5 flex flex-col justify-between">
          <div>
            <h2 className="font-display text-sm font-semibold text-white">Classified Role Distribution</h2>
            <p className="text-xs text-slate-400 mb-4">Top normalized engineering tracks currently active</p>

            {stats && stats.categoryBreakdown.length > 0 ? (
              <div className="space-y-3">
                {stats.categoryBreakdown.map((item) => {
                  const max = Math.max(1, stats.categoryBreakdown[0]?.count ?? 1);
                  const pct = Math.max(8, Math.round((item.count / max) * 100));
                  return (
                    <div key={item.category} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-300 truncate">{item.category}</span>
                        <span className="font-mono text-slate-400 tabular-nums">{item.count}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div className="h-full rounded-full bg-violet-500" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="py-10 text-center text-xs text-slate-500">
                Role distribution populates automatically after the first ATS scan completes.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Main Split: Recently Discovered Jobs + Subscriptions & Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-white">
              {showingMatched ? 'Recently Discovered Matching Jobs' : 'Recently Discovered Openings'}
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('jobs')}
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer"
            >
              Browse all jobs
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-28 rounded-xl border border-slate-800 bg-[#0e1720] animate-pulse" />
              ))}
            </div>
          ) : jobs.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-[#0e1720] p-8 text-center">
              <p className="text-sm font-medium text-white">No indexed jobs yet</p>
              <p className="mt-1 text-xs text-slate-400">
                The background ATS crawler is initializing, or you can trigger a manual crawl from the Admin Panel.
              </p>
              <button
                type="button"
                onClick={() => onNavigateTab('admin')}
                className="mt-4 rounded-lg bg-[#1ED760] px-4 py-2 text-xs font-bold text-[#06130d] hover:bg-[#22e568] cursor-pointer"
              >
                Open Crawler Controls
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
        </div>

        <div className="lg:col-span-4 space-y-6">
          {/* Active Subscriptions Summary */}
          <div className="rounded-xl border border-slate-800/90 bg-[#0e1720] p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-sm font-semibold text-white">Your Subscriptions</h2>
              <button
                type="button"
                onClick={() => onNavigateTab('subscriptions')}
                className="text-xs text-emerald-400 hover:text-emerald-300 cursor-pointer"
              >
                Manage
              </button>
            </div>
            {subscriptions.length === 0 ? (
              <p className="text-xs text-slate-400">
                No role subscriptions yet. Create one to score and receive alerts on matching roles.
              </p>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {subscriptions.slice(0, 4).map((sub) => (
                  <div key={sub.id} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">{sub.roleTitle}</p>
                      <p className="text-xs text-slate-400">
                        {sub.isActive ? 'Active' : 'Paused'} · Min {sub.minMatchScore}% fit
                      </p>
                    </div>
                    <span className="font-mono text-xs text-emerald-400 tabular-nums shrink-0">
                      {sub.matchCount ?? 0} matches
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Notifications */}
          <div className="rounded-xl border border-slate-800/90 bg-[#0e1720] p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-sm font-semibold text-white">Recent Alerts</h2>
              <button
                type="button"
                onClick={() => onNavigateTab('notifications')}
                className="text-xs text-emerald-400 hover:text-emerald-300 cursor-pointer"
              >
                View all
              </button>
            </div>
            {notifications.length === 0 ? (
              <p className="text-xs text-slate-400">
                No alerts yet. New or updated matching roles will appear here automatically.
              </p>
            ) : (
              <div className="divide-y divide-slate-800/80">
                {notifications.map((n) => (
                  <div key={n.id} className="py-3 first:pt-0 last:pb-0">
                    <p className={`text-xs font-medium ${n.isRead ? 'text-slate-300' : 'text-white'}`}>
                      {n.title}
                    </p>
                    <p className="mt-1 text-[11px] font-mono text-slate-500 tabular-nums">
                      {formatRelativeTime(n.createdAt)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
