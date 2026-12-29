import { join } from 'node:path'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { tempFolder } from '../../../packages/engine/test/temp-folder.ts'
import { closeCheckEntries } from '../../server/check-entries'
import { closeFileTracks } from '../../server/file-tracks'
import { forgetKeyFailures } from '../../server/key-rests'
import { forgetLooks } from '../../server/look-ahead'
import { playbackFile } from '../../server/playback-file'
import { forgetAddonAnswers } from '../../server/sources'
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
import { fakeTorBox, type TorBoxFile } from '../../test/torbox'
import { tvPairing, tvRequest } from './households'

// The look the app asks for when a title's page opens (#5015), seen from the
// app and from the debrid's account.

const film = { household: tvCasa, film: 'tt9000102', attendees: ['bruno'] }
const german = { audio: 'de', requestedAudio: 'de' }
const stepped = { ...german, step: true, failedFiles: [] as string[] }
const idOf = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })
const linkOf = (letter: string) => `https://cdn.example/${letter}1.mkv`
/** A file whose listing says German. */
const says = (language: string, more: Listed = {}): Listed => ({
  name: 'Filme 1080p German',
  language,
  ...more,
})

let logged: string[]
let made = 0
beforeEach(() => {
  made++
  logged = []
  forgetKeyFailures()
  forgetLooks()
  const folder = tempFolder('look-ahead')
  vi.stubEnv('FILMES_FILE_TRACKS', join(folder, 'file-tracks.sqlite'))
  vi.stubEnv('FILMES_CHECK_ENTRIES', join(folder, 'check-entries.sqlite'))
  for (const level of ['log', 'info', 'warn', 'error'] as const)
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => {
      logged.push(line.map(String).join(' '))
    })
  onTestFinished(() => {
    vi.restoreAllMocks()
    closeFileTracks()
    closeCheckEntries()
    vi.unstubAllEnvs()
    if (logged.some((line) => /fake-|Filme|cdn\.example|bruno/.test(line)))
      throw new Error('a key, a title, a link or a name in the log')
  })
})

type Answer = { status: number; url?: string; fileId?: string }

/** Bruno's Casa with Real-Debrid, and TorBox after it when `cached` files are
 * given. */
async function casa(
  fixture: Fixture,
  files: [string, Listed][],
  cached?: [string, TorBoxFile][],
) {
  const { api, engine, deviceToken } = await pairedDevice(fixture)
  await saveDebrid(engine, 'real-debrid', `fake-ahead-${made}`)
  if (cached) await saveDebrid(engine, 'torbox', `fake-ahead-box-${made}`)
  const box = fakeTorBox(cached ?? [])
  const toTorBox = fetch
  const rd = realDebrid(files)
  const toRealDebrid = fetch
  vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) =>
    (new URL(input).host.includes('torbox') ? toTorBox : toRealDebrid)(
      input,
      init,
    ),
  )
  const asked: Promise<unknown>[] = []
  const read = async (answer: Response): Promise<Answer> => ({
    status: answer.status,
    ...((await answer.json()) as object),
  })
  /** What the app asks as the page opens; `page` closes it. */
  const look = (more: object = {}, page?: AbortController) => {
    const answer = tvRequest(
      new Request(`${tvOrigin}/api/tv/conferir`, {
        method: 'POST',
        headers: { authorization: `Bearer ${deviceToken}` },
        body: JSON.stringify({ ...film, ...german, ...more }),
        signal: page?.signal,
      }),
      'conferir',
      engine,
      tvPairing(),
      tvOrigin,
      null,
    ).then(read)
    asked.push(answer)
    return answer
  }
  const play = async (more: object = {}) =>
    read(await api('resolver', deviceToken, { ...film, ...stepped, ...more }))
  /** The site's page of the same title. */
  const site = async (more: object = {}) =>
    read(
      await tvRequest(
        new Request(`${tvOrigin}/api/tv/resolver`, {
          method: 'POST',
          headers: { origin: tvOrigin },
          body: JSON.stringify({ ...film, ...stepped, browser: true, ...more }),
        }),
        'resolver',
        engine,
        tvPairing(),
        tvOrigin,
        tvOwner,
      ),
    )
  /** The account is as `torrents` say, and no download is left. */
  const accountIs = (...torrents: string[]) =>
    vi.waitFor(() =>
      expect([[...rd.torrents.keys()], [...rd.downloads]]).toEqual([
        torrents,
        [],
      ]),
    )
  onTestFinished(async () => {
    rd.releaseAll()
    await Promise.allSettled(asked)
    await rd.readsOver()
  })
  return { rd, box, look, play, site, accountIs }
}
const added = ({ log }: { log: string[] }) =>
  log.filter((path) => path === 'torrents/addMagnet').length

