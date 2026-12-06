// Web push by our own code (ADR 0011, #577): each message is encrypted for
// the browser's keys with aes128gcm (RFC 8291) and signed with a VAPID JWT
// (RFC 8292), with `node:crypto` only. The VAPID private key is
// `FILMES_VAPID_CHAVE`, a base64 PKCS#8 P-256 key that `prepare-vps.sh`
// generates once into the VPS app environment; the contact (`sub`) is the
// site's own address.

import {
  createCipheriv,
  createECDH,
  createPrivateKey,
  createPublicKey,
  hkdfSync,
  randomBytes,
  sign,
  type ECDH,
  type KeyObject,
} from 'node:crypto'
import { serverEnv } from './server-env'

/** One browser's Inscrição de aviso, as `PushSubscription.toJSON()` gives it. */
export interface WebPushSubscription {
  readonly endpoint: string
  readonly keys: { readonly p256dh: string; readonly auth: string }
}

export interface PushOptions {
  /** Seconds the push service keeps the message while the browser is away. */
  readonly ttl: number
  readonly urgency?: 'very-low' | 'low' | 'normal' | 'high'
  /** A newer message with the same topic replaces one still waiting. */
  readonly topic?: string
}

export interface PushSender {
  readonly fetch: typeof fetch
  readonly env?: NodeJS.ProcessEnv
  readonly now?: () => Date
  /** The salt and the sender's private key; random unless a test fixes them. */
  readonly ephemeral?: { readonly salt: Buffer; readonly privateKey: Buffer }
}

/** `gone`: the browser dropped the Inscrição de aviso (404 or 410), and the
 * caller deletes it. */
export type PushResult =
  | { readonly result: 'sent' }
  | { readonly result: 'gone' }
  | { readonly result: 'failed'; readonly status: number | null }

/** RFC 8188's record size; one record holds the whole message. */
const RECORD_SIZE = 4096

/** The JWT lives 12 hours, under RFC 8292's 24. */
const JWT_SECONDS = 12 * 60 * 60

interface Vapid {
  readonly privateKey: KeyObject
  /** The uncompressed P-256 point, base64url. */
  readonly publicKey: string
  readonly subject: string | undefined
}

const fromB64 = (text: string) => Buffer.from(text, 'base64url')

function vapidKeys(env: NodeJS.ProcessEnv): Vapid | null {
  const { FILMES_VAPID_CHAVE, APP_ORIGIN } = serverEnv(env)
  if (!FILMES_VAPID_CHAVE) return null
  const privateKey = createPrivateKey({
    key: Buffer.from(FILMES_VAPID_CHAVE, 'base64'),
    format: 'der',
    type: 'pkcs8',
  })
  const { x, y } = createPublicKey(privateKey).export({ format: 'jwk' })
  const point = Buffer.concat([Buffer.from([4]), fromB64(x!), fromB64(y!)])
  return {
    privateKey,
    publicKey: point.toString('base64url'),
    subject: APP_ORIGIN,
  }
}

const jsonPart = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString('base64url')

/** The `Authorization` header: a JWT for the endpoint's origin. */
function vapidAuthorization(vapid: Vapid, endpoint: string, now: Date) {
  const claims = {
    aud: new URL(endpoint).origin,
    exp: Math.floor(now.getTime() / 1000) + JWT_SECONDS,
    ...(vapid.subject ? { sub: vapid.subject } : {}),
  }
  const unsigned = `${jsonPart({ typ: 'JWT', alg: 'ES256' })}.${jsonPart(claims)}`
  const signature = sign('sha256', Buffer.from(unsigned), {
    key: vapid.privateKey,
    dsaEncoding: 'ieee-p1363',
  })
  return `vapid t=${unsigned}.${signature.toString('base64url')}, k=${vapid.publicKey}`
}

const hkdf = (salt: Buffer, ikm: Buffer, info: Buffer, length: number) =>
  Buffer.from(hkdfSync('sha256', ikm, salt, info, length))

