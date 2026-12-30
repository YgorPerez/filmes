import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  countPlatformOpen,
  createHousehold,
  removeHouseholdDebrid,
  setHouseholdPlatformKey,
  setHouseholdPlayback,
  setPlatformKey,
} from '@filmes/engine'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { asAdmin } from '../../../packages/engine/test/data/accounts.ts'
import { forgetKeptLists } from '../../server/kept-list'
import { closeCheckEntries } from '../../server/check-entries'
import { closeFileTracks } from '../../server/file-tracks'
import { forgetKeyFailures } from '../../server/key-rests'
import { playbackFile } from '../../server/playback-file'
import {
  casaBrowser,
  debridPlaysBetter,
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
import * as engines from './engine'
import { appFilmPage } from './film-page'
import { tvPairing, tvRequest } from './households'
import { playbackHouseholdsPage } from './operations'

// A Casa without a key that plays through the Chave do Finder (#3450, ADR
// 0020), with a Real-Debrid that keeps the account's state.

const KEY = 'fake-platform-key'
const OWN = 'fake-own-key'
const film = { household: tvCasa, film: 'tt9000102', attendees: ['bruno'] }
const website = { browser: true, independent: true }
/** What the players send: one file at a time. */
const stepped = {
  pressed: true,
  waits: true,
  step: true,
  failedFiles: [] as string[],
}
const idOf = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })

type Answer = {
  url?: string
  debridRef?: string
  download?: string
  torrent?: { infoHash: string }
  advance?: { fileId: string; reason: string }
}

/** Every line the server wrote. */
let logged: string[]
beforeEach(() => {
  forgetKeptLists()
  logged = []
  for (const level of ['log', 'info', 'warn', 'error'] as const)
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => {
      logged.push(line.map(String).join(' '))
    })
  onTestFinished(() => {
    vi.restoreAllMocks()
    closeCheckEntries()
    closeFileTracks()
    if (logged.some((line) => line.includes('fake-')))
      throw new Error('a key in the log')
  })
})

/** Bruno's Casa, which an admin may let use the Chave do Finder. */
async function casa(fixture: Fixture, ...files: [string, Listed][]) {
  const as = await asAdmin(fixture)
  const { api, engine, deviceToken } = await pairedDevice(fixture)
  const admin = async (action: Parameters<typeof engine.run>[0]) => {
    const { exitCode } = await engine.run(action, as)
    if (exitCode !== 0) throw new Error('refused')
  }
  const authorize = (enabled = true) =>
    admin(setHouseholdPlatformKey({ household: tvCasa, enabled }))
  const letPlay = (enabled: boolean, household = tvCasa) =>
    admin(setHouseholdPlayback({ household, enabled }))
  await admin(setPlatformKey({ service: 'real-debrid', key: KEY }))
  await authorize()
  /** No answer has a key, in its body or its headers. */
  const read = async (answer: Response) => {
    const body = await answer.text()
    expect(body + JSON.stringify([...answer.headers])).not.toMatch(/fake-/)
    return {
      status: answer.status,
      ...(body ? (JSON.parse(body) as Answer) : {}),
    }
  }
  /** The phone or the TV. */
  const device = async (body: object, action = 'resolver') =>
    read(await api(action, deviceToken, { ...film, ...body }))
  /** Bruno's browser. */
  const site = async (body: object, action = 'resolver', tab?: AbortSignal) =>
    read(
      await tvRequest(
        new Request(`${tvOrigin}/api/tv/${action}`, {
          method: 'POST',
          headers: { origin: tvOrigin },
          body: JSON.stringify({ ...film, ...website, ...body }),
          signal: tab,
        }),
        action,
        engine,
        tvPairing(),
        tvOrigin,
        tvOwner,
      ),
    )
  /** What Operações shows of the Casa's opens, by day. */
  const opens = async () => {
    const households = await playbackHouseholdsPage({
      run: (action) => engine.run(action, as),
    })
    return households!.find((c) => c.household === tvCasa)!.platformOpens
  }
  const rd = realDebrid(files)
  /** The hashes the account has, by letter. */
  const kept = () => [...rd.torrents.values()].map(({ hash }) => hash[0])
  return {
    rd,
    engine,
    admin,
    authorize,
    letPlay,
    read,
    device,
    site,
    kept,
    opens,
  }
}

