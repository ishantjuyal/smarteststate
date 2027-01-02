// Only the local test runner preloads this file. Exercise Google's real token
// verification offline by replacing just the certificate download.
import { OAuth2Client } from 'google-auth-library'

const { NODE_ENV, HOST, APP_ORIGIN, TEST_GOOGLE_CERT } = process.env
if (
  NODE_ENV !== 'test' ||
  HOST !== '127.0.0.1' ||
  !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(APP_ORIGIN) ||
  !TEST_GOOGLE_CERT
)
  throw Error('The Google test signer is only available to local test servers')

OAuth2Client.prototype.getFederatedSignonCertsAsync = async () => ({
  certs: { local: TEST_GOOGLE_CERT },
  format: 'PEM',
})
