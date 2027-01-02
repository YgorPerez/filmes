// @vitest-environment happy-dom
// On the page of a TV, a film whose file arrives slower than it plays goes on
// from another one before it stops (#5001).
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { startOutcome, type StartReport } from '@filmes/finder/playback-start'
import { playbackStarts } from '@filmes/finder/playback-start-gather'
import { NetworkSpeeds } from '@filmes/finder/network-speed'
import { RestrictedFiles } from '@filmes/finder/player-pick'
import { playbackFile } from '../../../server/playback-file'
import { resolveAddon } from '../../../server/real-debrid'
import { discoverUntil, forgetAddonAnswers } from '../../../server/sources'
import controls from '../../../../packages/finder/alignment-golden.json' with { type: 'json' }
import type { ReadAlignment } from '@filmes/finder/slow-change'
import { Reel } from '../reel.fixture'
import { CAST_CAPABILITIES, castPlays } from './cast-files'
import { conversionMemory, titleSources } from './converted-sources'
import { Openings } from './openings'
import { type Playing, videoPlayer } from './player'
import type { Answer, Profile } from './site'
import { SlowSource } from './slow-source'
import type { Found, Sources } from './sources'
import { Viewing } from './viewing'
import { readMessages } from './words'

const file = (next: number, letter: string, resolution: number) => ({
  next,
  fileId: letter.repeat(64),
  resolution,
  audio: ['pt-BR'],
  release: `${letter}.H264.AAC.mp4`,
  audioEvidence: 'confirmed' as const,
})
type Body = Record<string, unknown>
let files: (ReturnType<typeof file> & {
  toFetch?: true
  assumedAudio?: true
  size?: number
  nextEpisode?: object
})[]
/** What the server says that the film was made in. */
let original: string[] | undefined
/** What the server says of a file that it does not open, by its letter. */
let refused: Record<string, object>
let reels: Record<string, Reel>
let rates: Record<string, number>
/** How many seconds a file has, when it is not as long as the film. */
let lasts: Record<string, number>
let asked: [string, Body][]
/** How long the server takes to answer about a file, by its letter, in ms. */
let takes: Record<string, number>
let viewing: Viewing | undefined
/** What the server hears of each playback start. */
let started: Map<string, StartReport>
/** How many times a file refuses to play, by its letter. */
let refuses: Record<string, number>
/** How many times the link of a file answers no more, by its letter. */
let expires: Record<string, number>
/** A file that says nothing once it is opened. */
let mute: string | undefined
/** The quality limit of the profile; with none, nothing can be picked on Cast. */
let limit: number
/** A file whose picture this TV does not decode. */
let blind: string | undefined
let candidate: keyof typeof controls | undefined
let read: ReadAlignment | undefined
let captionsOn: boolean
let behind: boolean
let late: typeof files | undefined

// Shift the decoded lab window to the frame the two simulated players present.
const evidence: ReadAlignment = async (video, at) => {
  const key = video.isConnected ? 'film' : candidate
  if (!key) return null
  const { samples, ...file } = controls[key]
  return {
    ...file,
    language: 'pt',
    captions: null,
    continuousPcm: samples
      .map(({ pcm }, i) =>
        i === samples.length - 1 ? pcm : pcm.padEnd(250 * 8 * 4, '0'),
      )
      .join(''),
    samples: samples.map((s) => ({
      ...s,
      ms: s.ms + at,
      audioMs: s.audioMs + at,
    })),
  }
}

/** The `<video>` of the page: a file it is given arrives as `rates` say. */
function videoOf() {
  const reel = new Reel(0)
  const { video } = reel
  reel.paused = true
  if (captionsOn) {
    Object.assign(video.textTracks, {
      0: { mode: 'hidden', language: 'en', cues: [] },
      length: 1,
    })
    const append = video.append.bind(video)
    video.append = (...nodes) => {
      append(...nodes)
      for (const element of nodes) {
        if (!(element instanceof HTMLTrackElement)) continue
        const cue = {
          startTime: candidate === 'captions' && !video.isConnected ? 1 : 0,
          text: 'Aqui',
          endTime: 200,
          getCueAsHTML: () => document.createTextNode('Aqui'),
        }
        Object.defineProperty(element, 'track', {
          value: {
            language: element.srclang,
            cues: [cue],
            activeCues: [cue],
            mode: 'hidden',
          },
        })
        Object.assign(video.textTracks, { 1: element.track, length: 2 })
        queueMicrotask(() => element.dispatchEvent(new Event('load')))
      }
    }
  }
  video.play = async () => {
    const letter = video.getAttribute('src') ?? ''
    if (refuses[letter]) {
      refuses[letter]--
      throw new DOMException('', 'AbortError')
    }
    reel.paused = false
    video.dispatchEvent(new Event('playing'))
  }
  video.pause = () => void (reel.paused = true)
  const height = () =>
    (late ?? files).find((f) => f.fileId[0] === video.getAttribute('src'))
      ?.resolution ?? 1080
  Object.defineProperties(video, {
    videoWidth: {
      configurable: true,
      get: () =>
        video.getAttribute('src') === blind
          ? 0
          : Math.round((height() * 16) / 9),
    },
    videoHeight: { configurable: true, get: height },
    played: { value: { length: 0 } },
    // happy-dom says at once that any address can play.
    src: {
      set(url: string) {
        video.setAttribute('src', url)
      },
    },
  })
  video.load = () => {
    const letter = video.getAttribute('src')
    if (!letter) return
    reels[letter] = reel
    reel.rate = rates[letter] ?? 2
    reel.lasts = lasts[letter] ?? 5400
    reel.from = reel.at = reel.end = 0
    const gone = Boolean(expires[letter])
    if (gone) expires[letter]!--
    Object.defineProperty(video, 'error', {
      configurable: true,
      value: gone ? { code: 4 } : null,
    })
    if (letter === mute) return
    queueMicrotask(() => {
      if (gone) return video.dispatchEvent(new Event('error'))
      video.dispatchEvent(new Event('loadedmetadata'))
      reel.end += 1
      video.dispatchEvent(new Event('canplay'))
    })
  }
  return video
}

beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(HTMLMediaElement, { HAVE_FUTURE_DATA: 3, NETWORK_IDLE: 1 })
  files = [file(1, 'a', 1080), file(2, 'b', 1080), file(3, 'c', 720)]
  reels = {}
  rates = { a: 0.5 }
  lasts = {}
  original = ['pt-BR']
  vi.stubGlobal('navigator', {
    connection: { type: 'wifi' },
    deviceMemory: 4,
    hardwareConcurrency: 4,
  })
  vi.spyOn(HTMLVideoElement.prototype, 'clientWidth', 'get').mockReturnValue(
    1920,
  )
  vi.spyOn(HTMLVideoElement.prototype, 'clientHeight', 'get').mockReturnValue(
    1080,
  )
  vi.stubGlobal('innerWidth', 1920)
  vi.stubGlobal('innerHeight', 1080)
  refused = {}
  asked = []
  takes = {}
  refuses = {}
  expires = {}
  started = new Map()
  blind = mute = undefined
  limit = 0
  candidate = 'aligned'
  read = evidence
  captionsOn = behind = false
  late = undefined
  const create = document.createElement.bind(document)
  vi.spyOn(document, 'createElement').mockImplementation((name: string) =>
    name === 'video' ? videoOf() : create(name),
  )
})
afterEach(async () => {
  void viewing?.close()
  viewing = undefined
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const answers: Record<string, (body: Body) => Answer> = {
  posicao: () => ({ status: 200, body: { position: 40_000, revisions: [1] } }),
  legendas: () => ({
    status: 200,
    body: {
      subtitles: captionsOn
        ? [{ id: 'line', url: '/pt.vtt', language: 'pt-BR', match: 'hash' }]
        : [],
    },
  }),
  resolver({ expectedFile, from, list }) {
    if (list)
      return {
        status: 200,
        body: {
          sources: (late ?? files).map((f) => f.next),
          sourceDetails: late ?? files,
        },
      }
    const no = refused[(expectedFile as string | undefined)?.[0] ?? '']
    if (no) return { status: 404, body: no }
    const found = expectedFile
      ? (late ?? files).find(({ fileId }) => fileId === expectedFile)
      : files[Number(from)]
    return found
      ? {
          status: 200,
          body: {
            ...found,
            url: found.fileId[0],
            sourceDetails: expectedFile ? (late ?? files) : files,
            more: !expectedFile && !!late,
            originalAudio: original,
          },
        }
      : { status: 404, body: { error: 'no_source' } }
  },
}

/** The title plays in the browser of a TV, with `held` seconds of film. */
async function playing(
  held = 20,
  kind?: 'chromecast',
  pack?: { fileId: string; answer: Answer },
) {
  if (kind) {
    for (const detail of late ?? files)
      Object.assign(detail, {
        codec: 'H.264',
        channels: '2.0',
        audioCodec: 'AAC',
      })
  }
  const { player, video, line } = videoPlayer()
  document.body.append(video)
  viewing = new Viewing({
    openings: new Openings(),
    readMessages,
    ask: async (action, body) => {
      asked.push([action, body as Body])
      const { expectedFile } = body as Body
      const wait =
        takes[
          (body as Body).list
            ? 'list'
            : ((expectedFile as string | undefined)?.[0] ?? action)
        ]
      if (wait) await new Promise((done) => setTimeout(done, wait))
      if (
        pack &&
        action === 'resolver' &&
        (body as Body).expectedFile === pack.fileId
      )
        return pack.answer
      return answers[action]?.(body as Body) ?? { status: 204, body: null }
    },
    household: 'casa',
    profile: {
      person: 'bruno',
      name: 'Bruno',
      playbackProfile: {
        preferredAudioLanguage: 'pt-BR',
        fallbackAudioLanguage: 'en',
        subtitleLanguage: 'pt-BR',
        subtitleFallbacks: [],
        maxResolution: limit,
      },
    } as unknown as Profile,
    title: pack
      ? { film: 'tt9000101', episodeId: 'tt9000105', season: 1, episode: 5 }
      : { film: 'tt1' },
    starts: playbackStarts(
      (sample) => ({ id: 'one', mode: 'tv-browser', sample, events: [] }),
      (report) => void started.set(report.id, report),
    ),
    player,
    readAlignment: read,
    capabilities: async () => (kind ? CAST_CAPABILITIES : {}),
    sources: (ask, body) =>
      titleSources(
        ask,
        body,
        async () => () => undefined,
        kind ? castPlays : undefined,
      ),
    kind,
    named: { title: 'Filme' },
    changed: () => undefined,
    advanced: () => undefined,
    invalidateChoices: () => undefined,
    over: () => undefined,
  })
  viewing.start()
  await vi.advanceTimersByTimeAsync(0)
  const on = () => player.video().getAttribute('src')!
  reels.a!.end = reels.a!.at + held
  return {
    on,
    line,
    reel: () => reels[on()]!,
    viewing,
    runs: async (seconds: number) => {
      for (let look = 0; look < seconds * 2; look++) {
        const active = new Set(Object.values(reels))
        for (const reel of active) {
          const heard = reel.heard
          reel.goes(!behind || reel.video.isConnected)
          if (reel.video.muted) reel.heard = heard
        }
        const audible = [...active].filter((r) => !r.paused && !r.video.muted)
        if (audible.length > 1) throw new Error('Two audible players')
        await vi.advanceTimersByTimeAsync(500)
      }
    },
    fails: (failed = 'media_error') => player.heard({ failed }),
  }
}

test('another file of the same quality takes over where the film is', async () => {
  const { on, runs, reel, viewing } = await playing()
  await runs(16)
  expect(on()).toBe('b')
  expect(reel().paused).toBe(false)
  expect(reel().at).toBeCloseTo(56, 0)
  expect(reels.a!.paused).toBe(true)
  expect(document.querySelectorAll('video')).toHaveLength(1)
  expect(viewing.view()).toMatchObject({ at: 'playing' })
  expect(
    asked.flatMap(([, { stages, client }]) => (stages ? [client] : [])),
  ).toEqual(['site'])
  reels.a!.at = 900
  reels.a!.video.dispatchEvent(new Event('timeupdate'))
  await viewing.close()
  const writes = asked.flatMap(([action, body]) =>
    action === 'posicao' && 'position' in body ? [body.position] : [],
  )
  expect(writes).toEqual([56_000])
})

type Film = Awaited<ReturnType<typeof playing>>

/** The copy `letter` is ready, silent and still, and the film goes on: it is
 * what plays once the film stops. */
async function waitsForTheStop(film: Film, letter = 'b') {
  expect(film.on()).toBe('a')
  const copy = reels[letter]!
  expect(copy.video.getAttribute('src')).toBe(letter)
  expect(copy.video.muted).toBe(true)
  expect(copy.paused).toBe(true)
  const { at } = film.reel()
  film.reel().breaks()
  await film.runs(2)
  expect(film.on()).toBe(letter)
  expect(film.reel()).toBe(copy)
  expect(copy.paused).toBe(false)
  expect(copy.video.muted).toBe(false)
  expect(copy.at).toBeGreaterThanOrEqual(at)
  expect(copy.at).toBeLessThan(at + 3)
}

/** What the only start came to. */
function outcome() {
  const [report] = started.values()
  return startOutcome('events' in report! ? report.events : [])
}

test.each([
  ['of the same quality', () => {}],
  ['one quality down', () => void files.splice(1, 1)],
])(
  'a file %s that takes over within the ten seconds of a start is no stop, nor another start',
  async (_, list) => {
    list()
    const { on, runs, reel } = await playing(7)
    // The start counts from its sound.
    reel().mute = 4
    await runs(13.5)
    expect(on()).not.toBe('a')
    await runs(6)
    expect(outcome()).toMatchObject({ verdict: 'passed', retries: 1 })
  },
)

test('one quality down is said, and the next file is none above it', async () => {
  files = [
    file(1, 'a', 1080),
    file(2, 'c', 720),
    file(3, 'd', 720),
    file(4, 'e', 1080),
  ]
  rates.e = 0.1
  const { on, runs, viewing, fails } = await playing(30)
  await runs(50)
  expect(on()).toBe('c')
  files.push(file(5, 'f', 1080))
  await runs(1)
  fails()
  await runs(1)
  expect(on()).toBe('d')
  expect(viewing.view().at).toBe('playing')
})

test('says that the source was slow when the quality is the same', async () => {
  const { on, runs, viewing } = await playing()
  for (let second = 0; second < 20 && on() === 'a'; second++) await runs(1)
  expect(on()).toBe('b')
  expect(viewing.view().pick).toBe(
    'A fonte anterior estava lenta. Tocando: Fonte 2 · 1080p',
  )
})

test('a recording never takes the place of the slow one (#4331)', async () => {
  const recordings = [file(2, 'b', 1080), file(3, 'c', 720)]
  files = [
    file(1, 'a', 1080),
    ...recordings.map((each) => ({ ...each, camera: true as const })),
  ]
  const { on, runs } = await playing()
  await runs(30)
  expect(on()).toBe('a')
  expect(Object.keys(reels)).toEqual(['a'])
})

test('why the other file did not open is told as it was', async () => {
  const { runs } = await playing()
  blind = 'b'
  await runs(16)
  const reasons = asked.flatMap(([, { trouble, reason }]) =>
    trouble === 'source' ? [reason] : [],
  )
  expect(reasons).toContain('media_decoder')
  expect(reasons).not.toContain('media_stalled')
})

test('a file of another length does not take the place of the slow one', async () => {
  files.splice(2, 0, file(4, 'd', 1080))
  lasts.b = 3500
  const { on, runs } = await playing(30)
  await runs(45)
  expect(on()).toBe('d')
  const reasons = asked.flatMap(([, { trouble, reason }]) =>
    trouble === 'source' ? [reason] : [],
  )
  expect(reasons).toEqual(['wrong_length'])
})

test.each([
  ['an aligned file reporting a shorter duration', 5000],
  ['one whose length nobody knows', NaN],
])('%s still takes the place of the slow one', async (_, seconds) => {
  lasts.b = seconds
  const { on, runs } = await playing()
  await runs(16)
  expect(on()).toBe('b')
})

test('says which quality it went down to', async () => {
  files = [file(1, 'a', 1080), file(3, 'c', 720)]
  const { on, runs, viewing } = await playing()
  for (let second = 0; second < 20 && on() === 'a'; second++) await runs(1)
  expect(viewing.view().pick).toBe(
    'A fonte de 1080p estava lenta. Tocando em 720p.',
  )
})

test('a film that breaks as another opens beside it plays again, alone', async () => {
  rates.b = 0.9
  const { on, runs, fails } = await playing()
  await runs(12)
  expect(reels.b).toBeDefined()
  rates.a = 0.5
  delete reels.b
  fails()
  await runs(3)
  expect(on()).toBe('a')
  await runs(20)
  // With room for one film only, the next files play by themselves.
  expect(on()).toBe('c')
  expect(reels.c).toBe(reels.a)
  expect(reels.b).toBe(reels.a)
})

test('a film whose source drops as another opens beside it goes on to the next one at once', async () => {
  const { on, runs, fails } = await playing()
  await runs(12)
  expect(reels.b).toBeDefined()
  fails('media_error_2')
  await vi.advanceTimersByTimeAsync(0)
  // What opens beside it has nothing to do with a connection.
  expect(on()).not.toBe('a')
})

test.each([
  ['pt-BR', 'b'],
  ['ja', 'a'],
] as const)(
  'two short waits together allow only a rescue matching the original %s',
  async (language, expected) => {
    original = [language]
    rates.a = 2
    const { on, runs, reel } = await playing()
    await runs(2)
    reel().breaks()
    await runs(4)
    reel().rate = 2
    await runs(2)
    reel().breaks()
    await runs(3.5)
    expect(Object.keys(reels)).toEqual(['a'])
    await runs(2)
    expect(on()).toBe(expected)
    expect(Object.keys(reels)).toEqual(expected === 'b' ? ['a', 'b'] : ['a'])
  },
)

test('stops during a slow change leave the rescue for those after it (#5304)', async () => {
  original = ['pt-BR']
  takes = { b: 1_000_000, c: 1_000_000 }
  const { on, runs, viewing } = await playing()
  await runs(12)
  // The change is under way, and the film stands.
  reels.a!.end = reels.a!.at
  reels.a!.rate = 0
  await runs(9)
  expect(on()).toBe('a')
  takes = {}
  // She jumps: the change is over, and none begins right after it.
  viewing.seek(48_000)
  reels.a!.end = reels.a!.at + 1
  await runs(12)
  expect(on()).toBe('b')
})

test('leaving releases the preview before the saved position comes back', async () => {
  rates.b = 0.9
  const { viewing, runs, on, reel } = await playing()
  await runs(12)
  const preview = reels.b!.video
  expect(preview.getAttribute('src')).toBe('b')
  const saving = viewing.leave()
  expect(preview.hasAttribute('src')).toBe(false)
  preview.dispatchEvent(new Event('canplay'))
  await saving
  expect(on()).toBe('a')
  expect(reel().paused).toBe(true)
})

test('pausing during a preview keeps the current file and releases the other one', async () => {
  const { viewing, runs, on } = await playing()
  await runs(12)
  const preview = reels.b!.video
  expect(preview.getAttribute('src')).toBe('b')
  viewing.pause()
  await runs(4)
  expect(preview.hasAttribute('src')).toBe(false)
  expect(on()).toBe('a')
  expect(reels.b!.heard).toBe(0)
})

test('nothing changes while paused, after a jump, or on mobile data', async () => {
  const paused = await playing()
  await paused.runs(5)
  paused.viewing.pause()
  await paused.runs(15)
  expect(paused.on()).toBe('a')
  await paused.viewing.close()
  const jumped = await playing()
  await jumped.runs(5)
  jumped.viewing.seek(50_000)
  await jumped.runs(15)
  expect(jumped.on()).toBe('a')
  await jumped.viewing.close()
  vi.stubGlobal('navigator', { connection: { type: 'cellular' } })
  const cast = await playing(20, 'chromecast')
  await cast.runs(20)
  expect(cast.on()).toBe('a')
})

test('a jump in the episode before does not hide a slow file of the next one (#5757)', async () => {
  rates = {}
  const next = { episode: 'tt9000102', season: 1, number: 2, code: 'S01E02' }
  files = files.map((f) => ({ ...f, nextEpisode: next }))
  const { on, runs, reel, viewing } = await playing()
  await runs(1)
  viewing.seek(50_000)
  files = [file(1, 'd', 1080), file(2, 'e', 1080)]
  rates = { d: 0.5 }
  viewing.next()
  await runs(1)
  expect(on()).toBe('d')
  reel().end = reel().at + 20
  await runs(18)
  expect(on()).toBe('e')
})

test('a converted file goes on giving film to whoever takes it', async () => {
  let lost: (reason: string) => void = () => {}
  const stop = vi.fn<() => void>()
  const [main, probe] = [videoPlayer(), videoPlayer()]
  document.body.append(main.video)
  const opened = probe.player.open('', 0, {
    start: (_video, _at, over) => void (lost = over),
    stop,
  })
  probe.video.dispatchEvent(new Event('canplay'))
  expect(await opened).toBeUndefined()
  main.player.promote(probe.player)
  const heard = vi.fn<(event: unknown) => void>()
  main.player.heard = heard
  expect(stop).not.toHaveBeenCalled()
  lost('media_stalled')
  expect(heard).toHaveBeenCalledWith({ failed: 'media_stalled' })
  expect(stop).toHaveBeenCalledOnce()
})

// Where this rule meets the one of a file that its provider is slow to open, or
// still prepares (#4669).
const picked = () =>
  asked.flatMap(([, { manual, expectedFile }]) =>
    manual ? [(expectedFile as string)[0]] : [],
  )

test.each([
  [
    'its provider was slow with',
    {
      error: 'no_source',
      failures: { ['b'.repeat(64)]: 'file_stalled' },
    },
  ],
  ['is still being prepared', { error: 'preparing' }],
])(
  'a file that %s gives the turn to the next one, and keeps its own in the list',
  async (_, answer) => {
    files.splice(2, 0, file(3, 'd', 1080))
    refused.b = answer
    const { on, runs, fails } = await playing(30)
    await runs(45)
    expect(on()).toBe('d')
    expect(picked()).toEqual(['b', 'd'])
    fails()
    await runs(1)
    expect(on()).toBe('b')
  },
)

test.each([
  ['a download', { toFetch: true as const }],
  ['assumed audio', { assumedAudio: true as const }],
  ['another language', { audio: ['en'] }],
])('skips %s before opening a replacement', async (_, detail) => {
  files[1] = { ...files[1]!, ...detail }
  const { on, runs } = await playing()
  await runs(16)
  expect(on()).toBe('c')
  expect(picked()).toEqual(['c'])
})

test('a preparing copy gets one more chance beside the same film', async () => {
  const videos = document.querySelectorAll('video').length
  files = files.slice(0, 2)
  refused.b = { error: 'preparing' }
  rates.a = 0.8
  const { on, runs, reel } = await playing(12)
  await runs(20)
  expect(picked()).toEqual(['b'])
  expect(on()).toBe('a')
  delete refused.b
  await runs(20)
  expect(asked.filter(([, body]) => body.list)).toHaveLength(1)
  expect(picked()).toEqual(['b', 'b'])
  expect(on()).toBe('b')
  expect(reel().at).toBeCloseTo(80, 0)
  expect(document.querySelectorAll('video')).toHaveLength(videos + 1)
})

test.each([720, 1080])(
  'a fixed 1080p handoff verifies the decoded %ip picture',
  async (height) => {
    const { player, video } = videoPlayer()
    const current = {
      detail: files[0]!,
      converts: { original: ['pt-BR'] },
    } as Found
    const next = { ...current, detail: files[1]!, audio: 'pt-BR' }
    const slow = new SlowSource({
      hers: () => ({ quality: 1080 }),
      files: () => {
        throw new Error('No new lookup')
      },
      blocked: new RestrictedFiles(),
      maxResolution: 1080,
      now: () => player.now(),
      measures: () => false,
      takes: () => {},
    })
    Object.defineProperties(video, {
      videoWidth: { value: height === 720 ? 1280 : 1920 },
      videoHeight: { value: height },
    })
    expect(slow.refusal(current, next, player, 'pt-BR')).toBe(
      height === 720 ? 'source_changed' : undefined,
    )
  },
)

test('a file of the list that breaks still has its converted version', async () => {
  const found = (letter: string) =>
    ({ detail: { fileId: letter, next: 1 }, url: letter }) as Found
  const given = [found('a'), found('b')]
  const slow = new SlowSource({
    files: () =>
      ({
        next: async () => given.shift() ?? { error: 'no_source', tried: 2 },
      }) as unknown as Sources,
    blocked: new RestrictedFiles(),
    maxResolution: 1080,
    now: () => ({ position: 0, duration: 0, playing: true }) as Playing,
    measures: () => false,
    takes: () => {},
  })
  slow.broke(found('a'), 'media_decoding')
  const next = await slow.next(new AbortController())
  expect(next).toMatchObject({ url: 'a' })
})

// With every file of the quality slow, the film goes down before it stands
// (#5304).
const fourAndOneBelow = () => [
  ...'abde'.split('').map((letter, n) => file(n + 1, letter, 1080)),
  file(5, 'c', 720),
]

test('goes one quality down before the film stands when every file of it is slow', async () => {
  files = fourAndOneBelow()
  for (const letter of 'abde') rates[letter] = 0.5
  const { on, runs, reel, viewing } = await playing(15)
  let stood = 0
  for (let look = 0; look < 120 && on() === 'a'; look++) {
    const { at } = reel()
    await runs(0.5)
    if (on() === 'a') stood += 0.5 - (reel().at - at)
  }
  expect(stood).toBe(0)
  expect(on()).toBe('c')
  expect(picked()).toEqual(['b', 'c'])
  expect(viewing.view().pick).toBe(
    'A fonte de 1080p estava lenta. Tocando em 720p.',
  )
})

test('once the account is refused no other link is asked for', async () => {
  files = [
    file(1, 'a', 1080),
    file(2, 'b', 1080),
    ...['c', 'd', 'e'].map((letter, n) => file(n + 3, letter, 720)),
  ]
  refused.c = refused.d = { error: 'invalid_key' }
  takes = { b: 10_000, c: 1000, d: 1000 }
  const { on, runs } = await playing(15)
  await runs(30)
  expect(picked()).toEqual(['b', 'c', 'd'])
  expect(on()).toBe('b')
})

test('asks for the next file while one is on trial, once', async () => {
  files = fourAndOneBelow()
  Object.assign(rates, { a: 0.85, b: 0.5 })
  const { on, runs, reel } = await playing(8)
  while (!reels.b) await runs(0.5)
  reel().rate = 1
  expect(picked()).toEqual(['b'])
  await runs(4)
  expect(reels.d).toBeUndefined()
  expect(picked()).toEqual(['b', 'd'])
  await runs(12)
  expect(on()).toBe('d')
  expect(picked()).toEqual(['b', 'd'])
})

test.each([
  ['on its way', 3000],
  ['there', 0],
])(
  'a link %s as the change is dropped is asked for again, and its file still plays',
  async (_, wait) => {
    // With none below, all of them have their turn.
    files = fourAndOneBelow().slice(0, 4)
    Object.assign(rates, { a: 0.85, b: 0.5 })
    takes.d = wait
    const { on, runs, reel, viewing } = await playing(8)
    while (!picked().includes('d')) await runs(0.5)
    // Her jump drops the change, with the link nobody opened yet.
    viewing.seek(50_000)
    await runs(4)
    // The turn comes at once now, with nothing asked for ahead of it.
    refused.b = { error: 'no_source' }
    reel().end = reel().at + 8
    await runs(60)
    expect(on()).toBe('d')
    expect(picked().filter((letter) => letter === 'd')).toHaveLength(2)
  },
)

test('a link that broke before its turn says why at once, and once', async () => {
  const change = vi.fn<(kind: string, why: object) => void>()
  const film = {
    detail: file(1, 'a', 1080),
    listed: [file(1, 'a', 1080), file(2, 'b', 1080), file(3, 'd', 720)],
  } as unknown as Found
  const reel = new Reel(0)
  let lost = 0
  const slow = new SlowSource({
    files: () =>
      ({
        pick: ({ fileId }: { fileId: string }) =>
          fileId.startsWith('d')
            ? (lost++, Promise.reject(new RangeError('never told')))
            : new Promise(() => {}),
        trouble: change,
      }) as unknown as Sources,
    blocked: new RestrictedFiles(),
    maxResolution: 1080,
    now: () =>
      ({
        position: reel.at * 1000,
        duration: 5400_000,
        playing: true,
      }) as Playing,
    measures: () => false,
    takes: () => {},
  })
  reel.rate = 0.5
  reel.end = 20
  for (let look = 0; look < 80 && !lost; look++) {
    reel.goes(true)
    await vi.advanceTimersByTimeAsync(500)
    slow.look(reel.video, film, 'pt-BR', true)
  }
  expect(lost).toBe(1)
  await vi.advanceTimersByTimeAsync(0)
  slow.cancel()
  await vi.advanceTimersByTimeAsync(0)
  expect(change).toHaveBeenCalledExactlyOnceWith('source', {
    reason: 'range_error',
  })
})

test('a link that does not come keeps no other of its quality waiting', async () => {
  files = fourAndOneBelow()
  rates.a = 0.8
  takes.b = 1_000_000
  const { on, runs } = await playing(12)
  while (!picked().length) await runs(0.5)
  // Eight seconds of silence, and those the other takes to be ready.
  await runs(13)
  expect(on()).toBe('d')
  expect(picked()).toEqual(['b', 'c', 'd'])
})

test('with no link the film goes one down before it stands', async () => {
  files = fourAndOneBelow()
  Object.assign(takes, { b: 1_000_000, d: 1_000_000, e: 1_000_000 })
  const { on, runs, reel } = await playing(15)
  let stood = 0
  for (let look = 0; look < 120 && on() === 'a'; look++) {
    const { at } = reel()
    await runs(0.5)
    if (on() === 'a') stood += 0.5 - (reel().at - at)
  }
  expect(stood).toBe(0)
  expect(on()).toBe('c')
})

test('a file that keeps up has no other of its quality asked for, however long its link took', async () => {
  files = fourAndOneBelow()
  rates.a = 0.8
  Object.assign(takes, { b: 9000, d: 1_000_000 })
  const { on, runs } = await playing(12)
  for (let look = 0; look < 80 && on() === 'a'; look++) await runs(0.5)
  expect(on()).toBe('b')
  expect(picked()).toEqual(['b', 'c', 'd'])
})

const speedsSent = () =>
  asked.filter(([a]) => a === 'resolver').map(([, body]) => body.networkSpeed)

test('the next title is asked for with the speed this one arrived at (#5448)', async () => {
  localStorage.clear()
  rates = { a: 3 }
  // One second of the film has 1 MB.
  files = files.map((f) => ({ ...f, size: 5.4e9 }))
  const first = await playing()
  Object.defineProperty(first.reel().video, 'currentSrc', {
    get: () => new URL(first.on(), document.baseURI).href,
  })
  await first.runs(12)
  expect(speedsSent()).toEqual([undefined])
  void first.viewing.close()
  await playing()
  expect(speedsSent()).toEqual([undefined, 3_000_000])
})

test('the TV browser ranks for its visible video box', async () => {
  vi.spyOn(HTMLVideoElement.prototype, 'clientWidth', 'get').mockReturnValue(
    640,
  )
  vi.spyOn(HTMLVideoElement.prototype, 'clientHeight', 'get').mockReturnValue(
    360,
  )
  await playing()
  const [, body] = asked.find(([action]) => action === 'resolver')!
  expect(body.outputResolution).toBe(480)
})

test('a Chromecast sends no speed: its first request is the one of the server (#5448)', async () => {
  new NetworkSpeeds(localStorage).saw('unknown', 'a', 3_000_000)
  await playing(20, 'chromecast')
  const [, body] = asked.find(([action]) => action === 'resolver')!
  expect(body).not.toHaveProperty('networkSpeed')
  expect(body).not.toHaveProperty('outputResolution')
})

test('a file left for being slow says what the network brings (#5448)', async () => {
  localStorage.clear()
  files = files.map((f) => ({ ...f, size: 5.4e9 }))
  const { reel, on, runs } = await playing(10)
  const url = new URL(on(), document.baseURI).href
  Object.defineProperty(reel().video, 'currentSrc', { get: () => url })
  await runs(15)
  expect(on()).toBe('b')
  expect(new NetworkSpeeds(localStorage).usual('wifi')).toBe(500_000)
})

test('the search for another file waits for the measure to be whole (#5560)', async () => {
  localStorage.clear()
  files = files.map((f) => ({ ...f, size: 5.4e9 }))
  const { reel, on, runs } = await playing(12)
  const url = new URL(on(), document.baseURI).href
  Object.defineProperty(reel().video, 'currentSrc', { get: () => url })
  // The host took a second to send the first bytes.
  reel().rate = 0
  await runs(1)
  reel().rate = 0.5
  await runs(17)
  expect(on()).toBe('b')
  expect(new NetworkSpeeds(localStorage).usual('wifi')).toBe(500_000)
})

test('the TV browser leaves a draining film on a metered connection too', async () => {
  const connection = Object.assign(new EventTarget(), { type: 'cellular' })
  vi.stubGlobal('navigator', { connection })
  files.splice(1, 1)
  const film = await playing()
  await film.runs(18)
  await waitsForTheStop(film, 'c')
  // It does not go back up there, however much arrives.
  rates.a = rates.c = film.reel().rate = 4
  await film.runs(120)
  expect(film.on()).toBe('c')
  expect(picked()).not.toContain('a')
})

test('the TV browser drops a return trial when Wi-Fi is lost', async () => {
  const connection = Object.assign(new EventTarget(), { type: 'wifi' })
  vi.stubGlobal('navigator', { connection, deviceMemory: 4 })
  files.splice(1, 1)
  const film = await playing()
  await film.runs(16)
  expect(film.on()).toBe('c')
  const first = reels.a
  rates.a = 2
  for (let i = 0; i < 60 && reels.a === first; i++) await film.runs(0.5)
  expect(reels.a).not.toBe(first)
  connection.type = 'cellular'
  connection.dispatchEvent(new Event('change'))
  await film.runs(15)
  expect(film.on()).toBe('c')
  expect(reels.a!.heard).toBe(0)
  connection.type = 'wifi'
  connection.dispatchEvent(new Event('change'))
  await film.runs(40)
  expect(film.on()).toBe('a')
})

test('protects the first Wi-Fi sample after leaving Ethernet', async () => {
  localStorage.clear()
  const connection = { type: 'ethernet' }
  vi.stubGlobal('navigator', { connection, deviceMemory: 4 })
  files.splice(1, 1)
  files = files.map((file) => ({ ...file, size: 5.4e9 }))
  const film = await playing()
  await film.runs(24)
  expect(film.on()).toBe('c')
  rates.a = 2
  const url = new URL(film.on(), document.baseURI).href
  Object.defineProperty(film.reel().video, 'currentSrc', { get: () => url })
  connection.type = 'wifi'
  await film.runs(7)
  expect(picked()).not.toContain('a')
  await film.runs(2)
  expect(new NetworkSpeeds(localStorage).usual('wifi')).toBeGreaterThan(0)
  await film.runs(25)
  expect(film.on()).toBe('a')
})

test.each([undefined, 'chromecast'] as const)(
  'lowers and restores after sustained headroom on %s',
  async (kind) => {
    vi.stubGlobal('navigator', {
      connection: { type: 'wifi' },
      deviceMemory: 4,
    })
    files.splice(1, 1)
    const film = await playing(20, kind)
    await film.runs(16)
    expect(film.on()).toBe('c')
    rates.a = 2
    await film.runs(40)
    expect(film.on()).toBe('a')
    expect(film.reel().at).toBeCloseTo(96, 0)
  },
)

test.each([undefined, 'chromecast'] as const)(
  'reconsiders a late higher file after starting low on %s',
  async (kind) => {
    files = [file(1, 'a', 720)]
    late = [...files, file(2, 'b', 1080)]
    rates.a = 2
    const film = await playing(20, kind)
    await film.runs(10)
    expect(picked()).toEqual([])
    expect(asked.filter(([, body]) => body.list)).toHaveLength(1)
    await film.runs(22)
    expect(film.on()).toBe('b')
    expect(film.reel().at).toBe(72)
    expect(picked()).toEqual(['b'])
  },
)

test.each([undefined, 'chromecast'] as const)(
  'retries a slow higher file after starting low on %s',
  async (kind) => {
    files = [file(1, 'a', 720), file(2, 'b', 1080)]
    rates = { a: 2, b: 0.4 }
    const film = await playing(20, kind)
    await film.runs(30)
    expect(film.on()).toBe('a')
    expect(picked()).toEqual(['b'])
    rates.b = 2
    await film.runs(75)
    expect(film.on()).toBe('b')
    expect(picked()).toEqual(['b', 'b'])
  },
)

test.each([undefined, 'chromecast'] as const)(
  'checks the output again while a higher preview is loading on %s',
  async (kind) => {
    files = [file(1, 'a', 720), file(2, 'b', 1080)]
    rates.a = 2
    const film = await playing(20, kind)
    for (let i = 0; i < 60 && !reels.b; i++) await film.runs(0.5)
    const probe = reels.b!.video
    vi.stubGlobal('innerWidth', 1280)
    vi.stubGlobal('innerHeight', 720)
    await film.runs(30)
    expect(film.on()).toBe('a')
    expect(probe.hasAttribute('src')).toBe(false)
  },
)

test.each([undefined, 'chromecast'] as const)(
  'a return that falls again waits ten minutes for the next one on %s',
  async (kind) => {
    files.splice(1, 1)
    const film = await playing(20, kind)
    const falls = async () => {
      film.reel().end = film.reel().at + 20
      film.reel().rate = 0.5
      await film.runs(26)
      expect(film.on()).toBe('c')
      rates.a = 2
    }
    await falls()
    await film.runs(40)
    expect(film.on()).toBe('a')
    expect(film.reel().at).toBe(106)
    await falls()
    await film.runs(540)
    expect(picked()).toEqual(['c', 'a', 'c'])
    await film.runs(100)
    expect(film.on()).toBe('a')
  },
)

test('a receiver without WebCodecs compares nothing, and its copy waits for the stop', async () => {
  read = undefined
  vi.stubGlobal('VideoDecoder', undefined)
  const film = await playing(20, 'chromecast')
  Object.defineProperty(film.reel().video, 'currentSrc', {
    value: 'https://example.invalid/a.mp4',
  })
  await film.runs(20)
  expect(picked()).toEqual(['b'])
  await waitsForTheStop(film)
})

test('Cast refuses Matroska before opening a preview even with matching evidence', async () => {
  files = files.slice(0, 2)
  files[1]!.release = 'b.H264.AAC.mkv'
  const film = await playing(20, 'chromecast')
  await film.runs(22)
  expect(picked()).toEqual(['b'])
  expect(reels.b).toBeUndefined()
  expect(film.on()).toBe('a')
})

test('resumes interrupted discovery once and ignores the cancelled response', async () => {
  files = [file(1, 'a', 720)]
  late = [...files, file(2, 'b', 1080)]
  rates.a = 2
  takes.list = 10000
  const film = await playing(20, 'chromecast')
  await film.runs(2)
  expect(asked.filter(([, body]) => body.list)).toHaveLength(1)
  film.viewing.pause()
  takes.list = 0
  film.viewing.play()
  await film.runs(40)
  expect(asked.filter(([, body]) => body.list)).toHaveLength(2)
  expect(film.on()).toBe('b')
})

test('restarts pending subtitle discovery on the promoted copy', async () => {
  captionsOn = true
  takes.legendas = 20000
  const film = await playing(20, 'chromecast')
  takes.legendas = 0
  await film.runs(16)
  expect(film.on()).toBe('b')
  expect(
    asked
      .filter(([action]) => action === 'legendas')
      .map(([, body]) => body.release),
  ).toEqual([files[0]!.release, files[1]!.release])
  expect(film.line.textContent).toBe('Aqui')
  await film.runs(6)
  expect(film.line.textContent).toBe('Aqui')
})

test.each([undefined, 'chromecast'] as const)(
  'tries another higher copy after missing evidence on %s',
  async (kind) => {
    files = [file(1, 'a', 720), file(2, 'b', 1080), file(3, 'c', 1080)]
    rates.a = 2
    read = async (video, at, signal) =>
      video.getAttribute('src') === 'b' ? null : evidence(video, at, signal)
    const film = await playing(20, kind)
    await film.runs(90)
    expect(picked()).toEqual(['b', 'c'])
    expect(film.on()).toBe('c')
  },
)

test.each([undefined, 'chromecast'] as const)(
  'skips an incompatible 720p edition and restores 1080p on %s',
  async (kind) => {
    files = [file(1, 'a', 480), file(2, 'b', 720), file(3, 'c', 1080)]
    rates.a = 2
    read = async (video, at, signal) => {
      const window = await evidence(video, at, signal)
      return window && video.getAttribute('src') === 'b'
        ? { ...window, edition: 'different' }
        : window
    }
    const film = await playing(20, kind)
    await film.runs(90)
    expect(picked()).toEqual(['b', 'c'])
    expect(film.on()).toBe('c')
    expect(film.reel().at).toBe(130)
  },
)

test.each([undefined, 'chromecast'] as const)(
  'retries a timed-out 720p copy after 1080p is refused on %s',
  async (kind) => {
    files = [file(1, 'a', 480), file(2, 'b', 720), file(3, 'c', 1080)]
    rates.a = 2
    takes.b = 1_000_000
    refused.c = { error: 'no_source' }
    const film = await playing(20, kind)
    await film.runs(35)
    takes.b = 0
    await film.runs(100)
    expect(picked()).toEqual(['b', 'c', 'b'])
    expect(film.on()).toBe('b')
    expect(film.reel().at).toBe(175)
  },
)

test('a receiver that runs out of buffer during preparation resumes the paused copy', async () => {
  const film = await playing(20, 'chromecast')
  await film.runs(12)
  const at = film.reel().at
  film.reel().breaks()
  await film.runs(6)
  expect(film.on()).toBe('b')
  expect(film.reel().paused).toBe(false)
  expect(film.reel().at).toBeGreaterThan(at)
})

test.each([undefined, 'chromecast'] as const)(
  'a copy of another edition waits for the stop on %s',
  async (kind) => {
    read = async (video, at, signal) => {
      const window = await evidence(video, at, signal)
      return window && video.getAttribute('src') === 'b'
        ? { ...window, edition: 'different' }
        : window
    }
    const film = await playing(20, kind)
    await film.runs(32)
    expect(picked()).toEqual(['b'])
    await waitsForTheStop(film)
  },
)

test('never promotes a higher file that decodes at the same resolution', async () => {
  files = [file(1, 'a', 720), file(2, 'b', 1080)]
  rates.a = 2
  const film = await playing(20, 'chromecast')
  for (let i = 0; i < 60 && !reels.b; i++) await film.runs(0.5)
  Object.defineProperties(reels.b!.video, {
    videoWidth: { value: 1280 },
    videoHeight: { value: 720 },
  })
  await film.runs(30)
  expect(film.on()).toBe('a')
})

test.each([undefined, 2])(
  'a receiver with %s GiB keeps only the link, and opens it once the film stands',
  async (deviceMemory) => {
    vi.stubGlobal('navigator', { connection: { type: 'wifi' }, deviceMemory })
    const film = await playing(20, 'chromecast')
    await film.runs(20)
    expect(picked()).toEqual(['b'])
    expect(reels.b).toBeUndefined()
    expect(film.on()).toBe('a')
    film.reel().breaks()
    await film.runs(6)
    expect(film.on()).toBe('b')
    expect(picked()).toEqual(['b'])
  },
)

test.each([
  [1, 'b'],
  [2, 'c'],
])(
  'the kept link that expired %i times is asked for once more, and %s plays (#6252)',
  async (times, plays) => {
    vi.stubGlobal('navigator', {
      connection: { type: 'wifi' },
      deviceMemory: 2,
    })
    const film = await playing(20, 'chromecast')
    await film.runs(20)
    expires.b = times
    film.reel().breaks()
    await film.runs(8)
    expect(film.on()).toBe(plays)
    expect(picked()).toEqual(['b', 'b'])
    const body = asked.filter(
      ([action, told]) => action === 'desfecho' && told.played === false,
    )
    // Only a file that fails by a new link too counts as one that failed.
    expect(body).toHaveLength(times - 1)
  },
)

test('the link of a copy that waits for the stop expires: another is asked for once (#6252)', async () => {
  candidate = undefined
  files = [file(1, 'a', 1080), file(2, 'b', 1080)]
  rates.a = 0.9
  const film = await playing(8)
  for (let second = 0; second < 50; second++) {
    const copy = reels.b
    // It is of no more use each time that it is ready.
    if (copy?.video.preload === 'metadata') {
      delete reels.b
      Object.defineProperty(copy.video, 'error', { value: { code: 2 } })
      copy.video.dispatchEvent(new Event('error'))
    }
    await film.runs(1)
  }
  expect(film.on()).toBe('a')
  expect(picked()).toEqual(['b', 'b'])
})

test.each(['pause', 'jump'])(
  'on a network she pays for, a %s as the only copy opens does not use it up (#6252)',
  async (does) => {
    vi.stubGlobal('navigator', { connection: { type: 'cellular' } })
    files = [file(1, 'a', 1080), file(3, 'c', 720)]
    const film = await playing(60)
    let times = 0
    for (let look = 0; look < 400 && film.on() === 'a'; look++) {
      if (reels.c && times < 3) {
        times++
        delete reels.c
        if (does === 'pause') {
          film.viewing.pause()
          await film.runs(2)
          film.viewing.play()
        } else film.viewing.seek(film.viewing.now().position + 1000)
      }
      await film.runs(0.5)
    }
    expect(times).toBe(3)
    expect(film.on()).toBe('c')
  },
)

test('a film file that she picked stays alone when it opens again and says nothing (#6333)', async () => {
  limit = 1080
  const film = await playing(60, 'chromecast')
  void film.viewing.select('source', 2)
  await film.runs(3)
  expect(film.on()).toBe('b')
  const before = asked.length
  mute = 'b'
  film.fails('media_error_2')
  await film.runs(8)
  // The queue gives it again, with another link.
  const links = asked.slice(before).filter(([action]) => action === 'resolver')
  expect(links).toHaveLength(1)
  expect(film.on()).toBe('b')
  expect(reels.c).toBeUndefined()
})

test('the 1080p that an add-on brings late opens beside a silent 4K (#6333)', async () => {
  files = [file(1, 'a', 2160)]
  late = [...files, file(2, 'b', 720), file(3, 'c', 1080)]
  mute = 'a'
  const film = await playing()
  await film.runs(2.5)
  expect(asked.filter(([, { list }]) => list)).toHaveLength(0)
  await film.runs(1.5)
  expect(film.on()).toBe('c')
  expect(picked()).toEqual(['c'])
})

/** How many links were asked for, by name or as the next of the queue. */
const links = () =>
  asked.filter(([action, { list }]) => action === 'resolver' && !list).length

test('beside a silent file, a 1080p that broke before is not asked for again (#6333)', async () => {
  files = [file(1, 'a', 1080), file(2, 'b', 720), file(3, 'c', 1080)]
  const film = await playing()
  for (let second = 0; second < 30 && film.on() === 'a'; second++)
    await film.runs(1)
  expect(film.on()).toBe('c')
  mute = 'b'
  film.fails('media_error_2')
  await film.runs(1)
  expect(film.on()).toBe('b')
  const before = links()
  await film.runs(6)
  expect(film.on()).toBe('b')
  expect(links()).toBe(before)
})

test.each([
  ['little memory', { deviceMemory: 2 }],
  ['data saving', { deviceMemory: 4, connection: { saveData: true } }],
])(
  'a TV browser with %s opens nothing beside a silent 4K (#6333)',
  async (_, device) => {
    vi.stubGlobal('navigator', device)
    files = [file(1, 'a', 2160), file(2, 'b', 1080)]
    mute = 'a'
    const film = await playing()
    await film.runs(6)
    expect(links()).toBe(1)
    expect(Object.keys(reels)).toEqual(['a'])
  },
)

test.each([
  ['cellular', 1, 'a'],
  ['wifi', 2, 'b'],
])(
  'on %s, beside a silent 720p of a film on the TV (#6344)',
  async (type, asks, plays) => {
    vi.stubGlobal('navigator', { connection: { type }, deviceMemory: 4 })
    files = [file(1, 'a', 720), file(2, 'b', 1080)]
    mute = 'a'
    const film = await playing()
    await film.runs(6)
    expect(links()).toBe(asks)
    expect(film.on()).toBe(plays)
  },
)

test.each(['the page', 'the converter'])(
  'a 1080p that %s knows to be refused is not asked for beside another file (#6344)',
  async (who) => {
    files = [file(1, 'a', 2160), file(2, 'b', 1080), file(3, 'c', 1080)]
    const id = files[1]!.fileId
    const memory = conversionMemory()
    if (who === 'the converter')
      memory.remember(id, { restricted: () => true } as never, 'download')
    const sources = titleSources(
      async (action, body) => {
        asked.push([action, body as Body])
        return answers[action]?.(body as Body) ?? { status: 204, body: null }
      },
      {
        audio: 'pt-BR',
        fallback: 'en',
        capabilities: {},
        memory,
        restricted: new Set(who === 'the page' ? [id] : []),
      },
    )
    const first = await sources.next()
    if ('error' in first) throw new Error('Expected a file')
    const other = await sources.beside!(
      first,
      new AbortController(),
      () => true,
    )
    expect(other).toMatchObject({ url: 'c' })
    expect(links()).toBe(2)
  },
)

test('a 1080p to download that an add-on brings late is not asked for (#6333)', async () => {
  files = [file(1, 'a', 2160)]
  late = [...files, { ...file(2, 'b', 1080), toFetch: true }]
  mute = 'a'
  const film = await playing()
  await film.runs(6)
  expect(film.on()).toBe('a')
  expect(links()).toBe(1)
})

test('with every other file broken the slow one plays again, by a new link (#6252)', async () => {
  files = [file(1, 'a', 1080), file(2, 'b', 1080)]
  const film = await playing()
  await film.runs(16)
  expect(film.on()).toBe('b')
  film.fails('media_error_2')
  await film.runs(3)
  expect(film.on()).toBe('a')
  expect(picked()).toEqual(['b', 'a'])
})

test('a receiver that saves data still gets a copy ready, and compares nothing', async () => {
  vi.stubGlobal('navigator', {
    connection: { type: 'wifi', saveData: true },
    deviceMemory: 4,
  })
  read = vi.fn<ReadAlignment>(evidence)
  const film = await playing(20, 'chromecast')
  await film.runs(20)
  expect(read).not.toHaveBeenCalled()
  await waitsForTheStop(film)
})

test('a quality that stays slow is tried again less and less often', async () => {
  vi.stubGlobal('navigator', {
    connection: { type: 'wifi' },
    deviceMemory: 4,
  })
  files.splice(1, 1)
  const film = await playing()
  await film.runs(16)
  expect(film.on()).toBe('c')
  rates.a = 0.5
  const opened: number[] = []
  let last = reels.a
  for (let look = 0; look < 600; look++) {
    await film.runs(0.5)
    if (reels.a !== last) opened.push(look / 2)
    last = reels.a
  }
  expect(film.on()).toBe('c')
  const waits = opened.slice(1).map((at, i) => at - opened[i]!)
  expect(opened.length).toBeGreaterThan(1)
  expect(opened.length).toBeLessThanOrEqual(6)
  expect(waits).toEqual(waits.toSorted((a, b) => a - b))
  expect(new Set(waits).size).toBe(waits.length)
  // Six tries beside the same film are all: a better network counts from there.
  rates.a = 2
  await film.runs(200)
  expect(film.on()).toBe('c')
})

test.each([10, 30, 60])(
  'a return that holds for %i s and falls again changes no more than before',
  async (good) => {
    vi.stubGlobal('navigator', {
      connection: { type: 'wifi' },
      deviceMemory: 4,
    })
    files.splice(1, 1)
    const film = await playing()
    rates.a = 2
    let changes = 0
    let on = film.on()
    let since = 0
    for (let look = 0; look < 1200; look++) {
      await film.runs(0.5)
      if (film.on() !== on) {
        changes++
        on = film.on()
        since = look
      }
      if (on === 'a' && changes && look - since >= good * 2)
        film.reel().rate = 0.5
    }
    expect(changes).toBe(3)
    expect(on).toBe('c')
    for (let i = 0; i < 1400 && film.on() === 'c'; i++) await film.runs(0.5)
    expect(film.on()).toBe('a')
  },
)

test('below the quality she picked a link gets ready, and plays once the film stops (#6253)', async () => {
  const film = {
    detail: file(1, 'a', 1080),
    listed: [file(1, 'a', 1080), file(2, 'c', 720)],
  } as unknown as Found
  const reel = new Reel(0.5)
  reel.end = 20
  const pick = vi.fn<Sources['pick']>(() => new Promise(() => {}))
  const takes = vi.fn<() => void>()
  const slow = new SlowSource({
    files: () => ({ pick }) as unknown as Sources,
    blocked: new RestrictedFiles(),
    hers: () => ({ quality: 1080 }),
    maxResolution: 1080,
    now: () =>
      ({
        position: reel.at * 1000,
        duration: 5400_000,
        playing: true,
      }) as Playing,
    measures: () => false,
    takes,
  })
  for (let i = 0; i < 60; i++) {
    reel.goes(true)
    await vi.advanceTimersByTimeAsync(500)
    slow.look(reel.video, film, 'pt-BR', true)
  }
  expect(pick.mock.calls.map(([{ resolution }]) => resolution)).toEqual([720])
  expect(takes).not.toHaveBeenCalled()
})

test.each(['cut', 'audio', 'shifted', undefined] as const)(
  'with no proof the film goes on, and the copy plays when it stops (%s)',
  async (control) => {
    candidate = control
    files = files.slice(0, 2)
    const film = await playing(20, 'chromecast')
    await film.runs(20)
    expect(film.reel().at).toBe(60)
    expect(reels.b!.heard).toBe(0)
    await waitsForTheStop(film)
  },
)

test.each([undefined, 'chromecast'] as const)(
  'keeps timed captions and one progress writer through both changes on %s',
  async (kind) => {
    captionsOn = true
    files.splice(1, 1)
    const film = await playing(20, kind)
    film.viewing.subtitles(1)
    await film.runs(16)
    expect(film.line.textContent).toBe('Aqui')
    expect(film.on()).toBe('c')
    expect(film.reel().video.muted).toBe(false)
    expect(film.reel().at).toBe(56)
    rates.a = 2
    await film.runs(40)
    expect(film.on()).toBe('a')
    expect(film.reel().at).toBe(96)
    expect(film.line.textContent).toBe('Aqui')
    expect(film.reel().video.muted).toBe(false)
    await film.viewing.close()
    const writes = asked.flatMap(([action, body]) =>
      action === 'posicao' && 'position' in body ? [body.position] : [],
    )
    expect(writes.at(-1)).toBe(96_000)
    expect(new Set(writes).size).toBe(writes.length)
  },
)

test('an explicit subtitle change cancels the muted preview even if undone', async () => {
  captionsOn = true
  const film = await playing(20, 'chromecast')
  film.viewing.subtitles(1)
  await film.runs(12)
  const preview = reels.b!.video
  film.viewing.subtitles(0)
  film.viewing.subtitles(1)
  await film.runs(4)
  expect(preview.hasAttribute('src')).toBe(false)
  expect(film.on()).toBe('a')
})

test('inactive hidden tracks do not turn captions back on', async () => {
  captionsOn = true
  const film = await playing()
  film.viewing.subtitles(0)
  await film.runs(16)
  expect(film.line.textContent).toBe('')
  expect(film.on()).toBe('b')
})

test('a shifted active caption prevents promotion', async () => {
  captionsOn = true
  candidate = 'captions'
  const film = await playing()
  film.viewing.subtitles(1)
  await film.runs(20)
  expect(film.line.textContent).toBe('Aqui')
  expect(film.on()).toBe('a')
})

test('a preview that never presents the matching frame stays silent', async () => {
  behind = true
  const film = await playing()
  await film.runs(20)
  expect(film.on()).toBe('a')
  expect(reels.b!.heard).toBe(0)
})

test.each(['pause', 'seek', 'close'] as const)(
  'discards late evidence after %s',
  async (action) => {
    const gate = Promise.withResolvers<void>()
    let pending: AbortSignal | undefined
    read = async (video, at, signal) => {
      pending = signal
      await gate.promise
      return evidence(video, at, signal)
    }
    const film = await playing(20, 'chromecast')
    for (let i = 0; !pending && i < 40; i++) await film.runs(0.5)
    expect(pending?.aborted).toBe(false)
    if (action === 'seek') film.viewing.seek(75_000)
    else await film.viewing[action]()
    expect(pending?.aborted).toBe(true)
    gate.resolve()
    await film.runs(1)
    expect(reels.b!.video.hasAttribute('src')).toBe(false)
    expect(reels.b!.heard).toBe(0)
    expect(film.on()).toBe(action === 'close' ? null : 'a')
  },
)

test('a failed preview cannot take sound or progress after its first frame', async () => {
  files = files.slice(0, 2)
  const { on, runs } = await playing()
  await runs(12)
  expect(on()).toBe('a')
  expect(reels.b!.paused).toBe(true)
  Object.defineProperty(reels.b!.video, 'error', { value: { code: 3 } })
  await runs(1)
  expect(on()).toBe('a')
  expect(reels.a!.paused).toBe(false)
  expect(reels.b!.heard).toBe(0)
  expect(asked.some(([, body]) => body.reason === 'media_decoding')).toBe(true)
})

test('a film heard in a dub is compared with nothing', async () => {
  const seen = vi.fn<ReadAlignment>(evidence)
  read = seen
  const film = await playing(20, 'chromecast')
  Object.assign(film.reel().video, {
    audioTracks: [{ enabled: true, language: 'en' }],
  })
  await film.runs(20)
  expect(seen).not.toHaveBeenCalled()
  await waitsForTheStop(film)
})

test('the selected track overrides the advertised original at handoff', async () => {
  const { on, runs } = await playing()
  await runs(12)
  Object.assign(reels.b!.video, {
    audioTracks: [{ enabled: true, language: 'en' }],
  })
  await runs(4)
  expect(on()).toBe('a')
  expect(reels.b!.heard).toBe(0)
})

test.each(['cellular', 'unknown', 'none'])(
  'on %s nothing is compared, and the copy waits for the stop',
  async (type) => {
    vi.stubGlobal('navigator', { connection: { type }, deviceMemory: 4 })
    const seen = vi.fn<ReadAlignment>(evidence)
    read = seen
    const film = await playing()
    await film.runs(18)
    expect(picked()).toEqual(['b'])
    expect(seen).not.toHaveBeenCalled()
    await waitsForTheStop(film)
  },
)

test('a receiver ends a comparison when Wi-Fi is lost, and keeps the copy', async () => {
  const connection = Object.assign(new EventTarget(), { type: 'wifi' })
  vi.stubGlobal('navigator', { connection, deviceMemory: 4 })
  let pending: AbortSignal | undefined
  read = (_, __, signal) => {
    pending = signal
    return new Promise(() => {})
  }
  const film = await playing(20, 'chromecast')
  for (let i = 0; !pending && i < 40; i++) await film.runs(0.5)
  connection.type = 'cellular'
  connection.dispatchEvent(new Event('change'))
  expect(pending?.aborted).toBe(true)
  await film.runs(2)
  await waitsForTheStop(film)
})

test('a film in a dub goes on in the same dub, once it stops', async () => {
  original = ['ja']
  files.splice(1, 0, { ...file(4, 'd', 1080), audio: ['ja'] })
  const film = await playing()
  await film.runs(16)
  expect(picked()).toEqual(['b'])
  await waitsForTheStop(film)
})

test('a selected track with no language takes over (#5868)', async () => {
  files[1] = { ...files[1]!, audioEvidence: 'advertised' as 'confirmed' }
  const { on, runs } = await playing()
  await runs(12)
  Object.assign(reels.b!.video, {
    audioTracks: [{ enabled: true, language: '' }],
  })
  await runs(4)
  expect(on()).toBe('b')
})

function packResponses(hash: string, sole?: string) {
  const links = [
    'https://real-debrid.com/d/neighbor',
    'https://real-debrid.com/d/right',
  ]
  const opened: string[] = []
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    if (input.includes('/info/'))
      return Response.json({
        status: 'downloaded',
        files: (sole ? [sole] : ['Show.S01E04.mkv', 'Show.S01E05.mkv']).map(
          (name, i) => ({
            id: i + 1,
            path: '/' + name,
            selected: 1,
            duration: 1440,
          }),
        ),
        links: sole ? [links[sole === 'Show.S01E05.mkv' ? 1 : 0]] : links, // Only the identified episode carries the right bytes.
      })
    if (input.includes('/unrestrict/')) {
      const link = (init.body as URLSearchParams).get('link')!
      opened.push(link)
      return Response.json({
        download:
          link === links[1]
            ? 'https://cdn.example/right.mp4'
            : 'https://cdn.example/neighbor.mp4',
      })
    }
    if (input.endsWith('/addMagnet')) return Response.json({ id: 'pack' })
    return Response.json([{ id: 'pack', hash, status: 'downloaded' }])
  })

  return { links, opened }
}

