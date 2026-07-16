import { prisma } from '@/lib/prisma'
import { revalidatePath } from 'next/cache'
import FeedClient from './FeedClient'

export type FeedJob = {
  id: string
  title: string
  company: string
  url: string
  region: string
  matchScore: number | null
  status: string
  postedAt: string | null
  createdAt: string
}

async function addJob(formData: FormData) {
  'use server'
  const title = formData.get('title') as string
  const company = formData.get('company') as string
  const url = (formData.get('url') as string) ?? ''
  const region = formData.get('region') as string
  const jdText = formData.get('jdText') as string
  if (!title || !company || !region || !jdText) return
  await prisma.job.create({ data: { title, company, url, region, jdText, status: 'saved' } })
  revalidatePath('/feed')
}

export default async function FeedPage() {
  const rawJobs = await prisma.job.findMany({
    where: { status: { in: ['discovered', 'saved'] } },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true, title: true, company: true, url: true,
      region: true, matchScore: true, status: true,
      postedAt: true, createdAt: true,
    },
  })

  const jobs: FeedJob[] = rawJobs.map((j) => ({
    ...j,
    postedAt: j.postedAt?.toISOString() ?? null,
    createdAt: j.createdAt.toISOString(),
  }))

  const lastRefreshed = await prisma.job.findFirst({
    where: { status: 'discovered' },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  })

  const regions = Array.from(
    new Set(jobs.map((j) => j.region).filter((r) => r.length > 0))
  ).sort()

  return (
    <FeedClient
      initialJobs={jobs}
      regions={regions}
      lastRefreshed={lastRefreshed?.createdAt?.toISOString() ?? null}
      addJob={addJob}
    />
  )
}
