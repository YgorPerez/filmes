import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { closeFileTracks } from '../../server/file-tracks'
import { forgetKeyFailures } from '../../server/key-rests'
import { playbackFile } from '../../server/playback-file'
import {
  pairedDevice,
  saveDebrid,
  tvCasa,
  tvOrigin,
  tvOwner,
} from '../../test/finder'
import {
  hashOf,
  realDebrid,
  rejected,
  type Listed,
} from '../../test/real-debrid'
import { fakeTorBox, refusedBy, type TorBoxFile } from '../../test/torbox'
import { tvPairing, tvRequest } from './households'

// Where a file the debrid refused goes in the next plays (#5011).

type Service = 'real-debrid' | 'torbox'
/** `held`: Real-Debrid has it; `cached`: TorBox does. */
type File = TorBoxFile & Listed & { held?: boolean }
type Answer = {
  status: number
  url?: string
  fileId?: string
  advance?: { fileId: string; reason: string }
}

const idOf = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })
const viaRealDebrid = (letter: string) => `https://cdn.example/${letter}1.mkv`
const viaTorBox = (letter: string) => `https://cdn.example/${letter}/film/0`
const film = { household: tvCasa, film: 'tt9000102', attendees: ['bruno'] }
/** A play that knows nothing yet, one file at a time, as the players send. */
const stepped = { step: true, failedFiles: [] as string[] }
const HOUR = 60 * 60_000

let made = 0
beforeEach(() => {
  made++
  forgetKeyFailures()
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 10, 20, 12) })
  for (const level of ['info', 'warn'] as const)
    vi.spyOn(console, level).mockImplementation(() => {})
  onTestFinished(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    closeFileTracks()
  })
})

/** Bruno's Casa with a key of each of `services`, in that order. */
async function casa(
  fixture: Fixture,
  services: Service[],
  files: [string, File][],
) {
  const { api, engine, deviceToken } = await pairedDevice(fixture)
  for (const service of services)
    await saveDebrid(engine, service, `fake-${service}-last-${made}`)
  const box = fakeTorBox(files)
  const toTorBox = fetch
  const rd = realDebrid(files)
  const toRealDebrid = fetch
  vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) => {
    const { host } = new URL(input)
    const real = host === 'api.real-debrid.com' || host === 'cdn.example'
    return (real ? toRealDebrid : toTorBox)(input, init)
  })
  for (const [letter, { held }] of files)
    if (held)
      rd.torrents.set(`KEPT${letter}`, {
        hash: hashOf(letter),
        status: 'downloaded',
        selected: [1],
      })
  const read = async (answer: Response) =>
    ({
      status: answer.status,
      ...((await answer.json()) as object),
    }) as Answer
  return {
    rd,
    box,
    /** The key of the Casa becomes one of another account. */
    changeAccount: () =>
      saveDebrid(engine, 'real-debrid', `fake-other-last-${made}`),
    app: async (body: object = stepped) =>
      read(await api('resolver', deviceToken, { ...film, ...body })),
    page: async (body: object) =>
      read(
        await tvRequest(
          new Request(`${tvOrigin}/api/tv/resolver`, {
            method: 'POST',
            headers: { origin: tvOrigin },
            body: JSON.stringify({ ...film, browser: true, ...body }),
          }),
          'resolver',
          engine,
          tvPairing(),
          tvOrigin,
          tvOwner,
        ),
      ),
  }
}

const refusal = { fileId: idOf('a'), reason: 'file_restricted' }

test('with one key, the play after a refusal opens another file in one request', async () => {
  const { rd, app } = await casa(
    useFixture(),
    ['real-debrid'],
    [
      ['a', { refused: true }],
      ['b', { name: 'Filme Dublado 720p', quality: '720p' }],
    ],
  )
  expect(await app()).toMatchObject({ advance: refusal })
  expect(await app()).toMatchObject({ url: viaRealDebrid('b') })
  const added = rd.log.filter((path) => path === 'torrents/addMagnet')
  expect(added).toHaveLength(2)
})

