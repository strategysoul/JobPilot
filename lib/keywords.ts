/**
 * lib/keywords.ts
 *
 * ATS keyword scoring — only scores against meaningful skills and phrases,
 * NOT every word in the JD (which produces artificially low, meaningless scores).
 *
 * Strategy:
 *   1. KNOWN_TERMS: curated list of skills, tools, methodologies and phrases
 *      that actually appear in PM/tech JDs and resumes.
 *   2. For terms NOT in KNOWN_TERMS, extract only multi-word phrases (2+ words)
 *      from the JD — these tend to be domain-specific requirements rather than
 *      filler words.
 *   Single generic words (ensure, timely, global, passionate…) are ignored.
 */

// ─── Curated skills & terms ───────────────────────────────────────────────────

export const KNOWN_TERMS = [
  // ── Core PM ──────────────────────────────────────────────────────────────
  'product manager', 'product management', 'product owner', 'product strategy',
  'product roadmap', 'roadmap prioritization', 'product vision', 'product discovery',
  'product launch', 'product led', 'product-led growth', 'product analytics',
  'product requirements', 'feature prioritization', 'feature definition',
  'go-to-market', 'gtm strategy', 'go to market',
  'mvp', 'zero to one', '0 to 1', 'early stage',

  // ── Research & Discovery ──────────────────────────────────────────────────
  'user research', 'customer discovery', 'user interviews', 'usability testing',
  'design thinking', 'jobs to be done', 'jtbd', 'empathy mapping',
  'competitive analysis', 'market research', 'market sizing', 'market segmentation',
  'customer journey', 'customer journey mapping', 'user journey',

  // ── Delivery & Agile ─────────────────────────────────────────────────────
  'agile', 'scrum', 'kanban', 'sprint', 'backlog', 'user stories', 'epics',
  'story points', 'velocity', 'retrospective', 'daily standup',
  'ci/cd', 'devops', 'release management', 'deployment',

  // ── Metrics & Analytics ───────────────────────────────────────────────────
  'okrs', 'kpis', 'north star metric', 'data-driven', 'data analysis',
  'a/b testing', 'ab testing', 'hypothesis testing', 'experiment design',
  'funnel analysis', 'cohort analysis', 'retention', 'churn', 'conversion',
  'activation', 'engagement', 'dau', 'mau', 'ltv', 'cac', 'arpu', 'nps',
  'metrics', 'analytics', 'reporting', 'dashboard', 'kpi',

  // ── Design & UX ───────────────────────────────────────────────────────────
  'ux', 'ui', 'user experience', 'user interface', 'wireframing', 'prototyping',
  'information architecture', 'interaction design', 'accessibility',

  // ── Technical ────────────────────────────────────────────────────────────
  'sql', 'python', 'api', 'rest api', 'graphql', 'webhook',
  'microservices', 'cloud', 'aws', 'azure', 'gcp', 'scalability',
  'machine learning', 'ai', 'llm', 'nlp', 'automation', 'data pipeline',
  'typescript', 'javascript', 'react', 'ci/cd', 'docker', 'kubernetes',
  'prompt engineering', 'voice ai', 'langgraph', 'langchain',
  'data engineering', 'etl', 'data warehouse',

  // ── Tools ─────────────────────────────────────────────────────────────────
  'figma', 'amplitude', 'mixpanel', 'tableau', 'looker', 'power bi',
  'jira', 'confluence', 'notion', 'linear', 'asana', 'monday',
  'hubspot', 'salesforce', 'intercom', 'zendesk', 'segment', 'heap',
  'postman', 'miro', 'n8n', 'gitlab', 'github',
  'google analytics', 'google tag manager', 'hotjar', 'fullstory',
  'pendo', 'productboard', 'aha', 'roadmunk',

  // ── Domain / Industry ─────────────────────────────────────────────────────
  'b2b', 'b2c', 'b2b2c', 'saas', 'marketplace', 'platform', 'e-commerce',
  'enterprise', 'mid-market', 'smb', 'startup', 'fintech', 'healthtech',
  'edtech', 'proptech', 'insurtech', 'legaltech', 'regtech',
  'banking', 'payments', 'lending', 'insurance', 'wealth management',
  'publishing', 'media', 'advertising', 'content management',
  'logistics', 'supply chain', 'procurement', 'erp', 'crm',
  'pim', 'sku', 'inventory management',

  // ── Business & Strategy ───────────────────────────────────────────────────
  'stakeholder management', 'cross-functional', 'executive stakeholder',
  'strategic planning', 'business strategy', 'business development',
  'digital transformation', 'process improvement', 'operational efficiency',
  'revenue growth', 'pricing strategy', 'monetization', 'roi', 'p&l',
  'business requirements', 'business case', 'cost reduction',
  'growth', 'scaling', 'market expansion', 'partnership',

  // ── Team & Leadership ─────────────────────────────────────────────────────
  'team leadership', 'people management', 'mentoring', 'coaching',
  'engineering collaboration', 'design collaboration',
  'cross-functional team', 'distributed team', 'remote team',

  // ── Communication ─────────────────────────────────────────────────────────
  'presentation', 'executive communication', 'written communication',
  'technical writing', 'documentation', 'storytelling',

  // ── Compliance & Risk ─────────────────────────────────────────────────────
  'gdpr', 'compliance', 'regulatory', 'risk management', 'data privacy',
  'security', 'iso', 'sox',
]

// ─── Extract meaningful keywords from a JD ───────────────────────────────────
// Only matches against KNOWN_TERMS — curated skills and phrases that actually
// matter for ATS scoring. Single arbitrary words from the JD are excluded
// because they produce artificially low, unactionable scores.

export function extractKeywords(text: string): string[] {
  const lower = text.toLowerCase()
  const found = new Set<string>()

  // Sort longest-first so "product led growth" matches before "growth"
  const sortedTerms = KNOWN_TERMS.slice().sort((a, b) => b.length - a.length)
  for (const term of sortedTerms) {
    if (lower.includes(term)) found.add(term)
  }

  return Array.from(found)
}

export function scoreKeywords(
  jdText: string,
  resumeText: string
): { matchScore: number; foundKeywords: string[]; missingKeywords: string[] } {
  const jdKeywords   = extractKeywords(jdText)
  const resumeLower  = resumeText.toLowerCase()

  const foundKeywords:   string[] = []
  const missingKeywords: string[] = []

  for (const kw of jdKeywords) {
    if (resumeLower.includes(kw)) foundKeywords.push(kw)
    else missingKeywords.push(kw)
  }

  const matchScore = jdKeywords.length > 0
    ? Math.round((foundKeywords.length / jdKeywords.length) * 100)
    : 0

  foundKeywords.sort((a, b) => b.length - a.length)
  missingKeywords.sort((a, b) => b.length - a.length)

  return { matchScore, foundKeywords, missingKeywords }
}
