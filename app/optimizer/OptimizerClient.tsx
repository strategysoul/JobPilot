'use client'

import { useState, useRef, useEffect } from 'react'
import { Zap, CheckCircle2, XCircle, Clock, Download } from 'lucide-react'
import CopyButton from '@/components/CopyButton'
import { downloadCoverLetterDocx } from '@/lib/generateDocx'
import { downloadResumePDF } from '@/lib/generateResumePDF'
import { ResumeData } from '@/lib/types'
import { JobSummary } from './page'

// ─── Types ────────────────────────────────────────────────────────────────────

type Tab    = 'gaps' | 'prompt' | 'resume' | 'cover'
type Phase  = 'idle' | 'analyzing' | 'queued' | 'complete' | 'error'

interface OptimizeResult {
  matchScore: number
  foundKeywords: string[]
  missingKeywords: string[]
  prompt: string
  filename: string
}

interface CoworkResult {
  optimizedResume: ResumeData | string   // string = old markdown format
  coverLetter: string
}

/** Render resume data as plain text for the preview panel and copy button. */
function resumeToText(data: ResumeData | string): string {
  if (typeof data === 'string') return data   // old markdown — return as-is
  const unbold = (s: string) => s.replace(/\*\*/g, '')
  const lines: string[] = []
  lines.push(data.name ?? '')
  const c = data.contact ?? ({} as ResumeData['contact'])
  lines.push([c.location, c.phone, c.email, c.linkedin, c.portfolio].filter(Boolean).join(' · '))
  if (data.summary) { lines.push('', 'SUMMARY', data.summary) }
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
  if (data.leadership?.length) {
    lines.push('', 'LEADERSHIP')
    ;(data.leadership ?? []).forEach((b) => lines.push(`  • ${unbold(b)}`))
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

const BASE_TABS: { id: Tab; label: string }[] = [
  { id: 'gaps',   label: 'Gap Analysis' },
  { id: 'prompt', label: 'Prompt' },
]
const COWORK_TABS: { id: Tab; label: string }[] = [
  { id: 'resume', label: 'Resume' },
  { id: 'cover',  label: 'Cover Letter' },
]

const POLL_INTERVAL_MS = 3_000
const POLL_TIMEOUT_MS  = 10 * 60 * 1000

// ─── Score bar ────────────────────────────────────────────────────────────────

function ScoreBar({ score }: { score: number }) {
  const textColor = score >= 75 ? 'text-emerald-600' : score >= 50 ? 'text-amber-500' : 'text-red-500'
  const barColor  = score >= 75 ? 'bg-emerald-500'   : score >= 50 ? 'bg-amber-400'   : 'bg-red-400'
  return (
    <div className="flex items-center gap-4">
      <span className={`text-3xl font-bold tabular-nums ${textColor}`}>{score}%</span>
      <div className="flex-1">
        <div className="flex justify-between text-xs text-gray-400 mb-1">
          <span>ATS match score</span>
          <span>{score >= 75 ? 'Strong' : score >= 50 ? 'Moderate' : 'Weak'}</span>
        </div>
        <div className="w-full bg-gray-100 rounded-full h-2">
          <div className={`h-2 rounded-full transition-all duration-500 ${barColor}`} style={{ width: `${score}%` }} />
        </div>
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
    setStatus('loading'); setErrMsg('')
    try {
      await onClick(); setStatus('idle')
    } catch (err) {
      console.error('[download]', err)
      setErrMsg(err instanceof Error ? err.message : String(err))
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
      {status === 'error' ? 'Failed' : label}
    </button>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function OptimizerClient({ jobs }: { jobs: JobSummary[] }) {
  const [selectedId,   setSelectedId]   = useState(jobs[0]?.id ?? '')
  const [tab,          setTab]          = useState<Tab>('gaps')
  const [phase,        setPhase]        = useState<Phase>('idle')
  const [result,       setResult]       = useState<OptimizeResult | null>(null)
  const [coworkResult, setCoworkResult] = useState<CoworkResult | null>(null)
  const [error,        setError]        = useState('')

  const pollRef     = useRef<NodeJS.Timeout | null>(null)
  const deadlineRef = useRef<number>(0)

  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current) }, [])

  const selectedJob = jobs.find((j) => j.id === selectedId) ?? null

  function stopPolling() {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null }
  }

  function startPolling(filename: string) {
    deadlineRef.current = Date.now() + POLL_TIMEOUT_MS
    pollRef.current = setInterval(async () => {
      if (Date.now() > deadlineRef.current) {
        stopPolling()
        setError('Cowork took too long. Copy the prompt manually from the Prompt tab.')
        setPhase('error')
        return
      }
      try {
        const res  = await fetch(`/api/cowork?file=${encodeURIComponent(filename)}`)
        const data = await res.json() as {
          ready: boolean
          optimizedResume?: ResumeData | string
          coverLetter?: string
          error?: string
        }
        if (data.ready && data.optimizedResume && data.coverLetter) {
          stopPolling()
          setCoworkResult({ optimizedResume: data.optimizedResume, coverLetter: data.coverLetter })
          setPhase('complete')
          setTab('resume')
        } else if (data.error) {
          stopPolling()
          setError(data.error)
          setPhase('error')
        }
      } catch { /* transient — keep polling */ }
    }, POLL_INTERVAL_MS)
  }

  function selectJob(id: string) {
    stopPolling()
    setSelectedId(id)
    setResult(null)
    setCoworkResult(null)
    setPhase('idle')
    setError('')
    setTab('gaps')
  }

  async function handleOptimize() {
    if (!selectedId) return
    stopPolling()
    setPhase('analyzing')
    setResult(null)
    setCoworkResult(null)
    setError('')

    try {
      const res = await fetch('/api/optimize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: selectedId }),
      })
      if (!res.ok) throw new Error((await res.json()).error ?? 'Optimize failed')
      const data = await res.json() as OptimizeResult
      setResult(data)
      setPhase('queued')
      setTab('gaps')
      startPolling(data.filename)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
      setPhase('error')
    }
  }

  const isLoading  = phase === 'analyzing'
  const isQueued   = phase === 'queued'
  const isComplete = phase === 'complete'
  const hasResult  = result !== null
  const company    = selectedJob?.company ?? ''

  const buttonLabel = isLoading ? 'Analyzing…' : hasResult ? 'Re-optimize' : 'Optimize'
  const visibleTabs = [...BASE_TABS, ...(isComplete ? COWORK_TABS : [])]

  if (jobs.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center">
        <p className="text-gray-400 text-sm mb-2">No jobs in your tracker yet.</p>
        <a href="/feed" className="text-indigo-600 text-sm hover:underline">Add a job in the Job Feed</a>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between mb-5 shrink-0">
        <h1 className="text-2xl font-semibold text-slate-900">ATS Optimizer</h1>
        <div className="flex items-center gap-3">
          <select
            value={selectedId}
            onChange={(e) => selectJob(e.target.value)}
            className="border border-gray-200 rounded-lg px-3 py-2 text-sm text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 max-w-[280px]"
          >
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>{j.company} — {j.title}</option>
            ))}
          </select>
          <button
            onClick={handleOptimize}
            disabled={isLoading || !selectedId}
            className="flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            <Zap size={14} />
            {buttonLabel}
          </button>
        </div>
      </div>

      {/* Two-panel layout */}
      <div className="flex gap-5 flex-1 min-h-0">

        {/* Left — JD */}
        <div className="flex flex-col w-[42%] shrink-0 bg-white rounded-xl border border-gray-200 overflow-hidden">
          {selectedJob ? (
            <>
              <div className="px-6 py-4 border-b border-gray-100 shrink-0">
                <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-0.5">{selectedJob.company}</p>
                <h2 className="text-base font-semibold text-slate-800">{selectedJob.title}</h2>
                {selectedJob.region && <p className="text-xs text-gray-400 mt-0.5">{selectedJob.region}</p>}
              </div>
              <div className="flex-1 overflow-y-auto px-6 py-5">
                <p className="text-sm text-gray-600 leading-relaxed whitespace-pre-wrap">
                  {selectedJob.jdText || 'No description saved for this job.'}
                </p>
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-sm text-gray-300">Select a job above</div>
          )}
        </div>

        {/* Right — Results */}
        <div className="flex flex-col flex-1 bg-white rounded-xl border border-gray-200 overflow-hidden">

          {phase === 'error' && (
            <div className="mx-6 mt-4 bg-red-50 border border-red-200 rounded-lg px-4 py-3 text-sm text-red-600 shrink-0">
              {error}
            </div>
          )}

          {isLoading && (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-gray-400">
              <div className="w-8 h-8 border-2 border-indigo-200 border-t-indigo-600 rounded-full animate-spin" />
              <p className="text-sm">Analyzing keywords…</p>
            </div>
          )}

          {phase === 'idle' && (
            <div className="flex-1 flex flex-col items-center justify-center text-center px-8">
              <div className="w-12 h-12 bg-indigo-50 rounded-full flex items-center justify-center mb-3">
                <Zap size={20} className="text-indigo-400" />
              </div>
              <p className="text-sm font-medium text-slate-600 mb-1">Ready to optimize</p>
              <p className="text-xs text-gray-400">Select a job and click Optimize to score your resume and queue a Claude prompt.</p>
            </div>
          )}

          {hasResult && !isLoading && (
            <>
              {/* Score bar */}
              <div className="px-6 py-4 border-b border-gray-100 shrink-0">
                <ScoreBar score={result!.matchScore} />
              </div>

              {/* Cowork status */}
              {isQueued && (
                <div className="mx-6 mt-3 flex items-center gap-2 px-4 py-2.5 bg-indigo-50 border border-indigo-200 rounded-lg text-xs text-indigo-700 shrink-0">
                  <Clock size={13} className="shrink-0 animate-pulse" />
                  <span>Prompt queued — waiting for Cowork to process it and write to <code className="font-mono">done/</code></span>
                </div>
              )}

              {/* Tab bar */}
              <div className="flex border-b border-gray-100 px-2 shrink-0">
                {visibleTabs.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setTab(t.id)}
                    className={`px-5 py-3 text-sm font-medium border-b-2 -mb-px transition-colors ${
                      tab === t.id
                        ? 'border-indigo-600 text-indigo-600'
                        : 'border-transparent text-gray-500 hover:text-gray-700'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* Tab content */}
              <div className="flex-1 overflow-y-auto">

                {tab === 'gaps' && (
                  <div className="px-6 py-5 space-y-6">
                    <div className="flex items-center gap-3 text-sm text-gray-500">
                      <span><span className="font-semibold text-slate-800">{result!.foundKeywords.length}</span> found</span>
                      <span className="text-gray-300">·</span>
                      <span><span className="font-semibold text-slate-800">{result!.missingKeywords.length}</span> missing</span>
                      <span className="text-gray-300">·</span>
                      <span><span className="font-semibold text-slate-800">{result!.foundKeywords.length + result!.missingKeywords.length}</span> total</span>
                    </div>
                    <div>
                      <div className="flex items-center gap-2 mb-3">
                        <CheckCircle2 size={14} className="text-emerald-500" />
                        <span className="text-xs font-semibold text-gray-600 uppercase tracking-wide">Found in resume ({result!.foundKeywords.length})</span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {result!.foundKeywords.map((kw) => (
                          <span key={kw} className="px-2.5 py-1 bg-emerald-50 text-emerald-700 text-xs rounded-full border border-emerald-200">{kw}</span>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="flex items-center gap-2 mb-3">
                        <XCircle size={14} className="text-red-400" />
                        <span className="text-xs font-semibold text-gray-600 uppercase tracking-wide">Missing from resume ({result!.missingKeywords.length})</span>
                      </div>
                      {result!.missingKeywords.length === 0 ? (
                        <p className="text-sm text-gray-400">No significant gaps found.</p>
                      ) : (
                        <>
                          <div className="flex flex-wrap gap-2">
                            {result!.missingKeywords.map((kw) => (
                              <span key={kw} className="px-2.5 py-1 bg-red-50 text-red-600 text-xs rounded-full border border-red-200">{kw}</span>
                            ))}
                          </div>
                          <p className="text-xs text-gray-400 mt-3">
                            These terms appear in the JD but not in your resume. The prompt instructs Claude to address any with genuine overlap.
                          </p>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {tab === 'prompt' && (
                  <div className="px-6 py-5">
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Claude Prompt</p>
                      <CopyButton text={result!.prompt} />
                    </div>
                    <p className="text-xs text-gray-400 mb-3">
                      Written to <code className="font-mono">pending/{result!.filename}</code> — or copy and paste manually.
                    </p>
                    <div className="bg-slate-50 border border-gray-200 rounded-lg p-5 text-xs text-gray-700 font-mono whitespace-pre-wrap leading-relaxed">
                      {result!.prompt}
                    </div>
                  </div>
                )}

                {tab === 'resume' && coworkResult && (
                  <div className="px-6 py-5">
                    <div className="flex items-center justify-between mb-3">
                      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Tailored Resume</p>
                      <div className="flex items-center gap-2">
                        <DownloadButton
                          label=".pdf"
                          onClick={() => downloadResumePDF(coworkResult.optimizedResume, company)}
                        />
                        <CopyButton text={resumeToText(coworkResult.optimizedResume)} />
                      </div>
                    </div>
                    <div className="bg-slate-50 border border-gray-200 rounded-lg p-5 text-xs text-gray-700 font-mono whitespace-pre-wrap leading-relaxed">
                      {resumeToText(coworkResult.optimizedResume)}
                    </div>
                  </div>
                )}

                {tab === 'cover' && coworkResult && (
                  <div className="px-6 py-5">
                    <div className="flex items-center justify-between mb-3">
                      <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Cover Letter</p>
                      <div className="flex items-center gap-2">
                        <DownloadButton
                          label=".docx"
                          onClick={() => downloadCoverLetterDocx(coworkResult.coverLetter, company)}
                        />
                        <CopyButton text={coworkResult.coverLetter} />
                      </div>
                    </div>
                    <div className="bg-slate-50 border border-gray-200 rounded-lg p-5 text-sm text-gray-700 leading-relaxed whitespace-pre-wrap">
                      {coworkResult.coverLetter}
                    </div>
                  </div>
                )}

              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
