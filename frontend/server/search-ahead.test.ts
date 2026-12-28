// A search that nobody asked for yet (#4334), against each way a play has to
// change an account, and each thing it leaves for the ones after it (#4669). The
// services are made up; what they were asked is what counts.
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { hashOf, realDebrid, rejected } from '../test/real-debrid'
import { fakeTorBox, refusedBy } from '../test/torbox'
import { stremioAddon } from './addons/stremio'
import {
  closeCheckEntries,
  isCheckEntry,
  moment,
  recordEntry,
  type Entry,
} from './check-entries'
import type { DebridClient } from './debrid-client'
import { debridClient } from './debrid-clients'
import { isGoing, refusedLately, takeUses, type Ahead } from './debrid-files'
import { resolveAddon, type SourceOptions } from './debrid-playback'
import { forgetDirectLinks } from './direct-probe'
import { closeFileTracks } from './file-tracks'
import { forgetKeyFailures, keySilent, restOf } from './key-rests'
import { listTime } from './list-time'
import { isFollowed } from './preparation'
import { forgetAddonAnswers } from './sources'

vi.mock('node:dns/promises', async (original) => ({
  ...(await original<typeof import('node:dns/promises')>()),
  lookup: async () => [{ address: '93.184.215.14', family: 4 }],
}))

let log: string[]
beforeEach(() => {
  log = []
  closeCheckEntries()
  closeFileTracks()
  forgetKeyFailures()
  forgetDirectLinks()
  for (const level of ['log', 'info', 'warn'] as const)
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => {
      log.push(line.join(' '))
    })
  onTestFinished(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })
})

const HERS = { name: 'Filme Dublado 2021 1080p H264 AAC mp4' }
const LOWER = { name: 'Filme Dublado 2021 720p H264 AAC mp4', quality: '720p' }
const ENGLISH = { name: 'Film English 2021 1080p H264 AAC mp4' }
type Listed = Parameters<typeof realDebrid>[0]
type Asked = Partial<SourceOptions>
type Service = 'real-debrid' | 'torbox'
const torrent = (letter: string) => ({ hash: hashOf(letter), index: 0 })
const from = [stremioAddon('torrentio', 'https://torrentio.test/')]

let made = 0
/** An account of each service, with what the addon lists. */
function world(listed: Listed, others: Service[] = []) {
  const box = fakeTorBox(listed.map(([letter]) => [letter, { cached: true }]))
  const toTorBox = fetch
  const rd = realDebrid(listed)
  const toOthers = fetch
  vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) =>
    new URL(input).host === 'api.torbox.app'
      ? toTorBox(input, init)
      : toOthers(input, init),
  )
  const clientOf = (service: Service) =>
    debridClient({ service, key: `fake-ahead-${++made}` })!
  const key = clientOf('real-debrid')
  const keys = [key, ...others.map(clientOf)]
  const has = (letter: string, more: object = {}) => {
    const id = `HELD${letter}`
    const entry = { hash: hashOf(letter), status: 'downloaded', selected: [1] }
    rd.torrents.set(id, { ...entry, ...more })
    return { kind: 'torrents', id } as const
  }
  /** What the request of the play answers, before anybody asked for it. */
  const looks = async (options: Asked = {}) => {
    const stop = new AbortController()
    const ahead: Ahead = {
      uses: [],
      giveUp: (why) => {
        log.push(`gave up: ${why}`)
        stop.abort()
      },
    }
    const passesOver = vi.fn<(file: string) => void>()
    const lists = listTime()
    const read = vi.spyOn(lists, 'read')
    const answer = await resolveAddon(
      { film: 'tt0063350', from: 0 },
      keys,
      {
        language: 'pt-BR',
        play: `ahead-${++made}`,
        signal: stop.signal,
        lists,
        passesOver,
        ahead,
        ...options,
      },
      async () => null,
      from,
    )
    if (answer instanceof Response) throw new Error('nobody refuses it')
    expect(passesOver).not.toHaveBeenCalled()
    expect(read).not.toHaveBeenCalled()
    return { answer, ahead, over: stop.signal.aborted }
  }
  /** What was asked of the accounts that changes them. */
  const changes = () => [
    ...rd.log.filter((path) => /addMagnet|selectFiles|delete/.test(path)),
    ...box.log.filter((path) => /create|control/.test(path)),
  ]
  return { rd, box, key, keys, has, looks, changes }
}
type World = ReturnType<typeof world>

