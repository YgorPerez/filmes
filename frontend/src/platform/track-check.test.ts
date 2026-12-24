import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { childBirthYearSet } from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { tempFolder } from '../../../packages/engine/test/temp-folder.ts'
import { closeCheckEntries } from '../../server/check-entries'
import { closeFileTracks, knownTracks } from '../../server/file-tracks'
import { playbackFile } from '../../server/playback-file'
import { forgetAddonAnswers } from '../../server/sources'
import {
  casaBrowser,
  personalPlayback,
  saveDebrid,
  tvCasa,
  tvOrigin,
  tvOwner,
} from '../../test/finder'
import { audioTrack, matroska, videoTrack } from '../../test/matroska'
import { tvPairing, tvRequest } from './households'

// The Conferência do arquivo (#3316), seen from the website that asks and from
// the Real-Debrid account, which is played here by one that keeps its state.

type Torrent = {
  hash: string
  status: string
  /** The ids of the files selected in it. */
  selected: number[]
}
type Listed = {
  /** The first track's language; none stated without it. */
  language?: string
  name?: string
  /** How Real-Debrid takes it. */
  refused?: boolean
  neverReady?: boolean
}

const hashOf = (letter: string) => letter.repeat(40)
const idOf = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })

function header(language?: string) {
  return new Response(
    matroska([
      videoTrack('V_MPEG4/ISO/AVC', 1920, 800),
      audioTrack({ codec: 'A_AAC', language, channels: 2 }),
    ]),
  )
}

const rejected = (status: number, error_code: number) =>
  Response.json({ error_code }, { status })

/** Real-Debrid, with the files `listed` by the letter of their hash, best first. */
function realDebrid(listed: [string, Listed][]) {
  const files = Object.fromEntries(listed)
  const torrents = new Map<string, Torrent>()
  const downloads = new Set<string>()
  const log: string[] = []
  const reads: string[] = []
  /** What a request waits for or gets instead, by its path. */
  const hooks = new Map<
    string,
    () => Promise<Response | void> | Response | void
  >()
  let made = 0
  const rd = {
    torrents,
    downloads,
    log,
    /** The files whose start was read. */
    reads,
    hooks,
    /** Adding a torrent it has answers the entry it has. */
    reuses: false,
  }
  const letterOf = (hash: string) => hash[0]!
  const add = (hash: string) => {
    if (files[letterOf(hash)]?.refused) return rejected(451, 35)
    const had = [...torrents].find(([, t]) => t.hash === hash)
    if (rd.reuses && had) return Response.json({ id: had[0] })
    const id = `T${++made}`
    torrents.set(id, { hash, status: 'waiting_files_selection', selected: [] })
    return Response.json({ id })
  }
  const info = (id: string) => {
    const torrent = torrents.get(id)
    if (!torrent) return rejected(404, 7)
    const { hash, status, selected } = torrent
    return Response.json({
      hash,
      status,
      files: [1, 2].map((file) => ({
        id: file,
        path: `/${letterOf(hash)}${file}.mkv`,
        selected: selected.includes(file) ? 1 : 0,
      })),
      links: selected.map(
        (file) => `https://real-debrid.com/d/${letterOf(hash)}${file}`,
      ),
    })
  }
  const select = (id: string, file: string) => {
    const torrent = torrents.get(id)!
    const { neverReady } = files[letterOf(torrent.hash)]!
    torrent.selected = [Number(file)]
    torrent.status = neverReady ? 'downloading' : 'downloaded'
    return new Response(null, { status: 204 })
  }
  const unrestrict = (link: string) => {
    const id = `DOWNLOAD${++made}`
    downloads.add(id)
    const name = link.split('/').at(-1)
    return Response.json({ id, download: `https://cdn.example/${name}.mkv` })
  }
  const remove = (from: { delete: (id: string) => boolean }, id: string) =>
    from.delete(id) ? new Response(null, { status: 204 }) : rejected(404, 7)
  const lists: Record<string, () => Response> = {
    user: () => Response.json({ type: 'premium' }),
    torrents: () =>
      Response.json(
        [...torrents].map(([id, { hash, status }]) => ({ id, hash, status })),
      ),
    downloads: () =>
      downloads.size
        ? Response.json([...downloads].map((id) => ({ id })))
        : new Response(null, { status: 204 }),
  }
  type Action = (id: string, body: URLSearchParams) => Response
  const actions: Record<string, Action> = {
    'torrents/addMagnet': (_, body) => add(body.get('magnet')!.slice(-40)),
    'torrents/info': info,
    'torrents/selectFiles': (id, body) => select(id, body.get('files')!),
    'unrestrict/link': (_, body) => unrestrict(body.get('link')!),
    'torrents/delete': (id) => remove(torrents, id),
    'downloads/delete': (id) => remove(downloads, id),
  }
  const answer = (path: string, body: URLSearchParams) => {
    const [kind, action, id = ''] = path.split('/')
    return lists[path]?.() ?? actions[`${kind}/${action}`]!(id, body)
  }
  const cdn = async (letter: string) => {
    reads.push(letter)
    return (await hooks.get('read')?.()) ?? header(files[letter]?.language)
  }
  const listing = () =>
    Response.json({
      streams: listed.map(([letter, { name }]) => ({
        name: 'Torrentio 1080p',
        title: name ?? 'Filme 1080p',
        infoHash: hashOf(letter),
        fileIdx: 0,
        behaviorHints: { filename: `${letter}1.mkv` },
      })),
    })
  forgetAddonAnswers()
  // The pause between two looks at a torrent passes at once.
  const wait = setTimeout
  vi.stubGlobal('setTimeout', (then: () => void, ms?: number) =>
    wait(then, ms === 500 ? 0 : ms),
  )
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input)
    if (url.host === 'torrentio.test') return listing()
    if (url.host === 'cdn.example') return cdn(url.pathname[1]!)
    if (url.host !== 'api.real-debrid.com')
      return new Response(null, { status: 503 })
    const path = url.pathname.replace('/rest/1.0/', '')
    if (path !== 'user') log.push(path)
    const instead = await hooks.get(path)?.()
    return instead ?? answer(path, new URLSearchParams(init.body as string))
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return rd
}