test('an authorized Casa without a key plays on the website, the phone and the TV; one that is not plays as before', async () => {
  const { rd, engine, authorize, read, device, site } = await casa(
    useFixture(),
    ['a', {}],
  )
  const played = { status: 200, url: 'https://cdn.example/a1.mkv' }
  expect(await site(stepped)).toMatchObject(played)
  expect(await device(stepped)).toMatchObject(played)
  const shared = await casaBrowser(engine)
  expect(
    await read(
      await shared.casa('resolver', { ...shared.playing, ...stepped }),
    ),
  ).toMatchObject(played)
  expect([...rd.keys]).toEqual([KEY])

  await authorize(false)
  rd.log.length = 0
  expect(await site(stepped)).toMatchObject({
    status: 422,
    error: 'torrent_only',
  })
  expect(await device({ ...stepped, torrents: true })).toMatchObject({
    status: 200,
    torrent: { infoHash: hashOf('a') },
  })
  expect(rd.log).toEqual([])
})

const deleted = ({ log }: { log: string[] }) =>
  log.filter((path) => path.startsWith('torrents/delete/')).length

test('a Casa with a key that plays never uses the Chave do Finder', async () => {
  const { rd, engine, device, site } = await casa(useFixture(), [
    'a',
    { neverReady: true },
  ])
  await saveDebrid(engine, 'real-debrid', OWN)
  // Its own account fetches the file, as before.
  expect(await site({})).toMatchObject({ status: 409, error: 'preparing' })
  expect(await device(stepped)).toMatchObject({
    advance: { fileId: idOf('a'), reason: 'preparing' },
  })
  expect(deleted(rd)).toBe(0)
  expect([...rd.keys]).toEqual([OWN])
})

async function episodeInventory(fixture: Fixture, quality = '1080p') {
  const filename = 'Series.S02E01.mkv'
  const file = {
    filename,
    filenames: [filename],
    name: 'Japanese',
    language: 'jpn',
  }
  const { device, rd, engine, authorize } = await casa(
    fixture,
    ['a', file],
    ['b', { ...file, quality }],
  )
  for (const letter of ['a', 'b'])
    rd.torrents.set(letter.toUpperCase(), {
      hash: hashOf(letter),
      status: 'downloaded',
      selected: [1],
    })
  const play = (options: object = {}) =>
    device({
      ...stepped,
      film: 'tt9050703',
      season: 2,
      episode: 1,
      requestedAudio: 'ja',
      acceptedAudio: ['original'],
      ...options,
    })
  return { play, rd, engine, authorize }
}

test('episode inventory forgets only a vanished entry and opens the other without adding', async () => {
  const { play, rd } = await episodeInventory(useFixture())
  rd.hooks.set('torrents/info/A', () => rejected(404, 7))
  for (let turn = 0; turn < 2; turn++)
    expect(await play()).toMatchObject({
      status: 200,
      url: 'https://cdn.example/b1.mkv',
    })
  expect(rd.log.filter((path) => path === 'torrents/info/A')).toHaveLength(1)
  expect(rd.log.filter((path) => path === 'torrents')).toHaveLength(1)
  expect(rd.log).not.toContain('torrents/addMagnet')
})

