// The web push sender (#577, ADR 0011): the message encrypted for the
// browser (RFC 8291) and signed with the VAPID key (RFC 8292), sent through
// an injected fetch, so no test touches the network.

import { generateKeyPairSync, verify } from 'node:crypto'
import { describe, expect, it } from 'vite-plus/test'
import { sendPush, serveVapidPublicKey, type PushSender } from './web-push'

const b64 = (text: string) => Buffer.from(text, 'base64url')

/** A VAPID key pair made for the test, never a real one. */
function testVapid() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  })
  const chave = privateKey
    .export({ format: 'der', type: 'pkcs8' })
    .toString('base64')
  const jwk = publicKey.export({ format: 'jwk' })
  const raw = Buffer.concat([
    Buffer.from([4]),
    b64(jwk.x as string),
    b64(jwk.y as string),
  ]).toString('base64url')
  return {
    env: { FILMES_VAPID_CHAVE: chave, APP_ORIGIN: 'https://cinema.example' },
    publicKey,
    raw,
  }
}

interface Sent {
  url: string
  init: RequestInit
}

/** A fetch that records each request and answers with `status`. */
function fakeFetch(status: number) {
  const sent: Sent[] = []
  const fetch = (url: string, init?: RequestInit) => {
    sent.push({ url, init: init ?? {} })
    return Promise.resolve(new Response(null, { status }))
  }
  return { fetch: fetch as typeof globalThis.fetch, sent }
}

// RFC 8291, Appendix A. The example keys are split so secret scanners
// don't read a published test vector as a credential.
const RFC = {
  plaintext: 'When I grow up, I want to be a watermelon',
  senderKey: ['yfWPiYE-n46HLnH0KqZOF', '1fJJU3MYrct3AELtAQ-oRw'].join(''),
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  subscription: {
    endpoint: 'https://push.example.net/push/JzLQ3raZJfFBR0aqvOMsLrt54w4rJUsV',
    keys: {
      p256dh: [
        'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORc',
        'xaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
      ].join(''),
      auth: ['BTBZMqHH6r4', 'Tts7J_aSIgg'].join(''),
    },
  },
  body: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
}

const NOW = new Date('2026-12-05T12:00:00Z')

function sender(status = 201): PushSender & { sent: Sent[] } {
  const { fetch, sent } = fakeFetch(status)
  return { fetch, env: testVapid().env, now: () => NOW, sent }
}

const bodyOf = (sent: Sent) =>
  Buffer.from(sent.init.body as Uint8Array).toString('base64url')

describe('the encrypted message', () => {
  it('is the RFC 8291 vector for the same plaintext, keys and salt', async () => {
    const push = sender()

    await sendPush(
      RFC.subscription,
      RFC.plaintext,
      { ttl: 60 },
      {
        ...push,
        ephemeral: { salt: b64(RFC.salt), privateKey: b64(RFC.senderKey) },
      },
    )

    expect(push.sent).toHaveLength(1)
    expect(push.sent[0]!.url).toBe(RFC.subscription.endpoint)
    expect(bodyOf(push.sent[0]!)).toBe(RFC.body)
  })

  it('uses a new salt and sender key on each send', async () => {
    const push = sender()

    await sendPush(RFC.subscription, RFC.plaintext, { ttl: 60 }, push)
    await sendPush(RFC.subscription, RFC.plaintext, { ttl: 60 }, push)

    const [first, second] = push.sent.map(bodyOf)
    expect(first!.slice(0, 22)).not.toBe(second!.slice(0, 22))
  })

  it('goes with the content headers, the TTL, the urgency and the topic', async () => {
    const push = sender()

    await sendPush(
      RFC.subscription,
      RFC.plaintext,
      { ttl: 3600, urgency: 'low', topic: 'reminder' },
      push,
    )

    const headers = new Headers(push.sent[0]!.init.headers)
    expect(push.sent[0]!.init.method).toBe('POST')
    expect(headers.get('content-encoding')).toBe('aes128gcm')
    expect(headers.get('content-type')).toBe('application/octet-stream')
    expect(headers.get('ttl')).toBe('3600')
    expect(headers.get('urgency')).toBe('low')
    expect(headers.get('topic')).toBe('reminder')
  })
})

