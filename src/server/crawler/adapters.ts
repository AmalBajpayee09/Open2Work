import type { AtsProvider, NormalizedJob } from '../../shared/types';
import { validateSafeExternalUrl } from '../auth/security';
import {
  parseAshbyJob,
  parseGreenhouseJob,
  parseLeverJob,
  parseWorkdayJob,
  type CompanyContext,
} from '../pipeline/normalizer';

export interface SourceConfig {
  sourceId: number;
  companyId: number;
  companyName: string;
  atsProvider: AtsProvider;
  atsIdentifier: string;
  sourceUrl: string;
}

export interface JobSourceAdapter {
  provider: AtsProvider;
  fetchJobs(config: SourceConfig): Promise<Record<string, unknown>[]>;
  parseJob(raw: Record<string, unknown>, ctx: CompanyContext, nowIso: string): NormalizedJob;
  normalizeJob(job: NormalizedJob): NormalizedJob;
  getCompanyMetadata(config: SourceConfig): { provider: AtsProvider; identifier: string; endpoint: string };
  healthCheck(config: SourceConfig): Promise<{ ok: boolean; latencyMs: number; status?: number; error?: string }>;
}

const ALLOWED_ATS_HOSTS: Record<AtsProvider, string[]> = {
  greenhouse: ['boards-api.greenhouse.io', 'api.greenhouse.io'],
  lever: ['api.lever.co', 'api.eu.lever.co'],
  ashby: ['api.ashbyhq.com'],
  workday: ['myworkdayjobs.com'],
  custom: [],
  direct: [],
};

const USER_AGENT = 'Open2WorkBot/1.0 (+https://open2work.ai; compliant public ATS reader)';

async function fetchJsonWithRetry(
  url: string,
  allowedHosts: string[],
  retries = 2,
): Promise<{ status: number; data: unknown }> {
  const safe = validateSafeExternalUrl(url, allowedHosts.length > 0 ? allowedHosts : undefined);
  if (!safe.ok) {
    throw new Error(`Blocked unsafe source URL: ${safe.reason}`);
  }

  let lastError: Error | null = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(safe.url.toString(), {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': USER_AGENT,
        },
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (response.status === 429 || response.status >= 500) {
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt)));
          continue;
        }
        throw new Error(`ATS endpoint returned HTTP ${response.status}`);
      }
      if (!response.ok) {
        throw new Error(`ATS endpoint returned HTTP ${response.status}`);
      }
      const data = (await response.json()) as unknown;
      return { status: response.status, data };
    } catch (err) {
      clearTimeout(timeout);
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt)));
      }
    }
  }
  throw lastError ?? new Error('Unknown fetch failure');
}

export function buildSourceUrl(provider: AtsProvider, identifier: string, customUrl?: string): string {
  const cleanId = encodeURIComponent(identifier.trim());
  switch (provider) {
    case 'greenhouse':
      return `https://boards-api.greenhouse.io/v1/boards/${cleanId}/jobs?content=true`;
    case 'lever':
      return `https://api.lever.co/v0/postings/${cleanId}?mode=json`;
    case 'ashby':
      return `https://api.ashbyhq.com/posting-api/job-board/${cleanId}`;
    case 'workday':
    case 'custom':
    case 'direct':
      return (customUrl ?? '').trim();
  }
}

class GreenhouseAdapter implements JobSourceAdapter {
  provider: AtsProvider = 'greenhouse';

  getCompanyMetadata(config: SourceConfig) {
    return {
      provider: this.provider,
      identifier: config.atsIdentifier,
      endpoint: config.sourceUrl || buildSourceUrl('greenhouse', config.atsIdentifier),
    };
  }

  async fetchJobs(config: SourceConfig): Promise<Record<string, unknown>[]> {
    const endpoint = this.getCompanyMetadata(config).endpoint;
    const { data } = await fetchJsonWithRetry(endpoint, ALLOWED_ATS_HOSTS.greenhouse);
    const payload = data as { jobs?: Record<string, unknown>[] };
    return Array.isArray(payload.jobs) ? payload.jobs : [];
  }