test.each([
  ['link 404', 'unrestrict/link', () => rejected(404, 7)],
  ['media 404', 'read', () => new Response(null, { status: 404 })],
  ['empty media', 'read', () => new Response(null)],
  ['media denial', 'read', () => new Response(null, { status: 403 })],
  [
    'media timeout',
    'read',
    () => {
      throw new DOMException('timeout', 'TimeoutError')
    },
  ],
] as const)(
  'episode inventory recovers once after %s',
  async (_, path, fail) => {
    const { play, rd } = await episodeInventory(useFixture())
    rd.hooks.set('streaming/mediaInfos/DOWNLOAD1', () =>
      Response.json({
        details: { audio: { jpn1: { lang_iso: 'jpn', codec: 'aac' } } },
      }),
    )
    rd.hooks.set(path, () => {
      rd.hooks.delete(path)
      return fail()
    })
    expect(await play()).toMatchObject({
      status: 200,
      url: 'https://cdn.example/b1.mkv',
    })
    expect(rd.reads).toEqual(path === 'read' ? ['a', 'b'] : ['b'])
    expect(rd.log).not.toContain('torrents/addMagnet')
    expect(rd.log.filter((path) => path === 'unrestrict/link')).toHaveLength(2)
  },
)

test('episode inventory checks a fresh link even when the original tracks are known', async () => {
  const { play, rd } = await episodeInventory(useFixture())
  expect(await play()).toMatchObject({ url: 'https://cdn.example/a1.mkv' })
  rd.hooks.set('read', () => {
    rd.hooks.delete('read')
    return new Response(null, { status: 404 })
  })
  expect(await play()).toMatchObject({ url: 'https://cdn.example/b1.mkv' })
  expect(rd.reads).toEqual(['a', 'a', 'b'])
})

test('episode inventory leaves a pinned file in place when its link expires', async () => {
  const { play, rd } = await episodeInventory(useFixture())
  rd.hooks.set('unrestrict/link', () => rejected(404, 7))
  const answer = await play({ pickedFile: true, preferredFile: idOf('a') })
  expect(answer.url).toBeUndefined()
  expect(rd.log.filter((path) => path === 'unrestrict/link')).toHaveLength(1)
  expect(rd.log).not.toContain('torrents/info/B')
  rd.hooks.delete('unrestrict/link')
  expect(await play()).toMatchObject({ url: 'https://cdn.example/a1.mkv' })
})

const videoOnly = {
  requestedAudio: undefined,
  acceptedAudio: undefined,
  anyAudio: true,
  capabilities: { video: ['H.264'], audio: [], skipUnplayable: true },
}

test('a video check rejects an expired pinned episode without switching files', async () => {
  const { play, rd } = await episodeInventory(useFixture())
  rd.hooks.set('read', () => new Response(null, { status: 404 }))
  const answer = await play({
    ...videoOnly,
    pickedFile: true,
    preferredFile: idOf('a'),
  })
  expect(rd.reads).toEqual(['a'])
  expect(answer.url).toBeUndefined()
  expect(rd.log).not.toContain('torrents/info/B')
})

test('a video check skips a denied link and accepts readable media without track metadata', async () => {
  const { play, rd } = await episodeInventory(useFixture())
  rd.hooks.set('read', () =>
    rd.reads.length === 1
      ? new Response(null, { status: 403 })
      : new Response('unknown container'),
  )
  expect(await play(videoOnly)).toMatchObject({
    status: 200,
    url: 'https://cdn.example/b1.mkv',
  })
  expect(rd.reads).toEqual(['a', 'b'])
  expect(rd.log).not.toContain('torrents/addMagnet')
})

test('a video read timeout cannot override a manually selected episode quality', async () => {
  const { play, rd } = await episodeInventory(useFixture(), '720p')
  rd.hooks.set('read', () => {
    throw new DOMException('timeout', 'TimeoutError')
  })
  const answer = await play({
    ...videoOnly,
    exactQuality: 1080,
    pickedQuality: true,
  })
  expect(rd.reads).toEqual(['a'])
  expect(answer.url).toBeUndefined()
  expect(rd.log).not.toContain('torrents/info/B')
})

