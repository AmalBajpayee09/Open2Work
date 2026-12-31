import type {
  AccountRole,
  ApplicantStage,
  AvailabilityStatus,
  ExperienceLevel,
  WorkplaceType,
  WorkspaceMode,
} from '../../shared/types';

export const APPLICANT_STAGES: readonly ApplicantStage[] = [
  'applied',
  'reviewing',
  'shortlisted',
  'interview',
  'offer',
  'rejected',
] as const;

export const STAGE_LABELS: Record<ApplicantStage, string> = {
  applied: 'Applied',
  reviewing: 'Reviewing',
  shortlisted: 'Shortlisted',
  interview: 'Interview',
  offer: 'Offer',
  rejected: 'Rejected',
};

export function canAccessRecruiterWorkspace(accountRole: AccountRole): boolean {
  return accountRole === 'recruiter' || accountRole === 'both';
}

export function resolveDefaultWorkspace(accountRole: AccountRole, requested?: string): WorkspaceMode {
  if (requested === 'recruiter' && canAccessRecruiterWorkspace(accountRole)) return 'recruiter';
  if (requested === 'seeker') return 'seeker';
  return accountRole === 'recruiter' ? 'recruiter' : 'seeker';
}

export function slugifyCompanyName(name: string, ownerUserId: number): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return `${base || 'employer'}-${ownerUserId}`;
}

export function normalizeSkillList(skills: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of skills) {
    const clean = s.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean.slice(0, 50));
  }
  return out;
}

export interface CandidateMatchInput {
  preferredTitles: string[];
  headline: string;
  skills: string[];
  experienceLevel: ExperienceLevel | '';
  preferredLocations: string[];
  workplacePreference: WorkplaceType | 'any';
  resumeText: string;
}

export interface JobMatchCriteria {
  query?: string;
  skills?: string[];
  experienceLevel?: ExperienceLevel | 'any' | '';
  location?: string;
  workplaceType?: WorkplaceType | 'any' | '';
}

export function computeCandidateJobFit(
  candidate: CandidateMatchInput,
  criteria: JobMatchCriteria,
): { score: number; matchedSkills: string[] } {
  const requiredSkills = normalizeSkillList(criteria.skills ?? []);
  const candSkillsLower = new Map<string, string>();
  for (const s of candidate.skills) {
    candSkillsLower.set(s.toLowerCase(), s);
  }
  const resumeLower = candidate.resumeText.toLowerCase();
  const titleBlob = `${candidate.headline} ${candidate.preferredTitles.join(' ')}`.toLowerCase();

  let score = 40;
  const matchedSkills: string[] = [];

  if (requiredSkills.length > 0) {
    for (const req of requiredSkills) {
      const reqLower = req.toLowerCase();
      if (candSkillsLower.has(reqLower) || resumeLower.includes(reqLower)) {
        matchedSkills.push(req);
      }
    }
    score += Math.round((matchedSkills.length / requiredSkills.length) * 40);
  } else {
    score += 18;
  }

  if (criteria.query && criteria.query.trim()) {
    const tokens = criteria.query
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 2);
    if (tokens.length > 0) {
      let hits = 0;
      const haystack = `${titleBlob} ${candidate.skills.join(' ').toLowerCase()} ${resumeLower}`;
      for (const tok of tokens) {
        if (haystack.includes(tok)) hits += 1;
      }
      score += Math.round((hits / tokens.length) * 18);
    }
  }

  if (criteria.experienceLevel && criteria.experienceLevel !== 'any') {
    if (candidate.experienceLevel === criteria.experienceLevel) {
      score += 10;
    } else if (!candidate.experienceLevel) {
      score += 2;
    } else {
      score -= 8;
    }
  }

  if (criteria.workplaceType && criteria.workplaceType !== 'any') {
    if (candidate.workplacePreference === 'any' || candidate.workplacePreference === criteria.workplaceType) {
      score += 6;
    }
  }

  if (criteria.location && criteria.location.trim()) {
    const locLower = criteria.location.toLowerCase();
    const locMatch = candidate.preferredLocations.some(
      (l) => l.toLowerCase().includes(locLower) || locLower.includes(l.toLowerCase()),
    );
    if (locMatch) score += 6;
  }

  return {
    score: Math.max(0, Math.min(100, score)),
    matchedSkills,
  };
}

export function isValidStageTransition(nextStage: string): nextStage is ApplicantStage {
  return (APPLICANT_STAGES as readonly string[]).includes(nextStage);
}

export function buildSafeResumeSummary(resumeText: string, maxLen = 280): string {
  const cleaned = resumeText.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen).trimEnd()}…`;
}

export function isCandidateDiscoverable(row: {
  open_to_recruiters?: number | boolean | null;
  availability_status?: string | null;
}): boolean {
  const optedIn = Number(row.open_to_recruiters) === 1 || row.open_to_recruiters === true;
  if (!optedIn) return false;
  const avail = (row.availability_status ?? 'actively_looking') as AvailabilityStatus;
  return avail !== 'not_looking';
}

export function buildDirectJobUrl(jobId: number): string {
  return `https://open2work.ai/jobs/${jobId}`;
}

export function aggregatePipelineCounts(stages: string[]): {
  total: number;
  applied: number;
  reviewing: number;
  shortlisted: number;
  interview: number;
  offer: number;
  rejected: number;
} {
  const counts = {
    total: 0,
    applied: 0,
    reviewing: 0,
    shortlisted: 0,
    interview: 0,
    offer: 0,
    rejected: 0,
  };
  for (const raw of stages) {
    counts.total += 1;
    if (raw in counts && raw !== 'total') {
      counts[raw as ApplicantStage] += 1;
    }
  }
  return counts;
}
