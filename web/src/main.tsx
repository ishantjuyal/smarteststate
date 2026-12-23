import { useState, useEffect, useRef, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  ChevronDown,
  Check,
  Globe2,
  MapPin,
  Gamepad2,
  Trophy,
  HelpCircle,
  Search,
  X,
  LoaderCircle,
  Shield,
  Hourglass,
  Share2,
  Copy,
  Timer,
  Flag,
  LockKeyhole,
  RotateCcw,
  BookOpen,
  Bot,
  Brain,
  Calculator,
  Shuffle,
  Play,
  Zap,
  CheckCircle2,
  Users,
  type LucideIcon,
} from 'lucide-react'
import {
  dailyRankedLimits,
  durations,
  basePoints,
  points,
  sprintMs,
  wrongPauseMs,
  quizzes,
  offerDelayMs,
  botFallbackMs,
  type Opening,
  rankingScopes,
  isQuiz,
  type Quiz,
  type RankingScope,
  qualification,
  teams,
  type Lang,
  type Board,
  type Standing,
  type MatchView,
  type Action,
  type Reason,
} from '../../shared/game'
import { useGame, track } from './useGame'
import { useOpenMatches } from './useOpenMatches'
import { resetAnalytics, trackEvent } from './analytics'
import { gameAnalytics } from './gameAnalytics'
import { SiteActivity } from './SiteActivity'
import '@fontsource-variable/nunito'
import './style.css'

const labels = (lang: Lang) => (en: string, hi: string) => (lang === 'hi' ? hi : en)
const name = (team: string, lang: Lang) => teams[team]?.[lang === 'hi' ? 1 : 0] || team
const seconds = (ms: number) => (ms / 1000).toFixed(2) + 's'
const percent = (n?: number) => (n == null ? '—' : n.toFixed(1) + '%')
function quizName(quiz: RankingScope, lang: Lang, showDuration = true) {
  const l = labels(lang)
  return {
    overall: l('Overall', 'समग्र'),
    maths: l('Maths', 'गणित'),
    sprint: l('Maths Sprint', 'गणित स्प्रिंट') + (showDuration ? l(' · 60s', ' · 60 सेकंड') : ''),
    gk: l('India Trivia', 'भारत ट्रिविया'),
    mixed: l('Mixed', 'मिश्रित'),
  }[quiz]
}
function joinLabel(quiz: Quiz, lang: Lang) {
  const label = quizName(quiz, lang)
  return lang === 'hi' ? label + ' खेलें' : 'Join ' + label
}
function QuizPicker<T extends RankingScope>({
  choices,
  quiz,
  lang,
  select,
  disabled,
  openings,
}: {
  choices: readonly T[]
  quiz: T
  lang: Lang
  select: (q: T) => void
  disabled?: boolean
  openings?: Opening[]
}) {
  const l = labels(lang)
  return (
    <div className="quizzes" role="group" aria-label={labels(lang)('Quiz category', 'क्विज़ श्रेणी')}>
      {choices.map((q) => {
        const waiting = openings?.find((o) => o.quiz === q)?.waiting
        const label = quizName(q, lang)
        const Icon: LucideIcon = {
          overall: Trophy,
          maths: Calculator,
          sprint: Zap,
          gk: BookOpen,
          mixed: Shuffle,
        }[q]
        return (
          <button
            type="button"
            key={q}
            aria-label={label}
            aria-describedby={openings ? 'format-' + q : undefined}
            aria-pressed={q === quiz}
            disabled={disabled}
            onClick={() => select(q)}
          >
            <Icon aria-hidden="true" />
            <span>
              {label}
              {openings && (
                <small id={'format-' + q} className={waiting ? 'waiting-count' : undefined}>
                  {waiting
                    ? l(waiting + ' waiting', waiting + ' इंतज़ार में')
                    : q === 'sprint'
                      ? l('Race the clock', 'समय से दौड़')
                      : l('5 questions', '5 सवाल')}
                </small>
              )}
            </span>
          </button>
        )
      })}
    </div>
  )
}
function RankRule({ lang, minimum = qualification }: { lang: Lang; minimum?: Board['qualification'] }) {
  return lang === 'hi' ? (
    <>
      पहले रैंक वाले मैच से टीम को <strong>अस्थायी</strong> रैंक मिलती है। एक ही सप्ताह में कम से कम{' '}
      <strong>{minimum.players} अलग-अलग खिलाड़ी</strong> और <strong>{minimum.matches} रैंक वाले मैच</strong>{' '}
      होने पर टीम <strong className="qualified">क्वालिफ़ाइड</strong> हो जाती है।
    </>
  ) : (
    <>
      A team starts as <strong>Provisional</strong> after its first ranked match. It becomes{' '}
      <strong className="qualified">Qualified</strong> with at least{' '}
      <strong>{minimum.players} different players</strong> and{' '}
      <strong>{minimum.matches} ranked matches</strong> in the same week.
    </>
  )
}

