import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { CalendarDays, Swords, Trophy } from 'lucide-react'
import type { Lang } from '../../shared/game'
import { labels, Standings } from './Competition'
import { DailyLeaderboard } from './DailyLeaderboard'
import { Dialog } from './Dialog'

type Props = {
  lang: Lang
  matchesFirst: boolean
  ready: boolean
  saveProfile?: () => void
  onClose: () => void
  children?: ReactNode
}

export function Leaderboard({ lang, matchesFirst, ready, saveProfile, onClose, children }: Props) {
  const l = labels(lang)
  const [tab, select] = useState<'daily' | 'matches'>(matchesFirst ? 'matches' : 'daily')
  const tabs = [
    { id: 'daily', title: l('Daily Quiz', 'डेली क्विज़'), icon: CalendarDays },
    { id: 'matches', title: l('Matches', 'मैच'), icon: Swords },
  ] as const
  const title = l('Leaderboard', 'लीडरबोर्ड')
  function navigate(e: KeyboardEvent<HTMLButtonElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    // With two tabs, either arrow moves to the other competition.
    const first = e.key === 'Home' || (e.key !== 'End' && tab === 'matches')
    const next = first ? 'daily' : 'matches'
    select(next)
    document.getElementById('tab-' + next)?.focus()
  }
  return (
    <Dialog title={title} icon={<Trophy aria-hidden="true" />} onClose={onClose}>
      <div className="rankings" data-nosnippet="">
        <div role="tablist" aria-label={title}>
          {tabs.map(({ id, title, icon: Icon }) => (
            <button
              key={id}
              role="tab"
              id={'tab-' + id}
              aria-selected={tab === id}
              aria-controls={'panel-' + id}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => select(id)}
              onKeyDown={navigate}
            >
              <Icon aria-hidden="true" />
              {title}
            </button>
          ))}
        </div>
        {/* Preserve each tab's filters while the dialog is open. Only the visible tab fetches scores. */}
        <div role="tabpanel" id="panel-daily" aria-labelledby="tab-daily" hidden={tab !== 'daily'}>
          <DailyLeaderboard lang={lang} ready={ready && tab === 'daily'} saveProfile={saveProfile} />
        </div>
        <div role="tabpanel" id="panel-matches" aria-labelledby="tab-matches" hidden={tab !== 'matches'}>
          <Standings lang={lang} ready={ready && tab === 'matches'} saveProfile={saveProfile} />
          {children}
        </div>
      </div>
    </Dialog>
  )
}
