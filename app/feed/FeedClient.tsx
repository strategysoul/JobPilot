'use client'

import { useState } from 'react'
import { Zap, ExternalLink, ChevronDown, ChevronUp } from 'lucide-react'
import AddJobForm from './AddJobForm'
import SyncButton from './SyncButton'
import { FeedJob } from './page'

const MIN_SCORE_OPTIONS = [
  { label: 'Any score', value: 0 },
  { label: '50%+', value: 50 },
  { label: '75%+', value: 75 },
]

function isToday(iso: string): boolean {
  const d = new Date(iso)
  const n = new Date()
  return d.getDate() === n.getDate() && d.getMonth() === n.getMonth() && d.getFullYear() === n.getFullYear()
}

function formatRefreshed(iso: string | null): string {
  if (!iso) return 'Never'
  const d = new Date(iso)
  if (isToday(iso)) {
    return `Today at ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
  }
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

function formatPosted(iso: string | null): { date: string; relative: string } {
  if (!iso) return { date: '—', relative: '' }
  const d    = new Date(iso)
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000)
  const date = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  const relative = days === 0 ? 'today' : days === 1 ? '1d ago' : `${days}d ago`
  return { date, relative }
}

function scoreBadge(score: number | null): string {
  if (score === null) return 'bg-gray-100 text-gray-400'
  if (score >= 75) return 'bg-emerald-100 text-emerald-700'
  if (score >= 50) return 'bg-amber-100 text-amber-700'
  return 'bg-red-100 text-red-600'
}

type GapResult = { matchScore: number; missingKeywords: string[] }

export default function FeedClient({
  initialJobs,
  regions,
  lastRefreshed,
  addJob,
}: {
  initialJobs: FeedJob[]
  regions: string[]
  lastRefreshed: string | null
  addJob: (formData: FormData) => Promise<void>
}) {
  const [regionFilter, setRegionFilter] = useState('all')
  const [minScore, setMinScore] = useState(0)
  const [dateFilter, setDateFilter] = useState<'today' | 'all'>('today')
  const [sortBy, setSortBy] = useState<'score' | 'date'>('date')
  const [scoreOverrides, setScoreOverrides] = useState<Record<string, number>>({})
  const [gapResults, setGapResults] = useState<Record<string, GapResult>>({})
  const [optimizing, setOptimizing] = useState<Set<string>>(new Set())
  const [expandedId, setExpandedId] = useState<string | null>(null)

  // Merge server data with any Quick Optimize score updates
  const displayJobs = initialJobs.map((j) => ({
    ...j,
    matchScore: scoreOverrides[j.id] ?? j.matchScore,
  }))

  const filtered = displayJobs
    .filter((j) => dateFilter === 'all' || isToday(j.createdAt))
    .filter((j) => regionFilter === 'all' || j.region === regionFilter)
    .filter((j) => minScore === 0 || (j.matchScore !== null && j.matchScore >= minScore))
    .sort((a, b) => {
      if (sortBy === 'date') {
        const da = new Date(a.postedAt ?? a.createdAt).getTime()
        const db = new Date(b.postedAt ?? b.createdAt).getTime()
        return db - da // newest first
      }
      if (a.matchScore === null && b.matchScore === null) return 0
      if (a.matchScore === null) return 1
      if (b.matchScore === null) return -1
      return b.matchScore - a.matchScore
    })

  const todayCount = initialJobs.filter((j) => isToday(j.createdAt)).length

  async function quickOptimize(jobId: string) {
    setOptimizing((prev) => new Set([...Array.from(prev), jobId]))
    try {
      const res = await fetch('/api/optimize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId }),
      })
      if (!res.ok) return
      const { matchScore, missingKeywords } = await res.json()
      setScoreOverrides((prev) => ({ ...prev, [jobId]: matchScore }))
      setGapResults((prev) => ({ ...prev, [jobId]: { matchScore, missingKeywords } }))
      setExpandedId(jobId)
    } finally {
      setOptimizing((prev) => {
        const next = new Set(Array.from(prev))
        next.delete(jobId)
        return next
      })
    }
  }

  function toggleExpand(jobId: string) {
    setExpandedId((prev) => (prev === jobId ? null : jobId))
  }

  return (
    <div>
      {/* Page header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Job Feed</h1>
          <p className="text-xs text-gray-400 mt-0.5">
            Last refreshed: {formatRefreshed(lastRefreshed)}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <SyncButton />
          <AddJobForm addJob={addJob} />
        </div>
      </div>

      {/* Filter bar */}
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        {/* Region */}
        <select
          value={regionFilter}
          onChange={(e) => setRegionFilter(e.target.value)}
          className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <option value="all">All regions</option>
          {regions.map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>

        {/* Min score */}
        <select
          value={minScore}
          onChange={(e) => setMinScore(Number(e.target.value))}
          className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          {MIN_SCORE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>

        {/* Date toggle */}
        <div className="flex rounded-lg border border-gray-200 overflow-hidden text-sm">
          <button
            onClick={() => setDateFilter('today')}
            className={`px-3 py-1.5 transition-colors ${
              dateFilter === 'today'
                ? 'bg-indigo-600 text-white'
                : 'bg-white text-slate-600 hover:bg-gray-50'
            }`}
          >
            Today{todayCount > 0 && ` (${todayCount})`}
          </button>
          <button
            onClick={() => setDateFilter('all')}
            className={`px-3 py-1.5 transition-colors border-l border-gray-200 ${
              dateFilter === 'all'
                ? 'bg-indigo-600 text-white'
                : 'bg-white text-slate-600 hover:bg-gray-50'
            }`}
          >
            All time
          </button>
        </div>

        {/* Sort toggle */}
        <div className="flex rounded-lg border border-gray-200 overflow-hidden text-sm">
          <button
            onClick={() => setSortBy('date')}
            className={`px-3 py-1.5 transition-colors ${
              sortBy === 'date'
                ? 'bg-indigo-600 text-white'
                : 'bg-white text-slate-600 hover:bg-gray-50'
            }`}
          >
            Newest
          </button>
          <button
            onClick={() => setSortBy('score')}
            className={`px-3 py-1.5 transition-colors border-l border-gray-200 ${
              sortBy === 'score'
                ? 'bg-indigo-600 text-white'
                : 'bg-white text-slate-600 hover:bg-gray-50'
            }`}
          >
            Top score
          </button>
        </div>

        <span className="ml-auto text-xs text-gray-400">
          {filtered.length} of {initialJobs.length} jobs
        </span>
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <div className="bg-white rounded-xl border border-dashed border-gray-200 px-6 py-16 text-center text-sm text-gray-400">
          {dateFilter === 'today' && todayCount === 0
            ? 'No jobs discovered today. Click Sync Jobs to pull fresh listings.'
            : 'No jobs match the current filters.'}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-gray-400 uppercase tracking-wide border-b border-gray-100 bg-gray-50">
                <th className="px-5 py-3 font-medium">Company</th>
                <th className="px-5 py-3 font-medium">Role</th>
                <th className="px-5 py-3 font-medium">Score</th>
                <th className="px-5 py-3 font-medium">Region</th>
                <th className="px-5 py-3 font-medium">Posted</th>
                <th className="px-5 py-3 font-medium"></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((job) => {
                const isOptimizing = optimizing.has(job.id)
                const hasResult = !!gapResults[job.id]
                const isExpanded = expandedId === job.id

                return (
                  <>
                    <tr
                      key={job.id}
                      className="border-b border-gray-50 hover:bg-slate-50 transition-colors"
                    >
                      <td className="px-5 py-3 font-medium text-slate-800 whitespace-nowrap">
                        {job.url ? (
                          <a
                            href={job.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:text-indigo-600 flex items-center gap-1"
                          >
                            {job.company}
                            <ExternalLink size={11} className="text-gray-300" />
                          </a>
                        ) : (
                          job.company
                        )}
                      </td>

                      <td className="px-5 py-3 text-gray-700">{job.title}</td>

                      <td className="px-5 py-3">
                        <span className={`inline-flex px-2 py-0.5 rounded text-xs font-semibold ${scoreBadge(job.matchScore)}`}>
                          {job.matchScore !== null ? `${Math.round(job.matchScore)}%` : '—'}
                        </span>
                      </td>

                      <td className="px-5 py-3 text-gray-500 whitespace-nowrap">{job.region || '—'}</td>

                      <td className="px-5 py-3 whitespace-nowrap">
                        {(() => {
                          const { date, relative } = formatPosted(job.postedAt ?? job.createdAt)
                          return date === '—' ? (
                            <span className="text-gray-300">—</span>
                          ) : (
                            <div>
                              <div className="text-sm text-gray-700">{date}</div>
                              <div className="text-xs text-gray-400">{relative}</div>
                            </div>
                          )
                        })()}
                      </td>

                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2 justify-end">
                          <button
                            onClick={() => quickOptimize(job.id)}
                            disabled={isOptimizing}
                            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-indigo-600 border border-indigo-200 rounded-lg hover:bg-indigo-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                          >
                            <Zap size={11} />
                            {isOptimizing ? 'Scoring…' : 'Quick Optimize'}
                          </button>

                          {hasResult && (
                            <button
                              onClick={() => toggleExpand(job.id)}
                              className="text-gray-400 hover:text-gray-600 transition-colors"
                              title={isExpanded ? 'Collapse' : 'Expand results'}
                            >
                              {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>

                    {/* Expanded gap results */}
                    {isExpanded && gapResults[job.id] && (
                      <tr key={`${job.id}-gap`} className="border-b border-gray-100 bg-slate-50">
                        <td colSpan={6} className="px-5 py-4">
                          <div className="flex items-start gap-6">
                            <div className="flex-1">
                              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">
                                Missing keywords ({gapResults[job.id].missingKeywords.length})
                              </p>
                              {gapResults[job.id].missingKeywords.length === 0 ? (
                                <p className="text-xs text-gray-400">No significant gaps found.</p>
                              ) : (
                                <div className="flex flex-wrap gap-1.5">
                                  {gapResults[job.id].missingKeywords.map((kw) => (
                                    <span
                                      key={kw}
                                      className="px-2 py-0.5 bg-red-50 text-red-600 text-xs rounded-full border border-red-200"
                                    >
                                      {kw}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                            <a
                              href="/optimizer"
                              className="shrink-0 text-xs font-medium text-indigo-600 hover:text-indigo-800 whitespace-nowrap"
                            >
                              Full Optimize →
                            </a>
                          </div>
                        </td>
                      </tr>
                    )}
                  </>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
