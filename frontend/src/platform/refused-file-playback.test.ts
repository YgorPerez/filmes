import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { forgetKeyFailures } from '../../server/key-rests'
import { forgetKeptLists } from '../../server/kept-list'
import { playbackFile } from '../../server/playback-file'
import { forgetAddonAnswers } from '../../server/sources'
import { pairedDevice, saveDebrid, tvCasa } from '../../test/finder'
import {
  hashOf,
  realDebrid,
  rejected,
  type Listed,
} from '../../test/real-debrid'

// How often a file Real-Debrid refused (451, code 35) is asked for again (#4670).

/** A row of an addon's list. */
type Row = {
  letter: string
  /** The place of its file, when the addon says it. */
  index?: number
  /** Which file of the torrent, by its name. */
  file?: number
  /** The hash in capitals. */
  upper?: boolean
  quality?: string
}
const idOf = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })
const urlOf = (letter: string, file = 1) =>
  `https://cdn.example/${letter}${file}.mkv`
const film = { household: tvCasa, film: 'tt9000102', attendees: ['bruno'] }
const stepped = {
  pressed: true,
  waits: true,
  step: true,
  failedFiles: [] as string[],
}

let made = 0
beforeEach(() => {
  made++
  forgetKeyFailures()
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 10, 20, 12) })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })
})

/** Bruno's Casa and the lists of its addons, by their name; the account has
 * the torrents of the letters `held`. */
async function casa(
  fixture: Fixture,
  held: string,
  lists: Record<string, Row[]>,
) {
  const { api, engine, deviceToken } = await pairedDevice(fixture)
  await saveDebrid(engine, 'real-debrid', `fake-rd-${made}`)
  const files: Record<string, Listed> = { a: {}, b: {} }
  const rd = realDebrid(Object.entries(files))
  const service = fetch
  /** The links, and the torrents (`+a`), it refuses. */
  const refused = new Set<string>()
  /** Every link and magnet asked for, in order. */
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const url = new URL(input)
    const list = lists[url.host.replace('.test', '')]
    if (list)
      return Response.json({
        streams: list.map(({ letter, index, file = 1, upper, quality }) => ({
          name: `Addon ${quality ?? '1080p'}`,
          title: `Filme Dublado ${quality ?? '1080p'}`,
          infoHash: upper ? hashOf(letter).toUpperCase() : hashOf(letter),
          fileIdx: index,
          behaviorHints: {
            filename:
              files[letter]?.filenames?.[file - 1] ?? `${letter}${file}.mkv`,
          },
        })),
      })
    const body = new URLSearchParams(init.body as string)
    if (url.pathname.endsWith('unrestrict/link')) {
      const name = body.get('link')!.split('/').at(-1)!
      asked.push(name)
      if (refused.has(name)) return rejected(451, 35)
    }
    if (url.pathname.endsWith('addMagnet')) {
      const name = body.get('magnet')!.slice(-1)
      asked.push('+' + name)
      if (refused.has('+' + name)) return rejected(451, 35)
    }
    return service(input, init)
  })
  for (const letter of held)
    rd.torrents.set(`KEPT${letter}`, {
      hash: hashOf(letter),
      status: 'downloaded',
      selected: [1, 2],
    })
  return {
    rd,
    files,
    asked,
    refused,
    /** The Casa saves another key, of another account. */
    changeKey: () => saveDebrid(engine, 'real-debrid', `fake-other-${made}`),
    /** The addon lists other rows from now. */
    relist: (rows: Row[]) => {
      lists.torrentio = rows
      forgetAddonAnswers()
      forgetKeptLists()
    },
    play: async (body: object = stepped) => {
      const answer = await api('resolver', deviceToken, { ...film, ...body })
      const said = (await answer.json()) as {
        url?: string
        error?: string
        fileId?: string
        rejectedFiles?: string[]
        advance?: { fileId: string; reason: string; remaining: number }
      }
      return { status: answer.status, ...said }
    },
  }
}
const byHand = (letter: string) => ({
  manual: true,
  expectedFile: idOf(letter),
  from: 0,
  failedFiles: [],
})

const readsOf = (log: string[], letter: string) =>
  log.filter((path) => path === `torrents/info/KEPT${letter}`)

test.each([
  ['link', 'ab', 'a1', ['a1', 'b1']],
  ['torrent', '', '+a', ['+a', '+b', 'b1']],
])(
  'a file listed twice whose %s is refused is asked for once, by hand or not, and the other copy opens',
  async (_, held, name, all) => {
    const { asked, refused, play } = await casa(useFixture(), held, {
      torrentio: [{ letter: 'a', index: 0 }],
      brazuca: [
        { letter: 'a', index: 0, upper: true },
        { letter: 'b', index: 0, quality: '720p' },
      ],
    })
    refused.add(name)
    const restricted = {
      status: 202,
      advance: { fileId: idOf('a'), reason: 'file_restricted', remaining: 1 },
    }
    const opensB = { status: 200, fileId: idOf('b'), url: urlOf('b') }
    expect(await play()).toMatchObject(restricted)
    expect(await play(byHand('a'))).toMatchObject({
      status: 451,
      error: 'file_restricted',
    })
    expect(asked).toEqual([name])
    // Another play, which was told nothing by the first: the refused file goes to
    // the end (#5009), and the next one, in the same language, opens.
    expect(await play()).toMatchObject(opensB)
    expect(asked).toEqual(all)
    expect(await play({ step: true, failedFiles: [idOf('a')] })).toMatchObject(
      opensB,
    )
    // Its turn is still there, at the end, and it is not asked for again.
    expect(await play({ ...stepped, failedFiles: [idOf('b')] })).toMatchObject({
      advance: { fileId: idOf('a'), reason: 'file_restricted' },
    })
    // An older client, which goes through the files in one request.
    expect(await play({})).toMatchObject({ url: urlOf('b') })
    expect(asked.filter((one) => one === name)).toHaveLength(1)
  },
)

