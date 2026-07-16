import { prisma } from '@/lib/prisma'
import OptimizerClient from './OptimizerClient'

export type JobSummary = {
  id: string
  title: string
  company: string
  region: string
  jdText: string
  matchScore: number | null
}

export default async function OptimizerPage() {
  const jobs = await prisma.job.findMany({
    orderBy: { createdAt: 'desc' },
    select: { id: true, title: true, company: true, region: true, jdText: true, matchScore: true },
  })

  return <OptimizerClient jobs={jobs} />
}
