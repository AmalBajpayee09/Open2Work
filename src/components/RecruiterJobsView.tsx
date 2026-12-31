import { useEffect, useState, type FormEvent } from 'react';
import { Edit3, Plus, Power, Trash2, Users, X } from 'lucide-react';
import { api, ApiError, formatEnumLabel, formatRelativeTime } from '../lib/api';
import type {
  EmploymentType,
  ExperienceLevel,
  RecruiterJobRecord,
  WorkplaceType,
} from '../shared/types';

interface RecruiterJobsViewProps {
  autoOpenNew?: boolean;
  onConsumedAutoOpen?: () => void;
  onViewApplicants: (jobId: number) => void;
  onMutated: () => void;
  refreshTick: number;
}

interface JobFormState {
  title: string;
  location: string;
  department: string;
  employmentType: EmploymentType;
  workplaceType: WorkplaceType;
  experienceLevel: ExperienceLevel;
  description: string;
  requirements: string;
  salaryMin: string;
  salaryMax: string;
  currency: string;
  applicationUrl: string;
  skillsText: string;
}

const EMPTY_FORM: JobFormState = {
  title: '',
  location: 'Remote',
  department: 'Engineering',
  employmentType: 'full_time',
  workplaceType: 'remote',
  experienceLevel: 'mid',
  description: '',
  requirements: '',
  salaryMin: '',
  salaryMax: '',
  currency: 'USD',
  applicationUrl: '',
  skillsText: '',
};

const inputCls =
  'w-full rounded-lg border border-slate-700 bg-[#091117] px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none';
const labelCls = 'block text-xs font-medium text-slate-300 mb-1';