function RankingGuide({ lang, board, full }: { lang: Lang; board: Board; full: boolean }) {
  const l = labels(lang)
  const { players, matches } = board.qualification
  const rules = (
    <p className="rank-rule">
      <RankRule lang={lang} minimum={board.qualification} />{' '}
      {l(
        'Qualified teams always rank above provisional teams, even with a lower adjusted score.',
        'स्कोर कम होने पर भी क्वालिफ़ाइड टीमें अस्थायी रैंक वाली टीमों से ऊपर रहती हैं।',
      )}
    </p>
  )
  return (
    <div className="rank-guide">
      {full && rules}
      <details>
        <summary>
          <HelpCircle aria-hidden="true" />
          {l('How rankings work', 'रैंकिंग कैसे तय होती है')}
          <ChevronDown aria-hidden="true" />
        </summary>
        <div>
          {!full && rules}
          <p>
            {l(
              `For example, a team with ${matches + 1} ranked matches from ${players - 2} players still needs 2 more players. It qualifies automatically once both play a ranked match. All earlier ranked matches from that week count.`,
              `मिसाल के लिए, अगर ${players - 2} खिलाड़ियों ने ${matches + 1} रैंक वाले मैच खेले हैं, तो टीम को अभी 2 और खिलाड़ी चाहिए। दोनों के रैंक वाला मैच खेलते ही टीम अपने आप क्वालिफ़ाई कर जाती है। उस सप्ताह के पहले के सभी रैंक वाले मैच भी गिने जाते हैं।`,
            )}
          </p>
          <p>
            {l(
              'Within each group, higher adjusted scores rank first. A draw counts as half a win. The adjustment keeps scores closer to 50% when a team has played only a few matches. Win % counts wins only.',
              'हर समूह में ज़्यादा स्कोर वाली टीम ऊपर रहती है। ड्रॉ आधी जीत के बराबर है। कम मैच खेलने वाली टीम का स्कोर 50% के करीब रखा जाता है। जीत प्रतिशत में सिर्फ़ जीत गिनी जाती हैं।',
            )}
          </p>
          <p>
            {board.quiz === 'overall'
              ? l(
                  'Overall combines all four quizzes and counts each player once per team.',
                  'समग्र रैंकिंग में चारों क्विज़ के मैच जुड़ते हैं। हर खिलाड़ी अपनी टीम के लिए एक ही बार गिना जाता है।',
                )
              : l(
                  'Only ranked matches in this quiz count here.',
                  'यहाँ सिर्फ़ इसी क्विज़ के रैंक वाले मैच गिने जाते हैं।',
                )}{' '}
            {l(
              'Rankings reset every Monday at 00:00 IST.',
              'हर सोमवार रात 12 बजे (IST) नई रैंकिंग शुरू होती है।',
            )}
          </p>
        </div>
      </details>
    </div>
  )
}

function Clock({ time, children }: { time: () => number; children: (t: number) => ReactNode }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => tick((x) => x + 1), 100)
    return () => clearInterval(id)
  }, [])
  return children(time())
}
function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    el.querySelector('input')?.focus()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
    >
      <div className="modal">
        <div className="row">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={onClose}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
function TeamBadge({ code }: { code: string }) {
  const hue = (code.charCodeAt(0) * 71 + code.charCodeAt(1) * 37) % 360
  return (
    <span className="badge" aria-hidden="true" style={{ backgroundColor: `hsl(${hue} 77% 76%)` }}>
      {code}
    </span>
  )
}

