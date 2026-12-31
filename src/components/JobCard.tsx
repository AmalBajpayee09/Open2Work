import { EligibilityPanel } from './EligibilityPanel';
import { useState } from 'react';
import { Bookmark, Bot, ExternalLink, Sparkles, X } from 'lucide-react';
import { api, formatEnumLabel, formatLocalTime, formatRelativeTime } from '../lib/api';
import type { JobRecord } from '../shared/types';

interface JobCardProps {
  job: JobRecord;
  onToggleSave: (job: JobRecord) => void;
  onInspect: (job: JobRecord) => void;
  onAgentApply?: (job: JobRecord) => void;
  onDirectApply?: (job: JobRecord) => void;
}

export function JobCard({ job, onToggleSave, onInspect, onAgentApply, onDirectApply }: JobCardProps) {
  const isDirect = Boolean(job.isDirectPost || job.atsProvider === 'direct');
  const statusText = job.status === 'closed' ? 'Closed' : job.isUpdated ? 'Updated' : job.isNew ? 'New' : null;

  return (
    <article className="rounded-xl border border-slate-800/90 bg-[#0e1720] p-5 transition-colors hover:border-slate-700">
      <div className="flex flex-col items-start justify-between gap-4 lg:flex-row">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <button
              type="button"
              onClick={() => onInspect(job)}
              className="text-left font-display text-base font-semibold text-white hover:text-emerald-300 transition-colors cursor-pointer"
            >
              {job.title}
            </button>
            {statusText && (
              <span
                className={`text-xs font-mono font-medium ${
                  job.isUpdated ? 'text-amber-400' : 'text-emerald-400'
                }`}
              >
                {statusText}
              </span>
            )}
          </div>

          <p className="mt-1.5 text-sm text-slate-300">
            <span className="font-medium text-slate-100">{job.companyName}</span>
            <span className="text-slate-600" aria-hidden="true"> · </span>
            <span>{job.location}</span>
            {job.workplaceType !== 'unspecified' &&
              !job.location.toLowerCase().includes(job.workplaceType.toLowerCase()) && (
              <>
                <span className="text-slate-600" aria-hidden="true"> · </span>
                <span>{formatEnumLabel(job.workplaceType)}</span>
              </>
            )}
          </p>

          <p className="mt-1.5 text-xs text-slate-400">
            <span>{formatEnumLabel(job.employmentType)}</span>
            {job.experienceLevel !== 'unspecified' && (
              <>
                <span className="text-slate-600" aria-hidden="true"> · </span>
                <span>{formatEnumLabel(job.experienceLevel)} level</span>
              </>
            )}
            <span className="text-slate-600" aria-hidden="true"> · </span>
            <span className={isDirect ? 'text-emerald-400 font-medium' : ''}>
              {isDirect ? 'Direct Employer' : `Source: ${formatEnumLabel(job.atsProvider)} ATS`}
            </span>
            {job.categories.length > 0 && (
              <>
                <span className="text-slate-600" aria-hidden="true"> · </span>
                <span className="text-blue-300">{job.categories.join(', ')}</span>
              </>
            )}
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono text-slate-500 tabular-nums">
            <span>Discovered {formatRelativeTime(job.firstSeenAt)}</span>
            <span>
              Original posted: {job.postedAt ? formatLocalTime(job.postedAt) : 'Not disclosed by ATS'}
            </span>
            <span>Updated {formatLocalTime(job.lastModifiedAt)}</span>
          </div>

          {job.skills.length > 0 && (
            <p className="mt-2.5 text-xs text-slate-400 truncate">
              Skills: <span className="text-slate-300">{job.skills.slice(0, 7).join(' · ')}</span>
            </p>
          )}
        </div>

        <div className="flex flex-col lg:items-end gap-3">
          {job.matchScore !== null && (
            <div className="text-right">
              <span
                className={`font-mono text-base font-bold tabular-nums ${
                  job.matchScore >= 80
                    ? 'text-emerald-400'
                    : job.matchScore >= 60
                      ? 'text-blue-400'
                      : 'text-slate-300'
                }`}
              >
                {job.matchScore}%
              </span>
              <p className="text-[11px] text-slate-500">Match score</p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleSave(job)}
              aria-label={job.isSaved ? `Remove ${job.title} from saved jobs` : `Save ${job.title}`}
              className={`rounded-lg border p-2 transition-colors cursor-pointer ${
                job.isSaved
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-700 text-slate-400 hover:text-white hover:border-slate-600'
              }`}
            >
              <Bookmark className="h-4 w-4" fill={job.isSaved ? 'currentColor' : 'none'} />
            </button>
            {job.status !== 'closed' && !isDirect && onAgentApply && (
              <button
                type="button"
                onClick={() => onAgentApply(job)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Bot className="h-3.5 w-3.5" />
                Agent Apply
              </button>
            )}
            {job.status !== 'closed' && isDirect ? (
              job.hasDirectApplied ? (
                <span className="inline-flex items-center rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-300 whitespace-nowrap shrink-0">
                  Applied · {formatEnumLabel(job.directApplicationStage || 'applied')}
                </span>
              ) : onDirectApply ? (
                <button
                  type="button"
                  onClick={() => onDirectApply(job)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ED760] px-3.5 py-2 text-xs font-bold text-[#06130d] hover:bg-[#22e568] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Apply to Employer
                </button>
              ) : null
            ) : (
              job.status !== 'closed' && (
                <a
                  href={job.applicationUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ED760] px-3.5 py-2 text-xs font-bold text-[#06130d] hover:bg-[#22e568] transition-colors whitespace-nowrap shrink-0"
                >
                  Apply Direct
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )
            )}
          </div>
        </div>
      </div>
      <EligibilityPanel checks={job.eligibility} />
    </article>
  );
}

interface JobDetailDrawerProps {
  job: JobRecord | null;
  onClose: () => void;
  onToggleSave: (job: JobRecord) => void;
  onUpdatedJob?: (jobId: number) => void;
  onAgentApply?: (job: JobRecord) => void;
  onDirectApply?: (job: JobRecord) => void;
}

export function JobDetailDrawer({ job, onClose, onToggleSave, onUpdatedJob, onAgentApply, onDirectApply }: JobDetailDrawerProps) {
  const [classifying, setClassifying] = useState(false);
  const [aiResult, setAiResult] = useState<{
    categories: Array<{ name: string; confidence: number }>;
    skills: string[];
    layer: string;
  } | null>(null);

  if (!job) return null;
  const isDirect = Boolean(job.isDirectPost || job.atsProvider === 'direct');

  const handleRunHybridClassifier = async () => {
    setClassifying(true);
    try {
      const res = await api.classifyJobAI(job.id);
      setAiResult(res.classification);
      onUpdatedJob?.(job.id);
    } finally {
      setClassifying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`${job.title} details`}
    >
      <div className="w-full max-w-2xl bg-[#0c141c] border-l border-slate-800 h-full overflow-y-auto p-6 sm:p-8 flex flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-5">
          <div>
            <p className="text-xs font-medium text-emerald-400">
              {job.companyName} · {isDirect ? 'Direct Employer' : `${formatEnumLabel(job.atsProvider)} ATS`}
            </p>
            <h2 className="mt-1 font-display text-xl font-bold text-white">{job.title}</h2>
            <p className="mt-1.5 text-sm text-slate-400">
              {job.location} · {formatEnumLabel(job.workplaceType)} · {formatEnumLabel(job.employmentType)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close job detail panel"
            className="rounded-lg border border-slate-700 p-2 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 sm:grid-cols-3 gap-4 border-b border-slate-800 pb-5 text-xs">
          <div>
            <p className="text-slate-500">First discovered (UTC local)</p>
            <p className="mt-1 font-mono text-slate-200 tabular-nums">{formatLocalTime(job.firstSeenAt)}</p>
          </div>
          <div>
            <p className="text-slate-500">Verified posting date</p>
            <p className="mt-1 font-mono text-slate-200 tabular-nums">
              {job.postedAt ? formatLocalTime(job.postedAt) : 'Not disclosed'}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Experience level</p>
            <p className="mt-1 text-slate-200">{formatEnumLabel(job.experienceLevel)}</p>
          </div>
        </div>

        <EligibilityPanel checks={job.eligibility} expanded />
        {job.matchReasons.length > 0 && (
          <div className="mt-5 border-b border-slate-800 pb-5">
            <h3 className="text-xs font-semibold text-slate-300">
              Subscription Match Breakdown ({job.matchScore}%)
            </h3>
            <p className="mt-1.5 text-xs text-emerald-300">{job.matchReasons.join(' · ')}</p>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-5">
          <div className="text-xs text-slate-400">
            Categories:{' '}
            <span className="text-slate-200">
              {(aiResult ? aiResult.categories.map((c) => c.name) : job.categories).join(', ') || 'Unclassified'}
            </span>
          </div>
          <button
            type="button"
            onClick={handleRunHybridClassifier}
            disabled={classifying}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5 text-violet-400" />
            {classifying ? 'Analyzing...' : 'Refresh Classification'}
          </button>
        </div>

        <div className="mt-5 flex-1 space-y-4">
          <h3 className="font-display text-sm font-semibold text-white">Role Description</h3>
          <div className="whitespace-pre-line text-sm leading-relaxed text-slate-300">
            {job.description || 'Full job description is available on the official company career page.'}
          </div>
        </div>

        <div className="mt-6 pt-5 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onToggleSave(job)}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            <Bookmark className="h-4 w-4" fill={job.isSaved ? 'currentColor' : 'none'} />
            {job.isSaved ? 'Saved' : 'Save Job'}
          </button>
          <div className="flex flex-wrap items-center gap-2.5">
            {job.status !== 'closed' && !isDirect && onAgentApply && (
              <button
                type="button"
                onClick={() => onAgentApply(job)}
                className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/50 bg-emerald-500/15 px-4 py-2.5 text-sm font-semibold text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
              >
                <Bot className="h-4 w-4" />
                Tailor & Agent Apply
              </button>
            )}
            {job.status !== 'closed' && isDirect ? (
              job.hasDirectApplied ? (
                <span className="inline-flex items-center rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-5 py-2.5 text-sm font-semibold text-emerald-300">
                  Applied · {formatEnumLabel(job.directApplicationStage || 'applied')}
                </span>
              ) : onDirectApply ? (
                <button
                  type="button"
                  onClick={() => onDirectApply(job)}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1ED760] px-5 py-2.5 text-sm font-bold text-[#06130d] hover:bg-[#22e568] cursor-pointer"
                >
                  Apply to Employer
                </button>
              ) : null
            ) : (
              job.status !== 'closed' && (
                <a
                  href={job.applicationUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-lg bg-[#1ED760] px-5 py-2.5 text-sm font-bold text-[#06130d] hover:bg-[#22e568]"
                >
                  Apply on Official Career Page
                  <ExternalLink className="h-4 w-4" />
                </a>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
