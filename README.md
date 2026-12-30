# Open2Work.ai

**Discover opportunities before everyone else.**

Open2Work.ai is a full-stack, near-real-time job discovery, official ATS monitoring, hybrid role classification, and agentic application-preparation platform. It connects directly to employer applicant tracking systems—reducing the delay between when a role goes live and when a qualified candidate sees it, tailors their resume, and applies.

---

## Why Open2Work.ai Exists (Purpose & Impact)

Most job seekers lose opportunities before they ever open the application link. Secondary job aggregators often take hours—or days—to re-index new postings, bury fresh roles under promoted reposts, redirect through tracking links, and trigger noisy alerts full of irrelevant seniority levels.

Open2Work.ai solves this end-to-end:

- **Direct monitoring:** On startup and at each polling interval, the scheduler queues all due active sources for active companies. Two workers share the queue. Ticks during a running batch are skipped. Adapters process all jobs in a returned list. A paginated endpoint may still require provider-specific page traversal.
- **Zero noise & zero fake links:** Normalizes titles and locations, enforces strict include/exclude keyword and company guardrails (e.g., track *SDE I* while excluding *Senior*, *Staff*, *Principal*, and *Manager*), deduplicates updates with SHA-256 content hashing, and links exclusively to verified employer application portals.
- **Freshness you can trust:** Distinguishes **first-discovered timestamps** from **verified employer-supplied posting dates**, tracks description change histories across versions, and supports filtering by posting-date windows (24h, 3d, 7d, 14d, 30d, 90d, or custom date range) and sorting by **Recently Posted**.
- **Less repetitive application fatigue:** A single **Candidate Vault** stores contact details, addresses, academic records (10th, 12th, and degree scores in % or CGPA), work eligibility, a **PDF / `.txt` / `.md` master resume**, and a **Learned Q&A Memory Bank**—so an intelligent **Auto-Apply Agent** can tailor a job-specific resume copy without fabricating experience, inspect live Greenhouse application forms, pause to ask only when required fields are missing, and remember answers for every future application.
- **Privacy & operational reliability:** Keeps JWT access tokens strictly in browser memory, protects external requests with SSRF host validation, validates PDF uploads securely, persists signing secrets safely, and self-heals SQLite integrity issues on startup while preserving user records.

---

## Hiring Room pilot

Employers can select **Hire with work samples** or open `/?hiring=1`. Create a role with compensation, location, a short brief and up to five skills. Share the generated link directly. Closing stops new applications while existing submissions remain reviewable.

Candidates can preview the brief before signing in. Submit a contribution for at least one skill, optionally include a public HTTPS work sample, and consent to share the display name and samples. **Hiring Room → My applications** shows the latest decision and allows interview replies or withdrawal. Withdrawal removes the submission from the live database for both parties.

Employers can shortlist, invite or decline. Include date, time zone and joining instructions in the invitation. Signed-in users receive live updates in the dashboard. Refresh to catch up after a disconnect. This pilot does not send external messages or book calendars.

Anyone with the link can read the role. Neither employer identity nor work ownership is verified. Only the poster and applicant can retrieve an application through the app. Do not share confidential work. Use trusted participants for the pilot.

### Pilot evaluation

Recruit five engineering hiring managers with a real open role. Ask each to review the same applications in their usual process and in Hiring Room, alternating the order. Record time to shortlist, decisions changed by work samples, candidate completion, and replies to invitations. Before expanding, check whether employers use it for a second role and whether anyone will pay for that next role.

## Eligibility and job alerts

Signed-in candidates can expand **Eligibility check** on a job card to compare the posting with the country, graduation year, experience and sponsorship fields in Candidate Vault. Explicit conflicts suppress subscription matches, new and updated job alerts, saved-job recovery alerts and automatic application preparation. The posting remains searchable for manual review. Unknown or ambiguous requirements do not block a match.

The checks recognize selected English phrases and country names. Verify the employer's terms before applying. Saving relevant Vault changes recalculates existing matches without sending historical alerts.

## Recovery alerts for saved jobs

Save a job, open **Saved Jobs**, enter your years of experience and select **Watch job**. Enable in-app notifications for new and updated jobs. A watch sends one recovery notification per changed job version if the same posting reappears after closure or its stated experience minimum drops from above your threshold to your threshold or lower. Select **Stop watching** or remove the bookmark to stop.

