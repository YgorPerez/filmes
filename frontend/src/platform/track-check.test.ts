import { join } from 'node:path'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { childBirthYearSet } from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { tempFolder } from '../../../packages/engine/test/temp-folder.ts'
import { forgetKeptLists } from '../../server/kept-list'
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
import {
  hashOf,
  realDebrid,
  rejected,
  type Listed,
} from '../../test/real-debrid'
import { tvPairing, tvRequest } from './households'

beforeEach(forgetKeptLists)

// The Conferência do arquivo (#3316), seen from the website that asks and from
// the Real-Debrid account, which is played here by one that keeps its state.

const idOf = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })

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
/** Bruno's browser, on a Casa with that account. The test ends once nothing it
 * started goes on: a check left behind would ask the next test's Real-Debrid. */
async function website(fixture: Fixture, ...files: [string, Listed][]) {
  stores()
  const { post: send, engine } = personalPlayback(fixture)
  await saveDebrid(engine, 'real-debrid', `track-check-${++keys}`)
  const rd = realDebrid(files)
  const asked: Promise<Response>[] = []
  const post = (action: string, data: object) => {
    const answer = send(action, data)
    asked.push(answer)
    return answer
  }
  const check = (more: object = {}) =>
    post('conferir', { ...film, ...browser, ...more })
  /** Once the check that answered is over and has cleaned the account: the
   * title's next one waits for that. This one has no file to open. */
  const over = async () => {
    const { listed } = rd
    rd.listed = [['0', { name: 'Filme 1080p DDP5.1 H.264' }]]
    forgetAddonAnswers()
    const answer = await send('conferir', { ...film, ...browser })
    expect([answer.status, await answer.json()]).toEqual([200, {}])
    rd.listed = listed
    forgetAddonAnswers()
  }
  /** The account ends as `torrents` and `downloads`. */
  const accountIs = async (
    torrents: string[] = [],
    downloads: string[] = [],
  ) => {
    await over()
    expect([[...rd.torrents.keys()], [...rd.downloads]]).toEqual([
      torrents,
      downloads,
    ])
  }
  onTestFinished(async () => {
    rd.releaseAll()
    await Promise.allSettled(asked)
    await rd.readsOver()
    await over()
  })
  return { rd, check, post, engine, over, accountIs }
}

const found = async (answer: Response) => {
  expect(answer.status).toBe(200)
  return ((await answer.json()) as { fileId?: string }).fileId
}
const added = ({ log }: { log: string[] }) =>
  log.filter((path) => path.endsWith('addMagnet')).length

/** The clock of the check: its 20 seconds end when the test says. A later check
 * has its own. */
function checkClock() {
  const end = new AbortController()
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  const spy = vi
    .spyOn(AbortSignal, 'timeout')
    .mockImplementation((ms) =>
      ms === 20_000 && !end.signal.aborted ? end.signal : timeout(ms),
    )
  onTestFinished(() => spy.mockRestore())
  return () => end.abort(new DOMException('', 'TimeoutError'))
}

