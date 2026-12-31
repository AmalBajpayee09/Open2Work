import { refreshUserMatches } from '../pipeline/subscriptions';
import type Database from 'better-sqlite3';
import type {
  ApplicationQuestion,
  CandidateDossier,
  CustomAnswerItem,
  ScoreType,
  SubmitMode,
} from '../../shared/types';

export function normalizeQuestionKey(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
}

function toBoolOrNull(v: unknown): boolean | null {
  if (v === null || v === undefined) return null;
  return Number(v) === 1 || v === true;
}

function toScoreType(v: unknown): ScoreType {
  if (v === 'cgpa' || v === 'percentage') return v;
  return '';
}

function toSubmitMode(v: unknown): SubmitMode {
  return v === 'auto_submit' ? 'auto_submit' : 'review_first';
}

export function getCandidateDossier(db: Database.Database, userId: number): CandidateDossier {
  const userRow = db
    .prepare(`SELECT id, email, full_name FROM users WHERE id = ?`)
    .get(userId) as { id: number; email: string; full_name: string } | undefined;

  const row = db
    .prepare(
      `SELECT user_id, phone, linkedin_url, github_url, portfolio_url,
              address_line1, address_city, address_state, address_postal_code, address_country,
              tenth_school, tenth_year, tenth_score_type, tenth_score,
              twelfth_school, twelfth_year, twelfth_score_type, twelfth_score,
              degree_name, degree_major, degree_institution, degree_year, degree_score_type, degree_score,
              years_of_experience, work_authorized, requires_sponsorship, willing_to_relocate,
              notice_period, expected_salary, current_location,
              master_resume_text, master_resume_updated_at, master_resume_pdf_name,
              CASE WHEN master_resume_pdf_blob IS NOT NULL AND length(master_resume_pdf_blob) > 0 THEN 1 ELSE 0 END AS has_master_resume_pdf,
              auto_apply_enabled, auto_apply_min_score, auto_tailor_resume, pause_for_missing_info,
              submit_mode, daily_application_cap,
              open_to_recruiters, candidate_headline, availability_status, share_resume_with_recruiters,
              updated_at
       FROM candidate_dossier WHERE user_id = ?`,
    )
    .get(userId) as Record<string, unknown> | undefined;

  const rawAvail = String(row?.availability_status ?? 'actively_looking');
  const availabilityStatus =
    rawAvail === 'open_to_offers' || rawAvail === 'not_looking' ? rawAvail : 'actively_looking';

  return {
    userId,
    fullName: userRow?.full_name ?? '',
    email: userRow?.email ?? '',
    phone: String(row?.phone ?? ''),
    linkedinUrl: String(row?.linkedin_url ?? ''),
    githubUrl: String(row?.github_url ?? ''),
    portfolioUrl: String(row?.portfolio_url ?? ''),
    addressLine1: String(row?.address_line1 ?? ''),
    addressCity: String(row?.address_city ?? ''),
    addressState: String(row?.address_state ?? ''),
    addressPostalCode: String(row?.address_postal_code ?? ''),
    addressCountry: String(row?.address_country ?? ''),
    tenthSchool: String(row?.tenth_school ?? ''),
    tenthYear: String(row?.tenth_year ?? ''),
    tenthScoreType: toScoreType(row?.tenth_score_type),
    tenthScore: String(row?.tenth_score ?? ''),
    twelfthSchool: String(row?.twelfth_school ?? ''),
    twelfthYear: String(row?.twelfth_year ?? ''),
    twelfthScoreType: toScoreType(row?.twelfth_score_type),
    twelfthScore: String(row?.twelfth_score ?? ''),
    degreeName: String(row?.degree_name ?? ''),
    degreeMajor: String(row?.degree_major ?? ''),
    degreeInstitution: String(row?.degree_institution ?? ''),
    degreeYear: String(row?.degree_year ?? ''),
    degreeScoreType: toScoreType(row?.degree_score_type),
    degreeScore: String(row?.degree_score ?? ''),
    yearsOfExperience: String(row?.years_of_experience ?? ''),
    workAuthorized: row ? toBoolOrNull(row.work_authorized) : null,
    requiresSponsorship: row ? toBoolOrNull(row.requires_sponsorship) : null,
    willingToRelocate: row ? toBoolOrNull(row.willing_to_relocate) : null,
    noticePeriod: String(row?.notice_period ?? ''),
    expectedSalary: String(row?.expected_salary ?? ''),
    currentLocation: String(row?.current_location ?? ''),
    masterResumeText: String(row?.master_resume_text ?? ''),
    masterResumeUpdatedAt: row?.master_resume_updated_at ? String(row.master_resume_updated_at) : null,
    masterResumePdfName: String(row?.master_resume_pdf_name ?? ''),
    hasMasterResumePdf: Boolean(row?.has_master_resume_pdf),
    autoApplyEnabled: row ? Boolean(row.auto_apply_enabled) : false,
    autoApplyMinScore: row ? Number(row.auto_apply_min_score) : 75,
    autoTailorResume: row ? Boolean(row.auto_tailor_resume) : true,
    pauseForMissingInfo: row ? Boolean(row.pause_for_missing_info) : true,
    submitMode: row ? toSubmitMode(row.submit_mode) : 'review_first',
    dailyApplicationCap: row ? Number(row.daily_application_cap) : 10,
    openToRecruiters: row ? Boolean(row.open_to_recruiters) : false,
    candidateHeadline: String(row?.candidate_headline ?? ''),
    availabilityStatus,
    shareResumeWithRecruiters: row ? Boolean(row.share_resume_with_recruiters) : true,
    updatedAt: row?.updated_at ? String(row.updated_at) : null,
  };
}