const browser = {
  browser: true,
  audio: 'de',
  capabilities: {
    nativeContainers: ['mkv', 'mp4', 'webm'],
    extension: false,
    video: ['H.264'],
    audio: [],
  },
}
const film = { household: tvCasa, film: 'tt9000102', attendees: ['bruno'] }

/** The two stores, each in a file of its own. */
function stores() {
  const folder = tempFolder('track-check')
  vi.stubEnv('FILMES_FILE_TRACKS', join(folder, 'file-tracks.sqlite'))
  vi.stubEnv('FILMES_CHECK_ENTRIES', join(folder, 'check-entries.sqlite'))
  onTestFinished(() => {
    closeFileTracks()
    closeCheckEntries()
    vi.unstubAllEnvs()
  })
}

let keys = 0
/** Bruno's browser, on a Casa with that account. */
async function website(fixture: Fixture, ...files: [string, Listed][]) {
  stores()
  const { post, engine } = personalPlayback(fixture)
  await saveDebrid(engine, 'real-debrid', `track-check-${++keys}`)
  const rd = realDebrid(files)
  const enable = () => post('verificar', { household: tvCasa, enabled: true })
  await enable()
  const check = (more: object = {}) =>
    post('conferir', { ...film, ...browser, ...more })
  return { rd, check, post, engine, enable }
}

/** Returns as soon as it holds. Over the default second: on a busy machine the
 * first read comes later, and a check left behind asks the next test's
 * Real-Debrid. */
const until = <A>(holds: () => A) => vi.waitFor(holds, { timeout: 20_000 })

const found = async (answer: Response) => {
  expect(answer.status).toBe(200)
  return ((await answer.json()) as { fileId?: string }).fileId
}
/** The account ends as `torrents` and `downloads`, once the check cleaned. */
const accountIs = (
  rd: ReturnType<typeof realDebrid>,
  torrents: string[] = [],
  downloads: string[] = [],
) =>
  until(() =>
    expect([[...rd.torrents.keys()], [...rd.downloads]]).toEqual([
      torrents,
      downloads,
    ]),
  )