export function RecruiterJobsView({
  autoOpenNew,
  onConsumedAutoOpen,
  onViewApplicants,
  onMutated,
  refreshTick,
}: RecruiterJobsViewProps) {
  const [jobs, setJobs] = useState<RecruiterJobRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<RecruiterJobRecord | null>(null);
  const [form, setForm] = useState<JobFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const loadJobs = async () => {
    setLoading(true);
    try {
      const res = await api.getRecruiterJobs();
      setJobs(res.jobs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load job postings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadJobs();
  }, [refreshTick]);

  useEffect(() => {
    if (autoOpenNew) {
      setEditingJob(null);
      setForm(EMPTY_FORM);
      setModalOpen(true);
      onConsumedAutoOpen?.();
    }
  }, [autoOpenNew, onConsumedAutoOpen]);

  const openCreate = () => {
    setEditingJob(null);
    setForm(EMPTY_FORM);
    setError(null);
    setModalOpen(true);
  };

  const openEdit = (job: RecruiterJobRecord) => {
    setEditingJob(job);
    setForm({
      title: job.title,
      location: job.location,
      department: job.department,
      employmentType: job.employmentType,
      workplaceType: job.workplaceType,
      experienceLevel: job.experienceLevel,
      description: job.description,
      requirements: job.requirements,
      salaryMin: job.salaryMin !== null ? String(job.salaryMin) : '',
      salaryMax: job.salaryMax !== null ? String(job.salaryMax) : '',
      currency: job.currency || 'USD',
      applicationUrl: job.applicationUrl.includes('/direct-job/') ? '' : job.applicationUrl,
      skillsText: job.skills.join(', '),
    });
    setError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    const payload = {
      title: form.title.trim(),
      location: form.location.trim(),
      department: form.department.trim(),
      employmentType: form.employmentType,
      workplaceType: form.workplaceType,
      experienceLevel: form.experienceLevel,
      description: form.description.trim(),
      requirements: form.requirements.trim(),
      salaryMin: form.salaryMin.trim() ? Number(form.salaryMin) : null,
      salaryMax: form.salaryMax.trim() ? Number(form.salaryMax) : null,
      currency: form.currency.trim() || null,
      applicationUrl: form.applicationUrl.trim() || undefined,
      skills: form.skillsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    };
    try {
      if (editingJob) {
        await api.updateRecruiterJob(editingJob.id, payload);
        setNotice(`Updated "${payload.title}".`);
      } else {
        await api.createRecruiterJob(payload);
        setNotice(`Published "${payload.title}" to Discover Jobs.`);
      }
      setModalOpen(false);
      await loadJobs();
      onMutated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save job posting.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (job: RecruiterJobRecord) => {
    const nextStatus = job.status === 'closed' ? 'active' : 'closed';
    try {
      await api.toggleRecruiterJobStatus(job.id, nextStatus);
      setNotice(nextStatus === 'closed' ? `Closed "${job.title}".` : `Reopened "${job.title}".`);
      await loadJobs();
      onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update role status.');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await api.deleteRecruiterJob(id);
      setConfirmDeleteId(null);
      setNotice('Job posting deleted.');
      await loadJobs();
      onMutated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete job posting.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">Job Postings</h1>
          <p className="mt-1 text-sm text-slate-400">
            Roles published here appear immediately in Discover Jobs with a Direct Employer label.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ED760] px-4 py-2 text-xs font-bold text-[#06130d] hover:bg-[#22e568] cursor-pointer whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          Post a Role
        </button>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          {notice}
        </div>
      )}
      {error && !modalOpen && (
        <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-24 rounded-xl border border-slate-800 bg-[#0e1720] animate-pulse" />
          ))}
        </div>
      ) : jobs.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-[#0e1720] p-10 text-center">
          <p className="text-base font-semibold text-white">No direct job postings yet</p>
          <p className="mt-1 text-sm text-slate-400">
            Create your first opening to start receiving matched applications from candidates.
          </p>
          <button
            type="button"
            onClick={openCreate}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#1ED760] px-4 py-2 text-xs font-bold text-[#06130d] hover:bg-[#22e568] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Post Your First Role
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {jobs.map((job) => (
            <article key={job.id} className="rounded-xl border border-slate-800/90 bg-[#0e1720] p-5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="font-display text-base font-semibold text-white">{job.title}</h2>
                    <span
                      className={`font-mono text-xs font-medium ${
                        job.status === 'closed' ? 'text-rose-400' : 'text-emerald-400'
                      }`}
                    >
                      {job.status === 'closed' ? 'Closed' : 'Open'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">
                    {job.companyName} · {job.location}
                    {job.workplaceType !== 'unspecified' &&
                    !job.location.toLowerCase().includes(job.workplaceType.toLowerCase())
                      ? ` · ${formatEnumLabel(job.workplaceType)}`
                      : ''}{' '}
                    · {formatEnumLabel(job.employmentType)} · {formatEnumLabel(job.experienceLevel)}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono text-slate-500 tabular-nums">
                    <span>Posted {formatRelativeTime(job.postedAt || job.createdAt)}</span>
                    {job.salaryMin && job.salaryMax && (
                      <span className="text-slate-300">
                        {job.currency || 'USD'} {job.salaryMin.toLocaleString()}–{job.salaryMax.toLocaleString()}
                      </span>
                    )}
                    {job.skills.length > 0 && (
                      <span className="text-slate-400 truncate max-w-md">
                        {job.skills.slice(0, 6).join(' · ')}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onViewApplicants(job.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 cursor-pointer whitespace-nowrap"
                  >
                    <Users className="h-3.5 w-3.5" />
                    <span className="tabular-nums">{job.applicantCount}</span>{' '}
                    {job.applicantCount === 1 ? 'Applicant' : 'Applicants'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(job)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleStatus(job)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
                  >
                    <Power className="h-3.5 w-3.5" />
                    {job.status === 'closed' ? 'Reopen' : 'Close'}
                  </button>
                  {confirmDeleteId === job.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleDelete(job.id)}
                        className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(job.id)}
                      aria-label={`Delete ${job.title}`}
                      className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:text-rose-400 hover:border-rose-500/40 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={editingJob ? 'Edit job posting' : 'Create job posting'}
        >
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-700 bg-[#0c141c] p-6 sm:p-7">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-5">
              <h2 className="font-display text-lg font-bold text-white">
                {editingJob ? 'Edit Job Posting' : 'Publish a New Role'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {error && (
              <div role="alert" className="mb-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="rj-title" className={labelCls}>Job title *</label>
                  <input
                    id="rj-title"
                    required
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    placeholder="Senior Backend Engineer"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="rj-dept" className={labelCls}>Department</label>
                  <input
                    id="rj-dept"
                    value={form.department}
                    onChange={(e) => setForm({ ...form, department: e.target.value })}
                    placeholder="Platform Engineering"
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label htmlFor="rj-loc" className={labelCls}>Location *</label>
                  <input
                    id="rj-loc"
                    required
                    value={form.location}
                    onChange={(e) => setForm({ ...form, location: e.target.value })}
                    placeholder="Remote / Bengaluru / New York"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="rj-wp" className={labelCls}>Workplace</label>
                  <select
                    id="rj-wp"
                    value={form.workplaceType}
                    onChange={(e) => setForm({ ...form, workplaceType: e.target.value as WorkplaceType })}
                    className={inputCls}
                  >
                    <option value="remote">Remote</option>
                    <option value="hybrid">Hybrid</option>
                    <option value="onsite">Onsite</option>
                    <option value="unspecified">Unspecified</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="rj-emp" className={labelCls}>Employment</label>
                  <select
                    id="rj-emp"
                    value={form.employmentType}
                    onChange={(e) => setForm({ ...form, employmentType: e.target.value as EmploymentType })}
                    className={inputCls}
                  >
                    <option value="full_time">Full-time</option>
                    <option value="internship">Internship</option>
                    <option value="contract">Contract</option>
                    <option value="part_time">Part-time</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label htmlFor="rj-exp" className={labelCls}>Experience</label>
                  <select
                    id="rj-exp"
                    value={form.experienceLevel}
                    onChange={(e) => setForm({ ...form, experienceLevel: e.target.value as ExperienceLevel })}
                    className={inputCls}
                  >
                    <option value="intern">Intern</option>
                    <option value="entry">Entry Level</option>
                    <option value="mid">Mid Level</option>
                    <option value="senior">Senior</option>
                    <option value="staff">Staff / Principal</option>
                    <option value="lead">Lead / Manager</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="rj-salmin" className={labelCls}>Min Salary</label>
                  <input
                    id="rj-salmin"
                    type="number"
                    min={0}
                    value={form.salaryMin}
                    onChange={(e) => setForm({ ...form, salaryMin: e.target.value })}
                    placeholder="120000"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="rj-salmax" className={labelCls}>Max Salary</label>
                  <input
                    id="rj-salmax"
                    type="number"
                    min={0}
                    value={form.salaryMax}
                    onChange={(e) => setForm({ ...form, salaryMax: e.target.value })}
                    placeholder="160000"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="rj-curr" className={labelCls}>Currency</label>
                  <input
                    id="rj-curr"
                    value={form.currency}
                    onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })}
                    placeholder="USD"
                    maxLength={8}
                    className={inputCls}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="rj-skills" className={labelCls}>Required skills (comma-separated)</label>
                <input
                  id="rj-skills"
                  value={form.skillsText}
                  onChange={(e) => setForm({ ...form, skillsText: e.target.value })}
                  placeholder="TypeScript, Node.js, PostgreSQL, AWS"
                  className={inputCls}
                />
              </div>

              <div>
                <label htmlFor="rj-desc" className={labelCls}>Role description *</label>
                <textarea
                  id="rj-desc"
                  required
                  rows={5}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Describe the team, responsibilities, and impact..."
                  className={inputCls}
                />
              </div>

              <div>
                <label htmlFor="rj-req" className={labelCls}>Requirements / qualifications</label>
                <textarea
                  id="rj-req"
                  rows={3}
                  value={form.requirements}
                  onChange={(e) => setForm({ ...form, requirements: e.target.value })}
                  placeholder="3+ years experience building distributed APIs..."
                  className={inputCls}
                />
              </div>

              <div>
                <label htmlFor="rj-url" className={labelCls}>External career URL (optional — candidates can still apply in-app)</label>
                <input
                  id="rj-url"
                  type="url"
                  value={form.applicationUrl}
                  onChange={(e) => setForm({ ...form, applicationUrl: e.target.value })}
                  placeholder="https://company.com/careers/role"
                  className={inputCls}
                />
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-800 pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-[#1ED760] px-5 py-2 text-xs font-bold text-[#06130d] hover:bg-[#22e568] disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Saving...' : editingJob ? 'Save Changes' : 'Publish Role'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
