'use client'

import { useState, useRef, useEffect } from 'react'
import { X, Zap, Send, ExternalLink, CheckCircle2, XCircle, Clock, Download, Lightbulb, AlertTriangle } from 'lucide-react'
import { SerializedJob, ResumeData, GapAnalysis, Extraction } from '@/lib/types'
import CopyButton from './CopyButton'
import { downloadCoverLetterDocx } from '@/lib/generateDocx'
import { downloadResumePDF } from '@/lib/generateResumePDF'

// ─── Types ────────────────────────────────────────────────────────────────────

type Phase = 'idle' | 'analyzing' | 'queued' | 'complete' | 'error'

interface OptimizeResult {
  matchScore: number
  foundKeywords: string[]
  missingKeywords: string[]
  prompt: string
  filename: string
}

interface CoworkResult {
  // New prompt → ResumeData object; old prompt → raw markdown string
  optimizedResume: ResumeData | string
  coverLetter: string
}

function resumeToText(data: ResumeData | string): string {
  // Old format: already plain text / markdown — return as-is
  if (typeof data === 'string') return data

  const unbold = (s: string) => s.replace(/\*\*/g, '')
  const lines: string[] = []
  lines.push(data.name ?? '')
  const c = data.contact ?? ({} as ResumeData['contact'])
  lines.push([c.location, c.phone, c.email, c.linkedin, c.portfolio].filter(Boolean).join(' · '))
  if (data.summary) lines.push('', data.summary)
  if (data.experience?.length) {
    lines.push('', 'EXPERIENCE')
    for (const exp of data.experience) {
      lines.push(`${exp.company}  |  ${exp.dates}`)
      lines.push(`${exp.role}  |  ${exp.location}`)
      ;(exp.bullets ?? []).forEach((b) => lines.push(`  • ${unbold(b)}`))
    }
  }
  if (data.education?.length) {
    lines.push('', 'EDUCATION')
    for (const edu of data.education) {
      lines.push(`${edu.institution}  |  ${edu.dates}`)
      lines.push(`${edu.degree}  |  ${edu.location}`)
      ;(edu.bullets ?? []).forEach((b) => lines.push(`  • ${unbold(b)}`))
    }
  }
  if (data.skills) {
    lines.push('', 'SKILLS')
    const sk = data.skills
    if (sk.product)        lines.push(`Product: ${sk.product}`)
    if (sk.tools)          lines.push(`Tools: ${sk.tools}`)
    if (sk.certifications) lines.push(`Certifications: ${sk.certifications}`)
    if (sk.languages)      lines.push(`Languages: ${sk.languages}`)
  }
  return lines.join('\n')
}

const POLL_INTERVAL_MS = 3_000
const POLL_TIMEOUT_MS  = 10 * 60 * 1000

// ─── Keyword chips (fallback for old jobs without gap analysis) ───────────────