async function openEpisode(
  index: number | undefined,
  filename?: string,
  sole?: string,
) {
  forgetAddonAnswers()
  const hash = 'e'.repeat(40)
  const source = {
    hash,
    index,
    filename,
    addons: ['pack'],
    audio: ['pt-BR'],
    resolution: 1080,
    seeds: 10,
  }
  const media = { film: 'tt9000101', season: 1, episode: 5, from: 0 }
  const neighbor = { ...source, index: 0, filename: 'Show.S01E04.mkv' }
  const providers = [{ name: 'pack', streams: async () => [neighbor, source] }]
  const listing = await discoverUntil(
    media,
    new AbortController().signal,
    providers,
  )
  // A rejected neighbor can still be requested with its stale id.
  const fileId = playbackFile(listing.streams[0] ?? source)
  const { links, opened } = packResponses(hash, sole)
  const result = await resolveAddon(
    media,
    'fixture',
    {
      expectedFile: fileId,
      failedFiles: new Set(),
      step: true,
      language: 'pt-BR',
    },
    async () => null,
    providers,
  )
  if (result instanceof Response)
    throw new Error('Unexpected authorization response')

  return { opened, links, result, fileId, slot: sole ? 0 : 1 }
}

function episodeAnswer(
  result: Awaited<ReturnType<typeof openEpisode>>['result'],
  fileId: string,
) {
  files = [file(1, 'a', 1080), { ...file(2, 'b', 1080), fileId }]
  return result.error
    ? { status: 404, body: result }
    : {
        status: 200,
        body: {
          ...files[1],
          fileId: result.fileId,
          url: result.url,
          sourceDetails: files,
        },
      }
}

