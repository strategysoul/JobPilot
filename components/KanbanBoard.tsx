'use client'

import { useState, useEffect, useCallback } from 'react'
import { DragDropContext, Droppable, Draggable, DropResult } from '@hello-pangea/dnd'
import { useRouter } from 'next/navigation'
import { RefreshCw, Download } from 'lucide-react'
import { SerializedJob } from '@/lib/types'
import { downloadResumeAuto, downloadCoverLetterDocx } from '@/lib/generateDocx'
import JobDrawer from './JobDrawer'

// ─── Column definitions ───────────────────────────────────────────────────────

const COLUMNS = [
  { id: 'cancelled',    label: 'Cancelled',              statuses: ['cancelled'] },
  { id: 'discovered',   label: 'Discovered',             statuses: ['discovered', 'saved'] },
  { id: 'processing',   label: 'Resume to be Processed', statuses: ['processing'] },
  { id: 'resume_ready', label: 'Resume Ready',           statuses: ['resume_ready'] },
  { id: 'applied',      label: 'Applied',                statuses: ['applied'] },
  { id: 'interview',    label: 'Interview',              statuses: ['interview'] },
  { id: 'offer',        label: 'Offer',                  statuses: ['offer'] },
  { id: 'rejected',     label: 'Rejected',               statuses: ['rejected'] },
]

// ─── Types ────────────────────────────────────────────────────────────────────

type ColMap = Record<string, SerializedJob[]>

// ─── Helpers ──────────────────────────────────────────────────────────────────

function toColMap(jobs: SerializedJob[]): ColMap {
  const map: ColMap = {}
  COLUMNS.forEach((c) => { map[c.id] = [] })
  for (const job of jobs) {
    const col = COLUMNS.find((c) => c.statuses.includes(job.status))
    const key = col ? col.id : 'discovered'
    map[key].push(job)
  }
  return map
}

function moveCard(prev: ColMap, jobId: string, toCol: string): ColMap {
  const next: ColMap = {}
  COLUMNS.forEach((c) => { next[c.id] = [...prev[c.id]] })

  let job: SerializedJob | undefined
  for (const col of Object.keys(next)) {
    const idx = next[col].findIndex((j) => j.id === jobId)
    if (idx !== -1) {
      job = { ...next[col][idx], status: toCol }
      next[col].splice(idx, 1)
      break
    }
  }
  if (job) next[toCol].unshift(job)
  return next
}

function scoreBadge(score: number | null) {
  if (score === null) return 'bg-gray-100 text-gray-400'
  if (score >= 75) return 'bg-emerald-100 text-emerald-700'
  if (score >= 50) return 'bg-amber-100 text-amber-700'
  return 'bg-red-100 text-red-600'
}

function daysSince(iso: string | null): string {
  if (!iso) return '—'
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  if (d === 0) return 'today'
  if (d === 1) return '1d ago'
  return `${d}d ago`
}

// ─── Download helpers (Resume Ready cards) ────────────────────────────────────

async function handleDownloadResume(e: React.MouseEvent, job: SerializedJob) {
  e.stopPropagation()
  if (!job.optimizedResume) return
  try {
    await downloadResumeAuto(job.optimizedResume, job.company)
  } catch (err) {
    console.error('[download] resume failed:', err)
    alert(`Resume download failed: ${err instanceof Error ? err.message : String(err)}`)
  }
}

async function handleDownloadCover(e: React.MouseEvent, job: SerializedJob) {
  e.stopPropagation()
  if (!job.coverLetter) return
  try {
    await downloadCoverLetterDocx(job.coverLetter, job.company)
  } catch (err) {
    console.error('[download] cover letter failed:', err)
    alert(`Cover letter download failed: ${err instanceof Error ? err.message : String(err)}`)
  }
}

// ─── Card component ───────────────────────────────────────────────────────────

