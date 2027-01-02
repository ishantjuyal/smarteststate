import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import type { Lang } from '../../shared/game'
import { labels } from './Competition'

export function Password({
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

export function Username({
  lang,
  username,
  onChange,
  register,
  choosing,
  error,
}: {
  lang: Lang
  username: string
  onChange: (value: string) => void
  register?: boolean
  choosing?: boolean
  error?: string
}) {
  const l = labels(lang)
  return (
    <div className="account-field">
      <label htmlFor="account-username">{l('Username', 'यूज़रनेम')}</label>
      <input
        id="account-username"
        name="username"
        autoComplete={choosing ? 'off' : 'username'}
        autoCapitalize="none"
        spellCheck={false}
        required
        minLength={choosing ? 2 : 3}
        maxLength={18}
        pattern={choosing ? '[A-Za-z][A-Za-z0-9_]{1,17}' : '[A-Za-z][A-Za-z0-9_]{2,17}'}
        value={username}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'username-error' : register || choosing ? 'username-guide' : undefined}
      />
      {error && (
        <p role="alert" className="account-error" id="username-error">
          {error}
        </p>
      )}
      {choosing && (
        <small id="username-guide">
          {l(
            'Your unique name in matches and invitations. Use 2–18 letters, numbers or underscores. Start with A–Z.',
            'मैच और आमंत्रण में आपका अनोखा नाम। A–Z से शुरू करें। 2–18 अंग्रेज़ी अक्षर, अंक या _ इस्तेमाल करें।',
          )}
        </small>
      )}
      {register && (
        <small id="username-guide">
          {l(
            '3–18 characters. Start with A–Z. Use letters, numbers or underscores. Case doesn’t matter.',
            '3 से 18 अक्षर। अंग्रेज़ी अक्षर से शुरू करें। अक्षर, अंक और _ मान्य हैं। बड़े और छोटे अक्षर एक जैसे हैं।',
          )}
        </small>
      )}
    </div>
  )
}

export function RecoveryCode({ lang }: { lang: Lang }) {
  const l = labels(lang)
  return (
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
  )
}