test('episode inventory keeps the manually selected resolution', async () => {
  const { play, rd } = await episodeInventory(useFixture(), '720p')
  rd.hooks.set('torrents/info/A', () => rejected(404, 7))
  const answer = await play({
    exactQuality: 1080,
    anyAudio: true,
    pickedQuality: true,
  })
  expect(answer.url).toBeUndefined()
  expect(rd.log).toContain('torrents/info/A')
  expect(rd.log).not.toContain('torrents/info/B')
})

test.each([false, true])(
  'episode inventory stops at an account denial (own key %s)',
  async (own) => {
    onTestFinished(forgetKeyFailures)
    const { play, rd, engine, authorize } = await episodeInventory(useFixture())
    if (own) {
      await authorize(false)
      await saveDebrid(engine, 'real-debrid', OWN)
    }
    rd.hooks.set('torrents/info/A', () => rejected(403, 8))
    expect((await play()).url).toBeUndefined()
    expect(rd.log).toContain('torrents/info/A')
    expect(rd.log).not.toContain('torrents/info/B')
    expect(rd.log).not.toContain('torrents/addMagnet')
  },
)

test('a platform account without cache checks never selects an unverified episode for download', async () => {
  const { device, rd } = await casa(useFixture(), ['a', { neverReady: true }])
  const result = await device({
    ...stepped,
    film: 'tt9050703',
    season: 2,
    episode: 1,
  })
  expect(result.url).toBeUndefined()
  expect(rd.log).toContain('torrents')
  expect(rd.log.some((path) => path.startsWith('torrents/selectFiles'))).toBe(
    false,
  )
})

test('a file the service does not have ready is taken out of the account, and the next one plays', async () => {
  const { device, kept } = await casa(
    useFixture(),
    ['a', { neverReady: true }],
    ['b', {}],
  )
  expect(await device(stepped)).toMatchObject({
    status: 202,
    advance: { fileId: idOf('a'), reason: 'no_source' },
  })
  expect(kept()).toEqual([])
  expect(await device({ ...stepped, failedFiles: [idOf('a')] })).toMatchObject({
    status: 200,
    url: 'https://cdn.example/b1.mkv',
  })
  expect(kept()).toEqual(['b'])
})

test('a Download goes past every file that is not ready', async () => {
  const waiting = { neverReady: true }
  const { device, kept } = await casa(
    useFixture(),
    ['a', waiting],
    ['b', waiting],
    ['c', waiting],
    ['d', {}],
  )
  // As the phone asks for it: no step, no list of failures.
  expect(await device({})).toMatchObject({
    status: 200,
    url: 'https://cdn.example/d1.mkv',
  })
  expect(kept()).toEqual(['d'])
})

/** The phone gets the file by its own peers, and asks the Casa's debrid too. */
const beside = {
  ...stepped,
  torrents: true,
  readyDebrid: true,
  manual: true,
  from: 0,
  expectedFile: idOf('a'),
}

test("a device that gets a file by its own peers also asks the Casa's debrid for it, which opens it at once or keeps nothing (#3245)", async () => {
  const { rd, engine, device, kept } = await casa(useFixture(), ['a', {}])
  await saveDebrid(engine, 'real-debrid', OWN)
  expect(await device({ ...stepped, torrents: true })).toMatchObject({
    torrent: { infoHash: hashOf('a') },
    readyDebrid: true,
  })
  expect(rd.log).not.toContain('torrents/addMagnet')
  const ready = await device(beside)
  expect(ready).toMatchObject({
    fileId: idOf('a'),
    url: 'https://cdn.example/a1.mkv',
  })
  expect(ready).not.toHaveProperty('torrent')
  expect(kept()).toEqual(['a'])
})

