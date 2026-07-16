import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const body = await req.json() as { status?: string; preOptimizeScore?: number | null }
  if (!body.status) {
    return NextResponse.json({ error: 'status is required' }, { status: 400 })
  }
  try {
    const job = await prisma.job.update({
      where: { id: params.id },
      data: {
        status: body.status,
        ...(body.preOptimizeScore !== undefined ? { preOptimizeScore: body.preOptimizeScore } : {}),
      },
      select: { id: true, status: true, preOptimizeScore: true },
    })
    return NextResponse.json(job)
  } catch {
    return NextResponse.json({ error: 'Job not found' }, { status: 404 })
  }
}