const added = ({ log }: { log: string[] }) =>
  log.filter((path) => path.endsWith('addMagnet')).length

/** The clock of the check: its 20 seconds end when the test says. */
function checkClock() {
  const end = new AbortController()
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  const spy = vi
    .spyOn(AbortSignal, 'timeout')
    .mockImplementation((ms) => (ms === 20_000 ? end.signal : timeout(ms)))
  onTestFinished(() => spy.mockRestore())
  return () => end.abort(new DOMException('', 'TimeoutError'))
}

test('the check stops at the first file that plays by itself, and leaves the account as it was', async () => {
  const { rd, check, engine, enable } = await website(
    useFixture(),
    ['a', { language: 'eng' }],
    ['b', {}],
    ['c', { language: 'ger' }],
    ['d', { language: 'ger' }],
    ['e', { language: 'ger' }],
    ['f', { language: 'ger' }],
  )
  rd.torrents.set('OLD', {
    hash: hashOf('9'),
    status: 'downloaded',
    selected: [1],
  })
  rd.downloads.add('OLDDOWNLOAD')
  const fileId = await found(await check())
  expect([idOf('c'), idOf('d')]).toContain(fileId)
  await accountIs(rd, ['OLD'], ['OLDDOWNLOAD'])
  // Best first, two at a time.
  expect(added(rd)).toBeLessThanOrEqual(4)
  expect(knownTracks([idOf('a')]).get(idOf('a'))?.audio[0]?.language).toBe('en')

  // Another Casa's account opens nothing: the store is everyone's.
  await saveDebrid(engine, 'real-debrid', `track-check-${++keys}`)
  await enable()
  const before = added(rd)
  expect(await found(await check())).toBe(fileId)
  expect(added(rd)).toBe(before)
})

test('no more than 5 files are looked at', async () => {
  const letters = ['a', 'b', 'c', 'd', 'e', 'f', '1', '2']
  const { rd, check } = await website(
    useFixture(),
    ...letters.map((l): [string, Listed] => [l, { language: 'eng' }]),
  )
  expect(await found(await check())).toBeUndefined()
  await accountIs(rd)
  expect([...rd.reads].sort()).toEqual(['a', 'b', 'c', 'd', 'e'])
  // The next one goes on with the others.
  expect(await found(await check())).toBeUndefined()
  expect(rd.reads.slice(5).sort()).toEqual(['1', '2', 'f'])
})

test('a refused file and one that is not ready take time, and not a place among the 5', async () => {
  const { rd, check } = await website(
    useFixture(),
    ['a', { refused: true }],
    ['b', { neverReady: true }],
    ['c', { language: 'eng' }],
    ['d', { language: 'eng' }],
    ['e', { language: 'eng' }],
    ['f', { language: 'eng' }],
    ['1', { language: 'ger' }],
  )
  expect(await found(await check())).toBe(idOf('1'))
  await accountIs(rd)
  expect(new Set(rd.reads)).toEqual(new Set(['c', 'd', 'e', 'f', '1']))
})

test('a refused link leaves the other copies of the release to be tried', async () => {
  const { rd, check } = await website(
    useFixture(),
    ['a', { language: 'ger' }],
    ['b', { language: 'ger' }],
  )
  let refusals = 0
  rd.hooks.set('unrestrict/link', () =>
    ++refusals === 1 ? rejected(451, 35) : undefined,
  )
  expect(await found(await check())).toBeDefined()
  await accountIs(rd)
})

test('a name that states a codec this browser does not decode is not opened', async () => {
  const { rd, check } = await website(
    useFixture(),
    ['a', { language: 'ger', name: 'Filme 1080p DDP5.1 H.264' }],
    ['b', { language: 'ger', name: 'Filme 1080p x265 AAC' }],
    ['c', { language: 'eng', name: 'Filme 1080p x264 AAC' }],
  )
  expect(await found(await check())).toBeUndefined()
  expect(rd.reads).toEqual(['c'])
})