test("a file the Casa's debrid would have to fetch leaves the account, and neither the peers nor the Chave do Finder answer for it (#3245)", async () => {
  const { rd, engine, device, kept } = await casa(useFixture(), [
    'a',
    { neverReady: true },
  ])
  await saveDebrid(engine, 'real-debrid', OWN)
  const answer = await device(beside)
  expect(answer).toMatchObject({ status: 404, error: 'no_source' })
  expect(answer).not.toHaveProperty('torrent')
  await vi.waitFor(() => expect(kept()).toEqual([]))
  expect(rd.log).toContain('torrents/addMagnet')
  onTestFinished(forgetKeyFailures)
  rd.byKey.set(OWN, () => new Response(null, { status: 503 }))
  expect(await device(beside)).toMatchObject({ status: 502 })
  expect([...rd.keys]).toEqual([OWN])
})

test('a Casa on the Chave do Finder is not told to ask it beside the peers (#3245)', async () => {
  const { device } = await casa(useFixture(), ['a', {}])
  const answer = await device({ ...stepped, torrents: true })
  expect(answer).toMatchObject({ torrent: { infoHash: hashOf('a') } })
  expect(answer).not.toHaveProperty('readyDebrid')
})

test("the device's own peers play a file the service does not have ready", async () => {
  const { rd, device, kept } = await casa(useFixture(), [
    'a',
    { neverReady: true },
  ])
  expect(await device({ ...stepped, ...debridPlaysBetter() })).toMatchObject({
    status: 200,
    torrent: { infoHash: hashOf('a') },
  })
  expect(rd.log).toContain('torrents/addMagnet')
  expect(kept()).toEqual([])
})

test('a torrent this play did not add stays as it is', async () => {
  const { rd, device } = await casa(useFixture(), ['a', {}])
  // Real-Debrid answers the add with the entry another Casa fetches.
  rd.reuses = true
  const hers = { hash: hashOf('a'), status: 'downloading', selected: [2] }
  rd.torrents.set('HERS', { ...hers })
  expect(await device({})).toMatchObject({ status: 404, error: 'no_source' })
  expect([...rd.torrents]).toEqual([['HERS', hers]])
  expect(rd.log).not.toContain('torrents/selectFiles/HERS')
})

test('a torrent whose state nobody can tell stays, as another Casa may be playing it', async () => {
  const { rd, device } = await casa(useFixture(), ['a', {}])
  rd.hooks.set('torrents/info/T1', () => new Response(null, { status: 503 }))
  await device(stepped)
  expect([...rd.torrents.keys()]).toEqual(['T1'])
  expect(deleted(rd)).toBe(0)
  // Nothing in it was selected, so the account fetches nothing.
  expect(rd.torrents.get('T1')).toMatchObject({ selected: [] })
})

test('a state asked for too soon is asked for again, and the file plays', async () => {
  const { rd, device, kept } = await casa(useFixture(), ['a', {}])
  let asked = 0
  rd.hooks.set('torrents/info/T1', () =>
    asked++ ? undefined : rejected(429, 34),
  )
  expect(await device(stepped)).toMatchObject({
    url: 'https://cdn.example/a1.mkv',
  })
  expect(rd.waits).toEqual([1000])
  expect(kept()).toEqual(['a'])
})

test('two plays of one title at once both open it, and it stays in the account', async () => {
  const { rd, device, site, kept } = await casa(useFixture(), ['a', {}])
  rd.reuses = true
  const url = 'https://cdn.example/a1.mkv'
  const both = await Promise.all([device(stepped), site(stepped)])
  expect(both).toMatchObject([{ url }, { url }])
  expect(kept()).toEqual(['a'])
})

test('a play left halfway leaves nothing it added', async () => {
  const { rd, site, kept } = await casa(useFixture(), ['a', {}])
  const tab = new AbortController()
  rd.hooks.set('torrents/selectFiles/T1', () => tab.abort())
  await site(stepped, 'resolver', tab.signal)
  expect(kept()).toEqual([])
})

