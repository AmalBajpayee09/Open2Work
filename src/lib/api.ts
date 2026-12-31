import type {
  AccountRole,
  AdminStats,
  AgentOverviewStats,
  ApplicantStage,
  AvailabilityStatus,
  CandidateDossier,
  Company,
  CustomAnswerItem,
  DashboardStats,
  JobApplicationRecord,
  JobRecord,
  NotificationItem,
  NotificationPreferences,
  PublicMetrics,
  RealtimeEventPayload,
  RecruiterApplicantRecord,
  RecruiterDashboardStats,
  RecruiterInviteRecord,
  RecruiterJobRecord,
  RecruiterProfile,
  SeekerDirectApplicationRecord,
  Subscription,
  TalentCandidateRecord,
  User,
  UserProfile,
  WorkspaceMode,
} from '../shared/types';

// Keep JWT access token strictly in JS memory (never localStorage or sessionStorage)
let inMemoryAccessToken: string | null = null;

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}, retryRefresh = true): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (inMemoryAccessToken) {
    headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
  }

  const response = await fetch(`/api/v1${path}`, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (response.status === 401 && retryRefresh && !path.startsWith('/auth/')) {
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      return request<T>(path, init, false);
    }
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ApiError(
      typeof data.error === 'string' ? data.error : `Request failed (${response.status})`,
      response.status,
    );
  }
  return data as T;
}

export async function tryRefreshSession(): Promise<{ user: User; accessToken: string } | null> {
  try {
    const response = await fetch('/api/v1/auth/refresh', {
      method: 'POST',
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
      },
      credentials: 'include',
    });
    if (!response.ok) {
      setAccessToken(null);
      return null;
    }
    const data = (await response.json()) as { authenticated?: boolean; user: User | null; accessToken: string | null };
    if (!data.user || !data.accessToken) {
      setAccessToken(null);
      return null;
    }
    setAccessToken(data.accessToken);
    return { user: data.user, accessToken: data.accessToken };
  } catch {
    return null;
  }
}

