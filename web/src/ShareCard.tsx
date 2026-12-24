import { useEffect, useMemo, useState } from 'react'
import { Check, Copy, Download, Share2 } from 'lucide-react'
import { drawScorecard, scorecard, type Result } from './scorecard'

type Image = { file: File; src: string }

export function ShareCard({ quiz, label, lang, correct }: Result) {
  const card = useMemo(
    () => scorecard({ quiz, label, lang, correct }, location.origin),
    [quiz, label, lang, correct],
  )
  const [image, setImage] = useState<Image | null>()
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  const l = (en: string, hi: string) => (lang === 'hi' ? hi : en)
  const message = card.text + '\n' + card.url

  // Prepare the PNG before the native share tap so the browser still has user activation.
  useEffect(() => {
    let closed = false
    let src: string | undefined
    drawScorecard(card)
      .then((blob) => {
        if (closed) return
        const file = new File([blob], 'smartest-state-' + quiz + '.png', { type: blob.type })
        src = URL.createObjectURL(file)
        setImage({ file, src })
      })
      .catch(() => {
        if (!closed) setImage(null)
      })
    return () => {
      closed = true
      if (src) URL.revokeObjectURL(src)
    }
  }, [card, quiz])

  const native = typeof navigator.share === 'function'
  const withImage = image && { title: 'Smartest State', files: [image.file], text: message }
  const payload: ShareData =
    withImage && navigator.canShare?.(withImage)
      ? withImage
      : { title: 'Smartest State', text: card.text, url: card.url }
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
      {image ? (
        <img src={image.src} width="1200" height="1200" alt={card.summary} />
      ) : (
        <p role="status">{image === null ? card.summary : l('Preparing your card…', 'कार्ड बन रहा है…')}</p>
      )}
      <p>
        {l('The link opens this quiz with new questions.', 'लिंक से यही क्विज़ नए सवालों के साथ खुलेगी।')}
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
        <button className={native ? 'secondary' : 'primary'} onClick={copy} aria-live="polite">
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
