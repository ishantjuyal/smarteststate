import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { Lang } from '../../shared/game'
import { accountRequest, type Failure } from './accountApi'
import { labels } from './Competition'

type GoogleIdentity = {
  initialize(options: {
    client_id: string
    nonce: string
    auto_select: false
    button_auto_select: false
    ux_mode: 'popup'
    callback: (response: { credential: string }) => void
  }): void
  renderButton(
    element: HTMLElement,
    options: {
      type: 'standard'
      size: 'large'
      theme: 'outline'
      locale: Lang
      width: string
    },
  ): void
}

let pending: Promise<GoogleIdentity> | undefined

// Load only after a player opens sign-in. A blocked request must leave play available.
function loadGoogle(lang: Lang) {
  if (pending) return pending
  pending = new Promise<GoogleIdentity>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client?hl=' + lang
    script.async = true
    function fail() {
      clearTimeout(timeout)
      script.remove()
      pending = undefined
      reject()
    }
    const timeout = setTimeout(fail, 12000)
    script.onerror = fail
    script.onload = () => {
      clearTimeout(timeout)
      const id = (window as Window & { google?: { accounts?: { id?: GoogleIdentity } } }).google?.accounts?.id
      if (id) resolve(id)
      else fail()
    }
    document.head.appendChild(script)
  })
  return pending
}

export function GoogleButton({
  lang,
  clientId,
  action,
  proof,
  verify,
  fail,
}: {
  lang: Lang
  clientId: string
  action: 'signin' | 'link' | 'delete'
  proof?: string
  verify: (nonce: string, credential: string) => void
  fail: (error: Failure) => void
}) {
  const l = labels(lang)
  const host = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  const onVerify = useEffectEvent(verify)
  const onError = useEffectEvent(fail)
  useEffect(() => {
    const element = host.current!
    let closed = false
    async function render() {
      // Linking has already bound the legacy credentials to this one-use nonce.
      const result = proof
        ? { nonce: proof }
        : await accountRequest<{ nonce: string }>({ type: 'begin', action })
      if (closed) return
      if ('error' in result) return onError(result.error)
      const id = await loadGoogle(lang)
      if (closed) return
      const { nonce } = result
      // Only one challenge is mounted at a time. Never prompt for automatic sign-in.
      id.initialize({
        client_id: clientId,
        nonce,
        auto_select: false,
        button_auto_select: false,
        ux_mode: 'popup',
        callback({ credential }) {
          if (closed) return
          closed = true
          if (!credential) onError('google')
          else onVerify(nonce, credential)
        },
      })
      id.renderButton(element, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        locale: lang,
        width: String(Math.min(400, element.clientWidth)),
      })
      setReady(true)
    }
    void render().catch(() => {
      if (!closed) onError('google')
    })
    return () => {
      closed = true
      element.replaceChildren()
    }
  }, [action, clientId, lang, proof])
  return (
    <div className="google-signin">
      {!ready && <p role="status">{l('Preparing Google sign-in…', 'Google लॉग इन तैयार हो रहा है…')}</p>}
      <div ref={host} />
    </div>
  )
}