export const api = {
  getPublicMetrics: () => request<PublicMetrics>('/public/metrics', {}, false),
  getCategories: () =>
    request<{ categories: Array<{ id: number; slug: string; name: string; description: string; job_count: number }> }>(
      '/categories',
      {},
      false,
    ),
  getCompanies: () => request<{ companies: Company[] }>('/companies', {}, false),

  register: async (payload: { email: string; password: string; fullName: string; accountRole?: AccountRole }) => {
    const res = await request<{ user: User; accessToken: string; localVerificationToken?: string }>(
      '/auth/register',
      { method: 'POST', body: JSON.stringify(payload) },
      false,
    );
    setAccessToken(res.accessToken);
    return res;
  },
  login: async (payload: { email: string; password: string }) => {
    const res = await request<{ user: User; accessToken: string }>(
      '/auth/login',
      { method: 'POST', body: JSON.stringify(payload) },
      false,
    );
    setAccessToken(res.accessToken);
    return res;
  },
  logout: async () => {
    await request<{ ok: boolean }>('/auth/logout', { method: 'POST' }, false).catch(() => {});
    setAccessToken(null);
  },
  verifyEmail: (token: string) =>
    request<{ ok: boolean; user: User }>('/auth/verify-email', { method: 'POST', body: JSON.stringify({ token }) }, false),
  forgotPassword: (email: string) =>
    request<{ ok: boolean; message: string; localResetToken?: string }>(
      '/auth/forgot-password',
      { method: 'POST', body: JSON.stringify({ email }) },
      false,
    ),
  resetPassword: (token: string, password: string) =>
    request<{ ok: boolean; message: string }>(
      '/auth/reset-password',
      { method: 'POST', body: JSON.stringify({ token, password }) },
      false,
    ),
  getAdminStatus: () =>
    request<{ isAdmin: boolean; hasAnyAdmin: boolean; requiresPasscode: boolean; canBootstrapFirstAdmin: boolean }>(
      '/auth/admin-status',
    ),
  claimAdmin: async (passcode: string) => {
    const res = await request<{ user: User; accessToken: string }>('/auth/claim-admin', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    });
    setAccessToken(res.accessToken);
    return res;
  },

  getProfile: () => request<{ profile: UserProfile }>('/profile'),
  updateProfile: (
    payload: Omit<UserProfile, 'userId'> & { completeOnboarding?: boolean; createInitialSubscription?: boolean },
  ) => request<{ ok: boolean; user: User }>('/profile', { method: 'PUT', body: JSON.stringify(payload) }),

  getDashboardStats: () => request<DashboardStats>('/dashboard/stats'),

  getJobs: (params: Record<string, string | number | boolean | undefined>) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '' && v !== false) {
        qs.set(k, String(v));
      }
    }
    return request<{
      jobs: JobRecord[];
      pagination: { page: number; pageSize: number; total: number; totalPages: number };
    }>(`/jobs?${qs.toString()}`);
  },
  getRecentJobs: (limit = 8) => request<{ jobs: JobRecord[] }>(`/jobs/recent?limit=${limit}`),
  getJobDetail: (id: number) =>
    request<{
      job: JobRecord;
      versions: Array<{ id: number; version_number: number; change_summary: string; created_at: string }>;
    }>(`/jobs/${id}`),
  classifyJobAI: (id: number) =>
    request<{
      classification: {
        categories: Array<{ name: string; confidence: number }>;
        skills: string[];
        experienceLevel: string;
        layer: 'deterministic' | 'hybrid_ai';
      };
    }>(`/jobs/${id}/classify`, { method: 'POST' }),

  getSubscriptions: () => request<{ subscriptions: Subscription[] }>('/subscriptions'),
  createSubscription: (payload: Omit<Subscription, 'id' | 'userId' | 'createdAt' | 'updatedAt' | 'matchCount'>) =>
    request<{ subscription: Subscription; matchedCount: number }>('/subscriptions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateSubscription: (
    id: number,
    payload: Omit<Subscription, 'id' | 'userId' | 'createdAt' | 'updatedAt' | 'matchCount'>,
  ) =>
    request<{ subscription: Subscription; matchedCount: number }>(`/subscriptions/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  toggleSubscriptionStatus: (id: number, isActive: boolean) =>
    request<{ subscription: Subscription }>(`/subscriptions/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    }),
  deleteSubscription: (id: number) => request<{ ok: boolean }>(`/subscriptions/${id}`, { method: 'DELETE' }),

  watchSavedJob: (jobId: number, years: number | null) =>
    request<{ ok: boolean }>(`/saved-jobs/${jobId}/watch`, { method: 'PATCH', body: JSON.stringify({ years }) }),
  getSavedJobs: () => request<{ jobs: JobRecord[] }>('/saved-jobs'),
  saveJob: (jobId: number) => request<{ ok: boolean }>(`/saved-jobs/${jobId}`, { method: 'POST' }),
  unsaveJob: (jobId: number) => request<{ ok: boolean }>(`/saved-jobs/${jobId}`, { method: 'DELETE' }),

  getNotifications: (unreadOnly = false) =>
    request<{
      notifications: NotificationItem[];
      deliveries: Array<{
        id: number;
        channel: string;
        recipient: string;
        status: string;
        retry_count: number;
        error_message: string | null;
        sent_at: string | null;
        created_at: string;
        title: string;
      }>;
    }>(`/notifications${unreadOnly ? '?unreadOnly=true' : ''}`),
  markNotificationRead: (id: number) => request<{ ok: boolean }>(`/notifications/${id}/read`, { method: 'PATCH' }),
  markAllNotificationsRead: () => request<{ ok: boolean }>('/notifications/read-all', { method: 'POST' }),
  getNotificationPreferences: () => request<{ preferences: NotificationPreferences }>('/notifications/preferences'),
  updateNotificationPreferences: (payload: Omit<NotificationPreferences, 'userId'>) =>
    request<{ ok: boolean; preferences: NotificationPreferences }>('/notifications/preferences', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // Admin
  getAdminStats: () => request<AdminStats>('/admin/stats'),
  getAdminCompanies: () => request<{ companies: Company[] }>('/admin/companies'),
  createAdminCompany: (payload: {
    name: string;
    website: string;
    careerPageUrl: string;
    atsProvider: Company['atsProvider'];
    atsIdentifier: string;
    sourceUrl?: string;
    monitoringFrequencyMinutes: number;
    isActive: boolean;
  }) => request<{ company: Company }>('/admin/companies', { method: 'POST', body: JSON.stringify(payload) }),
  updateAdminCompany: (
    id: number,
    payload: {
      name: string;
      website: string;
      careerPageUrl: string;
      atsProvider: Company['atsProvider'];
      atsIdentifier: string;
      sourceUrl?: string;
      monitoringFrequencyMinutes: number;
      isActive: boolean;
    },
  ) => request<{ company: Company }>(`/admin/companies/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  toggleSourceStatus: (sourceId: number, isActive: boolean) =>
    request<{ ok: boolean }>(`/admin/sources/${sourceId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    }),
  triggerSourceCrawl: (sourceId: number) =>
    request<{
      result: {
        crawlRunId: number;
        status: string;
        jobsFetched: number;
        jobsNew: number;
        jobsUpdated: number;
        jobsClosed: number;
        persisted?: boolean;
        persistedJobCount?: number;
        errorMessage?: string;
      };
    }>(`/admin/crawlers/${sourceId}/run`, { method: 'POST' }),
  triggerAllCrawls: () =>
    request<{
      results: Array<{
        sourceId: number;
        status: string;
        jobsFetched: number;
        jobsNew: number;
        jobsUpdated?: number;
        jobsClosed?: number;
        persisted?: boolean;
      }>;
    }>('/admin/crawlers/run-all', { method: 'POST' }),
  createCategory: (name: string, description: string) =>
    request<{ id: number; name: string }>('/admin/categories', {
      method: 'POST',
      body: JSON.stringify({ name, description }),
    }),
  getAuditLogs: () =>
    request<{
      logs: Array<{
        id: number;
        action: string;
        target_type: string;
        target_id: string | null;
        metadata_json: string;
        created_at: string;
        actor_email: string | null;
      }>;
    }>('/admin/audit-logs'),

  // Candidate Dossier / Vault & Q&A Memory Bank
  getDossier: () =>
    request<{
      dossier: CandidateDossier;
      customAnswers: CustomAnswerItem[];
      geminiConfigured: boolean;
    }>('/dossier'),
  updateDossier: (payload: Partial<CandidateDossier>) =>
    request<{ dossier: CandidateDossier; user: User; geminiConfigured: boolean }>('/dossier', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  parseResumePdf: (file: File) =>
    request<{
      fileName: string;
      text: string;
      pageCount: number;
      characterCount: number;
      warning?: string;
      pdfSaved?: boolean;
    }>('/dossier/parse-resume-pdf', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/pdf',
        'X-File-Name': encodeURIComponent(file.name),
      },
      body: file,
    }),
  fetchMasterResumePdfBlob: async (): Promise<Blob> => {
    const headers = new Headers();
    headers.set('X-Requested-With', 'XMLHttpRequest');
    if (inMemoryAccessToken) {
      headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
    }
    const response = await fetch('/api/v1/dossier/master-resume-pdf', {
      method: 'GET',
      headers,
      credentials: 'include',
    });
    if (!response.ok) {
      const errData = (await response.json().catch(() => ({}))) as { error?: string };
      throw new ApiError(errData.error || `Unable to load PDF preview (${response.status})`, response.status);
    }
    return response.blob();
  },
  addCustomAnswer: (payload: { questionLabel: string; answerValue: string; category?: string }) =>
    request<{ customAnswers: CustomAnswerItem[] }>('/dossier/custom-answers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteCustomAnswer: (id: number) =>
    request<{ ok: boolean }>(`/dossier/custom-answers/${id}`, { method: 'DELETE' }),

  // Agentic Auto-Apply Pipeline
  getAgentOverview: () => request<{ overview: AgentOverviewStats }>('/agent/overview'),
  getApplications: () => request<{ applications: JobApplicationRecord[] }>('/applications'),
  getApplication: (id: number) => request<{ application: JobApplicationRecord }>(`/applications/${id}`),
  applyWithAgent: (jobId: number) =>
    request<{ application: JobApplicationRecord }>(`/applications/apply/${jobId}`, { method: 'POST' }),
  submitApplicationAnswers: (id: number, answers: Record<string, string>, saveToDossier = true) =>
    request<{ application: JobApplicationRecord }>(`/applications/${id}/answers`, {
      method: 'POST',
      body: JSON.stringify({ answers, saveToDossier }),
    }),
  regenerateApplicationResume: (id: number) =>
    request<{ application: JobApplicationRecord }>(`/applications/${id}/regenerate-resume`, {
      method: 'POST',
    }),
  confirmApplicationSubmitted: (id: number, receiptNote?: string) =>
    request<{ application: JobApplicationRecord }>(`/applications/${id}/confirm-submitted`, {
      method: 'POST',
      body: JSON.stringify({ receiptNote }),
    }),
  deleteApplication: (id: number) =>
    request<{ ok: boolean }>(`/applications/${id}`, { method: 'DELETE' }),
  getTailoredResumes: () =>
    request<{
      resumes: Array<{
        id: number;
        job_id: number;
        application_id: number;
        mode: string;
        ats_score: number;
        created_at: string;
        job_title: string;
        company_name: string;
      }>;
    }>('/tailored-resumes'),

  // Dual-Role Workspace & Seeker Direct Apply / Recruiter Visibility
  updateRoleWorkspace: (accountRole: AccountRole, activeWorkspace: WorkspaceMode) =>
    request<{ user: User }>('/profile/role', {
      method: 'PUT',
      body: JSON.stringify({ accountRole, activeWorkspace }),
    }),
  updateSeekerVisibility: (payload: {
    openToRecruiters: boolean;
    candidateHeadline: string;
    availabilityStatus: AvailabilityStatus;
    shareResumeWithRecruiters: boolean;
  }) =>
    request<{ ok: boolean }>('/seeker/visibility', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  directApplyToJob: (
    jobId: number,
    payload: {
      coverNote: string;
      phone?: string;
      location?: string;
      linkedinUrl?: string;
      githubUrl?: string;
      shareResumePdf?: boolean;
    },
  ) =>
    request<{
      application: { id: number; jobId: number; jobTitle: string; companyName: string; stage: ApplicantStage; matchScore: number };
    }>(`/jobs/${jobId}/direct-apply`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getSeekerDirectApplications: () =>
    request<{ applications: SeekerDirectApplicationRecord[] }>('/seeker/direct-applications'),
  getSeekerInvites: () => request<{ invites: RecruiterInviteRecord[] }>('/seeker/recruiter-invites'),
  respondToRecruiterInvite: (id: number, status: 'accepted' | 'declined', reply = '') =>
    request<{ ok: boolean; status: string }>(`/seeker/recruiter-invites/${id}/respond`, {
      method: 'POST',
      body: JSON.stringify({ status, reply }),
    }),

  // Recruiter Workspace
  getRecruiterProfile: () => request<{ profile: RecruiterProfile }>('/recruiter/profile'),
  updateRecruiterProfile: (payload: Omit<RecruiterProfile, 'userId' | 'companyId' | 'updatedAt'> & { completeOnboarding?: boolean }) =>
    request<{ profile: RecruiterProfile; user: User }>('/recruiter/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  getRecruiterStats: () => request<{ stats: RecruiterDashboardStats }>('/recruiter/stats'),
  getRecruiterJobs: () => request<{ jobs: RecruiterJobRecord[] }>('/recruiter/jobs'),
  createRecruiterJob: (payload: {
    title: string;
    location: string;
    department: string;
    employmentType: RecruiterJobRecord['employmentType'];
    workplaceType: RecruiterJobRecord['workplaceType'];
    experienceLevel: RecruiterJobRecord['experienceLevel'];
    description: string;
    requirements: string;
    salaryMin?: number | null;
    salaryMax?: number | null;
    currency?: string | null;
    applicationUrl?: string;
    skills: string[];
  }) =>
    request<{ job: RecruiterJobRecord }>('/recruiter/jobs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateRecruiterJob: (
    id: number,
    payload: {
      title: string;
      location: string;
      department: string;
      employmentType: RecruiterJobRecord['employmentType'];
      workplaceType: RecruiterJobRecord['workplaceType'];
      experienceLevel: RecruiterJobRecord['experienceLevel'];
      description: string;
      requirements: string;
      salaryMin?: number | null;
      salaryMax?: number | null;
      currency?: string | null;
      applicationUrl?: string;
      skills: string[];
    },
  ) =>
    request<{ job: RecruiterJobRecord }>(`/recruiter/jobs/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  toggleRecruiterJobStatus: (id: number, status: 'active' | 'closed') =>
    request<{ ok: boolean; status: string }>(`/recruiter/jobs/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  deleteRecruiterJob: (id: number) =>
    request<{ ok: boolean }>(`/recruiter/jobs/${id}`, { method: 'DELETE' }),
  getRecruiterApplicants: (params?: { jobId?: number; stage?: string }) => {
    const qs = new URLSearchParams();
    if (params?.jobId) qs.set('jobId', String(params.jobId));
    if (params?.stage && params.stage !== 'all') qs.set('stage', params.stage);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ applicants: RecruiterApplicantRecord[] }>(`/recruiter/applicants${suffix}`);
  },
  updateApplicantStage: (id: number, stage: ApplicantStage, recruiterNotes?: string) =>
    request<{ applicant: RecruiterApplicantRecord }>(`/recruiter/applicants/${id}/stage`, {
      method: 'PATCH',
      body: JSON.stringify({ stage, recruiterNotes }),
    }),
  fetchApplicantResumePdfBlob: async (applicationId: number): Promise<Blob> => {
    const headers = new Headers();
    headers.set('X-Requested-With', 'XMLHttpRequest');
    if (inMemoryAccessToken) {
      headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
    }
    const response = await fetch(`/api/v1/recruiter/applicants/${applicationId}/resume-pdf`, {
      method: 'GET',
      headers,
      credentials: 'include',
    });
    if (!response.ok) {
      const errData = (await response.json().catch(() => ({}))) as { error?: string };
      throw new ApiError(errData.error || `Unable to load resume PDF (${response.status})`, response.status);
    }
    return response.blob();
  },
  searchTalentPool: (params: Record<string, string | number | undefined>) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '' && v !== 'any') qs.set(k, String(v));
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ candidates: TalentCandidateRecord[] }>(`/recruiter/talent${suffix}`);
  },
  getRecruiterInvites: () => request<{ invites: RecruiterInviteRecord[] }>('/recruiter/invites'),
  sendRecruiterInvite: (payload: { candidateUserId: number; jobId?: number | null; roleTitle: string; message: string }) =>
    request<{ id: number; ok: boolean }>('/recruiter/invites', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

export function subscribeToRealtimeEvents(onEvent: (event: RealtimeEventPayload) => void): () => void {
  const controller = new AbortController();
  let stopped = false;
  let retryTimer: number | null = null;

  const connect = async () => {
    if (stopped || !inMemoryAccessToken) return;
    try {
      const response = await fetch('/api/v1/events', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${inMemoryAccessToken}`,
          Accept: 'text/event-stream',
          'X-Requested-With': 'XMLHttpRequest',
        },
        credentials: 'include',
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        if (!stopped) {
          retryTimer = window.setTimeout(connect, 5000);
        }
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!stopped) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() ?? '';

        for (const chunk of chunks) {
          const dataLines = chunk
            .split('\n')
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trim());
          if (dataLines.length === 0) continue;
          try {
            const payload = JSON.parse(dataLines.join('\n')) as RealtimeEventPayload;
            onEvent(payload);
          } catch {
            // Ignore malformed SSE comment/chunk
          }
        }
      }
    } catch {
      // Aborted or disconnected
    }

    if (!stopped && !controller.signal.aborted) {
      retryTimer = window.setTimeout(connect, 5000);
    }
  };

  void connect();

  return () => {
    stopped = true;
    if (retryTimer !== null) window.clearTimeout(retryTimer);
    controller.abort();
  };
}

export function formatLocalTime(iso: string | null | undefined): string {
  if (!iso) return 'Not available';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Not available';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d);
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

export function formatEnumLabel(val: string): string {
  if (!val || val === 'unspecified') return 'Unspecified';
  return val
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
