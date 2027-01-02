import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { LoaderCircle, LogOut, Trash2, UserRound } from 'lucide-react'
import {
  validDisplayName,
  validUsername,
  type AccountOptions,
  type GoogleChoice,
  type GooglePreview,
  type Progress,
} from '../../shared/account'
import { dailyStreak } from '../../shared/daily'
import type { Lang } from '../../shared/game'
import { Password, RecoveryCode, Username } from './AccountFields'
import { accountRequest, type AccountProps, type Failure } from './accountApi'
import { labels } from './Competition'
import { Dialog } from './Dialog'
import { GoogleButton } from './GoogleButton'
import { siteName } from './pages'

type Step = 'signin' | 'proof' | 'remove' | 'link' | 'manage' | 'rename' | 'delete' | 'review'

type Names = { username: string; display: string }
type AccountError = Failure | 'username'

function NameFields({
  lang,
  names,
  onChange,
  usernameError,
  displayError,
}: {
  lang: Lang
  names: Names
  onChange: (value: Names) => void
  usernameError?: string
  displayError?: string
}) {
  const l = labels(lang)
  const { username, display } = names
  return (
    <>
      <Username
        lang={lang}
        choosing
        username={username}
        onChange={(value) => onChange({ ...names, username: value })}
        error={usernameError}
      />
      <div className="account-field">
        <label htmlFor="public-name">{l('Display name', 'दिखने वाला नाम')}</label>
        <input
          id="public-name"
          dir="auto"
          autoComplete="off"
          maxLength={36}
          value={display}
          placeholder={username.trim() || l('Same as username', 'यूज़रनेम जैसा')}
          onChange={(e) => onChange({ ...names, display: e.target.value })}
          aria-invalid={displayError ? true : undefined}
          aria-describedby={displayError ? 'display-error' : 'name-guide'}
        />
        {displayError && (
          <p role="alert" className="account-error" id="display-error">
            {displayError}
          </p>
        )}
        <small id="name-guide">
          {l(
            'Shown on public leaderboards. Leave blank to use your username, or enter up to 36 characters.',
            'यह नाम सार्वजनिक लीडरबोर्ड पर दिखेगा। यूज़रनेम दिखाने के लिए खाली छोड़ें या 36 अक्षरों तक का नाम लिखें।',
          )}
        </small>
      </div>
    </>
  )
}

function ProgressCard({ lang, title, data }: { lang: Lang; title: string; data: Progress }) {
  const l = labels(lang)
  return (
    <div className="account-record">
      <strong dir="auto">{title}</strong>
      <p>
        {data.totalPoints} {l('points', 'अंक')} · {data.played}{' '}
        {l(data.played === 1 ? 'match' : 'matches', 'मैच')}
        {data.streak > 0 && ' · ' + dailyStreak(data.streak, lang)}
      </p>
      <p>
        {l('Today', 'आज')} ·{' '}
        {data.today === 'done'
          ? l('Finished', 'पूरा हुआ')
          : data.today === 'playing'
            ? l('In progress', 'जारी है')
            : l('Not started', 'शुरू नहीं हुआ')}
      </p>
    </div>
  )
}