const PRESSED = { pressed: true } as const
const STEP = { step: true, failedFiles: new Set<string>() }
/** Holds `path`, and has the half of the time that one file gets be over soon. */
const slowed = ({ rd }: World, path: string) => {
  const wait = setTimeout
  vi.stubGlobal('setTimeout', (then: () => void, ms?: number) =>
    wait(then, ms !== undefined && ms > 7000 && ms <= 7500 ? 20 : ms),
  )
  rd.hold(path)
  onTestFinished(() => rd.releaseAll())
}

type Case = {
  name: string
  files?: Listed
  others?: Service[]
  options?: Asked
  account?: (it: World) => void
}
/** Each has a file that the play itself would go on to add, to choose or to wait for. */
const CASES: Case[] = [
  { name: 'adds what she pressed', options: PRESSED },
  { name: 'reads the whole list, and adds beside what is there' },
  {
    name: 'goes to another key after a list that says nothing',
    others: ['torbox'],
    account: ({ rd }) => {
      let lists = 0
      rd.hooks.set('torrents', () =>
        lists++ ? new Response(null, { status: 503 }) : undefined,
      )
    },
  },
  {
    name: 'chooses the file in an entry with none',
    options: PRESSED,
    account: ({ has }) =>
      has('a', { status: 'waiting_files_selection', selected: [] }),
  },
  {
    name: 'waits for a download',
    options: { ...PRESSED, ...STEP },
    account: ({ has }) => has('a', { status: 'downloading', progress: 10 }),
  },
  {
    name: 'plays an entry whose link is gone',
    options: PRESSED,
    account: ({ rd, has }) => {
      has('a')
      rd.hooks.set('unrestrict/link', () => rejected(503, 24))
    },
  },
  {
    name: 'gives the next file its turn after a slow one',
    files: [
      ['a', HERS],
      ['b', LOWER],
    ],
    options: PRESSED,
    account: (it) => {
      it.has('a')
      slowed(it, 'torrents/info/HELDa')
      it.rd.hooks.set('unrestrict/link', () => rejected(503, 24))
      setTimeout(() => it.rd.releaseAll(), 300)
    },
  },
  {
    name: 'goes on after a file that failed',
    files: [
      ['a', HERS],
      ['b', LOWER],
    ],
    options: { ...STEP, failedFiles: new Set(['another']) },
    account: ({ has }) => has('b'),
  },
  {
    name: 'has the time end on a slow file, and asks for the next',
    files: [
      ['a', HERS],
      ['b', LOWER],
    ],
    options: { ...PRESSED, exactQuality: 1080, anyAudio: true },
    account: (it) => {
      it.has('a')
      it.rd.hold('torrents/info/HELDa')
      setTimeout(() => it.rd.releaseAll(), 200)
      vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
        const late = new AbortController()
        const time = ms === 15_000 ? 50 : ms
        setTimeout(() => late.abort(new DOMException('', 'TimeoutError')), time)
        return late.signal
      })
    },
  },
  {
    name: 'asks for the file beside the own peers of the device',
    options: { readyDebrid: true, independent: () => true },
  },
]
test.each(CASES)(
  'a search ahead gives up where a play $name',
  async ({ files = [['a', HERS]], others, options, account }) => {
    const it = world(files, others)
    account?.(it)
    const before = structuredClone(it.rd.torrents)
    const { over, ahead } = await it.looks(options)
    expect(it.changes()).toEqual([])
    expect(it.rd.torrents).toEqual(before)
    expect(it.box.torrents.size).toBe(0)
    expect(over).toBe(true)
    expect(ahead.uses).toEqual([])
    for (const key of it.keys) expect(isFollowed(key, hashOf('a'))).toBe(false)
  },
)

test('it keeps no job for a download that the account has', async () => {
  const it = world([['a', HERS]])
  const { id } = it.has('a', { status: 'downloading', progress: 10 })
  await it.looks()
  it.rd.torrents.delete(id)
  // Only what is remembered of it says yes now.
  const { signal } = new AbortController()
  expect(await isGoing(it.key, torrent('a'), signal)).toBe(false)
})

/** Whether the entry is a check's from now on: not once something uses it. */
const mayRecord = ({ account }: DebridClient, entry: Entry) =>
  recordEntry(account, entry, moment())

test('it takes no entry before the play has the answer, which then takes them all', async () => {
  const it = world([['a', HERS]])
  it.rd.repeats = true
  const entry = it.has('a')
  const { answer, ahead } = await it.looks()
  expect(answer.url).toBe('https://cdn.example/a1.mkv')
  const link: Entry = { kind: 'downloads', id: 'DOWNLOADa1' }
  expect([mayRecord(it.key, entry), mayRecord(it.key, link)]).toEqual([
    true,
    true,
  ])
  expect(ahead.uses.map((use) => use.entry)).toEqual([entry, link])
  expect(await takeUses(ahead)).toBe(true)
  expect([isCheckEntry(entry), isCheckEntry(link)]).toEqual([false, false])
})