export function getCustomAnswers(db: Database.Database, userId: number): CustomAnswerItem[] {
  const rows = db
    .prepare(
      `SELECT id, user_id, normalized_key, question_label, answer_value, category, updated_at
       FROM candidate_custom_answers
       WHERE user_id = ?
       ORDER BY updated_at DESC`,
    )
    .all(userId) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: Number(r.id),
    userId: Number(r.user_id),
    normalizedKey: String(r.normalized_key),
    questionLabel: String(r.question_label),
    answerValue: String(r.answer_value),
    category: String(r.category),
    updatedAt: String(r.updated_at),
  }));
}

export function upsertCustomAnswer(
  db: Database.Database,
  userId: number,
  questionLabel: string,
  answerValue: string,
  category = 'general',
  explicitKey?: string,
): void {
  const key = explicitKey ? normalizeQuestionKey(explicitKey) : normalizeQuestionKey(questionLabel);
  if (!key || !answerValue.trim()) return;
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO candidate_custom_answers (user_id, normalized_key, question_label, answer_value, category, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, normalized_key) DO UPDATE SET
       question_label = excluded.question_label,
       answer_value = excluded.answer_value,
       category = excluded.category,
       updated_at = excluded.updated_at`,
  ).run(userId, key, questionLabel.trim().slice(0, 200), answerValue.trim().slice(0, 2000), category, nowIso, nowIso);
}

export function formatScoreValue(score: string, type: ScoreType): string {
  const s = score.trim();
  if (!s) return '';
  if (type === 'percentage') return s.endsWith('%') ? s : `${s}%`;
  if (type === 'cgpa') return /cgpa|gpa/i.test(s) ? s : `${s} CGPA`;
  return s;
}

export function formatFullAddress(d: CandidateDossier): string {
  return [d.addressLine1, d.addressCity, d.addressState, d.addressPostalCode, d.addressCountry]
    .map((p) => p.trim())
    .filter(Boolean)
    .join(', ');
}

export function resolveAnswerFromDossier(
  question: ApplicationQuestion,
  dossier: CandidateDossier,
  customAnswers: CustomAnswerItem[],
  existingAnswers: Record<string, string>,
): string {
  if (existingAnswers[question.key]?.trim()) {
    return existingAnswers[question.key].trim();
  }

  if (question.dossierField) {
    const val = dossier[question.dossierField];
    if (typeof val === 'boolean') return val ? 'Yes' : 'No';
    if (typeof val === 'string' && val.trim()) return val.trim();
  }

  const label = question.label.toLowerCase();
  const qKey = normalizeQuestionKey(question.key || question.label);

  // Exact or fuzzy semantic mapping to Candidate Dossier fields
  if (qKey === 'full_name' || (label.includes('full name') && !label.includes('company'))) {
    return dossier.fullName;
  }
  if (qKey === 'first_name' || label.includes('first name')) {
    return dossier.fullName.split(/\s+/)[0] ?? '';
  }
  if (qKey === 'last_name' || label.includes('last name')) {
    const parts = dossier.fullName.split(/\s+/);
    return parts.length > 1 ? parts.slice(1).join(' ') : '';
  }
  if (qKey === 'email' || label.includes('email')) return dossier.email;
  if (qKey === 'phone' || label.includes('phone') || label.includes('mobile') || label.includes('contact number')) {
    return dossier.phone;
  }
  if (label.includes('linkedin')) return dossier.linkedinUrl;
  if (label.includes('github')) return dossier.githubUrl;
  if (label.includes('portfolio') || label.includes('website') || label.includes('personal url')) {
    return dossier.portfolioUrl || dossier.githubUrl;
  }
  if (label.includes('10th') || label.includes('tenth') || label.includes('ssc') || label.includes('class x')) {
    return formatScoreValue(dossier.tenthScore, dossier.tenthScoreType);
  }
  if (label.includes('12th') || label.includes('twelfth') || label.includes('hsc') || label.includes('class xii') || label.includes('intermediate')) {
    return formatScoreValue(dossier.twelfthScore, dossier.twelfthScoreType);
  }
  if (label.includes('cgpa') || label.includes('gpa') || label.includes('graduation percentage') || label.includes('degree score')) {
    return formatScoreValue(dossier.degreeScore, dossier.degreeScoreType);
  }
  if (label.includes('university') || label.includes('college') || label.includes('institution') || label.includes('school')) {
    return dossier.degreeInstitution;
  }
  if (label.includes('graduation year') || label.includes('passing year')) {
    return dossier.degreeYear;
  }
  if (label.includes('degree') && !label.includes('score')) {
    return [dossier.degreeName, dossier.degreeMajor].filter(Boolean).join(' in ');
  }
  if (label.includes('work authoriz') || label.includes('legally authorized') || label.includes('eligible to work')) {
    return dossier.workAuthorized === null ? '' : dossier.workAuthorized ? 'Yes' : 'No';
  }
  if (label.includes('sponsorship') || label.includes('require visa')) {
    return dossier.requiresSponsorship === null ? '' : dossier.requiresSponsorship ? 'Yes' : 'No';
  }
  if (label.includes('relocat')) {
    return dossier.willingToRelocate === null ? '' : dossier.willingToRelocate ? 'Yes' : 'No';
  }
  if (label.includes('street') || label.includes('full address') || label.includes('residential address') || label === 'address' || qKey === 'address') {
    return formatFullAddress(dossier);
  }
  if (label.includes('postal') || label.includes('zip') || label.includes('pin code') || label.includes('pincode')) {
    return dossier.addressPostalCode;
  }
  if (label.includes('city') || label.includes('current location') || label.includes('location')) {
    return dossier.currentLocation || [dossier.addressCity, dossier.addressState, dossier.addressCountry].filter(Boolean).join(', ');
  }
  if (label.includes('country')) return dossier.addressCountry;
  if (label.includes('notice period') || label.includes('earliest start') || label.includes('start date') || label.includes('when can you start')) {
    return dossier.noticePeriod;
  }
  if (label.includes('salary') || label.includes('compensation') || label.includes('ctc') || label.includes('pay expectation')) {
    return dossier.expectedSalary;
  }
  if (label.includes('years of experience') || label.includes('total experience')) {
    return dossier.yearsOfExperience;
  }

  // Fallback to Custom Q&A Memory Bank
  const match = customAnswers.find(
    (item) =>
      item.normalizedKey === qKey ||
      item.normalizedKey === normalizeQuestionKey(question.label) ||
      item.questionLabel.toLowerCase() === label,
  );
  if (match?.answerValue.trim()) {
    return match.answerValue.trim();
  }

  return '';
}

export function applyAnswersToDossierIfMapped(
  db: Database.Database,
  userId: number,
  questions: ApplicationQuestion[],
  answers: Record<string, string>,
  saveToMemory: boolean,
): void {
  if (!saveToMemory) return;

  const updates: Record<string, unknown> = {};
  for (const q of questions) {
    const val = answers[q.key]?.trim();
    if (!val) continue;

    // Persist directly to Candidate Dossier when applicable
    const label = q.label.toLowerCase();
    const k = normalizeQuestionKey(q.key || q.label);

    if (k === 'phone' || label.includes('phone')) updates.phone = val;
    else if (label.includes('linkedin')) updates.linkedin_url = val;
    else if (label.includes('github')) updates.github_url = val;
    else if (label.includes('portfolio')) updates.portfolio_url = val;
    else if (k === 'address' || label.includes('full address') || label.includes('residential address')) {
      updates.address_line1 = val;
    } else if (label.includes('city') || label.includes('current location')) {
      updates.current_location = val;
    } else if (label.includes('10th') || label.includes('tenth') || label.includes('ssc')) {
      updates.tenth_score = val.replace(/\s*(cgpa|%)$/i, '').trim();
      updates.tenth_score_type = val.includes('%') || Number(val.replace(/[^\d.]/g, '')) > 10 ? 'percentage' : 'cgpa';
    } else if (label.includes('12th') || label.includes('twelfth') || label.includes('hsc')) {
      updates.twelfth_score = val.replace(/\s*(cgpa|%)$/i, '').trim();
      updates.twelfth_score_type = val.includes('%') || Number(val.replace(/[^\d.]/g, '')) > 10 ? 'percentage' : 'cgpa';
    } else if (label.includes('degree') && (label.includes('cgpa') || label.includes('gpa') || label.includes('percentage'))) {
      updates.degree_score = val.replace(/\s*(cgpa|%)$/i, '').trim();
      updates.degree_score_type = val.includes('%') || Number(val.replace(/[^\d.]/g, '')) > 10 ? 'percentage' : 'cgpa';
    } else if (label.includes('university') || label.includes('institution') || label.includes('college')) {
      updates.degree_institution = val;
    } else if (label.includes('graduation year')) {
      updates.degree_year = val;
    } else if (label.includes('notice period') || label.includes('earliest start')) {
      updates.notice_period = val;
    } else if (label.includes('salary') || label.includes('compensation') || label.includes('ctc')) {
      updates.expected_salary = val;
    } else if (label.includes('years of experience')) {
      updates.years_of_experience = val;
    } else if (label.includes('work authoriz') || label.includes('legally authorized')) {
      updates.work_authorized = /^(yes|true|1)/i.test(val) ? 1 : 0;
    } else if (label.includes('sponsorship') || label.includes('require visa')) {
      updates.requires_sponsorship = /^(yes|true|1)/i.test(val) ? 1 : 0;
    } else if (label.includes('relocat')) {
      updates.willing_to_relocate = /^(yes|true|1)/i.test(val) ? 1 : 0;
    }

    // Also store in reusable Q&A memory bank for exact recall
    upsertCustomAnswer(db, userId, q.label, val, q.category ?? 'application', q.key);
  }

  const keys = Object.keys(updates);
  if (keys.length === 0) return;

  db.prepare(`INSERT OR IGNORE INTO candidate_dossier (user_id) VALUES (?)`).run(userId);
  const setClauses = keys.map((k) => `${k} = ?`).join(', ');
  const values = keys.map((k) => updates[k]);
  db.prepare(`UPDATE candidate_dossier SET ${setClauses}, updated_at = ? WHERE user_id = ?`).run(
    ...values,
    new Date().toISOString(),
    userId,
  );
  if (keys.some(key => ['degree_year', 'years_of_experience', 'requires_sponsorship'].includes(key))) {
    refreshUserMatches(db, userId);
  }
}