test('after the look, the first play is given a file that has the language and opens, in one request', async () => {
  const { rd, look, play, accountIs } = await casa(useFixture(), [
    ['a', says('eng')],
    ['b', says('ger', { refused: true })],
    ['c', says('eng')],
    ['d', says('ger')],
  ])
  const answer = await look()
  // It says which file, and gives the device nothing to ask bytes of.
  expect(answer).toEqual({ status: 200, fileId: idOf('d') })
  await accountIs()
  const before = added(rd)
  expect(await play()).toMatchObject({ status: 200, url: linkOf('d') })
  expect(added(rd)).toBe(before + 1)
})

test('it ends at the best file that serves, and waits for a better one it is still looking at', async () => {
  const { rd, look, accountIs } = await casa(useFixture(), [
    ['a', says('ger')],
    ['b', says('ger')],
    ['c', says('eng')],
  ])
  // The best one takes longer to be added than the others to be read.
  const first = rd.gate()
  let adds = 0
  rd.hooks.set('torrents/addMagnet', async () => {
    if (++adds === 1) await first.promise
  })
  const looking = look()
  await rd.when(() => rd.reads.includes('b') && rd.reads.includes('c'))
  first.release()
  expect(await looking).toEqual({ status: 200, fileId: idOf('a') })
  await accountIs()
  // The page opened again asks the debrid for no file.
  const before = added(rd)
  expect(await look()).toEqual({ status: 200, fileId: idOf('a') })
  expect(added(rd)).toBe(before)
})

test('four files are looked at side by side, and five in all', async () => {
  const letters = ['a', 'b', 'c', 'd', 'e', 'f', '1']
  const { rd, look, accountIs } = await casa(
    useFixture(),
    letters.map((l) => [l, says('eng')]),
  )
  const read = rd.hold('read')
  const looking = look()
  await rd.when(() => rd.reads.length === 4)
  expect(added(rd)).toBe(4)
  read()
  expect(await looking).toEqual({ status: 200 })
  await accountIs()
  expect([...rd.reads].sort()).toEqual(['a', 'b', 'c', 'd', 'e'])
  // Nine for each file, and the lists.
  expect(rd.log.length).toBeLessThanOrEqual(50)
})

test('with two keys, the four and the five are of the whole look', async () => {
  const letters = ['a', 'b', 'c', 'd', 'e', 'f']
  const files = letters.map((l): [string, Listed] => [l, says('eng')])
  const { rd, box, look, accountIs } = await casa(
    useFixture(),
    files,
    letters.slice(0, 3).map((l) => [l, { cached: true }]),
  )
  const read = rd.hold('read')
  const looking = look()
  await rd.when(() => rd.reads.length === 4)
  const boxAdds = () =>
    box.log.filter((path) => path === 'torrents/createtorrent').length
  expect(added(rd) + boxAdds()).toBe(4)
  read()
  expect(await looking).toEqual({ status: 200 })
  await accountIs()
  await vi.waitFor(() => expect(box.torrents.size).toBe(0))
  expect(added(rd) + boxAdds()).toBe(5)
  // Both keys were used, and the requests are shared between them.
  expect(boxAdds()).toBeGreaterThan(0)
  expect(added(rd)).toBeGreaterThan(0)
  expect(rd.log.length + box.log.length).toBeLessThanOrEqual(50)
})

