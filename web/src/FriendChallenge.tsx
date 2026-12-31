import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Clock3, Copy, LoaderCircle, MessageCircle, Play, Swords, UserRoundPlus } from 'lucide-react'
import type { ActiveQuiz, Lang } from '../../shared/game'
import type { FriendAction, FriendResponse, FriendView } from '../../shared/friends'
import { Avatar, labels, quizName } from './Competition'
import { siteName } from './pages'
import { gameAnalytics } from './gameAnalytics'
import { Dialog } from './Dialog'
import { QuizArt } from './QuizArt'

type Props = {
  lang: Lang
  quiz: ActiveQuiz
  token?: string
  onClose: () => void
  onStart: (quiz: ActiveQuiz) => void
}
type Failure = NonNullable<FriendResponse['error']> | 'connection'

function InviteActions({ room, lang }: { room: FriendView; lang: Lang }) {
  const l = labels(lang)
  const [copyState, setCopyState] = useState<'copied' | 'manual'>()
  const link = location.origin + '/#friend=' + encodeURIComponent(room.token)
  const topic = quizName(room.quiz, lang)

  function share() {
    // Keep the private link out of outgoing tracking URLs and the page's links.
    // Only open the composer on a deliberate click. The player chooses a recipient.
    const message = l(
      `Can you beat me at ${topic}? Join my 1v1 on ${siteName}!`,
      `${topic} में मुझे हरा सकते हो? ${siteName} पर मेरे साथ खेलो!`,
    )
    window.open(
      'https://wa.me/?text=' + encodeURIComponent(message + '\n' + link),
      '_blank',
      'noopener,noreferrer',
    )
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      setCopyState('copied')
    } catch {
      setCopyState('manual')
    }
  }
  useEffect(() => {
    if (copyState !== 'copied') return
    const timer = setTimeout(() => setCopyState(undefined), 2500)
    return () => clearTimeout(timer)
  }, [copyState])

  return (
    <>
      <div className="friend-share">
        <button className="secondary whatsapp" onClick={share}>
          <MessageCircle aria-hidden="true" />
          {l('Share on WhatsApp', 'WhatsApp पर भेजें')}
        </button>
        <button className="secondary" onClick={copy} aria-live="polite">
          {copyState === 'copied' ? <Check /> : <Copy />}
          {copyState === 'copied' ? l('Copied!', 'कॉपी हुआ!') : l('Copy link', 'लिंक कॉपी करें')}
        </button>
      </div>
      {copyState === 'manual' && (
        <label className="friend-copy">
          {l('Select and copy your invite link', 'अपना लिंक चुनकर कॉपी करें')}
          <input
            readOnly
            autoFocus
            value={link}
            onFocus={(e) => e.currentTarget.select()}
            onClick={(e) => e.currentTarget.select()}
          />
        </label>
      )}
    </>
  )
}

function TimeLeft({ deadline, lang }: { deadline: number; lang: Lang }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000))
  const remaining = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
  return (
    <span className="friend-time">
      <Clock3 aria-hidden="true" />
      {labels(lang)(`Expires in ${remaining}`, `${remaining} में खत्म`)}
    </span>
  )
}

function Seats({ room, lang }: { room: FriendView; lang: Lang }) {
  const l = labels(lang)
  const host = room.role === 'host'
  return (
    <div className="friend-seats">
      <div>
        <Avatar name={room.host} />
        <strong>{room.host}</strong>
        <small>
          {host
            ? l('You · Host', 'आप · होस्ट')
            : room.hostOnline
              ? l('Host', 'होस्ट')
              : l('Host away', 'होस्ट ऑफ़लाइन')}
        </small>
      </div>
      <span className="versus">VS</span>
      <div>
        {room.guest ? (
          <Avatar name={room.guest} />
        ) : (
          <span className="friend-empty">
            <UserRoundPlus aria-hidden="true" />
          </span>
        )}
        <strong>{room.guest || (host ? l('Your friend', 'आपका दोस्त') : l('You', 'आप'))}</strong>
        <small>
          {room.role === 'guest'
            ? l('You · Joined', 'आप · शामिल')
            : room.guest
              ? room.guestOnline
                ? l('Joined', 'शामिल')
                : l('Away', 'ऑफ़लाइन')
              : host
                ? l('Waiting…', 'इंतज़ार…')
                : l('Invited', 'निमंत्रण मिला')}
        </small>
      </div>
    </div>
  )
}

