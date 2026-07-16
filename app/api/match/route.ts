/**
 * GET  /api/match          — list all MatchResults (newest first)
 * POST /api/match          — start a new match run for a job
 */
import { NextRequest, NextResponse } from 'next/server'
import { readFileSync, mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'
import { prisma } from '@/lib/prisma'
import { scoreKeywords } from '@/lib/keywords'
import { MATCH_PENDING_DIR } from '@/lib/coworkQueue'
import { buildMatchPrompt } from '@/lib/buildMatchPrompt'
import type { MatchContactInfo } from '@/lib/buildMatchPrompt'

export const dynamic = 'force-dynamic'

// ─── GET — return all results ─────────────────────────────────────────────────
export async function GET() {
  const results = await prisma.matchResult.findMany({
    orderBy: { createdAt: 'desc' },
    include: { job: { select: { title: true, company: true, region: true, jdText: true, postedAt: true } } },
  })

  return NextResponse.json(
    results.map((r) => ({
      id:            r.id,
      jobId:         r.jobId,
      title:         r.job.title,
      company:       r.job.company,
      region:        r.job.region,
      jdText:        r.job.jdText,
      postedAt:      r.job.postedAt?.toISOString() ?? null,
      status:        r.status,
      idealScore:    r.idealScore,
      matchScore:    r.matchScore,
      baseScore:     r.baseScore,
      idealProfile:  r.idealProfile,
      matchedResume: r.matchedResume,
      coverLetter:   r.coverLetter,
      createdAt:     r.createdAt.toISOString(),
    }))
  )
}

// ─── POST — start a new match ─────────────────────────────────────────────────
export async function POST(req: NextRequest) {
  let jobId: string | undefined
  try { ;({ jobId } = await req.json()) }
  catch { return NextResponse.json({ error: 'Invalid body' }, { status: 400 }) }

  if (!jobId) return NextResponse.json({ error: 'jobId required' }, { status: 400 })

  const job = await prisma.job.findUnique({ where: { id: jobId } })
  if (!job)          return NextResponse.json({ error: 'Job not found' }, { status: 404 })
  if (!job.jdText?.trim()) return NextResponse.json({ error: 'No JD text' }, { status: 422 })

  let resumeContent: string
  let voiceContent: string
  try {
    resumeContent = readFileSync(join(process.cwd(), 'resume.md'), 'utf-8')
    voiceContent  = readFileSync(join(process.cwd(), 'voice.md'),  'utf-8')
  } catch (e) {
    return NextResponse.json({ error: `Could not read source file: ${e}` }, { status: 500 })
  }

  let contact: MatchContactInfo = { name: '', location: '', phone: '', email: '', linkedin: '', portfolio: '' }
  try {
    const cfg = JSON.parse(readFileSync(join(process.cwd(), 'config.json'), 'utf-8')) as Record<string, unknown>
    contact = {
      name:     typeof cfg.name             === 'string' ? cfg.name             : '',
      location: typeof cfg.current_location === 'string' ? cfg.current_location : '',
      phone:    typeof cfg.phone            === 'string' ? cfg.phone            : '',
      email:    typeof cfg.email            === 'string' ? cfg.email            : '',
      linkedin: typeof cfg.linkedin         === 'string' ? cfg.linkedin         : '',
      portfolio:typeof cfg.portfolio        === 'string' ? cfg.portfolio        : '',
    }
  } catch { console.warn('[match] Could not read config.json — contact fields will be empty') }

  // Compute base score (unoptimised resume vs JD)
  const { matchScore: baseScore } = scoreKeywords(job.jdText, resumeContent)

  // Create the MatchResult row
  const result = await prisma.matchResult.create({
    data: { jobId, status: 'processing', baseScore },
  })

  // Build and write the Cowork prompt
  const prompt   = buildMatchPrompt({ jobTitle: job.title, company: job.company, jdText: job.jdText,
                                      resumeContent, voiceContent, contact })
  const filename = `match-${result.id}-${Date.now()}.txt`
  try {
    mkdirSync(MATCH_PENDING_DIR, { recursive: true })
    writeFileSync(join(MATCH_PENDING_DIR, filename), prompt, 'utf-8')
  } catch (e) {
    console.error('[match] Failed to write queue file:', e)
  }

  return NextResponse.json({ matchResultId: result.id, baseScore, filename })
}