function heard(url: string) {
  return reels[url]?.heard ?? 0
}

test.each([
  {
    index: 0,
    filename: undefined,
    sole: 'Show.S01E04/Show.S01E05.mkv',
    accepted: false,
  },
  {
    index: 0,
    filename: 'Show.S01E05.mkv',
    sole: 'Unknown.mkv',
    accepted: false,
  },
  { index: 1, filename: undefined, accepted: true },
  {
    index: undefined,
    filename: undefined,
    sole: 'Unknown.mkv',
    accepted: false,
  },
  { index: 0, filename: undefined, sole: 'Unknown.mkv', accepted: false },
  {
    index: 0,
    filename: 'Show.S01E05.mkv',
    sole: 'Show.S01E04.mkv',
    accepted: false,
  },
  { index: 0, filename: undefined, sole: 'Show.S01E04.mkv', accepted: false },
  {
    index: 0,
    filename: undefined,
    sole: 'Show.S01E04.S01E05.mkv',
    accepted: false,
  },
  { index: 0, filename: undefined, sole: 'Show.S01E05.mkv', accepted: true },
  { index: undefined, filename: undefined, accepted: true },
  { index: undefined, filename: 'Show.S01E04.mkv', accepted: false },
  { index: 0, filename: undefined, accepted: true },
  { index: undefined, filename: 'Show.S01E05.mkv', accepted: true },
  { index: 0, filename: 'Show.S01E05.mkv', accepted: true },
  { index: 0, filename: 'Show.S01E04.mkv', accepted: false },
  { index: 1, filename: 'Show.S01E05.mkv', accepted: true },
])(
  '1440 s episodes in a pack, listed position $index and file $filename (sole $sole)',
  async ({ index, filename, accepted, sole }) => {
    const { opened, links, result, fileId, slot } = await openEpisode(
      index,
      filename,
      sole,
    )
    const answer = episodeAnswer(result, fileId)
    const right = 'https://cdn.example/right.mp4'
    const neighbor = 'https://cdn.example/neighbor.mp4'
    lasts.a = lasts[right] = lasts[neighbor] = 1440
    const { on, runs, viewing } = await playing(20, undefined, {
      fileId,
      answer,
    })
    await runs(16)
    expect(
      asked.some(
        ([action, body]) =>
          action === 'resolver' && body.expectedFile === fileId,
      ),
    ).toBe(true)
    expect(on()).toBe(accepted ? right : 'a')
    expect(heard(neighbor)).toBe(0)
    expect(reels.a!.paused).toBe(accepted)
    expect(heard(right) > 0).toBe(accepted)
    expect(opened).toEqual(accepted ? [links[1]] : [])
    expect(result.file?.fileIdx).toBe(accepted ? slot : undefined)
    if (accepted) {
      reels.a!.at = 900
      reels.a!.video.dispatchEvent(new Event('timeupdate'))
    }
    await viewing.close()
    expect(
      asked.flatMap(([action, body]) =>
        action === 'posicao' && 'position' in body ? [body.position] : [],
      ),
    ).toEqual([56000])
  },
)