test('after 20 seconds the look ends, and what it added goes', async () => {
  const end = new AbortController()
  const timeout = AbortSignal.timeout.bind(AbortSignal)
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) =>
    ms === 20_000 ? end.signal : timeout(ms),
  )
  const { rd, look, accountIs } = await casa(useFixture(), [['a', says('ger')]])
  const read = rd.hold('read')
  const looking = look()
  await rd.when(() => rd.reads.length === 1)
  end.abort(new DOMException('', 'TimeoutError'))
  expect(await looking).toEqual({ status: 200 })
  read()
  await accountIs()
})

test('leaving the page stops the look, and the account is as it was', async () => {
  const letters = ['a', 'b', 'c', 'd', 'e', 'f']
  const { rd, look, accountIs } = await casa(
    useFixture(),
    letters.map((l) => [l, says('eng')]),
  )
  rd.torrents.set('HERS', {
    hash: hashOf('9'),
    status: 'downloaded',
    selected: [1],
  })
  const read = rd.hold('read')
  const page = new AbortController()
  const looking = look({}, page)
  await rd.when(() => rd.reads.length === 4)
  page.abort()
  await looking
  read()
  await accountIs('HERS')
  expect(added(rd)).toBe(4)
})

test('a tap on Assistir goes first: the look asks nothing until the play has its file', async () => {
  const letters = ['a', 'b', 'c', 'd', 'e']
  const { rd, look, play } = await casa(
    useFixture(),
    letters.map((l) => [l, says('eng')]),
  )
  const read = rd.hold('read')
  const looking = look()
  await rd.when(() => rd.reads.length === 4)
  const open = rd.hold('unrestrict/link')
  const playing = play()
  await rd.when(
    () => rd.log.filter((path) => path === 'unrestrict/link').length === 5,
  )
  const before = [...rd.log]
  read()
  await rd.readsOver()
  expect(rd.log).toEqual(before)
  open()
  expect((await playing).status).toBe(200)
  await looking
})

test('an entry the account had is only read, and stays, also one that came since the list was read', async () => {
  const { rd, look, accountIs } = await casa(useFixture(), [
    ['a', says('eng')],
    ['b', says('ger')],
  ])
  // Real-Debrid answers the add of a torrent it has with the entry it has.
  rd.reuses = true
  rd.torrents.set('HERS', {
    hash: hashOf('a'),
    status: 'waiting_files_selection',
    selected: [],
  })
  let lists = 0
  rd.hooks.set('torrents', () => {
    // The first says what the account holds ready. She adds the other one right
    // after the second, which the look goes by.
    if (++lists !== 2) return undefined
    rd.torrents.set('LATER', {
      hash: hashOf('b'),
      status: 'waiting_files_selection',
      selected: [],
    })
    const hers = { id: 'HERS', hash: hashOf('a') }
    return Response.json([{ ...hers, status: 'waiting_files_selection' }])
  })
  expect(await look()).toEqual({ status: 200 })
  await accountIs('HERS', 'LATER')
  for (const { selected } of rd.torrents.values()) expect(selected).toEqual([])
  expect(added(rd)).toBe(0)
})

test('what a crash left in the account goes with the next look, and only that', async () => {
  const { rd, look, accountIs } = await casa(useFixture(), [['a', says('ger')]])
  rd.torrents.set('HERS', {
    hash: hashOf('9'),
    status: 'downloaded',
    selected: [1],
  })
  rd.hooks.set('torrents/delete/T1', () => rejected(503, 25))
  await look()
  await vi.waitFor(() =>
    expect(logged.join()).toContain('track check: entry left'),
  )
  // The process is another one; the store is the same.
  closeCheckEntries()
  forgetLooks()
  rd.hooks.clear()
  closeFileTracks()
  vi.stubEnv('FILMES_FILE_TRACKS', ':memory:')
  await look()
  await accountIs('HERS')
})

