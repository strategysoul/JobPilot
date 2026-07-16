import { NextRequest, NextResponse } from 'next/server'
import { existsSync, readFileSync, unlinkSync } from 'fs'
import { join } from 'path'
import { DONE_DIR } from '@/lib/coworkQueue'
import { prisma } from '@/lib/prisma'

/**
 * GET /api/cowork?file={filename}
 *
 * Checks whether Cowork has written a result for the given pending file.
 * Returns { ready: false } if not yet, or { ready: true, resumeVariant, coverLetter }
 * when the done file exists. Deletes the done file after reading it.
 */
export async function GET(req: NextRequest) {
  const file = new URL(req.url).searchParams.get('file') ?? ''

  // Only allow safe filenames (alphanumeric, dash, underscore, dot)
  if (!file || !/^[\w-]+\.txt$/.test(file)) {
    return NextResponse.json({ error: 'Invalid or missing file param' }, { status: 400 })
  }

  const donePath = join(DONE_DIR, file)

  if (!existsSync(donePath)) {
    // The file watcher may have already consumed this file and written to the DB.
    // Fall back to a DB lookup so the drawer's polling still resolves.
    const m = file.match(/^(.+)-\d+\.txt$/)
    if (m) {
      try {
        const job = await prisma.job.findUnique({
          where:  { id: m[1] },
          select: { status: true, optimizedResume: true, coverLetter: true },
        })
        if (job?.status === 'resume_ready' && job.optimizedResume && job.coverLetter) {
          // Try to return as a parsed object (new format); fall back to the raw
          // string (old markdown format) so the frontend can handle either.
          let parsedResume: unknown
          try { parsedResume = JSON.parse(job.optimizedResume) }
          catch { parsedResume = job.optimizedResume }
          return NextResponse.json({
            ready:           true,
            optimizedResume: parsedResume,
            coverLetter:     job.coverLetter,
          })
        }
      } catch { /* DB read failed — fall through to not-ready */ }
    }
    return NextResponse.json({ ready: false })
  }

  let raw: string
  try {
    raw = readFileSync(donePath, 'utf-8')
  } catch (e) {
    return NextResponse.json({ error: `Could not read done file: ${e}` }, { status: 500 })
  }

  let optimizedResume: unknown
  let coverLetter: string
  try {
    const parsed = JSON.parse(raw) as { optimizedResume: unknown; coverLetter: string }
    optimizedResume = parsed.optimizedResume
    coverLetter     = parsed.coverLetter
    if (
      typeof optimizedResume !== 'object' || optimizedResume === null ||
      typeof coverLetter !== 'string'
    ) {
      throw new Error('Missing or invalid optimizedResume / coverLetter fields')
    }
  } catch (e) {
    return NextResponse.json(
      { error: `Done file is not valid JSON: ${e}` },
      { status: 500 }
    )
  }

  // Clean up the done file now that we've consumed it
  try { unlinkSync(donePath) } catch { /* best-effort */ }

  return NextResponse.json({ ready: true, optimizedResume, coverLetter })
}
