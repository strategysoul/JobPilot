/**
 * lib/fileWatcher.ts
 *
 * Polls the Cowork done/ folder every 5 seconds (reliable on Windows —
 * fs.watch rename events are frequently missed when files are written by an
 * external process).
 *
 * Persists across Next.js hot-reloads via globalThis so the interval is never
 * started twice in the same process.
 *
 * When a new .txt file appears:
 *   1. Parses { optimizedResume, coverLetter } from the JSON
 *   2. Re-scores the optimised resume against the JD
 *   3. Updates the matching Job row: status → resume_ready, stores the data
 *   4. Deletes the done file (consumed once)
 *   5. Broadcasts a `job_ready` SSE event to every connected client
 *
 * Filename convention written by /api/optimize:
 *   {jobId}-{Date.now()}.txt
 *
 * One pass per job — no auto-iteration. Re-drag the card if you want
 * another pass. This keeps scores stable (no drift from repeated JSON
 * round-trips) and avoids Cowork deleting mid-session pending files.
 */

import fs from 'fs'
import path from 'path'
import { DONE_DIR, DEAD_LETTER_DIR } from './coworkQueue'
import { prisma } from './prisma'
import { scoreKeywords } from './keywords'
import { serializeJob } from './serializeJob'
import type { ResumeData } from './types'

const POLL_INTERVAL_MS = 5_000   // check done/ every 5 s

// ─── Resume text extractor ───────────────────────────────────────────────────
// Flattens either a plain markdown string or a structured ResumeData object
// into a single string suitable for scoreKeywords().

function extractResumeText(resume: string | object): string {
  if (typeof resume === 'string') return resume

  const rd = resume as ResumeData
  const parts: string[] = []

  if (rd.summary) parts.push(rd.summary)

  for (const exp of rd.experience ?? []) {
    if (exp.role)    parts.push(exp.role)
    if (exp.company) parts.push(exp.company)
    for (const b of exp.bullets ?? []) parts.push(b)
  }

  for (const edu of rd.education ?? []) {
    if (edu.degree) parts.push(edu.degree)
    for (const b of edu.bullets ?? []) parts.push(b)
  }

  for (const b of rd.leadership ?? []) parts.push(b)

  const s = rd.skills
  if (s) {
    if (s.product)        parts.push(s.product)
    if (s.tools)          parts.push(s.tools)
    if (s.certifications) parts.push(s.certifications)
    if (s.languages)      parts.push(s.languages)
  }

  return parts.join('\n')
}

// ─── Global state (survives hot-reload) ──────────────────────────────────────

type Ctrl = ReadableStreamDefaultController<Uint8Array>

const g = globalThis as typeof globalThis & {
  _fwReady:    boolean
  _fwClients:  Set<Ctrl>
  _fwInterval: ReturnType<typeof setInterval> | null
  // Track files currently being processed to avoid double-processing
  _fwInFlight: Set<string>
}

if (!g._fwClients)               g._fwClients  = new Set()
if (g._fwReady   === undefined)  g._fwReady    = false
if (g._fwInterval === undefined) g._fwInterval = null
if (!g._fwInFlight)              g._fwInFlight = new Set()

// ─── SSE client registry ──────────────────────────────────────────────────────

const enc = new TextEncoder()

export function subscribeSse(ctrl: Ctrl)   { g._fwClients.add(ctrl) }
export function unsubscribeSse(ctrl: Ctrl) { g._fwClients.delete(ctrl) }

function broadcast(event: string, data: object) {
  const chunk = enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  for (const ctrl of Array.from(g._fwClients)) {
    try { ctrl.enqueue(chunk) }
    catch { g._fwClients.delete(ctrl) }  // stale client — remove it
  }
}

// ─── Match Method file processing ─────────────────────────────────────────────
// Handles files named: match-{matchResultId}-{timestamp}.txt