test('the check stops at the first file that plays by itself, and leaves the account as it was', async () => {
  const { rd, accountIs, check, engine } = await website(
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
  await accountIs(['OLD'], ['OLDDOWNLOAD'])
  // Best first, four at a time: the last one is not needed.
  expect(added(rd)).toBeLessThanOrEqual(5)
  expect(knownTracks([idOf('a')]).get(idOf('a'))?.audio[0]?.language).toBe('en')

  // Another Casa's account opens nothing: the store is everyone's.
  await saveDebrid(engine, 'real-debrid', `track-check-${++keys}`)
  const before = added(rd)
  expect(await found(await check())).toBe(fileId)
  expect(added(rd)).toBe(before)
})

test('no more than 5 files are looked at', async () => {
  const letters = ['a', 'b', 'c', 'd', 'e', 'f', '1', '2']
  const { rd, accountIs, check } = await website(
    useFixture(),
    ...letters.map((l): [string, Listed] => [l, { language: 'eng' }]),
  )
  expect(await found(await check())).toBeUndefined()
  await accountIs()
  expect([...rd.reads].sort()).toEqual(['a', 'b', 'c', 'd', 'e'])
  // The next one goes on with the others.
  expect(await found(await check())).toBeUndefined()
  expect(rd.reads.slice(5).sort()).toEqual(['1', '2', 'f'])
})

test('a refused file and one that is not ready take time, and not a place among the 5', async () => {
  const { rd, accountIs, check } = await website(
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
  await accountIs()
  expect(new Set(rd.reads)).toEqual(new Set(['c', 'd', 'e', 'f', '1']))
})

test('a refused link leaves the other copies of the release to be tried', async () => {
  const { rd, accountIs, check } = await website(
    useFixture(),
    ['a', { language: 'ger' }],
    ['b', { language: 'ger' }],
  )
  let refusals = 0
  rd.hooks.set('unrestrict/link', () =>
    ++refusals === 1 ? rejected(451, 35) : undefined,
  )
  expect(await found(await check())).toBeDefined()
  await accountIs()
})

test('a link refused in one check is not asked for again by the next (#4670)', async () => {
  const { rd, over, check } = await website(useFixture(), [
    'a',
    { language: 'ger' },
  ])
  rd.torrents.set('KEPTa', {
    hash: hashOf('a'),
    status: 'downloaded',
    selected: [1],
  })
  rd.hooks.set('unrestrict/link', () => rejected(451, 35))
  for (let i = 0; i < 2; i++) {
    expect(await found(await check())).toBeUndefined()
    await over()
  }
  expect(rd.log.filter((path) => path === 'unrestrict/link')).toHaveLength(1)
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
  const { rd, accountIs, check } = await website(useFixture(), [
    'a',
    { language: 'ger' },
  ])
  const timeIsUp = checkClock()
  // Real-Debrid adds the entry and takes its time to answer.
  const slow = rd.gate()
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
  await rd.when(() => rd.log.includes('torrents/addMagnet'))
  timeIsUp()
  expect(await found(await checking)).toBeUndefined()
  expect(rd.torrents.has('SLOW')).toBe(true)
  slow.release()
  await accountIs()
})

test('an outage halfway ends the check, and is cleaned too', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => warn.mockRestore())
  const { rd, accountIs, check } = await website(
    useFixture(),
    ['a', { language: 'ger' }],
    ...['b', 'c', 'd', 'e', 'f'].map((l): [string, Listed] => [l, {}]),
  )
  rd.hooks.set('unrestrict/link', () => rejected(503, 25))
  const answer = await check()
  expect(answer.status).toBe(502)
  expect(await answer.json()).toEqual({ error: 'provider_unavailable' })
  await accountIs()
  expect(added(rd)).toBeLessThanOrEqual(4)
})

test('what a crash left is removed on the next check, and only that', async () => {
  const warned = Promise.withResolvers<void>()
  const warn = vi
    .spyOn(console, 'warn')
    .mockImplementation(() => warned.resolve())
  onTestFinished(() => warn.mockRestore())
  const { rd, accountIs, check } = await website(useFixture(), [
    'a',
    { language: 'eng' },
  ])
  rd.torrents.set('OLD', {
    hash: hashOf('9'),
    status: 'downloaded',
    selected: [1],
  })
  rd.hooks.set('torrents/delete/T1', () => rejected(503, 25))
  await check()
  await warned.promise
  expect([...rd.torrents.keys()]).toEqual(['OLD', 'T1'])
  // The process is another one; the store is the same.
  closeCheckEntries()
  rd.hooks.clear()
  await check()
  await accountIs(['OLD'])
})

