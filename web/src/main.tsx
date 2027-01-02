import { useCallback, useState, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import {
  ArrowRight,
  ChevronDown,
  Check,
  Gamepad2,
  Trophy,
  HelpCircle,
  X,
  LoaderCircle,
  Share2,
  Timer,
  Flag,
  LockKeyhole,
  RotateCcw,
  CheckCircle2,
  Star,
  UserRound,
} from 'lucide-react'
import {
  dailyRankedLimits,
  defaultQuiz,
  basePoints,
  points,
  sprintMs,
  wrongPauseMs,
  offerDelayMs,
  botFallbackMs,
  matchAwards,
  isQuiz,
  type ActiveQuiz,
  type Lang,
  type MatchView,
  type Profile,
  type Action,
  type Reason,
} from '../../shared/game'
import { useGame, track } from './useGame'
import { useOpenMatches } from './useOpenMatches'
import { resetAnalytics, trackEvent } from './analytics'
import { gameAnalytics } from './gameAnalytics'
import { SiteActivity } from './SiteActivity'
import { ShareCard } from './ShareCard'
import { DailyChallenge } from './DailyChallenge'
import { DailyLeaderboard } from './DailyLeaderboard'
import { Account } from './Account'
import { FriendChallenge } from './FriendChallenge'
import { Dialog } from './Dialog'
import { labels, quizName, OpenChallenges, PlayerCard, MatchSetup, Standings, Avatar } from './Competition'
import { Explore, TopicGuide, TopicIntro, Breadcrumb } from './Explore'
import { siteName, type Topic } from './pages'

// Keep the UI, shares and new plays in English even when resuming an older match.
const lang = 'en'
const seconds = (ms: number) => (ms / 1000).toFixed(2) + 's'
function Clock({ time, children }: { time: () => number; children: (t: number) => ReactNode }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => tick((x) => x + 1), 100)
    return () => clearInterval(id)
  }, [])
  return children(time())
}
function Game({
  v,
  send,
  time,
  busy,
  report,
  saveProfile,
}: {
  v: MatchView
  send: (a: Action) => void
  time: () => number
  busy: boolean
  report: () => void
  saveProfile: () => void
}) {
  const { question, solution, players: ids, scores } = v
  const l = labels(lang)
  const [sharing, setSharing] = useState(false)
  // In-progress games from older clients can still have no rival or a recording.
  const practice = v.mode === 'practice'
  const bot = v.mode === 'bot'
  const rival = bot
    ? l('Bot', 'बॉट')
    : v.mode === 'recorded'
      ? l('Recorded', 'रिकॉर्डिंग')
      : l('Opponent', 'प्रतिद्वंद्वी')
  const sprint = !!v.sprint
  const hasPoints = scores[0].bonus !== undefined
  const pts = l('Score', 'स्कोर')
  const cat = {
    maths: l('Mental maths', 'गणित'),
    gk: quizName(v.quiz, lang),
    logic: l('Logic', 'तर्क'),
  }
  const reason: Record<Reason, string> = {
    ranked: scores[0].correct
      ? ''
      : l('Get one answer right to earn match points.', 'अंक पाने के लिए कम से कम एक सही जवाब दें।'),
    practice: l('Solo practice · Unranked', 'एकल अभ्यास · बिना रैंक'),
    recorded: l('Recorded challenge · Unranked', 'रिकॉर्ड किया गया मुकाबला · बिना रैंक'),
    bot: l('Solo vs bot · Unranked', 'बॉट के ख़िलाफ़ एकल मैच · बिना रैंक'),
    pair: l(
      'Unranked · You’ve reached the daily limit with this opponent.',
      'बिना रैंक · इस खिलाड़ी के साथ आज की सीमा पूरी हो गई है।',
    ),
    daily: l(
      'Unranked · One of you reached the daily ranked match limit.',
      'बिना रैंक · एक खिलाड़ी की आज की रैंक वाले मैचों की सीमा पूरी हो गई है।',
    ),
    incomplete: l('Unranked · Incomplete game', 'अधूरा मैच'),
    void: l('Unranked · Result removed', 'परिणाम हटा दिया गया'),
  }
  const leave = () => {
    if (confirm(l('Leave this match? It will not count.', 'मैच छोड़ें? नतीजा नहीं गिना जाएगा।')))
      send({ type: 'leave', id: v.id })
  }
  function choose(choice: number) {
    if (
      !busy &&
      !v.sprint?.paused &&
      v.phase === 'round' &&
      v.choice === null &&
      time() >= v.starts &&
      time() < v.due
    )
      send({ type: 'answer', id: v.id, round: v.round, choice })
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (!document.querySelector('dialog[open]') && !e.repeat && /^[1-4]$/.test(e.key)) choose(+e.key - 1)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function share() {
    track('share_clicked', lang, v.mode)
    trackEvent('share_clicked', { quiz: v.quiz, mode: v.mode, language: lang })
    setSharing(true)
  }
  const matchup = (
    <div className="matchup">
      {ids.map((t, i) => (
        <div key={i}>
          <Avatar name={t} />
          <small>{i === 0 ? l('You', 'आप') : rival}</small>
          <strong>{t}</strong>
          <b>
            {hasPoints ? (
              <>
                <span className="points-unit">{pts} </span>
                {points(scores[i])}
              </>
            ) : (
              scores[i].correct
            )}
          </b>
          <span className="tally">
            {scores[i].correct}
            {sprint ? '' : '/5'} {l('correct', 'सही')}
          </span>
        </div>
      ))}
    </div>
  )
  if (v.phase === 'paired')
    return (
      <div className="panel center">
        <LoaderCircle className="spin" />
        <h2>{l('Get ready…', 'तैयार हो जाइए…')}</h2>
        {matchup}
      </div>
    )
  if (v.phase === 'done' || v.phase === 'aborted')
    return (
      <div className="panel center">
        {v.phase === 'done' && v.verdict === 'win' && <Trophy />}
        <span className="eyebrow">{quizName(v.quiz, lang)}</span>
        <h2>
          {v.phase === 'aborted'
            ? l('Match ended early', 'मैच बीच में समाप्त हुआ')
            : practice
              ? l('Practice complete', 'अभ्यास पूरा')
              : v.verdict === 'win'
                ? l('You won!', 'आप जीत गए!')
                : v.verdict === 'draw'
                  ? l('It’s a draw', 'बराबरी हुई')
                  : bot
                    ? l('The bot won', 'बॉट जीत गया')
                    : l('Your opponent won', 'प्रतिद्वंद्वी जीत गया')}
        </h2>
        {v.phase === 'done' ? (
          <>
            {matchup}
            <div className="stat">
              {scores.map((s, i) => (
                <p key={i}>
                  {hasPoints && (
                    <>
                      <strong className="bonus">
                        +{s.bonus} {l('speed bonus', 'तेज़ी के अंक')}
                      </strong>
                      <br />
                    </>
                  )}
                  {s.attempts !== undefined && (
                    <>
                      {s.correct}/{s.attempts} ·{' '}
                    </>
                  )}
                  {Math.round((100 * s.correct) / Math.max(1, s.attempts ?? 5))}% {l('accuracy', 'सही')}
                  <br />
                  {seconds(s.ms)} {l('on correct answers', 'सही जवाबों में')}
                </p>
              ))}
            </div>
            {v.earnedPoints !== undefined && (
              <div className="award">
                <Star /> +{v.earnedPoints} {l('points', 'अंक')}{' '}
                {v.profile && (
                  <span>
                    · {v.profile.totalPoints} {l('total', 'कुल')}
                  </span>
                )}
              </div>
            )}
            {v.reason && reason[v.reason] && <p>{reason[v.reason]}</p>}
          </>
        ) : (
          <p>
            {l(
              'One player left or didn’t connect. No points awarded.',
              'एक खिलाड़ी नहीं जुड़ सका या चला गया। कोई अंक नहीं मिले।',
            )}
          </p>
        )}
        {v.rematch &&
          (v.rematch.status === 'waiting' ? (
            <>
              <p role="status">
                <LoaderCircle className="spin" /> {l('Waiting for your friend…', 'दोस्त का इंतज़ार है…')}
              </p>
              <button
                className="secondary"
                disabled={busy}
                onClick={() => send({ type: 'cancelRematch', id: v.id })}
              >
                {l('Cancel rematch', 'रीमैच रद्द करें')}
              </button>
            </>
          ) : (
            <button
              className="primary"
              disabled={busy}
              aria-live="polite"
              onClick={() => {
                gameAnalytics?.play({
                  quiz: v.quiz,
                  language: lang,
                  mode: 'live',
                  entry_point: 'friend',
                  is_open_match: false,
                })
                send({ type: 'rematch', id: v.id })
              }}
            >
              <RotateCcw />
              {v.rematch.status === 'offered'
                ? l('Accept rematch', 'रीमैच स्वीकार करें')
                : l('Rematch', 'रीमैच')}
            </button>
          ))}
        {v.phase === 'done' && (
          <>
            <button className="secondary share-result" aria-haspopup="dialog" onClick={share}>
              <Share2 />
              {l('Share result', 'नतीजा शेयर करें')}
            </button>
            {v.profile?.account === 'guest' && (
              <button className="text" onClick={saveProfile}>
                {l('Save my points', 'मेरे अंक सहेजें')}
              </button>
            )}
            {sharing && (
              <Dialog title={l('Share your score', 'अपना स्कोर शेयर करें')} onClose={() => setSharing(false)}>
                <ShareCard
                  defaultName={v.profile?.name ?? ids[0]}
                  quiz={isQuiz(v.quiz) ? v.quiz : 'gk'}
                  label={quizName(isQuiz(v.quiz) ? v.quiz : 'gk', lang)}
                  lang={lang}
                  correct={scores[0].correct}
                />
              </Dialog>
            )}
          </>
        )}
        <button
          className={v.rematch ? 'text' : 'primary'}
          disabled={busy}
          onClick={() => {
            const mode = bot || practice ? 'bot' : 'live'
            const quiz = isQuiz(v.quiz) ? v.quiz : 'gk'
            gameAnalytics?.play({
              quiz,
              language: lang,
              mode,
              entry_point: 'replay',
              is_open_match: false,
            })
            send({ type: 'join', lang, mode, quiz })
          }}
        >
          {!v.rematch && <RotateCcw />}
          {bot || practice
            ? l('Play bot again', 'फिर बॉट से खेलें')
            : v.friend
              ? l('Find a new opponent', 'नया प्रतिद्वंद्वी खोजें')
              : l('Play again', 'फिर खेलें')}
        </button>
        <button className="text" onClick={() => send({ type: 'cancel' })}>
          {l('Back home', 'होम')}
        </button>
        <button className="text" onClick={report}>
          <Flag />
          {l('Report', 'रिपोर्ट')}
        </button>
      </div>
    )
  return (
    <div className={'panel' + (sprint ? ' sprint' : '')}>
      <div className="row">
        <span className="eyebrow">
          {bot
            ? l('Bot match', 'बॉट मैच')
            : practice
              ? l('Practice', 'अभ्यास')
              : v.mode === 'recorded'
                ? l('Recorded challenge', 'रिकॉर्ड मुकाबला')
                : v.friend
                  ? l('Friend match', 'दोस्त के साथ मैच')
                  : l('Live match', 'लाइव मैच')}
        </span>
        <button className="icon" aria-label="Leave match" onClick={leave}>
          <X />
        </button>
      </div>
      {matchup}
      <Clock time={time}>
        {(now) => {
          const left = Math.min(v.duration, Math.max(0, v.due - now))
          return (
            <>
              <div className="row">
                <strong>
                  {sprint ? (
                    l('Maths Sprint', 'गणित स्प्रिंट') + ' · ' + (v.round + 1)
                  ) : (
                    <>
                      {v.round + 1} / 5　{question?.topic || cat[v.category]}
                    </>
                  )}
                </strong>
                {!sprint && (
                  <div className="dots">
                    {[0, 1, 2, 3, 4].map((i) => (
                      <i className={i <= v.round ? 'lit' : ''} key={i} />
                    ))}
                  </div>
                )}
                <b className={sprint && left <= 10000 ? 'urgent' : ''}>
                  <Timer size={16} /> {Math.ceil(left / 1000)}s
                </b>
              </div>
              <progress aria-label="Time" max={solution && !sprint ? 2000 : v.duration} value={left} />
              <h3 lang="en" aria-live="polite">
                {question?.stem}
              </h3>
              <div className="answers" lang="en" key={v.round}>
                {question?.options.map((o, i) => (
                  <button
                    key={i}
                    disabled={busy || !!solution || v.choice !== null || now < v.starts || left <= 0}
                    onClick={() => choose(i)}
                    className={
                      solution?.option === i
                        ? 'right'
                        : v.choice === i
                          ? solution
                            ? 'wrong'
                            : 'selected'
                          : ''
                    }
                  >
                    <b>{i + 1}</b>
                    {o}
                    {solution?.option === i ? (
                      <Check />
                    ) : v.choice === i ? (
                      solution ? (
                        <X />
                      ) : (
                        <LockKeyhole />
                      )
                    ) : null}
                  </button>
                ))}
              </div>
              <div className="feedback" role="status">
                {v.sprint ? (
                  left === 0 ? (
                    l('Time’s up', 'समय समाप्त')
                  ) : v.sprint.paused ? (
                    <>
                      <strong className="miss">
                        {l('Incorrect', 'गलत')} · {l('Next in', 'अगला सवाल')}{' '}
                        {Math.max(1, Math.ceil((v.starts - now) / 1000))}s
                      </strong>
                      <p lang="en">{solution?.explanation}</p>
                    </>
                  ) : (
                    <>
                      {v.sprint.lastPoints !== undefined && (
                        <strong className="bonus" key={v.round}>
                          {pts} +{v.sprint.lastPoints}{' '}
                          {v.sprint.lastPoints > basePoints &&
                            l('(speed bonus +', '(तेज़ी +') + (v.sprint.lastPoints - basePoints) + ')'}
                        </strong>
                      )}
                      <p>
                        {l(
                          'Solve as many as you can. A miss pauses you for 3s.',
                          'जितने हो सकें हल करें। गलत जवाब पर 3 सेकंड रुकना होगा।',
                        )}
                      </p>
                    </>
                  )
                ) : solution ? (
                  <>
                    {solution.earned !== undefined && solution.earned > 0 && (
                      <strong className="bonus">
                        {pts} +{solution.earned}
                        {solution.earned > basePoints &&
                          ' · +' +
                            (solution.earned - basePoints) +
                            ' ' +
                            l('speed bonus included', 'तेज़ी के अंक शामिल')}
                        <br />
                      </strong>
                    )}
                    <strong>
                      {solution.choices
                        .map(
                          (c, i) =>
                            (i === 0 ? l('You', 'आप') : rival) +
                            ' — ' +
                            (c === null
                              ? l('time up', 'समय समाप्त')
                              : c === solution.option
                                ? l('correct', 'सही')
                                : l('incorrect', 'गलत')),
                        )
                        .join(' · ')}
                    </strong>
                    <p lang="en">{solution.explanation}</p>
                  </>
                ) : v.choice !== null ? (
                  bot ? (
                    l('Answer locked', 'जवाब दर्ज हुआ')
                  ) : (
                    l(
                      'Answer locked. Waiting for your opponent…',
                      'जवाब दर्ज हुआ। प्रतिद्वंद्वी की प्रतीक्षा है…',
                    )
                  )
                ) : left === 0 ? (
                  l('Time’s up', 'समय समाप्त')
                ) : (
                  l('Choose one answer', 'एक उत्तर चुनें')
                )}
              </div>
            </>
          )
        }}
      </Clock>
      <button className="text" onClick={report}>
        <Flag />
        {l('Report question', 'सवाल की रिपोर्ट करें')}
      </button>
    </div>
  )
}

function ProfileMenu({
  profile,
  open,
  show,
}: {
  profile?: Profile
  open: boolean
  show: (view: '' | 'profile' | 'points' | 'account') => void
}) {
  const menu = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (!open) return
    function dismiss(e: Event) {
      if (!menu.current?.contains(e.target as Node)) show('')
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        show('')
        trigger.current?.focus()
      }
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [open, show])

  function openDialog(view: 'points' | 'account') {
    // Return focus to the persistent trigger when the dialog closes.
    trigger.current?.focus()
    show(view)
  }
  const initial = profile?.name.match(/\p{L}\p{M}*/u)?.[0]
  return (
    <div className="profile-menu" ref={menu} data-nosnippet="">
      <button
        className="profile-trigger"
        ref={trigger}
        disabled={!profile}
        aria-label="Your profile"
        aria-expanded={open}
        title={profile?.name}
        onClick={() => show(open ? '' : 'profile')}
      >
        <span aria-hidden="true">{initial?.toUpperCase() ?? <UserRound />}</span>
        <ChevronDown />
      </button>
      {open && profile && (
        <PlayerCard
          profile={profile}
          lang={lang}
          account={() => openDialog('account')}
          details={() => openDialog('points')}
        />
      )}
    </div>
  )
}

