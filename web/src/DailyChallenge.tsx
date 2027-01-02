import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  CalendarDays,
  Check,
  CircleCheck,
  Clock3,
  Flame,
  LoaderCircle,
  Share2,
  Timer,
  Trophy,
  X,
} from 'lucide-react'
import {
  dailyCount,
  dailyTime,
  dailyTitle,
  dailyStreak,
  editionDate,
  type DailyAction,
  type DailyView,
} from '../../shared/daily'
import type { Lang } from '../../shared/game'
import { requestDaily } from './dailyApi'
import { Dialog } from './Dialog'
import { QuizArt } from './QuizArt'
import { ShareCard } from './ShareCard'
import { trackEvent } from './analytics'
import { gameAnalytics } from './gameAnalytics'
import { track } from './useGame'

type Props = {
  saveProfile?: () => void
  playerName?: string
  lang: Lang
  ready: boolean
  active: boolean
  obscured: boolean
  onRankings: () => void
  onActive: (visible: boolean) => void
  onSelect: (quiz: 'bollywood' | 'gk') => void
}

function Countdown({ deadline }: { deadline: number }) {
  const [time, setTime] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setTime(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.ceil((deadline - time) / 1000))
  return (
    <time>
      {[Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
        .map((n) => String(n).padStart(2, '0'))
        .join(':')}
    </time>
  )
}

function Progress({ results, step }: { results: boolean[]; step?: number }) {
  return (
    <div className="daily-progress" aria-hidden="true">
      {Array.from({ length: dailyCount }, (_, i) => (
        <span
          key={i}
          className={i < results.length ? (results[i] ? 'hit' : 'miss') : i === step ? 'current' : ''}
        >
          {i < results.length ? results[i] ? <Check /> : <X /> : i + 1}
        </span>
      ))}
    </div>
  )
}

export function DailyChallenge({
  saveProfile,
  playerName,
  lang,
  ready,
  active,
  obscured,
  onActive,
  onRankings,
  onSelect,
}: Props) {
  const [data, setData] = useState<DailyView>()
  const [previous, setPrevious] = useState<DailyView>()
  const [deadline, setDeadline] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [paused, setPaused] = useState(false)
  const [rolled, setRolled] = useState(false)
  const [sharing, setSharing] = useState(false)
  const request = useRef<AbortController | null>(null)
  const clock = useRef<Extract<DailyAction, { type: 'pause' }> | null>(null)
  const l = (en: string, hi: string) => (lang === 'hi' ? hi : en)
  const label = l('The Big Ten', 'द बिग टेन')
  // An India edition already started before the switch stays live until midnight IST.
  const quiz = data?.quiz ?? 'bollywood'
  const film = quiz === 'bollywood'
  const editionLabel = film ? l('The Big Ten · Bollywood', 'द बिग टेन · बॉलीवुड') : label
  const correct = data?.results.filter(Boolean).length ?? 0
  const done = data?.phase === 'done'
  const date = data && editionDate(data.day, lang)
  const expired = data && new URLSearchParams(location.search).get('daily')
  const reveal = previous && data?.reveal
  const { question, difficulty } = previous ?? data ?? {}
  const time = data?.answerMs !== undefined && dailyTime(data.answerMs, lang)
  const yesterday = data?.yesterday
  const unavailable =
    data?.unavailable &&
    l(
      'Fresh questions are on the way. Try a match while you wait.',
      'नए सवाल जल्द आ रहे हैं। तब तक एक मैच खेलें।',
    )
  const index = (data?.results.length ?? 0) - (reveal ? 1 : 0)

  const load = useCallback(
    async (action: Exclude<DailyAction, { type: 'board' | 'pause' | 'visible' }>, answered?: DailyView) => {
      request.current?.abort()
      const controller = new AbortController()
      request.current = controller
      setBusy(true)
      setError(false)
      try {
        // A start may have already opened a server clock when the player
        // leaves. Read that response so we can stop its clock even then.
        const { daily, untilMidnight } = await requestDaily(
          action,
          action.type === 'start' ? undefined : controller.signal,
        )
        const stop = daily.openedAt
          ? { type: 'pause' as const, day: daily.day, openedAt: daily.openedAt }
          : null
        if (controller.signal.aborted) {
          if (stop) await requestDaily(stop)
          return
        }
        clock.current = stop
        setPaused(false)
        setDeadline(Date.now() + untilMidnight)
        setData(daily)
        setPrevious(daily.reveal ? answered : undefined)
        if (action.type !== 'status') {
          if (daily.day !== action.day || daily.phase === 'new') {
            setRolled(true)
            onActive(false)
            return
          }
          gameAnalytics?.dailyEvent(daily.day, lang, daily)
          if (action.type === 'start') onActive(true)
          // Another tab may have already answered or paused this question.
          else if (daily.phase === 'playing' && !daily.reveal) onActive(false)
        }
      } catch {
        if (!controller.signal.aborted) setError(true)
      } finally {
        if (!controller.signal.aborted) {
          request.current = null
          setBusy(false)
        }
      }
    },
    [lang, onActive],
  )

  useEffect(() => {
    if (!ready || active) return
    const refresh = () => {
      if (!document.hidden && !request.current) void load({ type: 'status' })
    }
    refresh()
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', refresh)
    }
  }, [ready, active, load])
  // A refreshed leaderboard can change the current rank while the result stays mounted.
  const wasObscured = useRef(false)
  useEffect(() => {
    const returned = wasObscured.current && !obscured
    wasObscured.current = obscured
    if (returned && ready && data?.standing && !reveal && !request.current) void load({ type: 'status' })
  }, [obscured, ready, data?.standing, reveal, load])
  const pause = useCallback(() => {
    if (!clock.current) return
    void requestDaily(clock.current).catch(() => {})
    clock.current = null
    setPaused(true)
  }, [])
  useEffect(() => {
    window.addEventListener('pagehide', pause)
    return () => {
      window.removeEventListener('pagehide', pause)
      request.current?.abort()
      pause()
    }
  }, [pause])
  useEffect(() => {
    if (!active || obscured || !ready) return pause()
    if (!data?.openedAt || busy) return
    const visibility = () => {
      if (document.hidden) pause()
      else if (!clock.current && !error) void load({ type: 'start', day: data.day, timed: true })
    }
    visibility()
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pageshow', visibility)
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pageshow', visibility)
    }
  }, [active, obscured, ready, busy, data, pause, load, error])
  useEffect(() => {
    if (!clock.current || !active || document.hidden) return
    void requestDaily({ ...clock.current, type: 'visible' }).catch(() => {})
  }, [active, data?.openedAt])
  useEffect(() => {
    if (!deadline) return
    const timer = window.setTimeout(
      () => {
        setSharing(false)
        setRolled(true)
        if (active) onActive(false)
        else void load({ type: 'status' })
      },
      Math.max(0, deadline - Date.now()) + 250,
    )
    return () => clearTimeout(timer)
  }, [deadline, active, onActive, load])

  function start() {
    if (!data || error || data.unavailable) return void load({ type: 'status' })
    setRolled(false)
    setPrevious(undefined)
    if (done) {
      onActive(true)
      if (data.standing) void load({ type: 'status' })
      return
    }
    if (data.phase === 'new') gameAnalytics?.dailyEvent(data.day, lang, undefined, quiz)
    void load({ type: 'start', day: data.day, timed: true })
  }
  function choose(choice: number) {
    if (!active || !ready || !data?.question || busy || reveal || done || obscured) return
    if (data.openedAt && !clock.current) return
    void load({ type: 'answer', day: data.day, index, choice }, data)
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        !e.repeat &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        !document.querySelector('dialog[open]') &&
        /^[1-4]$/.test(e.key)
      )
        choose(Number(e.key) - 1)
    }
    if (active) window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function leave() {
    request.current?.abort()
    request.current = null
    setPrevious(undefined)
    setBusy(false)
    onActive(false)
  }
  function nextMatch(target: 'bollywood' | 'gk') {
    onSelect(target)
    leave()
    requestAnimationFrame(() => {
      const setup = document.getElementById('matches')
      setup?.scrollIntoView()
      setup
        ?.querySelector<HTMLButtonElement>('.quizzes [aria-pressed="true"]')
        ?.focus({ preventScroll: true })
    })
  }
  function share() {
    track('share_clicked', lang, 'daily')
    trackEvent('share_clicked', { quiz, language: lang, mode: 'daily' })
    setSharing(true)
  }
  const streak = (
    <span className="daily-streak">
      <Flame aria-hidden="true" />
      {data?.streak ? dailyStreak(data.streak, lang) : l('Start a streak', 'स्ट्रीक शुरू करें')}
    </span>
  )
  const timer = deadline > 0 && (
    <span title={l('Midnight in India', 'भारतीय समय रात 12 बजे')}>
      <Clock3 aria-hidden="true" />
      {l('New in', 'अगला')} <Countdown deadline={deadline} />
    </span>
  )
  const feedback = error && (
    <p className="daily-error" role="alert">
      {l(
        'Couldn’t connect. Try again to check your progress.',
        'कनेक्ट नहीं हो पाया। प्रगति देखने के लिए फिर कोशिश करें।',
      )}
    </p>
  )
  const leaderboard = (
    <button className="daily-board-link" onClick={onRankings} aria-haspopup="dialog" data-nosnippet="">
      <Trophy aria-hidden="true" />
      {data?.standing && active ? (
        <strong>
          {l(
            `You’re #${data.standing.rank} of ${data.standing.total} today`,
            `आज आपकी रैंक #${data.standing.rank} है, कुल ${data.standing.total} खिलाड़ी`,
          )}
        </strong>
      ) : (
        <>
          {data?.standing && (
            <strong>{l(`#${data.standing.rank} today`, `आज #${data.standing.rank}`)}</strong>
          )}
          {l('View rankings', 'रैंकिंग देखें')}
        </>
      )}
      <ArrowRight aria-hidden="true" />
    </button>
  )
  const signIn = saveProfile && (
    <button className="text daily-sign-in" onClick={saveProfile} aria-haspopup="dialog">
      {l('Sign in to rank', 'रैंक के लिए लॉग इन करें')}
    </button>
  )

  if (!active || !data)
    return (
      <section className="hero daily-hero" aria-labelledby="today-title">
        <img className="mascot" alt="" width="1080" height="720" src="/big-head.webp" fetchPriority="high" />
        <div className="daily-copy">
          <div className="daily-kicker">
            <span>
              <CalendarDays />
              {film
                ? l('Daily Bollywood quiz', 'डेली बॉलीवुड क्विज़')
                : l('Daily GK quiz', 'डेली जीके क्विज़')}
            </span>
            {date && <time dateTime={data?.day}>{date}</time>}
          </div>
          <h1 id="today-title">
            {label}
            <svg viewBox="0 0 42 46" aria-hidden="true">
              <path d="M4 26 9 1 16 4 8 28ZM13 31 33 10 38 17 16 34ZM18 38 42 32 42 40 19 42Z" />
            </svg>
          </h1>
          <p className="tag">
            {done && time ? (
              l(`You scored ${correct}/10 in ${time}.`, `आपने ${time} में ${correct}/10 अंक पाए।`)
            ) : done ? (
              l(
                `You scored ${correct}/10 today. ${dailyTitle(correct, lang)}!`,
                `आज आपका स्कोर ${correct}/10 है। ${dailyTitle(correct, lang)}!`,
              )
            ) : yesterday ? (
              <>
                <Trophy aria-hidden="true" />{' '}
                {l(
                  `You finished #${yesterday.rank} out of ${yesterday.total} yesterday.`,
                  `कल आप ${yesterday.total} में से #${yesterday.rank} पर रहे।`,
                )}{' '}
                {unavailable ||
                  (yesterday.rank <= 5
                    ? l('Can you stay in the top 5 today?', 'क्या आज भी आप टॉप 5 में रहेंगे?')
                    : l('Can you make the top 5 today?', 'क्या आप आज टॉप 5 में आ सकते हैं?'))}
              </>
            ) : unavailable ? (
              unavailable
            ) : film ? (
              l('10 questions. How filmy are you?', '10 सवाल। आप कितने फ़िल्मी हैं?')
            ) : (
              l('10 India trivia questions. One shot a day.', 'भारत के बारे में 10 सवाल। रोज़ एक मौका।')
            )}
          </p>
          {!data?.unavailable && (rolled || (expired && expired !== data?.day)) && (
            <p className="daily-rollover" role="status">
              {l(
                'That edition has ended. Today’s challenge is ready.',
                'वह चैलेंज खत्म हो गया। आज का चैलेंज तैयार है।',
              )}
            </p>
          )}
          {data && data.results.length > 0 && <Progress results={data.results} step={index} />}
          <div className="daily-actions">
            <button className="daily-play" disabled={!ready || busy} onClick={start}>
              {busy ? <LoaderCircle className="spin" /> : done ? <CircleCheck /> : null}
              {error || data?.unavailable
                ? l('Try again', 'फिर कोशिश करें')
                : done
                  ? l('View today’s result', 'आज का नतीजा देखें')
                  : data?.phase === 'playing'
                    ? l('Resume challenge', 'चैलेंज जारी रखें')
                    : l('Play daily quiz', 'आज का क्विज़ खेलें')}
              {!busy && <ArrowRight />}
            </button>
            <div className="daily-meta" data-nosnippet="">
              {data && streak}
              {!data?.unavailable && timer}
            </div>
          </div>
          {leaderboard}
          {feedback}
        </div>
      </section>
    )

  if (done && !reveal)
    return (
      <section className="panel center daily-finish">
        <div className="eyebrow">
          {editionLabel} · {date}
        </div>
        <h2>{dailyTitle(correct, lang)}</h2>
        <strong className="daily-score">
          {correct}
          <span>/{dailyCount}</span>
        </strong>
        <div className="daily-stats">
          {time && (
            <span className="daily-time">
              <Timer aria-hidden="true" /> {time}
            </span>
          )}
          {streak}
        </div>
        <Progress results={data.results} />
        <div className="daily-rank" data-nosnippet="">
          {time && saveProfile ? (
            <>
              <p>
                {l(
                  'Your rank is hidden because you’re playing as a guest.',
                  'आप गेस्ट के रूप में खेल रहे हैं, इसलिए आपकी रैंक नहीं दिखती।',
                )}
              </p>
              {signIn}
            </>
          ) : !time ? (
            <p>
              {l(
                'This quiz started without a timer. Your streak counts, and you can rank in tomorrow’s quiz.',
                'बिना समय वाला यह नतीजा सिर्फ़ आपकी स्ट्रीक में जुड़ता है।',
              )}
            </p>
          ) : null}
          {leaderboard}
        </div>
        <button className="primary" onClick={share}>
          <Share2 />
          {l('Share result', 'नतीजा शेयर करें')}
        </button>
        <div className="daily-next" role="group" aria-labelledby="next-match">
          <strong id="next-match">{l('5-question match', '5 सवालों का मैच')}</strong>
          <button className="secondary bollywood" onClick={() => nextMatch('bollywood')}>
            <QuizArt quiz="bollywood" />
            {l('Play Bollywood', 'बॉलीवुड खेलें')}
          </button>
          <button className="secondary gk" onClick={() => nextMatch('gk')}>
            <QuizArt quiz="gk" />
            {l('Try India Trivia', 'भारत ट्रिविया आज़माएँ')}
          </button>
        </div>
        <div className="daily-links">
          {saveProfile && !time && (
            <button className="text" onClick={saveProfile}>
              {l('Save my streak', 'मेरी स्ट्रीक सहेजें')}
            </button>
          )}
          <button className="text" onClick={leave}>
            {l('Back home', 'होम')}
          </button>
        </div>
        <div className="daily-meta">{timer}</div>
        {sharing && (
          <Dialog title={l('Share your score', 'अपना स्कोर शेयर करें')} onClose={() => setSharing(false)}>
            <ShareCard
              quiz={quiz}
              lang={lang}
              label={editionLabel}
              correct={correct}
              daily={data}
              defaultName={playerName}
            />
          </Dialog>
        )}
      </section>
    )

  return (
    <section className="panel daily-game" aria-label={label}>
      <div className="row">
        <strong>{label}</strong>
        <button className="text" onClick={leave}>
          {l('Back home', 'होम')} <X />
        </button>
      </div>
      <Progress results={data.results} step={index} />
      {paused ? (
        <>
          {feedback}
          <button
            className="primary"
            disabled={busy || !ready}
            onClick={() => void load({ type: 'start', day: data.day, timed: true })}
          >
            {busy ? <LoaderCircle className="spin" /> : null}
            {l('Resume challenge', 'चैलेंज जारी रखें')}
          </button>
        </>
      ) : (
        <>
          <div className="daily-topic">
            {l('Question', 'सवाल')} {index + 1}/{dailyCount} {question?.topic && ' · ' + question.topic}
            {difficulty && (
              <span className={`level ${difficulty}`}>
                {
                  {
                    easy: l('Easy', 'आसान'),
                    moderate: l('Moderate', 'मध्यम'),
                    difficult: l('Difficult', 'कठिन'),
                    expert: l('Bollywood expert', 'बॉलीवुड विशेषज्ञ'),
                  }[difficulty]
                }
              </span>
            )}
          </div>
          <h3 lang="en" aria-live="polite">
            {question?.stem}
          </h3>
          <div className="answers" lang="en" key={index}>
            {question?.options.map((option, i) => {
              const right = reveal?.answer === i
              const wrong = !right && reveal?.choice === i
              return (
                <button
                  key={i}
                  className={right ? 'right' : wrong ? 'wrong' : ''}
                  disabled={!ready || busy || !!reveal}
                  onClick={() => choose(i)}
                >
                  <b>{i + 1}</b> {option} {right ? <Check /> : wrong ? <X /> : null}
                </button>
              )
            })}
          </div>
          {feedback}
          {reveal ? (
            <>
              <div className="feedback" role="status">
                <strong>
                  {reveal.choice === reveal.answer
                    ? l('Correct!', 'सही!')
                    : l('Answer: ', 'सही जवाब: ') + question?.options[reveal.answer]}
                </strong>
                <p lang="en">{reveal.explanation}</p>
              </div>
              <button
                className="primary"
                disabled={busy || !ready}
                onClick={() => {
                  if (done) setPrevious(undefined)
                  else void load({ type: 'start', day: data.day, timed: true })
                }}
              >
                {done ? l('See results', 'नतीजा देखें') : l('Next question', 'अगला सवाल')}
                <ArrowRight />
              </button>
            </>
          ) : (
            <p className="daily-hint" role="status">
              {busy
                ? l('Saving…', 'सेव हो रहा है…')
                : data.openedAt
                  ? l(
                      'No time limit. Faster answers break ties. Explanations don’t count.',
                      'समय की सीमा नहीं है। बराबर स्कोर पर कम समय वाले आगे हैं। जवाब की जानकारी पढ़ने का समय नहीं जुड़ता।',
                    )
                  : l(
                      'Take your time. Progress is saved after each answer.',
                      'हर जवाब के बाद आपकी प्रगति सेव होती है।',
                    )}
            </p>
          )}
        </>
      )}
    </section>
  )
}
