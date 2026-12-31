import { useEffect, useState } from 'react';
import { Check, Inbox, X } from 'lucide-react';
import { api, formatEnumLabel, formatRelativeTime } from '../lib/api';
import type { RecruiterInviteRecord, SeekerDirectApplicationRecord } from '../shared/types';

interface SeekerRecruiterInboxViewProps {
  refreshTick: number;
  onMutated: () => void;
}

const STAGE_STYLE: Record<string, string> = {
  applied: 'text-slate-300',
  reviewing: 'text-blue-400',
  shortlisted: 'text-emerald-400',
  interview: 'text-amber-300',
  offer: 'text-[#1ED760]',
  rejected: 'text-rose-400',
};

export function SeekerRecruiterInboxView({ refreshTick, onMutated }: SeekerRecruiterInboxViewProps) {
  const [applications, setApplications] = useState<SeekerDirectApplicationRecord[]>([]);
  const [invites, setInvites] = useState<RecruiterInviteRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});
  const [respondingId, setRespondingId] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [appRes, invRes] = await Promise.all([
        api.getSeekerDirectApplications(),
        api.getSeekerInvites(),
      ]);
      setApplications(appRes.applications);
      setInvites(invRes.invites);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [refreshTick]);

  const handleRespond = async (id: number, status: 'accepted' | 'declined') => {
    setRespondingId(id);
    setNotice(null);
    try {
      await api.respondToRecruiterInvite(id, status, replyDrafts[id]?.trim() ?? '');
      setNotice(
        status === 'accepted'
          ? 'Invite accepted. Your contact email has been shared with this recruiter.'
          : 'Invite declined.',
      );
      await load();
      onMutated();
    } finally {
      setRespondingId(null);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-white">Invites & Direct Applications</h1>
        <p className="mt-1 text-sm text-slate-400">
          Track live stages for roles you applied to directly and respond to outreach invites from recruiters.
        </p>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          {notice}
        </div>
      )}

      {/* Recruiter Invites */}
      <section className="space-y-3">
        <h2 className="font-display text-base font-semibold text-white">Recruiter Invites</h2>
        {loading ? (
          <div className="h-24 rounded-xl border border-slate-800 bg-[#0e1720] animate-pulse" />
        ) : invites.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-[#0e1720] p-8 text-center">
            <Inbox className="mx-auto h-5 w-5 text-slate-600 mb-2" />
            <p className="text-sm font-medium text-slate-200">No recruiter invites yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Enable &ldquo;Open to recruiter discovery&rdquo; in Candidate Vault if you want hiring teams to reach out.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {invites.map((inv) => (
              <article key={inv.id} className="rounded-xl border border-slate-800/90 bg-[#0e1720] p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-blue-400">{inv.companyName}</p>
                    <h3 className="font-display text-base font-semibold text-white">{inv.roleTitle}</h3>
                    <p className="mt-0.5 text-xs text-slate-400">
                      From {inv.recruiterName} · {formatRelativeTime(inv.createdAt)}
                    </p>
                  </div>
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

                <p className="text-xs leading-relaxed text-slate-200">{inv.message}</p>

                {inv.status === 'pending' ? (
                  <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
                    <input
                      type="text"
                      value={replyDrafts[inv.id] ?? ''}
                      onChange={(e) => setReplyDrafts({ ...replyDrafts, [inv.id]: e.target.value })}
                      placeholder="Optional short reply..."
                      className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={respondingId === inv.id}
                        onClick={() => handleRespond(inv.id, 'accepted')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ED760] px-3.5 py-1.5 text-xs font-bold text-[#06130d] hover:bg-[#22e568] disabled:opacity-50 cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Accept & Share Email
                      </button>
                      <button
                        type="button"
                        disabled={respondingId === inv.id}
                        onClick={() => handleRespond(inv.id, 'declined')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                        Decline
                      </button>
                    </div>
                  </div>
                ) : inv.candidateReply ? (
                  <p className="text-xs text-slate-400 border-t border-slate-800/80 pt-2">
                    Your reply: {inv.candidateReply}
                  </p>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Direct Employer Applications */}
      <section className="space-y-3">
        <h2 className="font-display text-base font-semibold text-white">Direct Employer Applications</h2>
        {loading ? (
          <div className="h-24 rounded-xl border border-slate-800 bg-[#0e1720] animate-pulse" />
        ) : applications.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-[#0e1720] p-8 text-center">
            <p className="text-sm font-medium text-slate-200">No direct applications yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Look for roles marked &ldquo;Direct Employer&rdquo; in Discover Jobs to apply inside Open2Work.
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-800/90 bg-[#0e1720] overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-3 px-5 font-medium">Role</th>
                  <th className="py-3 px-4 font-medium">Company</th>
                  <th className="py-3 px-4 font-medium">Stage</th>
                  <th className="py-3 px-4 text-right font-medium">Fit Score</th>
                  <th className="py-3 px-5 text-right font-medium">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {applications.map((app) => (
                  <tr key={app.id}>
                    <td className="py-3.5 px-5 font-medium text-white">{app.jobTitle}</td>
                    <td className="py-3.5 px-4 text-slate-300">{app.companyName}</td>
                    <td className={`py-3.5 px-4 font-medium ${STAGE_STYLE[app.stage] ?? 'text-slate-300'}`}>
                      {formatEnumLabel(app.stage)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-slate-300 tabular-nums">
                      {app.matchScore !== null ? `${app.matchScore}%` : '—'}
                    </td>
                    <td className="py-3.5 px-5 text-right font-mono text-slate-400 tabular-nums">
                      {formatRelativeTime(app.updatedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
