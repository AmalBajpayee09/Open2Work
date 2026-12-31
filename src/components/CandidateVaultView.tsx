import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileText,
  GraduationCap,
  Loader2,
  MapPin,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type { AvailabilityStatus, CandidateDossier, CustomAnswerItem, ScoreType, User } from '../shared/types';

interface CandidateVaultViewProps {
  onUserUpdated: (user: User) => void;
  onMutated: () => void;
}

const inputCls =
  'w-full rounded-lg border border-slate-700 bg-[#0b131b] px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none';
const labelCls = 'block text-xs font-medium text-slate-300 mb-1.5';

export function CandidateVaultView({ onUserUpdated, onMutated }: CandidateVaultViewProps) {
  const [dossier, setDossier] = useState<CandidateDossier | null>(null);
  const [customAnswers, setCustomAnswers] = useState<CustomAnswerItem[]>([]);
  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingVisibility, setSavingVisibility] = useState(false);
  const [importingPdf, setImportingPdf] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);
  const [pdfPreviewName, setPdfPreviewName] = useState<string>('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [newQ, setNewQ] = useState('');
  const [newA, setNewA] = useState('');
  const [addingQa, setAddingQa] = useState(false);

  const loadVault = async () => {
    setLoading(true);
    try {
      const res = await api.getDossier();
      setDossier(res.dossier);
      setCustomAnswers(res.customAnswers);
      setGeminiConfigured(res.geminiConfigured);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to load vault.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadVault();
  }, []);

  useEffect(() => {
    if (!previewOpen) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setPreviewOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewOpen]);

  useEffect(() => {
    return () => {
      if (pdfPreviewUrl) {
        URL.revokeObjectURL(pdfPreviewUrl);
      }
    };
  }, [pdfPreviewUrl]);

  const handleOpenPreview = async () => {
    if (!dossier) return;
    setPreviewOpen(true);
    if (pdfPreviewUrl) {
      return;
    }
    if (dossier.hasMasterResumePdf) {
      setPreviewLoading(true);
      try {
        const blob = await api.fetchMasterResumePdfBlob();
        const url = URL.createObjectURL(blob);
        setPdfPreviewUrl(url);
        setPdfPreviewName(dossier.masterResumePdfName || 'master-resume.pdf');
      } catch (err) {
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Unable to load saved PDF preview.',
        });
      } finally {
        setPreviewLoading(false);
      }
    }
  };

  const updateField = <K extends keyof CandidateDossier>(key: K, value: CandidateDossier[K]) => {
    setDossier((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!dossier) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await api.updateDossier(dossier);
      setDossier(res.dossier);
      setGeminiConfigured(res.geminiConfigured);
      if (res.user) onUserUpdated(res.user);
      onMutated();
      setFeedback({
        type: 'ok',
        text: 'Candidate Vault and auto-apply preferences saved. The agent will use these automatically.',
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save vault.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveVisibility = async () => {
    if (!dossier) return;
    setSavingVisibility(true);
    setFeedback(null);
    try {
      await api.updateSeekerVisibility({
        openToRecruiters: Boolean(dossier.openToRecruiters),
        candidateHeadline: dossier.candidateHeadline ?? '',
        availabilityStatus: dossier.availabilityStatus ?? 'actively_looking',
        shareResumeWithRecruiters: dossier.shareResumeWithRecruiters !== false,
      });
      onMutated();
      setFeedback({
        type: 'ok',
        text: dossier.openToRecruiters
          ? 'Recruiter discovery enabled. Your email, home address, and 10th/12th scores stay hidden until you accept an invite.'
          : 'Recruiter discovery paused. You are hidden from the Talent Pool.',
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Unable to update visibility settings.' });
    } finally {
      setSavingVisibility(false);
    }
  };

  const handleResumeUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (isPdf) {
      if (file.size > 5 * 1024 * 1024) {
        setFeedback({ type: 'err', text: 'PDF exceeds the 5 MB limit. Please upload a smaller resume PDF.' });
        return;
      }
      setImportingPdf(true);
      setFeedback(null);
      try {
        const res = await api.parseResumePdf(file);
        updateField('masterResumeText', res.text);
        setDossier((prev) =>
          prev
            ? {
                ...prev,
                masterResumeText: res.text,
                masterResumePdfName: res.fileName,
                hasMasterResumePdf: true,
              }
            : prev,
        );
        if (pdfPreviewUrl) {
          URL.revokeObjectURL(pdfPreviewUrl);
        }
        setPdfPreviewUrl(URL.createObjectURL(file));
        setPdfPreviewName(res.fileName);
        const pageLabel = res.pageCount === 1 ? '1 page' : `${res.pageCount} pages`;
        setFeedback({
          type: 'ok',
          text: `Imported "${res.fileName}" (${pageLabel}, ${res.characterCount.toLocaleString()} chars)${res.warning ? ` — ${res.warning}` : ''}. Click the eye icon to preview the PDF or Save Vault to persist text.`,
        });
      } catch (err) {
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Unable to extract text from this PDF resume.',
        });
      } finally {
        setImportingPdf(false);
      }
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      if (content) {
        updateField('masterResumeText', content.slice(0, 24000));
        setFeedback({ type: 'ok', text: `Loaded "${file.name}". Click Save Vault to persist.` });
      }
    };
    reader.readAsText(file);
  };

  const handleAddCustomAnswer = async (e: FormEvent) => {
    e.preventDefault();
    if (!newQ.trim() || !newA.trim()) return;
    setAddingQa(true);
    try {
      const res = await api.addCustomAnswer({ questionLabel: newQ.trim(), answerValue: newA.trim() });
      setCustomAnswers(res.customAnswers);
      setNewQ('');
      setNewA('');
    } finally {
      setAddingQa(false);
    }
  };

  const handleDeleteCustomAnswer = async (id: number) => {
    await api.deleteCustomAnswer(id);
    setCustomAnswers((prev) => prev.filter((item) => item.id !== id));
  };

  if (loading || !dossier) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-xl border border-slate-800 bg-[#0e1720] animate-pulse" />
        <div className="h-64 rounded-xl border border-slate-800 bg-[#0e1720] animate-pulse" />
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">Candidate Vault & Resume</h1>
          <p className="mt-1 text-sm text-slate-400">
            Store your contact, address, 10th/12th/degree scores, and master resume once. Your agent auto-fills and
            tailors applications from this vault, and pauses to ask whenever something new is needed.
          </p>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-lg bg-[#1ED760] px-5 py-2.5 text-sm font-bold text-[#06130d] hover:bg-[#22e568] disabled:opacity-50 cursor-pointer shrink-0"
        >
          <Save className="h-4 w-4" />
          {saving ? 'Saving...' : 'Save Vault'}
        </button>
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Agent Automation Control Card */}
      <section className="rounded-xl border border-emerald-500/30 bg-[#0d191e] p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-emerald-500/15 p-2.5 text-emerald-400">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-white">Autonomous Auto-Apply Agent</h2>
              <p className="mt-0.5 text-xs text-slate-400">
                When enabled, newly discovered matching jobs automatically trigger form inspection, resume tailoring,
                and application packet preparation.
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={dossier.autoApplyEnabled}
              onChange={(e) => updateField('autoApplyEnabled', e.target.checked)}
              className="h-4 w-4 accent-[#1ED760]"
            />
            <span className={`text-sm font-semibold ${dossier.autoApplyEnabled ? 'text-emerald-400' : 'text-slate-400'}`}>
              {dossier.autoApplyEnabled ? 'Auto-Apply Enabled' : 'Auto-Apply Paused'}
            </span>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-800/80">
          <div>
            <label className={labelCls}>Minimum match score ({dossier.autoApplyMinScore}%)</label>
            <input
              type="range"
              min={30}
              max={100}
              step={5}
              value={dossier.autoApplyMinScore}
              onChange={(e) => updateField('autoApplyMinScore', Number(e.target.value))}
              className="w-full accent-[#1ED760]"
            />
            <p className="mt-1 text-[11px] text-slate-500">Only auto-trigger on roles scoring at or above this threshold.</p>
          </div>

          <div>
            <label className={labelCls}>Submission workflow mode</label>
            <select
              value={dossier.submitMode}
              onChange={(e) => updateField('submitMode', e.target.value as CandidateDossier['submitMode'])}
              className={inputCls}
            >
              <option value="review_first">Prepare & pause for my review</option>
              <option value="auto_submit">Auto-prepare & finalize immediately</option>
            </select>
          </div>

          <div>
            <label className={labelCls}>Daily auto-application cap</label>
            <input
              type="number"
              min={1}
              max={50}
              value={dossier.dailyApplicationCap}
              onChange={(e) => updateField('dailyApplicationCap', Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
              className={inputCls}
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-6 pt-1 text-xs text-slate-300">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={dossier.autoTailorResume}
              onChange={(e) => updateField('autoTailorResume', e.target.checked)}
              className="h-4 w-4 accent-[#1ED760]"
            />
            Tailor resume to each job description automatically
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={dossier.pauseForMissingInfo}
              onChange={(e) => updateField('pauseForMissingInfo', e.target.checked)}
              className="h-4 w-4 accent-[#1ED760]"
            />
            Pause and ask me when required fields are missing
          </label>
          <span className="inline-flex items-center gap-1.5 text-slate-400">
            <Sparkles className={`h-3.5 w-3.5 ${geminiConfigured ? 'text-emerald-400' : 'text-amber-400'}`} />
            {geminiConfigured
              ? 'Gemini AI tailoring active'
              : 'Rule-based tailoring active (add GEMINI_API_KEY in Secrets for AI tailoring)'}
          </span>
        </div>
      </section>

      {/* Recruiter Visibility (Opt-In) */}
      <section className="rounded-xl border border-blue-500/30 bg-[#0d1620] p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-blue-500/15 p-2.5 text-blue-400">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-white">Recruiter Visibility (Opt-In)</h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Let verified recruiters discover your skills, headline, and experience in the Talent Pool. Your home
                address, 10th/12th scores, and email stay hidden until you accept an invite.
              </p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={Boolean(dossier.openToRecruiters)}
              onChange={(e) => updateField('openToRecruiters', e.target.checked)}
              className="h-4 w-4 accent-[#1ED760]"
            />
            <span className={`text-sm font-semibold ${dossier.openToRecruiters ? 'text-emerald-400' : 'text-slate-400'}`}>
              {dossier.openToRecruiters ? 'Open to Recruiter Discovery' : 'Hidden from Recruiters'}
            </span>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-800/80">
          <div className="md:col-span-2">
            <label className={labelCls}>Candidate Headline</label>
            <input
              type="text"
              value={dossier.candidateHeadline ?? ''}
              onChange={(e) => updateField('candidateHeadline', e.target.value)}
              placeholder="e.g. Backend Engineer · TypeScript, Go, PostgreSQL"
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Availability Status</label>
            <select
              value={dossier.availabilityStatus ?? 'actively_looking'}
              onChange={(e) => updateField('availabilityStatus', e.target.value as AvailabilityStatus)}
              className={inputCls}
            >
              <option value="actively_looking">Actively looking</option>
              <option value="open_to_offers">Open to offers</option>
              <option value="not_looking">Not looking</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={dossier.shareResumeWithRecruiters !== false}
              onChange={(e) => updateField('shareResumeWithRecruiters', e.target.checked)}
              className="h-4 w-4 accent-[#1ED760]"
            />
            Include a short resume summary snippet in my Talent Pool card
          </label>
          <button
            type="button"
            disabled={savingVisibility}
            onClick={handleSaveVisibility}
            className="rounded-lg border border-blue-500/50 bg-blue-500/15 px-4 py-1.5 text-xs font-semibold text-blue-200 hover:bg-blue-500/25 disabled:opacity-50 cursor-pointer"
          >
            {savingVisibility ? 'Saving...' : 'Save Visibility'}
          </button>
        </div>
      </section>

      {/* Contact & Profiles */}
      <section className="rounded-xl border border-slate-800/90 bg-[#0e1720] p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <UserCheck className="h-4 w-4 text-emerald-400" />
          <h2 className="font-display text-base font-semibold text-white">Contact & Profile Links</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className={labelCls}>Full Name</label>
            <input
              type="text"
              value={dossier.fullName}
              onChange={(e) => updateField('fullName', e.target.value)}
              placeholder="Your legal full name"
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Email (Account)</label>
            <input type="email" value={dossier.email} disabled className={`${inputCls} opacity-70`} />
          </div>
          <div>
            <label className={labelCls}>Phone Number</label>
            <input
              type="tel"
              value={dossier.phone}
              onChange={(e) => updateField('phone', e.target.value)}
              placeholder="+91 98765 43210 / +1 555..."
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>LinkedIn URL</label>
            <input
              type="url"
              value={dossier.linkedinUrl}
              onChange={(e) => updateField('linkedinUrl', e.target.value)}
              placeholder="https://linkedin.com/in/..."
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>GitHub URL</label>
            <input
              type="url"
              value={dossier.githubUrl}
              onChange={(e) => updateField('githubUrl', e.target.value)}
              placeholder="https://github.com/..."
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Portfolio / Website</label>
            <input
              type="url"
              value={dossier.portfolioUrl}
              onChange={(e) => updateField('portfolioUrl', e.target.value)}
              placeholder="https://your-site.dev"
              className={inputCls}
            />
          </div>
        </div>
      </section>

      {/* Address & Work Authorization */}
      <section className="rounded-xl border border-slate-800/90 bg-[#0e1720] p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <MapPin className="h-4 w-4 text-blue-400" />
          <h2 className="font-display text-base font-semibold text-white">Address, Relocation & Eligibility</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <label className={labelCls}>Street Address</label>
            <input
              type="text"
              value={dossier.addressLine1}
              onChange={(e) => updateField('addressLine1', e.target.value)}
              placeholder="Flat / Building, Street, Locality"
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Current Location Label</label>
            <input
              type="text"
              value={dossier.currentLocation}
              onChange={(e) => updateField('currentLocation', e.target.value)}
              placeholder="Bengaluru, India"
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>City</label>
            <input
              type="text"
              value={dossier.addressCity}
              onChange={(e) => updateField('addressCity', e.target.value)}
              placeholder="City"
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>State / Province</label>
            <input
              type="text"
              value={dossier.addressState}
              onChange={(e) => updateField('addressState', e.target.value)}
              placeholder="State"
              className={inputCls}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Postal / PIN</label>
              <input
                type="text"
                value={dossier.addressPostalCode}
                onChange={(e) => updateField('addressPostalCode', e.target.value)}
                placeholder="560001"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Country</label>
              <input
                type="text"
                value={dossier.addressCountry}
                onChange={(e) => updateField('addressCountry', e.target.value)}
                placeholder="India"
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <label className={labelCls}>Years of Experience</label>
            <input
              type="text"
              value={dossier.yearsOfExperience}
              onChange={(e) => updateField('yearsOfExperience', e.target.value)}
              placeholder="e.g. 2 years / Fresher"
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Notice Period / Start Date</label>
            <input
              type="text"
              value={dossier.noticePeriod}
              onChange={(e) => updateField('noticePeriod', e.target.value)}
              placeholder="e.g. Immediate / 30 days"
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Expected Compensation / Salary</label>
            <input
              type="text"
              value={dossier.expectedSalary}
              onChange={(e) => updateField('expectedSalary', e.target.value)}
              placeholder="e.g. 18 LPA / $120,000"
              className={inputCls}
            />
          </div>

          <div>
            <label className={labelCls}>Legally authorized to work?</label>
            <select
              value={dossier.workAuthorized === null ? '' : dossier.workAuthorized ? 'yes' : 'no'}
              onChange={(e) =>
                updateField('workAuthorized', e.target.value === '' ? null : e.target.value === 'yes')
              }
              className={inputCls}
            >
              <option value="">Not specified (ask me)</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Requires visa sponsorship?</label>
            <select
              value={dossier.requiresSponsorship === null ? '' : dossier.requiresSponsorship ? 'yes' : 'no'}
              onChange={(e) =>
                updateField('requiresSponsorship', e.target.value === '' ? null : e.target.value === 'yes')
              }
              className={inputCls}
            >
              <option value="">Not specified (ask me)</option>
              <option value="no">No</option>
              <option value="yes">Yes</option>
            </select>
          </div>
          <div>
            <label className={labelCls}>Willing to relocate?</label>
            <select
              value={dossier.willingToRelocate === null ? '' : dossier.willingToRelocate ? 'yes' : 'no'}
              onChange={(e) =>
                updateField('willingToRelocate', e.target.value === '' ? null : e.target.value === 'yes')
              }
              className={inputCls}
            >
              <option value="">Not specified (ask me)</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
          </div>
        </div>
      </section>

      {/* Academics: 10th, 12th, Degree */}
      <section className="rounded-xl border border-slate-800/90 bg-[#0e1720] p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <GraduationCap className="h-4 w-4 text-violet-400" />
          <h2 className="font-display text-base font-semibold text-white">Academic Records (10th, 12th & Degree)</h2>
        </div>

        {/* 10th */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pb-4 border-b border-slate-800/70">
          <div className="md:col-span-2">
            <label className={labelCls}>10th Standard — School / Board</label>
            <input
              type="text"
              value={dossier.tenthSchool}
              onChange={(e) => updateField('tenthSchool', e.target.value)}
              placeholder="e.g. Delhi Public School (CBSE)"
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Passing Year</label>
            <input
              type="text"
              value={dossier.tenthYear}
              onChange={(e) => updateField('tenthYear', e.target.value)}
              placeholder="2018"
              className={inputCls}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelCls}>Scale</label>
              <select
                value={dossier.tenthScoreType}
                onChange={(e) => updateField('tenthScoreType', e.target.value as ScoreType)}
                className={inputCls}
              >
                <option value="">Type</option>
                <option value="percentage">%</option>
                <option value="cgpa">CGPA</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>10th Score</label>
              <input
                type="text"
                value={dossier.tenthScore}
                onChange={(e) => updateField('tenthScore', e.target.value)}
                placeholder="94.2"
                className={inputCls}
              />
            </div>
          </div>
        </div>

        {/* 12th */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pb-4 border-b border-slate-800/70">
          <div className="md:col-span-2">
            <label className={labelCls}>12th Standard — School / Board</label>
            <input
              type="text"
              value={dossier.twelfthSchool}
              onChange={(e) => updateField('twelfthSchool', e.target.value)}
              placeholder="e.g. Kendriya Vidyalaya (CBSE)"
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Passing Year</label>
            <input
              type="text"
              value={dossier.twelfthYear}
              onChange={(e) => updateField('twelfthYear', e.target.value)}
              placeholder="2020"
              className={inputCls}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={labelCls}>Scale</label>
              <select
                value={dossier.twelfthScoreType}
                onChange={(e) => updateField('twelfthScoreType', e.target.value as ScoreType)}
                className={inputCls}
              >
                <option value="">Type</option>
                <option value="percentage">%</option>
                <option value="cgpa">CGPA</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>12th Score</label>
              <input
                type="text"
                value={dossier.twelfthScore}
                onChange={(e) => updateField('twelfthScore', e.target.value)}
                placeholder="91.5"
                className={inputCls}
              />
            </div>
          </div>
        </div>

        {/* Degree */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label className={labelCls}>Degree</label>
            <input
              type="text"
              value={dossier.degreeName}
              onChange={(e) => updateField('degreeName', e.target.value)}
              placeholder="B.Tech / B.S. / M.S."
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Major / Specialization</label>
            <input
              type="text"
              value={dossier.degreeMajor}
              onChange={(e) => updateField('degreeMajor', e.target.value)}
              placeholder="Computer Science"
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Institution / University</label>
            <input
              type="text"
              value={dossier.degreeInstitution}
              onChange={(e) => updateField('degreeInstitution', e.target.value)}
              placeholder="University name"
              className={inputCls}
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className={labelCls}>Year</label>
              <input
                type="text"
                value={dossier.degreeYear}
                onChange={(e) => updateField('degreeYear', e.target.value)}
                placeholder="2024"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Scale</label>
              <select
                value={dossier.degreeScoreType}
                onChange={(e) => updateField('degreeScoreType', e.target.value as ScoreType)}
                className={inputCls}
              >
                <option value="">Type</option>
                <option value="cgpa">CGPA</option>
                <option value="percentage">%</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Score</label>
              <input
                type="text"
                value={dossier.degreeScore}
                onChange={(e) => updateField('degreeScore', e.target.value)}
                placeholder="8.8"
                className={inputCls}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Master Resume */}
      <section className="rounded-xl border border-slate-800/90 bg-[#0e1720] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FileText className="h-4 w-4 text-emerald-400" />
            <div>
              <h2 className="font-display text-base font-semibold text-white">Master Resume</h2>
              <p className="text-xs text-slate-400">
                Paste your resume or import a <span className="text-slate-200 font-medium">.pdf</span>, .txt, or .md file (max 5 MB). Your agent tailors a dedicated copy per job without inventing experience.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {(dossier.hasMasterResumePdf || pdfPreviewUrl || dossier.masterResumeText.trim().length > 0) && (
              <button
                type="button"
                onClick={handleOpenPreview}
                title={dossier.hasMasterResumePdf || pdfPreviewUrl ? 'Preview uploaded PDF' : 'Preview resume text'}
                aria-label={dossier.hasMasterResumePdf || pdfPreviewUrl ? 'Preview uploaded PDF' : 'Preview resume text'}
                className="inline-flex items-center justify-center rounded-lg border border-slate-700 bg-[#0b131b] p-2 text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300 hover:bg-slate-800/80 transition-colors cursor-pointer"
              >
                <Eye className="h-4 w-4" />
              </button>
            )}
            <label
              className={`inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 cursor-pointer ${
                importingPdf ? 'opacity-60 pointer-events-none' : ''
              }`}
            >
              {importingPdf ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              {importingPdf ? 'Extracting PDF...' : 'Import PDF / .txt / .md'}
              <input
                type="file"
                accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
                onChange={handleResumeUpload}
                disabled={importingPdf}
                className="hidden"
              />
            </label>
          </div>
        </div>

        <textarea
          value={dossier.masterResumeText}
          onChange={(e) => updateField('masterResumeText', e.target.value)}
          rows={11}
          placeholder={`SUMMARY\nBackend Engineer experienced in Python, TypeScript, Node.js, PostgreSQL, Docker, and AWS...\n\nEXPERIENCE\nSoftware Engineer — Example Corp (2023–Present)\n- Designed REST APIs serving 120k req/min...\n\nPROJECTS\n- Distributed job queue using Redis & Go...`}
          className={`${inputCls} font-mono text-xs leading-relaxed`}
        />
        <p className="text-right font-mono text-[11px] text-slate-500 tabular-nums">
          {dossier.masterResumeText.length.toLocaleString()} / 25,000 characters
        </p>
      </section>

      {/* Saved Q&A Memory Bank (separate mini-section outside main save or works independently) */}
      <section className="rounded-xl border border-slate-800/90 bg-[#0e1720] p-6 space-y-4">
        <div>
          <h2 className="font-display text-base font-semibold text-white">Learned Q&A Memory Bank</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Whenever the agent asks you an application question and you choose to remember it, it appears here for
            instant auto-fill on future applications.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-5">
            <label className={labelCls}>Question / Field Label</label>
            <input
              type="text"
              value={newQ}
              onChange={(e) => setNewQ(e.target.value)}
              placeholder="e.g. Are you willing to work in-office 3 days/week?"
              className={inputCls}
            />
          </div>
          <div className="md:col-span-5">
            <label className={labelCls}>Reusable Answer</label>
            <input
              type="text"
              value={newA}
              onChange={(e) => setNewA(e.target.value)}
              placeholder="e.g. Yes, happy to work hybrid."
              className={inputCls}
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="button"
              onClick={handleAddCustomAnswer}
              disabled={addingQa || !newQ.trim() || !newA.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-100 hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Answer
            </button>
          </div>
        </div>

        {customAnswers.length === 0 ? (
          <p className="py-4 text-xs text-slate-500">
            No custom answers saved yet. They will populate automatically as you answer agent prompts.
          </p>
        ) : (
          <div className="divide-y divide-slate-800/80 border-t border-slate-800/80">
            {customAnswers.map((item) => (
              <div key={item.id} className="py-3 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-200">{item.questionLabel}</p>
                  <p className="mt-0.5 text-xs text-emerald-300 break-words">{item.answerValue}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteCustomAnswer(item.id)}
                  aria-label={`Delete saved answer for ${item.questionLabel}`}
                  className="rounded-lg p-1.5 text-slate-500 hover:text-rose-400 hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* PDF / Resume Preview Modal */}
      {previewOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Master Resume Preview"
          onClick={() => setPreviewOpen(false)}
        >
          <div
            className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-[#0b131b] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <FileText className="h-4 w-4 text-emerald-400 shrink-0" />
                <span className="truncate font-display text-sm font-semibold text-white">
                  {pdfPreviewName || dossier.masterResumePdfName || 'Master Resume Preview'}
                </span>
                {(pdfPreviewUrl || dossier.hasMasterResumePdf) && (
                  <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300 shrink-0">
                    PDF Document
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {pdfPreviewUrl && (
                  <>
                    <a
                      href={pdfPreviewUrl}
                      download={pdfPreviewName || dossier.masterResumePdfName || 'master-resume.pdf'}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </a>
                    <a
                      href={pdfPreviewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open
                    </a>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  aria-label="Close preview"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto bg-[#081016] p-4">
              {previewLoading ? (
                <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                  Loading PDF document...
                </div>
              ) : pdfPreviewUrl ? (
                <iframe
                  src={pdfPreviewUrl}
                  title="Master Resume PDF Preview"
                  className="h-full w-full rounded-lg border border-slate-800 bg-white"
                />
              ) : (
                <div className="mx-auto max-w-3xl rounded-xl border border-slate-800 bg-[#0e1720] p-8">
                  <p className="mb-4 text-xs text-slate-400">
                    Showing extracted resume text (upload a PDF to view the original formatted PDF document).
                  </p>
                  <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-slate-200">
                    {dossier.masterResumeText}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
