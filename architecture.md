# JobPilot — Architecture Reference

## What it is

A personal job application tool. Discovers LinkedIn jobs via Apify scrapers, scores them against a curated PM keyword list, and uses an external LLM process ("Cowork") to tailor your resume and cover letter for each role. Tracks application status on a Kanban board.

---

## Tech stack

| Layer | Choice |
|---|---|
| Framework | Next.js 14 (App Router) |
| Database | SQLite via Prisma |
| Styling | Tailwind CSS |
| Drag-drop | @hello-pangea/dnd |
| Document gen | jspdf (PDF), docx (Word) |
| Language detection | franc (ESM-only) |
| Tests | Vitest |

---

## Directory map

```
JobPilot/
├── app/
│   ├── page.tsx                  # Dashboard — loads all jobs, renders AppShell
│   ├── layout.tsx                # Root layout (Sidebar)
│   ├── api/
│   │   ├── feed/route.ts         # POST — run Apify scrapers, insert new jobs
│   │   ├── jobs/route.ts         # GET  — query jobs by status (polling fallback)
│   │   ├── jobs/[id]/route.ts    # PATCH — update job status / preOptimizeScore
│   │   ├── optimize/route.ts     # POST — score JD, write Cowork prompt to pending/
│   │   ├── match/route.ts        # GET/POST — Match Method (ideal-profile approach)
│   │   ├── cowork/route.ts       # GET  — poll done/ for a specific result file
│   │   └── events/route.ts       # GET  — Server-Sent Events stream
│   ├── feed/                     # Job feed view (FeedClient, AddJobForm, SyncButton)
│   └── optimizer/                # Optimizer detail view
├── components/
│   ├── AppShell.tsx              # View router (Dashboard ↔ Feed)
│   ├── KanbanBoard.tsx           # Main board: drag-drop, SSE, polling fallback
│   ├── JobDrawer.tsx             # Side drawer: job details, optimize trigger
│   ├── MatchMethod.tsx           # Match Method UI
│   ├── Sidebar.tsx
│   └── CopyButton.tsx
├── lib/
│   ├── serializeJob.ts           # SINGLE source of truth: Job → SerializedJob
│   ├── types.ts                  # TypeScript types (SerializedJob, ResumeData, etc.)
│   ├── keywords.ts               # ATS scoring: KNOWN_TERMS, extractKeywords, scoreKeywords
│   ├── keywords.test.ts          # Vitest tests for keyword scoring
│   ├── buildPrompt.ts            # 5-stage Cowork prompt builder
│   ├── buildMatchPrompt.ts       # 2-stage Match Method prompt builder
│   ├── coworkQueue.ts            # Path constants: PENDING_DIR, DONE_DIR, DEAD_LETTER_DIR
│   ├── fileWatcher.ts            # Polls done/ every 5s, updates DB, broadcasts SSE
│   ├── generateDocx.ts           # ResumeData → PDF + cover letter DOCX
│   ├── generateResumePDF.ts      # Resume PDF (jspdf)
│   └── prisma.ts                 # Prisma singleton
├── prisma/
│   └── schema.prisma             # DB schema (Job, Application, KeywordLog, MatchResult)
├── scripts/                      # One-off utilities (not part of the app)
├── config.json                   # User config: roles, locations, contact info, actor IDs
├── resume.md                     # Base resume (markdown, source of truth for all prompts)
├── voice.md                      # Writing voice guide for cover letters
├── .env                          # DATABASE_URL, APIFY_TOKEN
├── instrumentation.ts            # Next.js server startup hook — starts fileWatcher
└── job-pilot/cowork-queue/
    ├── pending/                  # Prompts waiting for Cowork to process
    ├── done/                     # Results written by Cowork (consumed by fileWatcher)
    └── dead-letter/              # Files that failed JSON parsing (inspect manually)
```

---

## The three workflows

### 1. Feed discovery

```
SyncButton click
  → POST /api/feed
      reads config.json (roles, locations, actor IDs)
      reads APIFY_TOKEN from env
      fires 2 Apify actors in parallel (URL-based + keyword-based)
      polls each actor every 5s until done or 4-minute deadline
      normalises field variants across actor versions
      franc() language filter → drops non-target-language jobs
      batch dedup check against DB
      → bulk insert new jobs (status: 'discovered', matchScore: 0)
```

### 2. Full optimization (Kanban → Cowork → resume ready)

```
User drags card → "Resume to be Processed"
  → KanbanBoard: optimistic UI update
  → PATCH /api/jobs/{id}  (status: 'processing', preOptimizeScore)
      → reverts card on failure
  → POST /api/optimize
      reads resume.md, voice.md, config.json
      scoreKeywords(jdText, resume) → matchScore
      buildPrompt() → 5-stage Claude prompt string
      writes to pending/{jobId}-{ts}.txt
      returns { matchScore, foundKeywords, missingKeywords, filename }

[External Cowork process]
  reads pending/{jobId}-{ts}.txt
  sends to Claude API
  writes JSON result to done/{jobId}-{ts}.txt

fileWatcher.ts (polls done/ every 5s)
  parses JSON → { extraction, gapAnalysis, rewrites, optimizedResume, coverLetter, ... }
    → on parse failure: moves file to dead-letter/ (not retried)
  re-scores optimizedResume vs JD (KNOWN_TERMS)
  determines stopReason: target_met | plateaued | max_passes
  UPDATE job row → status: 'resume_ready', all fields
  deletes done file (consumed once)
  → broadcasts SSE 'job_ready' with serializeJob(updated)

KanbanBoard SSE listener
  receives 'job_ready'
  moves card to Resume Ready column
  10s polling fallback catches any missed SSE events
```