test('a second key that never refused the file, and does not have it, does not make it lead', async () => {
  const { rd, box, app } = await casa(
    useFixture(),
    ['torbox', 'real-debrid'],
    [
      ['a', { cached: true, neverReady: true }],
      ['b', { name: 'Filme Dublado 720p', quality: '720p', held: true }],
    ],
  )
  box.hooks.set('torrents/createtorrent', refusedBy(403, 'ITEM_NOT_ALLOWED'))
  expect(await app()).toMatchObject({ advance: refusal })
  for (let play = 0; play < 2; play++)
    expect(await app()).toMatchObject({ url: viaRealDebrid('b') })
  expect(rd.log).not.toContain('torrents/addMagnet')
})

test('the refused file is tried when nothing else is left, and leads again after 6 hours', async () => {
  const files: [string, File][] = [
    ['a', { refused: true }],
    ['b', { name: 'Filme Dublado 720p', quality: '720p' }],
  ]
  const { app } = await casa(useFixture(), ['real-debrid'], files)
  await app()
  expect(await app({ step: true, failedFiles: [idOf('b')] })).toMatchObject({
    advance: refusal,
  })
  files[0]![1].refused = false
  vi.setSystemTime(Date.now() + 6 * HOUR)
  expect(await app()).toMatchObject({ url: viaRealDebrid('a') })
})

test('a file one key refused stays first while another key holds it', async () => {
  const { rd, app } = await casa(
    useFixture(),
    ['real-debrid', 'torbox'],
    [
      ['a', { held: true, cached: true }],
      ['b', { name: 'Filme Dublado 720p', quality: '720p', held: true }],
    ],
  )
  rd.hooks.set('unrestrict/link', () => rejected(451, 35))
  for (let play = 0; play < 2; play++)
    expect(await app()).toMatchObject({ url: viaTorBox('a') })
})

test('a refusal of one account does not move the file for another', async () => {
  const files: [string, File][] = [
    ['a', { refused: true }],
    ['b', { name: 'Filme Dublado 720p', quality: '720p' }],
  ]
  const { app, changeAccount } = await casa(
    useFixture(),
    ['real-debrid'],
    files,
  )
  await app()
  files[0]![1].refused = false
  await changeAccount()
  expect(await app()).toMatchObject({ url: viaRealDebrid('a') })
})

const tv = { device: 'tv', network: 'unknown' }
const h264 = { video: ['H.264'], nativeContainers: ['mp4', 'mkv'] }
test.each([
  ['the app', 'app', {}],
  ['the app, with its own peers', 'app', { torrents: true }],
  ['the site', 'page', { capabilities: h264 }],
  ['the TV page', 'page', { context: tv, capabilities: h264 }],
  [
    'Chromecast',
    'page',
    { context: tv, capabilities: { ...h264, cast: true } },
  ],
  ['a picked quality', 'app', { exactQuality: 1080 }],
  [
    'a picked quality in any language',
    'app',
    { exactQuality: 1080, anyAudio: true },
  ],
  ['her last file', 'app', { preferredFile: idOf('a'), pickedFile: true }],
  [
    'her last file, with peers',
    'app',
    { preferredFile: idOf('a'), torrents: true },
  ],
] as const)(
  'the refused file goes after one in another language: %s',
  async (_, client, asked) => {
    const { rd, ...clients } = await casa(
      useFixture(),
      ['real-debrid'],
      [
        ['a', { held: true }],
        ['b', { name: 'Film English 720p', quality: '720p', held: true }],
      ],
    )
    rd.hooks.set('unrestrict/link', () => rejected(451, 35))
    const play = { ...stepped, ...asked }
    expect(await clients[client](play)).toMatchObject({ advance: refusal })
    rd.hooks.clear()
    expect(await clients[client](play)).toMatchObject({
      fileId: idOf('b'),
      url: viaRealDebrid('b'),
    })
  },
)

test('the files of a play keep their numbers when one of them is refused', async () => {
  const { app } = await casa(
    useFixture(),
    ['real-debrid'],
    [
      ['a', { refused: true }],
      ['b', { name: 'Filme Dublado 720p', quality: '720p' }],
    ],
  )
  const play = { ...stepped, play: `numbers-${made}` }
  expect(await app(play)).toMatchObject({ advance: { ...refusal, next: 1 } })
  expect(await app({ ...play, failedFiles: [idOf('a')] })).toMatchObject({
    url: viaRealDebrid('b'),
    next: 2,
  })
})
