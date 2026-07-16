export type SerializedJob = {
  id: string
  title: string
  company: string
  url: string
  region: string
  jdText: string
  matchScore: number | null
  /** Score recorded just before Cowork optimization — used to show old% → new% on the card. */
  preOptimizeScore: number | null
  optimizeIterations: number
  optimizeStopReason: string | null
  status: string
  /** JSON-encoded ResumeData object. Present only when status = resume_ready. */
  optimizedResume: string | null
  /** Plain-text cover letter. Present only when status = resume_ready. */
  coverLetter: string | null
  /** JSON: { must_have, nice_to_have, implicit, domain, seniority, stage } */
  extraction: string | null
  /** JSON: { must_have coverage, scores, critical_gaps, easy_wins, tailoring_suggestions } */
  gapAnalysis: string | null
  /** Numerator from gapAnalysis must_have score */
  mustHaveScore: number | null
  /** Denominator from gapAnalysis must_have score */
  mustHaveTotal: number | null
  /** JSON array of BulletRewrite — specific bullets changed by Stage 3 */
  rewrites: string | null
  /** JSON array of UnfillableGap — gaps explicitly flagged as unanswerable */
  unfillableGaps: string | null
  /** JSON array of SkillsEdit — skills section changes */
  skillsSectionEdits: string | null
  /** JSON array of strings — cover letter brief points */
  coverLetterFlags: string | null
  postedAt: string | null
  createdAt: string
}

// ─── Gap analysis types ───────────────────────────────────────────────────────

export type CoverageStatus = 'strong' | 'weak' | 'absent' | 'implicit'

export interface TermCoverage {
  term:   string
  status: CoverageStatus
}

export interface GapAnalysis {
  must_have:    TermCoverage[]
  nice_to_have: TermCoverage[]
  scores: {
    must_have_score:      number
    must_have_total:      number
    nice_to_have_score:   number
    nice_to_have_total:   number
  }
  critical_gaps:          string[]
  easy_wins:              string[]
  tailoring_suggestions:  string[]
}

export interface BulletRewrite {
  original:  string
  rewritten: string
  reason:    string
  type:      'easy_win' | 'keyword_surfacing' | 'gap_addressed'
}

export interface UnfillableGap {
  term: string
  note: string
}

export interface SkillsEdit {
  remove: string
  add:    string
  reason: string
}

export interface Extraction {
  must_have:    string[]
  nice_to_have: string[]
  implicit:     string[]
  domain:       string
  seniority:    string
  stage:        string
}

export interface ResumeData {
  name: string
  contact: {
    location: string
    phone: string
    email: string
    linkedin: string
    portfolio: string
  }
  summary: string
  experience: Array<{
    company: string
    dates: string
    role: string
    location: string
    bullets: string[]
  }>
  education: Array<{
    institution: string
    dates: string
    degree: string
    location: string
    bullets: string[]
  }>
  leadership: string[]
  skills: {
    product: string
    tools: string
    certifications: string
    languages: string
  }
}