/** The content key and nonce for one message (RFC 8291 §3.4). */
function contentKeys(
  subscription: WebPushSubscription,
  ecdh: ECDH,
  salt: Buffer,
) {
  const browserKey = fromB64(subscription.keys.p256dh)
  const keyInfo = Buffer.concat([
    Buffer.from('WebPush: info\0'),
    browserKey,
    ecdh.getPublicKey(),
  ])
  const auth = fromB64(subscription.keys.auth)
  const ikm = hkdf(auth, ecdh.computeSecret(browserKey), keyInfo, 32)
  return {
    cek: hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16),
    nonce: hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12),
  }
}

/** The aes128gcm body (RFC 8291 §3, RFC 8188 §2): the header with the salt,
 * the record size and the sender's public key, then the one record, closed
 * by the 0x02 delimiter. */
function encrypt(
  subscription: WebPushSubscription,
  plaintext: Buffer,
  { salt, privateKey }: NonNullable<PushSender['ephemeral']>,
) {
  const ecdh = createECDH('prime256v1')
  ecdh.setPrivateKey(privateKey)
  const { cek, nonce } = contentKeys(subscription, ecdh, salt)
  const cipher = createCipheriv('aes-128-gcm', cek, nonce)
  const record = Buffer.concat([
    cipher.update(Buffer.concat([plaintext, Buffer.from([2])])),
    cipher.final(),
    cipher.getAuthTag(),
  ])
  const senderKey = ecdh.getPublicKey()
  const header = Buffer.alloc(21)
  salt.copy(header)
  header.writeUInt32BE(RECORD_SIZE, 16)
  header.writeUInt8(senderKey.length, 20)
  return Buffer.concat([header, senderKey, record])
}

function randomEphemeral() {
  const ecdh = createECDH('prime256v1')
  ecdh.generateKeys()
  return { salt: randomBytes(16), privateKey: ecdh.getPrivateKey() }
}

function resultOf(status: number): PushResult {
  if (status >= 200 && status < 300) return { result: 'sent' }
  if (status === 404 || status === 410) return { result: 'gone' }
  return { result: 'failed', status }
}

function pushHeaders(authorization: string, options: PushOptions) {
  return {
    authorization,
    'content-encoding': 'aes128gcm',
    'content-type': 'application/octet-stream',
    ttl: String(options.ttl),
    ...(options.urgency ? { urgency: options.urgency } : {}),
    ...(options.topic ? { topic: options.topic } : {}),
  }
}

/** Posts the body; a network error is a failure with no status. */
async function post(
  fetcher: typeof fetch,
  endpoint: string,
  init: RequestInit,
): Promise<PushResult> {
  try {
    return resultOf((await fetcher(endpoint, init)).status)
  } catch {
    return { result: 'failed', status: null }
  }
}

/** Encrypts `payload` for one Inscrição de aviso and posts it to its push
 * service. Throws only when the VPS has no VAPID key. */
export function sendPush(
  subscription: WebPushSubscription,
  payload: string,
  options: PushOptions,
  sender: PushSender,
): Promise<PushResult> {
  const vapid = vapidKeys(sender.env ?? process.env)
  if (!vapid) return Promise.reject(new Error('FILMES_VAPID_CHAVE is not set.'))
  const { endpoint } = subscription
  const now = sender.now?.() ?? new Date()
  const ephemeral = sender.ephemeral ?? randomEphemeral()
  return post(sender.fetch, endpoint, {
    method: 'POST',
    headers: pushHeaders(vapidAuthorization(vapid, endpoint, now), options),
    body: new Uint8Array(
      encrypt(subscription, Buffer.from(payload), ephemeral),
    ),
  })
}

/** The public key the browser passes to `pushManager.subscribe`, or 404
 * while the VPS has no VAPID key. */
export function serveVapidPublicKey(
  env: NodeJS.ProcessEnv = process.env,
): Response {
  const vapid = vapidKeys(env)
  if (!vapid)
    return new Response('Os avisos ainda não estão ligados.', { status: 404 })
  return Response.json(
    { publicKey: vapid.publicKey },
    { headers: { 'cache-control': 'no-cache' } },
  )
}