  parseJob(raw: Record<string, unknown>, ctx: CompanyContext, nowIso: string): NormalizedJob {
    return parseGreenhouseJob(raw, ctx, nowIso);
  }

  normalizeJob(job: NormalizedJob): NormalizedJob {
    return job;
  }

  async healthCheck(config: SourceConfig) {
    const started = Date.now();
    try {
      const endpoint = this.getCompanyMetadata(config).endpoint;
      const { status } = await fetchJsonWithRetry(endpoint, ALLOWED_ATS_HOSTS.greenhouse, 0);
      return { ok: status >= 200 && status < 300, latencyMs: Date.now() - started, status };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : 'Health check failed',
      };
    }
  }
}

class LeverAdapter implements JobSourceAdapter {
  provider: AtsProvider = 'lever';

  getCompanyMetadata(config: SourceConfig) {
    return {
      provider: this.provider,
      identifier: config.atsIdentifier,
      endpoint: config.sourceUrl || buildSourceUrl('lever', config.atsIdentifier),
    };
  }

  async fetchJobs(config: SourceConfig): Promise<Record<string, unknown>[]> {
    const endpoint = this.getCompanyMetadata(config).endpoint;
    const { data } = await fetchJsonWithRetry(endpoint, ALLOWED_ATS_HOSTS.lever);
    return Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  }

  parseJob(raw: Record<string, unknown>, ctx: CompanyContext, nowIso: string): NormalizedJob {
    return parseLeverJob(raw, ctx, nowIso);
  }

  normalizeJob(job: NormalizedJob): NormalizedJob {
    return job;
  }

  async healthCheck(config: SourceConfig) {
    const started = Date.now();
    try {
      const endpoint = this.getCompanyMetadata(config).endpoint;
      const { status } = await fetchJsonWithRetry(endpoint, ALLOWED_ATS_HOSTS.lever, 0);
      return { ok: status >= 200 && status < 300, latencyMs: Date.now() - started, status };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : 'Health check failed',
      };
    }
  }
}

class AshbyAdapter implements JobSourceAdapter {
  provider: AtsProvider = 'ashby';

  getCompanyMetadata(config: SourceConfig) {
    return {
      provider: this.provider,
      identifier: config.atsIdentifier,
      endpoint: config.sourceUrl || buildSourceUrl('ashby', config.atsIdentifier),
    };
  }

  async fetchJobs(config: SourceConfig): Promise<Record<string, unknown>[]> {
    const endpoint = this.getCompanyMetadata(config).endpoint;
    const { data } = await fetchJsonWithRetry(endpoint, ALLOWED_ATS_HOSTS.ashby);
    const payload = data as { jobs?: Record<string, unknown>[] };
    return Array.isArray(payload.jobs) ? payload.jobs : [];
  }

  parseJob(raw: Record<string, unknown>, ctx: CompanyContext, nowIso: string): NormalizedJob {
    return parseAshbyJob(raw, ctx, nowIso);
  }

  normalizeJob(job: NormalizedJob): NormalizedJob {
    return job;
  }

  async healthCheck(config: SourceConfig) {
    const started = Date.now();
    try {
      const endpoint = this.getCompanyMetadata(config).endpoint;
      const { status } = await fetchJsonWithRetry(endpoint, ALLOWED_ATS_HOSTS.ashby, 0);
      return { ok: status >= 200 && status < 300, latencyMs: Date.now() - started, status };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : 'Health check failed',
      };
    }
  }
}

class WorkdayAdapter implements JobSourceAdapter {
  provider: AtsProvider = 'workday';

  getCompanyMetadata(config: SourceConfig) {
    return {
      provider: this.provider,
      identifier: config.atsIdentifier,
      endpoint: config.sourceUrl,
    };
  }

