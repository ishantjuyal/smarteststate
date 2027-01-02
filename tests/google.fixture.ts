import { generateKeyPairSync, sign } from 'node:crypto'

// The runner owns an ephemeral key. Child servers receive only its public half.
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
export const googleTestClientId = '1234567890-localtest.apps.googleusercontent.com'
export const googleTestEnv = {
  GOOGLE_CLIENT_ID: googleTestClientId,
  TEST_GOOGLE_CERT: publicKey.export({ format: 'pem', type: 'spki' }).toString(),
  NODE_OPTIONS: '--import=' + new URL('./google-certs.mjs', import.meta.url).href,
}

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
export function googleCredential(nonce: string, overrides: Record<string, unknown> = {}) {
  const iat = Math.floor(Date.now() / 1000)
  const header = encode({ alg: 'RS256', typ: 'JWT', kid: 'local' })
  const claims = encode({
    iss: 'https://accounts.google.com',
    aud: googleTestClientId,
    sub: '11223344556677889900',
    email: 'player@example.com',
    email_verified: true,
    name: 'Mira Shah',
    iat,
    exp: iat + 3600,
    nonce,
    ...overrides,
  })
  const data = header + '.' + claims
  return data + '.' + sign('RSA-SHA256', Buffer.from(data), privateKey).toString('base64url')
}