type Session = {
  rate: number
  held: number
  /** Nothing of the film arrives after this second. */
  stops: number
  copies: { height: number; rate: number; link: number }[]
  /** What the connection says: a new estimate of the same one at every five
   * seconds, or once another kind. */
  network?: 'estimate' | 'ethernet' | 'cellular'
  turns: number
  refuses: number
  pauses?: number
  jumps?: number
}

function session(seed: number): Session {
  let state = seed * 7919 + 6282
  const one = <T>(among: readonly T[]) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0
    return among[Math.floor((state / 2 ** 32) * among.length)]!
  }
  const times = Array.from({ length: 16 }, (_, i) => 10 + 5 * i)
  return {
    rate: one([0.5, 0.7, 0.9]),
    held: one([8, 12, 20, 30]),
    stops: one([...times, Infinity]),
    copies: Array.from({ length: one([1, 2, 3]) }, () => ({
      height: one([1080, 720, 720, 480]),
      rate: one([2, 2, 4, 0.4]),
      link: one([0, 0, 3, 8]),
    })),
    network: one([undefined, 'estimate', 'estimate', 'ethernet', 'cellular']),
    turns: one(times),
    refuses: one([0, 0, 1]),
    pauses: one([undefined, undefined, undefined, one(times)]),
    jumps: one([undefined, undefined, undefined, one(times)]),
  }
}

