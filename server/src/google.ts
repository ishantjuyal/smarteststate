import { OAuth2Client } from 'google-auth-library'

// Reuse Google's certificate cache across requests. Limit certificate fetches
// to the time available behind the eight-second HTTP gateway.
const verifier = new OAuth2Client({
  issuers: ['accounts.google.com', 'https://accounts.google.com'],
  transporterOptions: { timeout: 2500, retryConfig: { retry: 1 } },
})

export function googleClientId(): string | undefined {
  const id = process.env.GOOGLE_CLIENT_ID
  if (id && id.length <= 255 && /^\d+(?:-[A-Za-z0-9_-]+)?\.apps\.googleusercontent\.com$/.test(id)) return id
}

// Only sub identifies the account. Email and name are changeable profile data.
export async function verifyGoogle(
  credential: string,
  nonce: string,
): Promise<{ sub: string; email: string; name?: string } | undefined> {
  const audience = googleClientId()
  if (!audience || !nonce || !credential) return
  try {
    const ticket = await verifier.verifyIdToken({ idToken: credential, audience })
    const payload = ticket.getPayload()
    // The library permits clock skew beyond exp. Never accept an expired
    // credential, even with a valid challenge from this browser.
    if (
      !payload ||
      payload.nonce !== nonce ||
      (payload.azp !== undefined && payload.azp !== audience) ||
      !Number.isSafeInteger(payload.exp) ||
      payload.exp <= Date.now() / 1000 ||
      typeof payload.sub !== 'string' ||
      !/^[!-~]{1,255}$/.test(payload.sub) ||
      payload.email_verified !== true ||
      typeof payload.email !== 'string' ||
      payload.email.length > 320 ||
      !/^[^\s@\p{Cc}]+@[^\s@\p{Cc}]+$/u.test(payload.email)
    )
      return
    const name = typeof payload.name === 'string' ? payload.name.trim() : ''
    return {
      sub: payload.sub,
      email: payload.email,
      ...(name && name.length <= 255 && !/\p{Cc}/u.test(name) && { name }),
    }
  } catch {
    // Verification errors may contain the full credential or its claims.
    return
  }
}
