// What a TV that saw a direct file open slowly is answered next (#4960): by the
// public playback API, and by a Cast receiver and a TV browser in front of it.
import { liveController } from '@filmes/finder/live'
import { receiver } from '@filmes/finder/receiver'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { fakeCast, fakeReceiver } from '../../test/fake-cast'
import { personalPlayback, playback, saveDebrid } from '../../test/finder'
import { hashOf } from '../../test/real-debrid'
import { closeFileTracks, recordTracks } from '../../server/file-tracks'
import { forgetKeptLists } from '../../server/kept-list'
import { playbackFile } from '../../server/playback-file'
import { forgetAddonAnswers } from '../../server/sources'
import { castLink } from '../ui/cast-link'
import { castTv } from '../ui/tv-page/cast'
import { CAST_CAPABILITIES } from '../ui/tv-page/cast-files'
import type { Player } from '../ui/tv-page/player'
import type { Answer } from '../ui/tv-page/site'
import { Stage } from '../ui/tv-page/stage'
import { readMessages } from '../ui/tv-page/words'

const film = 'tt9000102'
const RELEASE = 'Film.2021.1080p.H264.AAC.German.mp4'
type File = {
  name?: string
  seeds?: number
  /** The debrid does not have it ready. */
  unready?: true
  /** The addon does not say which file of the torrent it is. */
  unplaced?: true
}
type Files = Record<string, File>
const idOf = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })
const urlOf = (letter: string) => `https://cdn.example/${letter}.mp4`
const slow = (...letters: string[]) =>
  Object.fromEntries(letters.map((one) => [idOf(one), { slowDirect: true }]))
const prompt = (...letters: string[]) =>
  Object.fromEntries(letters.map((one) => [idOf(one), { promptDirect: true }]))

beforeEach(() => {
  forgetKeptLists()
  forgetAddonAnswers()
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  closeFileTracks()
})

const listed = ([letter, { name = RELEASE, seeds, unplaced }]: [
  string,
  File,
]) => ({
  name: 'Torrentio ' + (/\d+p/.exec(name)?.[0] ?? ''),
  title: name + (seeds ? `\n👤 ${seeds}` : ''),
  infoHash: hashOf(letter),
  ...(!unplaced && { fileIdx: 0 }),
  behaviorHints: { filename: name },
})

/** The addon and the debrid. `opened`: the links the debrid gave out. */
function services(files: Files) {
  const opened: string[] = []
  const ready = Object.entries(files).filter(([, { unready }]) => !unready)
  const debrid = (path: string, body: RequestInit['body']) => {
    if (path.endsWith('/torrents'))
      return Response.json(
        ready.map(([letter]) => ({
          id: 'T' + letter,
          hash: hashOf(letter),
          status: 'downloaded',
        })),
      )
    const letter = /\/info\/T(\w)$/.exec(path)?.[1]
    if (letter)
      return Response.json({
        hash: hashOf(letter),
        status: 'downloaded',
        files: [{ id: 1, path: '/film.mp4', selected: 1 }],
        links: ['https://real-debrid.com/d/' + letter],
      })
    if (!path.endsWith('/unrestrict/link'))
      return new Response(null, { status: 404 })
    const link = (body as URLSearchParams).get('link')!.at(-1)!
    opened.push(link)
    return Response.json({ download: urlOf(link), filesize: 1e9 })
  }
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const { host, pathname } = new URL(input, 'https://finder.example')
    if (host === 'torrentio.test')
      return Response.json({ streams: Object.entries(files).map(listed) })
    if (host === 'api.real-debrid.com') return debrid(pathname, init.body)
    if (host === 'finder.example') return Response.json({ code: 'one-time' })
    return new Response(null, { status: 503 })
  })
  forgetKeptLists()
  forgetAddonAnswers()
  return opened
}