test('turning the authorization or Reprodução liberada off refuses the next request, in the middle of a play too', async () => {
  const { rd, authorize, letPlay, device } = await casa(useFixture(), ['a', {}])
  rd.hooks.set('unrestrict/link', () => authorize(false))
  expect(await device(stepped)).toEqual({ status: 403 })
  rd.hooks.clear()
  rd.log.length = 0
  expect(await device(stepped)).toMatchObject({ error: 'torrent_only' })
  await authorize()
  rd.hooks.set('unrestrict/link', () => letPlay(false))
  expect(await device(stepped)).toEqual({ status: 403, error: 'playback_off' })
  rd.hooks.clear()
  rd.log.length = 0
  expect(await device(stepped)).toEqual({ status: 403, error: 'playback_off' })
  expect(rd.log).toEqual([])
})

const media = {
  modelUrl:
    'https://1.stream.real-debrid.com/t/X/{audio}/{subtitles}/{audioCodec}/{quality}.{format}',
  duration: 60,
  details: { audio: { eng1: { lang_iso: 'eng', codec: 'aac', channels: 2 } } },
}

test('the conversion of a file goes to the key that opened it, by a reference the Casa may still use', async () => {
  const { rd, engine, authorize, site, read } = await casa(useFixture(), [
    'a',
    {},
  ])
  const { download, debridRef } = await site(stepped)
  expect(debridRef).toMatch(/^[\w-]{43}$/)
  rd.hooks.set(`streaming/mediaInfos/${download}`, () => Response.json(media))
  const converts = (body: object) => site({ download, ...body }, 'conversao')
  const answered = { status: 200, url: media.modelUrl }
  expect(await converts({ debridRef })).toMatchObject(answered)
  // A page from before the reference sends none.
  expect(await converts({})).toMatchObject(answered)
  expect(rd.keys).toEqual(new Set([KEY]))

  const { casa: shared, playing } = await casaBrowser(engine)
  const opened = await read(
    await shared('resolver', { ...playing, ...website, ...stepped }),
  )
  expect(opened).toMatchObject({ debridRef })
  const sharedConverts = async (ref: string) =>
    read(await shared('conversao', { ...playing, download, debridRef: ref }))
  expect(await sharedConverts(debridRef!)).toMatchObject(answered)
  expect(await sharedConverts('other')).toEqual({ status: 403 })

  rd.log.length = 0
  expect(await converts({ debridRef: 7 })).toMatchObject({ status: 400 })
  expect(await converts({ debridRef: 'other' })).toEqual({ status: 403 })
  // Its own key is the one it uses from now on.
  await saveDebrid(engine, 'real-debrid', OWN)
  expect(await converts({ debridRef })).toEqual({ status: 403 })
  await engine.run(
    removeHouseholdDebrid({ household: tvCasa, service: 'real-debrid' }),
    { owner: 'bruno' },
  )
  await authorize(false)
  expect(await converts({ debridRef })).toEqual({ status: 403 })
  expect(rd.log).toEqual([])
})

test('a Chave do Finder that fails leaves the Casa as one without a debrid, and says nothing of its key', async () => {
  const { rd, site } = await casa(useFixture(), ['a', {}])
  rd.hooks.set('torrents/addMagnet', () => new Response(null, { status: 401 }))
  const answer = await site(stepped)
  expect(answer).toMatchObject({ status: 422, error: 'torrent_only' })
  expect(answer).not.toHaveProperty('debrid')
})

test("after a failure, the device's own peers still play the best file, ahead of one the account has", async () => {
  const { rd, device, kept } = await casa(
    useFixture(),
    ['a', { neverReady: true, name: 'Filme 1080p Dublado' }],
    ['b', { name: 'Film English 1080p' }],
    ['c', { name: 'Film English 1080p' }],
  )
  const held = { hash: hashOf('b'), status: 'downloaded', selected: [1] }
  rd.torrents.set('KEPT', held)
  const failed = { ...stepped, failedFiles: [idOf('c')] }
  expect(await device({ ...debridPlaysBetter(), ...failed })).toMatchObject({
    torrent: { infoHash: hashOf('a') },
  })
  expect(rd.log).toContain('torrents/addMagnet')
  expect(kept()).toEqual(['b'])
  // One that plays no torrent goes on to the file the account has.
  expect(await device(failed)).toMatchObject({
    advance: { fileId: idOf('a'), reason: 'no_source' },
  })
  const both = { ...stepped, failedFiles: [idOf('c'), idOf('a')] }
  expect(await device(both)).toMatchObject({
    url: 'https://cdn.example/b1.mkv',
  })
})

