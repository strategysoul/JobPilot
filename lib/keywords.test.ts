import { describe, it, expect } from 'vitest'
import { extractKeywords, scoreKeywords } from './keywords'

// Keywords are returned as lowercase (matching KNOWN_TERMS storage).
// Matching is case-insensitive substring — avoids triggering this by using
// proper nouns (Figma, Amplitude, Jira) which won't appear as substrings
// of other common English words.

// ─── extractKeywords ──────────────────────────────────────────────────────────

describe('extractKeywords', () => {
  it('finds known terms and returns them lowercase', () => {
    const result = extractKeywords('We need Amplitude and Figma experience')
    expect(result).toContain('amplitude')
    expect(result).toContain('figma')
  })

  it('is case-insensitive', () => {
    const result = extractKeywords('STRONG AMPLITUDE BACKGROUND WITH FIGMA')
    expect(result).toContain('amplitude')
    expect(result).toContain('figma')
  })

  it('returns empty array for empty input', () => {
    expect(extractKeywords('')).toEqual([])
  })

  it('returns empty array when no known terms match', () => {
    // Only generic words — none appear in KNOWN_TERMS
    const result = extractKeywords('excellent teamwork and verbal communication')
    expect(result).toEqual([])
  })

  it('finds b2b and saas as separate terms (no combined b2b saas entry)', () => {
    const result = extractKeywords('Looking for B2B SaaS background')
    expect(result).toContain('b2b')
    expect(result).toContain('saas')
  })
})

// ─── scoreKeywords ────────────────────────────────────────────────────────────

describe('scoreKeywords', () => {
  it('returns 100% when all JD known terms appear in resume', () => {
    // JD has exactly 2 unambiguous terms; both are in the resume
    const jd     = 'Needs Amplitude and Figma'
    const resume = 'Strong Figma skills and deep Amplitude analytics work'
    const { matchScore, foundKeywords, missingKeywords } = scoreKeywords(jd, resume)
    expect(matchScore).toBe(100)
    expect(foundKeywords).toContain('amplitude')
    expect(foundKeywords).toContain('figma')
    expect(missingKeywords).toHaveLength(0)
  })

  it('returns 0% when no JD known terms appear in resume', () => {
    const jd     = 'Needs Amplitude and Figma'
    const resume = 'Managed planning cycles and led cross-team workshops'
    const { matchScore } = scoreKeywords(jd, resume)
    expect(matchScore).toBe(0)
  })

  it('returns 0 when JD has no known terms at all', () => {
    const jd     = 'A passionate team player with verbal excellence'
    const resume = 'Same boilerplate, no real technical skills'
    const { matchScore } = scoreKeywords(jd, resume)
    expect(matchScore).toBe(0)
  })

  it('partial match returns score strictly between 0 and 100', () => {
    // JD has 2 terms; resume covers only 1
    const jd     = 'Needs Figma and Jira'
    const resume = 'Expert Figma designer with no task-tracking background'
    const { matchScore } = scoreKeywords(jd, resume)
    expect(matchScore).toBeGreaterThan(0)
    expect(matchScore).toBeLessThan(100)
  })

  it('foundKeywords and missingKeywords correctly partition JD terms', () => {
    const jd     = 'Needs Figma, Jira, and Amplitude'
    const resume = 'Expert with Figma design; strong Amplitude background'
    const { foundKeywords, missingKeywords } = scoreKeywords(jd, resume)
    expect(foundKeywords).toContain('figma')
    expect(foundKeywords).toContain('amplitude')
    expect(missingKeywords).toContain('jira')
  })

  it('matchScore is consistent: (found / total) * 100 rounded', () => {
    const jd     = 'Needs Figma, Jira, and Amplitude'
    const resume = 'Expert with Figma design; strong Amplitude background'
    const { matchScore, foundKeywords, missingKeywords } = scoreKeywords(jd, resume)
    const total    = foundKeywords.length + missingKeywords.length
    const expected = Math.round((foundKeywords.length / total) * 100)
    expect(matchScore).toBe(expected)
  })
})