export function App({
  topic,
  initialQuiz = isQuiz(topic) ? topic : defaultQuiz,
  initialInvite,
}: {
  topic?: Topic
  initialQuiz?: ActiveQuiz
  initialInvite?: string
}) {
  const { view: v, send, error, pending, offline, unconfigured, time } = useGame()
  const [quiz, selectQuiz] = useState(initialQuiz)
  function chooseQuiz(target: ActiveQuiz) {
    if (target === quiz) return
    selectQuiz(target)
    trackEvent('quiz_selected', { previous_quiz: quiz, quiz: target, language: lang })
  }
  // A one-off switch during a live search must leave the preferred quiz alone.
  useEffect(() => {
    localStorage.setItem('quiz', quiz)
  }, [quiz])
  const [page, setPage] = useState('play')
  const setDaily = useCallback((active: boolean) => {
    setPage(active ? 'daily' : 'play')
    window.scrollTo(0, 0)
  }, [])
  const [invite, setInvite] = useState(initialInvite)
  const [modal, show] = useState(invite !== undefined ? 'friend' : '')
  function clearInvite() {
    sessionStorage.removeItem('friend-room')
    setInvite(undefined)
    show('')
  }
  useEffect(() => {
    function visit() {
      if (!location.hash.startsWith('#friend=')) return
      const token = location.hash.slice(8)
      history.replaceState(null, '', location.pathname + location.search)
      sessionStorage.setItem('friend-room', token)
      setInvite(token)
      setPage('play')
      show('friend')
    }
    const changed = (e: StorageEvent) => {
      if (e.key === 'profile-updated') location.reload()
    }
    window.addEventListener('hashchange', visit)
    window.addEventListener('storage', changed)
    return () => {
      window.removeEventListener('hashchange', visit)
      window.removeEventListener('storage', changed)
    }
  }, [])
  function changedProfile() {
    gameAnalytics?.clear()
    sessionStorage.removeItem('friend-room')
    localStorage.setItem('profile-updated', String(Date.now()))
    location.reload()
  }
  async function deletedProfile() {
    localStorage.removeItem('lang')
    localStorage.removeItem('quiz')
    await resetAnalytics()
    changedProfile()
  }
  const [round, setRound] = useState<number>()
  const [notice, notify] = useState('')
  const landed = useRef(false)
  useEffect(() => {
    const linked = new URLSearchParams(location.search)
    const match = !linked.has('daily') && isQuiz(linked.get('quiz'))
    trackEvent('site_visited', { quiz: topic || match ? quiz : 'bollywood', language: lang })
    if (match && !topic) document.getElementById('matches')?.scrollIntoView()
  }, [])
  useEffect(() => {
    if (v && home && !landed.current) {
      landed.current = true
      track('landing_view', lang)
      if (new URLSearchParams(location.search).has('ref')) track('referred_visit', lang)
    }
  }, [v])
  const l = labels(lang)
  const home = !v || v.phase === 'home'
  const searching = v?.phase === 'queue'
  const searchingQuiz = (searching && v.quiz) || quiz
  const browsing = v?.phase === 'home' && (page === 'board' || (page === 'play' && topic !== 'friends'))
  const openings = useOpenMatches(
    !offline && (!modal || modal === 'profile') && (searching || browsing),
    searching ? v.since! : 0,
    error === 'filled',
  )
  const alternatives = openings.filter((o) => o.quiz !== searchingQuiz)
  const messages: Record<string, string> = {
    filled: searching
      ? l(
          `That spot just filled. Still looking in ${quizName(searchingQuiz, lang)}.`,
          `वह मैच भर गया। ${quizName(searchingQuiz, lang)} में आपकी खोज जारी है।`,
        )
      : l('That spot just filled. Try another match.', 'वह मैच भर गया। कोई और मैच आज़माएँ।'),
    connection: l(
      'Could not connect to the game. Please try again.',
      'मैच से जुड़ नहीं पाए। फिर कोशिश करें।',
    ),
    stale: l('Answer too late or already locked.', 'समय समाप्त या जवाब पहले से दर्ज है।'),
    retry: l('Could not save. Please try again.', 'कृपया फिर कोशिश करें।'),
    cooldown: l('Too many early exits. Try again in a minute.', 'एक मिनट बाद फिर कोशिश करें।'),
    rematchClosed: l('This rematch is no longer available.', 'अब यह रीमैच उपलब्ध नहीं है।'),
    session: l('Your guest session changed. Please try again.', 'अतिथि सत्र बदल गया है। फिर कोशिश करें।'),
    slow: l('Please wait a few seconds.', 'कुछ सेकंड रुकें।'),
  }
  const report = () => {
    setRound(v && 'round' in v ? v.round : undefined)
    show('report')
  }
  useEffect(() => {
    if (!home) {
      setPage('play')
      if ('id' in v && v.friend) sessionStorage.removeItem('friend-room')
      if (modal !== 'report') show('')
    }
  }, [v?.phase])
  useEffect(() => {
    if (notice) {
      const id = setTimeout(() => notify(''), 4000)
      return () => clearTimeout(id)
    }
  }, [notice])
  function joinOpen(target: ActiveQuiz, entry_point: 'open_matches' | 'home' | 'queue') {
    gameAnalytics?.play({
      quiz: target,
      language: lang,
      mode: 'live',
      entry_point,
      is_open_match: true,
    })
    send({
      type: 'joinOpen',
      lang,
      quiz: target,
      from: searching ? { quiz: searchingQuiz, since: v.since! } : undefined,
    })
  }
  function join(mode: 'live' | 'bot') {
    gameAnalytics?.play({
      quiz,
      language: lang,
      mode,
      entry_point: 'home',
      is_open_match: false,
    })
    send({ type: 'join', lang, mode, quiz })
  }
  async function reset() {
    if (
      !confirm(
        l(
          'Delete this guest profile and its reports? Past match records will remain.',
          'प्रोफ़ाइल और रिपोर्ट हटाएँ? पुराने मैचों का रिकॉर्ड रहेगा।',
        ),
      )
    )
      return
    const res = await fetch('/api/session', { method: 'DELETE' }).catch(() => null)
    if (res?.ok) {
      await deletedProfile()
    } else notify(l('Finish your match first.', 'पहले मैच पूरा करें।'))
  }
  const ready = v?.phase === 'home' && !offline && !unconfigured
  const profile = v?.profile
  const saveProfile = profile?.account === 'guest' ? () => show('account') : undefined
  function openBoard(entry_point: 'header' | 'home_preview') {
    if (page === 'board') return
    trackEvent('rankings_viewed', { entry_point, language: lang })
    setPage('board')
    window.scrollTo(0, 0)
  }
  function openRules(entry_point: 'header' | 'footer') {
    trackEvent('rules_viewed', { entry_point, language: lang })
    show('rules')
  }
  useEffect(() => {
    if (
      v?.phase === 'queue' ||
      v?.phase === 'paired' ||
      v?.phase === 'done' ||
      v?.phase === 'aborted' ||
      (v?.phase === 'round' && v.round === 0)
    )
      window.scrollTo(0, 0)
  }, [v?.phase])
  return (
    <>
      <header>
        <div className="wrap nav">
          {topic && home ? (
            <a className="brand" href="/">
              <img alt="" src="/favicon.svg" width="46" height="46" />
              {siteName}
            </a>
          ) : (
            <button className="brand" disabled={!home} onClick={() => setDaily(false)}>
              <img alt="" src="/favicon.svg" width="46" height="46" />
              {siteName}
            </button>
          )}
          {home && (
            <nav>
              <button className={page !== 'board' ? 'active' : ''} onClick={() => setDaily(false)}>
                <Gamepad2 />
                {l('Play', 'खेलें')}
              </button>
              <button className={page === 'board' ? 'active' : ''} onClick={() => openBoard('header')}>
                <Trophy />
                {l('Leaderboard', 'लीडरबोर्ड')}
              </button>
              <button onClick={() => openRules('header')}>
                <HelpCircle />
                {l('How to play', 'कैसे खेलें')}
              </button>
            </nav>
          )}
          <div className="tools">
            {v && !offline && !unconfigured && <SiteActivity lang={lang} />}
            {home && <ProfileMenu profile={profile} open={modal === 'profile'} show={show} />}
          </div>
        </div>
      </header>
      <main className="wrap">
        {browsing && (
          <OpenChallenges
            openings={openings}
            lang={lang}
            disabled={!ready || pending}
            join={(target) => joinOpen(target, 'open_matches')}
          />
        )}
        {home ? (
          page === 'board' ? (
            <>
              <div className="board-links">
                <button className="text back" onClick={() => setPage('play')}>
                  <ArrowRight />
                  {l('Back to play', 'खेलें')}
                </button>
                <DailyLeaderboard lang={lang} saveProfile={saveProfile} />
              </div>
              <Standings lang={lang} ready={ready} saveProfile={saveProfile} />
            </>
          ) : (
            <>
              {topic ? (
                <Breadcrumb topic={topic} lang={lang} />
              ) : (
                <DailyChallenge
                  lang={lang}
                  ready={ready && !pending}
                  saveProfile={saveProfile}
                  playerName={profile?.name}
                  active={page === 'daily'}
                  obscured={!!modal}
                  onActive={setDaily}
                  onSelect={chooseQuiz}
                />
              )}
              {page !== 'daily' && (
                <>
                  <div className="lobby">
                    <MatchSetup
                      intro={topic && <TopicIntro topic={topic} lang={lang} />}
                      friendsOnly={topic === 'friends'}
                      lang={lang}
                      quiz={quiz}
                      select={chooseQuiz}
                      challenge={() => {
                        setInvite(undefined)
                        show('friend')
                      }}
                      openings={openings}
                      disabled={!ready || pending}
                      unavailable={unconfigured}
                      play={(mode) =>
                        mode === 'live' && openings.some((o) => o.quiz === quiz)
                          ? joinOpen(quiz, 'home')
                          : join(mode)
                      }
                    />
                    {topic && <TopicGuide topic={topic} lang={lang} />}
                    <aside>
                      <Standings
                        lang={lang}
                        ready={ready}
                        more={() => openBoard('home_preview')}
                        saveProfile={saveProfile}
                      />
                    </aside>
                  </div>
                  <Explore topic={topic} lang={lang} />
                </>
              )}
            </>
          )
        ) : v.phase === 'queue' ? (
          <div className="panel center">
            <LoaderCircle className="spin" size={45} />
            <h2>{l('Finding an opponent', 'प्रतिद्वंद्वी की तलाश')}</h2>
            <p>
              {quizName(searchingQuiz, lang)} · {profile?.name}
            </p>
            <p className="fine">
              {l(
                'If nobody joins in 15 seconds, you’ll play a bot.',
                '15 सेकंड में कोई खिलाड़ी नहीं मिला तो बॉट से मैच होगा।',
              )}
            </p>
            <Clock time={time}>
              {(t) => {
                const elapsed = Math.min(botFallbackMs, Math.max(0, t - v.since!))
                return (
                  <>
                    <div className="search-time">
                      <span>{Math.floor(elapsed / 1000)}s</span>
                      <progress
                        aria-label={l('Search time', 'खोज का समय')}
                        max={botFallbackMs}
                        value={elapsed}
                      />
                      <span>{botFallbackMs / 1000}s</span>
                    </div>
                    {alternatives.length > 0 && elapsed >= offerDelayMs && elapsed < botFallbackMs && (
                      <OpenChallenges
                        openings={alternatives}
                        current={searchingQuiz}
                        lang={lang}
                        disabled={pending || offline}
                        join={(target) => joinOpen(target, 'queue')}
                      />
                    )}
                  </>
                )
              }}
            </Clock>
            <button className="text" disabled={pending || offline} onClick={() => send({ type: 'cancel' })}>
              {l('Cancel search', 'रद्द करें')}
            </button>
          </div>
        ) : 'id' in v ? (
          <Game
            key={v.id}
            saveProfile={() => show('account')}
            v={v}
            time={time}
            busy={pending || offline}
            send={send}
            report={report}
          />
        ) : null}
      </main>
      {home && (
        <footer className="wrap">
          <span>{siteName}</span>
          <button onClick={() => openRules('footer')}>{l('Rules & privacy', 'नियम और गोपनीयता')}</button>
          <a href="/privacy">{l('Privacy policy', 'गोपनीयता नीति')}</a>
          <button onClick={report}>{l('Feedback', 'सुझाव')}</button>
        </footer>
      )}
      {!unconfigured && (offline || (error && (error !== 'filled' || home || searching)) || notice) && (
        <div role="alert" className="toast">
          {offline
            ? l('Reconnecting…', 'फिर से जुड़ रहे हैं…')
            : notice || messages[error] || l('Try again in a moment.', 'फिर कोशिश करें।')}
        </div>
      )}
      {modal === 'friend' && ready && (
        <FriendChallenge
          key={invite}
          quiz={quiz}
          lang={lang}
          token={invite}
          onClose={() => {
            gameAnalytics?.cancelFriend()
            clearInvite()
          }}
          onStart={() => {
            clearInvite()
            send({ type: 'sync' })
          }}
        />
      )}
      {modal === 'account' && profile && (
        <Account
          lang={lang}
          profile={profile}
          onClose={() => show('')}
          onChanged={changedProfile}
          onDeleted={deletedProfile}
        />
      )}
      {modal === 'points' && profile && (
        <Dialog title={profile.name} onClose={() => show('')}>
          <div className="rules">
            <p>
              <strong>
                {profile.totalPoints} {l('all-time points', 'कुल अंक')}
              </strong>
            </p>
            <p>
              {profile.wins} {l('wins', 'जीत')} · {profile.draws} {l('draws', 'ड्रॉ')} · {profile.losses}{' '}
              {l('losses', 'हार')}
            </p>
            <p>
              {profile.account === 'guest'
                ? l(
                    'Save your profile to keep your points and daily streak across devices.',
                    'अंक और डेली स्ट्रीक रखने के लिए प्रोफ़ाइल सहेजें।',
                  )
                : l(
                    'Sign in on another device to continue with your points and daily streak.',
                    'दूसरे डिवाइस पर भी अपने अंक और डेली स्ट्रीक के साथ खेलने के लिए लॉग इन करें।',
                  )}
            </p>
            {profile.imported && (
              <>
                <h3>{l('Imported guest history', 'जोड़ा गया गेस्ट इतिहास')}</h3>
                <p>
                  {l(
                    `${profile.imported.played} matches · ${profile.imported.totalPoints} points. These stay separate from your profile totals and weekly rank.`,
                    `${profile.imported.played} मैच · ${profile.imported.totalPoints} अंक। ये प्रोफ़ाइल के कुल अंक और साप्ताहिक रैंक से अलग हैं।`,
                  )}
                </p>
              </>
            )}
            <PointRules lang={lang} />
          </div>
        </Dialog>
      )}
      {modal === 'rules' && (
        <Dialog title={l('How to play', 'कैसे खेलें')} onClose={() => show('')}>
          <div className="rules">
            <h3>{l('The Big Ten', 'द बिग टेन')}</h3>
            <p>
              {l(
                'Everyone gets the same ten Bollywood questions, from easy to expert. Play once a day and finish by midnight IST to keep your streak. There’s no countdown. Only time spent answering counts. Take breaks between questions or go back home to pause.',
                'सबको रोज़ बॉलीवुड के वही दस सवाल मिलते हैं, आसान से लेकर विशेषज्ञ स्तर तक। रोज़ एक बार खेलें और रात 12 बजे (IST) तक पूरा करके स्ट्रीक बनाए रखें। कोई उलटी गिनती नहीं है। सिर्फ़ जवाब देने का समय जुड़ता है। सवालों के बीच या होम पर जाकर ब्रेक लें।',
              )}
            </p>
            <p>
              {l(
                'Sign in to appear on the daily leaderboard. More correct answers always win. Faster times break ties, and identical scores and times share a rank. Check back tomorrow for your final rank. Weekly match points stay separate.',
                'डेली लीडरबोर्ड पर दिखने के लिए लॉग इन करें। ज़्यादा सही जवाब हमेशा जीतते हैं। बराबर स्कोर पर कम समय लेने वाला आगे रहता है। स्कोर और समय दोनों बराबर हों तो रैंक भी एक ही है। कल अपनी अंतिम रैंक देखें। साप्ताहिक मैच के अंक अलग हैं।',
              )}
            </p>
            <h3>{l('Challenge a friend', 'दोस्त को चुनौती दें')}</h3>
            <p>
              {l(
                'Share your private link on WhatsApp. It lasts ten minutes. Both players should keep the room open. The host starts the match once a friend accepts. Live points and limits apply.',
                'WhatsApp पर अपना निजी लिंक भेजें। यह 10 मिनट चलेगा। दोनों खिलाड़ी कमरा खुला रखें। दोस्त के जुड़ने पर होस्ट मैच शुरू करेगा। लाइव अंक और सीमाएँ लागू हैं।',
              )}
            </p>
            <h3>{l('Head-to-head matches', 'आमने-सामने मैच')}</h3>
            <p>
              {l(
                'Tap Join next to a quiz to play someone who’s waiting. Or choose your own quiz and play a bot or search for a player. You can switch to another open match while you wait. After 15 seconds without a match, a bot steps in.',
                'किसी खिलाड़ी के साथ जुड़ने के लिए उसकी क्विज़ के आगे खेलें दबाएँ। या अपनी क्विज़ चुनकर बॉट से खेलें या खिलाड़ी खोजें। इंतज़ार में दूसरा खुला मैच चुन सकते हैं। 15 सेकंड में कोई न मिला तो बॉट खेलेगा।',
              )}
            </p>
            <p>
              {l(
                'Questions are in English. Tap an answer or press 1–4. Both players get five questions with 20s each in Trivia or 25s in Mental Maths.',
                'सवाल अंग्रेज़ी में हैं। टैप करें या 1–4 दबाएँ। दोनों खिलाड़ियों को पाँच सवाल मिलते हैं। हर सवाल के लिए ट्रिविया में 20 सेकंड और गणित में 25 सेकंड हैं।',
              )}
            </p>
            <p>
              {l(
                `In Maths Sprint, solve as many as you can in ${sprintMs / 1000}s. A wrong answer pauses you for ${wrongPauseMs / 1000}s.`,
                'गणित स्प्रिंट में 60 सेकंड में जितने हो सकें हल करें। गलत जवाब पर 3 सेकंड की रोक है।',
              )}
            </p>
            <p>
              {l(
                'Each correct answer scores 100, plus 10 within 5s or 5 within 10s. Most correct wins. Speed bonuses break ties, then the time taken for correct answers. Within half a second, it’s a draw.',
                'हर सही जवाब के 100 अंक, 5 सेकंड में 10 या 10 सेकंड में 5 अतिरिक्त अंक। ज़्यादा सही जवाब जीतते हैं। बराबरी पर तेज़ी के अंक, फिर सही जवाबों का कम समय जीतता है। आधे सेकंड तक के अंतर पर ड्रॉ।',
              )}
            </p>
            <PointRules lang={lang} />
            <h3>{l('Privacy', 'गोपनीयता')}</h3>
            <p>
              {l(
                'A 30-day cookie remembers this browser. Guests get an automatic name and can lose progress when cookies expire or are cleared. Anyone with a private invite link can see the players’ game names.',
                '30 दिन की कुकी इस ब्राउज़र को पहचानती है। गेस्ट को अपने आप नाम मिलता है। कुकी हटने या उसकी अवधि खत्म होने पर गेस्ट की प्रगति खो सकती है। निजी लिंक पाने वाले खिलाड़ियों के गेम वाले नाम देख सकते हैं।',
              )}
            </p>
            <p>
              {l(
                'If you connect Google, we keep your Google ID and email private. For new profiles, we fill in your Google name when available. You can edit or clear it before saving. Leaderboards show your display name or, if blank, your username. Your username replaces your guest name in new matches and invitations. You choose whether to show a name on a shared scorecard. Password accounts store hashes of the password and recovery code until you connect Google.',
                'Google जोड़ने पर हम आपका Google आईडी और ईमेल निजी रखते हैं। नई प्रोफ़ाइल में हम Google से मिला नाम भर देते हैं। सहेजने से पहले आप इसे बदल या मिटा सकते हैं। लीडरबोर्ड पर चुना हुआ नाम दिखता है। नाम खाली छोड़ने पर यूज़रनेम दिखेगा। नए मैच और निमंत्रण में गेस्ट नाम की जगह आपका यूज़रनेम दिखता है। शेयर कार्ड पर नाम दिखे या नहीं, आप चुनते हैं। पासवर्ड वाले खाते में Google जोड़ने तक पासवर्ड और रिकवरी कोड के हैश रखे जाते हैं।',
              )}
            </p>
            <p>
              {l(
                'We store gameplay, language, reports and usage events. We use Google Tag Manager and Mixpanel. Mixpanel uses a random browser ID to measure visits, referring sites, campaigns and gameplay, and estimates country, state and city from your IP.',
                'हम खेल, भाषा, रिपोर्ट और उपयोग के आँकड़े रखते हैं। हम Google Tag Manager और Mixpanel का इस्तेमाल करते हैं। Mixpanel रैंडम ब्राउज़र आईडी से विज़िट, रेफ़रल, अभियान और खेल के आँकड़े मापता है। आईपी से देश, राज्य और शहर का अनुमान लगता है।',
              )}
            </p>
            <p>
              {l(
                'Deleting your profile removes its sign-in details, sessions, imported profiles, reports and private usage events, and resets your analytics ID. Past match records, game names and Mixpanel events can remain.',
                'प्रोफ़ाइल हटाने पर उसकी लॉग इन जानकारी, सत्र, जोड़ी गई प्रोफ़ाइल, रिपोर्ट और निजी उपयोग के आँकड़े हटते हैं और एनालिटिक्स आईडी बदलती है। पुराने मैच, खेल के नाम और Mixpanel के आँकड़े रह सकते हैं।',
              )}
            </p>
            <a href="/privacy" target="_blank" rel="noopener noreferrer">
              {l('Privacy policy', 'गोपनीयता नीति')}
            </a>
            {profile && profile.account !== 'guest' ? (
              <button className="text" onClick={() => show('account')}>
                {l('Manage or delete account', 'खाता प्रबंधित करें या हटाएँ')}
              </button>
            ) : (
              <button className="text" onClick={reset}>
                {l('Delete guest profile', 'प्रोफ़ाइल हटाएँ')}
              </button>
            )}
          </div>
        </Dialog>
      )}
      {modal === 'report' && (
        <Dialog title={l('Send feedback', 'सुझाव भेजें')} onClose={() => show('')}>
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const comment = new FormData(e.currentTarget).get('comment')
              const r = await fetch('/api/report', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ comment, round }),
              }).catch(() => null)
              if (r?.ok) {
                show('')
                notify(l('Feedback received', 'सुझाव मिला'))
              } else notify(l('Please try again.', 'फिर कोशिश करें।'))
            }}
          >
            <textarea
              maxLength={500}
              name="comment"
              required
              placeholder={l(
                'What went wrong? Leave out personal details.',
                'क्या समस्या आई? निजी जानकारी न लिखें।',
              )}
            />
            <button className="primary">
              <CheckCircle2 />
              {l('Submit', 'भेजें')}
            </button>
          </form>
        </Dialog>
      )}
    </>
  )
}