This first version compares consecutive scans using explicit English experience requirements. It skips unclear minimums. Reopening or crossing a threshold alone does not establish eligibility. Watches are off by default. The database migration adds a nullable `watch_years` column to existing bookmarks.

## Screenshots

### Landing & Opportunity Signal Radar
Real-time entry view showcasing the animated signal radar, illustrative preview cards, and live indexed ATS registry counts directly from the database.

![Open2Work.ai Hero and Opportunity Signal Radar](docs/screenshots/hero-radar.png)

### How Open2Work Discovers Roles Faster
End-to-end pipeline overview detailing subscription guardrails, official ATS monitoring, deduplication, and direct employer alerts.

![How Open2Work.ai Discovers Roles Faster](docs/screenshots/how-it-works.png)

### Candidate Signal Workspace
High-level snapshot of tracked engineering tracks, polling cadence, SHA-256 change detection, and multi-scan closure grace thresholds.

![Open2Work.ai Candidate Signal Workspace](docs/screenshots/candidate-workspace.png)

### Authenticated Overview Dashboard
Live-stream-connected workspace featuring matching-job metrics, 7-day discovery velocity, classified role distribution, active subscriptions, and top matches.

![Open2Work.ai Overview Dashboard](docs/screenshots/overview-dashboard.png)

### Discover Jobs & Posted-Date Filtering
Searchable ATS feed with verified employer links, `Agent Apply` triggers, role/workplace/experience/match filters, **Posted Date** presets and custom date ranges, and **Recently Posted** sorting.

![Open2Work.ai Discover Jobs with Posted Date Filtering](docs/screenshots/discover-jobs.png)

### Candidate Vault & Autonomous Auto-Apply Controls
Configure auto-apply thresholds, submission review mode, daily application caps, AI/rule-based resume tailoring, academic scores (10th/12th/Degree), and master resume import (**PDF**, `.txt`, or `.md`).

![Open2Work.ai Candidate Vault and Auto-Apply Controls](docs/screenshots/candidate-vault.png)

---

## System Architecture

```mermaid
flowchart TB
    subgraph Sources["Official Employer ATS Endpoints"]
        GH["Greenhouse Public API\n(boards-api.greenhouse.io)"]
        LV["Lever Postings API\n(api.lever.co)"]
        AS["Ashby Posting API\n(api.ashbyhq.com)"]
        WD["Workday / Custom JSON\n(Configurable Adapter)"]
    end

    subgraph Backend["Express API & Background Engine (server.ts)"]
        SCHED["Scheduled Crawler Engine\nSSRF guard · Backoff · Concurrency"]
        NORM["Normalizer & Deduplicator\nCanonical URL · SHA-256 Hash · Versioning"]
        CLF["Hybrid Classifier\nLayer 1 Rules · Layer 2 Gemini (Optional)"]
        MATCH["Subscription Matcher\nWeighted Scoring · Strict Exclusions"]
        NOTIF["Notification Dispatcher\nDedup Key · In-App · Email · Push"]
        SSE["Realtime SSE Hub\n(/api/v1/events)"]
        PDF["Master Resume PDF Parser\nPure TS · FlateDecode · ToUnicode CMap"]
        AGENT["Agentic Auto-Apply Pipeline\nForm Inspector · Resume Tailor · Q&A Pause/Resume"]
        API["REST API (/api/v1/*)\nZod · JWT + Rotating Cookie · RBAC"]
    end

    subgraph Storage["Persistent SQLite (WAL + FULL Sync)"]
        DB[("data/open2work.db\n25 Normalized Tables\nSelf-Healing Integrity Check")]
    end

    subgraph Client["React 19 + Tailwind v4 Frontend"]
        UI["Landing · Onboarding · Overview\nDiscover Jobs · Subscriptions\nCandidate Vault · Agent Queue · Admin Panel"]
    end

    GH & LV & AS & WD --> SCHED
    SCHED --> NORM --> CLF --> MATCH
    MATCH --> DB
    MATCH --> NOTIF --> SSE
    MATCH --> AGENT
    AGENT --> DB
    AGENT --> SSE
    API <--> DB
    API --> PDF
    API --> AGENT
    UI <--> API
    SSE -.->|"Live Bearer SSE"| UI
```

### End-to-End Request & Event Flow

