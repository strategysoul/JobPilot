import { NextRequest, NextResponse } from 'next/server'
import { readFileSync } from 'fs'
import { join } from 'path'
import { scoreKeywords } from '@/lib/keywords'

export async function POST(req: NextRequest) {
  try {
    const { jdText } = await req.json()
    if (!jdText?.trim()) {
      return NextResponse.json({ error: 'No JD text provided' }, { status: 400 })
    }

    const resumeText = readFileSync(join(process.cwd(), 'resume.md'), 'utf-8')
    const { matchScore, foundKeywords, missingKeywords } = scoreKeywords(jdText, resumeText)

    return NextResponse.json({
      matchScore,
      foundKeywords: foundKeywords.slice(0, 30),
      missingKeywords: missingKeywords.slice(0, 25),
    })
  } catch {
    return NextResponse.json({ error: 'Analysis failed' }, { status: 500 })
  }
}
