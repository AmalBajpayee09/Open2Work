export type AtsProvider = 'greenhouse' | 'lever' | 'ashby' | 'workday' | 'custom' | 'direct';
export type AccountRole = 'job_seeker' | 'recruiter' | 'both';
export type WorkspaceMode = 'seeker' | 'recruiter';
export type AvailabilityStatus = 'actively_looking' | 'open_to_offers' | 'not_looking';
export type ApplicantStage = 'applied' | 'reviewing' | 'shortlisted' | 'interview' | 'offer' | 'rejected';
export type InviteStatus = 'pending' | 'accepted' | 'declined';
export type WorkplaceType = 'remote' | 'hybrid' | 'onsite' | 'unspecified';
export type EmploymentType = 'full_time' | 'part_time' | 'contract' | 'internship' | 'unspecified';
export type ExperienceLevel = 'intern' | 'entry' | 'mid' | 'senior' | 'staff' | 'lead' | 'unspecified';
export type JobStatus = 'active' | 'updated' | 'closed';
export type NotificationFrequency = 'instant' | 'digest_30m' | 'daily' | 'weekly';
export type NotificationScope = 'new_only' | 'new_and_updated';
export type CrawlHealth = 'healthy' | 'degraded' | 'error' | 'pending';

export interface User {
  id: number;
  email: string;
  fullName: string;
  emailVerified: boolean;
  isAdmin: boolean;
  accountRole: AccountRole;
  activeWorkspace: WorkspaceMode;
  onboardingCompleted: boolean;
  createdAt: string;
}

export interface UserProfile {
  userId: number;
  fullName: string;
  preferredTitles: string[];
  experienceLevel: ExperienceLevel | '';
  preferredLocations: string[];
  workplacePreference: WorkplaceType | 'any';
  preferredCompanies: string[];
  skills: string[];
  employmentType: EmploymentType | 'any';
  notificationFrequency: NotificationFrequency;
}