1. **ATS Ingestion & Normalization:** Scheduled workers poll configured official ATS boards with SSRF allowlist checks, retry backoff, and per-source concurrency guards. Payloads are normalized into a unified job schema with canonical application URLs.
2. **Deduplication & Version Diffing:** Each posting receives a SHA-256 content hash. Material updates increment `job_versions` and record change summaries; missing postings wait for a multi-scan grace window before being marked `closed`.
3. **Hybrid Classification (17 Engineering Tracks):** Layer 1 deterministic rules classify role categories, seniority, workplace type, employment type, and skills immediately. When `GEMINI_API_KEY` is configured, Layer 2 (`@google/genai`) refines ambiguous postings on demand.
4. **Weighted Subscription Matching:** Each active user subscription evaluates title relevance, alternative keywords, include/exclude keyword guardrails, excluded companies, experience level, workplace preference, and location criteria.
5. **Real-Time Alerts:** Deduplicated alerts fan out across in-app notifications, email (`local` outbox logging or `resend`), browser push, and a live Bearer-authenticated Server-Sent Events stream (`/api/v1/events`).
6. **Agentic Auto-Apply & Resume Tailoring:**
   - Users upload their master resume via **PDF** (parsed server-side without external binaries), `.txt`, `.md`, or paste plain text into the **Candidate Vault**.
   - When triggered manually (`Agent Apply`) or automatically on high-match discoveries, the agent inspects live Greenhouse `?questions=true` fields (or infers standard ATS prompts from the JD), resolves answers from the vault and **Learned Q&A Memory Bank**, generates a tailored resume copy (Gemini AI when configured, transparently labeled rule-based tailoring otherwise), and highlights missing/matched skills.
   - If any required field is missing (e.g., notice period, 10th/12th percentage, or visa sponsorship), the workflow pauses in `awaiting_user_input`, prompts the user, persists their answer back to the vault for future reuse, and resumes cleanly to `ready_to_submit`.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript, Tailwind CSS v4, Lucide React, Framer Motion (`motion`), Recharts |
| **Backend** | Node.js, Express 4 (`/api/v1/*`), Zod validation, `cookie-parser`, Vite middleware integration (`server.ts`) |
| **Database** | SQLite via `better-sqlite3` (`WAL` mode, `synchronous = FULL`, `busy_timeout = 5000`, automatic startup integrity verification & row-by-row self-healing repair) |
| **PDF Import** | Zero-dependency pure TypeScript extractor (`src/server/agent/pdfResumeParser.ts`) using Node `zlib` with decompression size caps, `FlateDecode`, `ToUnicode` CMap (1-byte & 2-byte CID), UTF-16BE, kerning spacing, and encrypted/scanned PDF detection |
| **AI (Optional)** | `@google/genai` (hybrid classification fallback + tailored resume generation with deterministic fallback when unset) |
| **Real-Time** | In-process SSE hub (`GET /api/v1/events`) with live toast notifications, sidebar counters, and optional browser push |
| **Testing** | Node built-in test runner (`node:test`) covering ATS normalization, classification, matching, deduplication, notification idempotency, agent Q&A pause/resume, and PDF parsing |

---

## Database Schema Overview

`data/open2work.db` maintains **25 normalized relational tables**:

- **Identity & Access:** `users`, `admin_users`, `app_config` (stores persistent server-side JWT secret & admin claim hash), `refresh_tokens`, `audit_logs`
- **Discovery & ATS Registry:** `companies`, `job_sources`, `jobs`, `job_versions`, `job_categories`, `job_category_mappings`, `job_skills`, `crawl_runs`, `crawl_errors`
- **Candidate Matching & Alerts:** `user_profiles`, `subscriptions`, `user_saved_jobs`, `user_job_matches`, `notifications`, `notification_preferences`, `notification_deliveries`
- **Agentic Auto-Apply & Vault:** `candidate_dossier`, `candidate_custom_answers`, `job_applications`, `tailored_resumes`

---

## Key API Endpoints