test('after 20 seconds the page has its answer, and what was added on the way is removed', async () => {
  const { rd, check } = await website(useFixture(), ['a', { language: 'ger' }])
  const timeIsUp = checkClock()
  // Real-Debrid adds the entry and takes its time to answer.
  const slow = Promise.withResolvers<void>()
  rd.hooks.set('torrents/addMagnet', async () => {
    const id = 'SLOW'
    rd.torrents.set(id, {
      hash: hashOf('a'),
      status: 'waiting_files_selection',
      selected: [],
    })
    await slow.promise
    return Response.json({ id })
  })
  const checking = check()
  await until(() => expect(rd.torrents.has('SLOW')).toBe(true))
  timeIsUp()
  expect(await found(await checking)).toBeUndefined()
  expect(rd.torrents.has('SLOW')).toBe(true)
  slow.resolve()
  await accountIs(rd)
})

test('an outage halfway ends the check, and is cleaned too', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => warn.mockRestore())
  const { rd, check } = await website(
    useFixture(),
    ['a', { language: 'ger' }],
    ['b', {}],
    ['c', {}],
  )
  rd.hooks.set('unrestrict/link', () => rejected(503, 25))
  const answer = await check()
  expect(answer.status).toBe(502)
  expect(await answer.json()).toEqual({ error: 'provider_unavailable' })
  await accountIs(rd)
  expect(added(rd)).toBeLessThanOrEqual(2)
})

test('what a crash left is removed on the next check, and only that', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => warn.mockRestore())
  const { rd, check } = await website(useFixture(), ['a', { language: 'eng' }])
  rd.torrents.set('OLD', {
    hash: hashOf('9'),
    status: 'downloaded',
    selected: [1],
  })
  rd.hooks.set('torrents/delete/T1', () => rejected(503, 25))
  await check()
  await until(() => expect(warn).toHaveBeenCalled())
  expect([...rd.torrents.keys()]).toEqual(['OLD', 'T1'])
  // The process is another one; the store is the same.
  closeCheckEntries()
  rd.hooks.clear()
  await check()
  await accountIs(rd, ['OLD'])
})

test('an entry that existed is only read, and never selects another file', async () => {
  const { rd, check } = await website(
    useFixture(),
    ['a', { language: 'ger' }],
    ['b', { language: 'ger' }],
  )
  // She has the torrent of `a` with another file of it, and `b` waiting.
  rd.torrents.set('HERS', {
    hash: hashOf('a'),
    status: 'downloaded',
    selected: [2],
  })
  rd.torrents.set('WAITING', {
    hash: hashOf('b'),
    status: 'waiting_files_selection',
    selected: [],
  })
  expect(await found(await check())).toBeUndefined()
  expect(rd.torrents.get('HERS')?.selected).toEqual([2])
  expect(rd.torrents.get('WAITING')?.selected).toEqual([])
  // With the file selected, it is opened through her entry.
  rd.torrents.get('HERS')!.selected = [1, 2]
  await until(async () => expect(await found(await check())).toBe(idOf('a')))
  await accountIs(rd, ['HERS', 'WAITING'])
  expect(added(rd)).toBe(0)
})

test('an entry added elsewhere since the list was read is not taken for ours', async () => {
  const { rd, check } = await website(useFixture(), ['a', { language: 'ger' }])
  rd.reuses = true
  rd.hooks.set('torrents/addMagnet', () => {
    rd.torrents.set('HERS', {
      hash: hashOf('a'),
      status: 'downloaded',
      selected: [2],
    })
  })
  expect(await found(await check())).toBeUndefined()
  await accountIs(rd, ['HERS'])
  expect(rd.torrents.get('HERS')?.selected).toEqual([2])
})