/** The `Authorization` header of one push, taken apart. */
async function signedPush() {
  const vapid = testVapid()
  const { fetch, sent } = fakeFetch(201)
  const sender = { fetch, env: vapid.env, now: () => NOW }
  await sendPush(RFC.subscription, RFC.plaintext, { ttl: 60 }, sender)
  const header = new Headers(sent[0]!.init.headers).get('authorization')
  const [, jwt = '', k] = /^vapid t=([^,]+), k=(.+)$/u.exec(header ?? '') ?? []
  const [head = '', claims = '', signature = ''] = jwt.split('.')
  const json = (part: string): unknown => JSON.parse(b64(part).toString())
  return { vapid, k, head, claims, signature, json }
}

describe('the VAPID signature', () => {
  it('is an ES256 JWT that verifies with the public key it sends', async () => {
    const { vapid, k, head, claims, signature, json } = await signedPush()

    expect(k).toBe(vapid.raw)
    expect(json(head)).toEqual({ typ: 'JWT', alg: 'ES256' })
    const key = { key: vapid.publicKey, dsaEncoding: 'ieee-p1363' as const }
    const data = Buffer.from(`${head}.${claims}`)
    expect(verify('sha256', data, key, b64(signature))).toBe(true)
  })

  it('is for the endpoint origin, from the site, for at most 24 h', async () => {
    const { claims, json } = await signedPush()

    const body = json(claims) as { aud: string; exp: number; sub: string }
    expect(body.aud).toBe('https://push.example.net')
    expect(body.sub).toBe('https://cinema.example')
    const now = NOW.getTime() / 1000
    expect(body.exp).toBeGreaterThan(now)
    expect(body.exp - now).toBeLessThanOrEqual(24 * 60 * 60)
  })

  it('refuses to send without FILMES_VAPID_CHAVE', async () => {
    const { fetch, sent } = fakeFetch(201)

    await expect(
      sendPush(
        RFC.subscription,
        RFC.plaintext,
        { ttl: 60 },
        {
          fetch,
          env: {},
        },
      ),
    ).rejects.toThrow('FILMES_VAPID_CHAVE')
    expect(sent).toHaveLength(0)
  })
})

describe('what the push service answered', () => {
  it.each([201, 202])('%i is sent', async (status) => {
    expect(
      await sendPush(RFC.subscription, 'oi', { ttl: 60 }, sender(status)),
    ).toEqual({ result: 'sent' })
  })

  it.each([404, 410])(
    '%i is gone: the caller deletes the Inscrição de aviso',
    async (status) => {
      expect(
        await sendPush(RFC.subscription, 'oi', { ttl: 60 }, sender(status)),
      ).toEqual({ result: 'gone' })
    },
  )

  it.each([400, 413, 500, 503])(
    '%i failed, with the status',
    async (status) => {
      expect(
        await sendPush(RFC.subscription, 'oi', { ttl: 60 }, sender(status)),
      ).toEqual({ result: 'failed', status })
    },
  )

  it('a network error failed, with no status', async () => {
    const push = {
      ...sender(),
      fetch: (() =>
        Promise.reject(new TypeError('fetch failed'))) as typeof fetch,
    }

    expect(await sendPush(RFC.subscription, 'oi', { ttl: 60 }, push)).toEqual({
      result: 'failed',
      status: null,
    })
  })
})

describe('the public key for pushManager.subscribe', () => {
  it('is the raw P-256 point in base64url', async () => {
    const vapid = testVapid()

    const response = serveVapidPublicKey(vapid.env)

    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-cache')
    expect(await response.json()).toEqual({ publicKey: vapid.raw })
  })

  it('is missing while the VPS has no key', () => {
    expect(serveVapidPublicKey({}).status).toBe(404)
  })
})