| Group | Endpoints |
| --- | --- |
| **Public** | `GET /api/v1/health`, `GET /api/v1/public/metrics`, `GET /api/v1/categories`, `GET /api/v1/companies` |
| **Auth & Admin Claim** | `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/refresh`, `POST /api/v1/auth/logout`, `POST /api/v1/auth/verify-email`, `POST /api/v1/auth/forgot-password`, `POST /api/v1/auth/reset-password`, `GET /api/v1/auth/admin-status`, `POST /api/v1/auth/claim-admin` |
| **Jobs & Discovery** | `GET /api/v1/jobs` *(supports `q`, `role`, `company`, `location`, `experience`, `workplace`, `employment`, `status`, `discoveredDays`, `postedDays`, `postedFrom`, `postedTo`, `verifiedPosting`, `minMatchScore`, `sortBy=newest_posted`)*, `GET /api/v1/jobs/:id`, `POST /api/v1/jobs/:id/classify`, `GET/POST/DELETE /api/v1/saved-jobs` |
| **Subscriptions & Alerts** | `GET/POST/PUT/PATCH/DELETE /api/v1/subscriptions`, `GET /api/v1/notifications`, `PATCH /api/v1/notifications/:id/read`, `GET/PUT /api/v1/notifications/preferences`, `GET /api/v1/events` *(SSE)* |
| **Candidate Vault & PDF Import** | `GET/PUT /api/v1/dossier`, `POST /api/v1/dossier/parse-resume-pdf` *(raw `application/pdf`, max 5 MB)*, `POST/DELETE /api/v1/dossier/custom-answers` |
| **Auto-Apply Agent** | `GET /api/v1/agent/overview`, `GET /api/v1/applications`, `POST /api/v1/applications/apply/:jobId`, `POST /api/v1/applications/:id/answers`, `POST /api/v1/applications/:id/regenerate-resume`, `POST /api/v1/applications/:id/confirm-submitted`, `GET /api/v1/tailored-resumes` |
| **Admin (RBAC)** | `GET /api/v1/admin/stats`, `GET/POST/PUT /api/v1/admin/companies`, `POST /api/v1/admin/crawlers/:sourceId/run`, `POST /api/v1/admin/crawlers/run-all`, `GET /api/v1/admin/audit-logs` |

---

## Security Highlights

- **Authentication:** `scrypt` password hashing with random per-user salts, short-lived in-memory JWT access tokens, rotating SHA-256-hashed `HttpOnly; SameSite=None; Secure; Partitioned` refresh cookies, and CSRF custom-header checks.
- **Persistent Signing Secret:** If `JWT_SECRET` is omitted, a 256-bit cryptographically random secret is generated once and persisted server-side in `app_config` so user sessions survive restarts without hardcoding secrets.
- **SSRF & URL Hygiene:** Outbound ATS and form-inspection fetches enforce HTTPS/HTTP protocols, reject private/loopback/internal IP ranges, and validate allowed ATS hostnames.
- **Safe PDF Resume Uploads:** Requires authentication, caps raw upload size at **5 MB**, verifies `%PDF-` magic bytes, rejects encrypted/password-protected and image-only PDFs cleanly, and enforces a **2 MB** per-stream inflation ceiling against decompression bombs.
- **Resilient Error Handling:** All async Express 4 handlers are wrapped in `asyncHandler` with a global JSON error middleware so unexpected failures never hang requests or leak stack traces.

---

## Local Development

```bash
npm ci
cp .env.example .env
npm run dev
```

Open `http://localhost:3000`.

### Running Verification Checks

```bash
npm test       # Unit & integration tests (node:test)
npm run lint   # TypeScript type-check (tsc --noEmit)
npm run build  # Production Vite build
```

### Docker Deployment

```bash
cp .env.example .env
docker compose up --build -d
```

---

## Optional Environment Configuration

All variables below are optional—Open2Work.ai runs out of the box with safe local defaults. See `.env.example`:

| Variable | Default | Purpose |
| --- | --- | --- |
| `ADMIN_PASSCODE` | *(first-run UI claim)* | Shared passcode (≥ 8 chars) to unlock the RBAC Admin Panel |
| `GEMINI_API_KEY` | *(rule-based fallback)* | Enables Layer 2 AI classification and Gemini-powered resume tailoring |
| `EMAIL_PROVIDER` | `local` | `local` (logs deliveries in-app) or `resend` (live email delivery) |
| `RESEND_API_KEY` | *(empty)* | Required only when `EMAIL_PROVIDER=resend` |
| `EMAIL_FROM` | `alerts@open2work.ai` | Verified sender email address for outbound alerts |
| `CRAWL_INTERVAL_MINUTES` | `15` | Background ATS polling interval in minutes (minimum `5`) |
| `GOOGLE_OAUTH_CLIENT_ID` | *(empty)* | Reserved for future Google Sign-In integration |
| `JWT_SECRET` | *(auto-persisted in DB)* | Optional custom ≥ 16-char secret for signing JWT access tokens |
