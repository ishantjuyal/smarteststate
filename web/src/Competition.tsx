import { useEffect, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  Bot,
  Brain,
  Calculator,
  Check,
  ChevronDown,
  CircleHelp,
  Swords,
  Trophy,
  UsersRound,
  UserRound,
  Star,
} from 'lucide-react'
import {
  defaultQuiz,
  matchAwards,
  rankingScopes,
  type ActiveQuiz,
  type Board,
  type Lang,
  type Opening,
  type Profile,
  type Quiz,
  type RankingScope,
} from '../../shared/game'
import { QuizArt } from './QuizArt'

export const labels = (lang: Lang) => (en: string, hi: string) => (lang === 'hi' ? hi : en)
export function quizName(quiz: Quiz | 'overall', lang: Lang) {
  const l = labels(lang)
  return {
    overall: l('Overall', 'समग्र'),
    maths: l('Mental Maths', 'मानसिक गणित'),
    sprint: l('Maths Sprint', 'गणित स्प्रिंट'),
    gk: l('India Trivia', 'भारत ट्रिविया'),
    bollywood: l('Bollywood', 'बॉलीवुड'),
    mixed: l('Mixed', 'मिश्रित'),
  }[quiz]
}
function joinLabel(quiz: Quiz, lang: Lang) {
  const label = quizName(quiz, lang)
  return lang === 'hi' ? label + ' खेलें' : 'Join ' + label
}

export function OpenChallenges({
  openings,
  current,
  lang,
  disabled,
  join,
}: {
  openings: Opening[]
  current?: Quiz
  lang: Lang
  disabled: boolean
  join: (target: ActiveQuiz) => void
}) {
  const l = labels(lang)
  const source = current && quizName(current, lang)
  return (
    <section
      className={current ? 'open-offer' : 'open-challenges'}
      aria-label={l('Open challenges', 'खुले मैच')}
      aria-live="polite"
      data-nosnippet=""
    >
      {source && <p>{l(`Your ${source} search stays active.`, `${source} में आपकी खोज जारी है।`)}</p>}
      {openings.map(({ quiz, waiting }) => (
        <button
          key={quiz}
          className="open-quiz"
          disabled={disabled}
          aria-label={joinLabel(quiz, lang)}
          aria-describedby={'waiting-' + quiz}
          onClick={() => join(quiz)}
        >
          <QuizArt quiz={quiz} />
          <span>
            {quizName(quiz, lang)}
            <small id={'waiting-' + quiz}>
              {l(
                waiting === 1 ? '1 player waiting' : `${waiting} players waiting`,
                `${waiting} खिलाड़ी इंतज़ार में`,
              )}
            </small>
          </span>
          <b>
            {l('Join', 'खेलें')}
            <ArrowRight aria-hidden="true" />
          </b>
        </button>
      ))}
    </section>
  )
}