test('an entry a play came to use during the check stays', async () => {
  const { rd, check, post } = await website(useFixture(), [
    'a',
    { language: 'ger' },
  ])
  // Real-Debrid answers the play with the entry the check added.
  rd.reuses = true
  const reading = Promise.withResolvers<void>()
  rd.hooks.set('read', () => reading.promise)
  const checking = check()
  await until(() => expect(rd.reads).toEqual(['a']))
  const [entry] = rd.torrents.keys()
  const play = await post('resolver', film)
  expect(play.status).toBe(200)
  reading.resolve()
  expect(await found(await checking)).toBe(idOf('a'))
  // Only the download the check asked for goes; the play's stays.
  await until(() => expect(rd.downloads.size).toBe(1))
  expect([...rd.torrents.keys()]).toEqual([entry])
})

test('a play that gets an entry being deleted waits and adds its own', async () => {
  const { rd, check, post } = await website(useFixture(), [
    'a',
    { language: 'ger' },
  ])
  rd.reuses = true
  const deleting = Promise.withResolvers<void>()
  rd.hooks.set('torrents/delete/T1', () => deleting.promise)
  expect(await found(await check())).toBe(idOf('a'))
  await until(() => expect(rd.log).toContain('torrents/delete/T1'))
  const playing = post('resolver', film)
  await until(() => expect(added(rd)).toBe(2))
  deleting.resolve()
  expect((await playing).status).toBe(200)
  expect(rd.torrents.has('T1')).toBe(false)
  expect(rd.torrents.size).toBe(1)
})

test('a second request joins the check, which ends only when nobody waits for it', async () => {
  const { rd, check } = await website(useFixture(), ['a', { language: 'ger' }])
  const reading = Promise.withResolvers<void>()
  rd.hooks.set('read', () => reading.promise)
  const first = check()
  await until(() => expect(rd.reads).toEqual(['a']))
  // The second asks for another language, and is answered for it.
  const second = check({ audio: 'en' })
  await until(() =>
    expect(rd.log.filter((path) => path === 'torrents')).toHaveLength(3),
  )
  reading.resolve()
  expect(await found(await first)).toBe(idOf('a'))
  expect(await found(await second)).toBeUndefined()
  expect(added(rd)).toBe(1)
  await accountIs(rd)
})

test('a tab that closes ends the check, and the account is cleaned', async () => {
  const { rd, engine } = await website(
    useFixture(),
    ['a', { language: 'eng' }],
    ['b', { language: 'ger' }],
    ['c', { language: 'ger' }],
  )
  const reading = Promise.withResolvers<void>()
  rd.hooks.set('read', () => reading.promise)
  const tab = new AbortController()
  const checking = tvRequest(
    new Request(tvOrigin + '/api/tv/conferir', {
      method: 'POST',
      headers: { origin: tvOrigin },
      body: JSON.stringify({ ...film, ...browser }),
      signal: tab.signal,
    }),
    'conferir',
    engine,
    tvPairing(),
    tvOrigin,
    tvOwner,
  )
  await until(() => expect(rd.reads).toHaveLength(2))
  tab.abort()
  await checking
  reading.resolve()
  await accountIs(rd)
  expect(added(rd)).toBe(2)
})

test('while a play waits for Real-Debrid, the check that runs asks it for nothing more (#3318)', async () => {
  const { rd, check, post } = await website(
    useFixture(),
    ['a', { language: 'eng' }],
    ['b', { language: 'eng' }],
    ['c', { language: 'eng' }],
    ['d', { language: 'ger' }],
  )
  const reading = Promise.withResolvers<void>()
  rd.hooks.set('read', () => reading.promise)
  const checking = check()
  await until(() => expect(rd.reads).toHaveLength(2))
  // The tap: the play opens a file, and does not wait for the check.
  const opening = Promise.withResolvers<void>()
  rd.hooks.set('unrestrict/link', () => opening.promise)
  const playing = post('resolver', { ...film, ...browser, step: true })
  await until(() =>
    expect(rd.log.filter((path) => path === 'unrestrict/link')).toHaveLength(3),
  )
  const before = [...rd.log]
  reading.resolve()
  await until(() => expect(knownTracks([idOf('a'), idOf('b')]).size).toBe(2))
  expect(rd.log).toEqual(before)
  rd.log.push('the play has its link')
  opening.resolve()
  expect((await playing).status).toBe(200)
  // Then it goes on, and cleans up all but what the play took.
  expect(await found(await checking)).toBe(idOf('d'))
  expect(rd.log[before.length]).toBe('the play has its link')
  await accountIs(rd, [expect.any(String)], [expect.any(String)])
})