export interface Subscription {
  id: number;
  userId: number;
  roleTitle: string;
  altTitleKeywords: string[];
  includeKeywords: string[];
  excludeKeywords: string[];
  preferredLocations: string[];
  workplacePreference: WorkplaceType | 'any';
  experienceLevel: ExperienceLevel | 'any';
  preferredCompanies: string[];
  excludedCompanies: string[];
  employmentType: EmploymentType | 'any';
  minMatchScore: number;
  notifyChannels: {
    inApp: boolean;
    email: boolean;
    browserPush: boolean;
  };
  notifyFrequency: NotificationFrequency;
  notifyScope: NotificationScope;
  isActive: boolean;
  matchCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface Company {
  id: number;
  name: string;
  slug: string;
  website: string;
  careerPageUrl: string;
  atsProvider: AtsProvider;
  atsIdentifier: string;
  adapterType: string;
  monitoringFrequencyMinutes: number;
  isActive: boolean;
  sourceId: number;
  sourceUrl: string;
  sourceActive: boolean;
  scanHealth: CrawlHealth;
  lastSuccessfulScanAt: string | null;
  lastDiscoveredJobAt: string | null;
  activeJobCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface NormalizedJob {
  externalJobId: string;
  title: string;
  companyId: number;
  companyName: string;
  location: string;
  department: string;
  employmentType: EmploymentType;
  workplaceType: WorkplaceType;
  description: string;
  requirements: string;
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
  experienceLevel: ExperienceLevel;
  applicationUrl: string;
  sourceUrl: string;
  postedAt: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  lastModifiedAt: string;
  contentHash: string;
  status: JobStatus;
}

export interface EligibilityCheck {
  label: 'Residence' | 'Graduation' | 'Experience' | 'Sponsorship';
  status: 'aligned' | 'conflict' | 'review';
  reason: string;
  evidence?: string;
}

export interface JobRecord {
  eligibility?: EligibilityCheck[];
  id: number;
  sourceId: number;
  companyId: number;
  companyName: string;
  companyWebsite: string;
  atsProvider: AtsProvider;
  externalJobId: string;
  title: string;
  location: string;
  department: string;
  employmentType: EmploymentType;
  workplaceType: WorkplaceType;
  description: string;
  requirements: string;
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
  experienceLevel: ExperienceLevel;
  applicationUrl: string;
  sourceUrl: string;
  postedAt: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  lastModifiedAt: string;
  status: JobStatus;
  categories: string[];
  skills: string[];
  matchScore: number | null;
  matchReasons: string[];
  isSaved: boolean;
  watchYears?: number | null;
  minimumYears?: number | null;
  isNew: boolean;
  isUpdated: boolean;
  isDirectPost?: boolean;
  hasDirectApplied?: boolean;
  directApplicationStage?: ApplicantStage | null;
}

export interface NotificationItem {
  id: number;
  userId: number;
  jobId: number | null;
  subscriptionId: number | null;
  eventType:
    | 'new_match'
    | 'job_updated'
    | 'job_closed'
    | 'opportunity_recovery'
    | 'high_match'
    | 'agent_action_required'
    | 'agent_ready'
    | 'agent_submitted'
    | 'new_applicant'
    | 'application_stage_changed'
    | 'recruiter_invite'
    | 'invite_responded';
  title: string;
  message: string;
  matchScore: number | null;
  isRead: boolean;
  createdAt: string;
  jobTitle?: string;
  companyName?: string;
  applicationUrl?: string;
}

export interface NotificationPreferences {
  userId: number;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  browserPushEnabled: boolean;
  frequency: NotificationFrequency;
  scope: NotificationScope;
  repeatNotifications: boolean;
}

export interface CrawlRun {
  id: number;
  sourceId: number;
  companyName: string;
  atsProvider: AtsProvider;
  status: 'running' | 'completed' | 'failed';
  jobsFetched: number;
  jobsNew: number;
  jobsUpdated: number;
  jobsClosed: number;
  durationMs: number | null;
  errorMessage: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface PublicMetrics {
  trackedCompanies: number;
  activeSources: number;
  discoveredJobs: number;
  jobsDiscoveredToday: number;
  lastSuccessfulScanAt: string | null;
  supportedAdapters: string[];
}

export interface DashboardStats {
  newMatchingJobs: number;
  jobsDiscoveredToday: number;
  activeSubscriptions: number;
  savedJobsCount: number;
  unreadNotifications: number;
  totalActiveJobs: number;
  discoverySeries: Array<{ date: string; discovered: number; matched: number }>;
  categoryBreakdown: Array<{ category: string; count: number }>;
  activeAgentRuns?: number;
  awaitingInputCount?: number;
  submittedApplicationsCount?: number;
}

export interface AdminStats {
  totalUsers: number;
  activeSubscriptions: number;
  totalCompanies: number;
  activeSources: number;
  totalDiscoveredJobs: number;
  jobsDiscoveredToday: number;
  crawlerRunning: boolean;
  healthySources: number;
  degradedSources: number;
  errorSources: number;
  notificationsSentTotal: number;
  notificationsFailedTotal: number;
  recentRuns: CrawlRun[];
  recentErrors: Array<{
    id: number;
    sourceId: number;
    companyName: string;
    errorType: string;
    message: string;
    createdAt: string;
  }>;
}

export type ScoreType = 'cgpa' | 'percentage' | '';
export type SubmitMode = 'auto_submit' | 'review_first';
export type ApplicationStatus =
  | 'queued'
  | 'inspecting_form'
  | 'tailoring_resume'
  | 'awaiting_user_input'
  | 'ready_to_submit'
  | 'submitting'
  | 'submitted'
  | 'handoff_required'
  | 'failed'
  | 'cancelled';

export interface CandidateDossier {
  userId: number;
  fullName: string;
  email: string;
  phone: string;
  linkedinUrl: string;
  githubUrl: string;
  portfolioUrl: string;
  addressLine1: string;
  addressCity: string;
  addressState: string;
  addressPostalCode: string;
  addressCountry: string;
  tenthSchool: string;
  tenthYear: string;
  tenthScoreType: ScoreType;
  tenthScore: string;
  twelfthSchool: string;
  twelfthYear: string;
  twelfthScoreType: ScoreType;
  twelfthScore: string;
  degreeName: string;
  degreeMajor: string;
  degreeInstitution: string;
  degreeYear: string;
  degreeScoreType: ScoreType;
  degreeScore: string;
  yearsOfExperience: string;
  workAuthorized: boolean | null;
  requiresSponsorship: boolean | null;
  willingToRelocate: boolean | null;
  noticePeriod: string;
  expectedSalary: string;
  currentLocation: string;
  masterResumeText: string;
  masterResumeUpdatedAt: string | null;
  masterResumePdfName: string;
  hasMasterResumePdf: boolean;
  autoApplyEnabled: boolean;
  autoApplyMinScore: number;
  autoTailorResume: boolean;
  pauseForMissingInfo: boolean;
  submitMode: SubmitMode;
  dailyApplicationCap: number;
  openToRecruiters?: boolean;
  candidateHeadline?: string;
  availabilityStatus?: AvailabilityStatus;
  shareResumeWithRecruiters?: boolean;
  updatedAt: string | null;
}

export interface CustomAnswerItem {
  id: number;
  userId: number;
  normalizedKey: string;
  questionLabel: string;
  answerValue: string;
  category: string;
  updatedAt: string;
}

export interface ApplicationQuestion {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'url' | 'email' | 'phone' | 'select' | 'boolean' | 'number';
  required: boolean;
  source: 'ats_live_form' | 'jd_inferred' | 'standard_profile';
  options?: string[];
  placeholder?: string;
  dossierField?: keyof CandidateDossier;
  value?: string;
  category?: string;
}

export interface ApplicationStepLog {
  step: string;
  status: 'ok' | 'warning' | 'error' | 'waiting';
  detail: string;
  timestamp: string;
}

export interface TailoredResumeSummary {
  atsScore: number;
  mode: 'gemini_ai' | 'deterministic_template';
  summary: string;
  highlightedSkills: string[];
  missingSkills: string[];
  tailoredText: string;
  coverNote: string;
  changesApplied: string[];
}

export interface JobApplicationRecord {
  id: number;
  userId: number;
  jobId: number;
  subscriptionId: number | null;
  status: ApplicationStatus;
  triggerType: 'auto' | 'manual';
  matchScore: number | null;
  tailoringMode: 'gemini_ai' | 'deterministic_template' | null;
  atsScore: number | null;
  tailoredResumeText: string;
  tailoredSummary: string;
  coverNote: string;
  matchedSkills: string[];
  missingSkills: string[];
  changesApplied: string[];
  formSource: 'ats_live_form' | 'jd_inferred' | 'standard_profile';
  questions: ApplicationQuestion[];
  missingQuestions: ApplicationQuestion[];
  answers: Record<string, string>;
  stepsLog: ApplicationStepLog[];
  submissionMode: 'direct_webhook' | 'official_portal_handoff' | 'manual_confirmed' | null;
  submissionReceipt: string | null;
  errorMessage: string | null;
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
  jobTitle: string;
  companyName: string;
  location: string;
  atsProvider: AtsProvider;
  applicationUrl: string;
}

export interface AgentOverviewStats {
  totalApplications: number;
  queuedOrRunning: number;
  awaitingInput: number;
  readyToSubmit: number;
  submittedCount: number;
  submittedToday: number;
  dailyCap: number;
  autoApplyEnabled: boolean;
  geminiConfigured: boolean;
}

export interface RealtimeEventPayload {
  type: 'connected' | 'notification' | 'application_updated' | 'crawler_status' | 'recruiter_updated';
  timestamp: string;
  data?: Record<string, unknown>;
}

export interface RecruiterProfile {
  userId: number;
  companyId: number | null;
  companyName: string;
  companyWebsite: string;
  companySize: string;
  industry: string;
  headquarters: string;
  companyDescription: string;
  hiringTitle: string;
  hiringFocus: string[];
  updatedAt: string | null;
}

export interface RecruiterJobRecord {
  id: number;
  companyId: number;
  companyName: string;
  title: string;
  location: string;
  department: string;
  employmentType: EmploymentType;
  workplaceType: WorkplaceType;
  experienceLevel: ExperienceLevel;
  description: string;
  requirements: string;
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
  applicationUrl: string;
  skills: string[];
  categories: string[];
  status: JobStatus;
  postedAt: string | null;
  createdAt: string;
  updatedAt: string;
  applicantCount: number;
  shortlistedCount: number;
  interviewCount: number;
}

export interface RecruiterApplicantRecord {
  id: number;
  jobId: number;
  jobTitle: string;
  companyName: string;
  applicantUserId: number;
  applicantName: string;
  applicantHeadline: string;
  applicantEmail: string;
  applicantPhone: string;
  applicantLocation: string;
  applicantLinkedin: string;
  applicantGithub: string;
  experienceLevel: string;
  yearsOfExperience: string;
  skills: string[];
  stage: ApplicantStage;
  matchScore: number | null;
  coverNote: string;
  resumeSnapshotText: string;
  hasPdfResume: boolean;
  recruiterNotes: string;
  createdAt: string;
  updatedAt: string;
}

export interface SeekerDirectApplicationRecord {
  id: number;
  jobId: number;
  jobTitle: string;
  companyName: string;
  location: string;
  workplaceType: WorkplaceType;
  employmentType: EmploymentType;
  stage: ApplicantStage;
  coverNote: string;
  matchScore: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface TalentCandidateRecord {
  userId: number;
  fullName: string;
  headline: string;
  preferredTitles: string[];
  experienceLevel: ExperienceLevel | '';
  yearsOfExperience: string;
  preferredLocations: string[];
  workplacePreference: WorkplaceType | 'any';
  skills: string[];
  availabilityStatus: AvailabilityStatus;
  hasResumePdf: boolean;
  resumeSummary: string;
  linkedinUrl: string;
  githubUrl: string;
  portfolioUrl: string;
  matchScore: number | null;
  matchedSkills: string[];
  alreadyInvited: boolean;
  updatedAt: string | null;
}

export interface RecruiterInviteRecord {
  id: number;
  recruiterUserId: number;
  recruiterName: string;
  candidateUserId: number;
  candidateName: string;
  candidateHeadline: string;
  jobId: number | null;
  roleTitle: string;
  companyName: string;
  message: string;
  status: InviteStatus;
  candidateReply: string;
  candidateEmail?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RecruiterDashboardStats {
  activeJobsCount: number;
  closedJobsCount: number;
  totalApplicants: number;
  appliedCount: number;
  reviewingCount: number;
  shortlistedCount: number;
  interviewCount: number;
  offerCount: number;
  rejectedCount: number;
  invitesSentCount: number;
  invitesAcceptedCount: number;
  optedInTalentCount: number;
  recentApplicants: RecruiterApplicantRecord[];
  topJobs: Array<{ id: number; title: string; applicantCount: number; status: JobStatus }>;
}


