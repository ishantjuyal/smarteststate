import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Check, Copy, KeyRound, LoaderCircle, LogOut, Trash2, UserRound } from 'lucide-react'
import type { AccountOptions } from '../../shared/account'
import { Password, Username, RecoveryCode } from './AccountFields'
import { GoogleAccount } from './GoogleAccount'
import { accountRequest, type AccountProps, type Failure } from './accountApi'
import { labels } from './Competition'
import { Dialog } from './Dialog'

type Screen = 'register' | 'login' | 'recover' | 'password' | 'manage' | 'delete'
export function Account(props: AccountProps) {
  const { profile, lang, onClose } = props
  const l = labels(lang)
  const [options, setOptions] = useState<AccountOptions>()
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [legacy, setLegacy] = useState(profile.account === 'legacy')
  useEffect(() => {
    let closed = false
    setFailed(false)
    void accountRequest<AccountOptions>({ type: 'options' }).then((result) => {
      if (closed) return
      if ('error' in result) setFailed(true)
      else setOptions(result)
    })
    return () => {
      closed = true
    }
  }, [retry])
  if (!options)
    return (
      <Dialog title={l('Your account', 'आपका खाता')} onClose={onClose}>
        {failed ? (
          <button className="text" onClick={() => setRetry((v) => v + 1)}>
            {l('Couldn’t load account options. Retry', 'खाते के विकल्प नहीं मिले। फिर कोशिश करें')}
          </button>
        ) : (
          <p role="status">{l('Loading…', 'लोड हो रहा है…')}</p>
        )}
      </Dialog>
    )
  if (
    legacy ||
    (!options.googleClientId && profile.account !== 'google' && (options.registration || options.legacyLogin))
  ) {
    return <PasswordAccount {...props} options={options} onGoogle={() => setLegacy(false)} />
  }
  return <GoogleAccount {...props} options={options} onLegacy={() => setLegacy(true)} />
}

function PasswordAccount({
  lang,
  profile,
  onClose,
  onChanged,
  onDeleted,
  options,
  onGoogle,
}: AccountProps & { options: AccountOptions; onGoogle: () => void }) {
  const l = labels(lang)
  const [screen, setScreen] = useState<Screen>(
    profile.account === 'legacy' ? 'manage' : options.registration ? 'register' : 'login',
  )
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
  const errors: Partial<Record<Failure, string>> = {
    invalid: l('Check the fields and try again.', 'जानकारी जाँचें और फिर कोशिश करें।'),
    taken: l('That username is taken or reserved. Try another.', 'यह यूज़रनेम उपलब्ध नहीं है। दूसरा चुनें।'),
    credentials:
      screen === 'recover'
        ? l('Check your username and latest recovery code.', 'यूज़रनेम और सबसे नया रिकवरी कोड जाँचें।')
        : confirmPassword
          ? l('Check your current password.', 'अपना मौजूदा पासवर्ड जाँचें।')
          : l('Check your username and password.', 'यूज़रनेम और पासवर्ड जाँचें।'),
    active: l(
      'Finish your match, cancel your search or leave your invitation first.',
      'पहले मैच पूरा करें, खोज रद्द करें या आमंत्रण से बाहर निकलें।',
    ),
    disabled: l(
      'Password sign-in is no longer available. Connect Google to keep your player.',
      'पासवर्ड से लॉग इन अब उपलब्ध नहीं है। प्रोफ़ाइल बनाए रखने के लिए Google जोड़ें।',
    ),
    slow: l(
      'Too many attempts. Wait a moment and try again.',
      'बहुत सारे प्रयास हुए। थोड़ा रुककर फिर कोशिश करें।',
    ),
    session: l('Your session changed. Reload the page to continue.', 'आपका सत्र बदल गया है। पेज फिर खोलें।'),
    retry: l('Couldn’t reach the server. Please try again.', 'सर्वर से संपर्क नहीं हुआ। फिर कोशिश करें।'),
  }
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
    const result = await accountRequest<{ code?: string }>(action)
    if ('error' in result) setError(result.error)
    else if (screen === 'delete') onDeleted()
    else if (result.code) setCode(result.code)
    else if (screen === 'login' || screen === 'manage') onChanged()
    else setError('retry')
    setBusy(false)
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
    <Dialog title={title} locked={locked} onClose={onClose}>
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
                  {options.googleClientId && (
                    <>
                      <p>
                        {l(
                          'Keep your points and streak when password sign-in ends.',
                          'पासवर्ड से लॉग इन बंद होने पर भी अपने अंक और स्ट्रीक बनाए रखें।',
                        )}
                      </p>
                      <button type="button" className="primary" onClick={onGoogle}>
                        {l('Connect Google', 'Google जोड़ें')}
                      </button>
                    </>
                  )}
                  {options.legacyLogin && (
                    <button type="button" className="secondary" onClick={() => select('password')}>
                      <KeyRound />
                      {l('Change password', 'पासवर्ड बदलें')}
                    </button>
                  )}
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
                        'Guest progress stays separate on this browser. Sign out to return to it while the guest cookie is valid.',
                        'गेस्ट की प्रगति इस ब्राउज़र में अलग रहेगी। गेस्ट कुकी की अवधि खत्म होने से पहले लॉग आउट करके वापस आ सकते हैं।',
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
                    <Username
                      lang={lang}
                      username={username}
                      onChange={setUsername}
                      register={screen === 'register'}
                    />
                  )}
                  {screen === 'recover' && <RecoveryCode lang={lang} />}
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
                      {options.googleClientId && (
                        <button type="button" className="text" onClick={onGoogle}>
                          {l('Back to Google sign-in', 'Google लॉग इन पर वापस जाएँ')}
                        </button>
                      )}
                      {options.registration && screen !== 'register' && (
                        <button type="button" className="text" onClick={() => select('register')}>
                          {l('Create account', 'खाता बनाएँ')}
                        </button>
                      )}
                      {options.legacyLogin && screen !== 'login' && (
                        <button type="button" className="text" onClick={() => select('login')}>
                          {l('Log in', 'लॉग इन करें')}
                        </button>
                      )}
                      {options.legacyLogin && screen !== 'recover' && (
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