test('a play whose list still shows an entry that was deleted adds its own', async () => {
  const { rd, check, post } = await website(
    useFixture(),
    ['b', { refused: true }],
    ['a', { language: 'ger' }],
  )
  const deleting = Promise.withResolvers<void>()
  rd.hooks.set('torrents/delete/T1', () => deleting.promise)
  expect(await found(await check())).toBe(idOf('a'))
  await until(() => expect(rd.log).toContain('torrents/delete/T1'))
  const play = await post('resolver', {
    ...film,
    step: true,
    failedFiles: [idOf('b')],
  })
  expect(play.status).toBe(200)
  deleting.resolve()
  await until(() => expect([...rd.torrents.keys()]).toHaveLength(1))
  expect(rd.torrents.has('T1')).toBe(false)
})

test('a list of the account that is not all there adds nothing', async () => {
  const { rd, check } = await website(useFixture(), ['a', { language: 'ger' }])
  const full = Array.from({ length: 5000 }, (_, i) => ({ id: `D${i}` }))
  rd.hooks.set('downloads', () => Response.json(full))
  expect(await found(await check())).toBeUndefined()
  expect(added(rd)).toBe(0)
})

test.each([
  ['an older page', { capabilities: { video: ['H.264'], audio: [] } }],
  ['the Motor', { motor: true }],
  [
    'the Extension',
    { capabilities: { ...browser.capabilities, extension: true } },
  ],
])('with %s nothing is opened', async (_, more) => {
  const { rd, check } = await website(useFixture(), ['a', { language: 'ger' }])
  expect(await found(await check(more))).toBeUndefined()
  expect(rd.log).toEqual([])
})

test('a signed-in browser checks only for whoever it may play for', async () => {
  const { rd, check } = await website(useFixture(), ['a', { language: 'ger' }])
  expect((await check({ attendees: ['iara'] })).status).not.toBe(200)
  expect((await check({ film: 'tt9999999' })).status).toBe(400)
  expect(rd.log).toEqual([])
})

test('the shared Casa page checks before it plays, for who may', async () => {
  stores()
  const { post, engine } = personalPlayback(useFixture())
  await saveDebrid(engine, 'real-debrid', `track-check-${++keys}`)
  const rd = realDebrid([['a', { language: 'ger' }]])
  await post('verificar', { household: tvCasa, enabled: true })
  const { casa, playing } = await casaBrowser(engine)
  const request = { ...playing, ...browser }
  const answer = await casa('conferir', request)
  expect(await found(answer)).toBe(idOf('a'))
  await accountIs(rd)
  // It is no play: the page still has nothing to report on.
  const place = { ...playing, position: 1000, paused: true }
  expect((await casa('posicao', place)).status).toBe(400)
  const set = childBirthYearSet({ person: 'teo', birthYear: 2013 })
  expect((await engine.run(set, { owner: 'bruno' })).exitCode).toBe(0)
  const child = await casa('conferir', {
    ...request,
    film: 'tt9000401',
    attendees: ['teo'],
  })
  expect(child.status).toBe(403)
  expect(await child.json()).toEqual({ error: 'age_rating' })
})

type Play = {
  fileId?: string
  selfSufficient?: boolean
  remux?: boolean
  audio?: string[]
  sourceDetails?: { fileId: string; audio?: string[] }[]
}
/** Bruno's browser on a Casa whose last file, and no other, is known to play
 * by itself in German (#3315). */
