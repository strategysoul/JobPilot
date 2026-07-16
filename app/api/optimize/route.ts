import { NextRequest, NextResponse } from 'next/server'
import { readFileSync, mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'
import { prisma } from '@/lib/prisma'
import { scoreKeywords } from '@/lib/keywords'
import { PENDING_DIR } from '@/lib/coworkQueue'
import { buildPrompt } from '@/lib/buildPrompt'
import type { ContactInfo } from '@/lib/buildPrompt'

export async function POST(req: NextRequest) {
  let jobId: string | undefined
  try {
    ;({ jobId } = await req.json())
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  if (!jobId) {
    return NextResponse.json({ error: 'jobId is required' }, { status: 400 })
  }

  const job = await prisma.job.findUnique({ where: { id: jobId } })
  if (!job) {
    return NextResponse.json({ error: 'Job not found' }, { status: 404 })
  }
  if (!job.jdText?.trim()) {
    return NextResponse.json({ error: 'Job has no JD text' }, { status: 422 })
  }

  let resumeContent: string
  let voiceContent: string
  try {
    resumeContent = readFileSync(join(process.cwd(), 'resume.md'), 'utf-8')
    voiceContent = readFileSync(join(process.cwd(), 'voice.md'), 'utf-8')
  } catch (e) {
    return NextResponse.json({ error: `Could not read source file: ${e}` }, { status: 500 })
  }

  // Read contact details from config — non-fatal if missing
  let contact: ContactInfo = { name: '', location: '', phone: '', email: '', linkedin: '', portfolio: '' }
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
  } catch { console.warn('[optimize] Could not read config.json — contact fields will be empty') }

  const { matchScore, foundKeywords, missingKeywords } = scoreKeywords(job.jdText, resumeContent)

  // Only write matchScore to the DB on the very first pass (no optimised resume yet).
  if (!job.optimizedResume) {
    await prisma.job.update({ where: { id: jobId }, data: { matchScore } })
  }

  // Save a KeywordLog entry for this analysis (kept for historical reference)
  await prisma.keywordLog.create({
    data: {
      jobId,
      foundKeywords:   JSON.stringify(foundKeywords.slice(0, 30)),
      missingKeywords: JSON.stringify(missingKeywords.slice(0, 25)),
    },
  })

  // The new combined prompt handles keyword extraction + gap analysis + resume + cover letter
  const prompt = buildPrompt({
    jobTitle:      job.title,
    company:       job.company,
    jdText:        job.jdText,
    resumeContent,
    voiceContent,
    contact,
  })

  // Write prompt to the Cowork pending queue so the external process can pick it up
  const filename = `${jobId}-${Date.now()}.txt`
  try {
    mkdirSync(PENDING_DIR, { recursive: true })
    writeFileSync(join(PENDING_DIR, filename), prompt, 'utf-8')
  } catch (e) {
    // Non-fatal: the user can still copy the prompt manually from the UI
    console.error('[optimize] Failed to write queue file:', e)
  }

  return NextResponse.json({
    matchScore,
    foundKeywords: foundKeywords.slice(0, 30),
    missingKeywords: missingKeywords.slice(0, 25),
    prompt,
    filename,
  })
}