function Review({
  lang,
  preview,
  confirm,
  children,
}: {
  lang: Lang
  preview: GooglePreview
  confirm: (choice: GoogleChoice) => void
  children: ReactNode
}) {
  const l = labels(lang)
  const { kind, player, guest, merged } = preview
  if (kind === 'delete')
    return (
      <>
        <p className="account-notice">
          {l(
            `Permanently delete ${preview.name} from ${siteName}? This signs you out everywhere and removes your sign-in details, imported profiles, reports and rankings. Past match records remain. Your Google account is unaffected.`,
            `${siteName} से ${preview.name} को हमेशा के लिए हटाएँ? सभी डिवाइस से लॉग आउट होगा और लॉग इन की जानकारी, जोड़ी गई प्रोफ़ाइल, रिपोर्ट और रैंकिंग हट जाएँगी। पुराने मैचों का रिकॉर्ड रहेगा। आपके Google खाते पर कोई असर नहीं होगा।`,
          )}
        </p>
        <button className="primary danger" onClick={() => confirm('delete')}>
          {l('Delete account', 'खाता हटाएँ')}
        </button>
      </>
    )
  return (
    <>
      <ProgressCard
        lang={lang}
        title={kind === 'new' ? l('Your guest progress', 'गेस्ट की प्रगति') : preview.name}
        data={player}
      />
      {kind === 'link' && (
        <p className="account-notice">
          {l(
            'Connecting Google keeps this player and signs out your other devices. Your old password and recovery code will stop working.',
            'Google जोड़ने पर यह प्रोफ़ाइल बनी रहेगी और बाकी डिवाइस से लॉग आउट होगा। पुराने पासवर्ड और रिकवरी कोड से फिर लॉग इन नहीं कर सकेंगे।',
          )}
        </p>
      )}
      {(kind === 'new' || kind === 'link') && children}
      {guest ? (
        <>
          <ProgressCard lang={lang} title={l('Guest on this browser', 'इस ब्राउज़र का गेस्ट')} data={guest} />
          <p>
            {l(
              'Keep this guest separate to return to it when you sign out on this browser, while its cookie is valid.',
              'गेस्ट को अलग रखने पर कुकी की अवधि खत्म होने से पहले इसी ब्राउज़र पर लॉग आउट करके वापस आ सकते हैं।',
            )}
          </p>
          <button className="primary" onClick={() => confirm('separate')}>
            {l('Keep separate', 'अलग रखें')}
          </button>
          {merged && (
            <>
              <p>
                {l(
                  `Importing saves ${merged.played} guest ${merged.played === 1 ? 'match' : 'matches'} and ${merged.totalPoints} points separately. Your account keeps ${player.totalPoints} points and will have a ${dailyStreak(merged.streak, lang)}.`,
                  `इतिहास जोड़ने पर गेस्ट के ${merged.played} मैच और ${merged.totalPoints} अंक अलग सहेजे जाएँगे। खाते के ${player.totalPoints} अंक बने रहेंगे। स्ट्रीक ${merged.streak} दिन की होगी।`,
                )}
              </p>
              <p>
                {l(
                  'For each day, your account’s quiz takes priority, even if unfinished. This guest can no longer be used separately.',
                  'हर दिन के लिए खाते वाली क्विज़ पहले गिनी जाएगी, भले ही अधूरी हो। इसके बाद गेस्ट को अलग से इस्तेमाल नहीं कर सकेंगे।',
                )}
              </p>
              <button className="secondary" onClick={() => confirm('import')}>
                {l('Bring my guest history', 'मेरा गेस्ट इतिहास जोड़ें')}
              </button>
            </>
          )}
        </>
      ) : (
        <>
          <button className="primary" onClick={() => confirm('save')}>
            {kind === 'link'
              ? l('Connect Google', 'Google जोड़ें')
              : l('Save this player', 'यह प्रोफ़ाइल सहेजें')}
          </button>
          {kind === 'new' && (
            <>
              <p>
                {l(
                  'Start fresh with zero points. This browser keeps your guest progress separate.',
                  'शून्य अंक से नई शुरुआत करें। गेस्ट की प्रगति इसी ब्राउज़र पर अलग रहेगी।',
                )}
              </p>
              <button className="secondary" onClick={() => confirm('fresh')}>
                {l('Start fresh', 'नई शुरुआत करें')}
              </button>
            </>
          )}
        </>
      )}
    </>
  )
}