let keys = 0
async function casa(fixture: Fixture) {
  const { post, engine } = personalPlayback(fixture)
  await saveDebrid(engine, 'real-debrid', `equivalent-${++keys}`)
  return post
}
type Post = Awaited<ReturnType<typeof casa>>

/** The letters of the files, in the order the API answers. */
async function order(post: Post, observed?: object, more: object = {}) {
  const answer = await post('resolver', {
    household: playback.household,
    film,
    attendees: ['bruno'],
    browser: true,
    sources: true,
    refresh: true,
    requestedAudio: 'de',
    context: { device: 'tv', network: 'unknown' },
    capabilities: {
      ...CAST_CAPABILITIES,
      convertLinks: true,
      skipUnplayable: true,
    },
    observed,
    ...more,
  })
  expect(answer.status).toBe(200)
  const { sourceDetails } = (await answer.json()) as {
    sourceDetails: { fileId: string }[]
  }
  const letters = new Map(
    Array.from('abcdef', (one) => [idOf(one), one] as const),
  )
  return sourceDetails.map(({ fileId }) => letters.get(fileId)).join('')
}

test('an equivalent copy anywhere in the list goes before the slow one, and nothing else moves', async () => {
  const post = await casa(useFixture())
  services({
    a: { seeds: 90 },
    b: { seeds: 80, name: 'Film.2021.1080p.H264.AAC.Dual.German.mp4' },
    c: { seeds: 70, name: 'Film.2021.Extended.1080p.H264.AAC.German.mp4' },
    d: {},
  })
  expect(await order(post)).toBe('abcd')
  expect(await order(post, slow('a'))).toBe('dabc')
})

const TV = {
  video: ['H.264', 'HEVC'],
  audio: ['AC-3'],
  nativeContainers: ['mp4', 'webm', 'mkv'],
  extension: false,
  convertLinks: true,
  skipUnplayable: true,
}
const named = (name: string): Files => ({ a: { seeds: 90 }, b: { name } })

test('a TV keeps the slow file ahead of any copy that is not surely the same to watch', async () => {
  const post = await casa(useFixture())
  const cases: Record<string, Files> = {
    'not ready': { a: { seeds: 90 }, b: { unready: true } },
    'no file named': { a: { seeds: 90 }, b: { unplaced: true } },
    'lower quality': named('Film.2021.720p.H264.AAC.German.mp4'),
    'another codec': named('Film.2021.1080p.HEVC.AAC.German.mp4'),
    'no codec named': named('Film.2021.1080p.AAC.German.mp4'),
    HDR: named('Film.2021.1080p.HDR.H264.AAC.German.mp4'),
    '10 bits': named('Film.2021.1080p.10bit.H264.AAC.German.mp4'),
    'another sound': named('Film.2021.1080p.H264.AC3.German.mp4'),
    'no sound named': named('Film.2021.1080p.H264.German.mp4'),
    'more channels': named('Film.2021.1080p.H264.AAC5.1.German.mp4'),
    'another container': named('Film.2021.1080p.H264.AAC.German.mkv'),
    'another language': named('Film.2021.1080p.H264.AAC.French.mp4'),
    'no language named': named('Film.2021.1080p.H264.AAC.mp4'),
    'two languages': named('Film.2021.1080p.H264.AAC.German.English.mp4'),
    'a language nobody reads': named(
      'Film.2021.1080p.H264.AAC.German.French.mp4',
    ),
    'dual audio': named('Film.2021.1080p.H264.AAC.Dual.German.mp4'),
    'another cut': named("Film.2021.Director's.Cut.1080p.H264.AAC.German.mp4"),
    'burned-in subtitles': named('Film.2021.1080p.HC.H264.AAC.German.mp4'),
    'filmed in a cinema': {
      a: { seeds: 90, name: 'Film.2021.CAM.1080p.H264.AAC.German.mp4' },
      b: { name: 'Film.2021.CAM.1080p.H264.AAC.German.mp4' },
    },
  }
  for (const [why, files] of Object.entries(cases)) {
    services(files)
    for (const capabilities of [undefined, TV]) {
      const more = capabilities && { capabilities }
      expect({
        why,
        before: await order(post, undefined, more),
        after: await order(post, slow('a'), more),
      }).toEqual({ why, before: 'ab', after: 'ab' })
    }
  }
})

