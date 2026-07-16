import { extractKeywords, scoreKeywords } from '../lib/keywords'
import { PrismaClient } from '@prisma/client'
import fs from 'fs'

const prisma = new PrismaClient()

async function main() {
  const resume = fs.readFileSync('resume.md', 'utf-8')
  const jobs = await prisma.job.findMany({ take: 8, orderBy: { createdAt: 'desc' } })

  for (const j of jobs) {
    const kws = extractKeywords(j.jdText)
    const { matchScore, foundKeywords, missingKeywords } = scoreKeywords(j.jdText, resume)
    console.log(`${j.company} | ${j.title.slice(0, 40)}`)
    console.log(`  Total keywords: ${kws.length}   Score: ${matchScore}%`)
    console.log(`  Found   (${foundKeywords.length}): ${foundKeywords.slice(0, 6).join(', ')}`)
    console.log(`  Missing (${missingKeywords.length}): ${missingKeywords.slice(0, 6).join(', ')}`)
    console.log()
  }

  await prisma.$disconnect()
}

main()