export function GoogleAccount({
  lang,
  profile,
  options,
  onLegacy,
  onClose,
  onChanged,
  onDeleted,
}: AccountProps & {
  options: AccountOptions
  onLegacy: () => void
}) {
  const l = labels(lang)
  const guest = profile.account === 'guest'
  const [step, setStep] = useState<Step>(guest ? 'signin' : profile.account === 'legacy' ? 'proof' : 'manage')
  const [username, setUsername] = useState(profile.username ?? '')
  const [useCode, setUseCode] = useState(false)
  const [proof, setProof] = useState<string>()
  const [preview, setPreview] = useState<GooglePreview>()
  // The proof always uses the original username, even if a player edits their
  // proposed username and then needs to repeat an expired verification.
  const [names, setNames] = useState<Names>({ username: '', display: '' })
  const [error, setError] = useState<AccountError>()
  const currentDisplay = profile.name === options.alias ? '' : profile.name
  const editLabel = l('Edit username and display name', 'यूज़रनेम और दिखने वाला नाम बदलें')
  const [busy, setBusy] = useState(false)
  const container = useRef<HTMLFieldSetElement>(null)
  const title = {
    signin: l('Save your profile', 'प्रोफ़ाइल सहेजें'),
    proof: l('Verify your username', 'यूज़रनेम की पुष्टि करें'),
    link: l('Connect Google', 'Google जोड़ें'),
    delete: l('Verify your account', 'खाते की पुष्टि करें'),
    review:
      preview?.kind === 'delete'
        ? l('Delete your profile?', 'प्रोफ़ाइल हटाएँ?')
        : l('Review your profile', 'प्रोफ़ाइल जाँचें'),
    manage: l('Your account', 'आपका खाता'),
    rename: editLabel,
    remove: l('Delete old account', 'पुराना खाता हटाएँ'),
  }[step]
  const errors: Record<AccountError, string> = {
    invalid: l('Check the fields and try again.', 'जानकारी जाँचें और फिर कोशिश करें।'),
    credentials:
      step === 'delete' || preview?.kind === 'delete'
        ? l('Choose the Google account linked to this player.', 'इस प्रोफ़ाइल से जुड़ा Google खाता चुनें।')
        : l(
            'Check the username and password or latest recovery code.',
            'यूज़रनेम और पासवर्ड या सबसे नया रिकवरी कोड जाँचें।',
          ),
    google: l(
      'Google verification failed. Try again in your browser with the same Google account.',
      'Google से पुष्टि नहीं हुई। ब्राउज़र में उसी Google खाते से फिर कोशिश करें।',
    ),
    linked: l(
      'This Google account is already connected to another player. Choose a different Google account.',
      'यह Google खाता किसी दूसरे खिलाड़ी से जुड़ा है। कोई दूसरा Google खाता चुनें।',
    ),
    active: l(
      'Finish your match, cancel your search or leave your invitation first.',
      'पहले मैच पूरा करें, खोज रद्द करें या आमंत्रण से बाहर निकलें।',
    ),
    session: l('Your session changed. Reload the page to continue.', 'आपका सत्र बदल गया है। पेज फिर खोलें।'),
    stale: l(
      'Your progress changed or verification expired. Start sign-in again.',
      'आपकी प्रगति बदल गई है या पुष्टि की अवधि खत्म हो गई है। फिर लॉग इन करें।',
    ),
    slow: l(
      'Too many attempts. Please wait before trying again.',
      'बहुत सारे प्रयास हुए। थोड़ा रुककर फिर कोशिश करें।',
    ),
    name: l(
      'Choose a different name with letters and up to 36 characters. Leave out email addresses.',
      'अक्षरों वाला दूसरा नाम चुनें, अधिकतम 36 अक्षर। ईमेल पता न लिखें।',
    ),
    username: l(
      'Choose a username starting with A–Z. Use 2–18 letters, numbers or underscores.',
      'A–Z से शुरू होने वाला यूज़रनेम चुनें। 2–18 अंग्रेज़ी अक्षर, अंक या _ इस्तेमाल करें।',
    ),
    taken: l('That username is taken or reserved. Try another.', 'यह यूज़रनेम उपलब्ध नहीं है। दूसरा चुनें।'),
    disabled: l('This option is currently unavailable.', 'यह विकल्प अभी उपलब्ध नहीं है।'),
    retry: l(
      'Couldn’t confirm the change. Reload to check your profile.',
      'बदलाव की पुष्टि नहीं हुई। प्रोफ़ाइल जाँचने के लिए पेज फिर खोलें।',
    ),
  }
  useEffect(() => {
    container.current?.closest('dialog')?.scrollTo(0, 0)
    container.current?.querySelector<HTMLElement>('input:not([type=hidden])')?.focus({ preventScroll: true })
  }, [step])

  const usernameError = error === 'username' || error === 'taken' ? errors[error] : undefined
  const displayError = error === 'name' ? errors.name : undefined
  useEffect(() => {
    container.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]')?.focus()
  }, [error])

  function go(next: Step) {
    setError(undefined)
    setPreview(undefined)
    setProof(undefined)
    if (next === 'rename') {
      // Early Google accounts have no username. Offer a valid display name
      // as their starting username but preserve it if they edit the handle.
      setNames({
        username: profile.username ?? (validUsername(currentDisplay) ? currentDisplay : ''),
        display: currentDisplay,
      })
    }
    setStep(next)
  }

  async function mutate(action: object, deleting = false) {
    setBusy(true)
    setError(undefined)
    const result = await accountRequest(action)
    if ('error' in result) {
      setBusy(false)
      setError(result.error)
    } else if (deleting) onDeleted()
    else onChanged()
  }

  function prove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const fields = {
      username: username.trim(),
      ...(useCode ? { code: String(data.get('code')).trim() } : { password: data.get('password') }),
    }
    if (step === 'remove') {
      void mutate({ type: 'removeLegacy', ...fields }, true)
      return
    }
    setBusy(true)
    setError(undefined)
    void accountRequest<{ nonce: string }>({ type: 'begin', action: 'link', ...fields }).then((result) => {
      setBusy(false)
      if ('error' in result) setError(result.error)
      else {
        setProof(result.nonce)
        setStep('link')
      }
    })
  }

  async function verify(nonce: string, credential: string) {
    setBusy(true)
    const result = await accountRequest<{ preview: GooglePreview }>({ type: 'verify', nonce, credential })
    if ('error' in result) setError(result.error)
    else {
      const next = result.preview
      if (next.kind === 'return' && !next.guest) {
        return mutate({ type: 'confirm', operation: next.operation, choice: 'save' })
      }
      if (next.kind === 'new') {
        setNames({ username: '', display: next.googleName ?? '' })
      } else if (next.kind === 'link') {
        setNames({
          username: next.username ?? '',
          display: next.name !== next.username ? next.name : '',
        })
      }
      setPreview(next)
      setStep('review')
    }
    setBusy(false)
  }

  function saveNames(action: object) {
    const handle = names.username.trim()
    if (!validUsername(handle)) return setError('username')
    const display = names.display.trim().normalize('NFC') || handle
    if (!validDisplayName(display)) return setError('name')
    void mutate({ ...action, username: handle, name: display })
  }

  function confirm(choice: GoogleChoice) {
    if (!preview) return
    const action = { type: 'confirm', operation: preview.operation, choice }
    if (preview.kind === 'new' || preview.kind === 'link') saveNames(action)
    else void mutate(action, choice === 'delete')
  }

  const fields = (
    <NameFields
      lang={lang}
      names={names}
      usernameError={usernameError}
      displayError={displayError}
      onChange={(next) => {
        setNames(next)
        if (usernameError || displayError) setError(undefined)
      }}
    />
  )

  const googleStep = step === 'signin' || step === 'link' || step === 'delete'
  return (
    <Dialog title={title} locked={busy} onClose={onClose}>
      <fieldset
        className="account account-stack"
        ref={container}
        aria-busy={busy}
        data-locked={busy}
        disabled={busy}
      >
        {step === 'manage' && (
          <>
            <dl className="account-record account-names">
              <dt>{l('Username · Matches and invitations', 'यूज़रनेम · मैच और आमंत्रण')}</dt>
              <dd>{profile.username ?? l('Choose a username', 'यूज़रनेम चुनें')}</dd>
              <dt>{l('Display name · Leaderboards', 'दिखने वाला नाम · लीडरबोर्ड')}</dt>
              <dd dir="auto">
                {currentDisplay || profile.username || l('Same as username', 'यूज़रनेम जैसा')}
              </dd>
            </dl>
            <button className="secondary" onClick={() => go('rename')}>
              {editLabel}
            </button>
            <button className="text" onClick={() => mutate({ type: 'logout' })}>
              <LogOut />
              {l('Sign out', 'लॉग आउट करें')}
            </button>
            <button className="text danger" onClick={() => go('delete')}>
              <Trash2 />
              {l('Delete account', 'खाता हटाएँ')}
            </button>
          </>
        )}
        {step === 'rename' && (
          <>
            {fields}
            <button className="primary" onClick={() => saveNames({ type: 'rename' })}>
              {l('Save changes', 'बदलाव सहेजें')}
            </button>
          </>
        )}
        {(step === 'proof' || step === 'remove') && (
          <form className="account-stack" key={step} onSubmit={prove}>
            {step === 'remove' ? (
              <p className="account-notice">
                {l(
                  'Permanently remove this old account, its sessions, reports and ranking? Past matches and the current guest profile will remain.',
                  'पुराने खाते, उसके सत्र, रिपोर्ट और रैंकिंग को हमेशा के लिए हटाएँ? पुराने मैच और मौजूदा गेस्ट प्रोफ़ाइल रहेंगे।',
                )}
              </p>
            ) : (
              <p>
                {l(
                  'Use your password or latest recovery code. Nothing changes until you confirm the Google link.',
                  'पासवर्ड या सबसे नया रिकवरी कोड इस्तेमाल करें। Google से जोड़ने की पुष्टि के बाद ही बदलाव होगा।',
                )}
              </p>
            )}
            {guest ? (
              <Username lang={lang} username={username} onChange={setUsername} />
            ) : (
              <>
                <p className="account-name">
                  <UserRound />
                  <strong>{username}</strong>
                </p>
                <input type="hidden" autoComplete="username" value={username} readOnly />
              </>
            )}
            {useCode ? (
              <RecoveryCode lang={lang} />
            ) : (
              <Password lang={lang} label={l('Password', 'पासवर्ड')} purpose="login" />
            )}
            <button
              className="text"
              type="button"
              onClick={() => {
                setUseCode(!useCode)
                setError(undefined)
              }}
            >
              {useCode
                ? l('Use password', 'पासवर्ड इस्तेमाल करें')
                : l('Use recovery code', 'रिकवरी कोड इस्तेमाल करें')}
            </button>
            {step === 'remove' ? (
              <button className="primary danger" type="submit">
                {l('Permanently delete old account', 'पुराना खाता हमेशा के लिए हटाएँ')}
              </button>
            ) : (
              <button className="primary" type="submit">
                {l('Continue to Google', 'Google पर जारी रखें')}
              </button>
            )}
            {step === 'proof' &&
              guest &&
              (options.legacyLogin ? (
                <button type="button" className="text" onClick={onLegacy}>
                  {l('Log in with password', 'पासवर्ड से लॉग इन करें')}
                </button>
              ) : (
                <button type="button" className="text danger" onClick={() => go('remove')}>
                  {l('Delete old account', 'पुराना खाता हटाएँ')}
                </button>
              ))}
          </form>
        )}
        {googleStep && (
          <>
            {step === 'signin' && (
              <>
                <p className="account-name">
                  <UserRound />
                  <strong>
                    {profile.name} · {profile.totalPoints} {l('points', 'अंक')}
                  </strong>
                </p>
                <p>
                  {l(
                    'Keep your points and daily streak across devices. You can lose guest progress if this browser’s cookie expires or is cleared.',
                    'अलग-अलग डिवाइस पर अपने अंक और डेली स्ट्रीक बनाए रखें। इस ब्राउज़र की कुकी हटने या अवधि खत्म होने पर गेस्ट की प्रगति खो सकती है।',
                  )}
                </p>
              </>
            )}
            {step === 'delete' ? (
              <p>
                {l(
                  `Sign in again with the Google account connected to ${profile.name}. You’ll confirm deletion next.`,
                  `${profile.name} से जुड़े Google खाते से फिर लॉग इन करें। अगले चरण में हटाने की पुष्टि करें।`,
                )}
              </p>
            ) : (
              <p>
                {l(
                  'Your email stays private. For new profiles, we fill in your Google name if available. You can edit or clear it before saving your public display name.',
                  'आपका ईमेल निजी रहता है। नई प्रोफ़ाइल में हम आपका Google नाम उपलब्ध होने पर भर देते हैं। सार्वजनिक नाम सहेजने से पहले आप इसे बदल या मिटा सकते हैं।',
                )}{' '}
                <a href="/privacy" target="_blank" rel="noopener noreferrer">
                  {l('Privacy policy', 'गोपनीयता नीति')}
                </a>
              </p>
            )}
            {!options.googleClientId ? (
              <p role="alert">{errors.disabled}</p>
            ) : error ? (
              <button
                className="secondary"
                onClick={() => (step === 'link' ? go('proof') : setError(undefined))}
              >
                {l('Try again', 'फिर कोशिश करें')}
              </button>
            ) : (
              <GoogleButton
                lang={lang}
                clientId={options.googleClientId}
                action={step}
                proof={proof}
                verify={verify}
                fail={setError}
              />
            )}
            <p className="fine">
              {l(
                'Inside another app? Open the quiz in your browser for Google sign-in. Guest progress may stay in the original browser.',
                'दूसरे ऐप में खेल रहे हैं? Google लॉग इन के लिए ब्राउज़र में क्विज़ खोलें। गेस्ट की प्रगति पुराने ब्राउज़र में रह सकती है।',
              )}
            </p>
            {step === 'signin' && (
              <button className="secondary" onClick={() => go('proof')}>
                {l('I already have a username', 'मेरा यूज़रनेम पहले से है')}
              </button>
            )}
          </>
        )}
        {step === 'review' &&
          preview &&
          (error === 'stale' || error === 'linked' || error === 'credentials' ? (
            <button
              className="secondary"
              onClick={() =>
                go(preview.kind === 'link' ? 'proof' : preview.kind === 'delete' ? 'delete' : 'signin')
              }
            >
              {l('Try again', 'फिर कोशिश करें')}
            </button>
          ) : (
            <Review lang={lang} preview={preview} confirm={confirm}>
              {fields}
            </Review>
          ))}
        {busy && (
          <p role="status" className="fine">
            <LoaderCircle className="spin" /> {l('Please wait…', 'कृपया रुकें…')}
          </p>
        )}
        {error && !usernameError && !displayError && (
          <p className="account-error" role="alert">
            {errors[error] || errors.retry}
          </p>
        )}
        {step !== 'manage' && (
          <button
            className="text"
            onClick={
              step === 'signin' || step === 'review'
                ? onClose
                : profile.account === 'legacy'
                  ? onLegacy
                  : () => go(guest ? 'signin' : 'manage')
            }
          >
            {step === 'signin' ? l('Continue as guest', 'गेस्ट बने रहें') : l('Cancel', 'रद्द करें')}
          </button>
        )}
      </fieldset>
    </Dialog>
  )
}