function PointRules({ lang }: { lang: Lang }) {
  const l = labels(lang)
  const { perPair, perPlayer } = dailyRankedLimits
  return (
    <>
      <h3>{l('Personal points', 'व्यक्तिगत अंक')}</h3>
      <p>
        {l(
          'Get at least one answer right to earn profile points. Eligible matches count toward weekly rankings for members.',
          'प्रोफ़ाइल अंक पाने के लिए कम से कम एक सही जवाब दें। सदस्यों के पात्र मैच साप्ताहिक रैंकिंग में गिने जाते हैं।',
        )}
      </p>
      <table>
        <thead>
          <tr>
            <th>{l('Match', 'मैच')}</th>
            <th>{l('Win', 'जीत')}</th>
            <th>{l('Draw', 'ड्रॉ')}</th>
            <th>{l('Loss', 'हार')}</th>
          </tr>
        </thead>
        <tbody>
          {(['live', 'bot'] as const).map((mode) => (
            <tr key={mode}>
              <td>{mode === 'live' ? l('Live', 'लाइव') : l('Bot', 'बॉट')}</td>
              <td>+{matchAwards[mode].win}</td>
              <td>+{matchAwards[mode].draw}</td>
              <td>+{matchAwards[mode].loss}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        {l(
          `Both players must answer at least once and finish. Up to ${perPlayer} matches per day count, including up to ${perPair} against the same person. Limits reset at midnight IST. Repeated exits pause live play. Weekly ranks reset on Monday. All-time points stay with you.`,
          `दोनों खिलाड़ियों को कम से कम एक जवाब देकर मैच पूरा करना होगा। रोज़ ${perPlayer} मैच तक गिने जाते हैं, एक खिलाड़ी के खिलाफ अधिकतम ${perPair}। सीमा रात 12 बजे (IST) पर फिर शुरू होती है। बार-बार छोड़ने पर लाइव खेल रुकता है। सोमवार को रैंकिंग नई होती है। कुल अंक आपके रहते हैं।`,
        )}
      </p>
    </>
  )
}