/** For how many seconds of two minutes the film stands, though it is to play. */
async function stands(given: Session) {
  const letters = ['b', 'd', 'e']
  const connection = Object.assign(new EventTarget(), { type: 'wifi' })
  vi.stubGlobal('navigator', { connection, deviceMemory: 4 })
  localStorage.clear()
  document.body.replaceChildren()
  reels = {}
  asked = []
  files = [
    file(1, 'a', 1080),
    ...given.copies.map(({ height }, i) => file(i + 2, letters[i]!, height)),
  ]
  const each = (value: (copy: Session['copies'][number]) => number) =>
    Object.fromEntries(
      given.copies.map((copy, i) => [letters[i]!, value(copy)]),
    )
  rates = { a: given.rate, ...each(({ rate }) => rate) }
  takes = each(({ link }) => link * 1000)
  refuses = each(() => given.refuses)
  const film = await playing(given.held)
  const first = reels.a!
  let stood = 0
  const on = ['a']
  for (let look = 0; look < 240; look++) {
    const now = look / 2
    if (now >= given.stops) first.rate = 0
    if (given.network === 'estimate' ? now % 5 === 0 : now === given.turns) {
      if (given.network && given.network !== 'estimate')
        connection.type = given.network
      if (given.network) connection.dispatchEvent(new Event('change'))
    }
    if (now === given.pauses) film.viewing.pause()
    if (now === (given.pauses ?? NaN) + 10) film.viewing.play()
    if (now === given.jumps) film.viewing.seek((film.reel().at + 30) * 1000)
    const paused = now >= (given.pauses ?? NaN) && now < given.pauses! + 10
    const before = film.reel()
    const { at } = before
    await film.runs(0.5)
    if (!paused && film.reel() === before)
      stood += Math.max(0, 0.5 - (before.at - at))
    if (film.on() !== on.at(-1)) on.push(film.on())
  }
  await film.viewing.close()
  return { stood, on: on.join('') }
}