function JobCard({
  job,
  isProcessing,
  isResumeReady,
  isCancelled,
  onOpen,
  dragProvided,
  isDragging,
}: {
  job: SerializedJob
  isProcessing: boolean
  isResumeReady: boolean
  isCancelled: boolean
  onOpen: (job: SerializedJob) => void
  dragProvided: Parameters<Parameters<typeof Draggable>[0]['children']>[0]
  isDragging: boolean
}) {
  return (
    <div
      ref={dragProvided.innerRef}
      {...dragProvided.draggableProps}
      {...dragProvided.dragHandleProps}
      onClick={() => onOpen(job)}
      className={`bg-white rounded-lg p-3 mb-2 border cursor-pointer select-none transition-all ${
        isDragging
          ? 'shadow-lg border-indigo-200 rotate-1 scale-[1.02]'
          : isCancelled
            ? 'border-gray-200 opacity-50 hover:opacity-75 hover:shadow-sm'
            : isProcessing
              ? 'border-amber-200 hover:border-amber-300 hover:shadow-sm'
              : isResumeReady
                ? 'border-emerald-200 hover:border-emerald-300 hover:shadow-sm'
                : 'border-gray-200 hover:border-gray-300 hover:shadow-sm'
      }`}
    >
      {/* Company + score */}
      <div className="flex items-start justify-between gap-2 mb-1">
        <span className="text-xs font-semibold text-gray-400 uppercase tracking-wide truncate leading-tight">
          {job.company}
        </span>
        {/* Must-have score badge (new LLM extraction) takes priority */}
        {isResumeReady && job.mustHaveScore != null && job.mustHaveTotal != null ? (
          <span className={`shrink-0 text-xs font-bold px-1.5 py-0.5 rounded ${
            job.mustHaveScore >= job.mustHaveTotal * 0.7
              ? 'bg-emerald-100 text-emerald-700'
              : job.mustHaveScore >= job.mustHaveTotal * 0.4
                ? 'bg-amber-100 text-amber-700'
                : 'bg-red-100 text-red-600'
          }`}>
            {job.mustHaveScore}/{job.mustHaveTotal}
          </span>
        ) : isResumeReady && job.preOptimizeScore != null && job.matchScore != null
            && Math.round(job.preOptimizeScore) !== Math.round(job.matchScore) ? (
          <div className="flex items-center gap-1 shrink-0">
            <span className="text-xs text-gray-400">{Math.round(job.preOptimizeScore)}%</span>
            <span className="text-xs text-gray-300">→</span>
            <span className={`text-xs font-bold px-1.5 py-0.5 rounded ${scoreBadge(job.matchScore)}`}>
              {Math.round(job.matchScore)}%
            </span>
          </div>
        ) : (
          <span className={`shrink-0 text-xs font-bold px-1.5 py-0.5 rounded ${scoreBadge(job.matchScore)}`}>
            {job.matchScore !== null ? `${Math.round(job.matchScore)}%` : '—'}
          </span>
        )}
      </div>

      {/* Role title */}
      <p className="text-sm font-medium text-slate-800 leading-snug mb-2 line-clamp-2">
        {job.title}
      </p>

      {/* Meta */}
      <p className="text-xs text-gray-400 mb-2">
        {[job.region, daysSince(job.postedAt ?? job.createdAt)].filter(Boolean).join(' · ')}
      </p>

      {/* Pulsing indicator — shown while Cowork is processing */}
      {isProcessing && (
        <div className="flex items-center gap-1.5 text-xs text-amber-500 mt-1">
          <span className="w-1.5 h-1.5 bg-amber-400 rounded-full animate-pulse shrink-0" />
          Waiting for Cowork…
        </div>
      )}

      {/* Resume Ready status banner */}
      {isResumeReady && (() => {
        const reason = job.optimizeStopReason
        const score  = job.matchScore ?? 0
        if (reason === 'target_met') return (
          <p className="text-xs text-emerald-600 mt-1 font-medium">✓ Target score met — ready to apply</p>
        )
        if (reason === 'max_passes' && score < 45) return (
          <p className="text-xs text-amber-500 mt-1">⚠ Low match after {job.optimizeIterations} passes — review before applying or drag back to re-process</p>
        )
        if (reason === 'plateaued' && score < 45) return (
          <p className="text-xs text-amber-500 mt-1">⚠ Score plateaued at {Math.round(score)}% — drag back to re-process</p>
        )
        return null
      })()}

      {/* Download buttons — appear once Cowork delivers the resume */}
      {isResumeReady && (
        <div className="flex gap-1.5 mt-1">
          <button
            onClick={(e) => handleDownloadResume(e, job)}
            disabled={!job.optimizedResume}
            title={job.optimizedResume ? 'Download tailored resume (.pdf)' : 'Resume not yet ready'}
            className="flex-1 flex items-center justify-center gap-1 text-xs px-2 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded hover:bg-emerald-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <Download size={10} />
            Resume
          </button>
          <button
            onClick={(e) => handleDownloadCover(e, job)}
            disabled={!job.coverLetter}
            title={job.coverLetter ? 'Download cover letter (.docx)' : 'Cover letter not yet ready'}
            className="flex-1 flex items-center justify-center gap-1 text-xs px-2 py-1 bg-slate-50 text-slate-600 border border-gray-200 rounded hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <Download size={10} />
            Cover
          </button>
        </div>
      )}
    </div>
  )
}