export function FriendChallenge({ lang, quiz, token, onClose, onStart }: Props) {
  const l = labels(lang)
  const [room, setRoom] = useState<FriendView>()
  const [deadline, setDeadline] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Failure>()
  const request = useRef<AbortController | null>(null)
  const content = useRef<HTMLDivElement>(null)
  const handlers = useRef({ onClose, onStart })
  handlers.current = { onClose, onStart }

  // Escape uses the same asynchronous leave/cancel path as the close button.
  useEffect(() => {
    const dialog = content.current?.closest('dialog')
    const preventEarlyClose = (event: Event) => event.preventDefault()
    dialog?.addEventListener('cancel', preventEarlyClose)
    return () => dialog?.removeEventListener('cancel', preventEarlyClose)
  }, [])

  // User actions take priority over status polls. An old status must never
  // overwrite a confirmed seat change or start a second match.
  const send = useCallback(async (action: FriendAction) => {
    const poll = action.type === 'status'
    const leaving = action.type === 'cancel' || action.type === 'leave'
    if (poll && request.current) return
    request.current?.abort()
    const active = (request.current = new AbortController())
    if (!poll) setBusy(true)
    try {
      const res = await fetch('/api/friend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify(action),
        signal: AbortSignal.any([active.signal, AbortSignal.timeout(7000)]),
      })
      const data: FriendResponse & { now: number } = await res.json()
      if (active.signal.aborted) return
      if (!res.ok && data.error !== 'session') throw Error('Room unavailable')
      if (data.friend?.phase === 'started') {
        handlers.current.onStart(data.friend.quiz)
        return
      }
      if (leaving && (!data.error || data.error === 'closed')) {
        handlers.current.onClose()
        return
      }
      if (data.error) {
        if (['closed', 'full', 'forbidden', 'session'].includes(data.error)) {
          setRoom(undefined)
          sessionStorage.removeItem('friend-room')
        }
        setError(data.error)
        return
      }
      if (!data.friend) throw Error('Room unavailable')
      const next = data.friend
      setRoom(next)
      setDeadline(Date.now() + next.expiresAt - data.now)
      setError(undefined)
      if (next.role !== 'visitor' && sessionStorage.getItem('friend-room') !== next.token)
        sessionStorage.setItem('friend-room', next.token)
    } catch {
      if (!active.signal.aborted) setError('connection')
    } finally {
      if (request.current === active) {
        request.current = null
        setBusy(false)
      }
    }
  }, [])

  const open = useCallback(() => {
    setRoom(undefined)
    setError(undefined)
    void send(token === undefined ? { type: 'create', lang, quiz } : { type: 'status', token })
  }, [lang, quiz, token, send])
  useEffect(() => {
    open()
    return () => {
      request.current?.abort()
      request.current = null
    }
  }, [open])

  const currentToken = room?.token
  useEffect(() => {
    if (!currentToken) return
    function refresh() {
      if (currentToken && !document.hidden && navigator.onLine)
        void send({ type: 'status', token: currentToken })
    }
    const timer = setInterval(refresh, 2000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('online', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('online', refresh)
    }
  }, [currentToken, send])

  function close() {
    if (busy) return
    if (!room || room.role === 'visitor' || error === 'connection') return onClose()
    void send({ type: room.role === 'host' ? 'cancel' : 'leave', token: room.token })
  }

  const failures: Record<Failure, string> = {
    closed: l(
      'This invite has expired or was cancelled.',
      'यह लिंक खत्म हो गया है या निमंत्रण रद्द हो गया है।',
    ),
    full: l('Another player has already accepted this challenge.', 'किसी और ने यह चुनौती स्वीकार कर ली है।'),
    forbidden: l('This invite is unavailable.', 'यह निमंत्रण उपलब्ध नहीं है।'),
    busy: l(
      'One of you is already playing. Finish that match first.',
      'एक खिलाड़ी पहले से खेल रहा है। पहले वह मैच खत्म करें।',
    ),
    cooldown: l(
      'Please wait a minute before playing another live match.',
      'अगले लाइव मैच के लिए एक मिनट रुकें।',
    ),
    offline: l(
      'The other player is away. Wait for them to return.',
      'दूसरा खिलाड़ी ऑफ़लाइन है। उनके वापस आने का इंतज़ार करें।',
    ),
    stale: l(
      'The other spot changed. Check who joined before starting.',
      'खिलाड़ी बदल गया है। शुरू करने से पहले नाम जाँचें।',
    ),
    session: l(
      'Your session ended. Reload the page to play again.',
      'सेशन खत्म हो गया। खेलने के लिए पेज फिर से खोलें।',
    ),
    connection: room
      ? l('Connection lost. Reconnecting…', 'कनेक्शन टूट गया। फिर जुड़ रहे हैं…')
      : l('Couldn’t open the challenge. Try again.', 'चुनौती नहीं खुल सकी। फिर कोशिश करें।'),
  }
  const host = room?.role === 'host'
  const visitor = room?.role === 'visitor'
  const waiting = host && !room?.guest
  const ready = room?.phase === 'ready'
  const title =
    host || token === undefined
      ? l('Challenge a friend', 'दोस्त को चुनौती दें')
      : l('Friend challenge', 'दोस्त की चुनौती')
  return (
    <Dialog title={title} onClose={close}>
      <div className="friend-room" ref={content}>
        {!room && !error && (
          <p role="status">
            <LoaderCircle className="spin" /> {l('Opening challenge…', 'चुनौती खुल रही है…')}
          </p>
        )}
        {room && (
          <>
            <div className="friend-topic">
              <QuizArt quiz={room.quiz} />
              <div>
                <strong>{quizName(room.quiz, lang)}</strong>
                <small>
                  {room.quiz === 'sprint'
                    ? l('60s • Unlimited', '60 सेकंड • असीमित')
                    : l(
                        `5 questions · ${room.quiz === 'maths' ? 25 : 20}s each`,
                        `5 सवाल · ${room.quiz === 'maths' ? 25 : 20} सेकंड हरेक`,
                      )}
                </small>
              </div>
            </div>
            <Seats room={room} lang={lang} />
            <p className="friend-status" role="status">
              {waiting
                ? l(
                    'Send the link to one friend. Come back here to start the match.',
                    'एक दोस्त को लिंक भेजें। मैच शुरू करने के लिए यहाँ वापस आएँ।',
                  )
                : visitor
                  ? room.hostOnline
                    ? l(
                        'Accept to take the second spot. Your friend starts the match.',
                        'खेलने के लिए चुनौती स्वीकार करें। आपका दोस्त मैच शुरू करेगा।',
                      )
                    : l(
                        'Your friend is away. You can accept when they return.',
                        'आपका दोस्त ऑफ़लाइन है। वापस आने पर चुनौती स्वीकार करें।',
                      )
                  : !ready
                    ? l('Waiting for your friend to return…', 'दोस्त के वापस आने का इंतज़ार है…')
                    : host
                      ? l('Both players are here. Ready to play?', 'दोनों खिलाड़ी आ गए। खेलें?')
                      : l(
                          `You’re in! Stay here while ${room.host} starts the match.`,
                          `आप जुड़ गए हैं! ${room.host} के मैच शुरू करने तक यहीं रहें।`,
                        )}
            </p>
          </>
        )}
        {error && (
          <p className="friend-error" role="alert">
            {failures[error]}
          </p>
        )}
        {room ? (
          <>
            {waiting ? (
              <InviteActions room={room} lang={lang} />
            ) : visitor ? (
              <button
                className="primary"
                disabled={!room.hostOnline || busy || !!error}
                onClick={() => {
                  gameAnalytics?.play({
                    quiz: room.quiz,
                    language: lang,
                    mode: 'live',
                    entry_point: 'friend',
                    is_open_match: false,
                  })
                  void send({ type: 'accept', token: room.token, lang })
                }}
              >
                <Swords />
                {l('Accept challenge', 'चुनौती स्वीकार करें')}
              </button>
            ) : (
              host && (
                <button
                  className="primary"
                  disabled={!ready || busy || !!error}
                  onClick={() => {
                    gameAnalytics?.play({
                      quiz: room.quiz,
                      language: lang,
                      mode: 'live',
                      entry_point: 'friend',
                      is_open_match: false,
                    })
                    void send({ type: 'start', token: room.token, revision: room.revision })
                  }}
                >
                  <Play fill="currentColor" />
                  {l('Start match', 'मैच शुरू करें')}
                </button>
              )
            )}
            <div className="friend-bottom">
              <TimeLeft lang={lang} deadline={deadline} />
              <button className="text" disabled={busy} onClick={close}>
                {host
                  ? l('Cancel challenge', 'चुनौती रद्द करें')
                  : visitor
                    ? l('Not now', 'अभी नहीं')
                    : l('Leave challenge', 'चुनौती छोड़ें')}
              </button>
            </div>
          </>
        ) : (
          error && (
            <>
              {error === 'connection' && (
                <button className="primary" disabled={busy} onClick={open}>
                  {l('Try again', 'फिर कोशिश करें')}
                </button>
              )}
              <button className="text" onClick={close}>
                {l('Back home', 'होम')}
              </button>
            </>
          )
        )}
      </div>
    </Dialog>
  )
}
