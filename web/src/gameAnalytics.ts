import type { Action, Lang, Message, View } from '../../shared/game'
import type { DailyView } from '../../shared/daily'
import { analyticsEnabled, trackEvent, type Play, type Track } from './analytics'

const key = 'mixpanel_play_attempt'
const dailyKey = 'mixpanel_daily_attempt'
type Click = Play & { attempt_id: string }
type Progress = {
  first: Click
  rematchOf?: string
  since?: number
  match?: string
  wait?: number
  started: boolean
}

// One attempt per tab. Keep the server match ID here only, so a reload can
// resume the funnel without reporting another start or an old result.
export function createGameAnalytics(
  track: Track,
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
) {
  let progress: Progress | undefined
  let click: Click | undefined
  let cancelling = false
  let leaving: string | undefined
  let daily: { day: string; attempt_id: string } | undefined
  try {
    storage ??= window.sessionStorage
    const saved = JSON.parse(storage.getItem(key) || 'null')
    if (saved?.first?.attempt_id) progress = saved
    daily = JSON.parse(storage.getItem(dailyKey) || 'null')
  } catch {
    /* Storage may be disabled. */
  }

  function save(value?: Progress) {
    progress = value
    if (!storage) return
    try {
      if (value) storage.setItem(key, JSON.stringify(value))
      else storage.removeItem(key)
    } catch {
      /* Tracking still works in memory. */
    }
  }

  function play(selection: Play) {
    const current = selection.entry_point === 'queue' && progress?.first
    click = { ...selection, attempt_id: current ? current.attempt_id : crypto.randomUUID() }
    track('play_clicked', click)
  }

  function sent(action: Action, view?: View) {
    if (action.type === 'rematch' && click?.entry_point === 'friend') {
      save({ first: click, rematchOf: action.id, started: false })
      click = undefined
    }
    if (action.type === 'cancel') cancelling = view?.phase === 'queue'
    if (action.type === 'leave') leaving = action.id
  }

  // Both the socket and HTTP fallback deliver these authoritative snapshots.
  // A tap can lose a race to pairing, or an open spot can be taken first.
  function receive({ view, now, error }: Message) {
    if (error) {
      click = leaving = undefined
      cancelling = false
      if (progress?.rematchOf) save()
    }
    if (!view) return
    // A waiting player still sees the previous result, including after a reload.
    // Only a fresh private match can take over the pending attempt.
    if (progress?.rematchOf) {
      if ('id' in view && view.id === progress.rematchOf) {
        if (!view.rematch || view.rematch.status === 'open') save()
        return
      }
      if ('id' in view && view.friend) click = progress.first
      save()
    }
    const request = click
    click = undefined
    if (view.phase === 'home') {
      if (cancelling && progress?.since !== undefined) {
        const { first, since } = progress
        track('search_cancelled', {
          ...properties(first),
          wait_ms: Math.max(0, now - since),
        })
      }
      leaving = undefined
      cancelling = false
      if (progress) save()
      return
    }
    const queued = view.phase === 'queue'
    const accepted = queued
      ? request?.mode === 'live'
      : 'mode' in view && view.mode === request?.mode && view.phase !== 'done' && view.phase !== 'aborted'
    if (request && request.entry_point !== 'queue' && accepted) {
      const live = request.mode === 'live' && request.entry_point !== 'friend'
      save({ first: request, since: live ? (queued ? (view.since ?? now) : now) : undefined, started: false })
      if (live) track('search_started', { ...properties(request), is_queued: queued })
    }
    if (!progress || !('id' in view)) return
    cancelling = false
    const { first, since, match, started } = progress
    if (match && match !== view.id) return save()
    if (!match) {
      save({ ...progress, match: view.id, wait: since === undefined ? undefined : Math.max(0, now - since) })
    }
    if (view.phase === 'paired' || (started && (view.phase === 'round' || view.phase === 'reveal'))) return
    const switched = first.mode !== view.mode || first.quiz !== view.quiz
    const props = {
      ...properties(first),
      quiz: view.quiz,
      language: view.lang,
      mode: view.mode,
      entry_point: switched ? ('queue' as const) : first.entry_point,
      is_open_match: switched ? view.mode === 'live' : first.is_open_match,
      ...(progress.wait !== undefined && { wait_ms: progress.wait }),
    }
    if (view.phase === 'round' || view.phase === 'reveal') {
      track('match_started', props)
      return save({ ...progress, started: true })
    }
    if (view.phase === 'done') {
      track('match_completed', {
        ...props,
        duration_ms: view.elapsed,
        ...(view.verdict && { verdict: view.verdict }),
      })
    } else {
      track('match_aborted', {
        ...props,
        had_started: started,
        leave_requested: leaving === view.id,
        round: view.round + 1,
      })
    }
    leaving = undefined
    save()
  }
  // A player can pause the daily and play live. Keep the two attempts independent.
  function dailyEvent(
    day: string,
    language: Lang,
    response?: Pick<DailyView, 'started' | 'completed' | 'duration' | 'quiz'>,
    quiz: DailyView['quiz'] = response?.quiz ?? 'bollywood',
  ) {
    if (response && !response.started && !response.completed) return
    if (daily?.day !== day || !daily.attempt_id) {
      daily = { day, attempt_id: crypto.randomUUID() }
      try {
        storage?.setItem(dailyKey, JSON.stringify(daily))
      } catch {
        /* memory only */
      }
    }
    const props = {
      quiz,
      mode: 'daily',
      language,
      entry_point: 'home',
      is_open_match: false,
      attempt_id: daily.attempt_id,
    } as const
    if (!response) return track('play_clicked', props)
    const attempt = { ...props, starting_quiz: quiz } as const
    if (response.started) track('match_started', attempt)
    if (response.completed && response.duration !== undefined) {
      track('match_completed', { ...attempt, duration_ms: response.duration })
    }
  }
  function cancelFriend() {
    if (click?.entry_point === 'friend') click = undefined
  }
  function clear() {
    save()
    daily = undefined
    try {
      storage?.removeItem(dailyKey)
    } catch {
      /* memory only */
    }
  }
  return { play, sent, receive, dailyEvent, cancelFriend, clear }
}

function properties(first: Click) {
  const { attempt_id, quiz, mode, language, entry_point, is_open_match } = first
  return { attempt_id, quiz, starting_quiz: quiz, mode, language, entry_point, is_open_match }
}

export const gameAnalytics = analyticsEnabled ? createGameAnalytics(trackEvent) : undefined