const groups = { trivia: [defaultQuiz, 'gk'], maths: ['maths', 'sprint'] } as const
export function MatchSetup({
  intro,
  friendsOnly,
  lang,
  quiz,
  select,
  openings,
  disabled,
  play,
  challenge,
  unavailable,
}: {
  intro?: ReactNode
  friendsOnly?: boolean
  lang: Lang
  quiz: ActiveQuiz
  select: (quiz: ActiveQuiz) => void
  openings: Opening[]
  disabled: boolean
  play: (mode: 'live' | 'bot') => void
  challenge: () => void
  unavailable: boolean
}) {
  const l = labels(lang)
  const category = quiz === 'maths' || quiz === 'sprint' ? 'maths' : 'trivia'
  const available = openings.some((o) => o.quiz === quiz)
  return (
    <section id="matches" className="box match-options" aria-labelledby="match-title">
      {intro ?? (
        <div className="row">
          <h2 id="match-title">
            <Swords />
            {l('Play a match', 'मैच खेलें')}
          </h2>
          <span className="versus">
            1 <span>v</span> 1
          </span>
        </div>
      )}
      {(!intro || friendsOnly) && (
        <>
          <div className="categories" role="group" aria-label={l('Category', 'श्रेणी')}>
            {(['trivia', 'maths'] as const).map((key) => {
              const Icon = key === 'trivia' ? Brain : Calculator
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={category === key}
                  onClick={() => category !== key && select(groups[key][0])}
                >
                  <Icon />
                  {key === 'trivia' ? l('Trivia', 'ट्रिविया') : l('Maths', 'गणित')}
                  {category !== key && openings.some((o) => groups[key].some((q) => q === o.quiz)) && (
                    <i className="waiting-dot" title={l('Player waiting', 'खिलाड़ी इंतज़ार में')} />
                  )}
                </button>
              )
            })}
          </div>
          <div className="quizzes" role="group" aria-label={l('Quiz', 'क्विज़')}>
            {groups[category].map((q) => {
              const waiting = openings.find((o) => o.quiz === q)?.waiting
              return (
                <button
                  key={q}
                  aria-pressed={quiz === q}
                  aria-label={quizName(q, lang)}
                  aria-describedby={'format-' + q}
                  onClick={() => select(q)}
                >
                  <QuizArt quiz={q} />
                  <span>
                    {quizName(q, lang)}
                    <small id={'format-' + q} className={waiting ? 'waiting-count' : undefined}>
                      {waiting
                        ? l(waiting + ' waiting', waiting + ' इंतज़ार में')
                        : q === 'sprint'
                          ? l('60s • Unlimited', '60 सेकंड • असीमित')
                          : l(
                              '5 questions · ' + (q === 'maths' ? 25 : 20) + 's each',
                              '5 सवाल · ' + (q === 'maths' ? 25 : 20) + ' सेकंड हरेक',
                            )}
                    </small>
                  </span>
                  <i>{q === quiz && <Check />}</i>
                </button>
              )
            })}
          </div>
        </>
      )}
      {!friendsOnly && (
        <div className="match-buttons">
          <button className="primary" disabled={disabled} onClick={() => play('live')}>
            <UsersRound />
            {available ? joinLabel(quiz, lang) : l('Play live', 'लाइव खेलें')}
          </button>
          <button className="secondary solo-action" disabled={disabled} onClick={() => play('bot')}>
            <Bot />
            {l('Play a bot', 'बॉट से खेलें')}
          </button>
        </div>
      )}
      <button
        className={friendsOnly ? 'primary invite-action' : 'secondary friend-action'}
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={challenge}
      >
        <Swords aria-hidden="true" />
        {l('Challenge a friend', 'दोस्त को चुनौती दें')}
      </button>
      {unavailable ? (
        <p className="fine" role="status">
          {l(
            'Play is unavailable until the game server is connected.',
            'गेम सर्वर जुड़ने के बाद खेल सकेंगे।',
          )}
        </p>
      ) : friendsOnly ? (
        <p className="fine">{l('Private link · Expires in 10 minutes', 'निजी लिंक · 10 मिनट तक मान्य')}</p>
      ) : (
        <p className="fine">
          {l(
            `Earn up to ${matchAwards.live.win} points live or ${matchAwards.bot.win} against a bot.`,
            `लाइव जीत पर ${matchAwards.live.win}, बॉट के खिलाफ जीत पर ${matchAwards.bot.win} अंक तक।`,
          )}
        </p>
      )}
    </section>
  )
}

export function Avatar({ name }: { name: string }) {
  const color = [...name].reduce((sum, c) => sum + c.charCodeAt(0), 0)
  return (
    <svg
      className="avatar"
      aria-hidden="true"
      viewBox="0 0 52 52"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <circle
        cx="26"
        cy="26"
        r="24"
        fill={['#ffe165', '#cbb2ff', '#fcaca8', '#a0e7c8', '#9dd7ff'][color % 5]}
      />
      <g transform={`rotate(${color % 2 ? 10 : -10} 26 26)`}>
        <ellipse cx="19" cy="23" rx="2" ry="5" fill="currentColor" />
        {color % 3 ? (
          <ellipse cx="33" cy="23" rx="2" ry="5" fill="currentColor" />
        ) : (
          <path d="m30 25 3-3 4 3" />
        )}
        <path d="M13 31C18 42 34 42 39 31M11 32l4-3m22 0 4 3" strokeWidth="2.4" />
      </g>
    </svg>
  )
}
const format = (n: number) => n.toLocaleString('en-IN')
export function PlayerCard({
  profile: p,
  lang,
  details,
  account,
  reset,
}: {
  profile: Profile
  lang: Lang
  details: () => void
  account: () => void
  reset: () => void
}) {
  const l = labels(lang)
  return (
    <section className="box player-card" aria-label={l('Your profile', 'आपकी प्रोफ़ाइल')}>
      <div className="row">
        <div className="profile-name">
          <Avatar name={p.name} />
          <span>
            <small>{l('Your profile', 'आपकी प्रोफ़ाइल')}</small>
            <strong dir="auto">{p.name}</strong>
          </span>
        </div>
        <button
          className="points"
          aria-haspopup="dialog"
          onClick={details}
          aria-label={l('Your points', 'आपके अंक')}
        >
          <Star />
          {format(p.totalPoints)} {l('pts', 'अंक')}
        </button>
      </div>
      <dl className="stats">
        <div>
          <dt>{l('Matches', 'मैच')}</dt>
          <dd>{p.played}</dd>
        </div>
        <div>
          <dt>{l('Wins', 'जीत')}</dt>
          <dd>{p.wins}</dd>
        </div>
        <div>
          <dt>{l('Win rate', 'जीत दर')}</dt>
          <dd>{p.played ? Math.round((100 * p.wins) / p.played) + '%' : '—'}</dd>
        </div>
      </dl>
      {p.migration && (
        <p className="fine">
          {l(
            'Connect Google in Manage account to keep your points and streak.',
            'अपने अंक और स्ट्रीक बनाए रखने के लिए खाता प्रबंधित करें में Google जोड़ें।',
          )}
          {p.migration.lastLoginDay &&
            l(
              ` Last day for password sign-in (IST) · ${p.migration.lastLoginDay}`,
              ` पासवर्ड से लॉग इन का आखिरी दिन (IST) · ${p.migration.lastLoginDay}`,
            )}
        </p>
      )}
      <button className="account-access" aria-haspopup="dialog" onClick={account}>
        <UserRound />
        {p.account !== 'guest'
          ? l('Manage account', 'खाता प्रबंधित करें')
          : l('Save profile or log in', 'प्रोफ़ाइल सहेजें या लॉग इन करें')}
        <ArrowRight />
      </button>
      {p.account === 'guest' && (
        <button className="text delete-guest" onClick={reset}>
          {l('Delete guest profile', 'गेस्ट प्रोफ़ाइल हटाएँ')}
        </button>
      )}
    </section>
  )
}