async function processMatchFile(filename: string): Promise<void> {
  const filepath = path.join(DONE_DIR, filename)
  if (!fs.existsSync(filepath)) return

  // match-{resultId}-{ts}.txt  — resultId may contain hyphens so we use a greedy match
  const m = filename.match(/^match-(.+)-\d+\.txt$/)
  if (!m) { console.warn('[watcher/match] Bad filename:', filename); return }
  const matchResultId = m[1]

  let raw: string
  try { raw = fs.readFileSync(filepath, 'utf-8') }
  catch (e) { console.error('[watcher/match] Read failed:', e); return }

  let idealProfile: string
  let matchedResume: string | object
  let coverLetter: string
  try {
    const parsed = JSON.parse(raw) as {
      idealProfile: unknown; matchedResume: unknown; coverLetter: unknown
    }
    if (typeof parsed.idealProfile !== 'string') throw new Error('idealProfile missing')
    if (typeof parsed.matchedResume !== 'object' && typeof parsed.matchedResume !== 'string')
      throw new Error('matchedResume missing')
    if (typeof parsed.coverLetter !== 'string') throw new Error('coverLetter missing')
    idealProfile  = parsed.idealProfile
    matchedResume = parsed.matchedResume as string | object
    coverLetter   = parsed.coverLetter
  } catch (e) {
    console.error('[watcher/match] Parse failed — moving to dead-letter:', filename, e)
    try {
      fs.mkdirSync(DEAD_LETTER_DIR, { recursive: true })
      fs.renameSync(filepath, path.join(DEAD_LETTER_DIR, filename))
    } catch { /* best-effort */ }
    return
  }

  const matchedResumeText = extractResumeText(matchedResume)
  const matchedResumeStr  = typeof matchedResume === 'string'
    ? matchedResume : JSON.stringify(matchedResume)

  // Fetch JD to score both resumes
  let idealScore: number | undefined
  let matchScore: number | undefined
  try {
    const row = await prisma.matchResult.findUnique({
      where:  { id: matchResultId },
      select: { job: { select: { jdText: true } } },
    })
    if (row?.job.jdText) {
      const jd = row.job.jdText
      idealScore = scoreKeywords(jd, idealProfile).matchScore
      matchScore = scoreKeywords(jd, matchedResumeText).matchScore
      console.log(`[watcher/match] Ideal: ${idealScore}%  Matched: ${matchScore}%`)
    }
  } catch (e) { console.warn('[watcher/match] Scoring failed:', e) }

  try {
    await prisma.matchResult.update({
      where: { id: matchResultId },
      data: {
        status:        'ready',
        idealProfile,
        idealScore,
        matchScore,
        matchedResume: matchedResumeStr,
        coverLetter,
      },
    })
  } catch (e) {
    console.error('[watcher/match] DB update failed:', matchResultId, e)
    return
  }

  try { fs.unlinkSync(filepath) } catch { /* best-effort */ }

  broadcast('match_ready', {
    id:            matchResultId,
    status:        'ready',
    idealScore,
    matchScore,
    matchedResume: matchedResumeStr,
    idealProfile,
    coverLetter,
  })
  console.log(`[watcher/match] MatchResult ${matchResultId} → ready ✓`)
}

// ─── Kanban file processing ─────────────────────────────────────────────────────