test('the Conferência do arquivo looks through the Chave do Finder, and leaves nothing in the account', async () => {
  const { rd, site, kept } = await casa(
    useFixture(),
    ['a', { neverReady: true }],
    ['b', { language: 'ger' }],
  )
  const asked = {
    audio: 'de',
    capabilities: {
      nativeContainers: ['mkv'],
      extension: false,
      video: ['H.264'],
      audio: [],
    },
  }
  expect(await site(asked, 'conferir')).toEqual({
    status: 200,
    fileId: idOf('b'),
  })
  await rd.readsOver()
  await rd.when(() => rd.torrents.size === 0 && rd.downloads.size === 0)
  expect(kept()).toEqual([])
  expect([...rd.keys]).toEqual([KEY])
})

const checked = {
  audio: 'de',
  capabilities: {
    nativeContainers: ['mkv'],
    extension: false,
    video: ['H.264'],
    audio: [],
  },
}

test('each Conferência through the Chave do Finder counts apart from the opens, and one that looks at nothing does not (#3456)', async () => {
  const { rd, authorize, site, opens } = await casa(useFixture(), [
    'a',
    { language: 'eng' },
  ])
  // Two pages of the title share one check.
  await Promise.all([site(checked, 'conferir'), site(checked, 'conferir')])
  expect(await opens()).toEqual(today(0, 1))
  await rd.readsOver()
  await rd.when(() => rd.torrents.size === 0 && rd.downloads.size === 0)
  // What there is to know of its only file is known.
  await site(checked, 'conferir')
  expect(await opens()).toEqual(today(0, 1))
  await site(stepped)
  expect(await opens()).toEqual(today(1, 1))
  await authorize(false)
  await site(checked, 'conferir')
  expect(await opens()).toEqual(today(1, 1))
})

test('a check through the Chave do Finder waits for the play of another Casa on it (#3456)', async () => {
  const { rd, engine, authorize, letPlay, site, admin } = await casa(
    useFixture(),
    ['a', { language: 'ger' }],
  )
  const bruno = { owner: 'bruno' }
  const other = await engine.run(createHousehold({ name: 'Abrigo' }), bruno)
  if (other.exitCode !== 0) throw new Error('casa')
  const { household } = other.output
  await letPlay(true, household)
  await admin(setHouseholdPlatformKey({ household, enabled: true }))
  await authorize()
  const open = rd.hold('unrestrict/link')
  const playing = site({ ...stepped, household })
  await rd.when(() => rd.log.includes('unrestrict/link'))
  const before = rd.log.length
  // The check asks what the account holds, and nothing more.
  forgetKeptLists()
  const checking = site(checked, 'conferir')
  await rd.when(() => rd.log.length > before)
  await new Promise((resolve) => setImmediate(resolve))
  expect(rd.log.slice(before)).toEqual(['torrents'])
  rd.log.push('the play has its link')
  open()
  expect(await playing).toMatchObject({ status: 200 })
  expect(await checking).toMatchObject({ status: 200, fileId: idOf('a') })
  expect(rd.log[before + 1]).toBe('the play has its link')
})

test('of the Casas she is in, the title opens in the one that plays through the Chave do Finder', async () => {
  const { engine, authorize, letPlay } = await casa(useFixture(), ['a', {}])
  const app = vi.spyOn(engines, 'appEngine').mockReturnValue(engine)
  onTestFinished(() => app.mockRestore())
  const bruno = { owner: 'bruno' }
  const other = await engine.run(createHousehold({ name: 'Abrigo' }), bruno)
  if (other.exitCode !== 0) throw new Error('casa')
  const { household } = other.output
  await letPlay(true, household)
  const opensIn = async () => {
    const page = await appFilmPage(film.film, tvOwner)
    return page === null || page === 'unknown'
      ? undefined
      : page.viewer?.playbackPosition?.household
  }
  expect(await opensIn()).toBe(tvCasa)
  await authorize(false)
  // Neither has a debrid: the first one, as before.
  expect(await opensIn()).toBe(household)
})

