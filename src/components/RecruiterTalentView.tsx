import { useEffect, useState, type FormEvent } from 'react';
import { ExternalLink, Mail, Search, Send, ShieldCheck, X } from 'lucide-react';
import { api, ApiError, formatEnumLabel, formatRelativeTime } from '../lib/api';
import type { RecruiterInviteRecord, RecruiterJobRecord, TalentCandidateRecord } from '../shared/types';

interface RecruiterTalentViewProps {
  refreshTick: number;
  onMutated: () => void;
}

function safeUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

export function RecruiterTalentView({ refreshTick, onMutated }: RecruiterTalentViewProps) {
  const [subTab, setSubTab] = useState<'pool' | 'invites'>('pool');
  const [candidates, setCandidates] = useState<TalentCandidateRecord[]>([]);
  const [invites, setInvites] = useState<RecruiterInviteRecord[]>([]);
  const [jobs, setJobs] = useState<RecruiterJobRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [q, setQ] = useState('');
  const [skill, setSkill] = useState('');
  const [experience, setExperience] = useState('any');
  const [workplace, setWorkplace] = useState('any');
  const [location, setLocation] = useState('');
  const [matchJobId, setMatchJobId] = useState('');

  const [inviteTarget, setInviteTarget] = useState<TalentCandidateRecord | null>(null);
  const [inviteRoleTitle, setInviteRoleTitle] = useState('');
  const [inviteJobId, setInviteJobId] = useState('');
  const [inviteMessage, setInviteMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    api.getRecruiterJobs().then((res) => setJobs(res.jobs)).catch(() => {});
  }, [refreshTick]);

  const loadPool = async () => {
    setLoading(true);
    try {
      const res = await api.searchTalentPool({
        q: q.trim() || undefined,
        skill: skill.trim() || undefined,
        experience,
        workplace,
        location: location.trim() || undefined,
        jobId: matchJobId ? Number(matchJobId) : undefined,
      });
      setCandidates(res.candidates);
    } finally {
      setLoading(false);
    }
  };

  const loadInvites = async () => {
    setLoading(true);
    try {
      const res = await api.getRecruiterInvites();
      setInvites(res.invites);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (subTab === 'pool') {
      void loadPool();
    } else {
      void loadInvites();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab, q, skill, experience, workplace, location, matchJobId, refreshTick]);

  const openInvite = (c: TalentCandidateRecord) => {
    setInviteTarget(c);
    const chosenJob = jobs.find((j) => String(j.id) === matchJobId) ?? jobs.find((j) => j.status !== 'closed');
    setInviteJobId(chosenJob ? String(chosenJob.id) : '');
    setInviteRoleTitle(chosenJob?.title || c.preferredTitles[0] || '');
    setInviteMessage('');
    setFeedback(null);
  };

  const handleSendInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (!inviteTarget) return;
    setSending(true);
    setFeedback(null);
    try {
      await api.sendRecruiterInvite({
        candidateUserId: inviteTarget.userId,
        jobId: inviteJobId ? Number(inviteJobId) : null,
        roleTitle: inviteRoleTitle.trim(),
        message: inviteMessage.trim(),
      });
      setInviteTarget(null);
      setFeedback({ type: 'ok', text: `Invite sent to ${inviteTarget.fullName}.` });
      await loadPool();
      onMutated();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Unable to send invite.' });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">Talent Pool</h1>
          <p className="mt-1 text-sm text-slate-400">
            Discover job seekers who opted in to recruiter outreach. Contact email is shared only after an invite is accepted.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-800 bg-[#0e1720] p-1 text-xs">
          <button
            type="button"
            onClick={() => setSubTab('pool')}
            className={`rounded-md px-3 py-1.5 font-medium cursor-pointer ${
              subTab === 'pool' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            Discover Candidates
          </button>
          <button
            type="button"
            onClick={() => setSubTab('invites')}
            className={`rounded-md px-3 py-1.5 font-medium cursor-pointer ${
              subTab === 'invites' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            Sent Invites
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            feedback.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {subTab === 'pool' ? (
        <>
          <div className="rounded-xl border border-slate-800/90 bg-[#0e1720] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="lg:col-span-2 relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500" />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search name, headline, role..."
                className="w-full rounded-lg border border-slate-700 bg-[#091117] pl-8 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
              />
            </div>
            <input
              type="text"
              value={skill}
              onChange={(e) => setSkill(e.target.value)}
              placeholder="Skill (e.g. React)"
              className="rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
            />
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Location"
              className="rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
            />
            <select
              aria-label="Candidate experience"
              value={experience}
              onChange={(e) => setExperience(e.target.value)}
              className="rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-xs text-slate-200 focus:border-emerald-400 focus:outline-none"
            >
              <option value="any">Any experience</option>
              <option value="intern">Intern</option>
              <option value="entry">Entry Level</option>
              <option value="mid">Mid Level</option>
              <option value="senior">Senior</option>
              <option value="staff">Staff / Principal</option>
            </select>
            <select
              aria-label="Match against role"
              value={matchJobId}
              onChange={(e) => setMatchJobId(e.target.value)}
              className="rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-xs text-slate-200 focus:border-emerald-400 focus:outline-none"
            >
              <option value="">Score fit (select role)</option>
              {jobs.map((j) => (
                <option key={j.id} value={String(j.id)}>{j.title}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              Privacy-gated: showing opted-in candidates only
            </span>
            <select
              aria-label="Workplace preference"
              value={workplace}
              onChange={(e) => setWorkplace(e.target.value)}
              className="rounded-md border border-slate-800 bg-[#0e1720] px-2.5 py-1 text-xs text-slate-300"
            >
              <option value="any">Any workplace</option>
              <option value="remote">Remote</option>
              <option value="hybrid">Hybrid</option>
              <option value="onsite">Onsite</option>
            </select>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-28 rounded-xl border border-slate-800 bg-[#0e1720] animate-pulse" />
              ))}
            </div>
          ) : candidates.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-[#0e1720] p-10 text-center">
              <p className="text-base font-semibold text-white">No opted-in candidates match your filters</p>
              <p className="mt-1 text-sm text-slate-400">
                Candidates appear here when they enable &ldquo;Open to recruiter discovery&rdquo; inside their Candidate Vault.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {candidates.map((c) => (
                <article key={c.userId} className="rounded-xl border border-slate-800/90 bg-[#0e1720] p-5 flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="font-display text-base font-semibold text-white truncate">{c.fullName}</h2>
                      <p className="text-xs text-slate-300 truncate">
                        {c.headline || c.preferredTitles.slice(0, 2).join(', ') || 'Candidate'}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-400">
                        {c.experienceLevel ? formatEnumLabel(c.experienceLevel) : 'Experience unspecified'}
                        {c.preferredLocations.length > 0 ? ` · ${c.preferredLocations.slice(0, 2).join(', ')}` : ''}
                        {' · '}
                        <span className="text-emerald-400">{formatEnumLabel(c.availabilityStatus)}</span>
                      </p>
                    </div>
                    {c.matchScore !== null && (matchJobId || skill.trim() || q.trim()) && (
                      <div className="text-right shrink-0">
                        <span className="font-mono text-base font-bold text-emerald-400 tabular-nums">
                          {c.matchScore}%
                        </span>
                        <p className="text-[10px] text-slate-500">Fit</p>
                      </div>
                    )}
                  </div>

                  {c.skills.length > 0 && (
                    <p className="text-xs text-slate-300 truncate">
                      Skills: <span className="text-slate-400">{c.skills.slice(0, 7).join(' · ')}</span>
                    </p>
                  )}

                  {c.resumeSummary && (
                    <p className="text-xs text-slate-400 line-clamp-2 leading-relaxed">{c.resumeSummary}</p>
                  )}

                  <div className="mt-auto pt-3 border-t border-slate-800/80 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 text-xs">
                      {safeUrl(c.linkedinUrl) && (
                        <a
                          href={safeUrl(c.linkedinUrl)!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-blue-400 hover:underline"
                        >
                          LinkedIn <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      {safeUrl(c.githubUrl) && (
                        <a
                          href={safeUrl(c.githubUrl)!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-blue-400 hover:underline"
                        >
                          GitHub <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>

                    {c.alreadyInvited ? (
                      <span className="text-xs font-medium text-slate-500">Invited</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => openInvite(c)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ED760] px-3.5 py-1.5 text-xs font-bold text-[#06130d] hover:bg-[#22e568] cursor-pointer whitespace-nowrap"
                      >
                        <Send className="h-3 w-3" />
                        Invite
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      ) : loading ? (
        <div className="h-48 rounded-xl border border-slate-800 bg-[#0e1720] animate-pulse" />
      ) : invites.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#0e1720] p-10 text-center">
          <p className="text-base font-semibold text-white">No invites sent yet</p>
          <p className="mt-1 text-sm text-slate-400">
            Find opted-in candidates in the Talent Pool tab and invite them to your open roles.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {invites.map((inv) => (
            <article key={inv.id} className="rounded-xl border border-slate-800/90 bg-[#0e1720] p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="font-display text-sm font-semibold text-white">{inv.candidateName}</h2>
                    <span
                      className={`font-mono text-xs font-medium ${
                        inv.status === 'accepted'
                          ? 'text-emerald-400'
                          : inv.status === 'declined'
                            ? 'text-rose-400'
                            : 'text-amber-300'
                      }`}
                    >
                      {formatEnumLabel(inv.status)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Role: <span className="text-slate-200">{inv.roleTitle}</span> · Sent {formatRelativeTime(inv.createdAt)}
                  </p>
                </div>
                {inv.status === 'accepted' && inv.candidateEmail && (
                  <a
                    href={`mailto:${inv.candidateEmail}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
                  >
                    <Mail className="h-3.5 w-3.5" />
                    {inv.candidateEmail}
                  </a>
                )}
              </div>
              <p className="mt-3 text-xs text-slate-300 leading-relaxed">{inv.message}</p>
              {inv.candidateReply && (
                <p className="mt-2 rounded-lg border border-slate-800 bg-[#091117] px-3 py-2 text-xs text-slate-300">
                  Candidate reply: {inv.candidateReply}
                </p>
              )}
            </article>
          ))}
        </div>
      )}

      {inviteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={`Invite ${inviteTarget.fullName}`}
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-[#0c141c] p-6">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
              <h2 className="font-display text-base font-bold text-white">
                Invite {inviteTarget.fullName}
              </h2>
              <button
                type="button"
                onClick={() => setInviteTarget(null)}
                aria-label="Close invite dialog"
                className="rounded-lg p-1.5 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSendInvite} className="space-y-4">
              {jobs.length > 0 && (
                <div>
                  <label htmlFor="inv-job" className="block text-xs font-medium text-slate-300 mb-1">
                    Link to posted role (optional)
                  </label>
                  <select
                    id="inv-job"
                    value={inviteJobId}
                    onChange={(e) => {
                      setInviteJobId(e.target.value);
                      const j = jobs.find((item) => String(item.id) === e.target.value);
                      if (j) setInviteRoleTitle(j.title);
                    }}
                    className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-xs text-white"
                  >
                    <option value="">General outreach</option>
                    {jobs.map((j) => (
                      <option key={j.id} value={String(j.id)}>{j.title}</option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label htmlFor="inv-role" className="block text-xs font-medium text-slate-300 mb-1">
                  Role title *
                </label>
                <input
                  id="inv-role"
                  required
                  value={inviteRoleTitle}
                  onChange={(e) => setInviteRoleTitle(e.target.value)}
                  placeholder="Backend Engineer"
                  className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-sm text-white"
                />
              </div>

              <div>
                <label htmlFor="inv-msg" className="block text-xs font-medium text-slate-300 mb-1">
                  Personal message *
                </label>
                <textarea
                  id="inv-msg"
                  required
                  rows={4}
                  value={inviteMessage}
                  onChange={(e) => setInviteMessage(e.target.value)}
                  placeholder="We noticed your TypeScript and distributed systems work and would love to chat about our opening..."
                  className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-xs text-white placeholder-slate-500"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setInviteTarget(null)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sending}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ED760] px-4 py-2 text-xs font-bold text-[#06130d] hover:bg-[#22e568] disabled:opacity-50 cursor-pointer"
                >
                  <Send className="h-3.5 w-3.5" />
                  {sending ? 'Sending...' : 'Send Invite'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
