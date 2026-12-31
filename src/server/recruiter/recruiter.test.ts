import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { createDatabase } from '../db/database';
import { createApiRouter } from '../routes/api';
import {
  aggregatePipelineCounts,
  buildSafeResumeSummary,
  canAccessRecruiterWorkspace,
  computeCandidateJobFit,
  isCandidateDiscoverable,
  isValidStageTransition,
  normalizeSkillList,
  resolveDefaultWorkspace,
  slugifyCompanyName,
} from './logic';

test('role and workspace helpers behave safely', () => {
  assert.equal(canAccessRecruiterWorkspace('job_seeker'), false);
  assert.equal(canAccessRecruiterWorkspace('recruiter'), true);
  assert.equal(canAccessRecruiterWorkspace('both'), true);

  assert.equal(resolveDefaultWorkspace('job_seeker', 'recruiter'), 'seeker');
  assert.equal(resolveDefaultWorkspace('recruiter'), 'recruiter');
  assert.equal(resolveDefaultWorkspace('both', 'recruiter'), 'recruiter');
  assert.equal(resolveDefaultWorkspace('both', 'seeker'), 'seeker');
});

test('slugifyCompanyName and normalizeSkillList sanitize inputs', () => {
  assert.equal(slugifyCompanyName('Acme Labs, Inc.!', 42), 'acme-labs-inc-42');
  assert.deepEqual(normalizeSkillList([' React ', 'react', 'TypeScript', '', 'Go']), ['React', 'TypeScript', 'Go']);
});

test('computeCandidateJobFit scores skill, experience, and location matches', () => {
  const high = computeCandidateJobFit(
    {
      preferredTitles: ['Backend Engineer'],
      headline: 'TypeScript & Node.js Engineer',
      skills: ['TypeScript', 'Node.js', 'PostgreSQL'],
      experienceLevel: 'mid',
      preferredLocations: ['Remote', 'Bengaluru'],
      workplacePreference: 'remote',
      resumeText: 'Built scalable APIs with TypeScript and PostgreSQL.',
    },
    {
      query: 'Backend TypeScript',
      skills: ['TypeScript', 'PostgreSQL'],
      experienceLevel: 'mid',
      location: 'Remote',
      workplaceType: 'remote',
    },
  );
  assert.ok(high.score >= 85, `Expected high fit score, got ${high.score}`);
  assert.deepEqual(high.matchedSkills, ['TypeScript', 'PostgreSQL']);

  const low = computeCandidateJobFit(
    {
      preferredTitles: ['Graphic Designer'],
      headline: 'Illustrator',
      skills: ['Figma'],
      experienceLevel: 'entry',
      preferredLocations: ['Austin'],
      workplacePreference: 'onsite',
      resumeText: 'Brand identity work.',
    },
    {
      skills: ['Rust', 'Kubernetes'],
      experienceLevel: 'senior',
    },
  );
  assert.ok(low.score < 50, `Expected low fit score, got ${low.score}`);
});

test('privacy gate and stage/summary helpers', () => {
  assert.equal(isCandidateDiscoverable({ open_to_recruiters: 0, availability_status: 'actively_looking' }), false);
  assert.equal(isCandidateDiscoverable({ open_to_recruiters: 1, availability_status: 'not_looking' }), false);
  assert.equal(isCandidateDiscoverable({ open_to_recruiters: 1, availability_status: 'actively_looking' }), true);
  assert.equal(isCandidateDiscoverable({ open_to_recruiters: true, availability_status: 'open_to_offers' }), true);

  assert.equal(isValidStageTransition('shortlisted'), true);
  assert.equal(isValidStageTransition('hired_magic'), false);

  assert.equal(buildSafeResumeSummary('Line 1\n\nLine 2   Line 3'), 'Line 1 Line 2 Line 3');
  const counts = aggregatePipelineCounts(['applied', 'applied', 'interview', 'offer', 'unknown']);
  assert.equal(counts.total, 5);
  assert.equal(counts.applied, 2);
  assert.equal(counts.interview, 1);
  assert.equal(counts.offer, 1);
  assert.equal(counts.rejected, 0);
});

async function apiJson(
  baseUrl: string,
  path: string,
  options: RequestInit & { token?: string } = {},
): Promise<{ status: number; data: Record<string, any> }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const res = await fetch(`${baseUrl}${path}`, { ...options, headers });
  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  return { status: res.status, data };
}

