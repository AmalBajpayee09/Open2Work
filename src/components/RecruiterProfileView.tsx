import { useEffect, useState, type FormEvent } from 'react';
import { Save } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { RecruiterProfile, User } from '../shared/types';

interface RecruiterProfileViewProps {
  onUserUpdated: (user: User) => void;
  onMutated: () => void;
}

const inputCls =
  'w-full rounded-lg border border-slate-700 bg-[#091117] px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none';
const labelCls = 'block text-xs font-medium text-slate-300 mb-1.5';

export function RecruiterProfileView({ onUserUpdated, onMutated }: RecruiterProfileViewProps) {
  const [profile, setProfile] = useState<RecruiterProfile | null>(null);
  const [focusText, setFocusText] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getRecruiterProfile()
      .then((res) => {
        setProfile(res.profile);
        setFocusText(res.profile.hiringFocus.join(', '));
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load company profile.'))
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const res = await api.updateRecruiterProfile({
        companyName: profile.companyName.trim(),
        companyWebsite: profile.companyWebsite.trim(),
        companySize: profile.companySize.trim(),
        industry: profile.industry.trim(),
        headquarters: profile.headquarters.trim(),
        companyDescription: profile.companyDescription.trim(),
        hiringTitle: profile.hiringTitle.trim(),
        hiringFocus: focusText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      setProfile(res.profile);
      onUserUpdated(res.user);
      onMutated();
      setNotice('Company profile updated. All future and existing direct postings reflect these details.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save company profile.');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !profile) {
    return <div className="h-64 rounded-xl border border-slate-800 bg-[#0e1720] animate-pulse" />;
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-white">Company Profile</h1>
        <p className="mt-1 text-sm text-slate-400">
          Keep your employer identity accurate so candidates recognize your direct job postings and invites.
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
            <label htmlFor="rp-name" className={labelCls}>Company name *</label>
            <input
              id="rp-name"
              required
              value={profile.companyName}
              onChange={(e) => setProfile({ ...profile, companyName: e.target.value })}
              placeholder="Acme Labs"
              className={inputCls}
            />
          </div>
          <div>
            <label htmlFor="rp-web" className={labelCls}>Company website</label>
            <input
              id="rp-web"
              type="url"
              value={profile.companyWebsite}
              onChange={(e) => setProfile({ ...profile, companyWebsite: e.target.value })}
              placeholder="https://acmelabs.com"
              className={inputCls}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="rp-ind" className={labelCls}>Industry</label>
            <input
              id="rp-ind"
              value={profile.industry}
              onChange={(e) => setProfile({ ...profile, industry: e.target.value })}
              placeholder="Software / FinTech"
              className={inputCls}
            />
          </div>
          <div>
            <label htmlFor="rp-size" className={labelCls}>Company size</label>
            <input
              id="rp-size"
              value={profile.companySize}
              onChange={(e) => setProfile({ ...profile, companySize: e.target.value })}
              placeholder="51–200"
              className={inputCls}
            />
          </div>
          <div>
            <label htmlFor="rp-hq" className={labelCls}>Headquarters</label>
            <input
              id="rp-hq"
              value={profile.headquarters}
              onChange={(e) => setProfile({ ...profile, headquarters: e.target.value })}
              placeholder="San Francisco / Remote"
              className={inputCls}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="rp-title" className={labelCls}>Your hiring title</label>
            <input
              id="rp-title"
              value={profile.hiringTitle}
              onChange={(e) => setProfile({ ...profile, hiringTitle: e.target.value })}
              placeholder="Head of Talent"
              className={inputCls}
            />
          </div>
          <div>
            <label htmlFor="rp-focus" className={labelCls}>Hiring focus (comma-separated)</label>
            <input
              id="rp-focus"
              value={focusText}
              onChange={(e) => setFocusText(e.target.value)}
              placeholder="Backend Engineering, ML/AI, Design"
              className={inputCls}
            />
          </div>
        </div>

        <div>
          <label htmlFor="rp-desc" className={labelCls}>About your company</label>
          <textarea
            id="rp-desc"
            rows={4}
            value={profile.companyDescription}
            onChange={(e) => setProfile({ ...profile, companyDescription: e.target.value })}
            placeholder="Share your mission, product, and engineering culture..."
            className={inputCls}
          />
        </div>

        <div className="flex justify-end border-t border-slate-800 pt-4">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ED760] px-5 py-2 text-xs font-bold text-[#06130d] hover:bg-[#22e568] disabled:opacity-50 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : 'Save Company Profile'}
          </button>
        </div>
      </form>
    </div>
  );
}