  async fetchJobs(config: SourceConfig): Promise<Record<string, unknown>[]> {
    const endpoint = config.sourceUrl;
    const { data } = await fetchJsonWithRetry(endpoint, ALLOWED_ATS_HOSTS.workday);
    const payload = data as { jobPostings?: Record<string, unknown>[]; jobs?: Record<string, unknown>[] };
    const list = payload.jobPostings ?? payload.jobs ?? [];
    return Array.isArray(list) ? list : [];
  }

  parseJob(raw: Record<string, unknown>, ctx: CompanyContext, nowIso: string): NormalizedJob {
    return parseWorkdayJob(raw, ctx, nowIso);
  }

  normalizeJob(job: NormalizedJob): NormalizedJob {
    return job;
  }

  async healthCheck(config: SourceConfig) {
    const started = Date.now();
    try {
      const { status } = await fetchJsonWithRetry(config.sourceUrl, ALLOWED_ATS_HOSTS.workday, 0);
      return { ok: status >= 200 && status < 300, latencyMs: Date.now() - started, status };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : 'Health check failed',
      };
    }
  }
}

class CustomJsonAdapter implements JobSourceAdapter {
  provider: AtsProvider = 'custom';

  getCompanyMetadata(config: SourceConfig) {
    return {
      provider: this.provider,
      identifier: config.atsIdentifier,
      endpoint: config.sourceUrl,
    };
  }

  async fetchJobs(config: SourceConfig): Promise<Record<string, unknown>[]> {
    const { data } = await fetchJsonWithRetry(config.sourceUrl, []);
    if (Array.isArray(data)) return data as Record<string, unknown>[];
    const payload = data as { jobs?: Record<string, unknown>[] };
    return Array.isArray(payload.jobs) ? payload.jobs : [];
  }

  parseJob(raw: Record<string, unknown>, ctx: CompanyContext, nowIso: string): NormalizedJob {
    return parseWorkdayJob(raw, ctx, nowIso);
  }

  normalizeJob(job: NormalizedJob): NormalizedJob {
    return job;
  }

  async healthCheck(config: SourceConfig) {
    const started = Date.now();
    try {
      const { status } = await fetchJsonWithRetry(config.sourceUrl, [], 0);
      return { ok: status >= 200 && status < 300, latencyMs: Date.now() - started, status };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : 'Health check failed',
      };
    }
  }
}

class DirectEmployerAdapter implements JobSourceAdapter {
  provider: AtsProvider = 'direct';

  getCompanyMetadata(config: SourceConfig) {
    return {
      provider: this.provider,
      identifier: config.atsIdentifier,
      endpoint: config.sourceUrl || '',
    };
  }

  async fetchJobs(): Promise<Record<string, unknown>[]> {
    return [];
  }

  parseJob(_raw: Record<string, unknown>, ctx: CompanyContext, nowIso: string): NormalizedJob {
    return {
      companyId: ctx.companyId,
      companyName: ctx.companyName,
      externalJobId: '',
      title: '',
      location: '',
      department: '',
      employmentType: 'unspecified',
      workplaceType: 'unspecified',
      experienceLevel: 'unspecified',
      description: '',
      requirements: '',
      salaryMin: null,
      salaryMax: null,
      currency: null,
      applicationUrl: '',
      sourceUrl: '',
      postedAt: null,
      firstSeenAt: nowIso,
      lastSeenAt: nowIso,
      lastModifiedAt: nowIso,
      contentHash: '',
      status: 'active',
    };
  }

  normalizeJob(job: NormalizedJob): NormalizedJob {
    return job;
  }

  async healthCheck() {
    return { ok: true, latencyMs: 0, status: 200 };
  }
}

const ADAPTERS: Record<AtsProvider, JobSourceAdapter> = {
  greenhouse: new GreenhouseAdapter(),
  lever: new LeverAdapter(),
  ashby: new AshbyAdapter(),
  workday: new WorkdayAdapter(),
  custom: new CustomJsonAdapter(),
  direct: new DirectEmployerAdapter(),
};

export function getJobSourceAdapter(provider: AtsProvider): JobSourceAdapter {
  return ADAPTERS[provider] ?? ADAPTERS.custom;
}
