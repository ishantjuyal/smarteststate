import { useEffect, useMemo, useState } from 'react'
import { Check, Copy, Download, Share2 } from 'lucide-react'
import { validDisplayName } from '../../shared/account'
import { siteName } from './pages'
import { drawScorecard, scorecard, type Result } from './scorecard'

type Image = { file: File; src: string }

export function ShareCard({
  quiz,
  label,
  lang,
  correct,
  daily,
  defaultName,
}: Omit<Result, 'name'> & { defaultName?: string }) {
  const [include, setInclude] = useState(false)
  const [draft, setDraft] = useState(defaultName ?? '')
  const name = include ? draft.trim().normalize('NFC') : undefined
  const invalid = include && !validDisplayName(name)
  const card = useMemo(
    () => scorecard({ quiz, label, lang, correct, daily, name: invalid ? undefined : name }, location.origin),
    [quiz, label, lang, correct, daily, name, invalid],
  )
  const [rendered, setRendered] = useState<{ card: typeof card; image: Image | null }>()
  // Never expose a previous PNG, even in the render before the effect runs.
  const image = rendered?.card === card ? rendered.image : undefined
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  const l = (en: string, hi: string) => (lang === 'hi' ? hi : en)
  const message = card.text + '\n' + card.url

  // Prepare the PNG before the native share tap so the browser still has user activation.
  useEffect(() => {
    setCopied(false)
    setFailed(false)
    if (invalid) return
    let closed = false
    let src: string | undefined
    drawScorecard(card)
      .then((blob) => {
        if (closed) return
        const file = new File([blob], 'big-head-quiz-' + (daily ? 'daily-' + daily.day : quiz) + '.png', {
          type: blob.type,
        })
        src = URL.createObjectURL(file)
        setRendered({ card, image: { file, src } })
      })
      .catch(() => {
        if (!closed) setRendered({ card, image: null })
      })
    return () => {
      closed = true
      if (src) URL.revokeObjectURL(src)
    }
  }, [card, quiz, daily, invalid])

  const native = typeof navigator.share === 'function'
  const withImage = image && { title: siteName, files: [image.file], text: message }
  const payload: ShareData =
    withImage && navigator.canShare?.(withImage)
      ? withImage
      : { title: siteName, text: card.text, url: card.url }
  async function share() {
    setFailed(false)
    try {
      await navigator.share(payload)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setFailed(true)
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(message)
      setCopied(true)
      setFailed(false)
    } catch {
      prompt(l('Copy your result', 'नतीजा कॉपी करें'), message)
    }
  }

  return (
    <div className="share-card">
      <label className="share-name">
        <input type="checkbox" checked={include} onChange={(event) => setInclude(event.target.checked)} />
        {l('Show my name', 'मेरा नाम दिखाएँ')}
      </label>
      {include && (
        <div className="account-field">
          <label htmlFor="share-name">{l('Name on this card', 'इस कार्ड पर नाम')}</label>
          <input
            id="share-name"
            autoComplete="off"
            maxLength={36}
            dir="auto"
            value={draft}
            aria-invalid={invalid}
            onChange={(event) => setDraft(event.target.value)}
          />
          <small>
            {l(
              'Only for this share. Your profile stays the same.',
              'सिर्फ़ इस बार के लिए। आपकी प्रोफ़ाइल वही रहेगी।',
            )}
          </small>
        </div>
      )}
      {image ? (
        <img src={image.src} width="1200" height="1200" alt={card.summary} />
      ) : (
        <p role="status" className="share-placeholder">
          {invalid
            ? l(
                'Enter a name up to 36 characters. Leave out email addresses.',
                '36 अक्षरों तक का नाम लिखें। ईमेल पता न लिखें।',
              )
            : image === null
              ? card.summary
              : l('Preparing your card…', 'कार्ड बन रहा है…')}
        </p>
      )}
      <p>
        {daily
          ? l(
              'Friends get the same questions until midnight IST.',
              'भारतीय समय के अनुसार रात 12 बजे तक दोस्तों को यही सवाल मिलेंगे।',
            )
          : l('The link opens this quiz with new questions.', 'लिंक से यही क्विज़ नए सवालों के साथ खुलेगी।')}
      </p>
      {native && (
        <button className="primary" disabled={image === undefined} onClick={share}>
          <Share2 />
          {payload.files
            ? l('Share card', 'कार्ड शेयर करें')
            : l('Share score & link', 'स्कोर और लिंक शेयर करें')}
        </button>
      )}
      <div className="share-options">
        <button
          className={native ? 'secondary' : 'primary'}
          disabled={invalid}
          onClick={copy}
          aria-live="polite"
        >
          {copied ? <Check /> : <Copy />}
          {copied ? l('Copied', 'कॉपी किया') : l('Copy score & link', 'स्कोर और लिंक कॉपी करें')}
        </button>
        {image && (
          <a className="secondary" href={image.src} download={image.file.name}>
            <Download />
            {l('Save image', 'कार्ड सेव करें')}
          </a>
        )}
      </div>
      {failed && (
        <p role="status">
          {l('Sharing failed. Try copying your score.', 'शेयर नहीं हुआ। स्कोर कॉपी करके देखें।')}
        </p>
      )}
    </div>
  )
}