test('the link of a failure report that is open is left to it', async () => {
  const it = world([['a', HERS]])
  it.rd.repeats = true
  it.has('a')
  const link: Entry = { kind: 'downloads', id: 'DOWNLOADa1' }
  expect(mayRecord(it.key, link)).toBe(true)
  const { over } = await it.looks()
  expect(isCheckEntry(link)).toBe(true)
  expect(over).toBe(true)
})

test('with no record to tell whose an entry is, it is left alone', async () => {
  vi.stubEnv('FILMES_CHECK_ENTRIES', '/nowhere/at/all/check.sqlite')
  const it = world([['a', HERS]])
  it.has('a')
  expect((await it.looks()).over).toBe(true)
})

/** One in English is ready behind hers. */
const BOTH: Listed = [
  ['a', HERS],
  ['b', ENGLISH],
]
test('a refusal that it hears is not remembered, and no other file takes the place', async () => {
  const it = world(BOTH)
  it.has('a')
  it.has('b')
  it.rd.hooks.set('unrestrict/link', () => rejected(451, 35))
  const { answer } = await it.looks()
  expect(refusedLately(it.key, torrent('a'))).toBe(false)
  expect(answer.url).toBeUndefined()
})

test('a file that is slow for it counts as no silence of the key', async () => {
  const it = world([
    ['a', HERS],
    ['b', LOWER],
  ])
  it.has('a')
  it.has('b')
  slowed(it, 'torrents/info/HELDa')
  const looking = it.looks()
  await it.rd.when(() => it.rd.log.includes('torrents/info/HELDa'))
  await new Promise((later) => setTimeout(later, 100))
  // The first of the play itself: a second one says that the service is down.
  keySilent(it.key, 'another file')
  expect(restOf(it.key)).toBeUndefined()
  it.rd.releaseAll()
  expect((await looking).answer.url).toBe('https://cdn.example/a1.mkv')
})

test('a file whose tracks it could not read gives way to no other', async () => {
  const unstated = { name: 'Film 2021 1080p H264 AAC mp4', language: 'por' }
  const it = world([
    ['a', unstated],
    ['b', unstated],
  ])
  it.has('a')
  it.has('b')
  it.rd.hooks.set('read', () => {
    it.rd.hooks.delete('read')
    return new Response(null, { status: 503 })
  })
  const { over } = await it.looks({ original: ['pt'] })
  expect(it.rd.reads).toEqual(['a'])
  expect(over).toBe(true)
})

/** Links of an addon, which answer with a film unless one is in `down`. */
function links(...paths: string[]) {
  const it = world([])
  const down = new Set<string>()
  const toOthers = fetch
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const { host, pathname } = new URL(input)
    if (host === 'torrentio.test')
      return Response.json({
        streams: paths.map((path) => ({
          name: '1080p',
          title: path === 'english' ? 'Film English' : 'Filme Dublado',
          url: `https://vod.example/${path}`,
          behaviorHints: { filename: `${path}.mp4` },
        })),
      })
    if (host !== 'vod.example') return toOthers(input as string, init!)
    return down.has(pathname.slice(1))
      ? new Response(null, { status: 503 })
      : new Response(null, { headers: { 'content-type': 'video/mp4' } })
  })
  const asks = async (options?: Asked) => {
    forgetAddonAnswers()
    return (await it.looks(options)).answer.link?.url
  }
  return { down, asks }
}

test('a link that fails for it gives way to no other, and is asked for again', async () => {
  const { down, asks } = links('hers', 'english')
  down.add('hers')
  expect(await asks()).toBeUndefined()
  down.clear()
  const url = 'https://vod.example/hers'
  expect(await asks({ ahead: undefined })).toBe(url)
})

test('the links it asks for are not taken from those of the play', async () => {
  const { asks } = links('hers')
  const play = { play: 'the same one' }
  for (let times = 0; times < 5; times++) await asks(play)
  const url = 'https://vod.example/hers'
  expect(await asks({ ...play, ahead: undefined })).toBe(url)
})

test.each<[string, Service[]]>([
  ['the only key', []],
  ['one of two', ['torbox']],
])('%s that fails for it does not rest', async (_, others) => {
  const it = world([['a', HERS]], others)
  it.rd.hooks.set('torrents', () => rejected(401, 8))
  it.box.hooks.set('torrents/mylist', refusedBy(500, 'DATABASE_ERROR'))
  await it.looks()
  await new Promise((later) => setTimeout(later, 20))
  for (const key of it.keys) expect(restOf(key)).toBeUndefined()
})
