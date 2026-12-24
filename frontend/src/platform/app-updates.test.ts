import { createVerify, generateKeyPairSync } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vite-plus/test'
import { tempFolder } from '../../../packages/engine/test/temp-folder.ts'
import { serveAppUpdate, serveAppUpdateFile } from './app-updates'

// The app's updates (#2757, map #2752): the site speaks the Expo Updates
// protocol v1 to the Finder app, from the folder CI publishes into, and signs
// what it serves with the key whose certificate the app carries.

const ORIGIN = 'https://finder.example'
const RUNTIME = '4f1c0a9e2b'
const ID = '8a1d2c3e-0000-4000-8000-00000000abcd'
const EMBEDDED = '11111111-2222-4333-8444-555555555555'

// A key made for this test only; the real one never leaves CI and the VPS.
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
})

const update = {
  id: ID,
  createdAt: '2026-12-22T10:00:00.000Z',
  runtimeVersion: RUNTIME,
  launchAsset: {
    path: '_expo/static/js/android/index-abc.hbc',
    hash: 'bHVuY2g',
    key: 'f00d',
    contentType: 'application/javascript',
    fileExtension: '.bundle',
  },
  assets: [
    {
      path: 'assets/0a1b',
      hash: 'cG9zdGVy',
      key: '0a1b',
      contentType: 'image/png',
      fileExtension: '.png',
    },
  ],
  extra: { expoClient: { name: 'Finder' } },
}

let folder: string

/** `<folder>/<runtime>/<id>/` with the update and its files, and
 * `current` naming it, as `app-update.ts publish` leaves them. */
function publish(runtime = RUNTIME) {
  const dir = join(folder, runtime, ID)
  mkdirSync(join(dir, '_expo/static/js/android'), { recursive: true })
  mkdirSync(join(dir, 'assets'))
  writeFileSync(join(dir, 'update.json'), JSON.stringify(update))
  writeFileSync(join(dir, update.launchAsset.path), 'bundle()')
  writeFileSync(join(dir, 'assets/0a1b'), 'png')
  writeFileSync(join(folder, runtime, 'current'), `${ID}\n`)
}