test('end-to-end dual-role API flow enforces privacy and ownership', async () => {
  const db = createDatabase(':memory:');
  const app = express();
  app.use(express.json());
  app.use('/api/v1', createApiRouter(db));

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

  try {
    // 1. Register Recruiter A, Recruiter B, and Job Seeker
    const recARes = await apiJson(baseUrl, '/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Alice Recruiter',
        email: 'alice@acmelabs.test',
        password: 'StrongPassword123!',
        accountRole: 'recruiter',
      }),
    });
    assert.equal(recARes.status, 201);
    const recAToken = recARes.data.accessToken as string;
    assert.equal(recARes.data.user.accountRole, 'recruiter');
    assert.equal(recARes.data.user.activeWorkspace, 'recruiter');
    assert.equal(recARes.data.user.isAdmin, false);

    const recBRes = await apiJson(baseUrl, '/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Bob Recruiter',
        email: 'bob@othercorp.test',
        password: 'StrongPassword123!',
        accountRole: 'recruiter',
      }),
    });
    assert.equal(recBRes.status, 201);
    const recBToken = recBRes.data.accessToken as string;

    const seekerRes = await apiJson(baseUrl, '/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Sam Candidate',
        email: 'sam@candidate.test',
        password: 'StrongPassword123!',
        accountRole: 'job_seeker',
      }),
    });
    assert.equal(seekerRes.status, 201);
    const seekerToken = seekerRes.data.accessToken as string;
    const seekerUserId = seekerRes.data.user.id as number;

    // 2. Recruiter A creates company profile & posts a direct job
    const profileRes = await apiJson(baseUrl, '/recruiter/profile', {
      method: 'PUT',
      token: recAToken,
      body: JSON.stringify({
        companyName: 'Acme Labs',
        companyWebsite: 'https://example.com',
        companySize: '11-50',
        industry: 'Software',
        headquarters: 'Remote',
        companyDescription: 'Developer tools company',
        hiringTitle: 'Head of Talent',
        hiringFocus: ['Backend Engineering'],
        completeOnboarding: true,
      }),
    });
    assert.equal(profileRes.status, 200);
    assert.equal(profileRes.data.profile.companyName, 'Acme Labs');

    // Direct source must stay inactive so background ATS crawler never closes it
    const sourceRow = db
      .prepare("SELECT is_active, ats_provider FROM job_sources WHERE ats_provider = 'direct' LIMIT 1")
      .get() as { is_active: number; ats_provider: string } | undefined;
    assert.ok(sourceRow);
    assert.equal(sourceRow.is_active, 0);

    const jobRes = await apiJson(baseUrl, '/recruiter/jobs', {
      method: 'POST',
      token: recAToken,
      body: JSON.stringify({
        title: 'Senior TypeScript Engineer',
        location: 'Remote',
        department: 'Platform',
        employmentType: 'full_time',
        workplaceType: 'remote',
        experienceLevel: 'senior',
        description: 'Build reliable distributed services using TypeScript and PostgreSQL.',
        requirements: '4+ years TypeScript',
        salaryMin: 150000,
        salaryMax: 190000,
        currency: 'USD',
        skills: ['TypeScript', 'PostgreSQL', 'Node.js'],
      }),
    });
    assert.equal(jobRes.status, 201);
    const postedJobId = jobRes.data.job.id as number;

    // 3. Seeker sees direct job in Discover Jobs with directOnly filter
    const discoverRes = await apiJson(baseUrl, '/jobs?directOnly=true', { token: seekerToken });
    assert.equal(discoverRes.status, 200);
    assert.equal(discoverRes.data.jobs.length, 1);
    assert.equal(discoverRes.data.jobs[0].isDirectPost, true);
    assert.equal(discoverRes.data.jobs[0].atsProvider, 'direct');

    // 4. Seeker updates private vault info (address & 10th/12th scores) without opting in
    await apiJson(baseUrl, '/dossier', {
      method: 'PUT',
      token: seekerToken,
      body: JSON.stringify({
        fullName: 'Sam Candidate',
        addressLine1: '123 Secret Street',
        tenthScore: '96.4',
        twelfthScore: '94.0',
        masterResumeText: 'TypeScript Node.js PostgreSQL engineer building APIs.',
      }),
    });

    // Not opted in -> must be excluded from Talent Pool
    const poolHidden = await apiJson(baseUrl, '/recruiter/talent', { token: recAToken });
    assert.equal(poolHidden.status, 200);
    assert.equal(poolHidden.data.candidates.length, 0);

    // 5. Seeker applies directly -> recruiter notified & updates stage -> seeker notified
    const applyRes = await apiJson(baseUrl, `/jobs/${postedJobId}/direct-apply`, {
      method: 'POST',
      token: seekerToken,
      body: JSON.stringify({ coverNote: 'Excited about Acme Labs!' }),
    });
    assert.equal(applyRes.status, 201);
    const applicationId = applyRes.data.application.id as number;

    const recApplicants = await apiJson(baseUrl, '/recruiter/applicants', { token: recAToken });
    assert.equal(recApplicants.status, 200);
    assert.equal(recApplicants.data.applicants.length, 1);

    // Recruiter B cannot access or mutate Recruiter A's job or applicant
    const bJobs = await apiJson(baseUrl, '/recruiter/jobs', { token: recBToken });
    assert.equal(bJobs.data.jobs.length, 0);
    const bPatch = await apiJson(baseUrl, `/recruiter/applicants/${applicationId}/stage`, {
      method: 'PATCH',
      token: recBToken,
      body: JSON.stringify({ stage: 'rejected' }),
    });
    assert.equal(bPatch.status, 404);

    // Recruiter A moves applicant to interview
    const stageRes = await apiJson(baseUrl, `/recruiter/applicants/${applicationId}/stage`, {
      method: 'PATCH',
      token: recAToken,
      body: JSON.stringify({ stage: 'interview', recruiterNotes: 'Strong TS background' }),
    });
    assert.equal(stageRes.status, 200);
    assert.equal(stageRes.data.applicant.stage, 'interview');

    const seekerApps = await apiJson(baseUrl, '/seeker/direct-applications', { token: seekerToken });
    assert.equal(seekerApps.data.applications[0].stage, 'interview');

    // 6. Seeker opts in to recruiter discovery -> visible WITHOUT private email, address, or 10th/12th scores
    const visRes = await apiJson(baseUrl, '/seeker/visibility', {
      method: 'PUT',
      token: seekerToken,
      body: JSON.stringify({
        openToRecruiters: true,
        candidateHeadline: 'Backend TypeScript Engineer',
        availabilityStatus: 'actively_looking',
        shareResumeWithRecruiters: true,
      }),
    });
    assert.equal(visRes.status, 200);

    const poolVisible = await apiJson(baseUrl, `/recruiter/talent?jobId=${postedJobId}`, { token: recAToken });
    assert.equal(poolVisible.status, 200);
    assert.equal(poolVisible.data.candidates.length, 1);
    const card = poolVisible.data.candidates[0] as Record<string, any>;
    assert.equal(card.userId, seekerUserId);
    assert.equal(card.email, undefined);
    assert.equal(card.addressLine1, undefined);
    assert.equal(card.tenthScore, undefined);
    assert.equal(card.twelfthScore, undefined);

    // 7. Recruiter sends invite -> email hidden while pending -> revealed only after acceptance
    const invRes = await apiJson(baseUrl, '/recruiter/invites', {
      method: 'POST',
      token: recAToken,
      body: JSON.stringify({
        candidateUserId: seekerUserId,
        jobId: postedJobId,
        roleTitle: 'Senior TypeScript Engineer',
        message: 'Would love to schedule an intro call!',
      }),
    });
    assert.equal(invRes.status, 201);
    const inviteId = invRes.data.id as number;

    const pendingInvites = await apiJson(baseUrl, '/recruiter/invites', { token: recAToken });
    assert.equal(pendingInvites.data.invites[0].status, 'pending');
    assert.equal(pendingInvites.data.invites[0].candidateEmail, undefined);

    const acceptRes = await apiJson(baseUrl, `/seeker/recruiter-invites/${inviteId}/respond`, {
      method: 'POST',
      token: seekerToken,
      body: JSON.stringify({ status: 'accepted', reply: 'Happy to connect!' }),
    });
    assert.equal(acceptRes.status, 200);

    const acceptedInvites = await apiJson(baseUrl, '/recruiter/invites', { token: recAToken });
    assert.equal(acceptedInvites.data.invites[0].status, 'accepted');
    assert.equal(acceptedInvites.data.invites[0].candidateEmail, 'sam@candidate.test');

    // Role switch cannot elevate admin
    const switchRes = await apiJson(baseUrl, '/profile/role', {
      method: 'PUT',
      token: seekerToken,
      body: JSON.stringify({ accountRole: 'both', activeWorkspace: 'recruiter' }),
    });
    assert.equal(switchRes.status, 200);
    assert.equal(switchRes.data.user.accountRole, 'both');
    assert.equal(switchRes.data.user.activeWorkspace, 'recruiter');
    assert.equal(switchRes.data.user.isAdmin, false);
  } finally {
    server.close();
    db.close();
  }
});
