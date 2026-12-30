import { useEffect, useState } from 'react';
import { ArrowUpRight, Copy, RefreshCw } from 'lucide-react';
import { api } from '../lib/api';
import type { Brief, HiringData, Opening, Submission } from '../shared/hiring';

const box = 'rounded-2xl border border-slate-700/70 bg-[#0e1720] p-5 space-y-4 min-w-0 break-words';
const field =
  'mt-1 block w-full rounded-lg border border-slate-700 bg-[#081016] px-3 py-2.5 text-sm text-white focus:border-emerald-400';
const primary =
  'rounded-lg bg-emerald-400 px-4 py-2.5 text-sm font-semibold text-emerald-950 hover:bg-emerald-300 disabled:opacity-50 cursor-pointer';
const secondary =
  'rounded-lg border border-slate-600 px-3 py-2 text-sm text-slate-200 hover:bg-slate-800 cursor-pointer';
const small = 'text-xs leading-relaxed text-slate-400';
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Could not complete the request.');
const urlFor = (code: string) => location.origin + '/?role=' + code;
type Run = (task: () => Promise<unknown>, success: string) => void;
const statusLabels = {
  submitted: 'Submitted',
  shortlisted: 'Shortlisted',
  invited: 'Interview invitation',
  declined: 'Not selected',
  accepted: 'Interview accepted',
  passed: 'Invitation declined',
};

function Summary({ role }: { role: Opening }) {
  return (
    <div className="space-y-3">
      <p className="text-xs font-semibold uppercase tracking-widest text-emerald-300">
        {role.company} · {role.open ? 'Open' : 'Closed'}
      </p>
      <h2 className="text-2xl font-semibold text-white">{role.title}</h2>
      <p className="text-sm text-slate-300">
        {role.location} · {role.pay}
      </p>
      <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-300">{role.description}</p>
      <div className="flex flex-wrap gap-2">
        {role.skills.map((skill) => (
          <span key={skill} className="rounded-md bg-sky-400/10 px-2 py-1 text-xs text-sky-200">
            {skill}
          </span>
        ))}
      </div>
      <p className={small}>
        Posted by a member. Confirm the employer’s identity before sharing work. Never send payment or private
        credentials.
      </p>
    </div>
  );
}

export function RolePreview({ code, onStart }: { code: string; onStart: () => void }) {
  const [role, setRole] = useState<Opening>();
  const [error, setError] = useState('');
  useEffect(() => {
    api
      .opening(code)
      .then(setRole)
      .catch((e) => setError(errorText(e)));
  }, [code]);
  return (
    <main className="min-h-screen bg-[#081016] px-5 py-12 text-slate-200">
      <div className="mx-auto max-w-2xl space-y-6">
        <a href="/" className="font-semibold text-emerald-300">
          Open2Work · Hiring Room
        </a>
        <div className={box}>
          {role ? (
            <>
              <Summary role={role} />
              {role.open && (
                <button className={primary} onClick={onStart}>
                  Sign in to apply
                </button>
              )}
            </>
          ) : (
            error || 'Loading role…'
          )}
        </div>
      </div>
    </main>
  );
}

function Publish({ publish }: { publish: (data: Brief) => void }) {
  return (
    <form
      className={box}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const value = (name: string) => String(data.get(name)).trim();
        publish({
          title: value('title'),
          company: value('company'),
          location: value('location'),
          pay: value('pay'),
          skills: value('skills')
            .split(',')
            .map((s) => s.trim()),
          description: value('description'),
        });
      }}
    >
      <h2 className="text-lg font-semibold text-white">Create a role link</h2>
      <p className={small}>Anyone with the link can read this brief. Only you can review the submissions.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {(
          [
            ['title', 'Role title', 'Backend Engineer'],
            ['company', 'Company', 'Company name'],
            ['location', 'Work location', 'Remote · UK only'],
            ['pay', 'Compensation', '£55k–65k / year'],
            ['skills', 'Skills to demonstrate (1–5, comma separated)', 'Python, SQL, Testing'],
          ] as const
        ).map(([name, label, example]) => (
          <label key={name} className="text-sm text-slate-300">
            {label}
            <input
              className={field}
              name={name}
              required
              maxLength={name === 'skills' ? 304 : name === 'location' ? 140 : 100}
              placeholder={example}
            />
          </label>
        ))}
      </div>
      <label className="block text-sm text-slate-300">
        Role brief
        <textarea
          className={field}
          rows={4}
          required
          name="description"
          maxLength={4000}
          placeholder="What will they build? Include eligibility and a useful example of work to share."
        />
      </label>
      <button className={primary}>Create share link</button>
    </form>
  );
}

