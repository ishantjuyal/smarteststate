import { sprintMs, type Lang, type Quiz } from '../../shared/game'

// Only the player's public score goes on the card. Five squares show a total,
// since finished matches don't expose the sequence of correct answers.
export type Result = { quiz: Quiz; label: string; lang: Lang; correct: number }

export function scorecard({ quiz, label, lang, correct }: Result, origin: string) {
  const hi = lang === 'hi'
  const sprint = quiz === 'sprint'
  const duration = sprintMs / 1000
  const unit = hi ? duration + ' सेकंड में सही जवाब' : 'correct in ' + duration + ' seconds'
  const mark = sprint ? String(correct) : correct + '/5'
  const score = !sprint ? mark : hi ? unit + ' · ' + mark : mark + ' ' + unit
  const invitation =
    !sprint && correct === 5
      ? hi
        ? 'आप भी 5/5 ला सकते हैं?'
        : 'Can you match it?'
      : hi
        ? 'क्या आप इससे ज़्यादा ला सकते हैं?'
        : 'Can you beat it?'
  const summary = 'Smartest State · ' + label + ' · ' + score
  const tiles = sprint ? '' : '\n' + '🟩'.repeat(correct) + '⬜'.repeat(5 - correct)
  const text = summary + tiles + '\n\n' + invitation
  const url = origin + '/?ref=match&quiz=' + quiz
  return { summary, text, url, invitation, label, correct, mark, sprint, unit, hi }
}

export async function drawScorecard(card: ReturnType<typeof scorecard>) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1200
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('Canvas unavailable')
  await document.fonts?.ready
  const navy = '#0b1330'
  const gold = '#ffb337'
  const mint = '#65e3ca'
  const cream = '#fffdf6'
  const font = '"Nunito Variable", "Noto Sans Devanagari", system-ui, sans-serif'
  const text = (value: string, y: number, size: number, color: string, weight = 950) => {
    ctx.font = weight + ' ' + size + 'px ' + font
    ctx.fillStyle = color
    ctx.fillText(value, 600, y, 1070)
  }
  const bg = ctx.createRadialGradient(600, 455, 50, 600, 455, 795)
  bg.addColorStop(0, '#203876')
  bg.addColorStop(0.5, '#142655')
  bg.addColorStop(1, navy)
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, 1200, 1200)
  ctx.fillStyle = '#a5c1ff1b'
  for (let x = 18; x < 1200; x += 36) for (let y = 12; y < 1200; y += 36) ctx.fillRect(x, y, 3, 3)
  ctx.fillStyle = '#cedbff42'
  for (const y of [157, 948]) ctx.fillRect(76, y, 1048, 2)
  // Keep the shield local so the exported canvas never depends on a remote asset.
  ctx.save()
  ctx.translate(100, 92)
  ctx.rotate(-0.14)
  ctx.fillStyle = gold
  ctx.fill(new Path2D('M0 -31 Q15 -22 27 -21 V2 Q27 22 0 32 Q-27 22 -27 2 V-21 Q-15 -22 0 -31'))
  ctx.fillStyle = navy
  ctx.fill(new Path2D('M6 -21 L-15 3 H-2 L-6 20 L16 -4 H2 Z'))
  ctx.restore()
  ctx.font = '950 48px ' + font
  ctx.fillStyle = cream
  ctx.fillText('Smartest', 143, 109)
  ctx.fillStyle = gold
  ctx.fillText('State', 143 + ctx.measureText('Smartest ').width, 109)
  ctx.textAlign = 'right'
  ctx.font = '900 31px ' + font
  ctx.fillStyle = '#cedbff'
  ctx.fillText(card.hi ? 'मेरा स्कोर' : 'MY SCORE', 1124, 103)
  ctx.textAlign = 'center'
  for (const [x, y, r, color] of [
    [149, 498, 39, gold],
    [1027, 676, 35, mint],
    [263, 716, 17, '#83a3ff'],
    [211, 384, 16, mint],
    [1005, 426, 19, '#bd9aff'],
    [101, 705, 14, '#bd9aff'],
  ] as const) {
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(r, r)
    ctx.fillStyle = color
    ctx.fill(new Path2D('M0 -1 Q.1 -.1 1 0 Q.1 .1 0 1 Q-.1 .1 -1 0 Q-.1 -.1 0 -1'))
    ctx.restore()
  }
  text(card.label, 325, 92, cream)
  text(card.mark, 708, 364, '#a14a17', 1000)
  text(card.mark, 696, 364, gold, 1000)
  if (card.sprint) {
    text(card.unit, 859, 61, cream, 900)
  } else {
    for (let i = 0; i < 5; i++) {
      ctx.save()
      ctx.translate(344 + 128 * i, 832)
      ctx.fillStyle = i < card.correct ? mint : '#344a7c'
      ctx.beginPath()
      ctx.roundRect(-50, -50, 100, 100, 26)
      ctx.fill()
      if (i < card.correct) {
        ctx.lineJoin = ctx.lineCap = 'round'
        ctx.strokeStyle = navy
        ctx.lineWidth = 9
        ctx.stroke(new Path2D('M-20 0 L-6 14 L21 -15'))
      } else {
        ctx.fillStyle = '#8ea3d2'
        ctx.beginPath()
        ctx.arc(0, 0, 7, 0, 2 * Math.PI)
        ctx.fill()
      }
      ctx.restore()
    }
  }
  text(card.invitation, 1060, 76, cream)
  text(new URL(card.url).hostname, 1143, 34, '#c7d7ff', 800)
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error('PNG unavailable'))), 'image/png')
  })
}
