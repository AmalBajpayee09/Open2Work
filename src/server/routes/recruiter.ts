import { Router, type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import type Database from 'better-sqlite3';
import { sanitizeHrefUrl, validateSafeExternalUrl } from '../auth/security';
import { checkpointDatabase } from '../db/database';
import { classifyJobDeterministic } from '../pipeline/classifier';
import { canonicalizeUrl } from '../pipeline/normalizer';
import { recomputeMatchesForSubscription } from '../crawler/engine';
import { realtimeHub } from '../realtime/events';
import {
  aggregatePipelineCounts,
  buildDirectJobUrl,
  buildSafeResumeSummary,
  canAccessRecruiterWorkspace,
  computeCandidateJobFit,
  isCandidateDiscoverable,
  normalizeSkillList,
  slugifyCompanyName,
} from '../recruiter/logic';
import type {
  AccountRole,
  ApplicantStage,
  AvailabilityStatus,
  EmploymentType,
  ExperienceLevel,
  InviteStatus,
  JobStatus,
  RecruiterApplicantRecord,
  RecruiterDashboardStats,
  RecruiterInviteRecord,
  RecruiterJobRecord,
  RecruiterProfile,
  SeekerDirectApplicationRecord,
  TalentCandidateRecord,
  User,
  WorkplaceType,
  WorkspaceMode,
} from '../../shared/types';

interface AuthedRequest extends Request {
  authUser?: {
    id: number;
    email: string;
    isAdmin: boolean;
  };
}

interface RouterDeps {
  requireAuth: (req: AuthedRequest, res: Response, next: NextFunction) => void;
  getUserById: (userId: number) => User | null;
  writeAudit: (
    actorUserId: number | null,
    action: string,
    targetType: string,
    targetId?: string,
    meta?: Record<string, unknown>,
  ) => void;
}

function safeParseArray(raw: string | null | undefined): string[] {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

const optionalUrlSchema = z
  .string()
  .trim()
  .max(300)
  .refine(
    (v) => {
      if (!v) return true;
      return validateSafeExternalUrl(v).ok;
    },
    { message: 'Please enter a valid public http:// or https:// URL.' },
  );

const roleUpdateSchema = z.object({
  accountRole: z.enum(['job_seeker', 'recruiter', 'both']),
  activeWorkspace: z.enum(['seeker', 'recruiter']),
});

const recruiterProfileSchema = z.object({
  companyName: z.string().trim().min(2, 'Company name is required').max(120),
  companyWebsite: optionalUrlSchema.default(''),
  companySize: z.string().trim().max(60).default(''),
  industry: z.string().trim().max(80).default(''),
  headquarters: z.string().trim().max(120).default(''),
  companyDescription: z.string().trim().max(2000).default(''),
  hiringTitle: z.string().trim().max(100).default(''),
  hiringFocus: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  completeOnboarding: z.boolean().optional(),
});

const recruiterJobSchema = z.object({
  title: z.string().trim().min(3, 'Job title is required').max(140),
  location: z.string().trim().min(2, 'Location is required').max(120),
  department: z.string().trim().max(100).default(''),
  employmentType: z.enum(['full_time', 'part_time', 'contract', 'internship', 'unspecified']).default('full_time'),
  workplaceType: z.enum(['remote', 'hybrid', 'onsite', 'unspecified']).default('remote'),
  experienceLevel: z.enum(['intern', 'entry', 'mid', 'senior', 'staff', 'lead', 'unspecified']).default('mid'),
  description: z.string().trim().min(20, 'Please write a short job description (at least 20 characters).').max(15000),
  requirements: z.string().trim().max(8000).default(''),
  salaryMin: z.number().int().min(0).max(50000000).nullable().optional(),
  salaryMax: z.number().int().min(0).max(50000000).nullable().optional(),
  currency: z.string().trim().max(10).nullable().optional(),
  applicationUrl: optionalUrlSchema.default(''),
  skills: z.array(z.string().trim().min(1).max(50)).max(25).default([]),
});

const stageUpdateSchema = z.object({
  stage: z.enum(['applied', 'reviewing', 'shortlisted', 'interview', 'offer', 'rejected']),
  recruiterNotes: z.string().max(4000).optional(),
});

const inviteCreateSchema = z.object({
  candidateUserId: z.number().int().positive(),
  jobId: z.number().int().positive().nullable().optional(),
  roleTitle: z.string().trim().min(2, 'Role title is required').max(140),
  message: z.string().trim().min(10, 'Write a brief message to the candidate.').max(2000),
});

const inviteRespondSchema = z.object({
  status: z.enum(['accepted', 'declined']),
  reply: z.string().trim().max(1000).default(''),
});

const directApplySchema = z.object({
  coverNote: z.string().trim().max(3000).default(''),
  phone: z.string().trim().max(40).optional(),
  location: z.string().trim().max(120).optional(),
  linkedinUrl: optionalUrlSchema.optional(),
  githubUrl: optionalUrlSchema.optional(),
  shareResumePdf: z.boolean().default(true),
});

const visibilitySchema = z.object({
  openToRecruiters: z.boolean(),
  candidateHeadline: z.string().trim().max(140).default(''),
  availabilityStatus: z.enum(['actively_looking', 'open_to_offers', 'not_looking']).default('actively_looking'),
  shareResumeWithRecruiters: z.boolean().default(true),
});

function createInAppNotification(
  db: Database.Database,
  params: {
    userId: number;
    jobId?: number | null;
    eventType: 'new_applicant' | 'application_stage_changed' | 'recruiter_invite' | 'invite_responded' | 'new_match';
    title: string;
    message: string;
    dedupKey: string;
  },
): void {
  const res = db
    .prepare(
      `INSERT OR IGNORE INTO notifications (user_id, job_id, event_type, title, message, dedup_key, is_read)
       VALUES (?, ?, ?, ?, ?, ?, 0)`,
    )
    .run(params.userId, params.jobId ?? null, params.eventType, params.title, params.message, params.dedupKey);
  if (res.changes > 0) {
    realtimeHub.emitToUser(params.userId, 'notification', {
      title: params.title,
      message: params.message,
      eventType: params.eventType,
    });
  }
}

export function createRecruiterRouter(db: Database.Database, deps: RouterDeps): Router {
  const router = Router();
  const { requireAuth, getUserById, writeAudit } = deps;

  function ensureRecruiterRole(req: AuthedRequest, res: Response, next: NextFunction): void {
    requireAuth(req, res, () => {
      const user = getUserById(req.authUser!.id);
      if (!user || !canAccessRecruiterWorkspace(user.accountRole)) {
        res.status(403).json({ error: 'Enable Recruiter workspace mode to access hiring tools.' });
        return;
      }
      next();
    });
  }

  function ensureRecruiterCompany(userId: number, companyName: string, companyWebsite: string): number {
    const existingProfile = db
      .prepare(`SELECT company_id FROM recruiter_profiles WHERE user_id = ?`)
      .get(userId) as { company_id: number | null } | undefined;

    const cleanName = companyName.trim() || 'Independent Employer';
    const cleanWeb = companyWebsite.trim() || 'https://open2work.ai';
    const nowIso = new Date().toISOString();

    if (existingProfile?.company_id) {
      const comp = db
        .prepare(`SELECT id FROM companies WHERE id = ? AND owner_user_id = ?`)
        .get(existingProfile.company_id, userId) as { id: number } | undefined;
      if (comp) {
        db.prepare(
          `UPDATE companies SET name = ?, website = ?, career_page_url = ?, updated_at = ? WHERE id = ?`,
        ).run(cleanName, cleanWeb, cleanWeb, nowIso, comp.id);
        return comp.id;
      }
    }

    const slug = slugifyCompanyName(cleanName, userId);
    let compRow = db.prepare(`SELECT id FROM companies WHERE slug = ?`).get(slug) as { id: number } | undefined;
    if (!compRow) {
      const ins = db
        .prepare(
          `INSERT INTO companies (
            name, slug, website, career_page_url, ats_provider, ats_identifier, adapter_type,
            monitoring_frequency_minutes, is_active, owner_user_id, is_employer_direct
          ) VALUES (?, ?, ?, ?, 'direct', ?, 'direct', 1440, 1, ?, 1)`,
        )
        .run(cleanName, slug, cleanWeb, cleanWeb, `direct-${userId}`, userId);
      compRow = { id: Number(ins.lastInsertRowid) };
    }

    db.prepare(
      `INSERT OR IGNORE INTO job_sources (
        company_id, ats_provider, ats_identifier, source_url, is_active, scan_health
      ) VALUES (?, 'direct', ?, ?, 0, 'healthy')`,
    ).run(compRow.id, `direct-${userId}`, cleanWeb);

    return compRow.id;
  }

  function getRecruiterProfile(userId: number): RecruiterProfile {
    const row = db
      .prepare(`SELECT * FROM recruiter_profiles WHERE user_id = ?`)
      .get(userId) as Record<string, unknown> | undefined;

    return {
      userId,
      companyId: row?.company_id ? Number(row.company_id) : null,
      companyName: String(row?.company_name ?? ''),
      companyWebsite: String(row?.company_website ?? ''),
      companySize: String(row?.company_size ?? ''),
      industry: String(row?.industry ?? ''),
      headquarters: String(row?.headquarters ?? ''),
      companyDescription: String(row?.company_description ?? ''),
      hiringTitle: String(row?.hiring_title ?? ''),
      hiringFocus: safeParseArray(row?.hiring_focus_json ? String(row.hiring_focus_json) : '[]'),
      updatedAt: row?.updated_at ? String(row.updated_at) : null,
    };
  }

  function mapApplicantRow(r: Record<string, unknown>): RecruiterApplicantRecord {
    return {
      id: Number(r.id),
      jobId: Number(r.job_id),
      jobTitle: String(r.job_title ?? ''),
      companyName: String(r.company_name ?? ''),
      applicantUserId: Number(r.applicant_user_id),
      applicantName: String(r.applicant_name ?? ''),
      applicantHeadline: String(r.applicant_headline ?? ''),
      applicantEmail: String(r.applicant_email ?? ''),
      applicantPhone: String(r.applicant_phone ?? ''),
      applicantLocation: String(r.applicant_location ?? ''),
      applicantLinkedin: sanitizeHrefUrl(String(r.applicant_linkedin ?? '')),
      applicantGithub: sanitizeHrefUrl(String(r.applicant_github ?? '')),
      experienceLevel: String(r.experience_level ?? ''),
      yearsOfExperience: String(r.years_of_experience ?? ''),
      skills: safeParseArray(String(r.skills_json ?? '[]')),
      stage: String(r.stage) as ApplicantStage,
      matchScore: r.match_score !== null && r.match_score !== undefined ? Number(r.match_score) : null,
      coverNote: String(r.cover_note ?? ''),
      resumeSnapshotText: String(r.resume_snapshot_text ?? ''),
      hasPdfResume: Boolean(r.has_pdf_resume),
      recruiterNotes: String(r.recruiter_notes ?? ''),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  // Self-service account role & workspace switching (NEVER elevates admin)
  router.put('/profile/role', requireAuth, (req: AuthedRequest, res) => {
    const parsed = roleUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid role selection.' });
      return;
    }
    const { accountRole, activeWorkspace } = parsed.data;
    const effectiveWorkspace: WorkspaceMode =
      activeWorkspace === 'recruiter' && canAccessRecruiterWorkspace(accountRole) ? 'recruiter' : 'seeker';

    db.prepare(`UPDATE users SET account_role = ?, active_workspace = ?, updated_at = ? WHERE id = ?`).run(
      accountRole as AccountRole,
      effectiveWorkspace,
      new Date().toISOString(),
      req.authUser!.id,
    );
    writeAudit(req.authUser!.id, 'user.role.update', 'user', String(req.authUser!.id), {
      accountRole,
      activeWorkspace: effectiveWorkspace,
    });
    res.json({ user: getUserById(req.authUser!.id) });
  });

  // Seeker recruiter-visibility toggle
  router.put('/seeker/visibility', requireAuth, (req: AuthedRequest, res) => {
    const parsed = visibilitySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid visibility settings.' });
      return;
    }
    const d = parsed.data;
    const nowIso = new Date().toISOString();
    db.prepare(
      `INSERT INTO candidate_dossier (
        user_id, open_to_recruiters, candidate_headline, availability_status, share_resume_with_recruiters, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        open_to_recruiters = excluded.open_to_recruiters,
        candidate_headline = excluded.candidate_headline,
        availability_status = excluded.availability_status,
        share_resume_with_recruiters = excluded.share_resume_with_recruiters,
        updated_at = excluded.updated_at`,
    ).run(
      req.authUser!.id,
      d.openToRecruiters ? 1 : 0,
      d.candidateHeadline,
      d.availabilityStatus,
      d.shareResumeWithRecruiters ? 1 : 0,
      nowIso,
    );
    res.json({ ok: true, ...d });
  });

  // Seeker direct apply to a recruiter-posted job
  router.post('/jobs/:id/direct-apply', requireAuth, (req: AuthedRequest, res) => {
    const jobId = Number(req.params.id);
    if (!Number.isInteger(jobId) || jobId <= 0) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const parsed = directApplySchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid application payload.' });
      return;
    }

    const job = db
      .prepare(
        `SELECT j.id, j.title, j.location, j.workplace_type, j.experience_level, j.status,
                j.posted_by_user_id, j.is_direct_post, c.name AS company_name
         FROM jobs j
         JOIN companies c ON c.id = j.company_id
         WHERE j.id = ?`,
      )
      .get(jobId) as
      | {
          id: number;
          title: string;
          location: string;
          workplace_type: WorkplaceType;
          experience_level: ExperienceLevel;
          status: JobStatus;
          posted_by_user_id: number | null;
          is_direct_post: number;
          company_name: string;
        }
      | undefined;

    if (!job || !job.is_direct_post || !job.posted_by_user_id) {
      res.status(404).json({ error: 'Direct employer application is only available for recruiter-posted jobs.' });
      return;
    }
    if (job.status === 'closed') {
      res.status(400).json({ error: 'This position is closed and no longer accepting applications.' });
      return;
    }
    if (job.posted_by_user_id === req.authUser!.id) {
      res.status(400).json({ error: 'You cannot apply to your own job posting.' });
      return;
    }

    const userRow = db
      .prepare(`SELECT email, full_name FROM users WHERE id = ?`)
      .get(req.authUser!.id) as { email: string; full_name: string };
    const profileRow = db
      .prepare(`SELECT preferred_titles_json, preferred_locations_json, skills_json, experience_level, workplace_preference FROM user_profiles WHERE user_id = ?`)
      .get(req.authUser!.id) as Record<string, unknown> | undefined;
    const dossierRow = db
      .prepare(
        `SELECT phone, current_location, linkedin_url, github_url, master_resume_text, candidate_headline,
                CASE WHEN master_resume_pdf_blob IS NOT NULL AND length(master_resume_pdf_blob) > 0 THEN 1 ELSE 0 END AS has_pdf
         FROM candidate_dossier WHERE user_id = ?`,
      )
      .get(req.authUser!.id) as Record<string, unknown> | undefined;

    const jobSkills = (
      db.prepare(`SELECT skill FROM job_skills WHERE job_id = ?`).all(jobId) as Array<{ skill: string }>
    ).map((s) => s.skill);

    const fit = computeCandidateJobFit(
      {
        preferredTitles: safeParseArray(profileRow?.preferred_titles_json ? String(profileRow.preferred_titles_json) : '[]'),
        headline: String(dossierRow?.candidate_headline ?? ''),
        skills: safeParseArray(profileRow?.skills_json ? String(profileRow.skills_json) : '[]'),
        experienceLevel: String(profileRow?.experience_level ?? '') as ExperienceLevel | '',
        preferredLocations: safeParseArray(profileRow?.preferred_locations_json ? String(profileRow.preferred_locations_json) : '[]'),
        workplacePreference: (String(profileRow?.workplace_preference ?? 'any') as WorkplaceType | 'any'),
        resumeText: String(dossierRow?.master_resume_text ?? ''),
      },
      {
        query: job.title,
        skills: jobSkills,
        experienceLevel: job.experience_level,
        location: job.location,
        workplaceType: job.workplace_type,
      },
    );

    const nowIso = new Date().toISOString();
    const d = parsed.data;
    const phone = d.phone ?? String(dossierRow?.phone ?? '');
    const loc = d.location ?? String(dossierRow?.current_location ?? '');
    const linkedin = d.linkedinUrl ?? String(dossierRow?.linkedin_url ?? '');
    const github = d.githubUrl ?? String(dossierRow?.github_url ?? '');
    const resumeText = String(dossierRow?.master_resume_text ?? '');
    const hasPdf = d.shareResumePdf && Boolean(dossierRow?.has_pdf) ? 1 : 0;

    const existing = db
      .prepare(`SELECT id, stage FROM recruiter_applications WHERE job_id = ? AND applicant_user_id = ?`)
      .get(jobId, req.authUser!.id) as { id: number; stage: ApplicantStage } | undefined;

    if (existing) {
      res.status(409).json({ error: `You already applied to this role (status: ${existing.stage}).` });
      return;
    }

    const ins = db
      .prepare(
        `INSERT INTO recruiter_applications (
          job_id, recruiter_user_id, applicant_user_id, stage, cover_note,
          resume_snapshot_text, has_pdf_resume, match_score,
          applicant_email, applicant_phone, applicant_location, applicant_linkedin, applicant_github,
          created_at, updated_at
        ) VALUES (?, ?, ?, 'applied', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        jobId,
        job.posted_by_user_id,
        req.authUser!.id,
        d.coverNote,
        resumeText,
        hasPdf,
        fit.score,
        userRow.email,
        phone,
        loc,
        linkedin,
        github,
        nowIso,
        nowIso,
      );

    createInAppNotification(db, {
      userId: job.posted_by_user_id,
      jobId,
      eventType: 'new_applicant',
      title: `New applicant for ${job.title}`,
      message: `${userRow.full_name || userRow.email} applied directly (${fit.score}% fit).`,
      dedupKey: `new_applicant:${jobId}:${req.authUser!.id}`,
    });
    realtimeHub.emitToUser(job.posted_by_user_id, 'recruiter_updated', { jobId, applicationId: Number(ins.lastInsertRowid) });
    checkpointDatabase(db, 'PASSIVE');

    res.status(201).json({
      application: {
        id: Number(ins.lastInsertRowid),
        jobId,
        jobTitle: job.title,
        companyName: job.company_name,
        stage: 'applied' as ApplicantStage,
        matchScore: fit.score,
        createdAt: nowIso,
      },
    });
  });

  // Seeker: list direct applications submitted to employers
  router.get('/seeker/direct-applications', requireAuth, (req: AuthedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT ra.*, j.title AS job_title, j.location, j.workplace_type, j.employment_type, c.name AS company_name
         FROM recruiter_applications ra
         JOIN jobs j ON j.id = ra.job_id
         JOIN companies c ON c.id = j.company_id
         WHERE ra.applicant_user_id = ?
         ORDER BY ra.updated_at DESC`,
      )
      .all(req.authUser!.id) as Array<Record<string, unknown>>;

    const applications: SeekerDirectApplicationRecord[] = rows.map((r) => ({
      id: Number(r.id),
      jobId: Number(r.job_id),
      jobTitle: String(r.job_title),
      companyName: String(r.company_name),
      location: String(r.location),
      workplaceType: String(r.workplace_type) as WorkplaceType,
      employmentType: String(r.employment_type) as EmploymentType,
      stage: String(r.stage) as ApplicantStage,
      coverNote: String(r.cover_note ?? ''),
      matchScore: r.match_score !== null && r.match_score !== undefined ? Number(r.match_score) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));

    res.json({ applications });
  });

  // Seeker: list recruiter invites received
  router.get('/seeker/recruiter-invites', requireAuth, (req: AuthedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT ri.*, u.full_name AS recruiter_name, cu.full_name AS candidate_name,
                COALESCE(cd.candidate_headline, '') AS candidate_headline
         FROM recruiter_invites ri
         JOIN users u ON u.id = ri.recruiter_user_id
         JOIN users cu ON cu.id = ri.candidate_user_id
         LEFT JOIN candidate_dossier cd ON cd.user_id = ri.candidate_user_id
         WHERE ri.candidate_user_id = ?
         ORDER BY ri.created_at DESC`,
      )
      .all(req.authUser!.id) as Array<Record<string, unknown>>;

    const invites: RecruiterInviteRecord[] = rows.map((r) => ({
      id: Number(r.id),
      recruiterUserId: Number(r.recruiter_user_id),
      recruiterName: String(r.recruiter_name),
      candidateUserId: Number(r.candidate_user_id),
      candidateName: String(r.candidate_name),
      candidateHeadline: String(r.candidate_headline ?? ''),
      jobId: r.job_id ? Number(r.job_id) : null,
      roleTitle: String(r.role_title),
      companyName: String(r.company_name),
      message: String(r.message),
      status: String(r.status) as InviteStatus,
      candidateReply: String(r.candidate_reply ?? ''),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));

    res.json({ invites });
  });

  router.post('/seeker/recruiter-invites/:id/respond', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const parsed = inviteRespondSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid response.' });
      return;
    }
    const existing = db
      .prepare(`SELECT * FROM recruiter_invites WHERE id = ? AND candidate_user_id = ?`)
      .get(id, req.authUser!.id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Invitation not found.' });
      return;
    }

    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE recruiter_invites SET status = ?, candidate_reply = ?, updated_at = ? WHERE id = ? AND candidate_user_id = ?`,
    ).run(parsed.data.status, parsed.data.reply, nowIso, id, req.authUser!.id);

    const candidateUser = getUserById(req.authUser!.id);
    const recruiterId = Number(existing.recruiter_user_id);
    createInAppNotification(db, {
      userId: recruiterId,
      jobId: existing.job_id ? Number(existing.job_id) : null,
      eventType: 'invite_responded',
      title: `Candidate ${parsed.data.status} your invite`,
      message: `${candidateUser?.fullName || 'A candidate'} ${parsed.data.status} outreach for ${String(existing.role_title)}.`,
      dedupKey: `invite_resp:${id}:${parsed.data.status}`,
    });
    realtimeHub.emitToUser(recruiterId, 'recruiter_updated', { inviteId: id });
    res.json({ ok: true, status: parsed.data.status });
  });

  // Recruiter Profile
  router.get('/recruiter/profile', ensureRecruiterRole, (req: AuthedRequest, res) => {
    res.json({ profile: getRecruiterProfile(req.authUser!.id) });
  });

  router.put('/recruiter/profile', requireAuth, (req: AuthedRequest, res) => {
    const parsed = recruiterProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid company profile.' });
      return;
    }
    const d = parsed.data;
    const userId = req.authUser!.id;
    const nowIso = new Date().toISOString();

    const user = getUserById(userId)!;
    const nextRole: AccountRole = user.accountRole === 'job_seeker' ? 'recruiter' : user.accountRole;
    if (d.completeOnboarding) {
      db.prepare(
        `UPDATE users SET onboarding_completed = 1, account_role = ?, active_workspace = 'recruiter', updated_at = ? WHERE id = ?`,
      ).run(nextRole, nowIso, userId);
    }

    const companyId = ensureRecruiterCompany(userId, d.companyName, d.companyWebsite);
    db.prepare(
      `INSERT INTO recruiter_profiles (
        user_id, company_id, company_name, company_website, company_size, industry, headquarters,
        company_description, hiring_title, hiring_focus_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        company_id = excluded.company_id,
        company_name = excluded.company_name,
        company_website = excluded.company_website,
        company_size = excluded.company_size,
        industry = excluded.industry,
        headquarters = excluded.headquarters,
        company_description = excluded.company_description,
        hiring_title = excluded.hiring_title,
        hiring_focus_json = excluded.hiring_focus_json,
        updated_at = excluded.updated_at`,
    ).run(
      userId,
      companyId,
      d.companyName,
      d.companyWebsite,
      d.companySize,
      d.industry,
      d.headquarters,
      d.companyDescription,
      d.hiringTitle,
      JSON.stringify(d.hiringFocus),
      nowIso,
    );

    res.json({
      profile: getRecruiterProfile(userId),
      user: getUserById(userId),
    });
  });

  // Recruiter Dashboard Stats
  router.get('/recruiter/stats', ensureRecruiterRole, (req: AuthedRequest, res) => {
    const userId = req.authUser!.id;
    const jobCounts = db
      .prepare(
        `SELECT
           SUM(CASE WHEN status != 'closed' THEN 1 ELSE 0 END) AS active_count,
           SUM(CASE WHEN status = 'closed' THEN 1 ELSE 0 END) AS closed_count
         FROM jobs WHERE posted_by_user_id = ? AND is_direct_post = 1`,
      )
      .get(userId) as { active_count: number | null; closed_count: number | null };

    const appStages = (
      db
        .prepare(`SELECT stage FROM recruiter_applications WHERE recruiter_user_id = ?`)
        .all(userId) as Array<{ stage: string }>
    ).map((r) => r.stage);
    const counts = aggregatePipelineCounts(appStages);

    const inviteStats = db
      .prepare(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN status = 'accepted' THEN 1 ELSE 0 END) AS accepted
         FROM recruiter_invites WHERE recruiter_user_id = ?`,
      )
      .get(userId) as { total: number; accepted: number | null };

    const optedInTalentCount = (
      db
        .prepare(
          `SELECT COUNT(*) AS c FROM candidate_dossier
           WHERE open_to_recruiters = 1 AND availability_status != 'not_looking' AND user_id != ?`,
        )
        .get(userId) as { c: number }
    ).c;

    const recentRows = db
      .prepare(
        `SELECT ra.*, j.title AS job_title, c.name AS company_name,
                u.full_name AS applicant_name,
                COALESCE(cd.candidate_headline, '') AS applicant_headline,
                COALESCE(cd.years_of_experience, '') AS years_of_experience,
                COALESCE(up.experience_level, '') AS experience_level,
                COALESCE(up.skills_json, '[]') AS skills_json
         FROM recruiter_applications ra
         JOIN jobs j ON j.id = ra.job_id
         JOIN companies c ON c.id = j.company_id
         JOIN users u ON u.id = ra.applicant_user_id
         LEFT JOIN candidate_dossier cd ON cd.user_id = ra.applicant_user_id
         LEFT JOIN user_profiles up ON up.user_id = ra.applicant_user_id
         WHERE ra.recruiter_user_id = ?
         ORDER BY ra.created_at DESC
         LIMIT 5`,
      )
      .all(userId) as Array<Record<string, unknown>>;

    const topJobs = (
      db
        .prepare(
          `SELECT j.id, j.title, j.status,
                  (SELECT COUNT(*) FROM recruiter_applications ra WHERE ra.job_id = j.id) AS applicant_count
           FROM jobs j
           WHERE j.posted_by_user_id = ? AND j.is_direct_post = 1
           ORDER BY applicant_count DESC, j.created_at DESC
           LIMIT 5`,
        )
        .all(userId) as Array<{ id: number; title: string; status: JobStatus; applicant_count: number }>
    ).map((r) => ({
      id: r.id,
      title: r.title,
      status: r.status,
      applicantCount: r.applicant_count,
    }));

    const stats: RecruiterDashboardStats = {
      activeJobsCount: Number(jobCounts.active_count ?? 0),
      closedJobsCount: Number(jobCounts.closed_count ?? 0),
      totalApplicants: counts.total,
      appliedCount: counts.applied,
      reviewingCount: counts.reviewing,
      shortlistedCount: counts.shortlisted,
      interviewCount: counts.interview,
      offerCount: counts.offer,
      rejectedCount: counts.rejected,
      invitesSentCount: Number(inviteStats.total ?? 0),
      invitesAcceptedCount: Number(inviteStats.accepted ?? 0),
      optedInTalentCount,
      recentApplicants: recentRows.map(mapApplicantRow),
      topJobs,
    };

    res.json({ stats });
  });

  // Recruiter Jobs CRUD
  function listRecruiterJobs(userId: number): RecruiterJobRecord[] {
    const rows = db
      .prepare(
        `SELECT j.*, c.name AS company_name,
                (SELECT COUNT(*) FROM recruiter_applications ra WHERE ra.job_id = j.id) AS applicant_count,
                (SELECT COUNT(*) FROM recruiter_applications ra WHERE ra.job_id = j.id AND ra.stage = 'shortlisted') AS shortlisted_count,
                (SELECT COUNT(*) FROM recruiter_applications ra WHERE ra.job_id = j.id AND ra.stage = 'interview') AS interview_count
         FROM jobs j
         JOIN companies c ON c.id = j.company_id
         WHERE j.posted_by_user_id = ? AND j.is_direct_post = 1
         ORDER BY j.created_at DESC`,
      )
      .all(userId) as Array<Record<string, unknown>>;

    if (rows.length === 0) return [];
    const jobIds = rows.map((r) => Number(r.id));
    const placeholders = jobIds.map(() => '?').join(',');
    const skillRows = db
      .prepare(`SELECT job_id, skill FROM job_skills WHERE job_id IN (${placeholders})`)
      .all(...jobIds) as Array<{ job_id: number; skill: string }>;
    const catRows = db
      .prepare(
        `SELECT jcm.job_id, jc.name FROM job_category_mappings jcm
         JOIN job_categories jc ON jc.id = jcm.category_id
         WHERE jcm.job_id IN (${placeholders})`,
      )
      .all(...jobIds) as Array<{ job_id: number; name: string }>;

    const skillsMap = new Map<number, string[]>();
    for (const s of skillRows) {
      const arr = skillsMap.get(s.job_id) ?? [];
      arr.push(s.skill);
      skillsMap.set(s.job_id, arr);
    }
    const catsMap = new Map<number, string[]>();
    for (const c of catRows) {
      const arr = catsMap.get(c.job_id) ?? [];
      arr.push(c.name);
      catsMap.set(c.job_id, arr);
    }

    return rows.map((r) => {
      const id = Number(r.id);
      return {
        id,
        companyId: Number(r.company_id),
        companyName: String(r.company_name),
        title: String(r.title),
        location: String(r.location),
        department: String(r.department ?? ''),
        employmentType: String(r.employment_type) as EmploymentType,
        workplaceType: String(r.workplace_type) as WorkplaceType,
        experienceLevel: String(r.experience_level) as ExperienceLevel,
        description: String(r.description ?? ''),
        requirements: String(r.requirements ?? ''),
        salaryMin: r.salary_min !== null && r.salary_min !== undefined ? Number(r.salary_min) : null,
        salaryMax: r.salary_max !== null && r.salary_max !== undefined ? Number(r.salary_max) : null,
        currency: r.currency ? String(r.currency) : null,
        applicationUrl: sanitizeHrefUrl(String(r.application_url)),
        skills: skillsMap.get(id) ?? [],
        categories: catsMap.get(id) ?? [],
        status: String(r.status) as JobStatus,
        postedAt: r.posted_at ? String(r.posted_at) : null,
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
        applicantCount: Number(r.applicant_count ?? 0),
        shortlistedCount: Number(r.shortlisted_count ?? 0),
        interviewCount: Number(r.interview_count ?? 0),
      };
    });
  }

  router.get('/recruiter/jobs', ensureRecruiterRole, (req: AuthedRequest, res) => {
    res.json({ jobs: listRecruiterJobs(req.authUser!.id) });
  });

  router.post('/recruiter/jobs', ensureRecruiterRole, (req: AuthedRequest, res) => {
    const parsed = recruiterJobSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid job posting fields.' });
      return;
    }

    const userId = req.authUser!.id;
    const d = parsed.data;
    const user = getUserById(userId)!;
    const recProfile = getRecruiterProfile(userId);
    const companyName = recProfile.companyName || `${user.fullName || 'Employer'} Hiring`;
    const companyId = ensureRecruiterCompany(userId, companyName, recProfile.companyWebsite);
    const sourceRow = db.prepare(`SELECT id FROM job_sources WHERE company_id = ?`).get(companyId) as { id: number };

    const nowIso = new Date().toISOString();
    const externalId = `direct-${crypto.randomUUID()}`;
    const contentHash = crypto
      .createHash('sha256')
      .update(`${d.title}|${d.location}|${d.description}|${d.requirements}`)
      .digest('hex');

    const normTitle = d.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const normLoc = d.location.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() || 'unspecified';

    const classified = classifyJobDeterministic({
      title: d.title,
      department: d.department,
      description: d.description,
      requirements: d.requirements,
    });
    const combinedSkills = normalizeSkillList([...d.skills, ...classified.skills]);
    const rawAppUrl = d.applicationUrl || buildDirectJobUrl(Date.now());
    const canonicalUrl = canonicalizeUrl(rawAppUrl);

    const jobId = db.transaction(() => {
      const ins = db
        .prepare(
          `INSERT INTO jobs (
            source_id, company_id, external_job_id, title, normalized_title, location, normalized_location,
            department, employment_type, workplace_type, description, requirements,
            salary_min, salary_max, currency, experience_level,
            application_url, canonical_application_url, source_url,
            posted_at, first_seen_at, last_seen_at, last_modified_at, content_hash,
            status, missed_scans_count, posted_by_user_id, is_direct_post, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 0, ?, 1, ?, ?)`,
        )
        .run(
          sourceRow.id,
          companyId,
          externalId,
          d.title,
          normTitle,
          d.location,
          normLoc,
          d.department,
          d.employmentType,
          d.workplaceType,
          d.description,
          d.requirements,
          d.salaryMin ?? null,
          d.salaryMax ?? null,
          d.currency ?? null,
          d.experienceLevel,
          rawAppUrl,
          canonicalUrl,
          recProfile.companyWebsite || rawAppUrl,
          nowIso,
          nowIso,
          nowIso,
          nowIso,
          contentHash,
          userId,
          nowIso,
          nowIso,
        );
      const id = Number(ins.lastInsertRowid);
      const insertSkill = db.prepare(`INSERT OR IGNORE INTO job_skills (job_id, skill) VALUES (?, ?)`);
      for (const skill of combinedSkills) {
        insertSkill.run(id, skill);
      }
      const allCats = db.prepare(`SELECT id, name FROM job_categories`).all() as Array<{ id: number; name: string }>;
      const catMap = new Map(allCats.map((c) => [c.name, c.id]));
      const insertCat = db.prepare(
        `INSERT OR IGNORE INTO job_category_mappings (job_id, category_id, confidence, classifier_layer) VALUES (?, ?, ?, 'deterministic')`,
      );
      for (const c of classified.categories) {
        const cid = catMap.get(c.name);
        if (cid) insertCat.run(id, cid, c.confidence);
      }
      db.prepare(
        `INSERT INTO job_versions (job_id, version_number, content_hash, change_summary, snapshot_json)
         VALUES (?, 1, ?, 'Published directly by employer', ?)`,
      ).run(id, contentHash, JSON.stringify({ title: d.title, location: d.location, companyName }));
      return id;
    })();

    // Best-effort match recomputation so matching seekers immediately see the new direct role
    try {
      const activeSubs = db.prepare(`SELECT id FROM subscriptions WHERE is_active = 1 LIMIT 200`).all() as Array<{ id: number }>;
      for (const s of activeSubs) {
        recomputeMatchesForSubscription(db, s.id);
      }
    } catch {
      // Non-fatal
    }

    checkpointDatabase(db, 'PASSIVE');
    writeAudit(userId, 'recruiter.job.create', 'job', String(jobId), { title: d.title, companyName });
    const created = listRecruiterJobs(userId).find((j) => j.id === jobId);
    res.status(201).json({ job: created });
  });

  router.put('/recruiter/jobs/:id', ensureRecruiterRole, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare(`SELECT id FROM jobs WHERE id = ? AND posted_by_user_id = ? AND is_direct_post = 1`)
      .get(id, req.authUser!.id);
    if (!existing) {
      res.status(404).json({ error: 'Job posting not found.' });
      return;
    }

    const parsed = recruiterJobSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid job update.' });
      return;
    }

    const d = parsed.data;
    const nowIso = new Date().toISOString();
    const normTitle = d.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const normLoc = d.location.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() || 'unspecified';
    const contentHash = crypto
      .createHash('sha256')
      .update(`${d.title}|${d.location}|${d.description}|${d.requirements}`)
      .digest('hex');

    db.transaction(() => {
      db.prepare(
        `UPDATE jobs SET
           title = ?, normalized_title = ?, location = ?, normalized_location = ?, department = ?,
           employment_type = ?, workplace_type = ?, experience_level = ?, description = ?, requirements = ?,
           salary_min = ?, salary_max = ?, currency = ?,
           application_url = CASE WHEN ? != '' THEN ? ELSE application_url END,
           content_hash = ?, last_modified_at = ?, updated_at = ?,
           status = CASE WHEN status = 'closed' THEN 'closed' ELSE 'updated' END
         WHERE id = ? AND posted_by_user_id = ?`,
      ).run(
        d.title,
        normTitle,
        d.location,
        normLoc,
        d.department,
        d.employmentType,
        d.workplaceType,
        d.experienceLevel,
        d.description,
        d.requirements,
        d.salaryMin ?? null,
        d.salaryMax ?? null,
        d.currency ?? null,
        d.applicationUrl,
        d.applicationUrl,
        contentHash,
        nowIso,
        nowIso,
        id,
        req.authUser!.id,
      );

      db.prepare(`DELETE FROM job_skills WHERE job_id = ?`).run(id);
      const insertSkill = db.prepare(`INSERT OR IGNORE INTO job_skills (job_id, skill) VALUES (?, ?)`);
      for (const skill of normalizeSkillList(d.skills)) {
        insertSkill.run(id, skill);
      }
    })();

    checkpointDatabase(db, 'PASSIVE');
    const updated = listRecruiterJobs(req.authUser!.id).find((j) => j.id === id);
    res.json({ job: updated });
  });

  router.patch('/recruiter/jobs/:id/status', ensureRecruiterRole, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const parsed = z.object({ status: z.enum(['active', 'closed']) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid status.' });
      return;
    }
    const result = db
      .prepare(`UPDATE jobs SET status = ?, updated_at = ? WHERE id = ? AND posted_by_user_id = ? AND is_direct_post = 1`)
      .run(parsed.data.status, new Date().toISOString(), id, req.authUser!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Job posting not found.' });
      return;
    }
    checkpointDatabase(db, 'PASSIVE');
    res.json({ ok: true, status: parsed.data.status });
  });

  router.delete('/recruiter/jobs/:id', ensureRecruiterRole, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const result = db
      .prepare(`DELETE FROM jobs WHERE id = ? AND posted_by_user_id = ? AND is_direct_post = 1`)
      .run(id, req.authUser!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Job posting not found.' });
      return;
    }
    checkpointDatabase(db, 'PASSIVE');
    res.json({ ok: true });
  });

  // Recruiter Applicant Pipeline
  router.get('/recruiter/applicants', ensureRecruiterRole, (req: AuthedRequest, res) => {
    const jobId = Number(req.query.jobId ?? 0);
    const stage = String(req.query.stage ?? '').trim();
    const conds: string[] = ['ra.recruiter_user_id = ?'];
    const params: unknown[] = [req.authUser!.id];

    if (jobId > 0 && Number.isInteger(jobId)) {
      conds.push('ra.job_id = ?');
      params.push(jobId);
    }
    if (stage && stage !== 'all') {
      conds.push('ra.stage = ?');
      params.push(stage);
    }

    const rows = db
      .prepare(
        `SELECT ra.*, j.title AS job_title, c.name AS company_name,
                u.full_name AS applicant_name,
                COALESCE(cd.candidate_headline, '') AS applicant_headline,
                COALESCE(cd.years_of_experience, '') AS years_of_experience,
                COALESCE(up.experience_level, '') AS experience_level,
                COALESCE(up.skills_json, '[]') AS skills_json
         FROM recruiter_applications ra
         JOIN jobs j ON j.id = ra.job_id
         JOIN companies c ON c.id = j.company_id
         JOIN users u ON u.id = ra.applicant_user_id
         LEFT JOIN candidate_dossier cd ON cd.user_id = ra.applicant_user_id
         LEFT JOIN user_profiles up ON up.user_id = ra.applicant_user_id
         WHERE ${conds.join(' AND ')}
         ORDER BY ra.updated_at DESC`,
      )
      .all(...params) as Array<Record<string, unknown>>;

    res.json({ applicants: rows.map(mapApplicantRow) });
  });

  router.patch('/recruiter/applicants/:id/stage', ensureRecruiterRole, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const parsed = stageUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid stage update.' });
      return;
    }

    const existing = db
      .prepare(
        `SELECT ra.*, j.title AS job_title, c.name AS company_name
         FROM recruiter_applications ra
         JOIN jobs j ON j.id = ra.job_id
         JOIN companies c ON c.id = j.company_id
         WHERE ra.id = ? AND ra.recruiter_user_id = ?`,
      )
      .get(id, req.authUser!.id) as Record<string, unknown> | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const notes = parsed.data.recruiterNotes !== undefined ? parsed.data.recruiterNotes : String(existing.recruiter_notes ?? '');
    db.prepare(
      `UPDATE recruiter_applications SET stage = ?, recruiter_notes = ?, updated_at = ?
       WHERE id = ? AND recruiter_user_id = ?`,
    ).run(parsed.data.stage, notes, nowIso, id, req.authUser!.id);

    if (existing.stage !== parsed.data.stage) {
      createInAppNotification(db, {
        userId: Number(existing.applicant_user_id),
        jobId: Number(existing.job_id),
        eventType: 'application_stage_changed',
        title: `Application update: ${String(existing.job_title)}`,
        message: `${String(existing.company_name)} moved your application to ${parsed.data.stage}.`,
        dedupKey: `app_stage:${id}:${parsed.data.stage}:${nowIso.slice(0, 16)}`,
      });
    }

    const refreshed = db
      .prepare(
        `SELECT ra.*, j.title AS job_title, c.name AS company_name,
                u.full_name AS applicant_name,
                COALESCE(cd.candidate_headline, '') AS applicant_headline,
                COALESCE(cd.years_of_experience, '') AS years_of_experience,
                COALESCE(up.experience_level, '') AS experience_level,
                COALESCE(up.skills_json, '[]') AS skills_json
         FROM recruiter_applications ra
         JOIN jobs j ON j.id = ra.job_id
         JOIN companies c ON c.id = j.company_id
         JOIN users u ON u.id = ra.applicant_user_id
         LEFT JOIN candidate_dossier cd ON cd.user_id = ra.applicant_user_id
         LEFT JOIN user_profiles up ON up.user_id = ra.applicant_user_id
         WHERE ra.id = ? AND ra.recruiter_user_id = ?`,
      )
      .get(id, req.authUser!.id) as Record<string, unknown>;

    res.json({ applicant: mapApplicantRow(refreshed) });
  });

  // Protected PDF download/preview strictly scoped to applicant's own recruiter
  router.get('/recruiter/applicants/:id/resume-pdf', ensureRecruiterRole, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const appRow = db
      .prepare(
        `SELECT applicant_user_id, has_pdf_resume FROM recruiter_applications
         WHERE id = ? AND recruiter_user_id = ?`,
      )
      .get(id, req.authUser!.id) as { applicant_user_id: number; has_pdf_resume: number } | undefined;

    if (!appRow || !appRow.has_pdf_resume) {
      res.status(404).json({ error: 'No PDF resume was shared with this application.' });
      return;
    }

    const dossier = db
      .prepare(`SELECT master_resume_pdf_name, master_resume_pdf_blob FROM candidate_dossier WHERE user_id = ?`)
      .get(appRow.applicant_user_id) as { master_resume_pdf_name?: string; master_resume_pdf_blob?: Buffer | null } | undefined;

    if (!dossier?.master_resume_pdf_blob || !Buffer.isBuffer(dossier.master_resume_pdf_blob)) {
      res.status(404).json({ error: 'Applicant PDF resume is no longer available.' });
      return;
    }

    const safeName = (dossier.master_resume_pdf_name || 'candidate-resume.pdf').replace(/[^a-zA-Z0-9._ -]/g, '_');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');
    res.send(dossier.master_resume_pdf_blob);
  });

  // Talent Pool (Strictly privacy-gated: ONLY opted-in job seekers; NEVER leaks address, 10th/12th scores, or raw email)
  router.get('/recruiter/talent', ensureRecruiterRole, (req: AuthedRequest, res) => {
    const q = String(req.query.q ?? '').trim();
    const skill = String(req.query.skill ?? '').trim();
    const experience = String(req.query.experience ?? '').trim();
    const location = String(req.query.location ?? '').trim();
    const workplace = String(req.query.workplace ?? '').trim();
    const targetJobId = Number(req.query.jobId ?? 0);

    let jobCriteriaSkills: string[] = [];
    let jobCriteriaLoc = location;
    let jobCriteriaExp = experience;
    let jobCriteriaWorkplace = workplace;
    let jobCriteriaQuery = q;

    if (targetJobId > 0 && Number.isInteger(targetJobId)) {
      const targetJob = db
        .prepare(
          `SELECT id, title, location, workplace_type, experience_level FROM jobs
           WHERE id = ? AND posted_by_user_id = ? AND is_direct_post = 1`,
        )
        .get(targetJobId, req.authUser!.id) as
        | { id: number; title: string; location: string; workplace_type: WorkplaceType; experience_level: ExperienceLevel }
        | undefined;
      if (targetJob) {
        jobCriteriaSkills = (
          db.prepare(`SELECT skill FROM job_skills WHERE job_id = ?`).all(targetJob.id) as Array<{ skill: string }>
        ).map((s) => s.skill);
        if (!jobCriteriaQuery) jobCriteriaQuery = targetJob.title;
        if (!jobCriteriaLoc) jobCriteriaLoc = targetJob.location;
        if (!jobCriteriaExp || jobCriteriaExp === 'any') jobCriteriaExp = targetJob.experience_level;
        if (!jobCriteriaWorkplace || jobCriteriaWorkplace === 'any') jobCriteriaWorkplace = targetJob.workplace_type;
      }
    }

    const rows = db
      .prepare(
        `SELECT u.id AS user_id, u.full_name,
                COALESCE(up.preferred_titles_json, '[]') AS preferred_titles_json,
                COALESCE(up.experience_level, '') AS experience_level,
                COALESCE(up.preferred_locations_json, '[]') AS preferred_locations_json,
                COALESCE(up.workplace_preference, 'any') AS workplace_preference,
                COALESCE(up.skills_json, '[]') AS skills_json,
                cd.open_to_recruiters, cd.candidate_headline, cd.availability_status,
                cd.share_resume_with_recruiters, cd.years_of_experience,
                cd.linkedin_url, cd.github_url, cd.portfolio_url,
                cd.master_resume_text, cd.updated_at,
                CASE WHEN cd.master_resume_pdf_blob IS NOT NULL AND length(cd.master_resume_pdf_blob) > 0 THEN 1 ELSE 0 END AS has_pdf
         FROM users u
         JOIN candidate_dossier cd ON cd.user_id = u.id
         LEFT JOIN user_profiles up ON up.user_id = u.id
         WHERE cd.open_to_recruiters = 1
           AND cd.availability_status != 'not_looking'
           AND u.id != ?
         ORDER BY cd.updated_at DESC
         LIMIT 100`,
      )
      .all(req.authUser!.id) as Array<Record<string, unknown>>;

    const invitedRows = db
      .prepare(`SELECT candidate_user_id FROM recruiter_invites WHERE recruiter_user_id = ?`)
      .all(req.authUser!.id) as Array<{ candidate_user_id: number }>;
    const invitedSet = new Set(invitedRows.map((i) => i.candidate_user_id));

    const reqSkills = skill
      ? normalizeSkillList(skill.split(',').concat(jobCriteriaSkills))
      : jobCriteriaSkills;

    const candidates: TalentCandidateRecord[] = [];
    for (const r of rows) {
      if (!isCandidateDiscoverable({
        open_to_recruiters: Number(r.open_to_recruiters),
        availability_status: String(r.availability_status ?? 'actively_looking'),
      })) {
        continue;
      }

      const preferredTitles = safeParseArray(String(r.preferred_titles_json));
      const skills = safeParseArray(String(r.skills_json));
      const preferredLocations = safeParseArray(String(r.preferred_locations_json));
      const expLevel = String(r.experience_level ?? '') as ExperienceLevel | '';
      const workplacePref = String(r.workplace_preference ?? 'any') as WorkplaceType | 'any';
      const headline = String(r.candidate_headline ?? '');
      const shareResume = Boolean(r.share_resume_with_recruiters);
      const rawResume = shareResume ? String(r.master_resume_text ?? '') : '';

      if (experience && experience !== 'any' && expLevel !== experience) continue;
      if (workplace && workplace !== 'any' && workplacePref !== 'any' && workplacePref !== workplace) continue;
      if (location && !preferredLocations.some((l) => l.toLowerCase().includes(location.toLowerCase()))) continue;
      if (skill) {
        const needle = skill.toLowerCase();
        const hasSkill =
          skills.some((s) => s.toLowerCase().includes(needle)) || rawResume.toLowerCase().includes(needle);
        if (!hasSkill) continue;
      }
      if (q) {
        const ql = q.toLowerCase();
        const hay = `${String(r.full_name)} ${headline} ${preferredTitles.join(' ')} ${skills.join(' ')} ${rawResume}`.toLowerCase();
        if (!hay.includes(ql)) continue;
      }

      const fit = computeCandidateJobFit(
        {
          preferredTitles,
          headline,
          skills,
          experienceLevel: expLevel,
          preferredLocations,
          workplacePreference: workplacePref,
          resumeText: rawResume,
        },
        {
          query: jobCriteriaQuery,
          skills: reqSkills,
          experienceLevel: (jobCriteriaExp || '') as ExperienceLevel | '',
          location: jobCriteriaLoc,
          workplaceType: (jobCriteriaWorkplace || '') as WorkplaceType | '',
        },
      );

      candidates.push({
        userId: Number(r.user_id),
        fullName: String(r.full_name || 'Candidate'),
        headline: headline || preferredTitles[0] || 'Open to new roles',
        preferredTitles,
        experienceLevel: expLevel,
        yearsOfExperience: String(r.years_of_experience ?? ''),
        preferredLocations,
        workplacePreference: workplacePref,
        skills,
        availabilityStatus: (String(r.availability_status ?? 'actively_looking') as AvailabilityStatus),
        hasResumePdf: shareResume && Boolean(r.has_pdf),
        resumeSummary: shareResume ? buildSafeResumeSummary(rawResume) : '',
        linkedinUrl: sanitizeHrefUrl(String(r.linkedin_url ?? '')),
        githubUrl: sanitizeHrefUrl(String(r.github_url ?? '')),
        portfolioUrl: sanitizeHrefUrl(String(r.portfolio_url ?? '')),
        matchScore: fit.score,
        matchedSkills: fit.matchedSkills,
        alreadyInvited: invitedSet.has(Number(r.user_id)),
        updatedAt: r.updated_at ? String(r.updated_at) : null,
      });
    }

    candidates.sort((a, b) => (b.matchScore ?? 0) - (a.matchScore ?? 0));
    res.json({ candidates });
  });

  // Recruiter Outreach Invites
  router.get('/recruiter/invites', ensureRecruiterRole, (req: AuthedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT ri.*, u.full_name AS recruiter_name,
                cu.full_name AS candidate_name,
                CASE WHEN ri.status = 'accepted' THEN cu.email ELSE NULL END AS candidate_email,
                COALESCE(cd.candidate_headline, '') AS candidate_headline
         FROM recruiter_invites ri
         JOIN users u ON u.id = ri.recruiter_user_id
         JOIN users cu ON cu.id = ri.candidate_user_id
         LEFT JOIN candidate_dossier cd ON cd.user_id = ri.candidate_user_id
         WHERE ri.recruiter_user_id = ?
         ORDER BY ri.created_at DESC`,
      )
      .all(req.authUser!.id) as Array<Record<string, unknown>>;

    const invites: RecruiterInviteRecord[] = rows.map((r) => ({
      id: Number(r.id),
      recruiterUserId: Number(r.recruiter_user_id),
      recruiterName: String(r.recruiter_name),
      candidateUserId: Number(r.candidate_user_id),
      candidateName: String(r.candidate_name),
      candidateHeadline: String(r.candidate_headline ?? ''),
      jobId: r.job_id ? Number(r.job_id) : null,
      roleTitle: String(r.role_title),
      companyName: String(r.company_name),
      message: String(r.message),
      status: String(r.status) as InviteStatus,
      candidateReply: String(r.candidate_reply ?? ''),
      candidateEmail: r.candidate_email ? String(r.candidate_email) : undefined,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));

    res.json({ invites });
  });

  router.post('/recruiter/invites', ensureRecruiterRole, (req: AuthedRequest, res) => {
    const parsed = inviteCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid invite details.' });
      return;
    }

    const d = parsed.data;
    if (d.candidateUserId === req.authUser!.id) {
      res.status(400).json({ error: 'You cannot invite yourself.' });
      return;
    }

    const cand = db
      .prepare(`SELECT open_to_recruiters, availability_status FROM candidate_dossier WHERE user_id = ?`)
      .get(d.candidateUserId) as { open_to_recruiters: number; availability_status: string } | undefined;

    if (!cand || !isCandidateDiscoverable(cand)) {
      res.status(403).json({ error: 'This candidate is not currently open to recruiter outreach.' });
      return;
    }

    const recProfile = getRecruiterProfile(req.authUser!.id);
    const companyName = recProfile.companyName || getUserById(req.authUser!.id)?.fullName || 'Hiring Team';

    if (d.jobId) {
      const ownJob = db
        .prepare(`SELECT id FROM jobs WHERE id = ? AND posted_by_user_id = ? AND is_direct_post = 1`)
        .get(d.jobId, req.authUser!.id);
      if (!ownJob) {
        res.status(404).json({ error: 'Selected job posting not found.' });
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const ins = db
      .prepare(
        `INSERT INTO recruiter_invites (
          recruiter_user_id, candidate_user_id, job_id, role_title, company_name, message, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      )
      .run(
        req.authUser!.id,
        d.candidateUserId,
        d.jobId ?? null,
        d.roleTitle,
        companyName,
        d.message,
        nowIso,
        nowIso,
      );

    createInAppNotification(db, {
      userId: d.candidateUserId,
      jobId: d.jobId ?? null,
      eventType: 'recruiter_invite',
      title: `Interview invite from ${companyName}`,
      message: `${companyName} reached out about ${d.roleTitle}.`,
      dedupKey: `rec_invite:${Number(ins.lastInsertRowid)}`,
    });

    res.status(201).json({ id: Number(ins.lastInsertRowid), ok: true });
  });

  return router;
}
