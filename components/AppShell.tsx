'use client'

import { useState } from 'react'
import { Kanban, Zap } from 'lucide-react'
import KanbanBoard from './KanbanBoard'
import MatchMethod from './MatchMethod'
import { SerializedJob } from '@/lib/types'

type Tab = 'kanban' | 'match'

export default function AppShell({ jobs }: { jobs: SerializedJob[] }) {
  const [tab, setTab] = useState<Tab>('kanban')

  return (
    <div className="flex flex-col h-full">
      {/* ── Tab nav ─────────────────────────────────────────────────────── */}
      <div className="flex items-center gap-1 px-4 pt-3 pb-0 border-b border-gray-200 bg-white shrink-0">
        <TabButton
          active={tab === 'kanban'}
          onClick={() => setTab('kanban')}
          icon={<Kanban size={13} />}
          label="Kanban Board"
        />
        <TabButton
          active={tab === 'match'}
          onClick={() => setTab('match')}
          icon={<Zap size={13} />}
          label="Match Method"
        />
      </div>

      {/* ── Tab content ─────────────────────────────────────────────────── */}
      <div className="flex-1 overflow-hidden">
        {tab === 'kanban' && <KanbanBoard initialJobs={jobs} />}
        {tab === 'match'  && <MatchMethod initialJobs={jobs} />}
      </div>
    </div>
  )
}

function TabButton({
  active, onClick, icon, label,
}: {
  active: boolean
  onClick: () => void
  icon: React.ReactNode
  label: string
}) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-1.5 text-xs font-medium px-3 py-2 border-b-2 transition-colors ${
        active
          ? 'border-indigo-500 text-indigo-600'
          : 'border-transparent text-gray-500 hover:text-gray-700'
      }`}
    >
      {icon}
      {label}
    </button>
  )
}