test('several slow copies stay in their order behind the one not seen yet', async () => {
  const post = await casa(useFixture())
  services({
    a: { seeds: 90 },
    b: { seeds: 80, name: 'Film.2021.1080p.H264.AAC.Dual.German.mp4' },
    c: { seeds: 70 },
    d: { seeds: 60 },
    e: { seeds: 50 },
  })
  expect(await order(post, slow('a', 'c'))).toBe('deabc')
  expect(await order(post, slow('a', 'c', 'd', 'e'))).toBe('abcde')
  // What was slow further down changes nothing before it.
  expect(await order(post, slow('d'))).toBe('abced')
})

test('a copy that opened promptly here goes first, then the ones not seen, then the slow ones (#4961)', async () => {
  const post = await casa(useFixture())
  services({
    a: { seeds: 90 },
    b: { seeds: 80, name: 'Film.2021.1080p.H264.AAC.Dual.German.mp4' },
    c: { seeds: 70 },
    d: { seeds: 60 },
    e: { seeds: 50 },
  })
  expect(await order(post, prompt('d'))).toBe('dabce')
  expect(await order(post, { ...slow('a'), ...prompt('d') })).toBe('dceab')
  // Equal ones keep the order of the list.
  expect(await order(post, { ...slow('a'), ...prompt('e', 'd') })).toBe('decab')
  expect(await order(post, prompt('a', 'c', 'd', 'e'))).toBe('abcde')
  // One that is not the same to watch gains nothing, and neither does a flag
  // that is not one, or a file said to be both.
  expect(await order(post, prompt('b'))).toBe('abcde')
  expect(await order(post, { [idOf('d')]: { promptDirect: 1 } })).toBe('abcde')
  const both = { [idOf('d')]: { promptDirect: true, slowDirect: true } }
  expect(await order(post, both)).toBe('abcde')
  // A pick by hand gets the file it names, under the numbers of the same list.
  const manual = { manual: true, from: 4, expectedFile: idOf('b') }
  const seen = { ...slow('a'), ...prompt('d') }
  expect(await order(post, seen, manual)).toBe('dceab')
})

test('only the automatic play of a TV browser heeds how a file opened', async () => {
  const post = await casa(useFixture())
  services({ a: { seeds: 90 }, b: {} })
  const context = (device: string) => ({
    context: { device, network: 'unknown' },
  })
  const promptly = prompt('b')
  expect(await order(post, slow('a'), { capabilities: TV })).toBe('ba')
  expect(await order(post, promptly, { capabilities: TV })).toBe('ba')
  for (const other of [
    { browser: undefined, capabilities: { video: ['H.264'] } },
    { capabilities: TV, ...context('phone') },
    { capabilities: TV, ...context('computer') },
    { capabilities: TV, pickedQuality: true },
  ]) {
    expect(await order(post, slow('a'), other)).toBe('ab')
    expect(await order(post, promptly, other)).toBe('ab')
  }
})

test('what the tracks prove counts, and only against a copy that was read too', async () => {
  const post = await casa(useFixture())
  services({ a: { seeds: 90 }, b: { seeds: 80 }, c: {} })
  const german = (channels: number, width = 1920) => ({
    source: 'provider' as const,
    video: { codec: 'h264', width, height: 800 },
    audio: [
      { language: 'de', codec: 'aac', channels, role: null, default: null },
    ],
  })
  recordTracks(idOf('a'), german(2))
  expect(await order(post, slow('a'))).toBe('abc')
  recordTracks(idOf('b'), german(6))
  recordTracks(idOf('c'), german(2, 1280))
  expect(await order(post, slow('a'))).toBe('abc')
  recordTracks(idOf('c'), german(2, 1916))
  expect(await order(post, slow('a'))).toBe('cab')
})

