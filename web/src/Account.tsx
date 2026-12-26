import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, Copy, Eye, EyeOff, KeyRound, LoaderCircle, LogOut, Trash2, UserRound } from 'lucide-react'
import type { Lang, Profile } from '../../shared/game'
import { labels } from './Competition'
import { Dialog } from './Dialog'
import './account.css'

type Screen = 'register' | 'login' | 'recover' | 'password' | 'manage' | 'delete'
type Failure = 'invalid' | 'taken' | 'credentials' | 'active' | 'slow' | 'session' | 'retry'
type Response = { ok: true; code?: string } | { error: Failure }

function Password({
  lang,
  label,
  purpose,
}: {
  lang: Lang
  label: string
  purpose: 'login' | 'current' | 'new'
}) {
  const [visible, setVisible] = useState(false)
  const l = labels(lang)
  const field = purpose === 'current' ? 'current' : 'password'
  const id = 'account-' + field
  return (
    <div className="account-field">
      <label htmlFor={id}>{label}</label>
      <div className="account-secret">
        <input
          id={id}
          name={field}
          type={visible ? 'text' : 'password'}
          autoComplete={purpose === 'new' ? 'new-password' : 'current-password'}
          minLength={10}
          maxLength={128}
          required
          aria-describedby={purpose === 'new' ? 'password-guide' : undefined}
        />
        <button
          type="button"
          aria-label={visible ? l('Hide password', 'पासवर्ड छिपाएँ') : l('Show password', 'पासवर्ड दिखाएँ')}
          aria-controls={id}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff /> : <Eye />}
        </button>
      </div>
      {purpose === 'new' && <small id="password-guide">{l('10–128 characters', '10 से 128 अक्षर')}</small>}
    </div>
  )
}

