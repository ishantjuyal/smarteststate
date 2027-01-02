import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { OAuth2Client } from 'google-auth-library'
import { googleClientId, verifyGoogle } from '../server/src/google.js'
import { googleCredential, googleTestClientId, googleTestEnv } from './google.fixture.js'

const nonce = 'challenge-for-this-session'
function setup(t: TestContext) {
  const original = process.env.GOOGLE_CLIENT_ID
  t.after(() => {
    if (original === undefined) delete process.env.GOOGLE_CLIENT_ID
    else process.env.GOOGLE_CLIENT_ID = original
  })
  process.env.GOOGLE_CLIENT_ID = googleTestClientId
  return t.mock.method(OAuth2Client.prototype, 'getFederatedSignonCertsAsync', async () => ({
    certs: { local: googleTestEnv.TEST_GOOGLE_CERT },
    format: 'PEM',
  }))
}

test('Google sign-in requires a configured web client ID', async (t) => {
  const fetchCerts = setup(t)
  assert.equal(googleClientId(), googleTestClientId)
  delete process.env.GOOGLE_CLIENT_ID
  assert.equal(googleClientId(), undefined)
  const valid = googleCredential(nonce)
  for (const id of [
    '',
    'client_secret',
    '123.apps.googleusercontent.com.example',
    ' ' + googleTestClientId,
  ]) {
    process.env.GOOGLE_CLIENT_ID = id
    assert.equal(googleClientId(), undefined)
    assert.equal(await verifyGoogle(valid, nonce), undefined)
  }
  assert.equal(fetchCerts.mock.callCount(), 0)
})

test('Google sign-in returns only a subject, verified email and optional name', async (t) => {
  setup(t)
  const valid = googleCredential(nonce, { azp: googleTestClientId, picture: 'private' })
  const profile = { sub: '11223344556677889900', email: 'player@example.com' }
  assert.deepEqual(await verifyGoogle(valid, nonce), { ...profile, name: 'Mira Shah' })
  assert.deepEqual(await verifyGoogle(googleCredential(nonce, { name: undefined }), nonce), profile)
  assert.deepEqual(await verifyGoogle(googleCredential(nonce, { name: 'invalid\0name' }), nonce), profile)
  assert.deepEqual(
    await verifyGoogle(googleCredential(nonce, { iss: 'accounts.google.com', name: '  मीरा शाह  ' }), nonce),
    { ...profile, name: 'मीरा शाह' },
  )
})

test('Google sign-in rejects bad signatures, expired or mismatched claims and certificate failures', async (t) => {
  const fetchCerts = setup(t)
  const valid = googleCredential(nonce)
  assert.equal(await verifyGoogle(valid, 'a-different-browser'), undefined)
  assert.equal(await verifyGoogle(googleCredential(''), ''), undefined)
  assert.equal(await verifyGoogle('malformed', nonce), undefined)
  const [header, claims] = valid.split('.')
  const otherSignature = googleCredential(nonce, { sub: '000' }).split('.')[2]
  assert.equal(await verifyGoogle([header, claims, otherSignature].join('.'), nonce), undefined)
  const now = Math.floor(Date.now() / 1000)
  for (const invalid of [
    { aud: '123-other.apps.googleusercontent.com' },
    { azp: '123-other.apps.googleusercontent.com' },
    { iss: 'googleapis.com' },
    { iat: now - 3600, exp: now - 1 },
    { iat: now + 1000 },
    { nonce: undefined },
    { sub: '' },
    { sub: 'a'.repeat(256) },
    { email_verified: false },
    { email_verified: 'true' },
    { email: undefined },
    { email: 'invalid' },
    { email: 'a'.repeat(320) + '@example.com' },
  ])
    assert.equal(
      await verifyGoogle(googleCredential(nonce, invalid), nonce),
      undefined,
      Object.keys(invalid).join(', '),
    )
  fetchCerts.mock.mockImplementation(async () => {
    throw Error('Certificate service offline')
  })
  assert.equal(await verifyGoogle(valid, nonce), undefined)
})