function KeywordChips({ foundKeywords, missingKeywords }: {
  foundKeywords: string[]
  missingKeywords: string[]
}) {
  return (
    <div className="space-y-3">
      <p className="text-xs text-gray-400">Keywords vs. your base resume — used to guide the optimiser.</p>
      {missingKeywords.length > 0 && (
        <div>
          <div className="flex items-center gap-2 mb-2">
            <XCircle size={13} className="text-red-400" />
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Gaps ({missingKeywords.length})</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {missingKeywords.map((kw) => (
              <span key={kw} className="px-2 py-0.5 bg-red-50 text-red-600 text-xs rounded-full border border-red-200">{kw}</span>
            ))}
          </div>
        </div>
      )}
      {foundKeywords.length > 0 && (
        <div>
          <div className="flex items-center gap-2 mb-2">
            <CheckCircle2 size={13} className="text-emerald-500" />
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">In resume ({foundKeywords.length})</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {foundKeywords.slice(0, 15).map((kw) => (
              <span key={kw} className="px-2 py-0.5 bg-emerald-50 text-emerald-700 text-xs rounded-full border border-emerald-200">{kw}</span>
            ))}
            {foundKeywords.length > 15 && <span className="text-xs text-gray-400 px-1">+{foundKeywords.length - 15} more</span>}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Rich gap analysis panel (new jobs with LLM extraction) ──────────────────

const STATUS_STYLE: Record<string, string> = {
  strong:   'bg-emerald-50 text-emerald-700 border-emerald-200',
  weak:     'bg-amber-50  text-amber-700  border-amber-200',
  absent:   'bg-red-50    text-red-600    border-red-200',
  implicit: 'bg-indigo-50 text-indigo-700 border-indigo-200',
}

function GapAnalysisPanel({ gapAnalysis, extraction }: {
  gapAnalysis: string | null
  extraction:  string | null
}) {
  if (!gapAnalysis) return null
  let ga: GapAnalysis
  let ex: Extraction | null = null
  try {
    ga = JSON.parse(gapAnalysis) as GapAnalysis
    if (extraction) ex = JSON.parse(extraction) as Extraction
  } catch { return null }

  const { scores, must_have, nice_to_have, critical_gaps, easy_wins, tailoring_suggestions } = ga

  return (
    <div className="space-y-4">
      {/* Role context from extraction */}
      {ex && (
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded-full">{ex.domain}</span>
          <span className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded-full">{ex.seniority}</span>
          <span className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded-full">{ex.stage}</span>
        </div>
      )}

      {/* Must-have score */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Must-haves</p>
          <span className={`text-xs font-bold px-2 py-0.5 rounded ${
            scores.must_have_score >= scores.must_have_total * 0.7
              ? 'bg-emerald-100 text-emerald-700'
              : scores.must_have_score >= scores.must_have_total * 0.4
                ? 'bg-amber-100 text-amber-700'
                : 'bg-red-100 text-red-600'
          }`}>
            {scores.must_have_score} / {scores.must_have_total}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {must_have.map(({ term, status }) => (
            <span key={term} className={`px-2 py-0.5 text-xs rounded-full border ${STATUS_STYLE[status] ?? 'bg-gray-50 text-gray-500 border-gray-200'}`}>
              {term}
              <span className="ml-1 opacity-60">· {status}</span>
            </span>
          ))}
        </div>
      </div>

      {/* Nice-to-haves */}
      {nice_to_have.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">
            Nice-to-haves <span className="font-normal text-gray-400">({scores.nice_to_have_score}/{scores.nice_to_have_total})</span>
          </p>
          <div className="flex flex-wrap gap-1.5">
            {nice_to_have.map(({ term, status }) => (
              <span key={term} className={`px-2 py-0.5 text-xs rounded-full border ${STATUS_STYLE[status] ?? 'bg-gray-50 text-gray-500 border-gray-200'}`}>
                {term}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Easy wins */}
      {easy_wins.length > 0 && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg">
          <div className="flex items-center gap-1.5 mb-2">
            <Lightbulb size={13} className="text-emerald-600" />
            <p className="text-xs font-semibold text-emerald-700 uppercase tracking-wide">Easy wins — already in your experience</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {easy_wins.map((kw) => (
              <span key={kw} className="px-2 py-0.5 bg-white text-emerald-700 text-xs rounded-full border border-emerald-200">{kw}</span>
            ))}
          </div>
        </div>
      )}

      {/* Critical gaps */}
      {critical_gaps.length > 0 && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg">
          <div className="flex items-center gap-1.5 mb-2">
            <AlertTriangle size={13} className="text-red-500" />
            <p className="text-xs font-semibold text-red-600 uppercase tracking-wide">Critical gaps — genuinely missing</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {critical_gaps.map((kw) => (
              <span key={kw} className="px-2 py-0.5 bg-white text-red-600 text-xs rounded-full border border-red-200">{kw}</span>
            ))}
          </div>
        </div>
      )}

      {/* Tailoring suggestions */}
      {tailoring_suggestions.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Tailoring suggestions</p>
          <ul className="space-y-1.5">
            {tailoring_suggestions.map((s, i) => (
              <li key={i} className="text-xs text-gray-600 flex gap-2">
                <span className="text-indigo-400 shrink-0">→</span>
                <span>{s}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

// ─── Rewrites panel ───────────────────────────────────────────────────────────

const REWRITE_TYPE_STYLE: Record<string, string> = {
  easy_win:          'bg-emerald-50 text-emerald-700 border-emerald-200',
  keyword_surfacing: 'bg-indigo-50  text-indigo-700  border-indigo-200',
  gap_addressed:     'bg-amber-50   text-amber-700   border-amber-200',
}

function RewritesPanel({ job }: { job: SerializedJob }) {
  if (!job.rewrites && !job.unfillableGaps && !job.skillsSectionEdits) return null

  let rewrites: import('@/lib/types').BulletRewrite[] = []
  let unfillable: import('@/lib/types').UnfillableGap[] = []
  let skills: import('@/lib/types').SkillsEdit[] = []
  let flags: string[] = []

  try {
    if (job.rewrites)           rewrites   = JSON.parse(job.rewrites)
    if (job.unfillableGaps)     unfillable = JSON.parse(job.unfillableGaps)
    if (job.skillsSectionEdits) skills     = JSON.parse(job.skillsSectionEdits)
    if (job.coverLetterFlags)   flags      = JSON.parse(job.coverLetterFlags ?? '[]')
  } catch { return null }

  return (
    <div className="space-y-4">
      {/* Bullet rewrites */}
      {rewrites.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">
            Targeted rewrites ({rewrites.length})
          </p>
          <div className="space-y-3">
            {rewrites.map((r, i) => (
              <div key={i} className="rounded-lg border border-gray-200 overflow-hidden text-xs">
                <div className="flex items-center justify-between px-3 py-1.5 bg-gray-50 border-b border-gray-200">
                  <span className={`px-1.5 py-0.5 rounded text-xs border ${REWRITE_TYPE_STYLE[r.type] ?? 'bg-gray-100 text-gray-500 border-gray-200'}`}>
                    {r.type.replace(/_/g, ' ')}
                  </span>
                  <span className="text-gray-400">{r.reason}</span>
                </div>
                <div className="px-3 py-2 bg-red-50 text-red-700 line-through opacity-70">{r.original}</div>
                <div className="px-3 py-2 bg-emerald-50 text-emerald-800">{r.rewritten}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Skills edits */}
      {skills.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Skills section edits</p>
          <div className="space-y-1.5">
            {skills.map((s, i) => (
              <div key={i} className="text-xs flex items-center gap-2">
                <span className="px-2 py-0.5 bg-red-50 text-red-600 rounded line-through border border-red-200">{s.remove}</span>
                <span className="text-gray-400">→</span>
                <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 rounded border border-emerald-200">{s.add}</span>
                <span className="text-gray-400">({s.reason})</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Unfillable gaps */}
      {unfillable.length > 0 && (
        <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
          <div className="flex items-center gap-1.5 mb-2">
            <XCircle size={13} className="text-slate-400" />
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Cannot honestly address</p>
          </div>
          <div className="space-y-1.5">
            {unfillable.map((u, i) => (
              <div key={i} className="text-xs">
                <span className="font-medium text-slate-700">{u.term}</span>
                <span className="text-slate-500 ml-2">— {u.note}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Cover letter flags */}
      {flags.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Cover letter brief</p>
          <ul className="space-y-1.5">
            {flags.map((f, i) => (
              <li key={i} className="text-xs text-gray-600 flex gap-2">
                <span className="text-indigo-400 shrink-0">→</span>
                <span>{f}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

// ─── Score bar ────────────────────────────────────────────────────────────────

function ScoreBar({ score }: { score: number }) {
  const color = score >= 75 ? 'bg-emerald-500' : score >= 50 ? 'bg-amber-400' : 'bg-red-400'
  const text  = score >= 75 ? 'text-emerald-600' : score >= 50 ? 'text-amber-500' : 'text-red-500'
  return (
    <div>
      <div className="flex items-baseline gap-2 mb-1.5">
        <span className={`text-4xl font-bold ${text}`}>{score}%</span>
        <span className="text-sm text-gray-400">ATS match</span>
      </div>
      <div className="w-full bg-gray-100 rounded-full h-1.5">
        <div className={`h-1.5 rounded-full transition-all ${color}`} style={{ width: `${score}%` }} />
      </div>
    </div>
  )
}

// ─── Download button ──────────────────────────────────────────────────────────

function DownloadButton({
  onClick,
  label = 'Download',
}: {
  onClick: () => Promise<void> | void
  label?: string
}) {
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle')
  const [errMsg, setErrMsg] = useState('')

  async function handleClick() {
    setStatus('loading')
    setErrMsg('')
    try {
      await onClick()
      setStatus('idle')
    } catch (err) {
      console.error('[download]', err)
      const msg = err instanceof Error ? err.message : String(err)
      setErrMsg(msg)
      setStatus('error')
      setTimeout(() => setStatus('idle'), 5_000)
    }
  }

  return (
    <button
      onClick={handleClick}
      disabled={status === 'loading'}
      title={errMsg || undefined}
      className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium border rounded-lg transition-colors disabled:opacity-60 ${
        status === 'error'
          ? 'text-red-600 border-red-300 bg-red-50 hover:bg-red-100'
          : 'text-slate-600 border-gray-200 hover:bg-gray-50'
      }`}
    >
      {status === 'loading' ? (
        <div className="w-3 h-3 border border-slate-400 border-t-transparent rounded-full animate-spin" />
      ) : (
        <Download size={12} />
      )}
      {status === 'error' ? 'Failed — hover for details' : label}
    </button>
  )
}

// ─── Drawer ───────────────────────────────────────────────────────────────────

export default function JobDrawer({
  job,
  onClose,
  onStatusChange,
}: {
  job: SerializedJob
  onClose: () => void
  onStatusChange: (jobId: string, newStatus: string) => void
}) {
  const [phase,        setPhase]        = useState<Phase>('idle')
  const [result,       setResult]       = useState<OptimizeResult | null>(null)
  const [coworkResult, setCoworkResult] = useState<CoworkResult | null>(null)
  const [error,        setError]        = useState('')

  const pollRef     = useRef<NodeJS.Timeout | null>(null)
  const deadlineRef = useRef<number>(0)

  // Cleanup polling on unmount
  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current) }, [])

  // Pre-populate from DB when the job already has a stored resume (status = resume_ready).
  // Also fires when the SSE event causes the parent to pass updated job props mid-session,
  // allowing the drawer to transition to 'complete' without waiting for the polling loop.
  useEffect(() => {
    if (job.optimizedResume && job.coverLetter) {
      stopPolling()
      setError('')
      setResult((prev) => prev ?? {
        matchScore:      job.matchScore ?? 0,
        foundKeywords:   [],
        missingKeywords: [],
        prompt:          '(Previously generated — click Re-optimize to refresh the analysis.)',
        filename:        '',
      })
      setPhase('complete')

      // Detect format: new = JSON object with `name` key; old = raw markdown string
      let resume: ResumeData | string = job.optimizedResume
      try {
        const parsed = JSON.parse(job.optimizedResume)
        if (parsed && typeof parsed === 'object' && 'name' in parsed) {
          resume = parsed as ResumeData
        }
      } catch { /* not JSON → keep as markdown string */ }

      setCoworkResult({ optimizedResume: resume, coverLetter: job.coverLetter })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job.id, job.optimizedResume])

  function stopPolling() {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null }
  }

  function startPolling(filename: string) {
    deadlineRef.current = Date.now() + POLL_TIMEOUT_MS
    pollRef.current = setInterval(async () => {
      if (Date.now() > deadlineRef.current) {
        stopPolling()
        setError('Cowork took too long. Copy the prompt manually.')
        setPhase('error')
        return
      }
      try {
        const res  = await fetch(`/api/cowork?file=${encodeURIComponent(filename)}`)
        const data = await res.json() as {
          ready: boolean
          optimizedResume?: ResumeData
          coverLetter?: string
          error?: string
        }
        if (data.ready && data.optimizedResume && data.coverLetter) {
          stopPolling()
          setCoworkResult({ optimizedResume: data.optimizedResume, coverLetter: data.coverLetter })
          setPhase('complete')
        } else if (data.error) {
          stopPolling()
          setError(data.error)
          setPhase('error')
        }
      } catch { /* transient — keep polling */ }
    }, POLL_INTERVAL_MS)
  }

  async function optimize() {
    stopPolling()
    setPhase('analyzing')
    setResult(null)
    setCoworkResult(null)
    setError('')
    try {
      const res = await fetch('/api/optimize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: job.id }),
      })
      if (!res.ok) throw new Error((await res.json()).error ?? 'Optimize failed')
      const data = await res.json() as OptimizeResult
      setResult(data)
      setPhase('queued')
      startPolling(data.filename)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
      setPhase('error')
    }
  }

  async function markApplied() {
    await fetch(`/api/jobs/${job.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'applied' }),
    })
    onStatusChange(job.id, 'applied')
  }

  const isLoading  = phase === 'analyzing'
  const isQueued   = phase === 'queued'
  const isComplete = phase === 'complete'
  const hasResult  = result !== null

  return (
    <>
      <div className="fixed inset-0 bg-black/25 z-40" onClick={onClose} />

      <div className="fixed inset-y-0 right-0 w-[520px] bg-white shadow-2xl border-l border-gray-200 z-50 flex flex-col">

        {/* Header */}
        <div className="flex items-start justify-between px-6 py-5 border-b border-gray-100 shrink-0">
          <div className="flex-1 min-w-0 pr-4">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-0.5">{job.company}</p>
            <h2 className="text-lg font-semibold text-slate-900 leading-snug">{job.title}</h2>
            {job.region && <p className="text-sm text-gray-400 mt-0.5">{job.region}</p>}
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 mt-1 shrink-0">
            <X size={20} />
          </button>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-3 px-6 py-4 border-b border-gray-100 shrink-0">
          <button
            onClick={optimize}
            disabled={isLoading}
            className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
          >
            <Zap size={14} />
            {isLoading ? 'Analyzing…' : hasResult ? 'Re-optimize' : 'Optimize'}
          </button>

          {job.status !== 'applied' && (
            <button
              onClick={markApplied}
              className="flex items-center gap-2 px-4 py-2 bg-white border border-gray-200 text-slate-700 text-sm font-medium rounded-lg hover:bg-gray-50 transition-colors"
            >
              <Send size={14} />
              Mark Applied
            </button>
          )}

          {job.url && (
            <a href={job.url} target="_blank" rel="noopener noreferrer"
              className="ml-auto flex items-center gap-1 text-sm text-indigo-400 hover:text-indigo-600">
              <ExternalLink size={13} />
              Open JD
            </a>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">

          {phase === 'error' && (
            <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-sm text-red-600">
              {error}
            </div>
          )}

          {isLoading && (
            <div className="flex flex-col items-center justify-center py-16 gap-3 text-gray-400">
              <div className="w-7 h-7 border-2 border-indigo-200 border-t-indigo-600 rounded-full animate-spin" />
              <p className="text-sm">Analyzing keywords…</p>
            </div>
          )}

          {hasResult && !isLoading && (
            <>
              <ScoreBar score={job.matchScore ?? result!.matchScore} />

              {/* Cowork status */}
              {isQueued && (
                <div className="flex items-center gap-2 px-4 py-2.5 bg-indigo-50 border border-indigo-200 rounded-lg text-xs text-indigo-700">
                  <Clock size={13} className="shrink-0 animate-pulse" />
                  <span>Prompt queued — waiting for Cowork to respond…</span>
                </div>
              )}
              {isComplete && (
                <div className="flex items-center gap-2 px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-700">
                  <CheckCircle2 size={13} className="shrink-0" />
                  <span>Ready — download your resume and cover letter below.</span>
                </div>
              )}

              {/* Gap analysis — rich view if available, chips fallback otherwise */}
              {job.gapAnalysis
                ? <GapAnalysisPanel gapAnalysis={job.gapAnalysis} extraction={job.extraction} />
                : <KeywordChips
                    foundKeywords={result!.foundKeywords}
                    missingKeywords={result!.missingKeywords}
                  />
              }

              {/* Targeted rewrites — Stage 3 output */}
              {job.rewrites && (
                <>
                  <hr className="border-gray-100" />
                  <RewritesPanel job={job} />
                </>
              )}

              {/* Prompt */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Claude Prompt</p>
                  <CopyButton text={result!.prompt} />
                </div>
                <p className="text-xs text-gray-400 mb-2">
                  Queued to <code className="font-mono">pending/{result!.filename}</code>
                </p>
                <div className="bg-slate-50 border border-gray-200 rounded-lg p-4 text-xs text-gray-700 font-mono whitespace-pre-wrap max-h-48 overflow-y-auto leading-relaxed">
                  {result!.prompt}
                </div>
              </div>

              {/* Cowork output */}
              {isComplete && coworkResult && (
                <>
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Tailored Resume</p>
                      <div className="flex items-center gap-2">
                        <DownloadButton
                          label=".pdf"
                          onClick={() => downloadResumePDF(coworkResult.optimizedResume, job.company)}
                        />
                        <CopyButton text={resumeToText(coworkResult.optimizedResume)} />
                      </div>
                    </div>
                    <div className="bg-slate-50 border border-gray-200 rounded-lg p-4 text-xs text-gray-700 font-mono whitespace-pre-wrap max-h-52 overflow-y-auto leading-relaxed">
                      {resumeToText(coworkResult.optimizedResume)}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Cover Letter</p>
                      <div className="flex items-center gap-2">
                        <DownloadButton
                          label=".docx"
                          onClick={() => downloadCoverLetterDocx(coworkResult.coverLetter, job.company)}
                        />
                        <CopyButton text={coworkResult.coverLetter} />
                      </div>
                    </div>
                    <div className="bg-slate-50 border border-gray-200 rounded-lg p-4 text-sm text-gray-700 leading-relaxed whitespace-pre-wrap">
                      {coworkResult.coverLetter}
                    </div>
                  </div>
                </>
              )}
            </>
          )}

          {/* JD text */}
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Job Description</p>
            <p className="text-sm text-gray-600 leading-relaxed whitespace-pre-wrap">
              {job.jdText || 'No description available.'}
            </p>
          </div>
        </div>
      </div>
    </>
  )
}