/** A player that takes long to open `a` and little to open any other file,
 * unless the file fails. */
function television(fails: () => readonly string[] = () => []) {
  const opens: { url: string; at: number }[] = []
  const video = { url: '', playing: false, position: 0 }
  let opening = 0
  const player: Player = {
    heard: () => undefined,
    height: () => 0,
    async open(url, at) {
      expect(++opening).toBe(1)
      opens.push({ url, at })
      Object.assign(video, { url, position: at, playing: false })
      vi.advanceTimersByTime(url === urlOf('a') ? 9500 : 300)
      await Promise.resolve()
      opening--
      return fails().some((letter) => url === urlOf(letter))
        ? 'media_error'
        : undefined
    },
    async play() {
      return (video.playing = true)
    },
    pause: () => void (video.playing = false),
    seek: (to) => void (video.position = to),
    now: () => ({ ...video, duration: 900_000, buffering: false }),
    delaySubtitles: () => undefined,
    subtitles: (_, applied) => applied?.(true),
    close: () => Object.assign(video, { url: '', playing: false }),
  }
  return { opens, video, player }
}
const profile = {
  person: 'bruno',
  name: 'Bruno',
  playbackProfile: {
    preferredAudioLanguage: 'de',
    fallbackAudioLanguage: 'en',
    subtitleScale: 100,
    subtitleLanguage: 'pt-BR',
    subtitleFallbacks: [],
    autoplay: true,
    autoSkip: false,
    maxResolution: 0,
    subtitlesOnlyWhenAudioDiffers: true,
    subtitleAutosync: false,
    subtitleSize: 'medium',
    subtitleStyle: 'white',
    subtitleEdge: 'outline',
    subtitleBackground: 0,
    subtitleFont: 'sans',
    subtitlePosition: 'bottom',
  },
} as const
const household = {
  household: playback.household,
  name: 'Casa',
  playback: true,
  profiles: [profile],
}
/** An unsuitable second file, and a suitable third one. */
const THREE: Files = {
  a: { seeds: 90 },
  b: { seeds: 80, name: 'Film.2021.1080p.H264.AAC.Dual.German.mp4' },
  c: {},
}

/** What the site answers a TV: the resolver is the real one. */
function site(post: Post) {
  const asked: Record<string, unknown>[] = []
  return {
    asked,
    answer: async (action: string, body: Record<string, unknown>) => {
      if (action === 'receber') return { status: 200, body: household }
      if (action === 'posicao')
        return { status: 200, body: { position: 60_000, revisions: [1] } }
      if (action === 'legendas') return { status: 200, body: { subtitles: [] } }
      if (action !== 'resolver') return { status: 204, body: null }
      asked.push(body)
      const answer = await post(action, body)
      return { status: answer.status, body: (await answer.json()) as unknown }
    },
  }
}
const clock = () => vi.useFakeTimers({ toFake: ['Date', 'performance'] })

