/**
 * scripts/backfill-pre-scores.ts
 *
 * Backfills both preOptimizeScore and matchScore for jobs already in resume_ready:
 *
 *   preOptimizeScore — re-run scoreKeywords(jdText, resume.md)  ← original keyword score
 *   matchScore       — re-run scoreKeywords(jdText, optimizedResume text) ← post-optimisation score
 *
 * Run with:   npx tsx scripts/backfill-pre-scores.ts
 */

import { PrismaClient }  from '@prisma/client'
import { readFileSync }  from 'fs'
import { join }          from 'path'
import { scoreKeywords } from '../lib/keywords'
import type { ResumeData } from '../lib/types'

const prisma = new PrismaClient()

// ─── Flatten ResumeData → plain text ─────────────────────────────────────────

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

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const resumeMd = readFileSync(join(process.cwd(), 'resume.md'), 'utf-8')

  const jobs = await prisma.job.findMany({
    where:  { status: 'resume_ready' },
    select: { id: true, company: true, jdText: true, optimizedResume: true, matchScore: true },
  })

  console.log(`Processing ${jobs.length} resume_ready jobs…\n`)

  let updated = 0
  for (const job of jobs) {
    if (!job.jdText) { console.log(`  skip ${job.company} — no jdText`); continue }

    // Pre-optimisation score: original resume.md vs JD
    const { matchScore: preScore } = scoreKeywords(job.jdText, resumeMd)

    // Post-optimisation score: optimised resume text vs JD
    let postScore: number | null = null
    if (job.optimizedResume) {
      try {
        let resumeObj: string | object = job.optimizedResume
        try { resumeObj = JSON.parse(job.optimizedResume) } catch { /* keep as string */ }
        const text = extractResumeText(resumeObj)
        if (text) ({ matchScore: postScore } = scoreKeywords(job.jdText, text))
      } catch { /* leave postScore null */ }
    }

    await prisma.job.update({
      where: { id: job.id },
      data: {
        preOptimizeScore: preScore,
        ...(postScore !== null ? { matchScore: postScore } : {}),
      },
    })

    const after = postScore !== null ? `${postScore}%` : '?'
    const dir   = postScore !== null
      ? (postScore > preScore ? '↑' : postScore < preScore ? '↓' : '=')
      : ' '
    console.log(`  ${dir}  ${job.company.padEnd(35)} ${preScore}% → ${after}`)
    updated++
  }

  console.log(`\nDone — updated ${updated} / ${jobs.length} jobs`)
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect())