test('an entry that existed is only read, and never selects another file', async () => {
  const { rd, over, accountIs, check } = await website(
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
  await over()
  expect(await found(await check())).toBe(idOf('a'))
  await accountIs(['HERS', 'WAITING'])
  expect(added(rd)).toBe(0)
})

test('an entry added elsewhere since the list was read is not taken for ours', async () => {
  const { rd, accountIs, check } = await website(useFixture(), [
    'a',
    { language: 'ger' },
  ])
  rd.reuses = true
  rd.hooks.set('torrents/addMagnet', () => {
    rd.torrents.set('HERS', {
      hash: hashOf('a'),
      status: 'downloaded',
      selected: [2],
    })
  })
  expect(await found(await check())).toBeUndefined()
  await accountIs(['HERS'])
  expect(rd.torrents.get('HERS')?.selected).toEqual([2])
})

test.each([
  ['its state does not come', () => rejected(503, 25)],
  ['the time ends meanwhile', undefined],
])('and stays when %s', async (_, state) => {
  const { rd, accountIs, check } = await website(useFixture(), [
    'a',
    { language: 'ger' },
  ])
  rd.reuses = true
  rd.hooks.set('torrents/addMagnet', () => {
    rd.torrents.set('HERS', {
      hash: hashOf('a'),
      status: 'downloaded',
      selected: [2],
    })
  })
  const end = checkClock()
  rd.hooks.set('torrents/info/HERS', () => {
    if (state) return state()
    end()
  })
  await check()
  await accountIs(['HERS'])
  expect(rd.torrents.get('HERS')?.selected).toEqual([2])
})

test('an entry a play came to use during the check stays', async () => {
  const { rd, over, check, post } = await website(useFixture(), [
    'a',
    { language: 'ger' },
  ])
  // Real-Debrid answers the play with the entry the check added.
  rd.reuses = true
  const read = rd.hold('read')
  const checking = check()
  await rd.when(() => rd.reads.length === 1)
  const [entry] = rd.torrents.keys()
  const play = await post('resolver', film)
  expect(play.status).toBe(200)
  read()
  expect(await found(await checking)).toBe(idOf('a'))
  // Only the download the check asked for goes; the play's stays.
  await over()
  expect(rd.downloads.size).toBe(1)
  expect([...rd.torrents.keys()]).toEqual([entry])
})

test('a play that gets an entry being deleted waits and adds its own', async () => {
  const { rd, check, post } = await website(useFixture(), [
    'a',
    { language: 'ger' },
  ])
  rd.reuses = true
  const remove = rd.hold('torrents/delete/T1')
  expect(await found(await check())).toBe(idOf('a'))
  await rd.when(() => rd.log.includes('torrents/delete/T1'))
  const playing = post('resolver', film)
  await rd.when(() => added(rd) === 2)
  remove()
  expect((await playing).status).toBe(200)
  expect(rd.torrents.has('T1')).toBe(false)
  expect(rd.torrents.size).toBe(1)
})

test('a play gets the ids Real-Debrid gave the check, once those entries are gone', async () => {
  const { rd, accountIs, check, post } = await website(useFixture(), [
    'a',
    { language: 'ger' },
  ])
  rd.repeats = true
  expect(await found(await check())).toBe(idOf('a'))
  await accountIs()
  const before = added(rd)
  expect((await post('resolver', film)).status).toBe(200)
  // One entry, asked for once, and the Casa's from now on.
  expect(added(rd)).toBe(before + 1)
  await accountIs(['Ta'], ['DOWNLOADa1'])
})

test('a play waits for the id it got to be gone, and takes it when it comes again', async () => {
  const { rd, accountIs, check, post } = await website(useFixture(), [
    'a',
    { language: 'ger' },
  ])
  Object.assign(rd, { repeats: true, reuses: true })
  const remove = rd.hold('torrents/delete/Ta')
  expect(await found(await check())).toBe(idOf('a'))
  await rd.when(() => rd.log.includes('torrents/delete/Ta'))
  const playing = post('resolver', film)
  await rd.when(() => added(rd) === 2)
  remove()
  expect((await playing).status).toBe(200)
  expect(added(rd)).toBe(3)
  await accountIs(['Ta'], ['DOWNLOADa1'])
})

test('a check that gets those ids again removes them again', async () => {
  const { rd, accountIs, check } = await website(useFixture(), [
    'a',
    { language: 'ger' },
  ])
  rd.repeats = true
  // Its start cannot be read: nobody learns its tracks.
  rd.hooks.set('read', () => rejected(503, 25))
  for (const times of [1, 2]) {
    expect(await found(await check())).toBeUndefined()
    await accountIs()
    expect(added(rd)).toBe(times)
  }
  const removed = (kind: string) =>
    rd.log.filter((path) => path.startsWith(`${kind}/delete/`)).length
  expect([removed('torrents'), removed('downloads')]).toEqual([2, 2])
})

test('a second request joins the check, which ends only when nobody waits for it', async () => {
  const { rd, accountIs, check } = await website(useFixture(), [
    'a',
    { language: 'ger' },
  ])
  const read = rd.hold('read')
  const first = check()
  await rd.when(() => rd.reads.length === 1)
  // The second asks for another language, and is answered for it. It reads the
  // account's list, which says when it is here.
  forgetKeptLists()
  const second = check({ audio: 'en' })
  await rd.when(() => rd.log.filter((path) => path === 'torrents').length === 3)
  read()
  expect(await found(await first)).toBe(idOf('a'))
  expect(await found(await second)).toBeUndefined()
  expect(added(rd)).toBe(1)
  await accountIs()
})

test('a tab that closes ends the check, and the account is cleaned', async () => {
  const { rd, accountIs, engine } = await website(
    useFixture(),
    ['a', { language: 'eng' }],
    ...['b', 'c', 'd', 'e'].map((l): [string, Listed] => [
      l,
      { language: 'ger' },
    ]),
  )
  const read = rd.hold('read')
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
  await rd.when(() => rd.reads.length === 4)
  tab.abort()
  await checking
  read()
  await accountIs()
  expect(added(rd)).toBe(4)
})

test('while a play waits for Real-Debrid, the check that runs asks it for nothing more (#3318)', async () => {
  const { rd, accountIs, check, post } = await website(
    useFixture(),
    ['a', { language: 'eng' }],
    ['b', { language: 'eng' }],
    ['c', { language: 'eng' }],
    ['d', { language: 'eng' }],
    ['e', { language: 'ger' }],
  )
  const read = rd.hold('read')
  const checking = check()
  await rd.when(() => rd.reads.length === 4)
  // The tap: the play opens a file, and does not wait for the check.
  const open = rd.hold('unrestrict/link')
  const playing = post('resolver', { ...film, ...browser, step: true })
  await rd.when(
    () => rd.log.filter((path) => path === 'unrestrict/link').length === 5,
  )
  const before = [...rd.log]
  read()
  // Nothing asks Real-Debrid now, so no request tells when they are kept.
  await vi.waitFor(() =>
    expect(knownTracks(['a', 'b', 'c', 'd'].map(idOf)).size).toBe(4),
  )
  expect(rd.log).toEqual(before)
  rd.log.push('the play has its link')
  open()
  expect((await playing).status).toBe(200)
  // Then it goes on, and cleans up all but what the play took.
  expect(await found(await checking)).toBe(idOf('e'))
  expect(rd.log[before.length]).toBe('the play has its link')
  await accountIs([expect.any(String)], [expect.any(String)])
})

test('a play whose list still shows an entry that was deleted adds its own', async () => {
  const { rd, over, check, post } = await website(
    useFixture(),
    ['b', { refused: true }],
    ['a', { language: 'ger' }],
  )
  const remove = rd.hold('torrents/delete/T1')
  expect(await found(await check())).toBe(idOf('a'))
  await rd.when(() => rd.log.includes('torrents/delete/T1'))
  const play = await post('resolver', {
    ...film,
    step: true,
    failedFiles: [idOf('b')],
  })
  expect(play.status).toBe(200)
  remove()
  await over()
  expect(rd.torrents.size).toBe(1)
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
  const { accountIs, engine } = await website(useFixture(), [
    'a',
    { language: 'ger' },
  ])
  const { casa, playing } = await casaBrowser(engine)
  const request = { ...playing, ...browser }
  const answer = await casa('conferir', request)
  expect(await found(answer)).toBe(idOf('a'))
  await accountIs()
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
  sourceDetails?: {
    fileId: string
    audio?: string[]
    selfSufficient?: boolean
  }[]
}
/** Bruno's browser on a Casa whose last file, and no other, is known to play
 * by itself in German (#3315). */
async function knowsTheLast(fixture: Fixture, others: Listed = {}) {
  const site = await website(
    fixture,
    ['a', { language: 'eng', ...others }],
    ['b', { language: 'eng', ...others }],
    ['c', { language: 'ger' }],
  )
  expect(await found(await site.check())).toBe(idOf('c'))
  await site.accountIs()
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
    selfSufficient: true,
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
  const { play } = await knowsTheLast(useFixture(), { second: 'ger' })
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
  await site.accountIs()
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
])('%s gets the order it had (#3315)', async (_, more) => {
  // Every file has her language, and two of them not on the first track.
  const { play } = await knowsTheLast(useFixture(), { second: 'ger' })
  const answer = await play(more)
  expect(answer.fileId).toBe(idOf('a'))
  expect(answer.selfSufficient).toBeUndefined()
  expect(answer.audio).toEqual(['en', 'de'])
  expect(answer.sourceDetails?.some((d) => d.selfSufficient)).toBe(false)
  // A resumed title goes back to its last file (#3317).
  const resumed = await play({ ...more, preferredFile: idOf('b') })
  expect(resumed.fileId).toBe(idOf('b'))
})

test('a page asked for another language gets the files found not to have the one she gave up, and none for playing by itself (#3315)', async () => {
  const { play } = await knowsTheLast(useFixture())
  const answer = await play({ avoidAudio: 'de' })
  expect(answer).toMatchObject({ fileId: idOf('a'), audio: ['en'] })
  expect(answer.sourceDetails?.some((d) => d.selfSufficient)).toBe(false)
  const last = { avoidAudio: 'de', preferredFile: idOf('b') }
  expect((await play(last)).fileId).toBe(idOf('b'))
})

test('what the check learned of the tracks orders the files for the app too (#3778)', async () => {
  const { play } = await knowsTheLast(useFixture())
  const answer = await play({ browser: undefined, capabilities: undefined })
  expect(answer).toMatchObject({ fileId: idOf('c'), audio: ['de'] })
  expect(answer.sourceDetails?.map(({ audio }) => audio)).toEqual([
    ['de'],
    ['en'],
    ['en'],
  ])
})

test('the check looks first at the files that name her language, and then at better ones that name none (#3778)', async () => {
  const unstated = ['a', 'b', 'c', 'd', 'e'].map((l): [string, Listed] => [
    l,
    { language: 'eng', name: 'Filme 2160p', quality: '2160p' },
  ])
  const site = await website(useFixture(), ...unstated, [
    'f',
    { language: 'ger', name: 'Filme German' },
  ])
  // The debrid converts what this browser does not open.
  const capabilities = { ...browser.capabilities, convertLinks: true }
  expect(await found(await site.check({ capabilities }))).toBe(idOf('f'))
  await site.accountIs()
})

test('a last file whose tracks lack her language does not come first, whatever its title says (#3778)', async () => {
  const { play } = await knowsTheLast(useFixture(), { name: 'Filme German' })
  const app = { browser: undefined, capabilities: undefined }
  const last = { ...app, preferredFile: idOf('b') }
  expect((await play(last)).fileId).toBe(idOf('c'))
  // Once she picked it by hand it does.
  expect((await play({ ...last, pickedFile: true })).fileId).toBe(idOf('b'))
})

test('with "Só estes" it looks for the original that most files have, as the play does (#5244)', async () => {
  const portuguese = { name: 'Filme 1080p Portuguese', language: 'por' }
  const { check } = await website(
    useFixture(),
    ['a', { name: 'Filme 1080p English', language: 'eng' }],
    ['b', portuguese],
    ['c', portuguese],
  )
  // Made in English and Portuguese.
  const original = { film: 'tt9055801', audio: 'original' }
  const fileId = await found(
    await check({ ...original, acceptedAudio: ['original'] }),
  )
  expect([idOf('b'), idOf('c')]).toContain(fileId)
})
