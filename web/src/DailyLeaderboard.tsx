import { useEffect, useState } from 'react'
import { ArrowRight, CircleHelp, ChevronDown, RefreshCw, Trophy } from 'lucide-react'
import { dailyCount, editionDate, type DailyView } from '../../shared/daily'
import type { Lang } from '../../shared/game'
import { Avatar, labels, RankingsUnavailable } from './Competition'
import { requestDaily } from './dailyApi'

type Props = {
  lang: Lang
  saveProfile?: () => void
  ready: boolean
}

export function DailyLeaderboard({ lang, ready, saveProfile }: Props) {
  const l = labels(lang)
  const [previous, setPrevious] = useState(false)
  const [response, setResponse] = useState<{ previous: boolean; daily: DailyView }>()
  const result = ready && response?.previous === previous ? response.daily : undefined
  const board = result?.board
  const [failed, setFailed] = useState(false)
  const [version, refresh] = useState(0)
  useEffect(() => {
    setResponse(undefined)
    setFailed(false)
    if (!ready) return
    const controller = new AbortController()
    let timer: number
    requestDaily({ type: 'board', previous }, controller.signal)
      .then(({ daily, untilMidnight }) => {
        if (controller.signal.aborted) return
        if (!daily.board) throw Error()
        setResponse({ previous, daily })
        timer = window.setTimeout(() => refresh((v) => v + 1), untilMidnight + 250)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [previous, version, ready])

  return (
    <div className="daily-board standings" data-nosnippet="">
      <div className="filters" role="group" aria-label={l('Edition', 'संस्करण')}>
        <button disabled={!ready} aria-pressed={!previous} onClick={() => setPrevious(false)}>
          {l('Today', 'आज')}
        </button>
        <button disabled={!ready} aria-pressed={previous} onClick={() => setPrevious(true)}>
          {l('Yesterday', 'कल')}
        </button>
        <button
          aria-label={l('Refresh rankings', 'रैंकिंग फिर लोड करें')}
          disabled={!ready}
          onClick={() => refresh((v) => v + 1)}
        >
          <RefreshCw />
        </button>
      </div>
      {!ready ? (
        <RankingsUnavailable lang={lang} />
      ) : failed ? (
        <button className="text" onClick={() => refresh((v) => v + 1)}>
          {l('Can’t load rankings. Retry', 'रैंकिंग नहीं मिली। फिर कोशिश करें')}
        </button>
      ) : !board ? (
        <p role="status">{l('Loading…', 'लोड हो रहा है…')}</p>
      ) : (
        <>
          <div className="daily-board-date">
            <time dateTime={board.day}>{editionDate(board.day, lang)}</time>
            {l(board.total === 1 ? '1 player' : board.total + ' players', board.total + ' खिलाड़ी')}
          </div>
          {board.rank && (
            <strong className="daily-place">
              <Trophy />
              {previous
                ? l(
                    `You finished #${board.rank} of ${board.total}`,
                    `आपकी अंतिम रैंक #${board.rank} थी, कुल ${board.total} खिलाड़ी`,
                  )
                : l(
                    `You’re #${board.rank} of ${board.total} today`,
                    `आज आपकी रैंक #${board.rank} है, कुल ${board.total} खिलाड़ी`,
                  )}
            </strong>
          )}
          {!previous && result?.phase === 'done' && result.answerMs === undefined && (
            <p className="untimed">
              {l(
                'Today’s quiz was untimed. Your streak counts, and you can rank in tomorrow’s quiz.',
                'आज का क्विज़ बिना समय के था। आपकी स्ट्रीक जुड़ गई है। कल आप रैंक पा सकते हैं।',
              )}
            </p>
          )}
          {board.rows.length === 0 ? (
            <div className="daily-board-empty">
              <Trophy />
              {previous
                ? l('No ranked results yesterday.', 'कल कोई रैंक वाला नतीजा नहीं था।')
                : l('No ranked results yet.', 'अभी कोई रैंक नहीं है। क्या आप पहले आ सकते हैं?')}
            </div>
          ) : (
            <table aria-label={l('Daily quiz rankings', 'डेली क्विज़ रैंकिंग')}>
              <thead>
                <tr>
                  <th>#</th>
                  <th>{l('Player', 'खिलाड़ी')}</th>
                  <th>{l('Score', 'स्कोर')}</th>
                  <th>{l('Time', 'समय')}</th>
                </tr>
              </thead>
              <tbody>
                {board.rows.map(({ name, mine, score, answerMs, rank }, i) => (
                  <tr key={i} className={mine ? 'mine' : undefined}>
                    <td>
                      <span className="rank-number" data-rank={rank}>
                        {rank}
                      </span>
                    </td>
                    <td>
                      <span className="player">
                        <Avatar name={name} />
                        <bdi>{name}</bdi>
                        {mine && <small> {l('(You)', '(आप)')}</small>}
                      </span>
                    </td>
                    <td>
                      {score}/{dailyCount}
                    </td>
                    <td>
                      {answerMs / 1000}
                      {l('s', ' से॰')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {board.total > 100 && (
            <p>{l('Top 100 players plus your own result.', 'शीर्ष 100 खिलाड़ी और आपका नतीजा।')}</p>
          )}
          {!previous && saveProfile && !(result?.phase === 'done' && result.answerMs === undefined) && (
            <button className="account-access" onClick={saveProfile} aria-haspopup="dialog">
              {l('Sign in to rank in the daily quiz', 'डेली क्विज़ में रैंक के लिए लॉग इन करें')}
              <ArrowRight />
            </button>
          )}
        </>
      )}
      <details>
        <summary>
          <CircleHelp />
          {l('How rankings work', 'रैंकिंग कैसे तय होती है')}
          <ChevronDown />
        </summary>
        <p>
          {l(
            'Higher scores win. Faster answers break ties. Equal scores and times share a rank. Only signed-in players appear here. A new quiz starts at midnight IST.',
            'ज़्यादा सही जवाब देने वाले आगे हैं। बराबरी पर कम समय लेने वाले आगे हैं। स्कोर और समय बराबर हों तो रैंक भी बराबर है। केवल लॉग इन किए खिलाड़ी यहाँ दिखते हैं। नया क्विज़ रात 12 बजे (IST) शुरू होता है।',
          )}
        </p>
      </details>
    </div>
  )
}