/** For how many seconds each of them stood with the sources of fcf2ab627. */
const STOOD_BEFORE =
  `0 7 40.5 105 0 0 95 0 0 58 0 0 0 106 13 0 108 0 0 12 108.5 86 0 0
107 15.5 78.5 98 106 0 104 3.9 63.5 0 4.5 106.5 0 105 86 0 0 0
52.5 0 0 0 64.5 106 0 0 98.5 51 0 58 56 0 0 95 5 0 0 108 0 79.5 93
3 0 0 51.5 0 0 91 0 102.5 0 0 95 0 100 0 53 72.5 87 0 48 9 90 66.5
0 0`
    .split(/\s+/)
    .map(Number)
/** Where it stands longer, each with what it costs. A session that joins or
 * leaves this list fails the test. */
const STANDS_LONGER: string[] = []

test('on a TV a slow film stands no longer than before, whatever the network says (#6251)', async () => {
  const longer: string[] = []
  for (const [i, before] of STOOD_BEFORE.entries()) {
    const given = session(i + 1)
    const { stood, on } = await stands(given)
    if (stood > before + 1)
      longer.push(`${i + 1}: ${before} s, now ${stood.toFixed(1)} s in ${on}`)
  }
  expect(longer).toEqual(STANDS_LONGER)
}, 60_000)

test.each([0, 3, 8])(
  'at half the speed a TV leaves the film though the network says a new estimate every five seconds, with links of %i s (#6251)',
  async (link) => {
    const { stood, on } = await stands({
      rate: 0.5,
      held: 20,
      stops: Infinity,
      copies: [{ height: 720, rate: 2, link }],
      network: 'estimate',
      turns: 0,
      refuses: 0,
    })
    expect(on).toBe('ab')
    expect(stood).toBe(0)
  },
)

test.each([
  [600, 7],
  [900, 8],
])(
  'in %i s a TV opens a better file that stays slow %i times at most (#6251)',
  async (seconds, times) => {
    vi.stubGlobal('navigator', {
      connection: { type: 'wifi' },
      deviceMemory: 4,
    })
    files.splice(1, 1)
    const film = await playing()
    await film.runs(16)
    expect(film.on()).toBe('c')
    asked = []
    await film.runs(seconds)
    expect(film.on()).toBe('c')
    expect(
      picked().filter((letter) => letter === 'a').length,
    ).toBeLessThanOrEqual(times)
  },
)