test('after another file fails, a refused one is not even read, and the next opens in the same request', async () => {
  const { rd, asked, refused, play } = await casa(useFixture(), 'ab', {
    torrentio: [
      { letter: 'a', index: 0 },
      { letter: 'b', index: 0, quality: '720p' },
    ],
  })
  refused.add('a1')
  await play()
  expect(readsOf(rd.log, 'a')).toHaveLength(1)
  expect(await play({ step: true, failedFiles: [idOf('c')] })).toMatchObject({
    url: urlOf('b'),
    rejectedFiles: [idOf('a')],
  })
  expect(readsOf(rd.log, 'a')).toHaveLength(1)
  expect(asked).toEqual(['a1', 'b1'])
})

test.each([
  ['names its place', undefined, 0],
  ['no longer names its place', 0, undefined],
])(
  'a refused file is not asked for again when its listing %s',
  async (_, before, after) => {
    const { asked, refused, relist, play } = await casa(useFixture(), 'a', {
      torrentio: [{ letter: 'a', index: before }],
    })
    refused.add('a1')
    await play()
    relist([{ letter: 'a', index: after }])
    expect(await play()).toMatchObject({
      advance: { fileId: idOf('a'), reason: 'file_restricted' },
    })
    expect(asked).toEqual(['a1'])
  },
)

test.each([
  ['with their places', 0, 1],
  ['by name alone', undefined, undefined],
])(
  'an episode refused leaves the others of its torrent, listed %s',
  async (_, first, second) => {
    const { asked, refused, relist, play, files } = await casa(
      useFixture(),
      'a',
      {
        torrentio: [{ letter: 'a', index: first }],
      },
    )
    if (first === undefined)
      files.a!.filenames = ['Show.S01E01.mkv', 'Show.S01E02.mkv']
    refused.add('a1')
    const episode = (n: number) =>
      play({ ...stepped, film: 'tt9050703', season: 1, episode: n })
    expect(await episode(1)).toMatchObject({
      advance: { reason: 'file_restricted' },
    })
    relist([{ letter: 'a', index: second, file: 2 }])
    expect(await episode(2)).toMatchObject({ url: urlOf('a', 2) })
    relist([{ letter: 'a', index: first }])
    expect(await episode(1)).toMatchObject({
      advance: { reason: 'file_restricted' },
    })
    expect(asked).toEqual(['a1', 'a2'])
  },
)

test('what one key had refused is asked of another', async () => {
  const { asked, refused, play, changeKey } = await casa(useFixture(), 'a', {
    torrentio: [{ letter: 'a', index: 0 }],
  })
  refused.add('a1')
  await play()
  refused.clear()
  await changeKey()
  expect(await play()).toMatchObject({ url: urlOf('a') })
  expect(asked).toEqual(['a1', 'a1'])
})

test('a file still being prepared, or that met an outage, is asked for again', async () => {
  const { rd, files, asked, play } = await casa(useFixture(), '', {
    torrentio: [{ letter: 'a', index: 0 }],
  })
  files.a!.neverReady = true
  expect(await play(byHand('a'))).toMatchObject({
    status: 409,
    error: 'preparing',
  })
  for (const torrent of rd.torrents.values()) torrent.status = 'downloaded'
  rd.hooks.set('unrestrict/link', () => rejected(503, 25))
  expect(await play(byHand('a'))).toMatchObject({
    status: 502,
    error: 'provider_unavailable',
  })
  rd.hooks.clear()
  expect(await play(byHand('a'))).toMatchObject({ url: urlOf('a') })
  expect(asked).toEqual(['+a', 'a1', 'a1'])
})

test("an addon's notice that it still searches leaves nothing in what the server remembers of the debrid", async () => {
  const { asked, relist, play } = await casa(useFixture(), 'a', {
    torrentio: [{ letter: 'a', index: 0 }],
  })
  const answers = fetch
  // As Comet answers while it has no room for one more search (#5104).
  const notice = { name: 'Comet', url: 'https://comet.example' }
  let busy = true
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) =>
    busy && new URL(input).host === 'torrentio.test'
      ? Promise.resolve(Response.json({ streams: [notice] }))
      : answers(input, init),
  )
  const nothing = await play()
  // The addon did not answer: it is asked again, and the debrid was asked for nothing.
  expect(nothing).toEqual({ status: 502, error: 'addon_unavailable' })
  expect(asked).toEqual([])
  busy = false
  relist([{ letter: 'a', index: 0 }])
  expect(await play()).toMatchObject({ status: 200, url: urlOf('a') })
})
