import { prisma } from '@/lib/prisma'
import { serializeJob } from '@/lib/serializeJob'
import AppShell from '@/components/AppShell'

export default async function Dashboard() {
  const jobs = await prisma.job.findMany({ orderBy: { createdAt: 'desc' } })

  const serialized = jobs.map(serializeJob)

  return <AppShell jobs={serialized} />
}