function Apply({ role, name, run }: { role: Opening; name: string; run: Run }) {
  return (
    <form
      className={box}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const samples = role.skills
          .map((skill, i) => ({
            skill,
            contribution: String(data.get('work' + i)).trim(),
            url: String(data.get('link' + i)).trim(),
          }))
          .filter((s) => s.contribution || s.url);
        run(() => api.submitWork(role.code, samples), 'Application sent. Track the decision in My applications.');
      }}
    >
      <Summary role={role} />
      {role.open && (
        <>
          <h3 className="font-semibold text-white">Show your work</h3>
          <p className={small}>
            Describe your contribution for at least one skill. Add a public project, demo or pull request if
            available. Leave other skills blank.
          </p>
          {role.skills.map((skill, i) => (
            <div key={skill}>
              <label className="text-sm font-semibold text-slate-200">
                {skill}
                <textarea
                  className={field}
                  name={'work' + i}
                  maxLength={1200}
                  placeholder="What did you build or improve? How did you check the result?"
                />
              </label>
              <input
                type="url"
                className={field}
                aria-label={skill + ' evidence link'}
                name={'link' + i}
                maxLength={600}
                placeholder="https://… (optional)"
              />
            </div>
          ))}
          <label className="flex gap-2 text-sm text-slate-300">
            <input type="checkbox" required />I agree to share my display name ({name}) and these samples with the
            poster. My email and Vault stay private.
          </label>
          <button className={primary}>Send application</button>
        </>
      )}
    </form>
  );
}