test.each<[string, Listed]>([
  ['lack her language', says('eng')],
  ['are refused', says('eng', { refused: true })],
  ['are not ready', says('eng', { neverReady: true })],
])(
  'going from title to title, whose files %s, stays far from the 250 requests a minute',
  async (_, file) => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 10, 20, 12) })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const letters = ['a', 'b', 'c', 'd', 'e', 'f', '1', '2', '3', '4']
    const { rd, look, accountIs } = await casa(
      useFixture(),
      letters.map((l) => [l, file]),
    )
    // Each title has files of its own, which nobody read yet.
    let title = 0
    const debrid = fetch
    vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) =>
      new URL(input).host === 'torrentio.test'
        ? Promise.resolve(
            Response.json({
              streams: letters.map((letter) => ({
                name: 'Torrentio 1080p',
                title: 'Filme 1080p German',
                infoHash: letter + String(title).padStart(39, '0'),
                fileIdx: 0,
                behaviorHints: { filename: `${letter}1.mkv` },
              })),
            }),
          )
        : debrid(input, init),
    )
    const open = async () => {
      title++
      forgetAddonAnswers()
      await look()
      await accountIs()
    }
    for (let opened = 0; opened < 30; opened++) await open()
    expect(added(rd)).toBeGreaterThan(5)
    expect(rd.log.length).toBeLessThanOrEqual(110)
    // A minute later there is room again.
    const before = added(rd)
    vi.setSystemTime(Date.now() + 61_000)
    await open()
    expect(added(rd)).toBeGreaterThan(before)
  },
)

test('the site has the file the look found, also among those whose listing names no language', async () => {
  const { look, site, accountIs } = await casa(useFixture(), [
    ['a', { name: 'Filme 1080p', language: 'eng' }],
    ['b', { name: 'Filme 1080p', language: 'ger' }],
  ])
  expect(await look()).toEqual({ status: 200, fileId: idOf('b') })
  await accountIs()
  expect(await site()).toMatchObject({ status: 200, url: linkOf('b') })
})

test('a file she picked by hand the last time is what plays: nothing is looked at', async () => {
  const { rd, look } = await casa(useFixture(), [
    ['a', says('eng')],
    ['b', says('ger')],
  ])
  const last = { preferredFile: idOf('a'), pickedFile: true }
  expect(await look({ ...last, requestedAudio: undefined })).toEqual({
    status: 200,
  })
  expect(added(rd)).toBe(0)
})

test('only a device that may play the title has files looked at', async () => {
  const { rd, look } = await casa(useFixture(), [['a', says('ger')]])
  expect((await look({ attendees: ['nobody'] })).status).not.toBe(200)
  expect((await look({ film: 'tt9999999' })).status).toBe(400)
  expect(rd.log).toEqual([])
})

test('a file listed without a place is looked at too, and known by the next look, when its torrent has one video (#5229)', async () => {
  const unplaced = { unplaced: true, alone: true } as const
  const { rd, look, play, accountIs } = await casa(useFixture(), [
    ['a', says('eng', unplaced)],
    ['b', says('ger', unplaced)],
  ])
  expect(await look()).toEqual({ status: 200, fileId: idOf('b') })
  await accountIs()
  const before = added(rd)
  expect(await look()).toEqual({ status: 200, fileId: idOf('b') })
  expect(added(rd)).toBe(before)
  expect(await play()).toMatchObject({ status: 200, url: linkOf('b') })
})

test('packs listed without a place take their part of the five, and nothing is read of them (#5229)', async () => {
  const letters = ['a', 'b', 'c', 'd', 'e', 'f', '1']
  const { rd, look, accountIs } = await casa(
    useFixture(),
    letters.map((l) => [l, says('ger', { unplaced: true })]),
  )
  expect(await look()).toEqual({ status: 200 })
  await accountIs()
  expect(added(rd)).toBe(5)
  expect(rd.reads).toEqual([])
  expect(rd.log.length).toBeLessThanOrEqual(50)
})