const today = (opens: number, checks = 0) => [
  { day: '2026-11-20', opens, checks },
]

test('each play and each Download through the Chave do Finder counts once for the Casa that day', async () => {
  const { engine, read, device, site, opens } = await casa(
    useFixture(),
    ['a', {}],
    ['b', {}],
  )
  expect(await opens()).toEqual([])
  // As a player names each of its plays.
  const first = { ...stepped, play: crypto.randomUUID() }
  await device(first)
  expect(await opens()).toEqual(today(1))
  // The same play asks for more files, side by side: still one.
  const next = { ...first, failedFiles: [idOf('a')] }
  const more = await Promise.all([device(next), device(next), device(first)])
  expect(more.map(({ status }) => status)).toEqual([200, 200, 200])
  expect(await opens()).toEqual(today(1))

  const second = { ...stepped, play: crypto.randomUUID() }
  await site(second)
  expect(await opens()).toEqual(today(2))
  // The player goes on to another title.
  const episode = { film: 'tt9050703', season: 2, episode: 1 }
  expect(await site({ ...second, ...episode })).toMatchObject({ status: 200 })
  expect(await opens()).toEqual(today(3))
  // Two Downloads, which name no play.
  await device({})
  await device({})
  expect(await opens()).toEqual(today(5))
  // A browser of the Casa's shared login.
  const shared = await casaBrowser(engine)
  await read(await shared.casa('resolver', { ...shared.playing, ...stepped }))
  expect(await opens()).toEqual(today(6))
})

test("what opens nothing through the Chave do Finder does not count: a failed file, a list, the device's own peers, a refusal, a conversion, a Conferência", async () => {
  const { rd, authorize, device, site, opens } = await casa(
    useFixture(),
    ['a', { neverReady: true }],
    ['b', {}],
  )
  const play = crypto.randomUUID()
  expect(await device({ ...stepped, play })).toMatchObject({
    advance: { reason: 'no_source' },
  })
  expect(await device({ ...stepped, play, list: true })).toMatchObject({
    status: 200,
  })
  expect(await device({ ...debridPlaysBetter(), play })).toMatchObject({
    torrent: { infoHash: hashOf('a') },
  })
  const failed = { ...stepped, play, failedFiles: [idOf('a')] }
  rd.hooks.set('unrestrict/link', () => authorize(false))
  expect(await device(failed)).toEqual({ status: 403 })
  rd.hooks.clear()
  await authorize()
  await site({}, 'conferir')
  await rd.readsOver()
  expect(await opens()).toEqual([])

  // The same play counts once it opens a file, and its conversion does not.
  const { status, download, debridRef } = await site(failed)
  expect(status).toBe(200)
  await site({ download, debridRef }, 'conversao')
  expect(await opens()).toEqual(today(1))
})

test("a play through the Casa's own key does not count", async () => {
  const { engine, device, site, opens } = await casa(useFixture(), ['a', {}])
  // An account of its own: the other one still fetches this file.
  await saveDebrid(engine, 'real-debrid', 'fake-counted-key')
  expect(await device(stepped)).toMatchObject({ status: 200 })
  expect(await site({})).toMatchObject({ status: 200 })
  expect(await opens()).toEqual([])
})

test('a high count refuses nothing', async () => {
  const { engine, device, opens } = await casa(useFixture(), ['a', {}])
  for (let i = 0; i < 200; i++) await engine.run(countPlatformOpen(tvCasa))
  expect(await device(stepped)).toMatchObject({ status: 200 })
  expect(await opens()).toEqual(today(201))
})