function Standings({
  chosen,
  lang,
  more,
  unconfigured,
}: {
  lang: Lang
  chosen: string
  more?: () => void
  unconfigured: boolean
}) {
  const l = labels(lang)
  const full = !more
  const [quiz, select] = useState<RankingScope>('overall')
  const overall = quiz === 'overall'
  const [previous, setPrevious] = useState(false)
  const [board, setBoard] = useState<Board>()
  const [failed, fail] = useState(false)
  useEffect(() => {
    if (unconfigured) return
    let alive = true
    async function get() {
      try {
        const r = await fetch('/api/rankings?quiz=' + quiz + (previous ? '&season=previous' : ''), {
          signal: AbortSignal.timeout(9000),
        })
        if (!r.ok) throw Error()
        const data = await r.json()
        if ((data.quiz ?? 'mixed') !== quiz) throw Error()
        if (alive) {
          setBoard(data)
          fail(false)
        }
      } catch {
        if (alive) fail(true)
      }
    }
    get()
    const timer = setInterval(() => {
      if (!document.hidden) get()
    }, 30000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [previous, unconfigured, quiz])
  const rows = board?.rows || []
  const sorted = [
    ...rows.map((r) => r.team),
    ...Object.keys(teams).filter((t) => !rows.find((r) => r.team === t)),
  ]
  const preview = rows.slice(0, 3).map((r) => r.team)
  if (chosen && !preview.includes(chosen)) preview.push(chosen)
  const status = (r: Standing) => (r.qualified ? l('Qualified', 'क्वालिफ़ाइड') : l('Provisional', 'अस्थायी'))
  const participation = (r?: Standing) =>
    `${r?.players ?? 0} ${l(r?.players === 1 ? 'player' : 'players', 'खिलाड़ी')} · ${r?.played ?? 0} ${l(r?.played === 1 ? 'match' : 'matches', 'मैच')}`
  const columns = {
    wins: l('Wins', 'जीत'),
    losses: l('Losses', 'हार'),
    draws: l('Draws', 'ड्रॉ'),
    winPercentage: l('Win %', 'जीत %'),
    score: l('Adjusted', 'स्कोर'),
    maths: l('Maths', 'गणित'),
    gk: l('Trivia', 'ट्रिविया'),
    logic: l('Logic', 'तर्क'),
  }
  const categories: (keyof Standing['accuracy'])[] = overall
    ? []
    : quiz === 'mixed'
      ? ['maths', 'gk', 'logic']
      : [quiz === 'sprint' ? 'maths' : quiz]
  const accuracyLabel = (key: keyof Standing['accuracy']) =>
    quiz === 'mixed' ? columns[key] : l('Accuracy', 'सटीकता')
  return (
    <section className={'standings ' + (full ? 'expanded' : '')}>
      <div className="row boardhead">
        <h2>
          <Trophy />
          {full ? l('State rankings', 'राज्य रैंकिंग') : l('Overall rankings', 'समग्र रैंकिंग')}
        </h2>
        {full ? (
          <select
            value={Number(previous)}
            onChange={(e) => {
              setBoard(undefined)
              setPrevious(e.target.value === '1')
            }}
            aria-label="Season"
          >
            <option value="0">{l('This week', 'इस सप्ताह')}</option>
            <option value="1">{l('Last week', 'पिछले सप्ताह')}</option>
          </select>
        ) : (
          <button onClick={more} className="text">
            {l('All 36 teams', 'सभी टीमें')} <ArrowRight />
          </button>
        )}
      </div>
      {!full && (
        <small className="board-quiz">
          {l('This week · All four quizzes', 'इस सप्ताह · सभी चार क्विज़')}
        </small>
      )}
      {full && (
        <QuizPicker
          choices={rankingScopes}
          quiz={quiz}
          lang={lang}
          select={(q) => {
            if (q !== quiz) {
              setBoard(undefined)
              fail(false)
              select(q)
            }
          }}
        />
      )}
      {unconfigured ? (
        <p>
          {l('Standings will appear when the game server is connected.', 'सर्वर जुड़ने पर रैंकिंग दिखेगी।')}
        </p>
      ) : failed ? (
        <p>{l('Unable to load standings. Retrying…', 'रैंकिंग फिर से लोड हो रही है…')}</p>
      ) : !board ? (
        <p>…</p>
      ) : (
        <>
          {!full && preview.length > 0 && (
            <ul className="leaders">
              {preview.map((t) => {
                const r = rows.find((r) => r.team === t)
                return (
                  <li key={t} className={t === chosen ? 'mine' : ''}>
                    <b className="place">{r?.rank ? '#' + r.rank : '—'}</b>
                    <TeamBadge code={t} />
                    <div>
                      <strong>{name(t, lang)}</strong>
                      {t === chosen && <span className="you">{l('You', 'आप')}</span>}
                      <small>
                        {r && <span className={r.qualified ? 'qualified' : ''}>{status(r)}</span>}
                        <span className="leader-counts">{participation(r)}</span>
                      </small>
                    </div>
                    <div className="leader-score">
                      <b>{r ? percent(r.score) : l('Unranked', 'बिना रैंक')}</b>
                      {r && <small>{columns.score}</small>}
                    </div>
                    <small className="leader-record">
                      {columns.wins} {r?.wins ?? 0} · {columns.losses} {r?.losses ?? 0} · {columns.draws}{' '}
                      {r?.draws ?? 0} · {l('Win rate', 'जीत दर')} {percent(r?.winPercentage)}
                    </small>
                  </li>
                )
              })}
            </ul>
          )}
          {full && (
            <p className="season">
              {l('Week of', 'सप्ताह शुरू')} {board.season} · IST
              {overall && l(' · All four quizzes', ' · सभी चार क्विज़')}
            </p>
          )}
          <RankingGuide lang={lang} board={board} full={full} />
          {full && (
            <div className="scroll">
              <table aria-label={l('State rankings', 'राज्य रैंकिंग')}>
                <thead>
                  <tr>
                    <th aria-label={l('Rank', 'रैंक')}>#</th>
                    <th>{l('Team', 'टीम')}</th>
                    <th>{l('Players', 'खिलाड़ी')}</th>
                    <th>{l('Matches', 'मैच')}</th>
                    {(['wins', 'losses', 'draws', 'winPercentage', 'score'] as const).map((key) => (
                      <th key={key}>{columns[key]}</th>
                    ))}
                    {categories.map((key) => (
                      <th key={key}>{accuracyLabel(key)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((t) => {
                    const r = rows.find((r) => r.team === t)
                    return (
                      <tr key={t} className={chosen === t ? 'mine' : ''} data-active={!!r}>
                        <td className="place">{r?.rank ?? '—'}</td>
                        <td className="team-cell">
                          <span className="teamname">
                            <TeamBadge code={t} />
                            <span>
                              <strong>{name(t, lang)}</strong>
                              {r && <small className={r.qualified ? 'qualified' : ''}>{status(r)}</small>}
                            </span>
                          </span>
                          {r && <small className="mobile-counts">{participation(r)}</small>}
                        </td>
                        <td className="count">{r?.players ?? 0}</td>
                        <td className="count">{r?.played ?? 0}</td>
                        {(['wins', 'losses', 'draws'] as const).map((k) => (
                          <td key={k} className="record" data-label={columns[k]}>
                            {r?.[k] ?? 0}
                          </td>
                        ))}
                        <td className="record" data-label={columns.winPercentage}>
                          {percent(r?.winPercentage)}
                        </td>
                        <td className="adjusted" data-label={columns.score}>
                          {percent(r?.score)}
                        </td>
                        {categories.map((k) => (
                          <td key={k} className="accuracy" data-label={accuracyLabel(k)}>
                            {r ? r.accuracy[k] + '%' : '—'}
                          </td>
                        ))}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      <p className="fine">
        {l(
          'Ranks reflect the players who took part. They say nothing about the intelligence of a state’s population.',
          'रैंक सिर्फ़ भाग लेने वाले खिलाड़ियों का प्रदर्शन दिखाती हैं। ये किसी राज्य के लोगों की बुद्धिमत्ता का माप नहीं हैं।',
        )}
      </p>
    </section>
  )
}
function Game({
  v,
  send,
  time,
  busy,
  report,
}: {
  v: MatchView
  send: (a: Action) => void
  time: () => number
  busy: boolean
  report: () => void
}) {
  const { lang, question, solution, teams: ids, scores } = v
  const l = labels(lang)
  const [copied, setCopied] = useState(false)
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
  const pts = l('pts', 'अंक')
  const cat = {
    maths: l('Mental maths', 'गणित'),
    gk: l('India Trivia', 'भारत ट्रिविया'),
    logic: l('Logic', 'तर्क'),
  }
  const reason: Record<Reason, string> = {
    ranked: l('Counts towards your state’s rank', 'आपकी टीम के लिए गिना गया'),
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
  async function share() {
    track('share_clicked', lang, ids[0], v.mode)
    trackEvent('share_clicked', { quiz: v.quiz, mode: v.mode, language: lang })
    const url = location.origin + '/?ref=match&quiz=' + v.quiz
    const text =
      (practice
        ? name(ids[0], lang) + ' ' + scores[0].correct + (sprint ? l(' correct', ' सही') : '/5')
        : name(ids[0], lang) +
          ' ' +
          scores[0].correct +
          '–' +
          scores[1].correct +
          ' ' +
          name(ids[1], lang) +
          (bot ? l(' (bot)', ' (बॉट)') : '')) +
      ' · ' +
      (sprint ? l('Maths Sprint', 'गणित स्प्रिंट') : quizName(v.quiz, lang)) +
      (hasPoints ? ' · ' + points(scores[0]) + ' ' + pts : '') +
      ' · ' +
      Math.round(v.elapsed / 1000) +
      's · ' +
      reason[v.reason!] +
      '\n' +
      l('Play for your state on Smartest State!', 'Smartest State पर अपने राज्य के लिए खेलें!')
    try {
      if (navigator.share) await navigator.share({ title: 'Smartest State', text, url })
      else {
        await navigator.clipboard.writeText(text + ' ' + url)
        setCopied(true)
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError')
        prompt(l('Copy your result', 'नतीजा कॉपी करें'), text + ' ' + url)
    }
  }
  const matchup = (
    <div className="matchup">
      {ids.map((t, i) => (
        <div key={i}>
          <small>{i === 0 ? l('You', 'आप') : rival}</small>
          <strong>{name(t, lang)}</strong>
          <b>
            {hasPoints ? (
              <>
                {points(scores[i])} <span className="points-unit">{pts}</span>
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
        <Trophy size={48} color="#ef681e" />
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
            <p>{reason[v.reason!]}</p>
            <button className="secondary" onClick={share}>
              {copied ? <Copy /> : <Share2 />}
              {copied ? l('Result copied', 'कॉपी किया') : l('Share result', 'नतीजा शेयर करें')}
            </button>
          </>
        ) : (
          <p>
            {l(
              'One player left or didn’t connect. No points awarded.',
              'एक खिलाड़ी नहीं जुड़ सका या चला गया। कोई अंक नहीं मिले।',
            )}
          </p>
        )}
        <button
          className="primary"
          disabled={busy}
          onClick={() => {
            const mode = bot || practice ? 'bot' : 'live'
            gameAnalytics?.play({
              quiz: v.quiz,
              language: lang,
              mode,
              entry_point: 'replay',
              needs_team: false,
              is_open_match: false,
            })
            send({ type: 'join', team: ids[0], lang, mode, quiz: v.quiz })
          }}
        >
          <RotateCcw />
          {bot || practice ? l('Play solo again', 'फिर अकेले खेलें') : l('Play again', 'फिर खेलें')}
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
            ? l('Unranked match', 'बिना रैंक का मैच')
            : practice
              ? l('Practice', 'अभ्यास')
              : v.mode === 'recorded'
                ? l('Recorded challenge', 'रिकॉर्ड मुकाबला')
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
                          +{v.sprint.lastPoints} {pts}{' '}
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
                        +{solution.earned} {pts}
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
function OpenOffer({
  opening,
  current,
  lang,
  disabled,
  join,
}: {
  opening: Opening
  current: Quiz
  lang: Lang
  disabled: boolean
  join: (target: Quiz) => void
}) {
  const l = labels(lang)
  const target = quizName(opening.quiz, lang, false)
  const source = quizName(current, lang, false)
  return (
    <div className="open-offer">
      <strong role="status">
        {l(`${opening.waiting} waiting in ${target}`, `${target} में ${opening.waiting} इंतज़ार में`)}
      </strong>
      <p>{l(`Your ${source} search stays active.`, `${source} में आपकी खोज जारी है।`)}</p>
      <button className="primary" disabled={disabled} onClick={() => join(opening.quiz)}>
        {joinLabel(opening.quiz, lang)}
      </button>
    </div>
  )
}
function App() {
  const { view: v, send, error, pending, offline, unconfigured, time, suggestion } = useGame()
  const [lang, language] = useState<Lang>(localStorage.getItem('lang') === 'hi' ? 'hi' : 'en')
  const [team, choose] = useState('')
  const [switchTo, setSwitchTo] = useState('')
  const [quiz, selectQuiz] = useState<Quiz>(() => {
    const linked = new URLSearchParams(location.search).get('quiz')
    const saved = localStorage.getItem('quiz')
    return isQuiz(linked) ? linked : isQuiz(saved) ? saved : 'maths'
  })
  // A one-off switch during a live search must leave the preferred quiz alone.
  useEffect(() => {
    localStorage.setItem('quiz', quiz)
  }, [quiz])
  const [page, setPage] = useState('play')
  const [modal, show] = useState('')
  const [search, filter] = useState('')
  const [round, setRound] = useState<number>()
  const [notice, notify] = useState('')
  const landed = useRef(false)
  useEffect(() => {
    trackEvent('site_visited', { quiz, language: lang })
  }, [])
  useEffect(() => {
    if (v && home && !landed.current) {
      landed.current = true
      track('landing_view', lang, locked || '')
      if (new URLSearchParams(location.search).has('ref')) track('referred_visit', lang)
    }
  }, [v])
  const l = labels(lang)
  const home = !v || v.phase === 'home'
  const locked = v && 'team' in v ? v.team : null
  const canSwitch = !!(v?.phase === 'home' && v.canSwitch)
  const chosen = locked || team || suggestion
  const detected = !locked && !team && !!suggestion
  const searching = v?.phase === 'queue'
  const searchingQuiz = (searching && v.quiz) || quiz
  const openings = useOpenMatches(
    !offline && !modal && (searching || (v?.phase === 'home' && page === 'play')) ? chosen : '',
    searching ? v.since! : 0,
    error === 'filled',
  )
  const available = openings.some((o) => o.quiz === quiz)
  const alternate = openings.find((o) => o.quiz !== searchingQuiz)
  const messages: Record<string, string> = {
    filled: searching
      ? l(
          `That spot just filled. Still looking in ${quizName(searchingQuiz, lang, false)}.`,
          `वह मैच भर गया। ${quizName(searchingQuiz, lang, false)} में आपकी खोज जारी है।`,
        )
      : l(
          'That spot just filled. Tap Play live to start a search.',
          'वह मैच भर गया। खोज शुरू करने के लिए लाइव खेलें दबाएँ।',
        ),
    connection: l(
      'Could not connect to the game. Please try again.',
      'मैच से जुड़ नहीं पाए। फिर कोशिश करें।',
    ),
    stale: l('Answer too late or already locked.', 'समय समाप्त या जवाब पहले से दर्ज है।'),
    retry: l('Could not save. Please try again.', 'कृपया फिर कोशिश करें।'),
    cooldown: l('Too many early exits. Try again in a minute.', 'एक मिनट बाद फिर कोशिश करें।'),
    locked: l(
      'Your weekly team changed. We’ve refreshed your selection.',
      'इस सप्ताह की तय टीम फिर से चुन ली गई है। अब खेल सकते हैं।',
    ),
    slow: l('Please wait a few seconds.', 'कुछ सेकंड रुकें।'),
  }
  const report = () => {
    setRound(v && 'round' in v ? v.round : undefined)
    show('report')
  }
  useEffect(() => {
    document.documentElement.lang = lang
    localStorage.setItem('lang', lang)
  }, [lang])
  useEffect(() => {
    if (!home) {
      setPage('play')
      if (modal !== 'report') show('')
    }
  }, [v?.phase])
  useEffect(() => {
    if (notice) {
      const id = setTimeout(() => notify(''), 4000)
      return () => clearTimeout(id)
    }
  }, [notice])
  function pick() {
    filter('')
    show('teams')
  }
  function joinOpen(target: Quiz) {
    gameAnalytics?.play({
      quiz: target,
      language: lang,
      mode: 'live',
      entry_point: searching ? 'queue' : 'home',
      needs_team: false,
      is_open_match: true,
    })
    send({
      type: 'joinOpen',
      team: chosen,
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
      needs_team: !chosen,
      is_open_match: false,
    })
    if (!chosen) {
      filter('')
      show(mode === 'bot' ? 'solo' : 'teams')
      return
    }
    send({ type: 'join', team: chosen, lang, mode, quiz })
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
    const res = await fetch('/api/session', { method: 'DELETE' })
    if (res.ok) {
      localStorage.removeItem('lang')
      localStorage.removeItem('quiz')
      gameAnalytics?.clear()
      await resetAnalytics()
      location.reload()
    } else notify(l('Finish your match first.', 'पहले मैच पूरा करें।'))
  }
  return (
    <>
      <header>
        <div className="wrap nav">
          <div className="identity">
            <button className="brand" disabled={!home} onClick={() => setPage('play')}>
              <span className="crest">
                <Shield size={39} fill="currentColor" />
                <Zap size={19} fill="currentColor" />
              </span>
              <span>
                Smartest<span className="brand-accent"> State</span>
              </span>
            </button>
            {v && !offline && !unconfigured && <SiteActivity lang={lang} />}
          </div>
          {home && (
            <nav>
              {[
                ['play', <Gamepad2 />, l('Play', 'खेलें')],
                ['board', <Trophy />, l('Rankings', 'रैंकिंग')],
                ['rules', <HelpCircle />, l('How to play', 'कैसे खेलें')],
              ].map(([key, icon, label]) => (
                <button
                  key={String(key)}
                  className={page === key ? 'active' : ''}
                  onClick={() => {
                    if (key === 'rules') {
                      trackEvent('rules_viewed', { entry_point: 'header', language: lang })
                      show('rules')
                    } else {
                      if (key === 'board' && page !== 'board')
                        trackEvent('rankings_viewed', { entry_point: 'header', language: lang })
                      setPage(String(key))
                    }
                  }}
                >
                  {icon}
                  {label}
                </button>
              ))}
            </nav>
          )}
          <label className="language">
            <Globe2 />
            <select
              aria-label="Language"
              disabled={!home}
              value={lang}
              onChange={(e) => language(e.target.value as Lang)}
            >
              <option value="en">English</option>
              <option value="hi">हिन्दी</option>
            </select>
            <ChevronDown />
          </label>
        </div>
      </header>
      <main className="wrap">
        {home ? (
          page === 'board' ? (
            <Standings chosen={chosen} unconfigured={unconfigured} lang={lang} />
          ) : (
            <>
              <section className="hero">
                <div className="doodles" aria-hidden="true" />
                <div className="intro">
                  <div className="eyebrow">
                    <span className="flag">✺</span>
                    {l('India Championship', 'भारत चैंपियनशिप')}
                  </div>
                  <h1>
                    {l('Which is India’s', 'भारत का सबसे')}
                    <br />
                    <em>{l('smartest state?', 'होशियार राज्य कौन सा है?')}</em>
                  </h1>
                  <p className="tag">
                    {quiz === 'sprint'
                      ? l(
                          'One minute. Two players. How many can you solve?',
                          'एक मिनट। दो खिलाड़ी। आप कितने सवाल हल करेंगे?',
                        )
                      : quiz === 'gk'
                        ? l(
                            'From IPL grounds to rivers, how well do you know India?',
                            'आईपीएल के मैदानों से नदियों तक, आप भारत को कितना जानते हैं?',
                          )
                        : l(
                            'Five questions. Two players. One state to represent.',
                            'पाँच सवाल अंग्रेज़ी में। दो खिलाड़ी। अपनी टीम के लिए खेलें।',
                          )}
                  </p>
                </div>
                <div className="actions">
                  <button
                    className="selectteam"
                    disabled={(!!locked && !canSwitch) || pending}
                    onClick={pick}
                  >
                    {chosen && (!locked || canSwitch) ? (
                      <TeamBadge code={chosen} />
                    ) : locked ? (
                      <LockKeyhole />
                    ) : (
                      <MapPin />
                    )}
                    <span className="team-choice">
                      {chosen && (!locked || canSwitch) && (
                        <span>
                          {l('Playing for ', 'आपकी टीम ')}
                          {detected && <small>{l('Auto-detected', 'अनुमानित')}</small>}
                        </span>
                      )}
                      <strong>
                        {chosen
                          ? name(chosen, lang)
                          : l('Select your state or UT', 'राज्य या केंद्रशासित प्रदेश चुनें')}
                      </strong>
                    </span>
                    {(!locked || canSwitch) && (
                      <span className="change">
                        {chosen && l('Change', 'बदलें')}
                        <ChevronDown />
                      </span>
                    )}
                  </button>
                  <div className="quiz-choice">
                    <QuizPicker
                      choices={quizzes}
                      quiz={quiz}
                      select={(q) => {
                        selectQuiz(q)
                        if (q !== quiz)
                          trackEvent('quiz_selected', { quiz: q, previous_quiz: quiz, language: lang })
                      }}
                      openings={openings}
                      lang={lang}
                      disabled={pending}
                    />
                    <p aria-live="polite">
                      {quiz === 'sprint'
                        ? l(
                            'Solve as many as you can in 60s.',
                            '60 सेकंड में जितने हो सकें, उतने सवाल हल करें।',
                          )
                        : quiz === 'mixed'
                          ? l('2 maths · 2 India trivia · 1 logic', '2 गणित · 2 भारत ट्रिविया · 1 तर्क')
                          : quiz === 'gk'
                            ? l(
                                '5 questions about India · 20s each',
                                'भारत पर 5 सवाल · प्रत्येक के लिए 20 सेकंड',
                              )
                            : l(
                                `5 ${quizName(quiz, lang)} questions · ${durations[quiz] / 1000}s each`,
                                `${quizName(quiz, lang)} के 5 सवाल · प्रत्येक के लिए ${durations[quiz] / 1000} सेकंड`,
                              )}
                    </p>
                  </div>
                  <button
                    className="primary"
                    disabled={!v || pending || offline}
                    onClick={() => (available ? joinOpen(quiz) : join('live'))}
                  >
                    {pending || !v ? (
                      <LoaderCircle className="spin" />
                    ) : (
                      <Play fill="currentColor" size={20} />
                    )}
                    {!unconfigured && (pending || !v)
                      ? l('Connecting…', 'जुड़ रहे हैं…')
                      : available
                        ? joinLabel(quiz, lang)
                        : l('Play live', 'लाइव खेलें')}
                  </button>
                  <button
                    className="secondary solo-action"
                    disabled={!v || pending || offline}
                    onClick={() => join('bot')}
                  >
                    <Bot aria-hidden="true" />
                    <span>
                      {l('Play solo', 'अकेले खेलें')}
                      <small>{l('Against a bot · Unranked', 'बॉट के ख़िलाफ़ · बिना रैंक')}</small>
                    </span>
                  </button>
                  {unconfigured && (
                    <div className="fine" role="status">
                      {l(
                        'Play is unavailable until the game server is connected.',
                        'गेम सर्वर जुड़ने के बाद खेल सकेंगे।',
                      )}
                    </div>
                  )}
                  {chosen && (
                    <div className="fine">
                      {canSwitch
                        ? l('One state change left this week.', 'इस सप्ताह एक बार राज्य बदल सकते हैं।')
                        : locked
                          ? l(
                              'State change used. You can change again Monday at midnight IST.',
                              'राज्य फिर सोमवार 00:00 IST पर बदल सकते हैं।',
                            )
                          : detected
                            ? l(
                                'Suggested by location. You can choose your home state.',
                                'स्थान से सुझाव। आप अपना गृह राज्य चुन सकते हैं।',
                              )
                            : l(
                                'After your first live search, you can change states once this week.',
                                'पहली लाइव खोज के बाद इस सप्ताह एक बार राज्य बदल सकते हैं।',
                              )}
                    </div>
                  )}
                </div>
              </section>
              <Standings
                chosen={chosen}
                unconfigured={unconfigured}
                lang={lang}
                more={() => {
                  trackEvent('rankings_viewed', { entry_point: 'home_preview', language: lang })
                  setPage('board')
                  window.scrollTo(0, 0)
                }}
              />
            </>
          )
        ) : v.phase === 'queue' ? (
          <div className="panel center">
            <LoaderCircle className="spin" size={45} />
            <h2>{l('Finding an opponent', 'प्रतिद्वंद्वी की तलाश')}</h2>
            <p>
              {quizName(searchingQuiz, lang)} · {name(chosen, lang)}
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
                    {alternate && elapsed >= offerDelayMs && elapsed < botFallbackMs && (
                      <OpenOffer
                        key={alternate.quiz}
                        opening={alternate}
                        current={searchingQuiz}
                        lang={lang}
                        disabled={pending || offline}
                        join={joinOpen}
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
          <Game v={v} time={time} busy={pending || offline} send={send} report={report} />
        ) : null}
      </main>
      {home && (
        <footer className="wrap">
          <span>{l('India Championship · 18+', 'भारत चैंपियनशिप · 18+')}</span>
          <button
            onClick={() => {
              trackEvent('rules_viewed', { entry_point: 'footer', language: lang })
              show('rules')
            }}
          >
            {l('Rules & privacy', 'नियम और गोपनीयता')}
          </button>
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
      {['teams', 'solo'].includes(modal) && (
        <Dialog
          title={l('Which state or UT do you represent?', 'आप किस राज्य या केंद्रशासित प्रदेश से खेलेंगे?')}
          onClose={() => show('')}
        >
          <label className="search">
            <Search />
            <input
              placeholder={l('Search 36 teams', '36 टीमें खोजें')}
              value={search}
              onChange={(e) => filter(e.target.value)}
            />
          </label>
          <div className="teamlist">
            {Object.keys(teams)
              .filter((k) => [k, ...teams[k]].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
              .sort((a, b) => name(a, lang).localeCompare(name(b, lang), lang))
              .map((k) => (
                <button
                  key={k}
                  onClick={() => {
                    if (locked) {
                      if (k === locked) return show('')
                      setSwitchTo(k)
                      show('switch')
                      return
                    }
                    choose(k)
                    track('team_selected', lang, k)
                    trackEvent('team_selected', { team: k, is_switch: false })
                    show('')
                    if (modal === 'solo') send({ type: 'join', team: k, lang, mode: 'bot', quiz })
                  }}
                >
                  <TeamBadge code={k} />
                  {name(k, lang)}
                  {chosen === k && <Check />}
                </button>
              ))}
            <p>{l('No teams found', 'टीम नहीं मिली')}</p>
          </div>
        </Dialog>
      )}
      {modal === 'switch' && locked && canSwitch && v && (
        <Dialog title={l('Change your state?', 'अपना राज्य बदलें?')} onClose={() => show('')}>
          <div className="switch-confirm">
            <strong>
              {name(locked, lang)} → {name(switchTo, lang)}
            </strong>
            <p>
              {l(
                'This uses your one change for the week across all quizzes. Past results stay with your old state. You can change again on Monday at midnight IST.',
                'इस सप्ताह सभी क्विज़ के लिए एक बार ही राज्य बदल सकते हैं। पिछले नतीजे पुराने राज्य के पास रहेंगे। अगला बदलाव सोमवार 00:00 IST से कर सकेंगे।',
              )}
            </p>
            <button
              className="primary"
              disabled={pending || offline}
              onClick={() => {
                show('')
                send({ type: 'switchTeam', from: locked, team: switchTo, season: v.season })
              }}
            >
              {l('Switch to ', 'बदलें · ')}
              {name(switchTo, lang)}
            </button>
            <button className="text" onClick={() => show('')}>
              {l('Cancel', 'रद्द करें')}
            </button>
          </div>
        </Dialog>
      )}
      {modal === 'rules' && (
        <Dialog title={l('How to play', 'कैसे खेलें')} onClose={() => show('')}>
          <div className="rules">
            <p>
              <Users />
              {l(
                'Choose any state or UT. After your first live search, you can change it once a week across all quizzes. Past results stay with your old team. The week starts Monday at 00:00 IST. Ages 18+.',
                'अपना राज्य या केंद्रशासित प्रदेश चुनें। पहली लाइव खोज के बाद सभी क्विज़ में सप्ताह में एक बार टीम बदल सकते हैं। पिछले नतीजे पुरानी टीम के पास रहेंगे। सप्ताह सोमवार 00:00 IST से शुरू होता है। आयु 18+।',
              )}
            </p>
            <p>
              <Hourglass />
              {l(
                'Waiting counts show opponents from other teams you can play now. After four seconds of searching, you may see another quiz. Tap Join to switch. If the spot fills, you keep your place.',
                'गिनती में दूसरी टीमों के वे खिलाड़ी हैं जिनसे आप अभी खेल सकते हैं। चार सेकंड बाद दूसरी क्विज़ का विकल्प मिल सकता है। खेलने के लिए उसे चुनें। मैच भर जाए तो आपकी खोज जारी रहेगी।',
              )}
            </p>
            <p>
              <Calculator />
              {l(
                'Maths, India Trivia and Mixed each have five questions. Maths gives you 25s per question, India Trivia 20s. Mixed has 2 maths, 2 trivia and 1 logic question (30s). Answers appear as soon as both players lock in.',
                'गणित, भारत ट्रिविया और मिश्रित में पाँच सवाल होते हैं। गणित के लिए 25 सेकंड और ट्रिविया के लिए 20 सेकंड मिलते हैं। मिश्रित में 2 गणित, 2 ट्रिविया और 1 तर्क (30 सेकंड) है। दोनों के जवाब देते ही नतीजा दिखता है।',
              )}
            </p>
            <p>
              <Zap />
              {l(
                `Maths Sprint gives both players ${sprintMs / 1000}s to solve the same sequence at their own pace. A wrong answer pauses you for ${wrongPauseMs / 1000}s. Ranked matches count toward both your quiz and Overall.`,
                'गणित स्प्रिंट में दोनों खिलाड़ियों को एक ही क्रम में सवाल हल करने के लिए 60 सेकंड मिलते हैं। गलत जवाब पर 3 सेकंड रुकना होगा। रैंक वाले मैच अपनी श्रेणी और समग्र रैंकिंग दोनों में गिने जाते हैं।',
              )}
            </p>
            <p>
              <Brain />
              {l(
                'Questions are in English. Tap or press 1–4. Each correct answer earns 100 points, plus 10 within 5 seconds or 5 within 10 seconds. Wrong answers earn zero.',
                'सवाल अंग्रेज़ी में हैं। टैप करें या 1–4 दबाएँ। हर सही जवाब के 100 अंक, 5 सेकंड के अंदर 10 या 10 सेकंड के अंदर 5 अतिरिक्त अंक। गलत जवाब के शून्य अंक।',
              )}
            </p>
            <p>
              <Bot />
              {l(
                `If no opponent joins within ${botFallbackMs / 1000} seconds, you’ll play a bot automatically. You can also choose Play solo to start right away. Bot matches never affect rankings.`,
                `${botFallbackMs / 1000} सेकंड में कोई खिलाड़ी नहीं मिला तो बॉट के साथ मैच अपने आप शुरू हो जाएगा। तुरंत खेलने के लिए “अकेले खेलें” चुनें। बॉट के साथ खेलने से रैंकिंग नहीं बदलती।`,
              )}
            </p>
            <p>
              <Timer />
              {l(
                'Most correct wins. Speed bonuses break ties, then total time on correct answers. If those times are within half a second, it’s a draw.',
                'ज़्यादा सही जवाब जीतते हैं। बराबरी पर तेज़ी के अंक और फिर सही जवाबों का कम समय जीतता है। आधे सेकंड या कम का अंतर हो तो ड्रॉ।',
              )}
            </p>
            <p>
              <Trophy />
              {l(
                `Only completed live matches where both players answer at least once count. Across all quizzes, up to ${dailyRankedLimits.perPlayer} matches count per player per day, including up to ${dailyRankedLimits.perPair} against the same opponent. Limits reset at midnight IST. Repeated exits pause matchmaking.`,
                `केवल पूरे लाइव मैच गिने जाते हैं जिनमें दोनों खिलाड़ी कम से कम एक जवाब दें। सभी क्विज़ मिलाकर रोज़ प्रति खिलाड़ी ${dailyRankedLimits.perPlayer} मैच तक गिने जाते हैं, जिनमें एक ही खिलाड़ी के खिलाफ अधिकतम ${dailyRankedLimits.perPair} मैच शामिल हैं। सीमाएँ भारतीय समय के अनुसार रात 12 बजे फिर से शुरू होती हैं। बार-बार मैच छोड़ने पर अस्थायी रोक लगती है।`,
              )}
            </p>
            <p>
              <BookOpen />
              <span>
                <RankRule lang={lang} />{' '}
                {l(
                  'Adjusted score = 100 × (wins + ½ draws + 10) ÷ (matches + 20). Win % = 100 × wins ÷ matches.',
                  'स्कोर = 100 × (जीत + आधे ड्रॉ + 10) ÷ (मैच + 20)। जीत % = 100 × जीत ÷ मैच।',
                )}
              </span>
            </p>
            <p>
              <LockKeyhole />
              {l(
                'A 30-day cookie remembers this browser. We store your team, language, matches, reports and usage events. We use Google Tag Manager and Mixpanel. Mixpanel uses a random browser ID to measure visits, referring sites, campaigns and gameplay. It estimates country, state and city from your IP. We may suggest a team from your region. No GPS or account needed. Deleting your profile clears the guest cookie, reports and our usage events and resets the browser ID. Past Mixpanel events and match records remain.',
                '30 दिन की कुकी इस ब्राउज़र को पहचानती है। हम टीम, भाषा, मैच, रिपोर्ट और उपयोग के आँकड़े रखते हैं। हम Google Tag Manager और Mixpanel का इस्तेमाल करते हैं। Mixpanel एक रैंडम ब्राउज़र आईडी से विज़िट, रेफ़र करने वाली साइट, अभियान और खेल के आँकड़े मापता है। आईपी से देश, राज्य और शहर का अनुमान लगता है। हम आपके क्षेत्र से टीम सुझा सकते हैं। जीपीएस या खाते की ज़रूरत नहीं है। प्रोफ़ाइल हटाने पर अतिथि कुकी, रिपोर्ट और हमारे उपयोग के आँकड़े हट जाते हैं और ब्राउज़र आईडी बदलती है। पुराने Mixpanel आँकड़े और मैच रिकॉर्ड रहते हैं।',
              )}
            </p>
            <button className="text" onClick={reset}>
              {l('Delete guest profile', 'प्रोफ़ाइल हटाएँ')}
            </button>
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
createRoot(document.getElementById('root')!).render(<App />)