async function processFile(filename: string): Promise<void> {
  if (!filename.endsWith('.txt') || filename === '_write_test.txt') return
  if (g._fwInFlight.has(filename)) return   // already being processed
  g._fwInFlight.add(filename)

  try {
    const filepath = path.join(DONE_DIR, filename)
    if (!fs.existsSync(filepath)) return   // deleted between poll ticks — skip

    // Route match files to the match handler
    if (filename.startsWith('match-')) {
      await processMatchFile(filename)
      return
    }

    // Extract jobId: filename is {jobId}-{timestamp}.txt
    const m = filename.match(/^(.+)-\d+\.txt$/)
    if (!m) {
      console.warn('[watcher] Unrecognised filename format:', filename)
      return
    }
    const jobId = m[1]

    // Read & parse
    let raw: string
    try { raw = fs.readFileSync(filepath, 'utf-8') }
    catch (e) { console.error('[watcher] Read failed:', filepath, e); return }

    // Accept both current key (optimizedResume) and old key (resumeVariant)
    // ── Parse Cowork response ─────────────────────────────────────────────
    let optimizedResume: string | object
    let coverLetter: string
    let extractionStr:       string | undefined
    let gapAnalysisStr:      string | undefined
    let mustHaveScore:       number | undefined
    let mustHaveTotal:       number | undefined
    let rewritesStr:         string | undefined
    let unfillableGapsStr:   string | undefined
    let skillsEditsStr:      string | undefined
    let coverLetterFlagsStr: string | undefined

    try {
      const parsed = JSON.parse(raw) as {
        optimizedResume?: unknown; resumeVariant?: unknown
        coverLetter:      unknown
        extraction?:      unknown
        gapAnalysis?:     unknown
        rewrites?:        unknown
        unfillableGaps?:  unknown
        skillsSectionEdits?: unknown
        coverLetterFlags?:   unknown
      }
      const resume = parsed.optimizedResume ?? parsed.resumeVariant
      if (
        (typeof resume !== 'string' && (typeof resume !== 'object' || resume === null)) ||
        typeof parsed.coverLetter !== 'string'
      ) throw new Error('Missing or invalid fields')
      optimizedResume = resume as string | object
      coverLetter     = parsed.coverLetter

      if (parsed.extraction && typeof parsed.extraction === 'object') {
        extractionStr = JSON.stringify(parsed.extraction)
      }
      if (parsed.gapAnalysis && typeof parsed.gapAnalysis === 'object') {
        const ga = parsed.gapAnalysis as { scores?: { must_have_score?: number; must_have_total?: number } }
        gapAnalysisStr = JSON.stringify(parsed.gapAnalysis)
        mustHaveScore  = ga.scores?.must_have_score
        mustHaveTotal  = ga.scores?.must_have_total
      }
      if (Array.isArray(parsed.rewrites))
        rewritesStr = JSON.stringify(parsed.rewrites)
      if (Array.isArray(parsed.unfillableGaps))
        unfillableGapsStr = JSON.stringify(parsed.unfillableGaps)
      if (Array.isArray(parsed.skillsSectionEdits))
        skillsEditsStr = JSON.stringify(parsed.skillsSectionEdits)
      if (Array.isArray(parsed.coverLetterFlags))
        coverLetterFlagsStr = JSON.stringify(parsed.coverLetterFlags)

    } catch (e) {
      console.error('[watcher] Parse failed — moving to dead-letter:', filename, e)
      try {
        fs.mkdirSync(DEAD_LETTER_DIR, { recursive: true })
        fs.renameSync(filepath, path.join(DEAD_LETTER_DIR, filename))
      } catch { /* best-effort */ }
      return
    }

    const resumeToStore = typeof optimizedResume === 'string'
      ? optimizedResume
      : JSON.stringify(optimizedResume)

    // ── Re-score with KNOWN_TERMS as a fallback / secondary signal ────────
    const resumeText = extractResumeText(optimizedResume)
    let newScore: number | undefined

    let jobRow: {
      id: string; title: string; company: string; url: string; region: string
      jdText: string; preOptimizeScore: number | null; optimizeIterations: number
      postedAt: Date | null; createdAt: Date
    } | null = null

    try {
      jobRow = await prisma.job.findUnique({
        where:  { id: jobId },
        select: { id: true, title: true, company: true, url: true, region: true,
                  jdText: true, preOptimizeScore: true, optimizeIterations: true,
                  postedAt: true, createdAt: true },
      })
      if (jobRow?.jdText && resumeText) {
        const { matchScore: reScore } = scoreKeywords(jobRow.jdText, resumeText)
        newScore = reScore
        console.log(`[watcher] KNOWN_TERMS score: ${reScore}%   must-have: ${mustHaveScore ?? '?'}/${mustHaveTotal ?? '?'}`)
      }
    } catch (e) {
      console.warn('[watcher] Could not re-score optimised resume:', e)
    }

    // ── Determine stop reason ──────────────────────────────────────────────
    const iterations  = (jobRow?.optimizeIterations ?? 0) + 1
    const belowTarget = (newScore ?? 0) < 60
    const preScore    = jobRow?.preOptimizeScore ?? 0
    const stopReason  = !belowTarget                 ? 'target_met'
                      : (newScore ?? 0) <= preScore  ? 'plateaued'
                      : 'max_passes'

    // ── Promote to resume_ready ────────────────────────────────────────────
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let updated: any
    try {
      updated = await prisma.job.update({
        where: { id: jobId },
        data: {
          status:             'resume_ready',
          optimizedResume:    resumeToStore,
          coverLetter,
          optimizeIterations: iterations,
          optimizeStopReason: stopReason,
          ...(newScore       !== undefined ? { matchScore:    newScore    } : {}),
          ...(extractionStr       !== undefined ? { extraction:         extractionStr       } : {}),
          ...(gapAnalysisStr     !== undefined ? { gapAnalysis:         gapAnalysisStr     } : {}),
          ...(mustHaveScore      !== undefined ? { mustHaveScore:       mustHaveScore      } : {}),
          ...(mustHaveTotal      !== undefined ? { mustHaveTotal:       mustHaveTotal      } : {}),
          ...(rewritesStr        !== undefined ? { rewrites:            rewritesStr        } : {}),
          ...(unfillableGapsStr  !== undefined ? { unfillableGaps:      unfillableGapsStr  } : {}),
          ...(skillsEditsStr     !== undefined ? { skillsSectionEdits:  skillsEditsStr     } : {}),
          ...(coverLetterFlagsStr !== undefined ? { coverLetterFlags:   coverLetterFlagsStr } : {}),
        },
      })
    } catch (e) {
      console.error('[watcher] DB update failed for jobId:', jobId, e)
      return
    }

    try { fs.unlinkSync(filepath) } catch { /* best-effort */ }

    broadcast('job_ready', serializeJob(updated))

    console.log(`[watcher] Job ${jobId} → resume_ready ✓  (${newScore ?? '?'}%,  ${stopReason})`)
  } finally {
    g._fwInFlight.delete(filename)
  }
}

