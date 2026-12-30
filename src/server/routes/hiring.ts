import { realtimeHub } from '../realtime/events';
import type Database from 'better-sqlite3';
import type { Request, RequestHandler, Router } from 'express';
import { z } from 'zod';
import { generateSecureToken, validateSafeExternalUrl } from '../auth/security';
import type { Opening, Submission } from '../../shared/hiring';

const text = (max: number) => z.string().trim().min(1).max(max);
const brief = z.object({
  title: text(100),
  company: text(100),
  location: text(140),
  pay: text(100),
  description: text(4000),
  skills: z
    .array(text(60))
    .min(1)
    .max(5)
    .refine((list) => new Set(list.map((s) => s.toLowerCase())).size === list.length),
});
const application = z.object({
  consent: z.literal(true),
  samples: z
    .array(
      z.object({
        skill: text(60),
        contribution: text(1200),
        url: z
          .string()
          .trim()
          .max(600)
          .refine((value) => {
            if (!value) return true;
            const result = validateSafeExternalUrl(value);
            return result.ok && result.url.protocol === 'https:' && !result.url.username && !result.url.password;
          }),
      }),
    )
    .min(1)
    .max(5),
});
const review = z
  .object({
    status: z.enum(['shortlisted', 'invited', 'declined']),
    note: z.string().trim().max(1200),
  })
  .refine((v) => v.status !== 'invited' || v.note.length > 0);

type RoleRow = { code: string; owner: number; brief: string; open: number };
type EntryRow = Omit<Submission, 'samples'> & { samples: string };
const opening = (row: RoleRow): Opening => ({ ...JSON.parse(row.brief), code: row.code, open: Boolean(row.open) });
const submission = (row: EntryRow): Submission => ({
  id: row.id,
  code: row.code,
  status: row.status,
  updated: row.updated,
  name: row.name,
  note: row.note,
  samples: JSON.parse(row.samples),
});

