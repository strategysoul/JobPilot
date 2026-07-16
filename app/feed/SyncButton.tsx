'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { RefreshCw } from 'lucide-react'

type State = 'idle' | 'loading' | 'done' | 'error'

export default function SyncButton() {
  const [state, setState] = useState<State>('idle')
  const [msg, setMsg] = useState('')
  const router = useRouter()

  async function sync() {
    setState('loading')
    setMsg('')
    try {
      const res = await fetch('/api/feed', { method: 'POST' })
      const data = await res.json()
      if (!res.ok) {
        setMsg(data.error ?? 'Sync failed')
        setState('error')
        console.error('[SyncButton]', data)
      } else {
        setMsg(`${data.newJobs} new`)
        setState('done')
        if (data.newJobs > 0) router.refresh()
      }
    } catch {
      setMsg('Network error')
      setState('error')
    }
  }

  return (
    <div className="flex items-center gap-3">
      {msg && (
        <span className={`text-xs ${state === 'error' ? 'text-red-500' : 'text-gray-400'}`}>
          {msg}
        </span>
      )}
      <button
        onClick={sync}
        disabled={state === 'loading'}
        className="flex items-center gap-2 px-3 py-2 text-sm text-slate-600 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-50 transition-colors"
      >
        <RefreshCw size={14} className={state === 'loading' ? 'animate-spin' : ''} />
        {state === 'loading' ? 'Syncing...' : 'Sync Jobs'}
      </button>
    </div>
  )
}
