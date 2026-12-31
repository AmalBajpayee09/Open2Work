import { useEffect, useState, type FormEvent } from 'react';
import { Bell, Check, CheckCheck, ExternalLink, Search, Shield, Users } from 'lucide-react';
import { api, ApiError, formatEnumLabel, formatLocalTime, formatRelativeTime } from '../lib/api';
import type {
  AccountRole,
  Company,
  JobRecord,
  NotificationItem,
  NotificationPreferences,
  User,
  UserProfile,
  WorkspaceMode,
} from '../shared/types';
import { JobCard } from './JobCard';

function RecoveryWatch({ job }: { job: JobRecord }) {
  const [active, setActive] = useState(job.watchYears ?? null);
  const [years, setYears] = useState(String(job.watchYears ?? 0));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function update(value: number | null) {
    setPending(true);
    setError('');
    try {
      await api.watchSavedJob(job.id, value);
      setActive(value);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save alert. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="flex flex-wrap items-center gap-3 border-t border-slate-800 px-4 py-3 text-xs"
      onSubmit={e => { e.preventDefault(); void update(Number(years)); }}>
      <div className="flex-1 min-w-44" aria-live="polite">
        <span className={active === null ? 'text-slate-300' : 'text-emerald-300'}>
          <Bell className="mr-1.5 inline h-3.5 w-3.5" />
          {active === null ? 'Recovery alerts off' : `Watching reopenings and drops to ${active} years or less`}
        </span>
        <p className="mt-1 text-slate-400">
          {job.minimumYears == null ? 'No clear experience minimum detected' : `Detected minimum · ${job.minimumYears} years`}
        </p>
        {error && <p role="alert" className="mt-1 text-rose-300">{error}</p>}
      </div>
      <label className="text-slate-300">My years of experience
        <input type="number" required min={0} max={60} step={1} value={years}
          onChange={e => setYears(e.target.value)} disabled={pending}
          className="ml-2 w-16 rounded-md border border-slate-700 bg-slate-950 p-2 text-white" />
      </label>
      {(active === null || String(active) !== years) && (
        <button disabled={pending} className="rounded-lg bg-emerald-400 px-3 py-2 font-semibold text-slate-950 disabled:opacity-50">
          {active === null ? 'Watch job' : 'Save change'}
        </button>
      )}
      {active !== null && <button type="button" disabled={pending} onClick={() => void update(null)}
        className="rounded-lg border border-slate-700 px-3 py-2 text-slate-300">Stop watching</button>}
    </form>
  );
}

export function SavedJobsView({
  onInspectJob,
  onToggleSave,
  onAgentApply,
  onDirectApply,
  refreshTick,
}: {
  onInspectJob: (job: JobRecord) => void;
  onToggleSave: (job: JobRecord) => Promise<void>;
  onAgentApply?: (job: JobRecord) => void;
  onDirectApply?: (job: JobRecord) => void;
  refreshTick: number;
}) {
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .getSavedJobs()
      .then((res) => setJobs(res.jobs))
      .finally(() => setLoading(false));
  }, [refreshTick]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-white">Saved Jobs</h1>
        <p className="mt-1 text-sm text-slate-400">
          Watch a saved role to get an in-app alert if it reopens or the minimum experience drops into your range.
          Enable in-app notifications for new and updated jobs in preferences. Other requirements may still apply.
        </p>
      </div>

      {loading ? (
        <div className="h-28 rounded-xl border border-slate-800 bg-[#0e1720] animate-pulse" />
      ) : jobs.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#0e1720] p-10 text-center">
          <p className="text-base font-semibold text-white">No saved jobs yet</p>
          <p className="mt-1 text-sm text-slate-400">
            Bookmark any posting in Discover Jobs or Overview to track it here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {jobs.map((job) => (
            <div key={job.id} className="rounded-xl border border-slate-800 bg-[#0e1720]">
              <JobCard
                job={job}
                onInspect={onInspectJob}
                onToggleSave={onToggleSave}
                onAgentApply={onAgentApply}
                onDirectApply={onDirectApply}
              />
              <RecoveryWatch job={job} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function NotificationsView({ onMutated }: { onMutated: () => void }) {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [deliveries, setDeliveries] = useState<
    Array<{
      id: number;
      channel: string;
      recipient: string;
      status: string;
      retry_count: number;
      error_message: string | null;
      sent_at: string | null;
      created_at: string;
      title: string;
    }>
  >([]);
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [pushStatus, setPushStatus] = useState<string>('');
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    const [nRes, pRes] = await Promise.all([api.getNotifications(unreadOnly), api.getNotificationPreferences()]);
    setNotifications(nRes.notifications);
    setDeliveries(nRes.deliveries);
    setPrefs(pRes.preferences);
  };

  useEffect(() => {
    load();
  }, [unreadOnly]);

  const handleMarkRead = async (id: number) => {
    await api.markNotificationRead(id);
    await load();
    onMutated();
  };

  const handleMarkAllRead = async () => {
    await api.markAllNotificationsRead();
    await load();
    onMutated();
  };

  const handleSavePrefs = async (e: FormEvent) => {
    e.preventDefault();
    if (!prefs) return;
    setSavingPrefs(true);
    try {
      await api.updateNotificationPreferences({
        inAppEnabled: prefs.inAppEnabled,
        emailEnabled: prefs.emailEnabled,
        browserPushEnabled: prefs.browserPushEnabled,
        frequency: prefs.frequency,
        scope: prefs.scope,
        repeatNotifications: prefs.repeatNotifications,
      });
      setNotice('Notification preferences saved.');
    } finally {
      setSavingPrefs(false);
    }
  };

  const requestBrowserPush = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setPushStatus('Browser notifications are not supported in this browser.');
      return;
    }
    const perm = await Notification.requestPermission();
    setPushStatus(`Browser notification permission: ${perm}`);
    if (perm === 'granted' && prefs) {
      setPrefs({ ...prefs, browserPushEnabled: true });
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">Notifications</h1>
          <p className="mt-1 text-sm text-slate-400">
            Deduplicated alerts for new matches, job description updates, and delivery logs.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg bg-[#0e1720] border border-slate-800 p-1">
            <button
              type="button"
              onClick={() => setUnreadOnly(false)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                !unreadOnly ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setUnreadOnly(true)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                unreadOnly ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Unread
            </button>
          </div>
          <button
            type="button"
            onClick={handleMarkAllRead}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            Mark All Read
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-4">
          {notifications.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-[#0e1720] p-8 text-center">
              <p className="text-sm font-semibold text-white">No notifications right now</p>
              <p className="mt-1 text-xs text-slate-400">
                When our crawler discovers a new or updated role matching your active subscriptions, it will appear here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-[#0e1720]">
              {notifications.map((n) => (
                <div key={n.id} className={`p-4 flex items-start justify-between gap-4 ${n.isRead ? 'opacity-75' : ''}`}>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white">{n.title}</p>
                    <p className="mt-1 text-xs text-slate-300 leading-relaxed">{n.message}</p>
                    <p className="mt-2 font-mono text-[11px] text-slate-500 tabular-nums">
                      {formatEnumLabel(n.eventType)} · {formatLocalTime(n.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {n.applicationUrl && (
                      <a
                        href={n.applicationUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-emerald-400 hover:bg-slate-800 inline-flex items-center gap-1"
                      >
                        Apply
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    {!n.isRead && (
                      <button
                        type="button"
                        onClick={() => handleMarkRead(n.id)}
                        className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="h-3 w-3" />
                        Read
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Delivery Audit Table */}
          <div className="rounded-xl border border-slate-800 bg-[#0e1720] p-5">
            <h2 className="font-display text-sm font-semibold text-white mb-3">Recent Delivery Log</h2>
            {deliveries.length === 0 ? (
              <p className="text-xs text-slate-500">No channel deliveries recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Channel</th>
                      <th className="py-2 pr-3 font-medium">Alert</th>
                      <th className="py-2 pr-3 font-medium">Status</th>
                      <th className="py-2 text-right font-medium">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {deliveries.slice(0, 8).map((d) => (
                      <tr key={d.id}>
                        <td className="py-2 pr-3 text-slate-300">{formatEnumLabel(d.channel)}</td>
                        <td className="py-2 pr-3 text-slate-200 max-w-[220px] truncate">{d.title}</td>
                        <td className={`py-2 pr-3 font-mono ${d.status === 'sent' ? 'text-emerald-400' : d.status === 'failed' ? 'text-rose-400' : 'text-amber-400'}`}>
                          {d.status}
                        </td>
                        <td className="py-2 text-right font-mono text-slate-400 tabular-nums">
                          {formatRelativeTime(d.sent_at ?? d.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Preferences Panel */}
        <div className="lg:col-span-5">
          {prefs && (
            <form onSubmit={handleSavePrefs} className="rounded-xl border border-slate-800 bg-[#0e1720] p-5 space-y-5">
              <div>
                <h2 className="font-display text-base font-semibold text-white">Delivery Preferences</h2>
                <p className="mt-1 text-xs text-slate-400">
                  Control channels, digest cadence, and deduplication behavior.
                </p>
              </div>

              {notice && (
                <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                  {notice}
                </div>
              )}

              <div className="space-y-3 text-xs text-slate-200">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span>In-app notifications</span>
                  <input
                    type="checkbox"
                    checked={prefs.inAppEnabled}
                    onChange={(e) => setPrefs({ ...prefs, inAppEnabled: e.target.checked })}
                  />
                </label>
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span>Email notifications (Resend / Local Outbox)</span>
                  <input
                    type="checkbox"
                    checked={prefs.emailEnabled}
                    onChange={(e) => setPrefs({ ...prefs, emailEnabled: e.target.checked })}
                  />
                </label>
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span>Browser push notifications</span>
                  <input
                    type="checkbox"
                    checked={prefs.browserPushEnabled}
                    onChange={(e) => setPrefs({ ...prefs, browserPushEnabled: e.target.checked })}
                  />
                </label>
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span>Allow repeat alerts for same job version</span>
                  <input
                    type="checkbox"
                    checked={prefs.repeatNotifications}
                    onChange={(e) => setPrefs({ ...prefs, repeatNotifications: e.target.checked })}
                  />
                </label>
              </div>

              <div className="space-y-3">
                <div>
                  <label htmlFor="pref-freq" className="block text-xs text-slate-400 mb-1">Cadence</label>
                  <select
                    id="pref-freq"
                    value={prefs.frequency}
                    onChange={(e) => setPrefs({ ...prefs, frequency: e.target.value as NotificationPreferences['frequency'] })}
                    className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-xs text-white"
                  >
                    <option value="instant">Instant alerts</option>
                    <option value="digest_30m">Digest every 30 minutes</option>
                    <option value="daily">Daily digest</option>
                    <option value="weekly">Weekly digest</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="pref-scope" className="block text-xs text-slate-400 mb-1">Event scope</label>
                  <select
                    id="pref-scope"
                    value={prefs.scope}
                    onChange={(e) => setPrefs({ ...prefs, scope: e.target.value as NotificationPreferences['scope'] })}
                    className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-xs text-white"
                  >
                    <option value="new_and_updated">New and updated jobs</option>
                    <option value="new_only">New jobs only</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={requestBrowserPush}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800 cursor-pointer"
                >
                  <Bell className="h-3.5 w-3.5" />
                  Enable Web Push
                </button>
                <button
                  type="submit"
                  disabled={savingPrefs}
                  className="rounded-lg bg-[#1ED760] px-4 py-2 text-xs font-bold text-[#06130d] hover:bg-[#22e568] disabled:opacity-50 cursor-pointer"
                >
                  {savingPrefs ? 'Saving...' : 'Save Preferences'}
                </button>
              </div>
              {pushStatus && <p className="text-[11px] text-slate-400">{pushStatus}</p>}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export function CompaniesView() {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'live_ats' | 'portals'>('all');

  useEffect(() => {
    api
      .getCompanies()
      .then((res) => setCompanies(res.companies))
      .finally(() => setLoading(false));
  }, []);

  const isLiveAts = (c: Company) =>
    c.sourceActive || c.atsProvider === 'greenhouse' || c.atsProvider === 'lever' || c.atsProvider === 'ashby';

  const liveAtsCount = companies.filter(isLiveAts).length;
  const portalCount = companies.length - liveAtsCount;
  const normalizedQuery = query.trim().toLowerCase();

  const filtered = companies.filter((c) => {
    if (filterMode === 'live_ats' && !isLiveAts(c)) return false;
    if (filterMode === 'portals' && isLiveAts(c)) return false;
    if (!normalizedQuery) return true;
    return (
      c.name.toLowerCase().includes(normalizedQuery) ||
      c.atsProvider.toLowerCase().includes(normalizedQuery) ||
      c.atsIdentifier.toLowerCase().includes(normalizedQuery)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">Monitored Companies</h1>
          <p className="mt-1 text-sm text-slate-400">
            {loading
              ? 'Loading official career pages and ATS boards...'
              : `${companies.length} companies in directory · ${liveAtsCount} live ATS feeds · ${portalCount} official career portals`}
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search companies..."
              aria-label="Search companies"
              className="w-full sm:w-56 rounded-lg border border-slate-700 bg-[#091117] pl-9 pr-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#1ED760] focus:outline-none"
            />
          </div>

          <div className="inline-flex rounded-lg border border-slate-800 bg-[#091117] p-0.5 text-xs">
            {(
              [
                { id: 'all', label: `All (${companies.length})` },
                { id: 'live_ats', label: `Live ATS (${liveAtsCount})` },
                { id: 'portals', label: `Portals (${portalCount})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilterMode(opt.id)}
                className={`rounded-md px-2.5 py-1.5 font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  filterMode === opt.id
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-[#0e1720] overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-800 text-xs text-slate-400">
            <tr>
              <th className="py-3.5 px-5 font-medium">Company</th>
              <th className="py-3.5 px-4 font-medium">Source / Adapter</th>
              <th className="py-3.5 px-4 font-medium">Scan Status</th>
              <th className="py-3.5 px-4 text-right font-medium">Active Jobs</th>
              <th className="py-3.5 px-4 text-right font-medium">Last Successful Scan</th>
              <th className="py-3.5 px-5 text-right font-medium">Career Page</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {loading ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                  Loading monitored companies...
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                  No companies match your search filter.
                </td>
              </tr>
            ) : (
              filtered.map((c) => {
                const live = isLiveAts(c);
                return (
                  <tr key={c.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-3.5 px-5 font-medium text-white">{c.name}</td>
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-300">
                      {c.atsProvider === 'direct'
                        ? 'Direct Employer'
                        : live
                          ? `${formatEnumLabel(c.atsProvider)} · ${c.atsIdentifier}`
                          : c.atsProvider === 'workday'
                            ? `Workday · ${c.atsIdentifier}`
                            : 'Official Career Portal'}
                    </td>
                    <td className="py-3.5 px-4 text-xs font-medium">
                      {c.atsProvider === 'direct' ? (
                        <span className="text-emerald-400">Direct Employer</span>
                      ) : !live ? (
                        <span className="text-sky-300">Career Portal</span>
                      ) : (
                        <span
                          className={
                            c.scanHealth === 'healthy'
                              ? 'text-emerald-400'
                              : c.scanHealth === 'degraded'
                                ? 'text-amber-400'
                                : c.scanHealth === 'error'
                                  ? 'text-rose-400'
                                  : 'text-slate-400'
                          }
                        >
                          {formatEnumLabel(c.scanHealth)}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-slate-200 tabular-nums">
                      {live || c.atsProvider === 'direct' ? c.activeJobCount.toLocaleString() : '—'}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-400 tabular-nums">
                      {c.atsProvider === 'direct'
                        ? 'In-App'
                        : !live
                          ? 'Direct Link'
                          : c.lastSuccessfulScanAt
                            ? formatRelativeTime(c.lastSuccessfulScanAt)
                            : 'Pending'}
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <a
                        href={c.careerPageUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-emerald-400 hover:text-emerald-300"
                      >
                        Careers
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function SettingsView({
  user,
  onUserUpdated,
  onOpenAdmin,
}: {
  user: User;
  onUserUpdated: (user: User) => void;
  onOpenAdmin: () => void;
}) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [fullName, setFullName] = useState(user.fullName);
  const [titles, setTitles] = useState('');
  const [locations, setLocations] = useState('');
  const [skills, setSkills] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getProfile().then((res) => {
      setProfile(res.profile);
      setFullName(res.profile.fullName);
      setTitles(res.profile.preferredTitles.join(', '));
      setLocations(res.profile.preferredLocations.join(', '));
      setSkills(res.profile.skills.join(', '));
    });
  }, []);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.updateProfile({
        fullName: fullName.trim(),
        preferredTitles: titles.split(',').map((s) => s.trim()).filter(Boolean),
        experienceLevel: profile.experienceLevel,
        preferredLocations: locations.split(',').map((s) => s.trim()).filter(Boolean),
        workplacePreference: profile.workplacePreference,
        preferredCompanies: profile.preferredCompanies,
        skills: skills.split(',').map((s) => s.trim()).filter(Boolean),
        employmentType: profile.employmentType,
        notificationFrequency: profile.notificationFrequency,
      });
      onUserUpdated(res.user);
      setNotice('Profile preferences updated.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-white">Settings</h1>
        <p className="mt-1 text-sm text-slate-400">
          Manage your account profile, career preferences, and workspace access.
        </p>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      <form onSubmit={handleSave} className="rounded-xl border border-slate-800 bg-[#0e1720] p-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="set-name" className="block text-xs font-medium text-slate-300 mb-1">Full name</label>
            <input
              id="set-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label htmlFor="set-email" className="block text-xs font-medium text-slate-300 mb-1">Email</label>
            <input
              id="set-email"
              type="email"
              disabled
              value={user.email}
              className="w-full rounded-lg border border-slate-800 bg-[#091117]/60 px-3 py-2 text-sm text-slate-400"
            />
          </div>
        </div>

        <div>
          <label htmlFor="set-titles" className="block text-xs font-medium text-slate-300 mb-1">
            Preferred job titles (comma-separated)
          </label>
          <input
            id="set-titles"
            type="text"
            value={titles}
            onChange={(e) => setTitles(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-sm text-white"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="set-locs" className="block text-xs font-medium text-slate-300 mb-1">
              Preferred locations
            </label>
            <input
              id="set-locs"
              type="text"
              value={locations}
              onChange={(e) => setLocations(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label htmlFor="set-skills" className="block text-xs font-medium text-slate-300 mb-1">
              Skills and technologies
            </label>
            <input
              id="set-skills"
              type="text"
              value={skills}
              onChange={(e) => setSkills(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-sm text-white"
            />
          </div>
        </div>

        <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
          <span className="text-xs text-slate-400">
            Email status: <span className="text-slate-200">{user.emailVerified ? 'Verified' : 'Unverified'}</span>
          </span>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-[#1ED760] px-5 py-2 text-xs font-bold text-[#06130d] hover:bg-[#22e568] disabled:opacity-50 cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Profile'}
          </button>
        </div>
      </form>

      <div className="rounded-xl border border-slate-800 bg-[#0e1720] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-white flex items-center gap-2">
              <Users className="h-4 w-4 text-blue-400" />
              Account Mode & Workspaces
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Current role: <span className="text-slate-200 font-medium">{formatEnumLabel(user.accountRole)}</span> · Active view:{' '}
              <span className="text-emerald-400 font-medium">{user.activeWorkspace === 'recruiter' ? 'Recruiter' : 'Job Seeker'}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { role: 'job_seeker' as AccountRole, ws: 'seeker' as WorkspaceMode, label: 'Job Seeker' },
                { role: 'recruiter' as AccountRole, ws: 'recruiter' as WorkspaceMode, label: 'Recruiter' },
                { role: 'both' as AccountRole, ws: user.activeWorkspace, label: 'Both Modes' },
              ]
            ).map((opt) => {
              const active = user.accountRole === opt.role;
              return (
                <button
                  key={opt.role}
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await api.updateRoleWorkspace(opt.role, opt.ws);
                      onUserUpdated(res.user);
                      setNotice(`Account mode updated to ${opt.label}.`);
                    } catch (err) {
                      setError(err instanceof ApiError ? err.message : 'Unable to switch account mode.');
                    }
                  }}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                    active
                      ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                      : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-[#0e1720] p-5 flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-white flex items-center gap-2">
            <Shield className="h-4 w-4 text-emerald-400" />
            Administrator Console Access
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {user.isAdmin
              ? 'Your account has administrator privileges for company sources and crawler controls.'
              : 'Manage ATS adapters, company registry, and manual crawls via role-based admin access.'}
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenAdmin}
          className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer whitespace-nowrap shrink-0"
        >
          {user.isAdmin ? 'Open Admin Panel' : 'Claim / Unlock Admin'}
        </button>
      </div>
    </div>
  );
}
