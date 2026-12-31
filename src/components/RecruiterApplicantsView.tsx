import { useEffect, useState } from 'react';
import { Download, ExternalLink, Eye, FileText, Loader2, Save, X } from 'lucide-react';
import { api, formatEnumLabel, formatLocalTime, formatRelativeTime } from '../lib/api';
import type { ApplicantStage, RecruiterApplicantRecord, RecruiterJobRecord } from '../shared/types';

interface RecruiterApplicantsViewProps {
  initialJobId?: number;
  refreshTick: number;
  onMutated: () => void;
}

const STAGES: ApplicantStage[] = ['applied', 'reviewing', 'shortlisted', 'interview', 'offer', 'rejected'];

const STAGE_STYLE: Record<ApplicantStage, string> = {
  applied: 'text-slate-300',
  reviewing: 'text-blue-400',
  shortlisted: 'text-emerald-400',
  interview: 'text-amber-300',
  offer: 'text-[#1ED760]',
  rejected: 'text-rose-400',
};

function safeUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

export function RecruiterApplicantsView({ initialJobId, refreshTick, onMutated }: RecruiterApplicantsViewProps) {
  const [jobs, setJobs] = useState<RecruiterJobRecord[]>([]);
  const [applicants, setApplicants] = useState<RecruiterApplicantRecord[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string>(initialJobId ? String(initialJobId) : '');
  const [selectedStage, setSelectedStage] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState<RecruiterApplicantRecord | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [stageDraft, setStageDraft] = useState<ApplicantStage>('applied');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [pdfOpen, setPdfOpen] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);

  useEffect(() => {
    if (initialJobId) setSelectedJobId(String(initialJobId));
  }, [initialJobId]);

  useEffect(() => {
    api.getRecruiterJobs().then((res) => setJobs(res.jobs)).catch(() => {});
  }, [refreshTick]);

  const loadApplicants = async () => {
    setLoading(true);
    try {
      const res = await api.getRecruiterApplicants({
        jobId: selectedJobId ? Number(selectedJobId) : undefined,
        stage: selectedStage,
      });
      setApplicants(res.applicants);
      if (active) {
        const updated = res.applicants.find((a) => a.id === active.id);
        if (updated) {
          setActive(updated);
          setStageDraft(updated.stage);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadApplicants();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedJobId, selectedStage, refreshTick]);

  useEffect(() => {
    return () => {
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    };
  }, [pdfUrl]);

  const openApplicant = (item: RecruiterApplicantRecord) => {
    setActive(item);
    setStageDraft(item.stage);
    setNotesDraft(item.recruiterNotes);
    setNotice(null);
    if (pdfUrl) {
      URL.revokeObjectURL(pdfUrl);
      setPdfUrl(null);
    }
  };

  const handleSaveStage = async () => {
    if (!active) return;
    setSaving(true);
    setNotice(null);
    try {
      const res = await api.updateApplicantStage(active.id, stageDraft, notesDraft);
      setActive(res.applicant);
      setApplicants((prev) => prev.map((a) => (a.id === res.applicant.id ? res.applicant : a)));
      setNotice('Updated applicant stage and private notes.');
      onMutated();
    } finally {
      setSaving(false);
    }
  };

  const handlePreviewPdf = async (item: RecruiterApplicantRecord) => {
    setPdfOpen(true);
    if (pdfUrl) return;
    setPdfLoading(true);
    try {
      const blob = await api.fetchApplicantResumePdfBlob(item.id);
      setPdfUrl(URL.createObjectURL(blob));
    } finally {
      setPdfLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">Applicant Pipeline</h1>
          <p className="mt-1 text-sm text-slate-400">
            Review applicants across your direct job postings, move stages, and keep private hiring notes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter applicants by job"
            value={selectedJobId}
            onChange={(e) => setSelectedJobId(e.target.value)}
            className="rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-xs text-slate-200 focus:border-emerald-400 focus:outline-none"
          >
            <option value="">All roles</option>
            {jobs.map((j) => (
              <option key={j.id} value={String(j.id)}>{j.title}</option>
            ))}
          </select>

          <select
            aria-label="Filter applicants by stage"
            value={selectedStage}
            onChange={(e) => setSelectedStage(e.target.value)}
            className="rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-xs text-slate-200 focus:border-emerald-400 focus:outline-none"
          >
            <option value="all">All stages</option>
            {STAGES.map((st) => (
              <option key={st} value={st}>{formatEnumLabel(st)}</option>
            ))}
          </select>
        </div>
      </div>

      {loading ? (
        <div className="h-64 rounded-xl border border-slate-800 bg-[#0e1720] animate-pulse" />
      ) : applicants.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#0e1720] p-10 text-center">
          <p className="text-base font-semibold text-white">No applicants found</p>
          <p className="mt-1 text-sm text-slate-400">
            Adjust your role or stage filter, or share your posted role with candidates.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-800/90 bg-[#0e1720] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-3 px-5 font-medium">Candidate</th>
                <th className="py-3 px-4 font-medium">Role</th>
                <th className="py-3 px-4 font-medium">Stage</th>
                <th className="py-3 px-4 text-right font-medium">Fit Score</th>
                <th className="py-3 px-4 font-medium">Resume</th>
                <th className="py-3 px-5 text-right font-medium">Applied</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {applicants.map((item) => (
                <tr
                  key={item.id}
                  onClick={() => openApplicant(item)}
                  className="hover:bg-slate-800/30 cursor-pointer transition-colors"
                >
                  <td className="py-3.5 px-5">
                    <p className="font-semibold text-white">{item.applicantName}</p>
                    <p className="text-[11px] text-slate-400">{item.applicantEmail}</p>
                  </td>
                  <td className="py-3.5 px-4 text-slate-200">{item.jobTitle}</td>
                  <td className={`py-3.5 px-4 font-medium ${STAGE_STYLE[item.stage]}`}>
                    {formatEnumLabel(item.stage)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono text-slate-200 tabular-nums">
                    {item.matchScore !== null ? `${item.matchScore}%` : '—'}
                  </td>
                  <td className="py-3.5 px-4 text-slate-400">
                    {item.hasPdfResume ? 'PDF attached' : item.resumeSnapshotText ? 'Text resume' : 'None'}
                  </td>
                  <td className="py-3.5 px-5 text-right font-mono text-slate-400 tabular-nums">
                    {formatRelativeTime(item.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Applicant Inspector Drawer */}
      {active && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={`Applicant ${active.applicantName}`}
        >
          <div className="w-full max-w-2xl bg-[#0c141c] border-l border-slate-800 h-full overflow-y-auto p-6 sm:p-8 flex flex-col gap-5">
            <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
              <div>
                <p className="text-xs font-medium text-emerald-400">{active.jobTitle}</p>
                <h2 className="mt-1 font-display text-xl font-bold text-white">{active.applicantName}</h2>
                <p className="mt-1 text-xs text-slate-400">
                  {active.applicantHeadline || active.applicantLocation || 'Direct applicant'} · Applied{' '}
                  {formatLocalTime(active.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActive(null)}
                aria-label="Close applicant details"
                className="rounded-lg border border-slate-700 p-2 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {notice && (
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-200">
                {notice}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-slate-800 bg-[#0e1720] p-4 text-xs">
              <div>
                <p className="text-slate-500">Email</p>
                <p className="mt-0.5 text-slate-200 break-all">{active.applicantEmail}</p>
              </div>
              <div>
                <p className="text-slate-500">Phone</p>
                <p className="mt-0.5 text-slate-200">{active.applicantPhone || 'Not provided'}</p>
              </div>
              <div>
                <p className="text-slate-500">Location</p>
                <p className="mt-0.5 text-slate-200">{active.applicantLocation || 'Not provided'}</p>
              </div>
              <div>
                <p className="text-slate-500">Experience / Fit</p>
                <p className="mt-0.5 text-slate-200 tabular-nums">
                  {active.yearsOfExperience || formatEnumLabel(active.experienceLevel)} ·{' '}
                  {active.matchScore !== null ? `${active.matchScore}% fit` : 'Unscored'}
                </p>
              </div>
              <div className="sm:col-span-2 flex flex-wrap gap-4 pt-1">
                {safeUrl(active.applicantLinkedin) && (
                  <a
                    href={safeUrl(active.applicantLinkedin)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-blue-400 hover:underline"
                  >
                    LinkedIn <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                {safeUrl(active.applicantGithub) && (
                  <a
                    href={safeUrl(active.applicantGithub)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-blue-400 hover:underline"
                  >
                    GitHub <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                {active.hasPdfResume && (
                  <button
                    type="button"
                    onClick={() => handlePreviewPdf(active)}
                    className="inline-flex items-center gap-1.5 text-emerald-400 hover:underline cursor-pointer"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Preview PDF Resume
                  </button>
                )}
              </div>
            </div>

            {active.skills.length > 0 && (
              <div>
                <p className="text-xs font-medium text-slate-400 mb-1.5">Skills</p>
                <p className="text-xs text-slate-200">{active.skills.join(' · ')}</p>
              </div>
            )}

            <div className="rounded-xl border border-slate-800 bg-[#0e1720] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label htmlFor="app-stage-select" className="text-xs font-semibold text-white">
                  Pipeline stage
                </label>
                <select
                  id="app-stage-select"
                  value={stageDraft}
                  onChange={(e) => setStageDraft(e.target.value as ApplicantStage)}
                  className="rounded-lg border border-slate-700 bg-[#091117] px-3 py-1.5 text-xs text-white focus:border-emerald-400 focus:outline-none"
                >
                  {STAGES.map((st) => (
                    <option key={st} value={st}>{formatEnumLabel(st)}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="app-notes" className="block text-xs text-slate-400 mb-1">
                  Private hiring notes (never shown to candidate)
                </label>
                <textarea
                  id="app-notes"
                  rows={3}
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  placeholder="Strong distributed systems background, schedule technical screen..."
                  className="w-full rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveStage}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ED760] px-4 py-2 text-xs font-bold text-[#06130d] hover:bg-[#22e568] disabled:opacity-50 cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? 'Saving...' : 'Save Stage & Notes'}
                </button>
              </div>
            </div>

            {active.coverNote && (
              <div>
                <h3 className="text-xs font-semibold text-slate-300 mb-1.5">Cover Note</h3>
                <p className="rounded-lg border border-slate-800 bg-[#091117] p-3.5 text-xs leading-relaxed text-slate-200 whitespace-pre-line">
                  {active.coverNote}
                </p>
              </div>
            )}

            {active.resumeSnapshotText && (
              <div>
                <h3 className="text-xs font-semibold text-slate-300 mb-1.5 flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-emerald-400" />
                  Resume Snapshot
                </h3>
                <pre className="rounded-lg border border-slate-800 bg-[#091117] p-4 text-[11px] font-mono leading-relaxed text-slate-300 whitespace-pre-wrap max-h-72 overflow-y-auto">
                  {active.resumeSnapshotText}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Protected PDF Preview Modal */}
      {pdfOpen && active && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Applicant Resume PDF Preview"
          onClick={() => setPdfOpen(false)}
        >
          <div
            className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-[#0b131b]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
              <span className="font-display text-sm font-semibold text-white">
                {active.applicantName} — Resume PDF
              </span>
              <div className="flex items-center gap-2">
                {pdfUrl && (
                  <a
                    href={pdfUrl}
                    download={`${active.applicantName.replace(/\s+/g, '-').toLowerCase()}-resume.pdf`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setPdfOpen(false)}
                  aria-label="Close PDF preview"
                  className="rounded-lg p-1.5 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-[#081016] p-4">
              {pdfLoading ? (
                <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                  Loading PDF resume...
                </div>
              ) : pdfUrl ? (
                <iframe
                  src={pdfUrl}
                  title="Applicant Resume PDF"
                  className="h-full w-full rounded-lg border border-slate-800 bg-white"
                />
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-slate-400">
                  Resume PDF is not available for this applicant.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
