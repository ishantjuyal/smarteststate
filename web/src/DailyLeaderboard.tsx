import { useEffect, useState } from 'react'
import { ArrowRight, RefreshCw, Trophy } from 'lucide-react'
import { dailyCount, editionDate, type DailyBoard, type DailyPosition } from '../../shared/daily'
import type { Lang } from '../../shared/game'
import { labels } from './Competition'
import { Dialog } from './Dialog'
import { requestDaily } from './dailyApi'

type Props = {
  lang: Lang
  saveProfile?: () => void
  onRank?: (position: DailyPosition) => void
}

export function DailyLeaderboard({ lang, saveProfile, onRank }: Props) {
  const l = labels(lang)
  const title = l('Daily leaderboard', 'डेली लीडरबोर्ड')
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="daily-board-link" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Trophy aria-hidden="true" />
        {title}
        <ArrowRight aria-hidden="true" />
      </button>
      {open && (
        <Dialog title={title} onClose={() => setOpen(false)}>
          <DailyTable
            lang={lang}
            onRank={onRank}
            saveProfile={
              saveProfile &&
              (() => {
                setOpen(false)
                saveProfile()
              })
            }
          />
        </Dialog>
      )}
    </>
  )
}

function DailyTable({ lang, saveProfile, onRank }: Props) {
  const l = labels(lang)
  const [previous, setPrevious] = useState(false)
  const [board, setBoard] = useState<DailyBoard>()
  const [failed, setFailed] = useState(false)
  const [version, refresh] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let timer: number
    setBoard(undefined)
    setFailed(false)
    requestDaily({ type: 'board', previous }, controller.signal)
      .then(({ daily, untilMidnight }) => {
        if (controller.signal.aborted) return
        if (!daily.board) throw Error()
        setBoard(daily.board)
        const { rank, total } = daily.board
        if (!previous && rank) onRank?.({ rank, total })
        timer = window.setTimeout(() => refresh((v) => v + 1), untilMidnight + 250)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [previous, version, onRank])

  return (
    <div className="daily-board" data-nosnippet="">
      <div className="filters" role="group" aria-label={l('Edition', 'संस्करण')}>
        <button aria-pressed={!previous} onClick={() => setPrevious(false)}>
          {l('Today', 'आज')}
        </button>
        <button aria-pressed={previous} onClick={() => setPrevious(true)}>
          {l('Yesterday', 'कल')}
        </button>
        <button
          aria-label={l('Refresh rankings', 'रैंकिंग फिर लोड करें')}
          onClick={() => refresh((v) => v + 1)}
        >
          <RefreshCw />
        </button>
      </div>
      <p>
        {l(
          'Higher scores win. Faster answers break ties. A new quiz starts at midnight IST.',
          'ज़्यादा सही जवाब देने वाले आगे हैं। बराबरी पर कम समय लेने वाले आगे हैं। नया क्विज़ रात 12 बजे (IST) शुरू होता है।',
        )}
      </p>
      {saveProfile && (
        <button className="text" onClick={saveProfile} aria-haspopup="dialog">
          {l(
            'Guests aren’t ranked. Sign in to join.',
            'गेस्ट की रैंक नहीं दिखती। शामिल होने के लिए लॉग इन करें।',
          )}
          <ArrowRight />
        </button>
      )}
      {failed ? (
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
          {board.rows.length === 0 ? (
            <div className="daily-board-empty">
              <Trophy />
              {previous
                ? l('No ranked results yesterday.', 'कल कोई रैंक वाला नतीजा नहीं था।')
                : l(
                    'No ranked results yet. Can you take first place?',
                    'अभी कोई रैंक नहीं है। क्या आप पहले आ सकते हैं?',
                  )}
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
                    <td>{rank}</td>
                    <td>
                      <bdi>{name}</bdi>
                      {mine && <small> {l('(You)', '(आप)')}</small>}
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
        </>
      )}
    </div>
  )
}