// ─── Poll loop ────────────────────────────────────────────────────────────────

async function pollDoneDir(): Promise<void> {
  let files: string[]
  try { files = fs.readdirSync(DONE_DIR) }
  catch { return }   // directory doesn't exist yet

  // For jobs with multiple done files, process only the newest one and delete the rest
  const byJob = new Map<string, { filename: string; ts: number }>()
  for (const f of files) {
    if (!f.endsWith('.txt') || f === '_write_test.txt') continue
    const m = f.match(/^(.+)-(\d+)\.txt$/)
    if (!m) continue
    const [, jobId, tsStr] = m
    const ts = parseInt(tsStr, 10)
    const prev = byJob.get(jobId)
    if (!prev || ts > prev.ts) byJob.set(jobId, { filename: f, ts })
  }

  // Delete stale duplicates
  const latestSet = new Set(Array.from(byJob.values()).map((v) => v.filename))
  for (const f of files) {
    if (f.endsWith('.txt') && f !== '_write_test.txt' && !latestSet.has(f) && !g._fwInFlight.has(f)) {
      try { fs.unlinkSync(path.join(DONE_DIR, f)) } catch { /* best-effort */ }
    }
  }

  // Process newest file per job
  for (const entry of Array.from(byJob.values())) {
    void processFile(entry.filename)
  }
}

// ─── Watcher startup ──────────────────────────────────────────────────────────

export function startWatcher(): void {
  if (g._fwReady) return
  g._fwReady = true

  // Ensure the watched directory exists
  fs.mkdirSync(DONE_DIR, { recursive: true })

  // Immediate first poll to drain any files that arrived while server was down
  void pollDoneDir()

  // Then poll on a fixed interval
  g._fwInterval = setInterval(() => { void pollDoneDir() }, POLL_INTERVAL_MS)

  console.log(`[watcher] Polling ${DONE_DIR} every ${POLL_INTERVAL_MS / 1000}s`)
}
