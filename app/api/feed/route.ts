import { NextResponse } from 'next/server'
import { readFileSync } from 'fs'
import { join } from 'path'
import { franc } from 'franc'
import { prisma } from '@/lib/prisma'

export const maxDuration = 300

// ─── Apify response shapes ────────────────────────────────────────────────────

interface ApifyRunResponse {
  data: {
    id: string
    status: string
    defaultDatasetId: string
  }
}

// Handles field-name variants across different actor versions / scrapers.
interface RawJob {
  // Title
  title?: string; jobTitle?: string; position?: string
  // Company
  company?: string; companyName?: string
  // URL
  url?: string; link?: string; jobUrl?: string
  // Description
  description?: string; descriptionText?: string; jobDescription?: string
  // Location / region
  location?: string; jobLocation?: string; place?: string
  // Posted-at
  postedAt?: string; datePosted?: string; listedAt?: string; publishedAt?: string
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function buildUrls(roles: string[], locations: string[]) {
  const primary = roles[0] ?? 'Product Manager'
  return locations.map((location) => {
    const qs = new URLSearchParams({ keywords: primary, location, f_TPR: 'r86400' })
    return `https://www.linkedin.com/jobs/search/?${qs.toString()}`
  })
}

function canonicalUrl(raw: string): string {
  if (!raw) return ''
  try {
    const u = new URL(raw)
    u.search = ''; u.hash = ''
    if (u.hostname.endsWith('linkedin.com')) u.hostname = 'www.linkedin.com'
    return u.toString().replace(/\/+$/, '')
  } catch {
    return raw.split('?')[0].split('#')[0].replace(/\/+$/, '')
  }
}

function normalize(raw: RawJob) {
  return {
    title:       (raw.title ?? raw.jobTitle ?? raw.position ?? '').trim() || 'Unknown',
    company:     (raw.company ?? raw.companyName ?? '').trim() || 'Unknown',
    url:         canonicalUrl(raw.url ?? raw.link ?? raw.jobUrl ?? ''),
    jdText:      raw.description ?? raw.descriptionText ?? raw.jobDescription ?? '',
    region:      raw.location ?? raw.jobLocation ?? raw.place ?? '',
    postedAtRaw: raw.postedAt ?? raw.datePosted ?? raw.listedAt ?? raw.publishedAt ?? null,
  }
}

// ─── Language detection ───────────────────────────────────────────────────────

const TO_ISO_639_3: Record<string, string> = {
  english: 'eng', hindi: 'hin', french: 'fra', german: 'deu',
  spanish: 'spa', dutch: 'nld', italian: 'ita', portuguese: 'por',
  arabic: 'ara', chinese: 'cmn', japanese: 'jpn', korean: 'kor',
  russian: 'rus', swedish: 'swe', norwegian: 'nor', danish: 'dan', polish: 'pol',
  en: 'eng', hi: 'hin', fr: 'fra', de: 'deu', es: 'spa',
  nl: 'nld', it: 'ita', pt: 'por', ar: 'ara', zh: 'cmn',
  ja: 'jpn', ko: 'kor', ru: 'rus', sv: 'swe', no: 'nor', da: 'dan', pl: 'pol',
  eng: 'eng', hin: 'hin', fra: 'fra', deu: 'deu', spa: 'spa',
  nld: 'nld', ita: 'ita', por: 'por', ara: 'ara', cmn: 'cmn',
  jpn: 'jpn', kor: 'kor', rus: 'rus', swe: 'swe', nor: 'nor', dan: 'dan', pol: 'pol',
}

function buildAllowedCodes(languages: string[]): Set<string> {
  const codes = languages
    .map((l) => TO_ISO_639_3[l.toLowerCase()])
    .filter((c): c is string => Boolean(c))
  return new Set(codes.length ? codes : ['eng'])
}

function isAllowedLanguage(title: string, jdText: string, allowed: Set<string>): boolean {
  const sample   = `${title} ${jdText.slice(0, 800)}`
  const detected = franc(sample, { minLength: 20 })
  return detected === 'und' || allowed.has(detected)
}

// ─── Apify actor runner ───────────────────────────────────────────────────────

/** Poll the run status every 5 s until it finishes or the deadline passes. */
async function pollUntilDone(
  runId: string,
  token: string,
  deadlineMs: number,
): Promise<ApifyRunResponse> {
  let latest: ApifyRunResponse | null = null
  while (Date.now() < deadlineMs) {
    await new Promise((r) => setTimeout(r, 5000))
    const res = await fetch(`https://api.apify.com/v2/actor-runs/${runId}?token=${token}`)
    latest = (await res.json()) as ApifyRunResponse
    const s = latest.data.status
    if (s !== 'RUNNING' && s !== 'READY') return latest
  }
  return latest!
}

/**
 * Start an Apify actor run, wait for it to finish, and return the dataset
 * items as a RawJob array.  Returns [] (and logs a warning) on any failure so
 * a broken secondary scraper never aborts the whole feed refresh.
 */
async function runActorAndFetch(
  actorId:    string,
  input:      Record<string, unknown>,
  token:      string,
  deadlineMs: number,
  label:      string,
): Promise<RawJob[]> {
  try {
    const runRes = await fetch(
      `https://api.apify.com/v2/acts/${actorId}/runs?token=${token}&waitForFinish=120`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
    )

    if (!runRes.ok) {
      const raw = await runRes.text()
      let detail = raw
      try { detail = (JSON.parse(raw) as { error?: { message?: string }; message?: string })?.error?.message ?? raw }
      catch { /* leave as raw */ }
      console.error(`[feed] ${label} failed to start (${runRes.status}):`, detail)
      return []
    }

    let runData = (await runRes.json()) as ApifyRunResponse

    // Poll if the run didn't complete within the inline wait window
    if (runData.data.status === 'RUNNING' || runData.data.status === 'READY') {
      runData = await pollUntilDone(runData.data.id, token, deadlineMs)
    }

    if (runData.data.status !== 'SUCCEEDED') {
      console.warn(`[feed] ${label} ended with status: ${runData.data.status}`)
      return []
    }

    const itemsRes = await fetch(
      `https://api.apify.com/v2/datasets/${runData.data.defaultDatasetId}/items` +
      `?token=${token}&limit=500&clean=true`,
    )
    const parsed = await itemsRes.json()
    console.log(`[feed] ${label}: ${Array.isArray(parsed) ? parsed.length : 0} items`)
    return Array.isArray(parsed) ? (parsed as RawJob[]) : []

  } catch (e) {
    console.error(`[feed] ${label} error:`, e)
    return []
  }
}

// ─── Route handler ────────────────────────────────────────────────────────────

export async function POST() {
  // 1. Read config
  let config: Record<string, unknown>
  try {
    config = JSON.parse(readFileSync(join(process.cwd(), 'config.json'), 'utf-8'))
  } catch {
    return NextResponse.json({ error: 'Could not read config.json' }, { status: 500 })
  }

  const token    = process.env.APIFY_TOKEN ?? (config.apify_token as string | undefined) ?? ''
  const actor1Id = ((config.apify_actor_id as string) ?? 'curious_coder~linkedin-jobs-scraper')
                     .replace('/', '~')
  // Optional second scraper (bebity/linkedin-jobs-scraper — keyword-based input)
  const actor2Id = (config.apify_actor_id_2 as string | undefined)?.trim() ?? ''

  const roles     = (config.target_roles     as string[]) ?? ['Product Manager']
  const locations = (config.target_locations as string[]) ?? []
  const languages = (config.languages        as string[]) ?? ['English']
  const allowedCodes = buildAllowedCodes(languages)

  if (!token) {
    return NextResponse.json({ error: 'apify_token is not set in config.json' }, { status: 400 })
  }
  if (locations.length === 0) {
    return NextResponse.json({ error: 'target_locations is empty in config.json' }, { status: 400 })
  }

  // 2. Build inputs for each scraper
  //
  // Actor 1 (curious_coder): URL-based — one run with all search URLs
  const searchUrls = buildUrls(roles, locations)
  const actor1Input = { urls: searchUrls, count: 25 }

  // Actor 2 (bebity): keyword-based — one run per location for the primary role.
  // Run only if apify_actor_id_2 is configured.
  const primaryRole = roles[0] ?? 'Product Manager'
  const actor2Inputs = actor2Id
    ? locations.map((loc) => ({
        title:       primaryRole,
        location:    loc,
        rows:        25,
        publishedAt: 'r86400',   // last 24 hours (LinkedIn API format)
      }))
    : []

  // 3. Shared polling deadline — 4 minutes from now (leaves 1 min for DB writes)
  const deadline = Date.now() + 4 * 60 * 1000

  // 4. Fire all actor runs in parallel — actor 1 + one run per location for actor 2
  const [items1, ...items2PerLocation] = await Promise.all([
    runActorAndFetch(actor1Id, actor1Input, token, deadline, 'scraper-1 (curious_coder)'),
    ...actor2Inputs.map((input, i) =>
      runActorAndFetch(actor2Id, input, token, deadline, `scraper-2 (${locations[i]})`)
    ),
  ])

  const allItems: RawJob[] = [...items1, ...items2PerLocation.flat()]

  // 5. Batch-check which URLs already exist (one DB query)
  const candidateUrls = allItems
    .map((raw) => normalize(raw).url)
    .filter((u) => u.length > 0)

  const existing = await prisma.job.findMany({
    where:  { url: { in: candidateUrls } },
    select: { url: true },
  })
  const seenUrls = new Set(existing.map((j) => j.url))

  // 6. Insert new jobs, skipping language mismatches and duplicates
  let newCount = 0

  for (const raw of allItems) {
    const { title, company, url, jdText, region, postedAtRaw } = normalize(raw)
    if (!url || seenUrls.has(url)) continue
    seenUrls.add(url)   // guard against in-batch dupes across the two scrapers

    if (!isAllowedLanguage(title, jdText, allowedCodes)) continue

    let postedAt: Date | null = null
    if (postedAtRaw) {
      const d = new Date(postedAtRaw)
      if (!isNaN(d.getTime())) postedAt = d
    }

    await prisma.job.create({
      data: { title, company, url, region, jdText, matchScore: 0, status: 'discovered', postedAt },
    })

    newCount++
  }

  const sources = actor2Id ? 2 : 1
  console.log(`[feed] Done — ${newCount} new jobs from ${allItems.length} total items (${sources} scrapers)`)
  return NextResponse.json({ newJobs: newCount, totalScraped: allItems.length })
}
