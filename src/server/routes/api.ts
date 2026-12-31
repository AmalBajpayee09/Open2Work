import express, { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import type Database from 'better-sqlite3';
import {
  createRateLimiter,
  generateSecureToken,
  hashPassword,
  hashToken,
  sanitizeHrefUrl,
  signAccessToken,
  validateSafeExternalUrl,
  verifyAccessToken,
  verifyPassword,
} from '../auth/security';
import { profileReader, refreshUserMatches, upgradeEligibilityMatches } from '../pipeline/subscriptions';
import { checkEligibility } from '../pipeline/eligibility';
import { minimumYears } from '../pipeline/recovery';
import { buildSourceUrl } from '../crawler/adapters';
import {
  isCrawlerBusy,
  recomputeMatchesForSubscription,
  runCrawlBatch,
  runCrawlForSource,
} from '../crawler/engine';
import { classifyJobHybridAI } from '../pipeline/classifier';
import {
  getCandidateDossier,
  getCustomAnswers,
  upsertCustomAnswer,
} from '../agent/dossier';
import {
  confirmManualPortalSubmit,
  countSubmittedToday,
  enqueueAndRunApplicationAgent,
  getApplicationById,
  listUserApplications,
  processApplicationAgent,
  submitUserAnswersAndResume,
} from '../agent/applicationAgent';
import { getGeminiAvailability } from '../agent/resumeTailor';
import { extractTextFromPdfBuffer } from '../agent/pdfResumeParser';
import { realtimeHub } from '../realtime/events';
import { createRecruiterRouter } from './recruiter';
import type {
  AccountRole,
  AgentOverviewStats,
  ApplicantStage,
  AtsProvider,
  Company,
  JobRecord,
  NotificationItem,
  Subscription,
  User,
  WorkspaceMode,
} from '../../shared/types';

interface AuthedRequest extends Request {
  authUser?: {
    id: number;
    email: string;
    isAdmin: boolean;
  };
}

const REFRESH_COOKIE_NAME = 'o2w_refresh';
const REFRESH_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days

function safeParseJsonArray(raw: string | null | undefined): string[] {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function setRefreshCookie(res: Response, token: string): void {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/api/v1/auth',
    maxAge: REFRESH_TTL_MS,
  } as Record<string, unknown>);
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/api/v1/auth',
  } as Record<string, unknown>);
}

function verifyCsrfHeader(req: Request): boolean {
  const xrw = req.headers['x-requested-with'];
  if (xrw === 'XMLHttpRequest') return true;
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '') as string;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      return originHost === host;
    } catch {
      return false;
    }
  }
  return false;
}

const registerSchema = z.object({
  email: z.string().trim().email().max(180),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  fullName: z.string().trim().min(1, 'Full name is required').max(120),
  accountRole: z.enum(['job_seeker', 'recruiter', 'both']).default('job_seeker'),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(180),
  password: z.string().min(1).max(128),
});

const profileSchema = z.object({
  fullName: z.string().trim().min(1).max(120).optional(),
  preferredTitles: z.array(z.string().trim().min(1).max(100)).max(15).default([]),
  experienceLevel: z.enum(['', 'intern', 'entry', 'mid', 'senior', 'staff', 'lead', 'unspecified']).default(''),
  preferredLocations: z.array(z.string().trim().min(1).max(100)).max(15).default([]),
  workplacePreference: z.enum(['any', 'remote', 'hybrid', 'onsite', 'unspecified']).default('any'),
  preferredCompanies: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
  skills: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  employmentType: z.enum(['any', 'full_time', 'part_time', 'contract', 'internship', 'unspecified']).default('any'),
  notificationFrequency: z.enum(['instant', 'digest_30m', 'daily', 'weekly']).default('instant'),
  completeOnboarding: z.boolean().optional(),
  createInitialSubscription: z.boolean().optional(),
});

const subscriptionSchema = z.object({
  roleTitle: z.string().trim().min(2, 'Role title is required').max(120),
  altTitleKeywords: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  includeKeywords: z.array(z.string().trim().min(1).max(80)).max(25).default([]),
  excludeKeywords: z.array(z.string().trim().min(1).max(80)).max(25).default([]),
  preferredLocations: z.array(z.string().trim().min(1).max(80)).max(15).default([]),
  workplacePreference: z.enum(['any', 'remote', 'hybrid', 'onsite', 'unspecified']).default('any'),
  experienceLevel: z.enum(['any', 'intern', 'entry', 'mid', 'senior', 'staff', 'lead', 'unspecified']).default('any'),
  preferredCompanies: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  excludedCompanies: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  employmentType: z.enum(['any', 'full_time', 'part_time', 'contract', 'internship', 'unspecified']).default('any'),
  minMatchScore: z.number().int().min(10).max(100).default(50),
  notifyChannels: z
    .object({
      inApp: z.boolean().default(true),
      email: z.boolean().default(true),
      browserPush: z.boolean().default(false),
    })
    .default({ inApp: true, email: true, browserPush: false }),
  notifyFrequency: z.enum(['instant', 'digest_30m', 'daily', 'weekly']).default('instant'),
  notifyScope: z.enum(['new_only', 'new_and_updated']).default('new_and_updated'),
  isActive: z.boolean().default(true),
});

const companySchema = z.object({
  name: z.string().trim().min(2).max(120),
  website: z.string().trim().url(),
  careerPageUrl: z.string().trim().url(),
  atsProvider: z.enum(['greenhouse', 'lever', 'ashby', 'workday', 'custom', 'direct']),
  atsIdentifier: z.string().trim().min(1).max(120),
  sourceUrl: z.string().trim().optional(),
  monitoringFrequencyMinutes: z.number().int().min(5).max(1440).default(15),
  isActive: z.boolean().default(true),
});