export function RankingsUnavailable({ lang }: { lang: Lang }) {
  return (
    <p role="status">
      {labels(lang)(
        'Rankings are unavailable. Check your connection.',
        'रैंकिंग उपलब्ध नहीं है। अपना इंटरनेट कनेक्शन जाँचें।',
      )}
    </p>
  )
}

export function Standings({
  lang,
  more,
  ready,
  saveProfile,
}: {
  lang: Lang
  more?: () => void
  ready: boolean
  saveProfile?: () => void
}) {
  const l = labels(lang)
  const [scope, setScope] = useState<RankingScope>('overall')
  const [previous, setPrevious] = useState(false)
  const url = '/api/rankings?quiz=' + scope + (previous ? '&season=previous' : '')
  const [result, setResult] = useState<{ url: string; board: Board }>()
  const board = ready && result?.url === url ? result.board : undefined
  const [failed, fail] = useState(false)
  const [reload, retry] = useState(0)
  useEffect(() => {
    setResult(undefined)
    fail(false)
    if (!ready) return
    const controller = new AbortController()
    let timer: number
    async function fetchBoard() {
      try {
        const res = await fetch(url, {
          cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        })
        if (!res.ok) throw Error()
        const data: Board = await res.json()
        if (controller.signal.aborted) return
        setResult({ url, board: data })
        if (data.nextSeasonInMs !== undefined)
          timer = window.setTimeout(() => retry((v) => v + 1), data.nextSeasonInMs + 250)
      } catch {
        if (!controller.signal.aborted) fail(true)
      }
    }
    void fetchBoard()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [url, ready, reload])
  const rows = board?.rows.slice(0, more ? 3 : 100) ?? []
  if (board?.me && board.me.rank > rows.length) rows.push(board.me)
  const mine = board?.me
  return (
    <section className={more ? 'box standings preview' : 'standings full'} data-nosnippet="">
      {more ? (
        <div className="row boardhead">
          <h2 aria-label={l('Match rankings · This week', 'मैच रैंकिंग · इस हफ़्ते')}>
            <Trophy />
            <span>
              {l('Match rankings', 'मैच रैंकिंग')}
              <small>{l('This week', 'इस हफ़्ते')}</small>
            </span>
          </h2>
          <button className="text" onClick={more} aria-haspopup="dialog">
            {l('View all', 'सभी देखें')}
            <ArrowRight />
          </button>
        </div>
      ) : (
        <>
          <div className="match-filters">
            <div className="filters" role="group" aria-label={l('Rankings by quiz', 'क्विज़ रैंकिंग')}>
              {rankingScopes.map((q) => (
                <button key={q} disabled={!ready} aria-pressed={q === scope} onClick={() => setScope(q)}>
                  {quizName(q, lang)}
                </button>
              ))}
            </div>
            <label className="dropdown">
              <select
                aria-label={l('Season', 'सप्ताह')}
                disabled={!ready}
                value={Number(previous)}
                onChange={(e) => setPrevious(e.target.value === '1')}
              >
                <option value="0">{l('This week', 'इस हफ़्ते')}</option>
                <option value="1">{l('Last week', 'पिछले हफ़्ते')}</option>
              </select>
              <ChevronDown />
            </label>
          </div>
          {board && (
            <p className={mine ? 'rank-summary daily-place' : 'rank-summary'}>
              {mine && <Trophy aria-hidden="true" />}
              {mine
                ? l(
                    `You ranked #${mine.rank} with ${format(mine.totalPoints)} points.`,
                    `आपकी रैंक #${mine.rank} है और ${format(mine.totalPoints)} अंक हैं।`,
                  )
                : board.membersOnly
                  ? l('Top 100 members by weekly points', 'साप्ताहिक अंक के अनुसार शीर्ष 100 सदस्य')
                  : l('Top 100 players by weekly points', 'साप्ताहिक अंक के अनुसार शीर्ष 100 खिलाड़ी')}
            </p>
          )}
        </>
      )}
      {!ready && !more ? (
        <RankingsUnavailable lang={lang} />
      ) : failed ? (
        <button className="text" onClick={() => retry((v) => v + 1)}>
          {l('Can’t load rankings. Retry', 'रैंकिंग नहीं मिली। फिर कोशिश करें')}
        </button>
      ) : !board ? (
        <p className="fine">{ready ? l('Loading…', 'लोड हो रहा है…') : '—'}</p>
      ) : !rows.length ? (
        <div className="empty-board">
          <div className="podium" aria-hidden="true">
            <span>2</span>
            <span>
              <Star />1
            </span>
            <span>3</span>
          </div>
          <span>
            {previous
              ? l('No ranked matches last week.', 'पिछले हफ़्ते कोई रैंक मैच नहीं।')
              : l('Be the first on the leaderboard.', 'लीडरबोर्ड पर पहले खिलाड़ी बनें।')}
          </span>
        </div>
      ) : (
        <table aria-label={l('Player rankings', 'खिलाड़ी रैंकिंग')}>
          {!more && (
            <thead>
              <tr>
                <th>#</th>
                <th>{l('Player', 'खिलाड़ी')}</th>
                <th>{l('Matches', 'मैच')}</th>
                <th>{l('Wins', 'जीत')}</th>
                <th>{l('Draws', 'ड्रॉ')}</th>
                <th>{l('Losses', 'हार')}</th>
                <th>{l('Points', 'अंक')}</th>
              </tr>
            </thead>
          )}
          <tbody>
            {rows.map((row) => (
              <tr key={row.rank} className={row.rank === mine?.rank ? 'mine' : ''}>
                <td className="place">
                  <span className="rank-number" data-rank={row.rank}>
                    {row.rank}
                  </span>
                </td>
                <td>
                  <span className="player">
                    <Avatar name={row.name} />
                    <bdi>{row.name}</bdi>
                    {row.rank === mine?.rank && <small>{l('You', 'आप')}</small>}
                  </span>
                </td>
                {!more && (
                  <>
                    <td>{row.played}</td>
                    <td>{row.wins}</td>
                    <td>{row.draws}</td>
                    <td>{row.losses}</td>
                  </>
                )}
                <td>
                  {format(row.totalPoints)}
                  {more && l(' pts', ' अंक')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {board?.membersOnly && saveProfile && !previous && (
        <button className="account-access" aria-haspopup="dialog" onClick={saveProfile}>
          {l('Sign in to rank in matches', 'मैच रैंकिंग के लिए लॉग इन करें')}
          <ArrowRight />
        </button>
      )}
      {!more && (
        <details>
          <summary>
            <CircleHelp />
            {l('How rankings work', 'रैंकिंग कैसे तय होती है')}
            <ChevronDown />
          </summary>
          {board?.membersOnly && (
            <p>
              {l(
                'Only members appear here. When you save your guest profile, your eligible matches from the current week count too.',
                'यहाँ सिर्फ़ सदस्य दिखते हैं। गेस्ट प्रोफ़ाइल सहेजने पर इस हफ़्ते के आपके पात्र मैच भी गिने जाते हैं।',
              )}
            </p>
          )}
          <p>
            {l(
              'Points from eligible live and bot matches count for the quiz and overall. Ties go to more wins, then fewer losses, then the earlier profile. A new week starts Monday at midnight IST. Your all-time points stay on your profile.',
              'लाइव और बॉट मैच के अंक क्विज़ और समग्र दोनों में जुड़ते हैं। बराबरी पर अधिक जीत, फिर कम हार, फिर पुरानी प्रोफ़ाइल को वरीयता मिलती है। सोमवार 00:00 IST पर नई रैंकिंग शुरू होती है। कुल अंक प्रोफ़ाइल में रहते हैं।',
            )}
          </p>
        </details>
      )}
    </section>
  )
}
