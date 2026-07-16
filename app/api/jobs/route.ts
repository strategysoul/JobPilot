/**
 * GET /api/jobs?status=resume_ready
 *
 * Returns serialised Job rows filtered by status.
 * Used by KanbanBoard's polling fallback so missed SSE events are recovered
 * within 10 seconds without a full page reload.
 */
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { serializeJob } from '@/lib/serializeJob'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const status = new URL(req.url).searchParams.get('status') ?? undefined

  const jobs = await prisma.job.findMany({
    where:   status ? { status } : undefined,
    orderBy: { createdAt: 'desc' },
  })

  return NextResponse.json(jobs.map(serializeJob))
}