function Entry({ entry, role, employer, run }: { entry: Submission; role: Opening; employer: boolean; run: Run }) {
  const [note, setNote] = useState('');
  function decide(status: string) {
    run(() => api.reviewWork(entry.id, status, note), 'Status updated.');
  }
  return (
    <article className={box}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-white">{employer ? entry.name : role.title + ' · ' + role.company}</h3>
        <span className="rounded-full bg-emerald-400/10 px-3 py-1 text-xs text-emerald-300">
          {statusLabels[entry.status]}
        </span>
      </div>
      <p className={small}>
        {new Date(entry.updated).toLocaleString()} · {entry.samples.length} of {role.skills.length} skills
        documented · Self-reported
      </p>
      {role.skills.map((skill) => {
        const sample = entry.samples.find((s) => s.skill === skill);
        return (
          <div key={skill} className="border-l-2 border-slate-700 pl-3 text-sm">
            <strong className="text-sky-200">{skill}</strong>
            <p className="whitespace-pre-wrap text-slate-300">{sample?.contribution || 'No sample supplied'}</p>
            {sample?.url && (
              <a
                className="text-xs text-emerald-300 underline"
                href={sample.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {sample.url}
                <ArrowUpRight className="inline h-3 w-3" />
              </a>
            )}
          </div>
        );
      })}
      {entry.note && (
        <p className="rounded-lg bg-slate-950/50 p-3 text-sm text-slate-200 whitespace-pre-wrap">
          Employer message · {entry.note}
        </p>
      )}
      {employer && ['submitted', 'shortlisted'].includes(entry.status) && (
        <>
          <label className="block text-sm text-slate-300">
            Message to candidate
            <textarea
              className={field}
              maxLength={1200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="To invite, include date, time zone and how to join."
            />
          </label>
          <div className="flex flex-wrap gap-2">
            {entry.status === 'submitted' && (
              <button className={secondary} onClick={() => decide('shortlisted')}>
                Shortlist
              </button>
            )}
            <button className={primary} disabled={!note.trim()} onClick={() => decide('invited')}>
              Invite to interview
            </button>
            <button
              className={secondary}
              onClick={() => {
                if (confirm('Mark this application as not selected?')) decide('declined');
              }}
            >
              Not selected
            </button>
          </div>
        </>
      )}
      {!employer && (
        <div className="flex flex-wrap gap-2">
          {entry.status === 'invited' && (
            <>
              <button className={primary} onClick={() => decide('accepted')}>
                Accept interview
              </button>
              <button className={secondary} onClick={() => decide('passed')}>
                Decline invitation
              </button>
            </>
          )}
          <button
            className={secondary}
            onClick={() => {
              if (confirm('Remove this application, work samples and interview history for both sides?'))
                run(() => api.withdraw(entry.id), 'Application removed.');
            }}
          >
            Withdraw and delete
          </button>
        </div>
      )}
    </article>
  );
}

export function HiringRoom({ name, tick }: { name: string; tick: number }) {
  const invite = new URLSearchParams(location.search).get('role');
  const [tab, setTab] = useState(invite ? 'apply' : 'hire');
  const [data, setData] = useState<HiringData>();
  const [role, setRole] = useState<Opening>();
  const [selected, setSelected] = useState('');
  const [create, setCreate] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function load() {
    const result = await api.hiring();
    setData(result);
    if (invite) {
      if (result.owned.some((r) => r.code === invite)) {
        setSelected((prev) => prev || invite);
        setTab('hire');
      } else if (result.sent.some((s) => s.code === invite)) setTab((prev) => (prev === 'apply' ? 'sent' : prev));
      else setRole(await api.opening(invite));
    }
  }
  const run: Run = async (task, success) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await task();
      setMessage(success);
      await load();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    load().catch((e) => setError(errorText(e)));
  }, [invite]);
  useEffect(() => {
    if (!tick) return;
    let active = true;
    api
      .hiring()
      .then((result) => {
        if (active) setData(result);
      })
      .catch((e) => {
        if (active) setError(errorText(e));
      });
    return () => {
      active = false;
    };
  }, [tick]);
  const current = data?.owned.find((r) => r.code === selected) ?? data?.owned[0];
  const entries = data?.received.filter((a) => a.code === current?.code) ?? [];
  const canApply = invite && role && !data?.sent.some((a) => a.code === invite);
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-5 text-slate-200">
      <div className="flex flex-wrap justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-emerald-300">Private beta</p>
          <h1 className="mt-1 text-2xl font-bold text-white">Hiring Room</h1>
          <p className={small}>Share work, review applications and coordinate interviews here.</p>
        </div>
        <button className={secondary} onClick={() => run(async () => {}, 'Updated.')}>
          <RefreshCw className="mr-1 inline h-4 w-4" /> Refresh
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        {[
          ['hire', 'Hiring'],
          ['sent', `My applications (${data?.sent.length ?? 0})`],
          ...(canApply ? [['apply', 'Role invitation']] : []),
        ].map(([key, label]) => (
          <button
            key={key}
            className={tab === key ? primary : secondary}
            onClick={() => {
              setTab(key);
              setMessage('');
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-rose-300">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm text-emerald-300">
          {message}
        </p>
      )}
      {!data && !error && <p>Loading…</p>}
      {tab === 'apply' && canApply && <Apply role={role} name={name} run={run} />}
      {tab === 'sent' &&
        data &&
        (data.sent.length ? (
          data.sent.map((a) => <Entry key={a.id} entry={a} role={a.role} employer={false} run={run} />)
        ) : (
          <div className={box}>
            Open a role link from an employer to submit your work. Applications sent here will appear in this list.
          </div>
        ))}
      {tab === 'hire' && data && (
        <>
          {current && (
            <div className="flex flex-wrap gap-2">
              <select
                className={field + ' flex-1 min-w-0'}
                aria-label="Your roles"
                value={current.code}
                onChange={(e) => {
                  setSelected(e.target.value);
                  setCreate(false);
                }}
              >
                {data.owned.map((r) => (
                  <option value={r.code} key={r.code}>
                    {r.title} · {r.company}
                  </option>
                ))}
              </select>
              <button className={secondary} onClick={() => setCreate(!create)}>
                {create ? 'Cancel' : '+ New role'}
              </button>
            </div>
          )}
          {create || !current ? (
            <Publish
              publish={(brief) =>
                run(async () => {
                  const published = await api.publishRole(brief);
                  setSelected(published.code);
                  setCreate(false);
                }, 'Link ready. Share it with candidates.')
              }
            />
          ) : (
            <>
              <div className={box}>
                <Summary role={current} />
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    readOnly
                    aria-label="Role link"
                    onFocus={(e) => e.target.select()}
                    className={field + ' flex-1 min-w-36'}
                    value={urlFor(current.code)}
                  />
                  <button
                    className={primary}
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(urlFor(current.code));
                        setMessage('Copied role link.');
                      } catch {
                        setError('Select the role link and copy it manually.');
                      }
                    }}
                  >
                    <Copy className="mr-1 inline h-4 w-4" />
                    Copy link
                  </button>
                  <button
                    className={secondary}
                    onClick={() => run(() => api.toggleRole(current.code, !current.open), 'Role updated.')}
                  >
                    {current.open ? 'Close applications' : 'Reopen applications'}
                  </button>
                </div>
              </div>
              <h2 className="font-semibold text-white">Applications · {entries.length}</h2>
              {entries.length === 0 && (
                <p className={small}>No submissions yet. Only people with your link can apply.</p>
              )}
              {entries.map((a) => (
                <Entry key={a.id} entry={a} role={current} employer run={run} />
              ))}
            </>
          )}
        </>
      )}
    </fieldset>
  );
}