export function createApiRouter(db: Database.Database): Router {
  upgradeEligibilityMatches(db);
  const router = Router();
  const authRateLimit = createRateLimiter({ windowMs: 60_000, maxRequests: 40 });
  const crawlRateLimit = createRateLimiter({ windowMs: 60_000, maxRequests: 15 });

  function asyncHandler(
    fn: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<void>,
  ) {
    return (req: AuthedRequest, res: Response, next: NextFunction): void => {
      Promise.resolve(fn(req, res, next)).catch(next);
    };
  }

  function getUserById(userId: number): User | null {
    const row = db
      .prepare(
        `SELECT u.id, u.email, u.full_name, u.email_verified, u.onboarding_completed, u.created_at,
                COALESCE(u.account_role, 'job_seeker') AS account_role,
                COALESCE(u.active_workspace, 'seeker') AS active_workspace,
                CASE WHEN au.user_id IS NOT NULL THEN 1 ELSE 0 END AS is_admin
         FROM users u
         LEFT JOIN admin_users au ON au.user_id = u.id
         WHERE u.id = ?`,
      )
      .get(userId) as
      | {
          id: number;
          email: string;
          full_name: string;
          email_verified: number;
          onboarding_completed: number;
          created_at: string;
          account_role: AccountRole;
          active_workspace: WorkspaceMode;
          is_admin: number;
        }
      | undefined;
    if (!row) return null;
    const role: AccountRole =
      row.account_role === 'recruiter' || row.account_role === 'both' ? row.account_role : 'job_seeker';
    const workspace: WorkspaceMode =
      row.active_workspace === 'recruiter' && (role === 'recruiter' || role === 'both') ? 'recruiter' : 'seeker';
    return {
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      emailVerified: Boolean(row.email_verified),
      isAdmin: Boolean(row.is_admin),
      accountRole: role,
      activeWorkspace: workspace,
      onboardingCompleted: Boolean(row.onboarding_completed),
      createdAt: row.created_at,
    };
  }

  function issueSession(user: User, res: Response): string {
    const accessToken = signAccessToken({ id: user.id, email: user.email, isAdmin: user.isAdmin });
    const rawRefresh = generateSecureToken(32);
    const expiresAt = new Date(Date.now() + REFRESH_TTL_MS).toISOString();
    db.prepare(`INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)`).run(
      user.id,
      hashToken(rawRefresh),
      expiresAt,
    );
    setRefreshCookie(res, rawRefresh);
    return accessToken;
  }

  function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction): void {
    const header = req.headers.authorization;
    if (header && header.startsWith('Bearer ')) {
      const payload = verifyAccessToken(header.slice(7).trim());
      if (payload) {
        const user = getUserById(payload.sub);
        if (user) {
          req.authUser = { id: user.id, email: user.email, isAdmin: user.isAdmin };
        }
      }
    }
    next();
  }

  function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
    optionalAuth(req, res, () => {
      if (!req.authUser) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      next();
    });
  }

  function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
    requireAuth(req, res, () => {
      if (!req.authUser?.isAdmin) {
        res.status(403).json({ error: 'Administrator privileges required.' });
        return;
      }
      next();
    });
  }

  function writeAudit(actorUserId: number | null, action: string, targetType: string, targetId?: string, meta?: Record<string, unknown>) {
    db.prepare(
      `INSERT INTO audit_logs (actor_user_id, action, target_type, target_id, metadata_json) VALUES (?, ?, ?, ?, ?)`,
    ).run(actorUserId, action, targetType, targetId ?? null, JSON.stringify(meta ?? {}));
  }

  // Health & Public Metrics
  router.get('/health', (_req, res) => {
    const jobsCount = (db.prepare(`SELECT COUNT(*) AS c FROM jobs`).get() as { c: number }).c;
    res.json({
      status: 'ok',
      service: 'open2work-api',
      timestamp: new Date().toISOString(),
      database: 'connected',
      crawlerBusy: isCrawlerBusy(),
      indexedJobs: jobsCount,
    });
  });

  router.get('/public/metrics', (_req, res) => {
    const trackedCompanies = (db.prepare(`SELECT COUNT(*) AS c FROM companies WHERE is_active = 1`).get() as { c: number }).c;
    const activeSources = (db.prepare(`SELECT COUNT(*) AS c FROM job_sources WHERE is_active = 1`).get() as { c: number }).c;
    const discoveredJobs = (db.prepare(`SELECT COUNT(*) AS c FROM jobs WHERE status != 'closed'`).get() as { c: number }).c;
    const jobsDiscoveredToday = (
      db
        .prepare(`SELECT COUNT(*) AS c FROM jobs WHERE first_seen_at >= strftime('%Y-%m-%dT00:00:00.000Z', 'now')`)
        .get() as { c: number }
    ).c;
    const lastScan = db
      .prepare(`SELECT MAX(last_successful_scan_at) AS last_scan FROM job_sources`)
      .get() as { last_scan: string | null };

    res.json({
      trackedCompanies,
      activeSources,
      discoveredJobs,
      jobsDiscoveredToday,
      lastSuccessfulScanAt: lastScan.last_scan,
      supportedAdapters: ['Greenhouse', 'Lever', 'Ashby', 'Workday'],
    });
  });

  // Authentication Routes
  router.post('/auth/register', authRateLimit, (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid registration payload.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const existing = db.prepare(`SELECT id FROM users WHERE email = ?`).get(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const passwordHash = hashPassword(parsed.data.password);
    const verificationToken = generateSecureToken(24);

    const accountRole = parsed.data.accountRole;
    const activeWorkspace: WorkspaceMode = accountRole === 'recruiter' ? 'recruiter' : 'seeker';

    const insertResult = db
      .prepare(
        `INSERT INTO users (email, password_hash, full_name, email_verified, email_verification_token_hash, onboarding_completed, account_role, active_workspace)
         VALUES (?, ?, ?, 0, ?, 0, ?, ?)`,
      )
      .run(email, passwordHash, parsed.data.fullName, hashToken(verificationToken), accountRole, activeWorkspace);

    const userId = Number(insertResult.lastInsertRowid);
    db.prepare(`INSERT OR IGNORE INTO user_profiles (user_id) VALUES (?)`).run(userId);
    db.prepare(`INSERT OR IGNORE INTO notification_preferences (user_id) VALUES (?)`).run(userId);

    const user = getUserById(userId)!;
    const accessToken = issueSession(user, res);
    writeAudit(user.id, 'user.register', 'user', String(user.id));

    res.status(201).json({
      user,
      accessToken,
      // Provided in local outbox mode so users can verify email without external SMTP configured
      localVerificationToken: (process.env.EMAIL_PROVIDER ?? 'local') === 'local' ? verificationToken : undefined,
    });
  });

  router.post('/auth/login', authRateLimit, (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a valid email and password.' });
      return;
    }
    const email = parsed.data.email.toLowerCase();
    const row = db
      .prepare(`SELECT id, password_hash FROM users WHERE email = ?`)
      .get(email) as { id: number; password_hash: string } | undefined;

    if (!row || !verifyPassword(parsed.data.password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user = getUserById(row.id)!;
    const accessToken = issueSession(user, res);
    writeAudit(user.id, 'user.login', 'user', String(user.id));

    res.json({ user, accessToken });
  });

  router.post('/auth/refresh', (req, res) => {
    if (!verifyCsrfHeader(req)) {
      res.status(403).json({ error: 'Invalid session refresh request.' });
      return;
    }
    const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    if (!rawCookie) {
      res.status(200).json({ authenticated: false, user: null, accessToken: null });
      return;
    }

    const tokenHash = hashToken(rawCookie);
    const tokenRow = db
      .prepare(`SELECT id, user_id, expires_at, revoked_at FROM refresh_tokens WHERE token_hash = ?`)
      .get(tokenHash) as { id: number; user_id: number; expires_at: string; revoked_at: string | null } | undefined;

    if (!tokenRow || tokenRow.revoked_at || new Date(tokenRow.expires_at).getTime() < Date.now()) {
      clearRefreshCookie(res);
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
      return;
    }

    // Rotate refresh token
    db.prepare(`UPDATE refresh_tokens SET revoked_at = ? WHERE id = ?`).run(new Date().toISOString(), tokenRow.id);
    const user = getUserById(tokenRow.user_id);
    if (!user) {
      clearRefreshCookie(res);
      res.status(401).json({ error: 'User not found.' });
      return;
    }

    const accessToken = issueSession(user, res);
    res.json({ user, accessToken });
  });

  router.post('/auth/logout', (req, res) => {
    const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    if (rawCookie) {
      db.prepare(`UPDATE refresh_tokens SET revoked_at = ? WHERE token_hash = ?`).run(
        new Date().toISOString(),
        hashToken(rawCookie),
      );
    }
    clearRefreshCookie(res);
    res.json({ ok: true });
  });

  router.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const user = getUserById(req.authUser!.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ user });
  });

  router.post('/auth/verify-email', (req, res) => {
    const token = String(req.body?.token ?? '').trim();
    if (!token) {
      res.status(400).json({ error: 'Verification token is required.' });
      return;
    }
    const row = db
      .prepare(`SELECT id FROM users WHERE email_verification_token_hash = ?`)
      .get(hashToken(token)) as { id: number } | undefined;

    if (!row) {
      res.status(400).json({ error: 'Invalid or already used verification token.' });
      return;
    }
    db.prepare(
      `UPDATE users SET email_verified = 1, email_verification_token_hash = NULL, updated_at = ? WHERE id = ?`,
    ).run(new Date().toISOString(), row.id);
    res.json({ ok: true, user: getUserById(row.id) });
  });

  router.post('/auth/forgot-password', authRateLimit, (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    if (!email) {
      res.status(400).json({ error: 'Email is required.' });
      return;
    }
    const row = db.prepare(`SELECT id FROM users WHERE email = ?`).get(email) as { id: number } | undefined;
    let localResetToken: string | undefined;
    if (row) {
      const token = generateSecureToken(24);
      const expiresAt = new Date(Date.now() + 1000 * 60 * 30).toISOString();
      db.prepare(
        `UPDATE users SET password_reset_token_hash = ?, password_reset_expires_at = ?, updated_at = ? WHERE id = ?`,
      ).run(hashToken(token), expiresAt, new Date().toISOString(), row.id);
      if ((process.env.EMAIL_PROVIDER ?? 'local') === 'local') {
        localResetToken = token;
      }
    }
    res.json({
      ok: true,
      message: 'If an account matches that email, a password reset link has been issued.',
      localResetToken,
    });
  });

  router.post('/auth/reset-password', authRateLimit, (req, res) => {
    const token = String(req.body?.token ?? '').trim();
    const newPassword = String(req.body?.password ?? '');
    if (!token || newPassword.length < 8) {
      res.status(400).json({ error: 'Valid reset token and password (8+ chars) are required.' });
      return;
    }
    const row = db
      .prepare(`SELECT id, password_reset_expires_at FROM users WHERE password_reset_token_hash = ?`)
      .get(hashToken(token)) as { id: number; password_reset_expires_at: string | null } | undefined;

    if (!row || !row.password_reset_expires_at || new Date(row.password_reset_expires_at).getTime() < Date.now()) {
      res.status(400).json({ error: 'Reset token is invalid or expired.' });
      return;
    }

    db.prepare(
      `UPDATE users SET password_hash = ?, password_reset_token_hash = NULL, password_reset_expires_at = NULL, updated_at = ? WHERE id = ?`,
    ).run(hashPassword(newPassword), new Date().toISOString(), row.id);
    res.json({ ok: true, message: 'Password updated. You can now sign in.' });
  });

  // Admin Bootstrap / Claim (SecureCoder compliant: env passcode OR atomic first-run claim)
  router.get('/auth/admin-status', requireAuth, (req: AuthedRequest, res) => {
    const envPasscodeSet = Boolean(process.env.ADMIN_PASSCODE?.trim());
    const adminCount = (db.prepare(`SELECT COUNT(*) AS c FROM admin_users`).get() as { c: number }).c;
    const claimedHash = db.prepare(`SELECT value FROM app_config WHERE key = 'admin_passcode_hash'`).get() as
      | { value: string }
      | undefined;

    res.json({
      isAdmin: req.authUser!.isAdmin,
      hasAnyAdmin: adminCount > 0,
      requiresPasscode: envPasscodeSet || Boolean(claimedHash),
      canBootstrapFirstAdmin: !envPasscodeSet && !claimedHash && adminCount === 0,
    });
  });

  router.post('/auth/claim-admin', requireAuth, authRateLimit, (req: AuthedRequest, res) => {
    const passcode = String(req.body?.passcode ?? '').trim();
    if (passcode.length < 8) {
      res.status(400).json({ error: 'Admin passcode must be at least 8 characters.' });
      return;
    }

    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    if (envPasscode) {
      // Constant-time compare against env secret
      const expectedHash = hashToken(envPasscode);
      const actualHash = hashToken(passcode);
      if (expectedHash !== actualHash) {
        res.status(403).json({ error: 'Invalid administrator passcode.' });
        return;
      }
      db.prepare(`INSERT OR IGNORE INTO admin_users (user_id, role) VALUES (?, 'super_admin')`).run(req.authUser!.id);
    } else {
      const existingClaim = db
        .prepare(`SELECT value FROM app_config WHERE key = 'admin_passcode_hash'`)
        .get() as { value: string } | undefined;

      if (!existingClaim) {
        // Atomic first-run claim
        const stored = hashPassword(passcode);
        const claimTx = db.transaction(() => {
          const recheck = db.prepare(`SELECT value FROM app_config WHERE key = 'admin_passcode_hash'`).get();
          if (recheck) {
            throw new Error('ALREADY_CLAIMED');
          }
          db.prepare(`INSERT INTO app_config (key, value) VALUES ('admin_passcode_hash', ?)`).run(stored);
          db.prepare(`INSERT OR IGNORE INTO admin_users (user_id, role) VALUES (?, 'super_admin')`).run(
            req.authUser!.id,
          );
        });
        try {
          claimTx();
        } catch {
          res.status(409).json({ error: 'Admin setup was already claimed. Enter the configured passcode.' });
          return;
        }
      } else {
        if (!verifyPassword(passcode, existingClaim.value)) {
          res.status(403).json({ error: 'Invalid administrator passcode.' });
          return;
        }
        db.prepare(`INSERT OR IGNORE INTO admin_users (user_id, role) VALUES (?, 'admin')`).run(req.authUser!.id);
      }
    }

    const updatedUser = getUserById(req.authUser!.id)!;
    const accessToken = signAccessToken({
      id: updatedUser.id,
      email: updatedUser.email,
      isAdmin: updatedUser.isAdmin,
    });
    writeAudit(updatedUser.id, 'admin.claim', 'user', String(updatedUser.id));
    res.json({ user: updatedUser, accessToken });
  });

  // Profile & Onboarding
  router.get('/profile', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.authUser!.id;
    const user = getUserById(userId)!;
    const row = db.prepare(`SELECT * FROM user_profiles WHERE user_id = ?`).get(userId) as
      | {
          preferred_titles_json: string;
          experience_level: string;
          preferred_locations_json: string;
          workplace_preference: string;
          preferred_companies_json: string;
          skills_json: string;
          employment_type: string;
          notification_frequency: string;
        }
      | undefined;

    res.json({
      profile: {
        userId,
        fullName: user.fullName,
        preferredTitles: safeParseJsonArray(row?.preferred_titles_json),
        experienceLevel: row?.experience_level ?? '',
        preferredLocations: safeParseJsonArray(row?.preferred_locations_json),
        workplacePreference: row?.workplace_preference ?? 'any',
        preferredCompanies: safeParseJsonArray(row?.preferred_companies_json),
        skills: safeParseJsonArray(row?.skills_json),
        employmentType: row?.employment_type ?? 'any',
        notificationFrequency: row?.notification_frequency ?? 'instant',
      },
    });
  });

  router.put('/profile', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = profileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid profile data.' });
      return;
    }

    const userId = req.authUser!.id;
    const d = parsed.data;
    const nowIso = new Date().toISOString();

    if (d.fullName) {
      db.prepare(`UPDATE users SET full_name = ?, updated_at = ? WHERE id = ?`).run(d.fullName, nowIso, userId);
    }
    if (d.completeOnboarding) {
      db.prepare(`UPDATE users SET onboarding_completed = 1, updated_at = ? WHERE id = ?`).run(nowIso, userId);
    }

    db.prepare(
      `INSERT INTO user_profiles (
        user_id, preferred_titles_json, experience_level, preferred_locations_json, workplace_preference,
        preferred_companies_json, skills_json, employment_type, notification_frequency, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        preferred_titles_json = excluded.preferred_titles_json,
        experience_level = excluded.experience_level,
        preferred_locations_json = excluded.preferred_locations_json,
        workplace_preference = excluded.workplace_preference,
        preferred_companies_json = excluded.preferred_companies_json,
        skills_json = excluded.skills_json,
        employment_type = excluded.employment_type,
        notification_frequency = excluded.notification_frequency,
        updated_at = excluded.updated_at`,
    ).run(
      userId,
      JSON.stringify(d.preferredTitles),
      d.experienceLevel,
      JSON.stringify(d.preferredLocations),
      d.workplacePreference,
      JSON.stringify(d.preferredCompanies),
      JSON.stringify(d.skills),
      d.employmentType,
      d.notificationFrequency,
      nowIso,
    );

    db.prepare(
      `UPDATE notification_preferences SET frequency = ?, updated_at = ? WHERE user_id = ?`,
    ).run(d.notificationFrequency, nowIso, userId);

    // Optionally seed initial subscription(s) from onboarding selections if user has none yet
    if (d.createInitialSubscription && d.preferredTitles.length > 0) {
      const existingSubs = (
        db.prepare(`SELECT COUNT(*) AS c FROM subscriptions WHERE user_id = ?`).get(userId) as { c: number }
      ).c;
      if (existingSubs === 0) {
        const primaryTitle = d.preferredTitles[0];
        const altTitles = d.preferredTitles.slice(1);
        const expLevel = d.experienceLevel || 'any';
        const excludeKws = expLevel === 'entry' ? ['Senior', 'Staff', 'Principal', 'Director', 'Manager'] : [];
        const ins = db
          .prepare(
            `INSERT INTO subscriptions (
              user_id, role_title, alt_title_keywords_json, include_keywords_json, exclude_keywords_json,
              preferred_locations_json, workplace_preference, experience_level, preferred_companies_json,
              employment_type, min_match_score, notify_frequency
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 45, ?)`,
          )
          .run(
            userId,
            primaryTitle,
            JSON.stringify(altTitles),
            JSON.stringify(d.skills),
            JSON.stringify(excludeKws),
            JSON.stringify(d.preferredLocations),
            d.workplacePreference,
            expLevel,
            JSON.stringify(d.preferredCompanies),
            d.employmentType,
            d.notificationFrequency,
          );
        try {
          await recomputeMatchesForSubscription(db, Number(ins.lastInsertRowid));
        } catch (err) {
          console.error('[Open2Work.ai] Initial subscription matching warning:', err);
        }
      }
    }

    res.json({ ok: true, user: getUserById(userId) });
  }));

  // Helper to hydrate JobRecord list for a user
  function hydrateJobRows(
    rows: Array<Record<string, unknown>>,
    userId?: number,
  ): JobRecord[] {
    if (rows.length === 0) return [];
    const jobIds = rows.map((r) => Number(r.id));
    const placeholders = jobIds.map(() => '?').join(',');

    const catRows = db
      .prepare(
        `SELECT jcm.job_id, jc.name FROM job_category_mappings jcm
         JOIN job_categories jc ON jc.id = jcm.category_id
         WHERE jcm.job_id IN (${placeholders})`,
      )
      .all(...jobIds) as Array<{ job_id: number; name: string }>;

    const skillRows = db
      .prepare(`SELECT job_id, skill FROM job_skills WHERE job_id IN (${placeholders})`)
      .all(...jobIds) as Array<{ job_id: number; skill: string }>;

    const profile = userId ? profileReader(db)(userId) : undefined;
    const savedSet = new Set<number>();
    const matchMap = new Map<number, { score: number; reasons: string[] }>();
    const directAppliedMap = new Map<number, ApplicantStage>();

    if (userId) {
      const savedRows = db
        .prepare(`SELECT job_id FROM user_saved_jobs WHERE user_id = ? AND job_id IN (${placeholders})`)
        .all(userId, ...jobIds) as Array<{ job_id: number }>;
      for (const s of savedRows) savedSet.add(s.job_id);

      const matchRows = db
        .prepare(
          `SELECT job_id, MAX(match_score) AS best_score, match_reasons_json
           FROM user_job_matches
           WHERE user_id = ? AND job_id IN (${placeholders})
           GROUP BY job_id`,
        )
        .all(userId, ...jobIds) as Array<{ job_id: number; best_score: number; match_reasons_json: string }>;
      for (const m of matchRows) {
        matchMap.set(m.job_id, {
          score: m.best_score,
          reasons: safeParseJsonArray(m.match_reasons_json),
        });
      }

      const appliedRows = db
        .prepare(
          `SELECT job_id, stage FROM recruiter_applications
           WHERE applicant_user_id = ? AND job_id IN (${placeholders})`,
        )
        .all(userId, ...jobIds) as Array<{ job_id: number; stage: ApplicantStage }>;
      for (const a of appliedRows) {
        directAppliedMap.set(a.job_id, a.stage);
      }
    }

    const catsByJob = new Map<number, string[]>();
    for (const c of catRows) {
      const arr = catsByJob.get(c.job_id) ?? [];
      arr.push(c.name);
      catsByJob.set(c.job_id, arr);
    }

    const skillsByJob = new Map<number, string[]>();
    for (const s of skillRows) {
      const arr = skillsByJob.get(s.job_id) ?? [];
      arr.push(s.skill);
      skillsByJob.set(s.job_id, arr);
    }

    const cutoff24h = Date.now() - 1000 * 60 * 60 * 24;

    return rows.map((r) => {
      const id = Number(r.id);
      const firstSeenMs = new Date(String(r.first_seen_at)).getTime();
      const match = matchMap.get(id);
      return {
        id,
        sourceId: Number(r.source_id),
        companyId: Number(r.company_id),
        companyName: String(r.company_name),
        companyWebsite: sanitizeHrefUrl(String(r.company_website)),
        atsProvider: String(r.ats_provider) as AtsProvider,
        externalJobId: String(r.external_job_id),
        title: String(r.title),
        location: String(r.location),
        department: String(r.department ?? ''),
        employmentType: String(r.employment_type) as JobRecord['employmentType'],
        workplaceType: String(r.workplace_type) as JobRecord['workplaceType'],
        description: String(r.description ?? ''),
        requirements: String(r.requirements ?? ''),
        salaryMin: r.salary_min !== null && r.salary_min !== undefined ? Number(r.salary_min) : null,
        salaryMax: r.salary_max !== null && r.salary_max !== undefined ? Number(r.salary_max) : null,
        currency: r.currency ? String(r.currency) : null,
        experienceLevel: String(r.experience_level) as JobRecord['experienceLevel'],
        applicationUrl: sanitizeHrefUrl(String(r.application_url)),
        sourceUrl: sanitizeHrefUrl(String(r.source_url)),
        postedAt: r.posted_at ? String(r.posted_at) : null,
        firstSeenAt: String(r.first_seen_at),
        lastSeenAt: String(r.last_seen_at),
        lastModifiedAt: String(r.last_modified_at),
        status: String(r.status) as JobRecord['status'],
        categories: catsByJob.get(id) ?? [],
        skills: skillsByJob.get(id) ?? [],
        matchScore: match?.score ?? null,
        matchReasons: match?.reasons ?? [],
        eligibility: userId ? checkEligibility(String(r.description ?? ''), String(r.location ?? ''), profile) : undefined,
        isSaved: savedSet.has(id),
        ...(r.watch_years !== undefined && {
          watchYears: r.watch_years === null ? null : Number(r.watch_years),
          minimumYears: minimumYears(String(r.description ?? '')),
        }),
        isNew: !Number.isNaN(firstSeenMs) && firstSeenMs >= cutoff24h,
        isUpdated: String(r.status) === 'updated',
        isDirectPost: Boolean(r.is_direct_post) || String(r.ats_provider) === 'direct',
        hasDirectApplied: directAppliedMap.has(id),
        directApplicationStage: directAppliedMap.get(id) ?? null,
      };
    });
  }

  // Jobs Endpoints
  router.get('/jobs/recent', optionalAuth, (req: AuthedRequest, res) => {
    const limit = Math.min(50, Math.max(1, Number(req.query.limit ?? 12)));
    const rows = db
      .prepare(
        `SELECT j.*, c.name AS company_name, c.website AS company_website, c.ats_provider
         FROM jobs j
         JOIN companies c ON c.id = j.company_id
         WHERE j.status != 'closed'
         ORDER BY j.first_seen_at DESC
         LIMIT ?`,
      )
      .all(limit) as Array<Record<string, unknown>>;

    res.json({ jobs: hydrateJobRows(rows, req.authUser?.id) });
  });

  router.get('/jobs', optionalAuth, (req: AuthedRequest, res) => {
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize ?? 20)));
    const offset = (page - 1) * pageSize;

    const q = String(req.query.q ?? '').trim();
    const company = String(req.query.company ?? '').trim();
    const location = String(req.query.location ?? '').trim();
    const role = String(req.query.role ?? '').trim();
    const experience = String(req.query.experience ?? '').trim();
    const workplace = String(req.query.workplace ?? '').trim();
    const employment = String(req.query.employment ?? '').trim();
    const statusFilter = String(req.query.status ?? '').trim();
    const verifiedOnly = String(req.query.verifiedPosting ?? '') === 'true';
    const directOnly = String(req.query.directOnly ?? '') === 'true';
    const minMatch = Number(req.query.minMatchScore ?? 0);
    const matchedOnly = String(req.query.matchedOnly ?? '') === 'true';
    const discoveredDays = Number(req.query.discoveredDays ?? 0);
    const postedDays = Number(req.query.postedDays ?? 0);
    const postedFrom = String(req.query.postedFrom ?? '').trim();
    const postedTo = String(req.query.postedTo ?? '').trim();
    const sortBy = String(req.query.sortBy ?? '').trim();

    const conditions: string[] = [`j.status != 'closed'`];
    const params: unknown[] = [];

    if (q) {
      const tokens = q.split(/\s+/).filter(Boolean).slice(0, 5);
      for (const token of tokens) {
        const like = `%${token}%`;
        conditions.push(
          `(j.title LIKE ? OR c.name LIKE ? OR j.location LIKE ? OR j.description LIKE ? OR EXISTS (SELECT 1 FROM job_skills js WHERE js.job_id = j.id AND js.skill LIKE ?))`,
        );
        params.push(like, like, like, like, like);
      }
    }
    if (company) {
      conditions.push(`c.name LIKE ?`);
      params.push(`%${company}%`);
    }
    if (location) {
      conditions.push(`j.location LIKE ?`);
      params.push(`%${location}%`);
    }
    if (role) {
      conditions.push(
        `EXISTS (SELECT 1 FROM job_category_mappings jcm JOIN job_categories jc ON jc.id = jcm.category_id WHERE jcm.job_id = j.id AND jc.name = ?)`,
      );
      params.push(role);
    }
    if (experience && experience !== 'any') {
      conditions.push(`j.experience_level = ?`);
      params.push(experience);
    }
    if (workplace && workplace !== 'any') {
      conditions.push(`j.workplace_type = ?`);
      params.push(workplace);
    }
    if (employment && employment !== 'any') {
      conditions.push(`j.employment_type = ?`);
      params.push(employment);
    }
    if (statusFilter === 'updated') {
      conditions.push(`j.status = 'updated'`);
    } else if (statusFilter === 'new') {
      conditions.push(`j.first_seen_at >= datetime('now', '-1 day')`);
    }
    if (verifiedOnly) {
      conditions.push(`j.posted_at IS NOT NULL`);
    }
    if (directOnly) {
      conditions.push(`j.is_direct_post = 1`);
    }
    if (discoveredDays > 0 && Number.isFinite(discoveredDays)) {
      conditions.push(`j.first_seen_at >= datetime('now', ?)`);
      params.push(`-${Math.min(365, Math.floor(discoveredDays))} days`);
    }
    if (postedDays > 0 && Number.isFinite(postedDays)) {
      conditions.push(`j.posted_at IS NOT NULL AND datetime(j.posted_at) >= datetime('now', ?)`);
      params.push(`-${Math.min(365, Math.floor(postedDays))} days`);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(postedFrom)) {
      conditions.push(`j.posted_at IS NOT NULL AND substr(j.posted_at, 1, 10) >= ?`);
      params.push(postedFrom);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(postedTo)) {
      conditions.push(`j.posted_at IS NOT NULL AND substr(j.posted_at, 1, 10) <= ?`);
      params.push(postedTo);
    }
    if (req.authUser && (matchedOnly || minMatch > 0)) {
      conditions.push(
        `EXISTS (SELECT 1 FROM user_job_matches ujm WHERE ujm.user_id = ? AND ujm.job_id = j.id AND ujm.match_score >= ?)`,
      );
      params.push(req.authUser.id, Math.max(0, minMatch));
    }

    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const total = (
      db
        .prepare(`SELECT COUNT(*) AS c FROM jobs j JOIN companies c ON c.id = j.company_id ${whereSql}`)
        .get(...params) as { c: number }
    ).c;

    const useMatchOrder = Boolean(req.authUser && (matchedOnly || minMatch > 0));
    const orderClauses: string[] = [];
    const orderParams: unknown[] = [];

    if (q) {
      orderClauses.push(`CASE WHEN j.title LIKE ? THEN 0 WHEN c.name LIKE ? THEN 1 ELSE 2 END ASC`);
      orderParams.push(`%${q}%`, `%${q}%`);
    }
    if (useMatchOrder) {
      orderClauses.push(
        `(SELECT COALESCE(MAX(match_score), 0) FROM user_job_matches ujm WHERE ujm.user_id = ? AND ujm.job_id = j.id) DESC`,
      );
      orderParams.push(req.authUser!.id);
    }
    if (sortBy === 'newest_posted') {
      orderClauses.push(`CASE WHEN j.posted_at IS NULL THEN 1 ELSE 0 END ASC`, `datetime(j.posted_at) DESC`, `j.first_seen_at DESC`);
    } else {
      orderClauses.push(`j.first_seen_at DESC`);
    }
    const orderBy = orderClauses.join(', ');

    const queryParams = [...params, ...orderParams, pageSize, offset];

    const rows = db
      .prepare(
        `SELECT j.*, c.name AS company_name, c.website AS company_website, c.ats_provider
         FROM jobs j
         JOIN companies c ON c.id = j.company_id
         ${whereSql}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`,
      )
      .all(...queryParams) as Array<Record<string, unknown>>;

    res.json({
      jobs: hydrateJobRows(rows, req.authUser?.id),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    });
  });

  router.get('/jobs/:id', optionalAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const row = db
      .prepare(
        `SELECT j.*, c.name AS company_name, c.website AS company_website, c.ats_provider
         FROM jobs j
         JOIN companies c ON c.id = j.company_id
         WHERE j.id = ?`,
      )
      .get(id) as Record<string, unknown> | undefined;

    if (!row) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }

    const versions = db
      .prepare(`SELECT id, version_number, change_summary, created_at FROM job_versions WHERE job_id = ? ORDER BY version_number DESC LIMIT 10`)
      .all(id);

    res.json({
      job: hydrateJobRows([row], req.authUser?.id)[0],
      versions,
    });
  });

  router.post('/jobs/:id/classify', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const job = db
      .prepare(`SELECT id, title, department, description, requirements FROM jobs WHERE id = ?`)
      .get(id) as { id: number; title: string; department: string; description: string; requirements: string } | undefined;

    if (!job) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }

    const allCats = db.prepare(`SELECT id, name FROM job_categories`).all() as Array<{ id: number; name: string }>;
    const result = await classifyJobHybridAI({
      title: job.title,
      department: job.department,
      description: job.description,
      requirements: job.requirements,
      allowedCategories: allCats.map((c) => c.name),
    });

    const catMap = new Map(allCats.map((c) => [c.name, c.id]));
    const insertCat = db.prepare(
      `INSERT OR REPLACE INTO job_category_mappings (job_id, category_id, confidence, classifier_layer) VALUES (?, ?, ?, ?)`,
    );
    const insertSkill = db.prepare(`INSERT OR IGNORE INTO job_skills (job_id, skill) VALUES (?, ?)`);

    const tx = db.transaction(() => {
      for (const cat of result.categories) {
        const catId = catMap.get(cat.name);
        if (catId) insertCat.run(job.id, catId, cat.confidence, result.layer);
      }
      for (const skill of result.skills) {
        insertSkill.run(job.id, skill);
      }
    });
    tx();

    res.json({ classification: result });
  }));

  // Subscriptions CRUD
  function hydrateSubscriptions(userId: number): Subscription[] {
    const rows = db
      .prepare(
        `SELECT s.*,
                (SELECT COUNT(*) FROM user_job_matches ujm JOIN jobs j ON j.id = ujm.job_id WHERE ujm.subscription_id = s.id AND j.status != 'closed') AS match_count
         FROM subscriptions s
         WHERE s.user_id = ?
         ORDER BY s.created_at DESC`,
      )
      .all(userId) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: Number(r.id),
      userId: Number(r.user_id),
      roleTitle: String(r.role_title),
      altTitleKeywords: safeParseJsonArray(String(r.alt_title_keywords_json)),
      includeKeywords: safeParseJsonArray(String(r.include_keywords_json)),
      excludeKeywords: safeParseJsonArray(String(r.exclude_keywords_json)),
      preferredLocations: safeParseJsonArray(String(r.preferred_locations_json)),
      workplacePreference: String(r.workplace_preference) as Subscription['workplacePreference'],
      experienceLevel: String(r.experience_level) as Subscription['experienceLevel'],
      preferredCompanies: safeParseJsonArray(String(r.preferred_companies_json)),
      excludedCompanies: safeParseJsonArray(String(r.excluded_companies_json)),
      employmentType: String(r.employment_type) as Subscription['employmentType'],
      minMatchScore: Number(r.min_match_score),
      notifyChannels: {
        inApp: Boolean(r.notify_in_app),
        email: Boolean(r.notify_email),
        browserPush: Boolean(r.notify_browser_push),
      },
      notifyFrequency: String(r.notify_frequency) as Subscription['notifyFrequency'],
      notifyScope: String(r.notify_scope) as Subscription['notifyScope'],
      isActive: Boolean(r.is_active),
      matchCount: Number(r.match_count ?? 0),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  router.get('/subscriptions', requireAuth, (req: AuthedRequest, res) => {
    res.json({ subscriptions: hydrateSubscriptions(req.authUser!.id) });
  });

  router.post('/subscriptions', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const parsed = subscriptionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid subscription data.' });
      return;
    }

    const d = parsed.data;
    const nowIso = new Date().toISOString();
    const ins = db
      .prepare(
        `INSERT INTO subscriptions (
          user_id, role_title, alt_title_keywords_json, include_keywords_json, exclude_keywords_json,
          preferred_locations_json, workplace_preference, experience_level, preferred_companies_json,
          excluded_companies_json, employment_type, min_match_score, notify_in_app, notify_email,
          notify_browser_push, notify_frequency, notify_scope, is_active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        req.authUser!.id,
        d.roleTitle,
        JSON.stringify(d.altTitleKeywords),
        JSON.stringify(d.includeKeywords),
        JSON.stringify(d.excludeKeywords),
        JSON.stringify(d.preferredLocations),
        d.workplacePreference,
        d.experienceLevel,
        JSON.stringify(d.preferredCompanies),
        JSON.stringify(d.excludedCompanies),
        d.employmentType,
        d.minMatchScore,
        d.notifyChannels.inApp ? 1 : 0,
        d.notifyChannels.email ? 1 : 0,
        d.notifyChannels.browserPush ? 1 : 0,
        d.notifyFrequency,
        d.notifyScope,
        d.isActive ? 1 : 0,
        nowIso,
        nowIso,
      );

    const subscriptionId = Number(ins.lastInsertRowid);
    const { matchedCount } = await recomputeMatchesForSubscription(db, subscriptionId);
    const created = hydrateSubscriptions(req.authUser!.id).find((s) => s.id === subscriptionId);
    res.status(201).json({ subscription: created, matchedCount });
  }));

  router.put('/subscriptions/:id', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare(`SELECT id FROM subscriptions WHERE id = ? AND user_id = ?`)
      .get(id, req.authUser!.id);
    if (!existing) {
      res.status(404).json({ error: 'Subscription not found.' });
      return;
    }

    const parsed = subscriptionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid subscription data.' });
      return;
    }

    const d = parsed.data;
    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE subscriptions SET
        role_title = ?, alt_title_keywords_json = ?, include_keywords_json = ?, exclude_keywords_json = ?,
        preferred_locations_json = ?, workplace_preference = ?, experience_level = ?, preferred_companies_json = ?,
        excluded_companies_json = ?, employment_type = ?, min_match_score = ?, notify_in_app = ?, notify_email = ?,
        notify_browser_push = ?, notify_frequency = ?, notify_scope = ?, is_active = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
    ).run(
      d.roleTitle,
      JSON.stringify(d.altTitleKeywords),
      JSON.stringify(d.includeKeywords),
      JSON.stringify(d.excludeKeywords),
      JSON.stringify(d.preferredLocations),
      d.workplacePreference,
      d.experienceLevel,
      JSON.stringify(d.preferredCompanies),
      JSON.stringify(d.excludedCompanies),
      d.employmentType,
      d.minMatchScore,
      d.notifyChannels.inApp ? 1 : 0,
      d.notifyChannels.email ? 1 : 0,
      d.notifyChannels.browserPush ? 1 : 0,
      d.notifyFrequency,
      d.notifyScope,
      d.isActive ? 1 : 0,
      nowIso,
      id,
      req.authUser!.id,
    );

    const { matchedCount } = await recomputeMatchesForSubscription(db, id);
    const updated = hydrateSubscriptions(req.authUser!.id).find((s) => s.id === id);
    res.json({ subscription: updated, matchedCount });
  }));

  router.patch('/subscriptions/:id/status', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const isActive = Boolean(req.body?.isActive);
    const result = db
      .prepare(`UPDATE subscriptions SET is_active = ?, updated_at = ? WHERE id = ? AND user_id = ?`)
      .run(isActive ? 1 : 0, new Date().toISOString(), id, req.authUser!.id);

    if (result.changes === 0) {
      res.status(404).json({ error: 'Subscription not found.' });
      return;
    }
    recomputeMatchesForSubscription(db, id);
    const updated = hydrateSubscriptions(req.authUser!.id).find((s) => s.id === id);
    res.json({ subscription: updated });
  }));

  router.delete('/subscriptions/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const result = db
      .prepare(`DELETE FROM subscriptions WHERE id = ? AND user_id = ?`)
      .run(id, req.authUser!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Subscription not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // Saved Jobs
  router.get('/saved-jobs', requireAuth, (req: AuthedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT j.*, c.name AS company_name, c.website AS company_website, c.ats_provider, usj.watch_years
         FROM user_saved_jobs usj
         JOIN jobs j ON j.id = usj.job_id
         JOIN companies c ON c.id = j.company_id
         WHERE usj.user_id = ?
         ORDER BY usj.created_at DESC`,
      )
      .all(req.authUser!.id) as Array<Record<string, unknown>>;

    res.json({ jobs: hydrateJobRows(rows, req.authUser!.id) });
  });

  router.patch('/saved-jobs/:jobId/watch', requireAuth, (req: AuthedRequest, res) => {
    const parsed = z.object({ years: z.number().int().min(0).max(60).nullable() }).safeParse(req.body);
    const jobId = Number(req.params.jobId);
    if (!parsed.success || !Number.isSafeInteger(jobId) || jobId <= 0) {
      res.status(400).json({ error: 'Choose a valid saved job and 0–60 whole years, or turn off alerts.' });
      return;
    }
    const result = db.prepare('UPDATE user_saved_jobs SET watch_years = ? WHERE user_id = ? AND job_id = ?')
      .run(parsed.data.years, req.authUser!.id, jobId);
    if (!result.changes) {
      res.status(404).json({ error: 'Save this job before enabling alerts.' });
      return;
    }
    res.json({ ok: true });
  });

  router.post('/saved-jobs/:jobId', requireAuth, (req: AuthedRequest, res) => {
    const jobId = Number(req.params.jobId);
    const exists = db.prepare(`SELECT id FROM jobs WHERE id = ?`).get(jobId);
    if (!exists) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }
    db.prepare(`INSERT OR IGNORE INTO user_saved_jobs (user_id, job_id) VALUES (?, ?)`).run(req.authUser!.id, jobId);
    res.status(201).json({ ok: true, jobId });
  });

  router.delete('/saved-jobs/:jobId', requireAuth, (req: AuthedRequest, res) => {
    const jobId = Number(req.params.jobId);
    db.prepare(`DELETE FROM user_saved_jobs WHERE user_id = ? AND job_id = ?`).run(req.authUser!.id, jobId);
    res.json({ ok: true, jobId });
  });

  // Notifications & Preferences
  router.get('/notifications', requireAuth, (req: AuthedRequest, res) => {
    const unreadOnly = String(req.query.unreadOnly ?? '') === 'true';
    const rows = db
      .prepare(
        `SELECT n.*, j.title AS job_title, CASE WHEN j.status != 'closed' THEN j.application_url END AS application_url, c.name AS company_name
         FROM notifications n
         LEFT JOIN jobs j ON j.id = n.job_id
         LEFT JOIN companies c ON c.id = j.company_id
         WHERE n.user_id = ? ${unreadOnly ? 'AND n.is_read = 0' : ''}
         ORDER BY n.created_at DESC
         LIMIT 60`,
      )
      .all(req.authUser!.id) as Array<Record<string, unknown>>;

    const notifications: NotificationItem[] = rows.map((r) => ({
      id: Number(r.id),
      userId: Number(r.user_id),
      jobId: r.job_id ? Number(r.job_id) : null,
      subscriptionId: r.subscription_id ? Number(r.subscription_id) : null,
      eventType: String(r.event_type) as NotificationItem['eventType'],
      title: String(r.title),
      message: String(r.message),
      matchScore: r.match_score !== null && r.match_score !== undefined ? Number(r.match_score) : null,
      isRead: Boolean(r.is_read),
      createdAt: String(r.created_at),
      jobTitle: r.job_title ? String(r.job_title) : undefined,
      companyName: r.company_name ? String(r.company_name) : undefined,
      applicationUrl: r.application_url ? sanitizeHrefUrl(String(r.application_url)) : undefined,
    }));

    const deliveries = db
      .prepare(
        `SELECT nd.id, nd.channel, nd.recipient, nd.status, nd.retry_count, nd.error_message, nd.sent_at, nd.created_at, n.title
         FROM notification_deliveries nd
         JOIN notifications n ON n.id = nd.notification_id
         WHERE n.user_id = ?
         ORDER BY nd.created_at DESC
         LIMIT 25`,
      )
      .all(req.authUser!.id);

    res.json({ notifications, deliveries });
  });

  router.patch('/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const result = db
      .prepare(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`)
      .run(id, req.authUser!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    res.json({ ok: true });
  });

  router.post('/notifications/read-all', requireAuth, (req: AuthedRequest, res) => {
    db.prepare(`UPDATE notifications SET is_read = 1 WHERE user_id = ?`).run(req.authUser!.id);
    res.json({ ok: true });
  });

  router.get('/notifications/preferences', requireAuth, (req: AuthedRequest, res) => {
    const row = db
      .prepare(`SELECT * FROM notification_preferences WHERE user_id = ?`)
      .get(req.authUser!.id) as Record<string, unknown> | undefined;

    res.json({
      preferences: {
        userId: req.authUser!.id,
        inAppEnabled: row ? Boolean(row.in_app_enabled) : true,
        emailEnabled: row ? Boolean(row.email_enabled) : true,
        browserPushEnabled: row ? Boolean(row.browser_push_enabled) : false,
        frequency: (row?.frequency as string) ?? 'instant',
        scope: (row?.scope as string) ?? 'new_and_updated',
        repeatNotifications: row ? Boolean(row.repeat_notifications) : false,
      },
    });
  });

  router.put('/notifications/preferences', requireAuth, (req: AuthedRequest, res) => {
    const prefSchema = z.object({
      inAppEnabled: z.boolean(),
      emailEnabled: z.boolean(),
      browserPushEnabled: z.boolean(),
      frequency: z.enum(['instant', 'digest_30m', 'daily', 'weekly']),
      scope: z.enum(['new_only', 'new_and_updated']),
      repeatNotifications: z.boolean(),
    });
    const parsed = prefSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid notification preferences.' });
      return;
    }
    const d = parsed.data;
    db.prepare(
      `INSERT INTO notification_preferences (
        user_id, in_app_enabled, email_enabled, browser_push_enabled, frequency, scope, repeat_notifications, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        in_app_enabled = excluded.in_app_enabled,
        email_enabled = excluded.email_enabled,
        browser_push_enabled = excluded.browser_push_enabled,
        frequency = excluded.frequency,
        scope = excluded.scope,
        repeat_notifications = excluded.repeat_notifications,
        updated_at = excluded.updated_at`,
    ).run(
      req.authUser!.id,
      d.inAppEnabled ? 1 : 0,
      d.emailEnabled ? 1 : 0,
      d.browserPushEnabled ? 1 : 0,
      d.frequency,
      d.scope,
      d.repeatNotifications ? 1 : 0,
      new Date().toISOString(),
    );
    res.json({ ok: true, preferences: { userId: req.authUser!.id, ...d } });
  });

  // Dashboard Stats
  router.get('/dashboard/stats', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.authUser!.id;
    const newMatchingJobs = (
      db
        .prepare(
          `SELECT COUNT(DISTINCT ujm.job_id) AS c
           FROM user_job_matches ujm
           JOIN jobs j ON j.id = ujm.job_id
           WHERE ujm.user_id = ? AND j.status != 'closed'`,
        )
        .get(userId) as { c: number }
    ).c;

    const jobsDiscoveredToday = (
      db
        .prepare(`SELECT COUNT(*) AS c FROM jobs WHERE first_seen_at >= strftime('%Y-%m-%dT00:00:00.000Z', 'now')`)
        .get() as { c: number }
    ).c;

    const activeSubscriptions = (
      db
        .prepare(`SELECT COUNT(*) AS c FROM subscriptions WHERE user_id = ? AND is_active = 1`)
        .get(userId) as { c: number }
    ).c;

    const savedJobsCount = (
      db.prepare(`SELECT COUNT(*) AS c FROM user_saved_jobs WHERE user_id = ?`).get(userId) as { c: number }
    ).c;

    const unreadNotifications = (
      db
        .prepare(`SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0`)
        .get(userId) as { c: number }
    ).c;

    const totalActiveJobs = (
      db.prepare(`SELECT COUNT(*) AS c FROM jobs WHERE status != 'closed'`).get() as { c: number }
    ).c;

    // 7-day real discovery series
    const rawSeries = db
      .prepare(
        `SELECT substr(first_seen_at, 1, 10) AS day, COUNT(*) AS discovered
         FROM jobs
         WHERE first_seen_at >= datetime('now', '-6 days')
         GROUP BY day
         ORDER BY day ASC`,
      )
      .all() as Array<{ day: string; discovered: number }>;

    const matchedSeries = db
      .prepare(
        `SELECT substr(created_at, 1, 10) AS day, COUNT(DISTINCT job_id) AS matched
         FROM user_job_matches
         WHERE user_id = ? AND created_at >= datetime('now', '-6 days')
         GROUP BY day`,
      )
      .all(userId) as Array<{ day: string; matched: number }>;

    const discMap = new Map(rawSeries.map((r) => [r.day, r.discovered]));
    const matchDayMap = new Map(matchedSeries.map((r) => [r.day, r.matched]));

    const discoverySeries: Array<{ date: string; discovered: number; matched: number }> = [];
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(Date.now() - i * 86400 * 1000);
      const isoDay = d.toISOString().slice(0, 10);
      discoverySeries.push({
        date: isoDay.slice(5),
        discovered: discMap.get(isoDay) ?? 0,
        matched: matchDayMap.get(isoDay) ?? 0,
      });
    }

    const categoryBreakdown = db
      .prepare(
        `SELECT jc.name AS category, COUNT(jcm.job_id) AS count
         FROM job_category_mappings jcm
         JOIN job_categories jc ON jc.id = jcm.category_id
         JOIN jobs j ON j.id = jcm.job_id
         WHERE j.status != 'closed'
         GROUP BY jc.id
         ORDER BY count DESC
         LIMIT 7`,
      )
      .all() as Array<{ category: string; count: number }>;

    const activeAgentRuns = (
      db
        .prepare(
          `SELECT COUNT(*) AS c FROM job_applications
           WHERE user_id = ? AND status IN ('queued', 'inspecting_form', 'tailoring_resume', 'ready_to_submit', 'handoff_required')`,
        )
        .get(userId) as { c: number }
    ).c;

    const awaitingInputCount = (
      db
        .prepare(
          `SELECT COUNT(*) AS c FROM job_applications WHERE user_id = ? AND status = 'awaiting_user_input'`,
        )
        .get(userId) as { c: number }
    ).c;

    const submittedApplicationsCount = (
      db
        .prepare(`SELECT COUNT(*) AS c FROM job_applications WHERE user_id = ? AND status = 'submitted'`)
        .get(userId) as { c: number }
    ).c;

    res.json({
      newMatchingJobs,
      jobsDiscoveredToday,
      activeSubscriptions,
      savedJobsCount,
      unreadNotifications,
      totalActiveJobs,
      discoverySeries,
      categoryBreakdown,
      activeAgentRuns,
      awaitingInputCount,
      submittedApplicationsCount,
    });
  });

  // Categories & Companies (Authenticated Directory)
  router.get('/categories', (_req, res) => {
    const categories = db
      .prepare(
        `SELECT jc.id, jc.slug, jc.name, jc.description,
                (SELECT COUNT(*) FROM job_category_mappings jcm JOIN jobs j ON j.id = jcm.job_id WHERE jcm.category_id = jc.id AND j.status != 'closed') AS job_count
         FROM job_categories jc
         ORDER BY jc.name ASC`,
      )
      .all();
    res.json({ categories });
  });

  function listCompanies(): Company[] {
    const rows = db
      .prepare(
        `SELECT c.*, js.id AS source_id, js.source_url, js.is_active AS source_active,
                js.scan_health, js.last_successful_scan_at, js.last_discovered_job_at,
                (SELECT COUNT(*) FROM jobs j WHERE j.company_id = c.id AND j.status != 'closed') AS active_job_count
         FROM companies c
         JOIN job_sources js ON js.company_id = c.id
         ORDER BY c.name ASC`,
      )
      .all() as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      slug: String(r.slug),
      website: sanitizeHrefUrl(String(r.website)),
      careerPageUrl: sanitizeHrefUrl(String(r.career_page_url)),
      atsProvider: String(r.ats_provider) as AtsProvider,
      atsIdentifier: String(r.ats_identifier),
      adapterType: String(r.adapter_type),
      monitoringFrequencyMinutes: Number(r.monitoring_frequency_minutes),
      isActive: Boolean(r.is_active),
      sourceId: Number(r.source_id),
      sourceUrl: String(r.source_url),
      sourceActive: Boolean(r.source_active),
      scanHealth: String(r.scan_health) as Company['scanHealth'],
      lastSuccessfulScanAt: r.last_successful_scan_at ? String(r.last_successful_scan_at) : null,
      lastDiscoveredJobAt: r.last_discovered_job_at ? String(r.last_discovered_job_at) : null,
      activeJobCount: Number(r.active_job_count ?? 0),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  router.get('/companies', (_req, res) => {
    res.json({ companies: listCompanies() });
  });

  // Admin RBAC Routes
  router.get('/admin/stats', requireAdmin, (_req, res) => {
    const totalUsers = (db.prepare(`SELECT COUNT(*) AS c FROM users`).get() as { c: number }).c;
    const activeSubscriptions = (db.prepare(`SELECT COUNT(*) AS c FROM subscriptions WHERE is_active = 1`).get() as { c: number }).c;
    const totalCompanies = (db.prepare(`SELECT COUNT(*) AS c FROM companies`).get() as { c: number }).c;
    const activeSources = (db.prepare(`SELECT COUNT(*) AS c FROM job_sources WHERE is_active = 1`).get() as { c: number }).c;
    const totalDiscoveredJobs = (db.prepare(`SELECT COUNT(*) AS c FROM jobs WHERE status != 'closed'`).get() as { c: number }).c;
    const jobsDiscoveredToday = (
      db
        .prepare(`SELECT COUNT(*) AS c FROM jobs WHERE first_seen_at >= strftime('%Y-%m-%dT00:00:00.000Z', 'now')`)
        .get() as { c: number }
    ).c;

    const healthCounts = db
      .prepare(`SELECT scan_health, COUNT(*) AS c FROM job_sources GROUP BY scan_health`)
      .all() as Array<{ scan_health: string; c: number }>;
    const healthMap = new Map(healthCounts.map((h) => [h.scan_health, h.c]));

    const notificationsSentTotal = (
      db.prepare(`SELECT COUNT(*) AS c FROM notification_deliveries WHERE status = 'sent'`).get() as { c: number }
    ).c;
    const notificationsFailedTotal = (
      db.prepare(`SELECT COUNT(*) AS c FROM notification_deliveries WHERE status = 'failed'`).get() as { c: number }
    ).c;

    const recentRuns = (
      db
        .prepare(
          `SELECT cr.*, c.name AS company_name, js.ats_provider
           FROM crawl_runs cr
           JOIN job_sources js ON js.id = cr.source_id
           JOIN companies c ON c.id = js.company_id
           ORDER BY cr.started_at DESC
           LIMIT 20`,
        )
        .all() as Array<Record<string, unknown>>
    ).map((r) => ({
      id: Number(r.id),
      sourceId: Number(r.source_id),
      companyName: String(r.company_name),
      atsProvider: String(r.ats_provider) as AtsProvider,
      status: String(r.status),
      jobsFetched: Number(r.jobs_fetched),
      jobsNew: Number(r.jobs_new),
      jobsUpdated: Number(r.jobs_updated),
      jobsClosed: Number(r.jobs_closed),
      durationMs: r.duration_ms !== null ? Number(r.duration_ms) : null,
      errorMessage: r.error_message ? String(r.error_message) : null,
      startedAt: String(r.started_at),
      completedAt: r.completed_at ? String(r.completed_at) : null,
    }));

    const recentErrors = (
      db
        .prepare(
          `SELECT ce.id, ce.source_id, ce.error_type, ce.message, ce.created_at, c.name AS company_name
           FROM crawl_errors ce
           JOIN job_sources js ON js.id = ce.source_id
           JOIN companies c ON c.id = js.company_id
           ORDER BY ce.created_at DESC
           LIMIT 15`,
        )
        .all() as Array<Record<string, unknown>>
    ).map((r) => ({
      id: Number(r.id),
      sourceId: Number(r.source_id),
      companyName: String(r.company_name),
      errorType: String(r.error_type),
      message: String(r.message),
      createdAt: String(r.created_at),
    }));

    res.json({
      totalUsers,
      activeSubscriptions,
      totalCompanies,
      activeSources,
      totalDiscoveredJobs,
      jobsDiscoveredToday,
      crawlerRunning: isCrawlerBusy(),
      healthySources: healthMap.get('healthy') ?? 0,
      degradedSources: healthMap.get('degraded') ?? 0,
      errorSources: healthMap.get('error') ?? 0,
      notificationsSentTotal,
      notificationsFailedTotal,
      recentRuns,
      recentErrors,
    });
  });

  router.get('/admin/companies', requireAdmin, (_req, res) => {
    res.json({ companies: listCompanies() });
  });

  router.post('/admin/companies', requireAdmin, (req: AuthedRequest, res) => {
    const parsed = companySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid company details.' });
      return;
    }

    const d = parsed.data;
    const websiteCheck = validateSafeExternalUrl(d.website);
    const careerCheck = validateSafeExternalUrl(d.careerPageUrl);
    if (!websiteCheck.ok || !careerCheck.ok) {
      res.status(400).json({ error: 'Company website and career page must be valid public HTTP(S) URLs.' });
      return;
    }

    const resolvedSourceUrl = buildSourceUrl(d.atsProvider, d.atsIdentifier, d.sourceUrl);
    const sourceCheck = validateSafeExternalUrl(resolvedSourceUrl);
    if (!sourceCheck.ok) {
      res.status(400).json({ error: `Invalid ATS source URL: ${sourceCheck.reason}` });
      return;
    }

    const slug = d.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    try {
      const tx = db.transaction(() => {
        const compRes = db
          .prepare(
            `INSERT INTO companies (
              name, slug, website, career_page_url, ats_provider, ats_identifier, adapter_type,
              monitoring_frequency_minutes, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            d.name,
            slug,
            d.website,
            d.careerPageUrl,
            d.atsProvider,
            d.atsIdentifier,
            d.atsProvider,
            d.monitoringFrequencyMinutes,
            d.isActive ? 1 : 0,
          );
        const companyId = Number(compRes.lastInsertRowid);
        db.prepare(
          `INSERT INTO job_sources (company_id, ats_provider, ats_identifier, source_url, is_active, scan_health)
           VALUES (?, ?, ?, ?, ?, 'pending')`,
        ).run(companyId, d.atsProvider, d.atsIdentifier, resolvedSourceUrl, d.isActive ? 1 : 0);
        return companyId;
      });
      const companyId = tx();
      writeAudit(req.authUser!.id, 'admin.company.create', 'company', String(companyId), {
        name: d.name,
        atsProvider: d.atsProvider,
      });
      const company = listCompanies().find((c) => c.id === companyId);
      res.status(201).json({ company });
    } catch {
      res.status(409).json({ error: 'A company with that name or slug already exists.' });
    }
  });

  router.put('/admin/companies/:id', requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const parsed = companySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid company details.' });
      return;
    }

    const d = parsed.data;
    const resolvedSourceUrl = buildSourceUrl(d.atsProvider, d.atsIdentifier, d.sourceUrl);
    const sourceCheck = validateSafeExternalUrl(resolvedSourceUrl);
    if (!sourceCheck.ok) {
      res.status(400).json({ error: `Invalid ATS source URL: ${sourceCheck.reason}` });
      return;
    }

    const nowIso = new Date().toISOString();
    const tx = db.transaction(() => {
      const upd = db
        .prepare(
          `UPDATE companies SET
            name = ?, website = ?, career_page_url = ?, ats_provider = ?, ats_identifier = ?,
            adapter_type = ?, monitoring_frequency_minutes = ?, is_active = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          d.name,
          d.website,
          d.careerPageUrl,
          d.atsProvider,
          d.atsIdentifier,
          d.atsProvider,
          d.monitoringFrequencyMinutes,
          d.isActive ? 1 : 0,
          nowIso,
          id,
        );
      if (upd.changes === 0) return false;
      db.prepare(
        `UPDATE job_sources SET ats_provider = ?, ats_identifier = ?, source_url = ?, is_active = ?, updated_at = ? WHERE company_id = ?`,
      ).run(d.atsProvider, d.atsIdentifier, resolvedSourceUrl, d.isActive ? 1 : 0, nowIso, id);
      return true;
    });

    if (!tx()) {
      res.status(404).json({ error: 'Company not found.' });
      return;
    }
    writeAudit(req.authUser!.id, 'admin.company.update', 'company', String(id));
    res.json({ company: listCompanies().find((c) => c.id === id) });
  });

  router.patch('/admin/sources/:sourceId/status', requireAdmin, (req: AuthedRequest, res) => {
    const sourceId = Number(req.params.sourceId);
    const isActive = Boolean(req.body?.isActive);
    const result = db
      .prepare(`UPDATE job_sources SET is_active = ?, updated_at = ? WHERE id = ?`)
      .run(isActive ? 1 : 0, new Date().toISOString(), sourceId);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Job source not found.' });
      return;
    }
    writeAudit(req.authUser!.id, isActive ? 'admin.source.resume' : 'admin.source.pause', 'job_source', String(sourceId));
    res.json({ ok: true, sourceId, isActive });
  });

  router.post('/admin/crawlers/:sourceId/run', requireAdmin, crawlRateLimit, asyncHandler(async (req: AuthedRequest, res) => {
    const sourceId = Number(req.params.sourceId);
    try {
      const result = await runCrawlForSource(db, sourceId);
      writeAudit(req.authUser!.id, 'admin.crawl.manual', 'job_source', String(sourceId), {
        status: result.status,
        jobsFetched: result.jobsFetched,
        jobsNew: result.jobsNew,
      });
      res.json({ result });
    } catch (err) {
      res.status(409).json({ error: err instanceof Error ? err.message : 'Unable to run crawl.' });
    }
  }));

  router.post('/admin/crawlers/run-all', requireAdmin, crawlRateLimit, asyncHandler(async (req: AuthedRequest, res) => {
    const activeSources = db
      .prepare(`SELECT id FROM job_sources WHERE is_active = 1 ORDER BY id ASC`)
      .all() as Array<{ id: number }>;
    const results = await runCrawlBatch(
      db,
      activeSources.map((s) => s.id),
      2,
    );
    writeAudit(req.authUser!.id, 'admin.crawl.run_all', 'crawler', 'all', { count: results.length });
    res.json({ results });
  }));

  router.get('/admin/crawlers/status', requireAdmin, (_req, res) => {
    res.json({
      crawlerRunning: isCrawlerBusy(),
      companies: listCompanies(),
    });
  });

  router.post('/admin/categories', requireAdmin, (req: AuthedRequest, res) => {
    const name = String(req.body?.name ?? '').trim();
    const description = String(req.body?.description ?? '').trim();
    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Category name must be 2–80 characters.' });
      return;
    }
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    try {
      const ins = db
        .prepare(`INSERT INTO job_categories (slug, name, description) VALUES (?, ?, ?)`)
        .run(slug, name, description);
      writeAudit(req.authUser!.id, 'admin.category.create', 'job_category', String(ins.lastInsertRowid), { name });
      res.status(201).json({ id: Number(ins.lastInsertRowid), slug, name, description });
    } catch {
      res.status(409).json({ error: 'Category already exists.' });
    }
  });

  router.get('/admin/audit-logs', requireAdmin, (_req, res) => {
    const logs = db
      .prepare(
        `SELECT al.id, al.action, al.target_type, al.target_id, al.metadata_json, al.created_at, u.email AS actor_email
         FROM audit_logs al
         LEFT JOIN users u ON u.id = al.actor_user_id
         ORDER BY al.created_at DESC
         LIMIT 40`,
      )
      .all();
    res.json({ logs });
  });

  // Real-time Server-Sent Events stream (authenticated via Bearer header)
  router.get('/events', requireAuth, (req: AuthedRequest, res) => {
    const unsubscribe = realtimeHub.subscribe(req.authUser!.id, res);
    req.on('close', unsubscribe);
  });

  // Candidate Dossier / Vault (Contact, Address, 10th/12th/Degree Academics, Master Resume & Auto-Apply Settings)
  const optionalSafeUrl = z
    .string()
    .trim()
    .max(300)
    .refine(
      (val) => {
        if (!val) return true;
        try {
          const u = new URL(val);
          return u.protocol === 'http:' || u.protocol === 'https:';
        } catch {
          return false;
        }
      },
      { message: 'URL must start with http:// or https://' },
    );

  const dossierSchema = z.object({
    fullName: z.string().trim().max(120).optional(),
    phone: z.string().trim().max(40).default(''),
    linkedinUrl: optionalSafeUrl.default(''),
    githubUrl: optionalSafeUrl.default(''),
    portfolioUrl: optionalSafeUrl.default(''),
    addressLine1: z.string().trim().max(240).default(''),
    addressCity: z.string().trim().max(100).default(''),
    addressState: z.string().trim().max(100).default(''),
    addressPostalCode: z.string().trim().max(30).default(''),
    addressCountry: z.string().trim().max(100).default(''),
    tenthSchool: z.string().trim().max(180).default(''),
    tenthYear: z.string().trim().max(10).default(''),
    tenthScoreType: z.enum(['', 'cgpa', 'percentage']).default(''),
    tenthScore: z.string().trim().max(20).default(''),
    twelfthSchool: z.string().trim().max(180).default(''),
    twelfthYear: z.string().trim().max(10).default(''),
    twelfthScoreType: z.enum(['', 'cgpa', 'percentage']).default(''),
    twelfthScore: z.string().trim().max(20).default(''),
    degreeName: z.string().trim().max(120).default(''),
    degreeMajor: z.string().trim().max(120).default(''),
    degreeInstitution: z.string().trim().max(180).default(''),
    degreeYear: z.string().trim().max(10).default(''),
    degreeScoreType: z.enum(['', 'cgpa', 'percentage']).default(''),
    degreeScore: z.string().trim().max(20).default(''),
    yearsOfExperience: z.string().trim().max(40).default(''),
    workAuthorized: z.boolean().nullable().default(null),
    requiresSponsorship: z.boolean().nullable().default(null),
    willingToRelocate: z.boolean().nullable().default(null),
    noticePeriod: z.string().trim().max(80).default(''),
    expectedSalary: z.string().trim().max(80).default(''),
    currentLocation: z.string().trim().max(140).default(''),
    masterResumeText: z.string().max(25000).default(''),
    autoApplyEnabled: z.boolean().default(false),
    autoApplyMinScore: z.number().int().min(30).max(100).default(75),
    autoTailorResume: z.boolean().default(true),
    pauseForMissingInfo: z.boolean().default(true),
    submitMode: z.enum(['auto_submit', 'review_first']).default('review_first'),
    dailyApplicationCap: z.number().int().min(1).max(50).default(10),
  });

  router.get('/dossier', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.authUser!.id;
    res.json({
      dossier: getCandidateDossier(db, userId),
      customAnswers: getCustomAnswers(db, userId),
      geminiConfigured: getGeminiAvailability(),
    });
  });

  router.put('/dossier', requireAuth, (req: AuthedRequest, res) => {
    const parsed = dossierSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid candidate dossier fields.' });
      return;
    }

    const userId = req.authUser!.id;
    const d = parsed.data;
    const before = profileReader(db)(userId);
    const nowIso = new Date().toISOString();

    if (d.fullName && d.fullName.length > 0) {
      db.prepare(`UPDATE users SET full_name = ?, updated_at = ? WHERE id = ?`).run(d.fullName, nowIso, userId);
    }

    const prevResume = db
      .prepare(`SELECT master_resume_text, master_resume_updated_at FROM candidate_dossier WHERE user_id = ?`)
      .get(userId) as { master_resume_text: string; master_resume_updated_at: string | null } | undefined;

    const resumeUpdatedAt =
      !prevResume || prevResume.master_resume_text !== d.masterResumeText
        ? d.masterResumeText.trim()
          ? nowIso
          : null
        : prevResume.master_resume_updated_at;

    db.prepare(
      `INSERT INTO candidate_dossier (
        user_id, phone, linkedin_url, github_url, portfolio_url,
        address_line1, address_city, address_state, address_postal_code, address_country,
        tenth_school, tenth_year, tenth_score_type, tenth_score,
        twelfth_school, twelfth_year, twelfth_score_type, twelfth_score,
        degree_name, degree_major, degree_institution, degree_year, degree_score_type, degree_score,
        years_of_experience, work_authorized, requires_sponsorship, willing_to_relocate,
        notice_period, expected_salary, current_location,
        master_resume_text, master_resume_updated_at,
        auto_apply_enabled, auto_apply_min_score, auto_tailor_resume, pause_for_missing_info,
        submit_mode, daily_application_cap, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        phone = excluded.phone,
        linkedin_url = excluded.linkedin_url,
        github_url = excluded.github_url,
        portfolio_url = excluded.portfolio_url,
        address_line1 = excluded.address_line1,
        address_city = excluded.address_city,
        address_state = excluded.address_state,
        address_postal_code = excluded.address_postal_code,
        address_country = excluded.address_country,
        tenth_school = excluded.tenth_school,
        tenth_year = excluded.tenth_year,
        tenth_score_type = excluded.tenth_score_type,
        tenth_score = excluded.tenth_score,
        twelfth_school = excluded.twelfth_school,
        twelfth_year = excluded.twelfth_year,
        twelfth_score_type = excluded.twelfth_score_type,
        twelfth_score = excluded.twelfth_score,
        degree_name = excluded.degree_name,
        degree_major = excluded.degree_major,
        degree_institution = excluded.degree_institution,
        degree_year = excluded.degree_year,
        degree_score_type = excluded.degree_score_type,
        degree_score = excluded.degree_score,
        years_of_experience = excluded.years_of_experience,
        work_authorized = excluded.work_authorized,
        requires_sponsorship = excluded.requires_sponsorship,
        willing_to_relocate = excluded.willing_to_relocate,
        notice_period = excluded.notice_period,
        expected_salary = excluded.expected_salary,
        current_location = excluded.current_location,
        master_resume_text = excluded.master_resume_text,
        master_resume_updated_at = excluded.master_resume_updated_at,
        auto_apply_enabled = excluded.auto_apply_enabled,
        auto_apply_min_score = excluded.auto_apply_min_score,
        auto_tailor_resume = excluded.auto_tailor_resume,
        pause_for_missing_info = excluded.pause_for_missing_info,
        submit_mode = excluded.submit_mode,
        daily_application_cap = excluded.daily_application_cap,
        updated_at = excluded.updated_at`,
    ).run(
      userId,
      d.phone,
      d.linkedinUrl,
      d.githubUrl,
      d.portfolioUrl,
      d.addressLine1,
      d.addressCity,
      d.addressState,
      d.addressPostalCode,
      d.addressCountry,
      d.tenthSchool,
      d.tenthYear,
      d.tenthScoreType,
      d.tenthScore,
      d.twelfthSchool,
      d.twelfthYear,
      d.twelfthScoreType,
      d.twelfthScore,
      d.degreeName,
      d.degreeMajor,
      d.degreeInstitution,
      d.degreeYear,
      d.degreeScoreType,
      d.degreeScore,
      d.yearsOfExperience,
      d.workAuthorized === null ? null : d.workAuthorized ? 1 : 0,
      d.requiresSponsorship === null ? null : d.requiresSponsorship ? 1 : 0,
      d.willingToRelocate === null ? null : d.willingToRelocate ? 1 : 0,
      d.noticePeriod,
      d.expectedSalary,
      d.currentLocation,
      d.masterResumeText,
      resumeUpdatedAt,
      d.autoApplyEnabled ? 1 : 0,
      d.autoApplyMinScore,
      d.autoTailorResume ? 1 : 0,
      d.pauseForMissingInfo ? 1 : 0,
      d.submitMode,
      d.dailyApplicationCap,
      nowIso,
    );

    if (before?.address_country !== d.addressCountry || before?.degree_year !== d.degreeYear ||
        before?.years_of_experience !== d.yearsOfExperience ||
        before?.requires_sponsorship !== (d.requiresSponsorship === null ? null : Number(d.requiresSponsorship))) {
      refreshUserMatches(db, userId);
    }

    res.json({
      dossier: getCandidateDossier(db, userId),
      user: getUserById(userId),
      geminiConfigured: getGeminiAvailability(),
    });
  });

  router.post(
    '/dossier/parse-resume-pdf',
    requireAuth,
    express.raw({ type: ['application/pdf', 'application/octet-stream'], limit: '5mb' }),
    (req: AuthedRequest, res: Response) => {
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (buf.length === 0) {
        res.status(400).json({ error: 'Please select a non-empty PDF file (max 5 MB).' });
        return;
      }
      try {
        const parsed = extractTextFromPdfBuffer(buf);
        const rawName = typeof req.headers['x-file-name'] === 'string' ? req.headers['x-file-name'] : 'resume.pdf';
        const safeFileName = decodeURIComponent(rawName).replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 120) || 'resume.pdf';
        const nowIso = new Date().toISOString();
        db.prepare(
          `INSERT INTO candidate_dossier (user_id, master_resume_pdf_name, master_resume_pdf_blob, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             master_resume_pdf_name = excluded.master_resume_pdf_name,
             master_resume_pdf_blob = excluded.master_resume_pdf_blob,
             updated_at = excluded.updated_at`,
        ).run(req.authUser!.id, safeFileName, buf, nowIso);

        res.json({
          fileName: safeFileName,
          text: parsed.text,
          pageCount: parsed.pageCount,
          characterCount: parsed.characterCount,
          warning: parsed.warning,
          pdfSaved: true,
        });
      } catch (err) {
        res.status(422).json({
          error: err instanceof Error ? err.message : 'Unable to extract text from this PDF.',
        });
      }
    },
  );

  router.get('/dossier/master-resume-pdf', requireAuth, (req: AuthedRequest, res: Response) => {
    const row = db
      .prepare(`SELECT master_resume_pdf_name, master_resume_pdf_blob FROM candidate_dossier WHERE user_id = ?`)
      .get(req.authUser!.id) as { master_resume_pdf_name?: string; master_resume_pdf_blob?: Buffer | null } | undefined;

    if (!row?.master_resume_pdf_blob || !Buffer.isBuffer(row.master_resume_pdf_blob) || row.master_resume_pdf_blob.length === 0) {
      res.status(404).json({ error: 'No uploaded PDF resume found yet.' });
      return;
    }

    const safeName = (row.master_resume_pdf_name || 'master-resume.pdf').replace(/[^a-zA-Z0-9._ -]/g, '_');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');
    res.send(row.master_resume_pdf_blob);
  });

  router.post('/dossier/custom-answers', requireAuth, (req: AuthedRequest, res) => {
    const schema = z.object({
      questionLabel: z.string().trim().min(2).max(200),
      answerValue: z.string().trim().min(1).max(2000),
      category: z.string().trim().max(40).default('general'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid Q&A entry.' });
      return;
    }
    upsertCustomAnswer(
      db,
      req.authUser!.id,
      parsed.data.questionLabel,
      parsed.data.answerValue,
      parsed.data.category,
    );
    res.status(201).json({ customAnswers: getCustomAnswers(db, req.authUser!.id) });
  });

  router.delete('/dossier/custom-answers/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const result = db
      .prepare(`DELETE FROM candidate_custom_answers WHERE id = ? AND user_id = ?`)
      .run(id, req.authUser!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Saved answer not found.' });
      return;
    }
    res.json({ ok: true });
  });

  // Agentic Auto-Apply Pipeline Routes
  router.get('/agent/overview', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.authUser!.id;
    const dossier = getCandidateDossier(db, userId);
    const rows = db
      .prepare(`SELECT status, COUNT(*) AS c FROM job_applications WHERE user_id = ? GROUP BY status`)
      .all(userId) as Array<{ status: string; c: number }>;
    const counts = new Map(rows.map((r) => [r.status, r.c]));
    const totalApplications = rows.reduce((acc, r) => acc + r.c, 0);

    const overview: AgentOverviewStats = {
      totalApplications,
      queuedOrRunning:
        (counts.get('queued') ?? 0) +
        (counts.get('inspecting_form') ?? 0) +
        (counts.get('tailoring_resume') ?? 0) +
        (counts.get('submitting') ?? 0),
      awaitingInput: counts.get('awaiting_user_input') ?? 0,
      readyToSubmit: (counts.get('ready_to_submit') ?? 0) + (counts.get('handoff_required') ?? 0),
      submittedCount: counts.get('submitted') ?? 0,
      submittedToday: countSubmittedToday(db, userId),
      dailyCap: dossier.dailyApplicationCap,
      autoApplyEnabled: dossier.autoApplyEnabled,
      geminiConfigured: getGeminiAvailability(),
    };
    res.json({ overview });
  });

  router.get('/applications', requireAuth, (req: AuthedRequest, res) => {
    res.json({ applications: listUserApplications(db, req.authUser!.id) });
  });

  router.get('/applications/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid application ID.' });
      return;
    }
    const app = getApplicationById(db, id, req.authUser!.id);
    if (!app) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }
    res.json({ application: app });
  });

  router.post('/applications/apply/:jobId', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const jobId = Number(req.params.jobId);
    if (!Number.isInteger(jobId) || jobId <= 0) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const jobExists = db.prepare(`SELECT id FROM jobs WHERE id = ?`).get(jobId);
    if (!jobExists) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }

    const bestMatch = db
      .prepare(`SELECT subscription_id, MAX(match_score) AS best_score FROM user_job_matches WHERE user_id = ? AND job_id = ?`)
      .get(req.authUser!.id, jobId) as { subscription_id: number | null; best_score: number | null } | undefined;

    try {
      const application = await enqueueAndRunApplicationAgent(db, {
        userId: req.authUser!.id,
        jobId,
        subscriptionId: bestMatch?.subscription_id ?? null,
        matchScore: bestMatch?.best_score ?? null,
        triggerType: 'manual',
      });
      res.status(201).json({ application });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to start application agent.' });
    }
  }));

  router.post('/applications/:id/answers', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const schema = z.object({
      answers: z.record(z.string(), z.string().max(4000)),
      saveToDossier: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid answers payload.' });
      return;
    }

    try {
      const application = await submitUserAnswersAndResume(db, {
        userId: req.authUser!.id,
        applicationId: id,
        answers: parsed.data.answers,
        saveToDossier: parsed.data.saveToDossier,
      });
      res.json({ application });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Application not found.' });
    }
  }));

  router.post('/applications/:id/regenerate-resume', requireAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = getApplicationById(db, id, req.authUser!.id);
    if (!existing) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }
    db.prepare(`UPDATE job_applications SET tailored_resume_text = '', updated_at = ? WHERE id = ? AND user_id = ?`).run(
      new Date().toISOString(),
      id,
      req.authUser!.id,
    );
    const application = await processApplicationAgent(db, id, req.authUser!.id);
    res.json({ application });
  }));

  router.post('/applications/:id/confirm-submitted', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const receiptNote = typeof req.body?.receiptNote === 'string' ? req.body.receiptNote.slice(0, 120) : undefined;
    try {
      const application = confirmManualPortalSubmit(db, req.authUser!.id, id, receiptNote);
      res.json({ application });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Application not found.' });
    }
  });

  router.delete('/applications/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const result = db
      .prepare(`DELETE FROM job_applications WHERE id = ? AND user_id = ?`)
      .run(id, req.authUser!.id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }
    res.json({ ok: true });
  });

  router.get('/tailored-resumes', requireAuth, (req: AuthedRequest, res) => {
    const resumes = db
      .prepare(
        `SELECT tr.id, tr.job_id, tr.application_id, tr.mode, tr.ats_score, tr.created_at,
                j.title AS job_title, c.name AS company_name
         FROM tailored_resumes tr
         JOIN jobs j ON j.id = tr.job_id
         JOIN companies c ON c.id = j.company_id
         WHERE tr.user_id = ?
         ORDER BY tr.created_at DESC
         LIMIT 30`,
      )
      .all(req.authUser!.id);
    res.json({ resumes });
  });

  // Recruiter & Direct Hiring Routes
  router.use(
    createRecruiterRouter(db, {
      requireAuth,
      getUserById,
      writeAudit,
    }),
  );

  return router;
}
