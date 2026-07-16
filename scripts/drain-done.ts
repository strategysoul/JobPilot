/**
 * scripts/drain-done.ts
 *
 * Manually processes every .txt file in the cowork done/ folder.
 * Use when the file watcher missed rename events (e.g. server restart during Cowork).
 *
 * Run:  npx tsx scripts/drain-done.ts
 */

import fs   from 'fs'
import path from 'path'
import { PrismaClient } from '@prisma/client'
import { scoreKeywords } from '../lib/keywords'

const prisma = new PrismaClient()

const DONE_DIR = path.join(process.cwd(), 'job-pilot', 'cowork-queue', 'done')

// ── Flatten ResumeData → plain text for keyword scoring ─────────────────────
function extractResumeText(resume: unknown): string {
  if (typeof resume === 'string') return resume
  if (typeof resume !== 'object' || resume === null) return ''

  const rd = resume as Record<string, unknown>
  const parts: string[] = []

  if (typeof rd.summary === 'string') parts.push(rd.summary)

  for (const exp of (rd.experience as Array<Record<string, unknown>> | undefined) ?? []) {
    if (typeof exp.role    === 'string') parts.push(exp.role)
    if (typeof exp.company === 'string') parts.push(exp.company)
    for (const b of (exp.bullets as string[] | undefined) ?? []) parts.push(b)
  }

  for (const edu of (rd.education as Array<Record<string, unknown>> | undefined) ?? []) {
    if (typeof edu.degree === 'string') parts.push(edu.degree)
    for (const b of (edu.bullets as string[] | undefined) ?? []) parts.push(b)
  }

  for (const b of (rd.leadership as string[] | undefined) ?? []) parts.push(b)

  const s = rd.skills as Record<string, string> | undefined
  if (s) {
    if (s.product)        parts.push(s.product)
    if (s.tools)          parts.push(s.tools)
    if (s.certifications) parts.push(s.certifications)
    if (s.languages)      parts.push(s.languages)
  }

  return parts.join('\n')
}

async function processFile(filename: string) {
  if (!filename.endsWith('.txt') || filename === '_write_test.txt') return

  const filepath = path.join(DONE_DIR, filename)
  if (!fs.existsSync(filepath)) return

  const m = filename.match(/^(.+)-\d+\.txt$/)
  if (!m) { console.warn('Unrecognised filename:', filename); return }
  const jobId = m[1]

  let raw: string
  try { raw = fs.readFileSync(filepath, 'utf-8') }
  catch (e) { console.error('Read failed:', filepath, e); return }

  let optimizedResume: string | object
  let coverLetter: string
  let matchScoreFromFile: number | undefined
  try {
    const parsed = JSON.parse(raw) as {
      optimizedResume?: unknown; resumeVariant?: unknown
      coverLetter: unknown; matchScore?: unknown
    }
    // Accept both old key (resumeVariant) and new key (optimizedResume)
    const resume = parsed.optimizedResume ?? parsed.resumeVariant
    if (
      (typeof resume !== 'string' && (typeof resume !== 'object' || resume === null)) ||
      typeof parsed.coverLetter !== 'string'
    ) throw new Error('Missing or invalid fields')
    optimizedResume   = resume as string | object
    coverLetter       = parsed.coverLetter
    if (typeof parsed.matchScore === 'number') matchScoreFromFile = parsed.matchScore
  } catch (e) {
    console.error('Parse failed — skipping:', filename, e)
    return
  }

  const resumeToStore = typeof optimizedResume === 'string'
    ? optimizedResume
    : JSON.stringify(optimizedResume)

  const resumeText = extractResumeText(optimizedResume)

  // Re-score against JD
  let newScore: number | undefined = matchScoreFromFile
  let jobRow: { jdText: string; preOptimizeScore: number | null; optimizeIterations: number } | null = null

  try {
    jobRow = await prisma.job.findUnique({
      where:  { id: jobId },
      select: { jdText: true, preOptimizeScore: true, optimizeIterations: true },
    })
    if (jobRow?.jdText && resumeText) {
      const { matchScore: reScore } = scoreKeywords(jobRow.jdText, resumeText)
      newScore = reScore
      console.log(`  Re-scored: ${reScore}%  (pre-optimize: ${jobRow.preOptimizeScore ?? 'N/A'}%)`)
    }
  } catch (e) {
    console.warn('  Could not re-score:', e)
  }

  const iterations = (jobRow?.optimizeIterations ?? 0) + 1

  // Determine stop reason
  const belowTarget = (newScore ?? 0) < 60
  const scoreImproved = (newScore ?? 0) > (jobRow?.preOptimizeScore ?? 0)
  const stopReason = !belowTarget    ? 'target_met'
                   : iterations >= 3 ? 'max_passes'
                   : !scoreImproved  ? 'plateaued'
                   : 'max_passes'   // single pass from drain — treat as done

  try {
    await prisma.job.update({
      where: { id: jobId },
      data: {
        status:             'resume_ready',
        optimizedResume:    resumeToStore,
        coverLetter,
        optimizeIterations: iterations,
        optimizeStopReason: stopReason,
        ...(newScore !== undefined ? { matchScore: newScore } : {}),
      },
    })
    console.log(`  ✓ ${jobId} → resume_ready (${stopReason})`)
  } catch (e) {
    console.error('  DB update failed for', jobId, e)
    return
  }

  try { fs.unlinkSync(filepath) } catch { /* best-effort */ }
}

async function main() {
  const files = fs.readdirSync(DONE_DIR).filter(f => f.endsWith('.txt') && f !== '_write_test.txt')
  console.log(`Found ${files.length} file(s) to process in done/\n`)

  // For job IDs that appear multiple times, only process the latest file
  const byJob = new Map<string, string>()
  for (const f of files) {
    const m = f.match(/^(.+)-(\d+)\.txt$/)
    if (!m) continue
    const [, jobId, ts] = m
    const prev = byJob.get(jobId)
    if (!prev || parseInt(ts) > parseInt(prev.match(/\d+/)![0])) {
      byJob.set(jobId, f)
    }
  }

  // Delete stale duplicates (older files for same job)
  const latestSet = new Set(byJob.values())
  for (const f of files) {
    if (!latestSet.has(f)) {
      console.log(`Deleting older duplicate: ${f}`)
      try { fs.unlinkSync(path.join(DONE_DIR, f)) } catch {}
    }
  }

  for (const [jobId, filename] of byJob) {
    console.log(`Processing: ${filename}`)
    await processFile(filename)
  }

  console.log('\nDone.')
  await prisma.$disconnect()
}

main().catch(async (e) => {
  console.error(e)
  await prisma.$disconnect()
  process.exit(1)
})