const ask = (headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}/app/atualizacao`, {
    headers: {
      'expo-protocol-version': '1',
      'expo-platform': 'android',
      'expo-runtime-version': RUNTIME,
      'expo-embedded-update-id': EMBEDDED,
      'expo-current-update-id': EMBEDDED,
      'expo-expect-signature': 'sig, keyid="main", alg="rsa-v1_5-sha256"',
      ...headers,
    },
  })

const settings = () => ({ folder, key: privateKey, origin: ORIGIN })

/** The parts of a multipart/mixed answer, by name, with their headers. */
async function partsOf(response: Response) {
  const boundary = /boundary=([^;]+)/.exec(
    response.headers.get('content-type') ?? '',
  )?.[1]
  if (!boundary) throw new Error('not multipart')
  const body = await response.text()
  const parts = new Map<string, { headers: Headers; body: string }>()
  for (const chunk of body.split(`--${boundary}`).slice(1, -1)) {
    const [head, ...rest] = chunk.replace(/^\r\n/, '').split('\r\n\r\n')
    const headers = new Headers(
      head.split('\r\n').map((line) => {
        const at = line.indexOf(':')
        return [line.slice(0, at), line.slice(at + 1).trim()]
      }),
    )
    const name = /name="([^"]+)"/.exec(
      headers.get('content-disposition') ?? '',
    )?.[1]
    if (name)
      parts.set(name, { headers, body: rest.join('\r\n\r\n').slice(0, -2) })
  }
  return parts
}

/** Whether `expo-signature` is the key's signature of `body`. */
function signed(header: string | null, body: string) {
  const sig = /sig="([^"]+)"/.exec(header ?? '')?.[1]
  if (!sig || !/keyid="main"/.test(header ?? '')) return false
  return createVerify('RSA-SHA256')
    .update(body)
    .verify(publicKey, sig, 'base64')
}

beforeEach(() => {
  folder = tempFolder('app-updates')
})

describe('the update an app asks for', () => {
  it('is nothing, with 204, before CI published any', async () => {
    const response = await serveAppUpdate(ask(), settings())

    expect(response.status).toBe(204)
    expect(response.headers.get('expo-protocol-version')).toBe('1')
  })

  it('is the published one, as a signed multipart manifest', async () => {
    publish()

    const response = await serveAppUpdate(ask(), settings())

    expect(response.status).toBe(200)
    expect(response.headers.get('expo-protocol-version')).toBe('1')
    expect(response.headers.get('expo-sfv-version')).toBe('0')
    expect(response.headers.get('cache-control')).toBe('private, max-age=0')
    const manifest = (await partsOf(response)).get('manifest')
    expect(manifest?.headers.get('content-type')).toMatch(/^application\/json/)
    expect(
      signed(
        manifest?.headers.get('expo-signature') ?? null,
        manifest?.body ?? '',
      ),
    ).toBe(true)
    expect(JSON.parse(manifest?.body ?? '')).toEqual({
      id: ID,
      createdAt: '2026-12-22T10:00:00.000Z',
      runtimeVersion: RUNTIME,
      launchAsset: {
        hash: 'bHVuY2g',
        key: 'f00d',
        contentType: 'application/javascript',
        fileExtension: '.bundle',
        url: `${ORIGIN}/app/atualizacao/arquivos/${RUNTIME}/${ID}/_expo/static/js/android/index-abc.hbc`,
      },
      assets: [
        {
          hash: 'cG9zdGVy',
          key: '0a1b',
          contentType: 'image/png',
          fileExtension: '.png',
          url: `${ORIGIN}/app/atualizacao/arquivos/${RUNTIME}/${ID}/assets/0a1b`,
        },
      ],
      metadata: {},
      extra: { expoClient: { name: 'Finder' } },
    })
  })
})

describe('no update for the app', () => {
  it('when it already runs the published one', async () => {
    publish()

    const response = await serveAppUpdate(
      ask({ 'expo-current-update-id': ID }),
      settings(),
    )

    expect(response.status).toBe(204)
  })

  it('when it was built on another runtime version', async () => {
    publish('9999ffff')

    const response = await serveAppUpdate(ask(), settings())

    expect(response.status).toBe(204)
  })

  it('when the site has no key: never served unsigned', async () => {
    publish()

    const response = await serveAppUpdate(ask(), { folder, origin: ORIGIN })

    expect(response.status).toBe(204)
  })

  it('refuses a request that does not speak protocol 1 for Android', async () => {
    publish()

    expect(
      (await serveAppUpdate(ask({ 'expo-protocol-version': '0' }), settings()))
        .status,
    ).toBe(400)
    expect(
      (await serveAppUpdate(ask({ 'expo-platform': 'ios' }), settings()))
        .status,
    ).toBe(400)
    expect(
      (
        await serveAppUpdate(
          ask({ 'expo-runtime-version': '../../etc' }),
          settings(),
        )
      ).status,
    ).toBe(400)
  })
})

describe('a rollback to the embedded bundle', () => {
  const rollBack = (runtime = RUNTIME) =>
    writeFileSync(
      join(folder, runtime, 'rollback'),
      '2026-12-22T12:00:00.000Z\n',
    )

  it('goes to the app as a signed directive', async () => {
    publish()
    rollBack()

    const response = await serveAppUpdate(
      ask({ 'expo-current-update-id': ID }),
      settings(),
    )

    expect(response.status).toBe(200)
    const directive = (await partsOf(response)).get('directive')
    expect(
      signed(
        directive?.headers.get('expo-signature') ?? null,
        directive?.body ?? '',
      ),
    ).toBe(true)
    expect(JSON.parse(directive?.body ?? '')).toEqual({
      type: 'rollBackToEmbedded',
      parameters: { commitTime: '2026-12-22T12:00:00.000Z' },
    })
  })

  it('is nothing to an app already on its embedded bundle', async () => {
    publish()
    rollBack()

    const response = await serveAppUpdate(ask(), settings())

    expect(response.status).toBe(204)
  })
})

describe("an update's file", () => {
  it('comes with its type, cached for good', async () => {
    publish()

    const response = await serveAppUpdateFile(
      `${RUNTIME}/${ID}/assets/0a1b`,
      settings(),
    )

    expect(response.status).toBe(200)
    expect(await response.text()).toBe('png')
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(response.headers.get('cache-control')).toBe(
      'public, max-age=31536000, immutable',
    )
  })

  it('is only one the update lists', async () => {
    publish()

    for (const path of [
      `${RUNTIME}/${ID}/update.json`,
      `${RUNTIME}/${ID}/../current`,
      `${RUNTIME}/nope/assets/0a1b`,
      '../../etc/passwd',
    ])
      expect((await serveAppUpdateFile(path, settings())).status).toBe(404)
  })
})
