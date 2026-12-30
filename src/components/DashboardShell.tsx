import { HiringRoom } from './HiringRoom';
import { useEffect, useState } from 'react';
import {
  Bell,
  Bookmark,
  Bot,
  Building2,
  Compass,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Radar,
  Settings,
  Shield,
  X,
} from 'lucide-react';
import { api, subscribeToRealtimeEvents } from '../lib/api';
import type { JobRecord, RealtimeEventPayload, User } from '../shared/types';
import { AdminPanelView } from './AdminPanelView';
import { AgentApplicationsView } from './AgentApplicationsView';
import { BrandMark } from './BrandMark';
import { CandidateVaultView } from './CandidateVaultView';
import { DiscoverJobsView } from './DiscoverJobsView';
import { JobDetailDrawer } from './JobCard';
import { OverviewView } from './OverviewView';
import {
  CompaniesView,
  NotificationsView,
  SavedJobsView,
  SettingsView,
} from './SavedAndNotificationsView';
import { SubscriptionsView } from './SubscriptionsView';

interface DashboardShellProps {
  user: User;
  onUserUpdated: (user: User) => void;
  onLogout: () => void;
  onBackToLanding: () => void;
}

interface LiveToast {
  id: string;
  title: string;
  message: string;
  actionLabel?: string;
  targetTab?: string;
  tone: 'info' | 'warning' | 'success';
}

const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'jobs', label: 'Discover Jobs', icon: Compass },
  { id: 'hiring', label: 'Hiring Room', icon: Building2 },
  { id: 'agent', label: 'Auto-Apply Agent', icon: Bot },
  { id: 'vault', label: 'Candidate Vault', icon: FileText },
  { id: 'subscriptions', label: 'My Subscriptions', icon: Radar },
  { id: 'saved', label: 'Saved Jobs', icon: Bookmark },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'companies', label: 'Companies', icon: Building2 },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'admin', label: 'Admin Panel', icon: Shield },
] as const;