### 3. Match Method (alternative approach)

```
POST /api/match
  builds 2-stage prompt (buildMatchPrompt)
  Stage 1: fictional ideal candidate for the role
  Stage 2: map real resume onto ideal structure, no fabrication
  writes to pending/match-{resultId}-{ts}.txt
  creates MatchResult row (status: 'processing')

[Cowork processes, writes done/match-{resultId}-{ts}.txt]

fileWatcher detects match- prefix
  → processMatchFile()
  scores idealProfile and matchedResume vs JD
  UPDATE MatchResult → status: 'ready'
  broadcasts SSE 'match_ready'
```

---

## Key design decisions

### File-based Cowork queue
Writing prompts to `pending/` and polling `done/` decouples the LLM latency from the Next.js request lifecycle. No serverless timeouts, no blocking HTTP calls. The tradeoff: the "Cowork" external process is undocumented and has no health check — if it stops, files pile up in `pending/` silently.

### SSE + polling fallback
`/api/events` pushes `job_ready` in real-time. `KanbanBoard` also polls `GET /api/jobs?status=resume_ready` every 10 seconds. Either path delivers the result; both paths together guarantee delivery even on unstable connections.

### fileWatcher singleton
Persists across Next.js HMR hot-reloads via `globalThis`. Tracks in-flight files (`_fwInFlight`) to prevent double-processing on overlapping poll ticks. Started once in `instrumentation.ts` on server startup.

### Curated keyword scoring
`KNOWN_TERMS` (94 terms) is PM/SaaS-specific. Scores are percentages of JD terms found in the resume — only differentiating requirements, not boilerplate. Terms are matched as **case-insensitive substrings**, which means short terms (`ui`, `ai`) can produce false positives from common words. Use the score directionally, not as an exact measurement.

### Dead-letter queue
Files that fail JSON parsing are moved to `dead-letter/` instead of being left in `done/` for endless retries. Inspect the folder manually if an optimization seems stuck.

---

## Data model (simplified)

```
Job
  id, title, company, url, region, jdText
  status: discovered | saved | processing | resume_ready | applied | interview | offer | rejected | cancelled
  matchScore          — KNOWN_TERMS score (0–100)
  preOptimizeScore    — score captured just before optimization
  optimizeIterations  — number of Cowork passes run
  optimizeStopReason  — target_met | plateaued | max_passes
  optimizedResume     — JSON-encoded ResumeData
  coverLetter         — plain text
  extraction          — JSON: LLM-extracted must_have, nice_to_have, implicit terms
  gapAnalysis         — JSON: coverage classification + scores
  mustHaveScore/Total — LLM gap scores (stronger signal than KNOWN_TERMS score)
  rewrites            — JSON: specific bullet changes made
  unfillableGaps      — JSON: gaps LLM couldn't honestly address
  skillsSectionEdits  — JSON: additions/removals to skills section
  coverLetterFlags    — JSON: strategic notes for cover letter

MatchResult
  id, jobId
  status: pending | processing | ready | failed
  baseScore     — unoptimised resume score
  idealScore    — fictional ideal candidate score
  matchScore    — matched resume score
  idealProfile  — markdown text of ideal candidate
  matchedResume — JSON-encoded ResumeData

KeywordLog
  jobId, foundKeywords, missingKeywords  — historical record per optimization
```

---

## Configuration files

| File | Purpose | In git? |
|---|---|---|
| `.env` | `DATABASE_URL`, `APIFY_TOKEN` | No (gitignored) |
| `config.json` | User profile, target roles/locations, actor IDs | No (gitignored) |
| `resume.md` | Base resume in markdown | No (gitignored via job-pilot/) |
| `voice.md` | Writing voice and cover letter structure | No |

---

## Running tests

```bash
npm test          # run once
npm run test:watch  # watch mode
```

Tests live in `lib/keywords.test.ts`. They cover `extractKeywords` and `scoreKeywords` with cases for full match, zero match, partial match, boilerplate-only JDs, and keyword partitioning.

---

## Known limitations / future work

- **Cowork process has no health check** — if it stops running, pending files queue silently. A dead-letter audit script or a `pending/` staleness check would help.
- **Substring matching produces occasional false positives** — short terms like `ui`, `ai`, `api` can match inside common words (`required` → `ui`). Scores are directional guides, not precise measurements.
- **Single-user, no auth** — the app has no login. Fine for local use; would need Next.js middleware auth before any shared deployment.
- **SQLite, single process** — the file watcher assumes one running instance. Multi-instance deployments would need an external queue (Redis, etc.).
- **Prompt templates are inline strings** — `lib/buildPrompt.ts` and `lib/buildMatchPrompt.ts` are 285-line and 160-line template literals. Hard to version independently or A/B test stages.
