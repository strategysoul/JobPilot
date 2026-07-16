'use client'

import { useState, useEffect } from 'react'
import { Download, Zap, ChevronDown, ChevronUp } from 'lucide-react'
import { downloadResumeAuto, downloadCoverLetterDocx } from '@/lib/generateDocx'

// ─── Types ────────────────────────────────────────────────────────────────────

type Job = {
  id: string
  title: string
  company: string
  region: string
  jdText: string
  matchScore: number | null
  status: string
  postedAt: string | null
  createdAt: string
}

type MatchResult = {
  id: string
  jobId: string
  title: string
  company: string
  region: string
  jdText: string
  postedAt: string | null
  status: string          // pending | processing | ready | failed
  idealScore:   number | null
  matchScore:   number | null
  baseScore:    number | null
  idealProfile: string | null
  matchedResume: string | null
  coverLetter:  string | null
  createdAt: string
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function scoreBadge(score: number | null) {
  if (score === null) return 'bg-gray-100 text-gray-400'
  if (score >= 60) return 'bg-emerald-100 text-emerald-700'
  if (score >= 40) return 'bg-amber-100 text-amber-700'
  return 'bg-red-100 text-red-600'
}

function daysSince(iso: string | null): string {
  if (!iso) return '—'
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  if (d === 0) return 'today'
  if (d === 1) return '1d ago'
  return `${d}d ago`
}

// ─── Score bar ────────────────────────────────────────────────────────────────

function ScoreBar({ label, score, color }: { label: string; score: number | null; color: string }) {
  if (score === null) return null
  return (
    <div className="mb-2">
      <div className="flex justify-between text-xs mb-1">
        <span className="text-gray-500">{label}</span>
        <span className={`font-bold ${color}`}>{score}%</span>
      </div>
      <div className="w-full bg-gray-100 rounded-full h-1.5">
        <div
          className={`h-1.5 rounded-full transition-all ${color.replace('text-', 'bg-')}`}
          style={{ width: `${Math.min(score, 100)}%` }}
        />
      </div>
    </div>
  )
}

// ─── Result card ──────────────────────────────────────────────────────────────

function ResultCard({ result }: { result: MatchResult }) {
  const [expanded, setExpanded] = useState(false)
  const isReady = result.status === 'ready'

  async function downloadResume(e: React.MouseEvent) {
    e.stopPropagation()
    if (!result.matchedResume) return
    try { await downloadResumeAuto(result.matchedResume, result.company) }
    catch (err) { alert(`Download failed: ${err instanceof Error ? err.message : String(err)}`) }
  }

  async function downloadCover(e: React.MouseEvent) {
    e.stopPropagation()
    if (!result.coverLetter) return
    try { await downloadCoverLetterDocx(result.coverLetter, result.company) }
    catch (err) { alert(`Download failed: ${err instanceof Error ? err.message : String(err)}`) }
  }

  const lift = (result.matchScore ?? 0) - (result.baseScore ?? 0)

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4 mb-3 shadow-sm">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide truncate">
            {result.company}
          </p>
          <p className="text-sm font-medium text-slate-800 leading-snug mt-0.5 line-clamp-2">
            {result.title}
          </p>
          <p className="text-xs text-gray-400 mt-1">
            {[result.region, daysSince(result.postedAt ?? result.createdAt)].filter(Boolean).join(' · ')}
          </p>
        </div>
        {/* Status / score pill */}
        {result.status === 'processing' ? (
          <div className="flex items-center gap-1.5 text-xs text-amber-500 shrink-0 mt-1">
            <span className="w-1.5 h-1.5 bg-amber-400 rounded-full animate-pulse" />
            Running…
          </div>
        ) : isReady ? (
          <span className={`shrink-0 text-xs font-bold px-2 py-1 rounded ${scoreBadge(result.matchScore)}`}>
            {result.matchScore}%
          </span>
        ) : null}
      </div>

      {/* Score bars — ready state */}
      {isReady && (
        <div className="mb-3">
          <ScoreBar label="Your base resume"       score={result.baseScore}  color="text-gray-500" />
          <ScoreBar label="Ideal candidate ceiling" score={result.idealScore} color="text-indigo-600" />
          <ScoreBar label="Your matched resume"     score={result.matchScore} color={
            (result.matchScore ?? 0) >= 60 ? 'text-emerald-600' : 'text-amber-600'
          } />
          {lift > 0 && (
            <p className="text-xs text-emerald-600 mt-1 font-medium">
              +{lift}pp lift vs base resume
            </p>
          )}
          {(result.matchScore ?? 0) < 45 && (
            <p className="text-xs text-amber-500 mt-1">
              ⚠ Low match — this role may not align with your background
            </p>
          )}
        </div>
      )}

      {/* Download buttons */}
      {isReady && (
        <div className="flex gap-2 mb-3">
          <button
            onClick={downloadResume}
            disabled={!result.matchedResume}
            className="flex-1 flex items-center justify-center gap-1 text-xs px-2 py-1.5 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg hover:bg-indigo-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <Download size={11} /> Resume
          </button>
          <button
            onClick={downloadCover}
            disabled={!result.coverLetter}
            className="flex-1 flex items-center justify-center gap-1 text-xs px-2 py-1.5 bg-slate-50 text-slate-600 border border-gray-200 rounded-lg hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <Download size={11} /> Cover Letter
          </button>
        </div>
      )}

      {/* Ideal profile toggle */}
      {isReady && result.idealProfile && (
        <button
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-1 text-xs text-gray-400 hover:text-gray-600 transition-colors"
        >
          {expanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          {expanded ? 'Hide ideal profile' : 'View ideal candidate profile'}
        </button>
      )}
      {expanded && result.idealProfile && (
        <div className="mt-3 p-3 bg-indigo-50 rounded-lg border border-indigo-100">
          <p className="text-xs font-semibold text-indigo-600 mb-2 uppercase tracking-wide">
            Ideal Candidate (Stage 1 benchmark)
          </p>
          <pre className="text-xs text-gray-700 whitespace-pre-wrap font-sans leading-relaxed">
            {result.idealProfile}
          </pre>
        </div>
      )}
    </div>
  )
}

// ─── Job row (in the left job picker) ────────────────────────────────────────

function JobRow({
  job,
  existing,
  onRun,
  running,
}: {
  job: Job
  existing: MatchResult | undefined
  onRun: (jobId: string) => void
  running: boolean
}) {
  const hasResult = existing?.status === 'ready'
  const isRunning = running || existing?.status === 'processing'

  return (
    <div className="flex items-start gap-3 p-3 border border-gray-200 rounded-lg mb-2 bg-white hover:border-indigo-200 transition-colors">
      <div className="flex-1 min-w-0">
        <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide truncate">
          {job.company}
        </p>
        <p className="text-sm font-medium text-slate-700 leading-snug mt-0.5 line-clamp-2">
          {job.title}
        </p>
        <p className="text-xs text-gray-400 mt-1">
          {[job.region, daysSince(job.postedAt ?? job.createdAt)].filter(Boolean).join(' · ')}
          {existing?.matchScore != null && (
            <span className={`ml-2 font-medium ${scoreBadge(existing.matchScore).replace('bg-', 'text-').replace('-100', '-700')}`}>
              {existing.matchScore}% matched
            </span>
          )}
        </p>
      </div>
      <button
        onClick={() => onRun(job.id)}
        disabled={isRunning}
        className={`shrink-0 flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg border transition-colors font-medium ${
          isRunning
            ? 'border-amber-200 bg-amber-50 text-amber-500 cursor-not-allowed'
            : hasResult
              ? 'border-gray-200 bg-gray-50 text-gray-500 hover:bg-indigo-50 hover:border-indigo-200 hover:text-indigo-600'
              : 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
        }`}
      >
        {isRunning ? (
          <><span className="w-1.5 h-1.5 bg-amber-400 rounded-full animate-pulse" /> Running</>
        ) : (
          <><Zap size={11} /> {hasResult ? 'Re-run' : 'Run Match'}</>
        )}
      </button>
    </div>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function MatchMethod({ initialJobs }: { initialJobs: Job[] }) {
  const [jobs]                = useState<Job[]>(initialJobs)
  const [results, setResults] = useState<MatchResult[]>([])
  const [runningIds, setRunningIds] = useState<Set<string>>(new Set())
  const [filter, setFilter]   = useState<'all' | 'ready' | 'pending'>('all')

  // ── Load existing match results ───────────────────────────────────────────
  useEffect(() => {
    async function load() {
      try {
        const res = await fetch('/api/match')
        if (res.ok) setResults(await res.json())
      } catch { /* ignore */ }
    }
    void load()
  }, [])

  // ── Poll for updates every 6 s (catches processing → ready transitions) ──
  useEffect(() => {
    const iv = setInterval(async () => {
      try {
        const res = await fetch('/api/match')
        if (!res.ok) return
        const fresh = (await res.json()) as MatchResult[]
        setResults(fresh)
        // Clear running state for any that are now done
        setRunningIds((prev) => {
          const next = new Set(prev)
          for (const r of fresh) {
            if (r.status === 'ready' || r.status === 'failed') {
              next.delete(r.jobId)
            }
          }
          return next
        })
      } catch { /* ignore */ }
    }, 6_000)
    return () => clearInterval(iv)
  }, [])

  // ── SSE — instant update when match_ready fires ───────────────────────────
  useEffect(() => {
    const es = new EventSource('/api/events')
    es.addEventListener('match_ready', (e: MessageEvent<string>) => {
      try {
        const payload = JSON.parse(e.data) as { id: string }
        // Refetch all to get full data
        fetch('/api/match').then((r) => r.json()).then((data: MatchResult[]) => {
          setResults(data)
          const ready = data.find((r) => r.id === payload.id)
          if (ready) setRunningIds((prev) => { const n = new Set(prev); n.delete(ready.jobId); return n })
        }).catch(() => {})
      } catch { /* ignore */ }
    })
    return () => es.close()
  }, [])

  // ── Trigger a match run ──────────────────────────────────────────────────
  async function runMatch(jobId: string) {
    setRunningIds((prev) => new Set(prev).add(jobId))
    try {
      const res = await fetch('/api/match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId }),
      })
      if (!res.ok) {
        const { error } = await res.json() as { error: string }
        alert(`Failed: ${error}`)
        setRunningIds((prev) => { const n = new Set(prev); n.delete(jobId); return n })
        return
      }
      // Refresh results to show the new processing row
      const fresh = await fetch('/api/match').then((r) => r.json()) as MatchResult[]
      setResults(fresh)
    } catch {
      setRunningIds((prev) => { const n = new Set(prev); n.delete(jobId); return n })
    }
  }

  // ── Derive what to show ──────────────────────────────────────────────────
  const resultByJobId = new Map(results.map((r) => [r.jobId, r]))
  const readyResults  = results.filter((r) => r.status === 'ready')

  const filteredJobs = jobs.filter((j) => {
    if (filter === 'ready')   return resultByJobId.get(j.id)?.status === 'ready'
    if (filter === 'pending') return !resultByJobId.has(j.id)
    return true
  })

  return (
    <div className="flex h-full overflow-hidden">

      {/* ── Left panel: job picker ─────────────────────────────────────── */}
      <div className="w-96 shrink-0 border-r border-gray-200 flex flex-col bg-gray-50">
        {/* Header */}
        <div className="p-4 border-b border-gray-200 bg-white">
          <h2 className="text-sm font-semibold text-slate-800">Job Pool</h2>
          <p className="text-xs text-gray-400 mt-0.5">
            {jobs.length} jobs · {readyResults.length} matched
          </p>
          {/* Filter tabs */}
          <div className="flex gap-1 mt-3">
            {(['all', 'pending', 'ready'] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`text-xs px-2.5 py-1 rounded-md border transition-colors capitalize ${
                  filter === f
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-700 font-medium'
                    : 'border-gray-200 bg-white text-gray-500 hover:border-gray-300'
                }`}
              >
                {f === 'all' ? 'All' : f === 'pending' ? 'Not run' : 'Matched'}
              </button>
            ))}
          </div>
        </div>

        {/* Job list */}
        <div className="flex-1 overflow-y-auto p-3">
          {filteredJobs.length === 0 ? (
            <p className="text-xs text-gray-400 text-center mt-8">No jobs to show</p>
          ) : filteredJobs.map((job) => (
            <JobRow
              key={job.id}
              job={job}
              existing={resultByJobId.get(job.id)}
              onRun={runMatch}
              running={runningIds.has(job.id)}
            />
          ))}
        </div>
      </div>

      {/* ── Right panel: results ──────────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto p-6 bg-white">
        <div className="max-w-2xl mx-auto">
          <h2 className="text-base font-semibold text-slate-800 mb-1">Match Results</h2>
          <p className="text-xs text-gray-400 mb-5">
            Stage 1 builds the ideal candidate resume · Stage 2 maps your real experience onto it
          </p>

          {results.length === 0 ? (
            <div className="text-center py-16 text-gray-400">
              <Zap size={32} className="mx-auto mb-3 opacity-30" />
              <p className="text-sm">Pick a job on the left and click Run Match</p>
            </div>
          ) : (
            results.map((r) => <ResultCard key={r.id} result={r} />)
          )}
        </div>
      </div>
    </div>
  )
}