test('Cast opens the later copy where the film stopped, and its numbers hold through a failure and a pick', async () => {
  const post = await casa(useFixture())
  const given = services(THREE)
  clock()
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  let broken: string[] = []
  const { opens, video, player } = television(() => broken)
  const { asked, answer } = site(post)
  const cast = fakeCast()
  castTv({
    readMessages,
    context: fakeReceiver(cast).context,
    player,
    show: { casting: () => undefined, stage: () => undefined },
    dress: () => undefined,
    request: (async (url: string, { body }: RequestInit) => {
      const said = JSON.parse(body as string) as Record<string, unknown>
      const { status, body: told } = await answer(
        url.replace('/api/tv/', ''),
        said,
      )
      return new Response(told ? JSON.stringify(told) : null, { status })
    }) as typeof fetch,
  })
  const { connection, connect } = castLink(
    { household: playback.household, person: 'bruno' },
    cast.context,
    () => ({ title: 'Film' }),
  )
  const { link } = connection
  link.follow(connection.viewer)
  await connect()
  link.control(link.state().tvs![0]!.id)
  const plays = async (letter: string, times: number) => {
    await vi.waitFor(() => {
      expect(opens).toHaveLength(times)
      expect(video).toMatchObject({ url: urlOf(letter), playing: true })
    })
    expect(video.position).toBe(60_000)
  }
  const send = () => link.send({ type: 'title', film, position: 60_000 })
  send()
  await plays('a', 1)
  send()
  await plays('c', 2)
  expect(asked.map(({ observed }) => observed)).toEqual([undefined, slow('a')])
  // The slow file is the next one, under the number the list gave it.
  broken = ['c']
  send()
  await plays('a', 4)
  const remote = liveController(link.send)
  const { frame } = link.state()
  if (frame?.type !== 'state') throw new Error('nothing plays')
  remote.receive(frame)
  expect(frame).toMatchObject({ source: 2 })
  broken = []
  remote.command(frame, 'source', 1)
  await plays('c', 5)
  // Every request of a play says the same, though 'c' failed meanwhile.
  const seen = { ...slow('a'), ...prompt('c') }
  expect(asked.slice(2).map((body) => body.observed)).toEqual([
    seen,
    seen,
    seen,
  ])
  // One link for each file opened: none was asked for ahead.
  expect(given.join('')).toBe('accac')
})

/** A TV browser in front of the real resolver. `plays`: the film is sent, and
 * left once the file is on. */
function browser(post: Post, fails?: () => readonly string[]) {
  clock()
  const { opens, video, player } = television(fails)
  const { asked, answer } = site(post)
  const machine = receiver(playback.household)
  const stage = new Stage({
    readMessages,
    receiver: machine,
    say: () => undefined,
    site: {
      casa: async () => household,
      unlock: async () => 'opened',
      lock: async () => ({ status: 200, body: {} }),
      asking: (action, body) =>
        answer(action, body as Record<string, unknown>) as Promise<Answer>,
    },
    player,
    capabilities: async () => TV,
    changed: () => undefined,
  })
  const hears = (frame: Parameters<typeof machine.receive>[0]) => {
    const { act } = machine.receive(frame)
    if (act) stage.act(act)
  }
  hears({
    type: 'opened',
    id: 'tv',
    remotes: [{ id: 'bb', name: 'bb', connected: true }],
  })
  const plays = async (letter: string) => {
    hears({ type: 'title', film, chooser: 'bruno', controller: 'bb' })
    await vi.waitFor(() =>
      expect(video).toMatchObject({ url: urlOf(letter), playing: true }),
    )
    stage.key('back')
  }
  return { plays, opens, asked }
}

test('a TV browser opens the later copy where the film stopped', async () => {
  const post = await casa(useFixture())
  const given = services(THREE)
  const { plays, opens, asked } = browser(post)
  await plays('a')
  await plays('c')
  expect(opens.map(({ at }) => at)).toEqual([60_000, 60_000])
  expect(asked.map(({ observed }) => observed)).toEqual([undefined, slow('a')])
  expect(given.join('')).toBe('ac')
})

test('a TV browser goes back to the copy that opened promptly, ahead of one not seen (#4961)', async () => {
  const post = await casa(useFixture())
  const given = services({ a: { seeds: 90 }, b: { seeds: 80 }, c: {} })
  let broken = ['a', 'b']
  const { plays, opens, asked } = browser(post, () => broken)
  await plays('c')
  broken = []
  await plays('c')
  expect(asked.at(-1)!.observed).toEqual(prompt('c'))
  expect(opens.map(({ at }) => at)).toEqual([60_000, 60_000, 60_000, 60_000])
  // One link for each file opened: none was asked for ahead.
  expect(given.join('')).toBe('abcc')
})