export function DashboardShell({
  user,
  onUserUpdated,
  onLogout,
  onBackToLanding,
}: DashboardShellProps) {
  const [activeTab, setActiveTab] = useState<string>(new URLSearchParams(location.search).has('hiring') || new URLSearchParams(location.search).has('role') ? 'hiring' : 'overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [inspectedJob, setInspectedJob] = useState<JobRecord | null>(null);
  const [hiringTick, setHiringTick] = useState(0);
  const [refreshTick, setRefreshTick] = useState(0);
  const [awaitingCount, setAwaitingCount] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const [liveConnected, setLiveConnected] = useState(false);
  const [toasts, setToasts] = useState<LiveToast[]>([]);
  const [agentLaunching, setAgentLaunching] = useState(false);

  const bumpRefresh = () => setRefreshTick((t) => t + 1);

  const pushToast = (toast: Omit<LiveToast, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [{ ...toast, id }, ...prev].slice(0, 3));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 6500);
  };

  // Refresh sidebar badge counts
  useEffect(() => {
    let active = true;
    api
      .getDashboardStats()
      .then((s) => {
        if (!active) return;
        setUnreadCount(s.unreadNotifications ?? 0);
        setAwaitingCount(s.awaitingInputCount ?? 0);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [refreshTick]);

  // Real-time Server-Sent Events subscription
  useEffect(() => {
    const unsubscribe = subscribeToRealtimeEvents((event: RealtimeEventPayload) => {
      if (event.type === 'connected') {
        setLiveConnected(true);
        return;
      }

      if (event.type === 'hiring_update') {
        setHiringTick(n => n + 1);
        pushToast({ title: 'Hiring Room', message: String(event.data?.message ?? 'Updated'),
          tone: 'info', actionLabel: 'Review', targetTab: 'hiring' });
        return;
      }

      if (event.type === 'notification') {
        const d = event.data ?? {};
        const title = String(d.title ?? 'New real-time alert');
        const message = String(d.message ?? '');
        const eventType = String(d.eventType ?? '');
        const isActionNeeded = eventType === 'agent_action_required';
        const isReady = eventType === 'agent_ready';

        pushToast({
          title,
          message,
          tone: isActionNeeded ? 'warning' : isReady ? 'success' : 'info',
          actionLabel: isActionNeeded ? 'Answer Now' : isReady ? 'View Packet' : 'View Alerts',
          targetTab: isActionNeeded || isReady ? 'agent' : 'notifications',
        });

        // Browser Push notification when permitted
        if (eventType !== 'opportunity_recovery' && typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
          try {
            new Notification('Open2Work.ai', { body: title });
          } catch {
            // Ignore browser restriction errors
          }
        }
        bumpRefresh();
      } else if (event.type === 'application_updated') {
        bumpRefresh();
      } else if (event.type === 'crawler_status') {
        const jobsNew = Number(event.data?.jobsNew ?? 0);
        const jobsUpdated = Number(event.data?.jobsUpdated ?? 0);
        const jobsClosed = Number(event.data?.jobsClosed ?? 0);
        const jobsFetched = Number(event.data?.jobsFetched ?? 0);
        if (jobsNew > 0 || jobsUpdated > 0 || jobsClosed > 0) {
          const parts: string[] = [];
          if (jobsNew > 0) parts.push(`${jobsNew} new`);
          if (jobsUpdated > 0) parts.push(`${jobsUpdated} updated`);
          if (jobsClosed > 0) parts.push(`${jobsClosed} closed`);
          pushToast({
            title: `${String(event.data?.companyName ?? 'ATS')} scan saved`,
            message: `${parts.join(', ')} — saved persistently.`,
            tone: 'info',
            actionLabel: 'Browse Jobs',
            targetTab: 'jobs',
          });
          bumpRefresh();
        } else if (jobsFetched > 0) {
          bumpRefresh();
        }
      }
    });

    return () => {
      setLiveConnected(false);
      unsubscribe();
    };
  }, []);

  const handleToggleSave = async (job: JobRecord) => {
    if (job.isSaved) {
      await api.unsaveJob(job.id);
    } else {
      await api.saveJob(job.id);
    }
    if (inspectedJob && inspectedJob.id === job.id) {
      setInspectedJob({ ...inspectedJob, isSaved: !job.isSaved });
    }
    bumpRefresh();
  };

  const handleInspectJob = async (job: JobRecord) => {
    setInspectedJob(job);
    try {
      const detail = await api.getJobDetail(job.id);
      setInspectedJob(detail.job);
    } catch {
      // Keep list-level job visible if detail fetch fails
    }
  };

  const handleAgentApply = async (job: JobRecord) => {
    if (agentLaunching) return;
    setAgentLaunching(true);
    pushToast({
      title: `Starting Agent for ${job.companyName}`,
      message: `Inspecting application form and tailoring your resume for ${job.title}...`,
      tone: 'info',
      actionLabel: 'Open Agent',
      targetTab: 'agent',
    });
    try {
      const res = await api.applyWithAgent(job.id);
      setInspectedJob(null);
      setActiveTab('agent');
      bumpRefresh();
      if (res.application.status === 'awaiting_user_input') {
        pushToast({
          title: `Action needed: ${job.title}`,
          message: `Agent needs ${res.application.missingQuestions.length} missing field(s) to continue.`,
          tone: 'warning',
          actionLabel: 'Answer Now',
          targetTab: 'agent',
        });
      } else {
        pushToast({
          title: `Packet ready for ${job.companyName}`,
          message: `Resume tailored (${res.application.atsScore ?? 0}% ATS alignment).`,
          tone: 'success',
          actionLabel: 'Review',
          targetTab: 'agent',
        });
      }
    } catch (err) {
      pushToast({
        title: 'Unable to start agent',
        message: err instanceof Error ? err.message : 'Please try again.',
        tone: 'warning',
      });
    } finally {
      setAgentLaunching(false);
    }
  };

  const activeNavMeta = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="px-5 py-5 border-b border-slate-800/80 flex items-center justify-between">
        <button
          type="button"
          onClick={onBackToLanding}
          className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded-md"
        >
          <BrandMark size="sm" />
        </button>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close sidebar"
          className="lg:hidden rounded-lg p-1.5 text-slate-400 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Dashboard navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          const badge =
            item.id === 'agent' && awaitingCount > 0
              ? { count: awaitingCount, cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' }
              : item.id === 'notifications' && unreadCount > 0
                ? { count: unreadCount, cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' }
                : null;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                isActive
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800/50'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {badge && (
                <span className={`rounded-full border px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums ${badge.cls}`}>
                  {badge.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-800/80 space-y-3">
        <div className="px-2">
          <p className="text-sm font-medium text-white truncate">{user.fullName || user.email}</p>
          <p className="text-xs text-slate-400 truncate">{user.email}</p>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center justify-center gap-2 rounded-lg border border-slate-800 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#081016] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-slate-800/80 bg-[#0b131b] sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-[#0b131b] border-r border-slate-800 h-full">{renderSidebarContent()}</div>
          <button
            type="button"
            aria-label="Close navigation overlay"
            onClick={() => setMobileNavOpen(false)}
            className="flex-1 bg-black/60"
          />
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#081016]/90 backdrop-blur-md px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden rounded-lg border border-slate-800 p-2 text-slate-300 hover:text-white"
            >
              <Menu className="h-4 w-4" />
            </button>
            <p className="text-sm text-slate-400 truncate">
              Open2Work <span className="text-slate-600 mx-1">/</span>{' '}
              <span className="font-medium text-white">{activeNavMeta.label}</span>
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-slate-400">
              <span
                className={`h-2 w-2 rounded-full ${liveConnected ? 'bg-[#1ED760]' : 'bg-slate-600'}`}
                aria-hidden="true"
              />
              {liveConnected ? 'Live stream active' : 'Connecting...'}
            </span>
          </div>
        </header>

        <main className="flex-1 mx-auto w-full max-w-6xl px-6 py-8">
          {activeTab === 'hiring' && <HiringRoom tick={hiringTick} name={user.fullName} />}
          {activeTab === 'overview' && (
            <OverviewView
              onNavigateTab={setActiveTab}
              onInspectJob={handleInspectJob}
              onToggleSave={handleToggleSave}
              onAgentApply={handleAgentApply}
              refreshTick={refreshTick}
            />
          )}
          {activeTab === 'jobs' && (
            <DiscoverJobsView
              onInspectJob={handleInspectJob}
              onToggleSave={handleToggleSave}
              onAgentApply={handleAgentApply}
              refreshTick={refreshTick}
            />
          )}
          {activeTab === 'agent' && (
            <AgentApplicationsView
              onNavigateVault={() => setActiveTab('vault')}
              refreshTick={refreshTick}
              onMutated={bumpRefresh}
            />
          )}
          {activeTab === 'vault' && (
            <CandidateVaultView onUserUpdated={onUserUpdated} onMutated={bumpRefresh} />
          )}
          {activeTab === 'subscriptions' && <SubscriptionsView onMutated={bumpRefresh} />}
          {activeTab === 'saved' && (
            <SavedJobsView
              onInspectJob={handleInspectJob}
              onToggleSave={handleToggleSave}
              onAgentApply={handleAgentApply}
              refreshTick={refreshTick}
            />
          )}
          {activeTab === 'notifications' && <NotificationsView onMutated={bumpRefresh} />}
          {activeTab === 'companies' && <CompaniesView />}
          {activeTab === 'settings' && (
            <SettingsView
              user={user}
              onUserUpdated={onUserUpdated}
              onOpenAdmin={() => setActiveTab('admin')}
            />
          )}
          {activeTab === 'admin' && (
            <AdminPanelView
              user={user}
              onUserUpdated={onUserUpdated}
              onDataChanged={bumpRefresh}
            />
          )}
        </main>
      </div>

      {/* Real-time Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 max-w-sm w-full pointer-events-none">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`pointer-events-auto rounded-xl border p-4 shadow-xl backdrop-blur-md ${
                t.tone === 'warning'
                  ? 'border-amber-500/50 bg-[#1a150b]/95 text-amber-100'
                  : t.tone === 'success'
                    ? 'border-emerald-500/50 bg-[#0c1d15]/95 text-emerald-100'
                    : 'border-slate-700 bg-[#0e1720]/95 text-slate-100'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold">{t.title}</p>
                  {t.message && <p className="mt-1 text-[11px] opacity-80 line-clamp-2">{t.message}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
                  aria-label="Dismiss notification"
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              {t.actionLabel && t.targetTab && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab(t.targetTab!);
                    setToasts((prev) => prev.filter((item) => item.id !== t.id));
                  }}
                  className="mt-2.5 text-[11px] font-semibold text-[#1ED760] hover:underline cursor-pointer"
                >
                  {t.actionLabel} →
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <JobDetailDrawer
        job={inspectedJob}
        onClose={() => setInspectedJob(null)}
        onToggleSave={handleToggleSave}
        onAgentApply={handleAgentApply}
        onUpdatedJob={async (jobId) => {
          const detail = await api.getJobDetail(jobId);
          setInspectedJob(detail.job);
          bumpRefresh();
        }}
      />
    </div>
  );
}