export function Account({
  lang,
  profile,
  onClose,
  onChanged,
  onDeleted,
}: {
  lang: Lang
  profile: Profile
  onClose: () => void
  onChanged: () => void
  onDeleted: () => void
}) {
  const l = labels(lang)
  const [screen, setScreen] = useState<Screen>(profile.username ? 'manage' : 'register')
  const [username, setUsername] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Failure>()
  const [code, setCode] = useState('')
  const [copy, setCopy] = useState<'done' | 'manual'>()
  const content = useRef<HTMLDivElement>(null)
  const locked = busy || !!code
  const confirmPassword = screen === 'password' || screen === 'delete'
  const deleteLabel = l('Delete account', 'खाता हटाएँ')
  const title = code
    ? l('Save your recovery code', 'अपना रिकवरी कोड सहेजें')
    : {
        register: l('Create account', 'खाता बनाएँ'),
        login: l('Log in', 'लॉग इन करें'),
        recover: l('Recover account', 'खाता वापस पाएँ'),
        password: l('Change password', 'पासवर्ड बदलें'),
        manage: l('Your account', 'आपका खाता'),
        delete: deleteLabel,
      }[screen]
  const errors = {
    invalid: l('Check the fields and try again.', 'जानकारी जाँचें और फिर कोशिश करें।'),
    taken: l('That username is taken or reserved. Try another.', 'यह यूज़रनेम उपलब्ध नहीं है। दूसरा चुनें।'),
    credentials:
      screen === 'recover'
        ? l('Check your username and latest recovery code.', 'यूज़रनेम और सबसे नया रिकवरी कोड जाँचें।')
        : confirmPassword
          ? l('Check your current password.', 'अपना मौजूदा पासवर्ड जाँचें।')
          : l('Check your username and password.', 'यूज़रनेम और पासवर्ड जाँचें।'),
    active: l('Finish your match or cancel your search first.', 'पहले मैच पूरा करें या खोज रद्द करें।'),
    slow: l(
      'Too many attempts. Wait a moment and try again.',
      'बहुत सारे प्रयास हुए। थोड़ा रुककर फिर कोशिश करें।',
    ),
    session: l('Your session changed. Reload the page to continue.', 'आपका सत्र बदल गया है। पेज फिर खोलें।'),
    retry: l('Couldn’t reach the server. Please try again.', 'सर्वर से संपर्क नहीं हुआ। फिर कोशिश करें।'),
  }
  // A native dialog otherwise closes on Escape even if its React callback does nothing.
  useEffect(() => {
    if (!locked) return
    const dialog = content.current?.closest('dialog')
    const preventClose = (event: Event) => event.preventDefault()
    dialog?.addEventListener('cancel', preventClose)
    return () => dialog?.removeEventListener('cancel', preventClose)
  }, [locked])
  useEffect(() => {
    const container = content.current
    container?.closest('dialog')?.scrollTo(0, 0)
    container?.querySelector<HTMLElement>('input:not([type=hidden]),button')?.focus()
  }, [screen, code])

  function select(next: Screen) {
    setError(undefined)
    setScreen(next)
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (locked) return
    const data = new FormData(event.currentTarget)
    const password = data.get('password')
    const action =
      screen === 'manage'
        ? { type: 'logout' }
        : confirmPassword
          ? { type: screen, current: data.get('current'), ...(screen === 'password' && { password }) }
          : {
              type: screen,
              username: username.trim(),
              password,
              ...(screen === 'recover' && { code: String(data.get('code')).trim() }),
            }
    setBusy(true)
    setError(undefined)
    try {
      const response = await fetch('/api/account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action),
        signal: AbortSignal.timeout(20_000),
      })
      const result: Response = await response.json()
      if ('error' in result) setError(result.error)
      else if (!response.ok || !result.ok) setError('retry')
      else if (screen === 'delete') onDeleted()
      else if (result.code) setCode(result.code)
      else if (screen === 'login' || screen === 'manage') onChanged()
      else setError('retry')
    } catch {
      setError('retry')
    } finally {
      setBusy(false)
    }
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code)
      setCopy('done')
    } catch {
      setCopy('manual')
    }
  }

  return (
    <Dialog
      title={title}
      onClose={() => {
        if (!locked) onClose()
      }}
    >
      <div className="account" ref={content} data-locked={locked}>
        {code ? (
          <div className="account-stack">
            <p className="account-name">
              <UserRound />
              <strong>{username || profile.name}</strong>
            </p>
            <p>
              {l(
                'Keep this single-use code somewhere private. You’ll need it and your username to reset your password. It won’t appear again.',
                'इस कोड को सुरक्षित रखें। पासवर्ड बदलने के लिए यूज़रनेम और इस कोड की ज़रूरत होगी। कोड एक बार इस्तेमाल होगा और दोबारा नहीं दिखेगा।',
              )}
            </p>
            <div className="account-code">
              <code dir="ltr">{code}</code>
              <button className="text" onClick={copyCode}>
                {copy === 'done' ? <Check /> : <Copy />}
                {copy === 'done' ? l('Copied', 'कॉपी हो गया') : l('Copy code', 'कोड कॉपी करें')}
              </button>
            </div>
            {copy === 'manual' && (
              <p role="status">{l('Select the code and copy it manually.', 'कोड चुनकर खुद कॉपी करें।')}</p>
            )}
            <button className="primary" onClick={onChanged}>
              <Check />
              {l('I saved my code', 'मैंने कोड सहेज लिया है')}
            </button>
          </div>
        ) : (
          <form key={screen} onSubmit={submit} aria-busy={busy}>
            <fieldset className="account-stack" disabled={busy}>
              {screen === 'manage' ? (
                <>
                  <p className="account-name">
                    <UserRound />
                    <strong>{profile.name}</strong>
                  </p>
                  <button type="button" className="secondary" onClick={() => select('password')}>
                    <KeyRound />
                    {l('Change password', 'पासवर्ड बदलें')}
                  </button>
                </>
              ) : (
                <>
                  {screen === 'register' && (
                    <p>
                      {l(
                        'Keep your guest history and ' +
                          profile.totalPoints +
                          ' points. Your new username will appear in matches and rankings.',
                        'आपके गेस्ट मैच और ' +
                          profile.totalPoints +
                          ' अंक बने रहेंगे। मैच और रैंकिंग में नया यूज़रनेम दिखेगा।',
                      )}
                    </p>
                  )}
                  {(screen === 'login' || screen === 'recover') && (
                    <p>
                      {l(
                        'Signing in replaces this browser’s guest profile. Guest points and matches won’t transfer.',
                        'लॉग इन करने पर इस ब्राउज़र की गेस्ट प्रोफ़ाइल बदल जाएगी। गेस्ट के अंक और मैच खाते में नहीं जुड़ेंगे।',
                      )}
                    </p>
                  )}
                  {screen === 'password' || screen === 'recover' ? (
                    <p className="account-notice">
                      {l(
                        'Resetting your password signs out other devices and replaces your recovery code.',
                        'पासवर्ड बदलने पर दूसरे डिवाइस से लॉग आउट हो जाएगा और नया रिकवरी कोड मिलेगा।',
                      )}
                    </p>
                  ) : null}
                  {screen === 'delete' && (
                    <p className="account-notice">
                      {l(
                        'This permanently deletes the account ' +
                          profile.name +
                          ', signs you out on every device and removes your reports. Past match records will remain.',
                        'इससे आपका खाता ' +
                          profile.name +
                          ' हमेशा के लिए हट जाएगा। सभी डिवाइस से लॉग आउट हो जाएगा और आपकी रिपोर्ट हट जाएँगी। पुराने मैचों के रिकॉर्ड बने रहेंगे।',
                      )}
                    </p>
                  )}
                  {confirmPassword ? (
                    <>
                      <input type="hidden" autoComplete="username" value={profile.name} readOnly />
                      <Password
                        lang={lang}
                        label={l('Current password', 'मौजूदा पासवर्ड')}
                        purpose="current"
                      />
                    </>
                  ) : (
                    <div className="account-field">
                      <label htmlFor="account-username">{l('Username', 'यूज़रनेम')}</label>
                      <input
                        id="account-username"
                        name="username"
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        required
                        minLength={3}
                        maxLength={18}
                        pattern="[A-Za-z][A-Za-z0-9_]{2,17}"
                        value={username}
                        onChange={(event) => setUsername(event.target.value)}
                        aria-describedby={screen === 'register' ? 'username-guide' : undefined}
                      />
                      {screen === 'register' && (
                        <small id="username-guide">
                          {l(
                            '3–18 characters. Start with A–Z. Use letters, numbers or underscores. Case doesn’t matter.',
                            '3 से 18 अक्षर। अंग्रेज़ी अक्षर से शुरू करें। अक्षर, अंक और _ मान्य हैं। बड़े और छोटे अक्षर एक जैसे हैं।',
                          )}
                        </small>
                      )}
                    </div>
                  )}
                  {screen === 'recover' && (
                    <div className="account-field">
                      <label htmlFor="account-code">{l('Recovery code', 'रिकवरी कोड')}</label>
                      <input
                        id="account-code"
                        name="code"
                        autoComplete="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        required
                      />
                    </div>
                  )}
                  {screen !== 'delete' && (
                    <Password
                      lang={lang}
                      purpose={screen === 'login' ? 'login' : 'new'}
                      label={
                        screen === 'recover' || screen === 'password'
                          ? l('New password', 'नया पासवर्ड')
                          : l('Password', 'पासवर्ड')
                      }
                    />
                  )}
                </>
              )}
              {error && (
                <p className="account-error" role="alert">
                  {errors[error] || errors.retry}
                </p>
              )}
              <button
                className={screen === 'manage' ? 'text' : 'primary'}
                type="submit"
                style={screen === 'delete' ? { backgroundColor: 'var(--red)' } : undefined}
              >
                {busy ? <LoaderCircle className="spin" /> : screen === 'manage' && <LogOut />}
                {screen === 'manage' ? l('Sign out', 'लॉग आउट करें') : title}
              </button>
              {screen === 'manage' ? (
                <button
                  type="button"
                  className="text"
                  style={{ color: 'var(--red)' }}
                  onClick={() => select('delete')}
                >
                  <Trash2 />
                  {deleteLabel}
                </button>
              ) : (
                <div className="account-links">
                  {confirmPassword ? (
                    <button type="button" className="text" onClick={() => select('manage')}>
                      {l('Cancel', 'रद्द करें')}
                    </button>
                  ) : (
                    <>
                      {screen !== 'register' && (
                        <button type="button" className="text" onClick={() => select('register')}>
                          {l('Create account', 'खाता बनाएँ')}
                        </button>
                      )}
                      {screen !== 'login' && (
                        <button type="button" className="text" onClick={() => select('login')}>
                          {l('Log in', 'लॉग इन करें')}
                        </button>
                      )}
                      {screen !== 'recover' && (
                        <button type="button" className="text" onClick={() => select('recover')}>
                          {l('Recover account', 'खाता वापस पाएँ')}
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
            </fieldset>
          </form>
        )}
      </div>
    </Dialog>
  )
}
