import { sprintMs, type Lang, type Quiz } from '../../shared/game'
import {
  dailyCount,
  dailyTime,
  dailyTitle,
  dailyStreak,
  editionDate,
  type DailySummary,
} from '../../shared/daily'
import { siteName } from './pages'

// The optional name is chosen for this share only. Match squares show a total,
// since finished matches don't expose the sequence of correct answers.
export type Result = {
  quiz: Quiz
  label: string
  lang: Lang
  correct: number
  daily?: DailySummary
  name?: string
}

export function scorecard({ quiz, label, lang, correct, daily, name }: Result, origin: string) {
  const hi = lang === 'hi'
  const sprint = quiz === 'sprint'
  const duration = sprintMs / 1000
  const unit = hi ? duration + ' सेकंड में सही जवाब' : 'correct in ' + duration + ' seconds'
  const total = daily ? dailyCount : 5
  const mark = sprint ? String(correct) : correct + '/' + total
  const time = daily?.answerMs === undefined ? undefined : dailyTime(daily.answerMs, lang)
  let score = mark
  let invitation: string
  if (time) {
    score = hi ? time + ' में ' + mark : mark + ' in ' + time
    invitation = hi ? 'क्या आप और तेज़ हैं?' : "Think you're faster?"
  } else if (!sprint && correct === total) {
    invitation = hi ? 'आप भी ' + mark + ' ला सकते हैं?' : 'Can you match it?'
  } else {
    if (sprint) score = hi ? unit + ' · ' + mark : mark + ' ' + unit
    invitation = hi ? 'क्या आप इससे ज़्यादा ला सकते हैं?' : 'Can you beat it?'
  }
  const date = daily && editionDate(daily.day, lang)
  const streak = daily && dailyStreak(daily.streak, lang)
  const namedScore = name ? name + ' · ' + score : score
  const summary = [siteName, label, date, namedScore, daily && dailyTitle(correct, lang), streak]
    .filter(Boolean)
    .join(' · ')
  const marks = sprint ? [] : (daily?.results ?? Array.from({ length: total }, (_, i) => i < correct))
  const tiles = marks.map((ok, i) => (i % 5 === 0 ? '\n' : '') + (ok ? '🟩' : '⬜')).join('')
  const challenge = hi ? `आज का ${siteName} चैलेंज` : `Today's ${siteName} Challenge`
  let text: string
  if (time) {
    const heading =
      quiz === 'bollywood' ? (hi ? '🎬 डेली बॉलीवुड क्विज़' : '🎬 Daily Bollywood Quiz') : challenge
    text = heading + tiles + '\n' + namedScore + (hi ? '।' : '.') + '\n' + invitation
  } else if (daily) {
    text =
      challenge +
      (quiz === 'bollywood' ? (hi ? ' · बॉलीवुड' : ' · Bollywood') : '') +
      '\n' +
      namedScore +
      tiles
  } else {
    text = summary + tiles + '\n\n' + invitation
  }
  const url = origin + '/?ref=match&quiz=' + quiz + (daily ? '&daily=' + daily.day : '')
  return {
    name,
    time,
    title: daily && dailyTitle(correct, lang),
    summary,
    text,
    url,
    invitation,
    label,
    marks,
    mark,
    sprint,
    unit,
    hi,
    date,
    streak,
  }
}

export async function drawScorecard(card: ReturnType<typeof scorecard>) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1200
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('Canvas unavailable')
  await document.fonts?.ready
  const ink = '#201b29',
    purple = '#643ce5',
    yellow = '#ffda52'
  const sans = '"DM Sans Variable", "Noto Sans Devanagari", system-ui, sans-serif'
  const serif = '"Fraunces Variable", ' + sans
  function text(value: string, x: number, y: number, size: number, font = sans, color = ink, weight = 850) {
    ctx!.font = weight + ' ' + size + 'px ' + font
    ctx!.fillStyle = color
    ctx!.fillText(value, x, y, 1040)
  }
  function rect(x: number, y: number, w: number, h: number, r: number, fill: string) {
    ctx!.beginPath()
    ctx!.roundRect(x, y, w, h, r)
    ctx!.fillStyle = fill
    ctx!.fill()
    ctx!.lineWidth = 5
    ctx!.strokeStyle = ink
    ctx!.stroke()
  }
  ctx.fillStyle = yellow
  ctx.fillRect(0, 0, 1200, 1200)
  ctx.fillStyle = '#df932a'
  for (let x = 0; x < 1200; x += 19)
    for (let y = 0; y < 1200; y += 19) {
      if (x + y < 350 || x + y > 2050) {
        ctx.beginPath()
        ctx.arc(x, y, 3, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  rect(69, 76, 1074, 1068, 58, ink)
  rect(57, 62, 1074, 1068, 58, '#fffcf3')
  const logo = new Image()
  logo.src = '/favicon.svg'
  try {
    await logo.decode()
    ctx.drawImage(logo, 107, 95, 90, 90)
  } catch {
    /* The text-only wordmark still works if icons are blocked. */
  }
  text(siteName, 213, 158, 56, serif)
  ctx.textAlign = 'right'
  text(card.date ?? (card.hi ? 'मेरा स्कोर' : 'MATCH RESULT'), 1065, 151, 35, sans, ink, 700)
  ctx.fillStyle = ink
  ctx.fillRect(120, 210, 955, 4)
  ctx.textAlign = 'center'
  if (card.name) {
    text(card.name, 600, 277, 48, sans, purple)
    text(card.label, 600, 360, card.date ? 66 : 80, serif)
  } else {
    text(card.label, 600, 334, card.date ? 78 : 92, serif)
  }
  const y = card.date ? 558 : 680,
    size = (card.date ? 248 : 354) - (card.name ? 28 : 0)
  text(card.mark, 607, y + 9, size, serif, ink)
  text(card.mark, 600, y, size, serif, purple)
  if (card.title) text(card.time ? card.title + ' · ' + card.time : card.title, 600, 661, 61, serif)
  if (card.streak) text(card.streak, 600, 929, 40, sans, purple)
  if (card.sprint) text(card.unit, 600, 800, 58)
  for (const [i, correct] of card.marks.entries()) {
    ctx.save()
    ctx.translate(368 + 116 * (i % 5), card.date ? 737 + 94 * Math.floor(i / 5) : 808)
    rect(-44, -38, 88, 76, 18, correct ? '#8fe3b3' : '#eae8ef')
    ctx.lineJoin = ctx.lineCap = 'round'
    ctx.lineWidth = 8
    ctx.strokeStyle = correct ? ink : '#a09ca9'
    ctx.stroke(new Path2D(correct ? 'M-19 0 L-5 14 L19 -14' : 'M-11 0H11'))
    ctx.restore()
  }
  text(card.invitation, 600, card.date ? 1018 : 972, 62, serif)
  text(new URL(card.url).hostname, 600, 1080, 33, sans, ink, 650)
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error('PNG unavailable'))), 'image/png')
  })
}