async function knowsTheLast(fixture: Fixture, name?: string) {
  const site = await website(
    fixture,
    ['a', { language: 'eng', name }],
    ['b', { language: 'eng', name }],
    ['c', { language: 'ger' }],
  )
  expect(await found(await site.check())).toBe(idOf('c'))
  await accountIs(site.rd)
  const play = async (more: object = {}) => {
    const answer = await site.post('resolver', {
      ...film,
      ...browser,
      sources: true,
      failedFiles: [],
      step: true,
      ...more,
    })
    expect(answer.status).toBe(200)
    return (await answer.json()) as Play
  }
  return { ...site, play }
}

test('the website plays the file known to play by itself first, and hears that it needs no converter (#3315)', async () => {
  const { play } = await knowsTheLast(useFixture())
  const answer = await play()
  expect(answer).toMatchObject({ fileId: idOf('c'), selfSufficient: true })
  // The page looks for no Motor.
  expect(answer.remux).toBeUndefined()
  // The list says the language the file is proven to have.
  expect(answer.audio).toEqual(['de'])
  expect(answer.sourceDetails?.[0]).toMatchObject({
    fileId: idOf('c'),
    audio: ['de'],
  })
})

test('a known file that failed gives way to the usual next one, as before (#3315)', async () => {
  const { play } = await knowsTheLast(useFixture())
  const answer = await play({ failedFiles: [idOf('c')] })
  expect(answer.fileId).toBe(idOf('a'))
  expect(answer.selfSufficient).toBeUndefined()
  expect(answer.remux).toBe(true)
})

test('the file she chose plays, whatever is known of another (#3315)', async () => {
  const { play } = await knowsTheLast(useFixture())
  const answer = await play({ manual: true, expectedFile: idOf('b') })
  expect(answer.fileId).toBe(idOf('b'))
  expect(answer.selfSufficient).toBeUndefined()
})

test('a resumed title moves to the file known to play by itself, unless she picked the last one (#3317)', async () => {
  // The last file has her language too, only not on its first track.
  const { play } = await knowsTheLast(useFixture(), 'Filme 1080p German')
  const last = { preferredFile: idOf('b') }
  expect(await play(last)).toMatchObject({
    fileId: idOf('c'),
    selfSufficient: true,
  })
  const picked = await play({ ...last, pickedFile: true })
  expect(picked.fileId).toBe(idOf('b'))
  expect(picked.selfSufficient).toBeUndefined()
  // The file it moved to does not open: back to the last one.
  const failed = await play({ ...last, failedFiles: [idOf('c')] })
  expect(failed.fileId).toBe(idOf('b'))
})

test('a last file that plays by itself stays, whatever other one does too (#3317)', async () => {
  const site = await website(
    useFixture(),
    ['a', { language: 'ger' }],
    ['b', { language: 'ger' }],
  )
  for (const failedFiles of [[], [idOf('a')]])
    await found(await site.check({ failedFiles }))
  await accountIs(site.rd)
  const answer = await site.post('resolver', {
    ...film,
    ...browser,
    sources: true,
    failedFiles: [],
    step: true,
    preferredFile: idOf('b'),
  })
  expect(await answer.json()).toMatchObject({
    fileId: idOf('b'),
    selfSufficient: true,
  })
})

test.each([
  ['the app or the TV', { browser: undefined, capabilities: undefined }],
  ['the Motor', { motor: true, remux: true }],
  ['a page that remembers a Motor', { remux: true }],
  [
    'a page with the Extension',
    { capabilities: { ...browser.capabilities, extension: true } },
  ],
  [
    'an older page',
    {
      capabilities: {
        ...browser.capabilities,
        nativeContainers: undefined,
        extension: undefined,
      },
    },
  ],
  ['a page asked for another language', { avoidAudio: 'de' }],
])('%s gets the order it had (#3315)', async (_, more) => {
  const { play } = await knowsTheLast(useFixture())
  const answer = await play(more)
  expect(answer.fileId).toBe(idOf('a'))
  expect(answer.selfSufficient).toBeUndefined()
  expect(answer.audio).not.toContain('de')
  // A resumed title goes back to its last file (#3317).
  const resumed = await play({ ...more, preferredFile: idOf('b') })
  expect(resumed.fileId).toBe(idOf('b'))
})