// ─── Board ────────────────────────────────────────────────────────────────────

export default function KanbanBoard({ initialJobs }: { initialJobs: SerializedJob[] }) {
  const [cols, setCols] = useState<ColMap>(() => toColMap(initialJobs))
  const [drawerJob, setDrawerJob] = useState<SerializedJob | null>(null)
  const [syncing, setSyncing]     = useState(false)
  const [syncMsg, setSyncMsg]     = useState('')
  const router = useRouter()

  // ── Polling fallback (10 s) — catches any SSE events that were missed ────────
  // Runs independently of SSE so a missed push is recovered within one interval.
  useEffect(() => {
    async function pollResumeReady() {
      try {
        const res  = await fetch('/api/jobs?status=resume_ready')
        if (!res.ok) return
        const jobs = (await res.json()) as SerializedJob[]

        setCols((prev) => {
          const currentIds = new Set(prev['resume_ready'].map((j) => j.id))
          const incoming   = jobs.filter((j) => !currentIds.has(j.id))

          // Check if any existing resume_ready card has a stale matchScore
          const needsScoreUpdate = jobs.some((j) => {
            const existing = prev['resume_ready'].find((e) => e.id === j.id)
            return existing && existing.matchScore !== j.matchScore
          })

          if (incoming.length === 0 && !needsScoreUpdate) return prev   // nothing changed

          const next: ColMap = {}
          COLUMNS.forEach((c) => { next[c.id] = [...prev[c.id]] })

          // Refresh matchScore (and all other fields) for cards already in Resume Ready
          next['resume_ready'] = next['resume_ready'].map((existing) => {
            const fresh = jobs.find((j) => j.id === existing.id)
            return fresh ?? existing
          })

          // Add brand-new resume_ready jobs
          for (const job of incoming) {
            for (const col of Object.keys(next)) {
              if (col !== 'resume_ready') next[col] = next[col].filter((j) => j.id !== job.id)
            }
            next['resume_ready'] = [job, ...next['resume_ready']]
          }
          return next
        })

        // Also refresh the open drawer if it was waiting for one of these jobs
        setDrawerJob((prev) => {
          if (!prev) return prev
          const updated = jobs.find((j) => j.id === prev.id)
          return updated ?? prev
        })
      } catch { /* network hiccup — wait for next tick */ }
    }

    // Run immediately on mount to catch anything already in resume_ready
    void pollResumeReady()
    const interval = setInterval(pollResumeReady, 10_000)
    return () => clearInterval(interval)
  }, [])

  // ── SSE subscription ────────────────────────────────────────────────────────
  useEffect(() => {
    const es = new EventSource('/api/events')

    es.addEventListener('job_ready', (e: MessageEvent<string>) => {
      try {
        const job = JSON.parse(e.data) as SerializedJob

        // Move the card to Resume Ready in the board
        setCols((prev) => {
          const next: ColMap = {}
          COLUMNS.forEach((c) => { next[c.id] = [...prev[c.id]] })
          for (const col of Object.keys(next)) {
            next[col] = next[col].filter((j) => j.id !== job.id)
          }
          next['resume_ready'] = [job, ...next['resume_ready']]
          return next
        })

        // If the drawer is open for this exact job, refresh it with the new data
        // so the resume / cover letter appear immediately without a re-optimize.
        setDrawerJob((prev) => (prev?.id === job.id ? job : prev))
      } catch { /* malformed event — ignore */ }
    })

    return () => es.close()
  }, [])

  // ── Drag & drop ─────────────────────────────────────────────────────────────
  async function handleDragEnd(result: DropResult) {
    const { source, destination, draggableId } = result
    if (!destination || source.droppableId === destination.droppableId) return

    const toCol = destination.droppableId

    // Snapshot board state so we can roll back if the PATCH fails
    const snapshot = cols

    // Snapshot the current matchScore before state changes — used to record
    // the pre-optimization score when dragging into the processing column.
    let preScore: number | null = null
    for (const colJobs of Object.values(cols)) {
      const found = colJobs.find((j) => j.id === draggableId)
      if (found) { preScore = found.matchScore; break }
    }

    // Optimistic update
    setCols((prev) => moveCard(prev, draggableId, toCol))

    // Persist new status (and pre-optimization score when relevant)
    const patchRes = await fetch(`/api/jobs/${draggableId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: toCol,
        ...(toCol === 'processing' && preScore !== null ? { preOptimizeScore: preScore } : {}),
      }),
    })

    if (!patchRes.ok) {
      setCols(snapshot)
      setSyncMsg('Status update failed — card reverted')
      setTimeout(() => setSyncMsg(''), 4_000)
      return
    }

    // Auto-trigger optimizer when dropping into Resume to be Processed
    if (toCol === 'processing') {
      setSyncMsg('⚡ Queuing Cowork prompt…')
      try {
        const res  = await fetch('/api/optimize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jobId: draggableId }),
        })
        const data = await res.json() as { filename?: string; error?: string }
        if (res.ok) {
          setSyncMsg(`⚡ Cowork prompt ready → ${data.filename ?? 'done'}`)
        } else {
          setSyncMsg(`Optimize failed: ${data.error ?? 'Unknown'}`)
        }
      } catch {
        setSyncMsg('Optimize failed — network error')
      }
      setTimeout(() => setSyncMsg(''), 8_000)
    }
  }

  // ── Feed refresh ─────────────────────────────────────────────────────────────
  async function refreshFeed() {
    setSyncing(true)
    setSyncMsg('')
    try {
      const res  = await fetch('/api/feed', { method: 'POST' })
      const data = await res.json()
      setSyncMsg(res.ok ? `${data.newJobs} new` : (data.error ?? 'Failed'))
      if (res.ok && data.newJobs > 0) router.refresh()
    } catch {
      setSyncMsg('Error')
    }
    setSyncing(false)
  }

  // ── Drawer status change ──────────────────────────────────────────────────────
  const handleStatusChange = useCallback((jobId: string, newStatus: string) => {
    const toCol = COLUMNS.find((c) => c.statuses.includes(newStatus))?.id ?? newStatus
    setCols((prev) => moveCard(prev, jobId, toCol))
    setDrawerJob(null)
  }, [])

  return (
    <div className="flex flex-col h-full">
      {/* Page header */}
      <div className="flex items-center justify-between mb-6 shrink-0">
        <h1 className="text-2xl font-semibold text-slate-900">Dashboard</h1>
        <div className="flex items-center gap-3">
          {syncMsg && <span className="text-sm text-gray-400">{syncMsg}</span>}
          <button
            onClick={refreshFeed}
            disabled={syncing}
            className="flex items-center gap-2 px-4 py-2 bg-white border border-gray-200 text-sm text-slate-600 rounded-lg hover:bg-gray-50 disabled:opacity-50 transition-colors"
          >
            <RefreshCw size={14} className={syncing ? 'animate-spin' : ''} />
            {syncing ? 'Refreshing...' : 'Refresh Feed'}
          </button>
        </div>
      </div>

      {/* Board */}
      <DragDropContext onDragEnd={handleDragEnd}>
        <div className="flex gap-3 flex-1 overflow-x-auto pb-4">
          {COLUMNS.map((col) => {
            const jobs          = cols[col.id]
            const isProcessing  = col.id === 'processing'
            const isResumeReady = col.id === 'resume_ready'
            const isCancelled   = col.id === 'cancelled'

            return (
              <div key={col.id} className="flex flex-col min-w-[220px] flex-1">
                {/* Column header */}
                <div className="flex items-center justify-between mb-2 px-1">
                  <div className="flex items-center gap-1.5">
                    <span className={`text-sm font-semibold ${isCancelled ? 'text-gray-400' : 'text-slate-700'}`}>
                      {col.label}
                    </span>
                    {isProcessing && (
                      <span className="text-xs text-amber-500 font-medium">⚡</span>
                    )}
                    {isResumeReady && (
                      <span className="text-xs text-emerald-500 font-medium">✦</span>
                    )}
                    {isCancelled && (
                      <span className="text-xs text-gray-400 font-medium">✕</span>
                    )}
                  </div>
                  <span className="text-xs text-gray-400 bg-gray-100 rounded-full px-2 py-0.5 font-medium">
                    {jobs.length}
                  </span>
                </div>

                <Droppable droppableId={col.id}>
                  {(provided, snapshot) => (
                    <div
                      ref={provided.innerRef}
                      {...provided.droppableProps}
                      className={`flex-1 rounded-xl p-2 min-h-[120px] transition-colors ${
                        snapshot.isDraggingOver
                          ? isCancelled
                            ? 'bg-gray-200 ring-2 ring-inset ring-gray-300'
                            : isProcessing
                              ? 'bg-amber-100 ring-2 ring-inset ring-amber-300'
                              : isResumeReady
                                ? 'bg-emerald-100 ring-2 ring-inset ring-emerald-300'
                                : 'bg-indigo-50 ring-2 ring-inset ring-indigo-200'
                          : isCancelled
                            ? 'bg-gray-100/70'
                            : isProcessing
                              ? 'bg-amber-50/70'
                              : isResumeReady
                                ? 'bg-emerald-50/60'
                                : 'bg-slate-100'
                      }`}
                    >
                      {jobs.map((job, index) => (
                        <Draggable key={job.id} draggableId={job.id} index={index}>
                          {(provided, snapshot) => (
                            <JobCard
                              job={job}
                              isProcessing={isProcessing}
                              isResumeReady={isResumeReady}
                              isCancelled={isCancelled}
                              onOpen={setDrawerJob}
                              dragProvided={provided}
                              isDragging={snapshot.isDragging}
                            />
                          )}
                        </Draggable>
                      ))}

                      {provided.placeholder}

                      {jobs.length === 0 && !snapshot.isDraggingOver && (
                        <p className="text-xs text-gray-300 text-center pt-6">
                          {isProcessing ? 'Drop here to optimize' : 'Empty'}
                        </p>
                      )}
                    </div>
                  )}
                </Droppable>
              </div>
            )
          })}
        </div>
      </DragDropContext>

      {/* Side drawer */}
      {drawerJob && (
        <JobDrawer
          job={drawerJob}
          onClose={() => setDrawerJob(null)}
          onStatusChange={handleStatusChange}
        />
      )}
    </div>
  )
}