export function installHiring(router: Router, db: Database.Database, requireAuth: RequestHandler) {
  const current = (req: Request) => (req as Request & { authUser: { id: number } }).authUser.id;
  const get = (code: string) =>
    db.prepare('SELECT * FROM hiring_roles WHERE code=?').get(code) as RoleRow | undefined;

  router.get('/hiring/roles/:code', (req, res) => {
    const role = get(req.params.code);
    if (!role) return res.status(404).json({ error: 'Role link not found.' });
    res.json(opening(role));
  });

  router.get('/hiring', requireAuth, (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const user = current(req);
    const roles = db
      .prepare('SELECT * FROM hiring_roles WHERE owner=? ORDER BY rowid DESC')
      .all(user) as RoleRow[];
    const received = db
      .prepare(
        `SELECT a.*, u.full_name AS name FROM hiring_submissions a
      JOIN hiring_roles r ON a.code=r.code JOIN users u ON u.id=a.candidate
      WHERE r.owner=? ORDER BY a.updated DESC,a.id DESC`,
      )
      .all(user) as EntryRow[];
    const sent = db
      .prepare(
        `SELECT a.*, r.brief, r.open, u.full_name AS name FROM hiring_submissions a
      JOIN hiring_roles r ON a.code=r.code JOIN users u ON u.id=a.candidate
      WHERE a.candidate=? ORDER BY a.updated DESC,a.id DESC`,
      )
      .all(user) as (EntryRow & RoleRow)[];
    res.json({
      owned: roles.map(opening),
      received: received.map(submission),
      sent: sent.map((row) => ({ ...submission(row), role: opening(row) })),
    });
  });

  router.post('/hiring/roles', requireAuth, (req, res) => {
    const result = brief.safeParse(req.body);
    if (!result.success)
      return res.status(400).json({ error: 'Complete the role and specify 1–5 distinct skills.' });
    const code = generateSecureToken(18);
    db.prepare('INSERT INTO hiring_roles(code,owner,brief) VALUES (?,?,?)').run(
      code,
      current(req),
      JSON.stringify(result.data),
    );
    res.status(201).json(opening(get(code)!));
  });

  router.patch('/hiring/roles/:code', requireAuth, (req, res) => {
    if (typeof req.body?.open !== 'boolean') return res.status(400).json({ error: 'Specify the role status.' });
    const change = db
      .prepare('UPDATE hiring_roles SET open=? WHERE code=? AND owner=?')
      .run(Number(req.body.open), req.params.code, current(req));
    if (!change.changes) return res.status(404).json({ error: 'Role not found.' });
    res.json({ ok: true });
  });

  router.post('/hiring/roles/:code/apply', requireAuth, (req, res) => {
    const role = get(req.params.code);
    if (!role) return res.status(404).json({ error: 'Role not found.' });
    if (!role.open || role.owner === current(req))
      return res.status(409).json({ error: 'This role cannot accept your application.' });
    const result = application.safeParse(req.body);
    if (!result.success)
      return res
        .status(400)
        .json({ error: 'Confirm sharing, describe your work and use public HTTPS links only.' });
    const { samples } = result.data;
    const skills = opening(role).skills;
    if (
      samples.some((s) => !skills.includes(s.skill)) ||
      new Set(samples.map((s) => s.skill)).size !== samples.length
    )
      return res.status(400).json({ error: 'Use each requested skill at most once.' });
    const insert = db
      .prepare(
        `INSERT INTO hiring_submissions(code,candidate,samples,updated) VALUES (?,?,?,?)
      ON CONFLICT(code,candidate) DO NOTHING`,
      )
      .run(role.code, current(req), JSON.stringify(samples), new Date().toISOString());
    if (!insert.changes) return res.status(409).json({ error: 'You have already applied.' });
    realtimeHub.emitToUser(role.owner, 'hiring_update', { message: 'New work samples received.' });
    res.status(201).json({ ok: true });
  });

  router.patch('/hiring/submissions/:id', requireAuth, (req, res) => {
    const decision = review.safeParse(req.body);
    const reply = z.enum(['accepted', 'passed']).safeParse(req.body?.status);
    const now = new Date().toISOString();
    if (!decision.success && !reply.success)
      return res.status(400).json({ error: 'Check the decision and interview details.' });
    const change = decision.success
      ? db
          .prepare(
            `UPDATE hiring_submissions SET status=?,note=?,updated=? WHERE id=?
          AND code IN (SELECT code FROM hiring_roles WHERE owner=?)
          AND (status='submitted' OR (status='shortlisted' AND ?!='shortlisted'))`,
          )
          .run(decision.data.status, decision.data.note, now, req.params.id, current(req), decision.data.status)
      : db
          .prepare(
            `UPDATE hiring_submissions SET status=?,updated=? WHERE id=? AND candidate=? AND status='invited'`,
          )
          .run(reply.data!, now, req.params.id, current(req));
    if (!change.changes)
      return res.status(409).json({ error: 'Decision unavailable. Refresh and check the current status.' });
    const parties = db
      .prepare(
        `SELECT a.candidate, r.owner FROM hiring_submissions a
      JOIN hiring_roles r ON r.code=a.code WHERE a.id=?`,
      )
      .get(req.params.id) as { candidate: number; owner: number };
    realtimeHub.emitToUser(decision.success ? parties.candidate : parties.owner, 'hiring_update', {
      message: decision.success
        ? 'An employer updated your application.'
        : 'A candidate replied to your invitation.',
    });
    res.json({ ok: true });
  });

  router.delete('/hiring/submissions/:id', requireAuth, (req, res) => {
    const target = db
      .prepare(
        `SELECT r.owner FROM hiring_submissions a JOIN hiring_roles r ON r.code=a.code
      WHERE a.id=? AND a.candidate=?`,
      )
      .pluck()
      .get(req.params.id, current(req)) as number | undefined;
    const change = db
      .prepare('DELETE FROM hiring_submissions WHERE id=? AND candidate=?')
      .run(req.params.id, current(req));
    if (!change.changes) return res.status(404).json({ error: 'Application not found.' });
    if (target)
      realtimeHub.emitToUser(target, 'hiring_update', { message: 'A candidate withdrew their application.' });
    res.json({ ok: true });
  });
}
