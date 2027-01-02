// @vitest-environment happy-dom
// The exact quality she picks for a title (#3652): what the play asks for,
// what it goes on to when that quality fails, and what is kept of it.
import {
  fragmentLoading,
  awaitsSegment,
  playlistReading,
  readBy,
} from '@filmes/finder/media-reading'
import { HlsJsVideo, type HlsJsAdapter } from '@videojs/react/media/hlsjs-video'
import { usePlayer, type FilmPlayerProps } from '@filmes/finder/web-player'
import {
  act,
  cleanup,
  renderHook,
  render,
  screen,
  fireEvent,
} from '@testing-library/react'
import { describe, afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { setAside } from '../../../packages/finder/set-aside-files.ts'
import { guardSegments, usePlaylistRef } from './episode-loader'
import { filmingVideo } from './filming-video.fixture'
import { PlayingFailure } from './player-failure'
import { film } from './film-props.fixture'

type Body = Record<string, unknown>
type File = {
  next: number
  fileId: string
  resolution: number
  audio: string[]
  assumedAudio?: boolean
  toFetch?: boolean
  ambiguousAudio?: boolean
  camera?: boolean
  unplayable?: boolean
}

const id = (letter: string) => letter.repeat(64)
const file = (
  next: number,
  letter: string,
  resolution: number,
  audio = ['pt-BR'],
): File => ({ next, fileId: id(letter), resolution, audio })

let originalAudio: string[] | undefined
let files: File[]
/** What the server gives for an automatic play. */
let first: string
let broken: Set<string>
let asked: Body[]
let held: Promise<void> | undefined
let remaining: number | undefined

beforeEach(() => {
  localStorage.clear()
  originalAudio = undefined
  files = [
    file(1, 'a', 1080),
    file(2, 'b', 1080),
    file(3, 'c', 720),
    file(4, 'd', 720),
    file(5, 'e', 2160, ['en']),
  ]
  first = id('a')
  broken = new Set()
  asked = []
  held = undefined
  remaining = undefined
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!url.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [1] })
    const body = JSON.parse(init.body as string) as Body
    asked.push(body)
    await held
    const wanted = (body.expectedFile as string | undefined) ?? first
    const found = files.find((f) => f.fileId === wanted)!
    if (broken.has(wanted))
      return Response.json({ error: 'no_source' }, { status: 404 })
    return Response.json({
      ...found,
      originalAudio,
      remaining,
      url: 'https://link.example/' + found.fileId[0],
      sources: files.map((f) => f.next),
      sourceDetails: files,
    })
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const at = (episode: number): FilmPlayerProps => ({
  ...film,
  film: 'tt9000600',
  profile: { ...film.profile, maxResolution: 2160 },
  episode: {
    episodeId: 'tt900060' + episode,
    season: 1,
    episode,
    code: 'T1E' + episode,
  },
  idle: true,
})
const open = (props = at(1)) =>
  renderHook(() => usePlayer(props, () => {})).result
/** She picks a quality while the film plays, and the file found for it shows a
 * picture. */
async function choose(
  player: ReturnType<typeof open>,
  height?: number,
  marked?: string,
) {
  await act(async () => void player.current.chooseQuality(height, marked))
  await ready(player)
}
const ready = (player: ReturnType<typeof open>) =>
  act(async () => {
    const preview = player.current.replacement
    const height =
      files.find((file) => file.fileId === preview?.source.fileId)
        ?.resolution ?? 0
    const video = document.createElement('video')
    Object.defineProperties(video, {
      videoWidth: { value: Math.round((height * 16) / 9) },
      videoHeight: { value: height },
    })
    preview?.check(video)
  })
const letters = (bodies: Body[]) =>
  bodies.map((b) => (b.expectedFile as string | undefined)?.[0])

/** What a Motor says of an episode that is not the one asked for. */
const LIES: Record<string, Body> = {
  stale: { session: 'old' },
  'wrong episode': { episode: 'other' },
  'wrong audio': { language: 'pt' },
  duplicate: { variants: ['low', 'low'] },
  embedded: { subtitles: 'embedded' },
}
it.each([
  'aligned',
  'stale',
  'wrong episode',
  'wrong audio',
  'duplicate',
  'embedded',
])('binds only the current Motor proof (%s)', async (kind) => {
  vi.stubGlobal('MediaSource', { isTypeSupported: () => true })
  const resolver = fetch
  const endpoint = 'http://127.0.0.1:11471/filmes'
  const calls: string[] = []
  const leases: string[] = []
  originalAudio = ['en']
  files = [file(1, 'a', 720, ['en'])]
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url === endpoint)
      return Response.json({
        service: 'filmes-motor',
        ready: true,
        remux: true,
        episodes: true,
      })
    if (url.startsWith(endpoint + '/episodes/')) {
      leases.push(init.method ?? 'GET')
      return new Response(null, { status: 204 })
    }
    if (url === endpoint + '/episodes') {
      if (typeof init.body !== 'string') throw Error('expected JSON body')
      const request = JSON.parse(init.body) as Body
      calls.push(String(request.language))
      return Response.json({
        ...request,
        id: 'A'.repeat(26),
        manifest: '#EXTM3U\n',
        height: 720,
        track: 1,
        duration: 32,
        variants: ['low', 'high'],
        audio: 'audio',
        subtitles: 'external-or-off',
        timeline: 'input/0/1/1000/0',
        edits: 'identity:0-32/step:8',
        ...LIES[kind],
      })
    }
    const answer = await resolver(url, init)
    if (!url.endsWith('resolver')) return answer
    return Response.json({
      ...((await answer.json()) as Body),
      remux: true,
      episodeRenditions: [{ uri: 'untrusted' }],
    })
  })
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const props = at(1)
  const player = open({
    ...props,
    profile: { ...props.profile, preferredAudioLanguage: 'original' },
  })
  await act(() => player.current.play(0))
  const source = player.current.source
  expect(source?.url).toContain('/hlsv2/')
  expect(calls).toEqual(['en'])
  const controller = new AbortController()
  const adapted = await source?.prepareEpisode?.(controller.signal)
  expect(calls).toEqual(['en'])
  const root = endpoint + '/episodes/' + 'A'.repeat(26) + '/'
  expect(adapted?.episodeRenditions.map((r) => r.uri)).toEqual(
    kind === 'aligned' ? [root + 'low.m3u8', root + 'high.m3u8'] : undefined,
  )
  expect(adapted?.url).toBe(
    kind === 'aligned' ? root + 'master.m3u8' : undefined,
  )
  await vi.advanceTimersByTimeAsync(12 * 60000)
  const renewals = () => leases.filter((method) => method === 'GET').length
  expect(renewals()).toBe(kind === 'aligned' ? 6 : 0)
  controller.abort()
  await vi.advanceTimersByTimeAsync(12 * 60000)
  expect(renewals()).toBe(kind === 'aligned' ? 6 : 0)
  expect(leases.includes('DELETE')).toBe(
    ['aligned', 'duplicate', 'embedded'].includes(kind),
  )
})

it('asks for the quality she picks beside her ceiling, and for no other file first', async () => {
  const player = open()
  await act(() => player.current.play(0))
  expect(asked.at(-1)).not.toHaveProperty('exactQuality')
  await act(async () => player.current.recovered())
  first = id('c')
  await choose(player, 720)
  expect(asked.at(-1)).toMatchObject({
    maxResolution: 2160,
    exactQuality: 720,
    anyAudio: true,
    pickedQuality: true,
    resolution: 720,
  })
  expect(asked.at(-1)).not.toHaveProperty('preferredFile')
  expect(player.current).toMatchObject({
    pickedQuality: 720,
    source: { fileId: id('c') },
  })
})

it('keeps it for the episodes of the séries, in her language, until Automática', async () => {
  const player = open()
  first = id('c')
  await act(() => player.current.play(0))
  first = id('a')
  await choose(player, 1080)
  const next = open(at(2))
  await act(() => next.current.play(0))
  expect(asked.at(-1)).toMatchObject({ exactQuality: 1080 })
  expect(asked.at(-1)).not.toHaveProperty('anyAudio')
  expect(next.current.pickedQuality).toBe(1080)
  // Another title, or another profile, has its own.
  const other = open({ ...at(1), film: 'tt9000700' })
  await act(() => other.current.play(0))
  expect(asked.at(-1)).not.toHaveProperty('exactQuality')
  const person = open({ ...at(1), person: 'ana' })
  await act(() => person.current.play(0))
  expect(asked.at(-1)).not.toHaveProperty('exactQuality')

  await choose(next)
  expect(asked.at(-1)).not.toHaveProperty('exactQuality')
  const third = open(at(3))
  await act(() => third.current.play(0))
  expect(asked.at(-1)).not.toHaveProperty('exactQuality')
})

it('exhausts only copies at the fixed height and offers automatic on media failure', async () => {
  const player = open()
  first = id('c')
  await act(() => player.current.play(0))
  first = id('a')
  await choose(player, 1080)
  expect(player.current.source).toMatchObject({ fileId: id('a') })
  expect(player.current.source?.otherQuality).toBeUndefined()
  asked = []
  broken = new Set([id('b')])
  await act(() => player.current.play(1, true))
  expect(letters(asked)[0]).toBe('b')
  expect(letters(asked)).not.toContain('a')
  expect(letters(asked)).not.toContain('c')
  expect(player.current.copies.spent.toSorted()).toEqual([id('a'), id('b')])
  expect(player.current.pickedQuality).toBe(1080)
  expect(player.current.qualityOffer?.height).toBe(1080)
})

it('offers automatic immediately when the last eligible copy stops', async () => {
  remaining = 0
  const player = open()
  await act(() => player.current.play(0))
  await act(async () => player.current.recovered())
  await choose(player, 1080)
  asked = []
  await act(() => player.current.play(1, true))
  expect(asked).toHaveLength(0)
  expect(player.current.qualityOffer?.height).toBe(1080)
})

it('keeps the fixed height on dismissal and enters automatic only once on consent', async () => {
  // Picked in this playback: a remembered one plays the nearest (#5985).
  const next = open({ ...at(1), episode: undefined })
  files = files.slice(0, 4)
  await act(() => next.current.chooseQuality(2160))
  expect(next.current.source).toBeUndefined()
  expect(next.current.qualityOffer?.height).toBe(2160)
  act(() => next.current.qualityOffer?.dismiss())
  expect(next.current.qualityOffer).toBeUndefined()
  expect(next.current.pickedQuality).toBe(2160)
  await act(() => next.current.play(0))
  const offer = next.current.qualityOffer!
  asked = []
  await act(async () => {
    offer.accept()
    offer.accept()
  })
  expect(asked).toHaveLength(1)
  expect(asked[0]).not.toHaveProperty('exactQuality')
  expect(next.current.source?.fileId).toBe(id('a'))
  expect(next.current.pickedQuality).toBeUndefined()
})

it('a film without the remembered quality plays the nearest, says so once and keeps it', async () => {
  const movie = { ...at(1), episode: undefined }
  const player = open(movie)
  await act(() => player.current.play(0))
  first = id('e')
  await choose(player, 2160)
  files = files.slice(0, 4)
  first = id('a')
  asked = []
  const next = open(movie)
  await act(() => next.current.play(0))
  expect(asked[0]).toMatchObject({ exactQuality: 2160, pickedQuality: false })
  expect(asked[0]).not.toHaveProperty('resolution')
  expect(next.current.source).toMatchObject({
    fileId: id('a'),
    otherQuality: 'Sem fonte em 4K aqui. Tocando em 1080p.',
  })
  expect(next.current.qualityOffer).toBeUndefined()
  expect(next.current.pickedQuality).toBe(1080)
  asked = []
  const later = open(movie)
  await act(() => later.current.play(0))
  expect(asked[0]).toMatchObject({ exactQuality: 2160 })
})

it('dismissing the offer keeps the height picked in this episode', async () => {
  files = files.slice(0, 4)
  const player = open()
  await act(() => player.current.chooseQuality(2160))
  expect(player.current.source).toBeUndefined()
  expect(player.current.qualityOffer?.height).toBe(2160)
  act(() => player.current.qualityOffer?.dismiss())
  expect(player.current.qualityOffer).toBeUndefined()
  expect(player.current.pickedQuality).toBe(2160)
})

it('offers automatic explicitly after the fixed copies stall', async () => {
  const player = open()
  first = id('c')
  await act(() => player.current.play(0))
  first = id('a')
  await choose(player, 1080)
  first = id('c')
  await act(() => player.current.play(1, true, 'stalled'))
  expect(player.current.source?.fileId).toBe(id('b'))
  await act(() => player.current.play(2, true, 'stalled'))
  expect(player.current.failure?.offerAutomatic).toBe(true)
  expect(player.current.pickedQuality).toBe(1080)
  await act(() => player.current.chooseQuality())
  expect(player.current.source?.fileId).toBe(id('c'))
  expect(player.current.pickedQuality).toBeUndefined()
})

it('goes on to the next quality down when all of it fails, says so once and goes back to no failed file', async () => {
  const player = open({ ...at(1), episode: undefined })
  first = id('c')
  await act(() => player.current.play(0))
  first = id('a')
  await choose(player, 1080)
  expect(player.current.source).toMatchObject({ fileId: id('a') })
  expect(player.current.source?.otherQuality).toBeUndefined()
  asked = []
  broken = new Set([id('b')])
  await act(() => player.current.play(1, true))
  expect(letters(asked)[0]).toBe('b')
  expect(letters(asked)).not.toContain('a')
  expect(letters(asked)).not.toContain('c')
  expect(player.current.copies.spent.toSorted()).toEqual([id('a'), id('b')])
  expect(player.current.pickedQuality).toBe(1080)
  expect(player.current.qualityOffer?.height).toBe(1080)
})

it('keeps an explicit 4K request strict before the first picture', async () => {
  const player = open()
  await act(() => player.current.chooseQuality(2160))
  expect(player.current.source).toBeUndefined()
  expect(player.current.failure?.offerAutomatic).toBe(true)
  await act(() => player.current.chooseQuality())
  expect(player.current.source?.fileId).toBe(id('a'))
})

it.each([
  { reason: 'explicit voice', audio: ['en'], voice: 'ja' },
  { reason: 'dub', audio: ['pt-BR'] },
  { reason: 'unknown audio', audio: [] },
  { reason: 'assumed audio', audio: ['en'], assumed: true },
])(
  'rejects an opening 4K mismatch: $reason',
  async ({ audio, voice, assumed }) => {
    originalAudio = ['ja', 'en']
    files = [{ ...file(1, 'a', 2160, audio), assumedAudio: assumed }]
    const props = at(1)
    const player = open({
      ...props,
      profile: {
        ...props.profile,
        preferredAudioLanguage: 'original',
        audioLanguages: ['original'],
        onlyAudioLanguages: true,
      },
    })
    await act(() => player.current.chooseQuality(2160, voice))
    expect(player.current.source).toBeUndefined()
    expect(player.current.failure?.offerAutomatic).toBe(true)
    expect(asked[0]).toMatchObject({ exactQuality: 2160, maxResolution: 2160 })
  },
)

it('keeps a selected second original when changing picture', async () => {
  originalAudio = ['en', 'de']
  files = [file(1, 'a', 1080, ['de']), file(2, 'b', 720, ['de'])]
  const player = open({
    ...at(1),
    profile: { ...at(1).profile, preferredAudioLanguage: 'original' },
  })
  await act(() => player.current.play(0))
  first = id('b')
  await choose(player, 720, 'de')
  expect(player.current.source?.fileId).toBe(id('b'))
})

it.each([
  [1920, 1080],
  [0, 0],
])(
  'rejects a picture labelled 4K that opens at %i x %i',
  async (width, height) => {
    first = id('e')
    const player = open()
    await act(() => player.current.chooseQuality(2160, 'en'))
    const video = document.createElement('video')
    Object.defineProperties(video, {
      videoWidth: { value: width },
      videoHeight: { value: height },
    })
    const play = vi.spyOn(video, 'play').mockResolvedValue()
    first = id('a')
    await act(async () => void player.current.attach(video))
    await act(async () => player.current.loaded(video))
    expect(play).not.toHaveBeenCalled()
    expect(player.current.failure?.offerAutomatic).toBe(true)
  },
)

it('rejects a native HLS resize to HD after a measured 4K startup', async () => {
  first = id('e')
  const player = open()
  await act(() => player.current.chooseQuality(2160, 'en'))
  const video = document.createElement('video')
  let height = 2160
  Object.defineProperties(video, {
    videoWidth: { get: () => (height * 16) / 9 },
    videoHeight: { get: () => height },
  })
  vi.spyOn(video, 'play').mockResolvedValue()
  await act(async () => void player.current.attach(video))
  await act(async () => player.current.loaded(video))
  expect(player.current.source?.fileId).toBe(id('e'))
  first = id('a')
  height = 1080
  await act(async () => void player.current.resized(video))
  expect(player.current.failure?.offerAutomatic).toBe(true)
})

it('keeps a failed 4K episode from silently recovering in HD', async () => {
  first = id('e')
  const player = open()
  await act(() => player.current.chooseQuality(2160, 'en'))
  expect(player.current.source?.fileId).toBe(id('e'))
  first = id('a')
  await act(() => player.current.play(5, true))
  expect(player.current.failure?.offerAutomatic).toBe(true)
  expect(player.current.source?.fileId).not.toBe(id('a'))
  render(
    <PlayingFailure
      player={player.current}
      household={film.household}
      failure={player.current.failure!}
      over
    />,
  )
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /Usar qualidade/ }))
  })
  expect(player.current.pickedQuality).toBeUndefined()
  expect(player.current.source?.fileId).toBe(id('a'))
})

it('announces the original-language fallback when the next episode lacks the remembered quality', async () => {
  const player = open()
  await act(() => player.current.play(0))
  first = id('e')
  await choose(player, 2160, 'en')
  files = files.slice(0, 4)
  first = id('a')
  originalAudio = ['pt-BR']
  const next = open(at(2))
  await act(() => next.current.play(0))
  expect(next.current.source?.otherQuality).toBe(
    'Sem fonte em 4K aqui. Tocando em 1080p.',
  )
  expect(next.current.pickedQuality).toBe(1080)
  const video = document.createElement('video')
  Object.defineProperties(video, {
    videoWidth: { value: 1920 },
    videoHeight: { value: 1080 },
  })
  vi.spyOn(video, 'play').mockResolvedValue()
  await act(async () => void next.current.attach(video))
  await act(async () => next.current.loaded(video))
  expect(next.current.source?.fileId).toBe(id('a'))
  expect(next.current.failure).toBeUndefined()
})

it('announces a remembered 4K fallback in the original learned from the first response', async () => {
  localStorage.setItem(
    'finder:quality:' + JSON.stringify(['home', 'bruno', 'tt9000600']),
    '2160',
  )
  originalAudio = ['en']
  files = [file(1, 'a', 1080, ['en'])]
  const next = open(at(2))
  await act(() => next.current.play(0))
  expect(asked[0]).toMatchObject({ exactQuality: 2160 })
  expect(next.current.source).toMatchObject({
    fileId: id('a'),
    audio: ['en'],
    otherQuality: 'Sem fonte em 4K aqui. Tocando em 1080p.',
  })
  expect(next.current.pickedQuality).toBe(1080)
})

it.each([
  { reason: 'unknown original', originals: undefined, audio: ['en'] },
  { reason: 'unknown track', originals: ['en'], audio: [] },
  { reason: 'assumed track', originals: ['en'], audio: ['en'], assumed: true },
  {
    reason: 'excluded original',
    originals: ['en'],
    audio: ['en'],
    onlyPt: true,
  },
])(
  'refuses a remembered fallback with an $reason',
  async ({ originals, audio, assumed, onlyPt }) => {
    localStorage.setItem(
      'finder:quality:' + JSON.stringify(['home', 'bruno', 'tt9000600']),
      '2160',
    )
    originalAudio = originals
    files = [{ ...file(1, 'a', 1080, audio), assumedAudio: assumed }]
    const props = at(2)
    const next = open(
      onlyPt
        ? {
            ...props,
            profile: {
              ...props.profile,
              onlyAudioLanguages: true,
              audioLanguages: ['pt-BR'],
            },
          }
        : props,
    )
    await act(() => next.current.play(0))
    expect(next.current.source).toBeUndefined()
    expect(next.current.failure?.offerAutomatic).toBe(true)
  },
)

it('refuses a dubbed fallback to a remembered episode quality for a profile that asks for the original', async () => {
  const player = open()
  await act(() => player.current.play(0))
  first = id('e')
  await choose(player, 2160, 'en')
  originalAudio = ['en']
  files = files.slice(0, 4)
  first = id('a')
  const props = at(2)
  const next = open({
    ...props,
    profile: { ...props.profile, preferredAudioLanguage: 'original' },
  })
  await act(() => next.current.play(0))
  expect(next.current.source).toBeUndefined()
  expect(next.current.failure?.offerAutomatic).toBe(true)
})

/** The next episode of a profile that asks for `asks`, with 1080p remembered from
 * another play, over `answers` in 720p. The server gives the first that is not
 * left out, says which of them were `slow` to open, cannot tell how the
 * download of a `lost` one goes, and opens no `dead` one. This browser read
 * before that a file `lacks` some languages. */
async function fallsBack(
  asks: string,
  original: string[] | undefined,
  answers: (Partial<File> & {
    audio?: string[]
    slow?: boolean
    lost?: boolean
    dead?: boolean
    lacks?: string[]
    /** Of a file that lacks some, the others of hers that it has (#6165). */
    has?: string[]
  })[],
  opens: (next: ReturnType<typeof open>) => Promise<unknown> = (next) =>
    act(() => next.current.play(0)),
  film = false,
  profile = at(2).profile,
  remembered = true,
) {
  if (remembered)
    localStorage.setItem(
      'finder:quality:' + JSON.stringify(['home', 'bruno', 'tt9000600']),
      '1080',
    )
  files = answers.map((answer, at) => ({
    ...file(at + 1, 'abcdef'[at]!, 720),
    ...answer,
  }))
  for (const [at, { lacks, has }] of answers.entries())
    if (lacks) setAside(localStorage, files[at]!.fileId, lacks, has)
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!url.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [1] })
    const body = JSON.parse(init.body as string) as Body
    asked.push(body)
    await held
    const out = [
      ...((body.failedFiles ?? []) as string[]),
      ...files.map((f) => f.fileId).filter((f) => broken.has(f)),
    ]
    const slow = files.filter((_, at) => answers[at]?.slow).map((f) => f.fileId)
    const left = files.filter(
      (f) =>
        !out.includes(f.fileId) &&
        !slow.includes(f.fileId) &&
        (!body.requestedAudio ||
          !f.audio.length ||
          f.assumedAudio ||
          f.ambiguousAudio ||
          f.audio.includes(body.requestedAudio as string)),
    )
    const failures = Object.fromEntries(slow.map((f) => [f, 'file_stalled']))
    const gives = left.find((f) => f.fileId === body.expectedFile) ?? left[0]
    if (!gives)
      return Response.json({ error: 'no_source', failures }, { status: 404 })
    const { fileId, next } = gives
    const { lost, dead } = answers[next - 1]!
    if (lost || dead) {
      const advance = {
        fileId,
        next,
        ...(lost
          ? { reason: 'preparing', remaining: 0, unknown: true }
          : { reason: 'no_source', remaining: left.length - 1 }),
      }
      return Response.json(
        { advance, sourceDetails: files, originalAudio: original },
        { status: 202 },
      )
    }
    return Response.json({
      ...gives,
      failures,
      originalAudio: original,
      remaining: remaining ?? left.length - 1,
      url: 'https://link.example/' + fileId[0],
      sources: files.map((f) => f.next),
      sourceDetails: files,
    })
  })
  const props = at(2)
  const next = open({
    ...props,
    ...(film && { episode: undefined }),
    profile: { ...profile, preferredAudioLanguage: asks },
  })
  await opens(next)
  return next
}
/** She taps "Assistir em outro idioma" while the first search runs. */
async function inAnotherLanguage(next: ReturnType<typeof open>) {
  const { promise, resolve } = Promise.withResolvers<void>()
  held = promise
  act(() => void next.current.play(0))
  await act(async () => next.current.watchAnotherLanguage?.())
  await act(async () => resolve())
}

it.each([
  {
    name: 'the German dub before the Japanese original',
    asks: 'de',
    originals: ['ja'],
    answers: [{ audio: ['de'] }, { audio: ['ja'] }],
    plays: 'a',
  },
  {
    name: 'the German file of a title with no known original',
    asks: 'de',
    originals: undefined,
    answers: [{ audio: ['de'] }],
    plays: 'a',
  },
  {
    name: 'the original behind two dubs, for a profile that asks for it',
    asks: 'original',
    originals: ['ja'],
    answers: [{ audio: ['en'] }, { audio: ['fr'] }, { audio: ['ja'] }],
    plays: 'c',
  },
  {
    name: 'the German file behind a dub nobody asked for',
    asks: 'de',
    originals: ['ja'],
    answers: [{ audio: ['fr'] }, { audio: ['de'] }],
    plays: 'b',
  },
  {
    name: 'the original behind a German that is only assumed',
    asks: 'de',
    originals: ['ja'],
    answers: [{ audio: ['de'], assumedAudio: true }, { audio: ['ja'] }],
    plays: 'b',
    missed: 'Nenhuma fonte abriu em alemão. Tocando em japonês.',
  },
])(
  'a remembered quality falls back to $name',
  async ({ asks, originals, answers, plays, missed }) => {
    for (const film of [false, true]) {
      const next = await fallsBack(asks, originals, answers, undefined, film)
      expect(next.current.source).toMatchObject({
        fileId: id(plays),
        otherQuality: 'Sem fonte em 1080p aqui. Tocando em 720p.',
      })
      expect(next.current.source?.missed).toBe(missed)
      expect(next.current.failure).toBeUndefined()
      cleanup()
    }
  },
)

it('offers Automática only after every dub of a remembered fallback was refused', async () => {
  const next = await fallsBack(
    'original',
    ['ja'],
    [{ audio: ['en'] }, { audio: ['fr'], assumedAudio: true }],
  )
  expect(next.current.source).toBeUndefined()
  expect(next.current.failure?.offerAutomatic).toBe(true)
  expect(asked.at(-1)?.failedFiles).toEqual([id('a')])
  expect(asked).toHaveLength(2)
})

it.each([
  {
    name: 'plays English, listed before the German she left',
    originals: ['ja'],
    answers: [{ audio: ['en'] }, { audio: ['de'] }],
    plays: 'a',
  },
  {
    name: 'plays English, listed after the German she left',
    originals: ['ja'],
    answers: [{ audio: ['de'] }, { audio: ['en'] }],
    plays: 'b',
  },
  {
    name: 'passes over a German in the remembered height',
    originals: ['ja'],
    answers: [{ audio: ['de'], resolution: 1080 }, { audio: ['en'] }],
    plays: 'b',
  },
  {
    name: 'refuses an assumed English and plays the French',
    originals: undefined,
    answers: [{ audio: ['en'], assumedAudio: true }, { audio: ['fr'] }],
    plays: 'b',
  },
  {
    name: 'plays the German with nothing else left',
    originals: undefined,
    answers: [{ audio: ['de'] }, { audio: ['en'], assumedAudio: true }],
    plays: 'a',
  },
])(
  '"Assistir em outro idioma" with a remembered quality $name',
  async ({ originals, answers, plays }) => {
    const next = await fallsBack('de', originals, answers, inAnotherLanguage)
    expect(asked.at(-1)).toMatchObject({ avoidAudio: 'de' })
    expect(next.current.source?.fileId).toBe(id(plays))
    expect(next.current.failure).toBeUndefined()
  },
)

it.each([
  {
    name: 'the Japanese original, for a profile that prefers German',
    asks: 'de',
    originals: ['ja'],
    answers: [{ audio: ['ja'], resolution: 1080 }],
    plays: 'a',
  },
  {
    name: 'the original in 720p before a dub in the remembered height',
    asks: 'original',
    originals: ['ja'],
    answers: [{ audio: ['en'], resolution: 1080 }, { audio: ['ja'] }],
    plays: 'b',
  },
  {
    name: 'the file behind one whose language is assumed',
    asks: 'de',
    originals: ['ja'],
    answers: [
      { audio: ['en'], resolution: 1080, assumedAudio: true },
      { audio: ['ja'], resolution: 1080 },
    ],
    plays: 'b',
  },
  {
    name: 'a dub in the remembered height when no original is left',
    asks: 'original',
    originals: ['ja'],
    answers: [{ audio: ['en'], resolution: 1080 }],
    plays: 'a',
  },
])(
  'an episode with a remembered quality plays $name',
  async ({ asks, originals, answers, plays }) => {
    const next = await fallsBack(asks, originals, answers)
    expect(next.current.source?.fileId).toBe(id(plays))
    expect(next.current.failure).toBeUndefined()
  },
)

it.each([
  {
    name: 'a ready dub before one that has to be fetched',
    answers: [{ audio: ['en'] }, { audio: ['fr'], toFetch: true }],
    out: [[], []],
  },
  {
    name: 'the first of six dubs',
    answers: ['en', 'fr', 'de', 'es', 'it', 'en'].map((code) => ({
      audio: [code],
    })),
    out: [[], []],
  },
  {
    name: 'a dub after the turn of a file that states no language',
    answers: [{ audio: ['en'] }, { audio: [] }],
    out: [[], [id('a')], []],
  },
])(
  'the files left for last go together: plays $name',
  async ({ answers, out }) => {
    const next = await fallsBack(
      'original',
      ['ja'],
      answers.map((answer) => ({ resolution: 1080, ...answer })),
    )
    expect(next.current.source?.fileId).toBe(id('a'))
    expect(asked.map((body) => body.failedFiles ?? [])).toEqual(out)
  },
)

it('leaves the language she gave up with a ready file before one to fetch', async () => {
  const next = await fallsBack(
    'de',
    ['ja'],
    [
      { audio: ['en'], resolution: 1080, assumedAudio: true },
      { audio: ['de'], resolution: 1080, toFetch: true },
    ],
    inAnotherLanguage,
  )
  expect(next.current.source?.fileId).toBe(id('a'))
  const out = asked.flatMap((body) => (body.failedFiles ?? []) as string[])
  expect(out).toEqual([])
})

it('a film keeps the turn of a file in the remembered height, in any language', async () => {
  const next = await fallsBack(
    'original',
    ['ja'],
    [{ audio: ['fr'] }, { audio: ['en'], resolution: 1080 }],
    undefined,
    true,
  )
  expect(asked[1]?.failedFiles).toEqual([id('a')])
  expect(next.current.source?.fileId).toBe(id('b'))
})

it.each([true, false])(
  'a listed dub that would be refused is never asked for (film: %s)',
  async (movie) => {
    const dub = { audio: ['en'], toFetch: true, lost: true }
    const next = await fallsBack(
      'original',
      ['ja'],
      [{ audio: ['ja'], resolution: 1080, dead: true }, dub],
      undefined,
      movie,
    )
    const out = asked.map((body) => body.failedFiles as string[])
    expect(out.map((ids) => ids.toSorted())).toEqual([[], [id('a'), id('b')]])
    expect(next.current.qualityOffer?.height).toBe(1080)
    cleanup()
    // Alone in the first answer, it is not waited for.
    const only = await fallsBack('original', ['ja'], [dub], undefined, movie)
    expect(only.current.preparation).toBeUndefined()
    expect(only.current.qualityOffer?.height).toBe(1080)
  },
)

it.each([
  { name: 'keeps her German dub', hears: 'de', plays: 'b' },
  { name: 'keeps the Japanese original', hears: 'ja', plays: 'c' },
])(
  'a film with a remembered quality that stalls $name',
  async ({ hears, plays }) => {
    const next = await fallsBack(
      'de',
      ['ja'],
      [
        { audio: [hears], resolution: 1080 },
        { audio: ['de'] },
        { audio: ['ja'] },
      ],
      undefined,
      true,
    )
    expect(next.current.source?.fileId).toBe(id('a'))
    await act(async () => next.current.recovered())
    await act(() => next.current.play(1, true, 'stalled'))
    expect(next.current.source?.fileId).toBe(id(plays))
    expect(next.current.failure).toBeUndefined()
  },
)

const [german, japanese, english] = [['de'], ['ja'], ['en']]
const lost = 'Nenhuma fonte abriu em alemão. Tocando em japonês.'
it.each([
  {
    name: 'plays the Japanese original with none left in German',
    asks: 'de',
    answers: [{ audio: german, resolution: 1080 }, { audio: japanese }],
    plays: 'b',
    missed: lost,
  },
  {
    name: 'plays German in 720p before Japanese in 1080p',
    asks: 'de',
    answers: [
      { audio: german, resolution: 1080 },
      { audio: japanese, resolution: 1080 },
      { audio: german },
    ],
    plays: 'c',
  },
  {
    name: 'plays the original with no German that opens',
    asks: 'de',
    answers: [
      { audio: german, resolution: 1080 },
      { audio: german, dead: true },
      { audio: japanese },
    ],
    plays: 'c',
    missed: lost,
  },
  {
    name: 'goes from an English dub to the original of a profile that asks for it',
    asks: 'original',
    answers: [{ audio: english, resolution: 1080 }, { audio: japanese }],
    waits: 'b',
    plays: 'b',
  },
  {
    name: 'goes to the original listed after another English dub',
    asks: 'original',
    answers: [
      { audio: english, resolution: 1080 },
      { audio: english, resolution: 1080 },
      { audio: japanese, resolution: 1080 },
    ],
    waits: 'c',
    plays: 'c',
  },
])(
  'a remembered quality whose file stops $name',
  async ({ asks, answers, waits, plays, missed }) => {
    for (const film of [true, false])
      for (const trigger of ['stalled', 'error'] as const) {
        // The original joins the list only after the dub plays.
        if (waits) broken.add(id(waits))
        const next = await fallsBack(asks, ['ja'], answers, undefined, film)
        expect(next.current.source?.fileId).toBe(id('a'))
        broken.clear()
        await act(async () => next.current.recovered())
        await act(() => next.current.play(1, true, trigger))
        const { source, failure } = next.current
        expect({
          film,
          trigger,
          plays: source?.fileId,
          missed: source?.missed,
          failure,
        }).toEqual({
          film,
          trigger,
          plays: id(plays),
          missed,
          failure: undefined,
        })
        cleanup()
      }
  },
)

it.each([true, false])(
  'does not move to a second dub at the remembered quality (film %s)',
  async (film) => {
    for (const trigger of ['stalled', 'error'] as const) {
      const dub = { audio: english, resolution: 1080 }
      const next = await fallsBack(
        'original',
        ['ja'],
        [dub, dub],
        undefined,
        film,
      )
      await act(async () => next.current.recovered())
      await act(() => next.current.play(1, true, trigger))
      expect(next.current.source?.fileId).toBe(id('a'))
      expect(next.current.failure).toBeDefined()
      cleanup()
    }
  },
)

const silent: string[] = []
/** A film that breaks with no remembered quality: the player looks for no voice
 * of its own, and the order is the server's alone (#3778). */
const serverOrders = (way: string) =>
  way.includes('"film":true,"trigger":"error","remembered":false')
/** Every way that the first file of `answers` stops: of a film and of an episode,
 * stalled and broken, with a quality remembered from another play and without. */
async function everyStop(
  asks: string,
  original: string[],
  answers: (Partial<File> & {
    audio: string[]
    dead?: boolean
    lacks?: string[]
    /** Of a file that lacks some, the others of hers that it has (#6165). */
    has?: string[]
  })[],
  check: (player: ReturnType<typeof open>, way: string) => Promise<void> | void,
  profile = at(2).profile,
) {
  for (const film of [true, false])
    for (const trigger of ['stalled', 'error'] as const)
      for (const remembered of [true, false]) {
        const player = await fallsBack(
          asks,
          original,
          answers.map((answer) => ({ resolution: 1080, ...answer })),
          undefined,
          film,
          profile,
          remembered,
        )
        const way = JSON.stringify({ film, trigger, remembered })
        expect({ way, plays: player.current.source?.fileId }).toEqual({
          way,
          plays: id('a'),
        })
        await act(async () => player.current.recovered())
        await act(() => player.current.play(1, true, trigger))
        await check(player, way)
        cleanup()
        localStorage.clear()
      }
}

it.each([
  { name: 'the original', asks: 'original', heard: japanese, known: ['ja'] },
  {
    name: 'one of two originals',
    asks: 'original',
    heard: ['ja', 'ko'],
    known: ['ja', 'ko'],
  },
  { name: 'a dub', asks: 'de', heard: german, known: ['ja'] },
])(
  'after a file in $name stops, one that states no voice plays with nothing else left (#6053)',
  ({ asks, heard, known }) =>
    everyStop(asks, known, [{ audio: heard }, { audio: silent }], (p, way) => {
      const { source, failure } = p.current
      expect({ way, plays: source?.fileId, failure }).toEqual({
        way,
        plays: id('b'),
        failure: undefined,
      })
    }),
)

it('a file that states the voice goes before one that states none, which plays when that one stops too', () =>
  everyStop(
    'original',
    ['ja'],
    [{ audio: japanese }, { audio: silent }, { audio: japanese }],
    async (player, way) => {
      if (serverOrders(way)) return
      expect({ way, plays: player.current.source?.fileId }).toEqual({
        way,
        plays: id('c'),
      })
      await act(async () => player.current.recovered())
      await act(() => player.current.play(3, true, 'error'))
      expect({ way, plays: player.current.source?.fileId }).toEqual({
        way,
        plays: id('b'),
      })
    },
  ))

describe('a film that stalls with no quality remembered (#6160)', () => {
  const korean = ['ko']
  /** A film that plays in `answers[0]`, and stalls. */
  async function stalls(
    asks: string,
    answers: Parameters<typeof fallsBack>[2],
    picked?: string,
    picture = true,
  ) {
    const player = await fallsBack(
      asks,
      ['ja'],
      answers.map((answer) => ({ resolution: 1080, ...answer })),
      undefined,
      true,
      undefined,
      false,
    )
    expect(player.current.source?.fileId).toBe(id('a'))
    if (picture) await act(async () => player.current.recovered())
    if (picked) act(() => player.current.audioChosen(picked))
    await act(() => player.current.play(1, true, 'stalled'))
    return player
  }

  it.each([
    {
      name: 'the voice she picked, before the original',
      asks: 'original',
      picked: 'en',
      answers: [{ audio: japanese }, { audio: japanese }, { audio: english }],
      plays: 'c',
    },
    {
      name: 'the original, with none in the voice she picked',
      asks: 'original',
      picked: 'en',
      answers: [{ audio: japanese }, { audio: korean }, { audio: japanese }],
      plays: 'c',
    },
    {
      name: "the original, before the profile's",
      asks: 'de',
      answers: [{ audio: german }, { audio: german }, { audio: japanese }],
      plays: 'c',
    },
    {
      name: "the profile's voice, with no original left",
      asks: 'de',
      answers: [{ audio: german }, { audio: english }, { audio: german }],
      plays: 'c',
    },
    {
      name: "the profile's voice, once the original does not open",
      asks: 'de',
      answers: [
        { audio: german },
        { audio: japanese, dead: true },
        { audio: english },
        { audio: german },
      ],
      plays: 'd',
    },
  ])('looks for $name', async ({ asks, picked, answers, plays }) => {
    const player = await stalls(asks, answers, picked)
    expect(player.current.source?.fileId).toBe(id(plays))
    expect(player.current.failure).toBeUndefined()
  })

  it.each([
    { name: 'leaves its turn to no other dub', picture: true, plays: 'a' },
    {
      name: 'leaves its turn to no other dub before its first picture',
      picture: false,
      plays: 'a',
    },
  ])('a dub that played for lack of another $name', async (each) => {
    const answers = [{ audio: korean }, { audio: korean }]
    const player = await stalls('original', answers, undefined, each.picture)
    expect(player.current.source?.fileId).toBe(id(each.plays))
  })

  it.each([
    { next: [{ audio: japanese }], plays: 'c' },
    { next: [{ audio: english }], plays: 'c' },
  ])(
    'a playlist contradicting the picked voice gives way to $next',
    async ({ next, plays }) => {
      const player = await stalls(
        'original',
        [{ audio: japanese }, { audio: english }, ...next],
        'en',
      )
      expect(player.current.source?.fileId).toBe(id('b'))
      const result = await act(async () =>
        player.current.playlistVoice(id('b'), [
          { language: 'ko', label: 'Korean', kind: 'main' },
        ]),
      )
      expect(result.leaves).toBe(true)
      expect(player.current.failure).toBeUndefined()
      expect(player.current.source?.fileId).toBe(id(plays))
    },
  )

  it('leaves a dub labelled as original even before the first picture', async () => {
    const player = await stalls(
      'original',
      [{ audio: japanese }, { audio: japanese }],
      undefined,
      false,
    )
    expect(player.current.source?.fileId).toBe(id('b'))
    const result = await act(async () =>
      player.current.playlistVoice(id('b'), [
        { language: 'ko', label: 'Korean', kind: 'main' },
      ]),
    )
    expect(result.leaves).toBe(true)
    expect(asked.map((body) => body.requestedAudio)).not.toContain('ko')
  })

  async function watching(
    others: string[][],
    preferred = 'original',
    picture = true,
  ) {
    const player = await fallsBack(
      preferred,
      ['ja'],
      [japanese, ...others].map((audio) => ({ audio, resolution: 1080 })),
      undefined,
      true,
      undefined,
      false,
    )
    const { video } = filmingVideo()
    await act(async () => {
      player.current.attach(video)
      player.current.loaded(video)
      video.currentTime = 43
      if (picture) player.current.recovered()
    })
    return player
  }
  it('returns to the Japanese film at its position when the replacement has only Korean', async () => {
    const player = await watching([english, korean])
    act(() => player.current.audioChosen('en'))
    await act(() => player.current.play(1, true, 'stalled'))
    expect(player.current.source?.fileId).toBe(id('b'))
    const result = await act(async () =>
      player.current.playlistVoice(id('b'), [
        { language: 'ko', label: 'Korean', kind: 'main' },
      ]),
    )
    expect(result.leaves).toBe(true)
    expect(player.current.failure).toBeUndefined()
    expect(player.current.source?.fileId).toBe(id('a'))
    const { video } = filmingVideo()
    await act(async () => {
      player.current.attach(video)
      player.current.loaded(video)
    })
    expect(video.currentTime).toBe(43)
    expect(asked.map((body) => body.requestedAudio)).not.toContain('ko')
  })
  it.each([
    { others: [japanese, english], plays: 'c' },
    { others: [japanese, korean], plays: 'b' },
    { others: [korean], plays: 'a' },
    { others: [english, korean], plays: 'a', contradicted: true },
  ])(
    'picking English during a stalled search with $others keeps the film and the remaining voices',
    async ({ others, plays, contradicted }) => {
      const player = await watching(others)
      const gate = Promise.withResolvers<void>()
      held = gate.promise
      asked = []
      act(() => void player.current.play(1, true, 'stalled'))
      await act(async () => {})
      expect(asked[0]?.requestedAudio).toBe('ja')
      await act(async () => player.current.viewing.pickAudio('en'))
      await act(async () => gate.resolve())
      expect(asked.map((body) => body.requestedAudio)).toContain('en')
      if (contradicted)
        await act(async () =>
          player.current.playlistVoice(id('b'), [
            { language: 'ko', label: 'Korean', kind: 'main' },
          ]),
        )
      expect(player.current.failure).toBeUndefined()
      expect(player.current.source?.fileId).toBe(id(plays))
    },
  )

  async function originalDuringRecovery(others: string[][], picture: boolean) {
    const player = await watching(others, 'de', picture)
    const gate = Promise.withResolvers<void>()
    held = gate.promise
    asked = []
    act(() => void player.current.play(1, true, 'stalled'))
    await act(async () => {})
    await act(async () => player.current.viewing.pickAudio('original'))
    await act(async () => gate.resolve())
    return player
  }

  it.each([true, false])(
    'choosing Original during recovery excludes the profile dub (picture %s)',
    async (picture) => {
      const player = await originalDuringRecovery([german], picture)
      expect(asked.map(({ requestedAudio }) => requestedAudio)).not.toContain(
        'de',
      )
      expect(player.current.source?.fileId).toBe(id('a'))
    },
  )

  it.each([true, false])(
    'an Original replacement failing before its picture never starts the profile dub (picture %s)',
    async (picture) => {
      const player = await originalDuringRecovery([japanese, german], picture)
      expect(player.current.source?.fileId).toBe(id('b'))
      await act(() => player.current.play(2, true, 'error'))
      expect(asked.map(({ requestedAudio }) => requestedAudio)).not.toContain(
        'de',
      )
      expect(player.current.source?.fileId).not.toBe(id('c'))
    },
  )

  it.each([true, false])(
    'Original rejects a playlist containing only the profile dub (picture %s)',
    async (picture) => {
      const player = await originalDuringRecovery([japanese, german], picture)
      const result = await act(async () =>
        player.current.playlistVoice(id('b'), [
          { language: 'de', label: 'German', kind: 'main' },
        ]),
      )
      expect(result.leaves).toBe(true)
      expect(player.current.source?.fileId).not.toBe(id('c'))
    },
  )

  it('keeps a voice picked before the first picture', async () => {
    const player = await stalls(
      'original',
      [{ audio: korean }, { audio: japanese }, { audio: english }],
      'en',
      false,
    )
    expect(player.current.source?.fileId).toBe(id('c'))
    const result = await act(async () =>
      player.current.playlistVoice(id('c'), [
        { language: 'en', label: 'English', kind: 'main' },
      ]),
    )
    expect(result.leaves).not.toBe(true)
    expect(result.voice?.language).toBe('en')
  })

  it('never requests the original again once she accepts another language', async () => {
    const player = await fallsBack(
      'original',
      ['ja'],
      [{ audio: english }, { audio: english }].map((answer) => ({
        resolution: 1080,
        ...answer,
      })),
      undefined,
      true,
      undefined,
      false,
    )
    await act(async () => player.current.acceptLanguage())
    await act(async () => player.current.recovered())
    asked = []
    await act(() => player.current.play(1, true, 'stalled'))
    expect(asked.map(({ requestedAudio }) => requestedAudio)).not.toContain(
      'ja',
    )
    expect(player.current.source?.fileId).toBe(id('b'))
  })

  it('does not look for the language that she left', async () => {
    const player = await fallsBack(
      'de',
      ['ja'],
      [{ audio: english }, { audio: german }].map((answer) => ({
        resolution: 1080,
        ...answer,
      })),
      undefined,
      true,
      undefined,
      false,
    )
    await act(async () => player.current.acceptLanguage())
    await act(async () => player.current.recovered())
    expect(player.current.source?.fileId).toBe(id('a'))
    asked = []
    await act(() => player.current.play(1, true, 'stalled'))
    const wanted = asked.map(({ requestedAudio }) => requestedAudio)
    expect(wanted).toContain('ja')
    expect(wanted).not.toContain('de')
  })

  it('keeps the turns when the file in the original breaks before its picture', async () => {
    const player = await stalls('de', [
      { audio: german },
      { audio: japanese },
      { audio: english },
      { audio: german },
    ])
    expect(player.current.source?.fileId).toBe(id('b'))
    await act(() => player.current.play(2, true, 'error'))
    expect(player.current.source?.fileId).toBe(id('d'))
  })
})

it('a silent file passed over has its turn when the one that states the voice does not open', () =>
  everyStop(
    'original',
    ['ja'],
    [{ audio: japanese }, { audio: silent }, { audio: japanese, dead: true }],
    (player, way) => {
      expect({ way, plays: player.current.source?.fileId }).toEqual({
        way,
        plays: id('b'),
      })
    },
  ))

it.each([
  {
    name: 'nothing else is left',
    asks: 'original',
    known: ['ja'],
    heard: japanese,
    lacks: 'ja',
  },
  {
    name: 'a file in the other original is left',
    asks: 'original',
    known: ['ja', 'ko'],
    heard: japanese,
    lacks: 'ja',
    other: ['ko'],
  },
  {
    name: 'only the original is left to a dub',
    asks: 'de',
    known: ['ja'],
    heard: german,
    lacks: 'de',
    other: japanese,
    missed: lost,
  },
])(
  'a silent file that this browser found without the voice takes no place when $name (#4891)',
  ({ asks, known, heard, lacks, other, missed }) =>
    everyStop(
      asks,
      known,
      [
        { audio: heard },
        { audio: silent, lacks: [lacks], has: ['en'] },
        ...(other ? [{ audio: other }] : []),
      ],
      ({ current: { source, failure } }, way) => {
        // With nothing else, the server gives it as the last there is.
        if (!other && serverOrders(way)) return
        expect({ way, silent: source?.fileId === id('b') }).toEqual({
          way,
          silent: false,
        })
        if (!way.includes('"remembered":true')) return
        expect({ way, plays: source?.fileId, missed: source?.missed }).toEqual({
          way,
          plays: id(other ? 'c' : 'a'),
          missed,
        })
        expect({ way, failed: Boolean(failure) }).toEqual({
          way,
          failed: !other,
        })
      },
    ),
)

it('a silent file has its turn when the server does not give the one that states the voice', () => {
  broken.add(id('c'))
  return everyStop(
    'original',
    ['ja'],
    [{ audio: japanese }, { audio: silent }, { audio: japanese }],
    (player, way) => {
      expect({ way, plays: player.current.source?.fileId }).toEqual({
        way,
        plays: id('b'),
      })
    },
  )
})

it('after a silent episode breaks, one in the language of the profile goes before another silent one', async () => {
  const player = await fallsBack(
    'de',
    ['ja'],
    [silent, silent, german].map((audio) => ({ audio, resolution: 1080 })),
    undefined,
    false,
    at(2).profile,
    false,
  )
  expect(player.current.source?.fileId).toBe(id('a'))
  await act(async () => player.current.recovered())
  await act(() => player.current.play(1, true, 'error'))
  expect(player.current.source?.fileId).toBe(id('c'))
})

it('an episode she opens again in the quality she picked does not go to a silent file: that is only for one that stopped (#6053)', async () => {
  const player = await fallsBack(
    'de',
    ['ja'],
    [german, silent].map((audio) => ({ audio, resolution: 1080 })),
    undefined,
    false,
    at(2).profile,
    false,
  )
  await act(async () => player.current.recovered())
  await choose(player, 1080)
  broken.add(id('a'))
  await act(() => player.current.play(0))
  expect(player.current.source?.fileId).not.toBe(id('b'))
  expect(player.current.failure).toBeDefined()
})

it('a silent file goes before a camera copy that states the voice', () =>
  everyStop(
    'original',
    ['ja'],
    [{ audio: japanese }, { audio: silent }, { audio: japanese, camera: true }],
    (player, way) => {
      expect({ way, plays: player.current.source?.fileId }).toEqual({
        way,
        plays: id('b'),
      })
    },
  ))

it('a silent file in another height than the remembered one takes no place (#5978)', () =>
  everyStop(
    'original',
    ['ja'],
    [{ audio: japanese }, { audio: silent, resolution: 720 }],
    (player, way) => {
      if (!way.includes('"remembered":true')) return
      expect({ way, plays: player.current.source?.fileId }).toEqual({
        way,
        plays: id('a'),
      })
    },
  ))

it('a film that breaks with no remembered quality takes the file that the server gives, silent or not (#3778)', async () => {
  const player = await fallsBack(
    'original',
    ['ja'],
    [
      { audio: japanese, resolution: 1080 },
      { audio: silent, resolution: 1080 },
      { audio: japanese },
    ],
    undefined,
    true,
    at(2).profile,
    false,
  )
  await act(async () => player.current.recovered())
  await act(() => player.current.play(1, true, 'error'))
  expect(player.current.source?.fileId).toBe(id('b'))
})

it('English that the server only assumed or guessed is no voice, and one that is read is a dub', async () => {
  for (const guess of [{ assumedAudio: true }, { ambiguousAudio: true }, {}])
    await everyStop(
      'original',
      ['ja'],
      [{ audio: japanese }, { audio: english, ...guess }],
      (player, way) => {
        if (serverOrders(way)) return
        const plays = player.current.source?.fileId === id('b')
        expect({ way, plays }).toEqual({
          way,
          plays: Object.keys(guess).length > 0,
        })
      },
    )
})

it('a file that states no voice goes before one in another voice', () =>
  everyStop(
    'de',
    ['ja'],
    [{ audio: german }, { audio: japanese }, { audio: silent }],
    (player, way) => {
      // Without a remembered quality, no film keeps the dub that stopped.
      if (/"film":true.*"remembered":false/.test(way)) return
      expect({ way, plays: player.current.source?.fileId }).toEqual({
        way,
        plays: id('c'),
      })
    },
  ))

it('with "Só estes" no file that states no voice plays after one that stopped', () =>
  everyStop(
    'original',
    ['ja'],
    [{ audio: japanese }, { audio: silent }],
    (player, way) => {
      if (serverOrders(way)) return
      const { source, failure } = player.current
      expect({
        way,
        silent: source?.fileId === id('b'),
        failed: Boolean(failure),
      }).toEqual({ way, silent: false, failed: true })
    },
    {
      ...at(2).profile,
      audioLanguages: ['original'],
      onlyAudioLanguages: true,
    },
  ))

/** The German file of a remembered quality on the screen, standing still with
 * nothing more of it. */
async function germanStops(
  others: (Partial<File> & { audio: string[]; lacks?: string[] })[],
  broken = false,
  profile = at(2).profile,
) {
  // The link of the play before would open with no search.
  localStorage.clear()
  vi.useFakeTimers()
  Object.assign(HTMLMediaElement, { HAVE_METADATA: 1, HAVE_FUTURE_DATA: 3 })
  const next = await fallsBack(
    'de',
    ['ja'],
    [{ audio: german, resolution: 1080 }, ...others],
    undefined,
    true,
    profile,
  )
  expect(next.current.source?.fileId).toBe(id('a'))
  const screen = filmingVideo()
  const { video } = screen
  let readyState = 4
  Object.defineProperty(video, 'readyState', { get: () => readyState })
  await act(async () => {
    next.current.attach(video)
    next.current.loaded(video)
    await video.play()
    next.current.playingVideo(video)
  })
  await act(() => screen.run(5000))
  screen.film.goes = screen.film.picture = false
  readyState = 2
  if (broken) {
    Object.defineProperty(video, 'error', { value: { code: 2 } })
    await act(async () => void next.current.mediaFailed(video, 1))
  }
  const run = async (ms: number) => {
    for (let left = ms; left > 0; left -= 1000)
      await act(() => screen.run(1000))
  }
  return { next, run }
}
const SAME_PLACE =
  'A fonte parou de responder. Tentando de novo do mesmo ponto.'

it.each([
  ['stands still', false, 60_000, undefined],
  ['stands still', false, 60_000, 0],
  ['breaks', true, 3000, undefined],
  ['breaks', true, 3000, 0],
] as const)(
  'a file whose link %s leaves its turn to another voice that may play, and waits with none (%#)',
  async (_, broken, within, counted) => {
    remaining = counted
    const left = await germanStops([{ audio: japanese }], broken)
    await left.run(within)
    expect(left.next.current.source).toMatchObject({
      fileId: id('b'),
      missed: lost,
    })
    cleanup()
    // One that states no voice goes before the other voice (#6053).
    const unsaid = await germanStops(
      [{ audio: japanese }, { audio: silent, resolution: 1080 }],
      broken,
    )
    await unsaid.run(within)
    expect(unsaid.next.current.source?.fileId).toBe(id('c'))
    cleanup()
    // An English dub is no voice of this profile, nor the original.
    for (const others of [[], [{ audio: english }]]) {
      const alone = await germanStops(others, broken)
      await alone.run(within)
      expect(alone.next.current.source?.fileId).toBe(id('a'))
      expect(alone.next.current.recovering).toBe(SAME_PLACE)
      expect(alone.next.current.failure).toBeUndefined()
      cleanup()
    }
  },
)

it('through the Motor, only a file with no voice left is asked for the same place', async () => {
  // The server counts the ones in the same voice.
  remaining = 0
  const left = await germanStops([{ audio: japanese }])
  expect(left.next.current.segments.only()).toBe(false)
  cleanup()
  const unsaid = await germanStops([{ audio: silent, resolution: 1080 }])
  expect(unsaid.next.current.segments.only()).toBe(false)
  cleanup()
  const alone = await germanStops([])
  expect(alone.next.current.segments.only()).toBe(true)
  cleanup()
  // Nor do the silent ones that may not take its place.
  const others = [
    { resolution: 720 },
    { camera: true },
    { unplayable: true },
    { lacks: ['de', 'ja'] },
  ]
  for (const other of others) {
    const left = await germanStops([
      { audio: silent, resolution: 1080, ...other },
    ])
    const only = left.next.current.segments.only()
    expect({ other, only }).toEqual({ other, only: true })
    cleanup()
  }
  const strict = await germanStops(
    [{ audio: silent, resolution: 1080 }],
    false,
    {
      ...at(2).profile,
      audioLanguages: ['de'],
      onlyAudioLanguages: true,
    },
  )
  expect(strict.next.current.segments.only()).toBe(true)
})

it.each([true, false])(
  'a file that stops does not bring back the language she left (film: %s)',
  async (movie) => {
    const next = await fallsBack(
      'de',
      ['ja'],
      [
        { audio: english, resolution: 1080 },
        { audio: german, resolution: 1080 },
        { audio: japanese },
      ],
      inAnotherLanguage,
      movie,
    )
    expect(next.current.source?.fileId).toBe(id('a'))
    await act(async () => next.current.recovered())
    await act(() => next.current.play(1, true, 'stalled'))
    expect(next.current.source?.fileId).toBe(id('c'))
  },
)

it('Final Declaration goes from one Japanese file to another, and never to a dub', async () => {
  for (const audio of [japanese, english]) {
    const props = at(2)
    const next = await fallsBack(
      'original',
      ['ja'],
      [
        { audio: japanese, resolution: 1080 },
        { audio: english, resolution: 1080 },
        { audio },
      ],
      undefined,
      false,
      {
        ...props.profile,
        audioLanguages: ['original'],
        onlyAudioLanguages: true,
      },
    )
    expect(next.current.source?.fileId).toBe(id('a'))
    await act(async () => next.current.recovered())
    await act(() => next.current.play(1, true, 'stalled'))
    expect(next.current.source?.fileId).toBe(
      audio === japanese ? id('c') : id('a'),
    )
    expect(Boolean(next.current.failure)).toBe(audio !== japanese)
    cleanup()
  }
})

it('no dub plays while an original may still open', async () => {
  const next = await fallsBack(
    'original',
    ['ja'],
    [
      { audio: ['ja'], resolution: 1080, slow: true },
      { audio: ['en'], resolution: 1080 },
    ],
  )
  expect(next.current.source).toBeUndefined()
  expect(next.current.failure?.offerAutomatic).toBe(true)
})

it('"Próxima fonte" on an original being prepared plays the ready dub', async () => {
  const next = await fallsBack(
    'original',
    ['ja'],
    [
      { audio: ['ja'], resolution: 1080, toFetch: true, lost: true },
      { audio: ['en'], resolution: 1080 },
    ],
    // It waits for the download, and then for her.
    (opened) => act(async () => void opened.current.play(0)),
  )
  expect(next.current.source).toBeUndefined()
  await act(async () => next.current.preparation?.choose('next'))
  expect(next.current.source?.fileId).toBe(id('b'))
  expect(next.current.failure).toBeUndefined()
})

it('no dub takes the place of a file in two originals that played', async () => {
  const next = await fallsBack(
    'original',
    ['ja', 'ko'],
    [
      { audio: ['ja', 'ko'], resolution: 1080 },
      { audio: ['en'], resolution: 1080 },
    ],
  )
  expect(next.current.source?.fileId).toBe(id('a'))
  await act(async () => next.current.recovered())
  await act(() => next.current.play(1, true))
  expect(next.current.source?.fileId).not.toBe(id('b'))
  expect(next.current.failure?.offerAutomatic).toBe(true)
})

it('trying again looks for the language of the profile, not only for the original', async () => {
  broken.add(id('a'))
  const next = await fallsBack(
    'de',
    ['ja'],
    [{ audio: ['de'] }, { audio: ['en'] }],
  )
  expect(next.current.source).toBeUndefined()
  expect(next.current.failure).toBeDefined()
  broken.clear()
  await act(() => next.current.play(0))
  expect(asked.at(-1)?.requestedAudio).not.toBe('ja')
  expect(next.current.source?.fileId).toBe(id('a'))
})

it('the language she took with a quality is for that play: the next episode keeps hers', async () => {
  const player = open()
  await act(() => player.current.play(0))
  first = id('e')
  await choose(player, 2160, 'en')
  first = id('a')
  originalAudio = ['pt-BR']
  const next = open(at(2))
  await act(() => next.current.play(0))
  expect(asked.at(-1)).not.toHaveProperty('anyAudio')
  expect(next.current.source?.otherQuality).toBe(
    '4K aqui só em outro idioma. Tocando em 1080p.',
  )
})

it('a quality only in another language plays it without looking for hers', async () => {
  const player = open()
  await act(() => player.current.play(0))
  first = id('e')
  await choose(player, 2160, 'en')
  await act(async () => player.current.recovered())
  expect(player.current.source).toMatchObject({ fileId: id('e') })
  expect(player.current.source?.missed).toBeUndefined()
  expect(asked).toHaveLength(2)
  expect(player.current.languageOffer).toBeUndefined()
})

it('the quality already on the screen is kept without starting it again', async () => {
  const player = open()
  await act(() => player.current.play(0))
  const before = player.current.source?.url
  await act(async () => void player.current.chooseQuality(1080))
  expect(player.current.pending).toBe(false)
  expect(player.current.source?.url).toBe(before)
  // Only the order of its list is asked for.
  expect(asked.slice(1)).toMatchObject([{ list: true, exactQuality: 1080 }])
  expect(player.current.pickedQuality).toBe(1080)
})

it('one picked while the title opens is what the play asks for', async () => {
  const { promise, resolve } = Promise.withResolvers<void>()
  held = promise
  const player = open()
  act(() => void player.current.play(0))
  first = id('c')
  await act(async () => player.current.viewing.pickQuality(720))
  await act(async () => resolve())
  expect(asked.at(-1)).toMatchObject({ exactQuality: 720, anyAudio: true })
  expect(player.current.source).toMatchObject({ fileId: id('c') })
})

it('one picked while another is being looked for takes its place', async () => {
  const player = open()
  await act(() => player.current.play(0))
  const { promise, resolve } = Promise.withResolvers<void>()
  held = promise
  act(() => void player.current.chooseQuality(2160))
  first = id('c')
  act(() => void player.current.chooseQuality(720))
  await act(async () => resolve())
  await ready(player)
  expect(asked.at(-1)).toMatchObject({ exactQuality: 720 })
  expect(player.current.source).toMatchObject({ fileId: id('c') })
})

it('the next time starts from the last link only when it is of the quality kept', async () => {
  const player = open()
  await act(() => player.current.play(0))
  first = id('c')
  await choose(player, 720)
  await act(async () => player.current.recovered())
  cleanup()
  const again = open()
  await act(async () => void again.current.play(0))
  expect(again.current.source?.fileId).toBe(id('c'))
  // The fallback of another quality is no reason to stay in it.
  localStorage.setItem(
    'finder:quality:' + JSON.stringify(['home', 'bruno', 'tt9000600']),
    '1080',
  )
  cleanup()
  asked = []
  first = id('a')
  const higher = open()
  await act(async () => void higher.current.play(0))
  expect(asked[0]).toMatchObject({ exactQuality: 1080 })
  expect(asked[0]).not.toHaveProperty('preferredFile')
  expect(higher.current.source?.fileId).toBe(id('a'))
})

it('a quality kept above what Ajustes allows now is not asked for', async () => {
  const player = open()
  await act(() => player.current.play(0))
  await choose(player, 2160)
  const lower = open(film)
  await act(() => lower.current.play(0))
  const limited = open({
    ...at(2),
    profile: { ...film.profile, maxResolution: 1080 },
  })
  await act(() => limited.current.play(0))
  expect(asked.at(-1)).toMatchObject({ maxResolution: 1080 })
  expect(asked.at(-1)).not.toHaveProperty('exactQuality')
})

async function pendingSwitch() {
  vi.useFakeTimers()
  const player = open()
  await act(() => player.current.play(0))
  const screen = filmingVideo()
  screen.film.picture = false
  const load = vi.spyOn(screen.video, 'load')
  await act(async () => {
    player.current.attach(screen.video)
    player.current.loaded(screen.video)
    await screen.video.play()
    player.current.playingVideo(screen.video)
  })
  await act(() => screen.run(12_000))
  const { promise, resolve } = Promise.withResolvers<void>()
  held = promise
  first = id('c')
  act(() => void player.current.chooseQuality(720))
  await act(() => screen.run(5_000))
  expect(player.current.pending).toBe(true)
  expect(load).not.toHaveBeenCalled()
  return { player, screen, load, resolve }
}

it('retries the missing picture once after a failed quality switch', async () => {
  const { player, screen, load, resolve } = await pendingSwitch()
  broken = new Set([id('c'), id('d')])
  await act(async () => resolve())
  expect(player.current.pending).toBe(false)
  expect(player.current.source?.fileId).toBe(id('a'))
  await act(() => screen.run(4_000))
  expect(load).toHaveBeenCalledTimes(1)
  screen.film.picture = true
  await act(() => screen.run(32_000))
  expect(load).toHaveBeenCalledTimes(1)
})

it('leaves the previous file alone after a successful quality switch', async () => {
  const { player, screen, load, resolve } = await pendingSwitch()
  await act(async () => resolve())
  await ready(player)
  expect(player.current.source?.fileId).toBe(id('c'))
  await act(async () => void player.current.attach(filmingVideo().video))
  await act(() => screen.run(32_000))
  expect(load).not.toHaveBeenCalled()
})

it('forgets the missing picture when stopped during a quality switch', async () => {
  const { screen, load, resolve } = await pendingSwitch()
  cleanup()
  await act(async () => resolve())
  await screen.run(32_000)
  expect(load).not.toHaveBeenCalled()
})

type Opened = ReturnType<typeof open>
type Acts = Record<string, () => unknown>
/** What a case does at this point, when it does something. */
const does = (acts: Acts, action: string) => acts[action]?.()
const opened = (player: Opened) => player.current.source?.fileId
const askedFor = (at: number): Partial<Body> => asked.at(at) ?? {}
/** She starts the film and pauses it at once, before it opens. */
const startsAndPauses = (player: Opened, video: HTMLVideoElement) =>
  act(async () => {
    await video.play()
    video.pause()
    player.current.save(video)
  })
/** No Motor runs, and the server lends its reader to every file. */
function throughProxy(more: Body) {
  const resolver = fetch
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.startsWith('http://127.0.0.1:')) return Response.error()
    const answer = await resolver(url, init)
    if (!url.endsWith('resolver')) return answer
    return Response.json({
      ...((await answer.json()) as Body),
      proxy: '/api/video/fixture',
      ...more,
    })
  })
}
/** The page goes away, and may come back. */
const pageHides = () =>
  act(() => {
    window.dispatchEvent(
      Object.assign(new Event('pagehide'), { persisted: true }),
    )
  })
/** `readyState` is what the test says. */
function openable(video: HTMLVideoElement) {
  let state = 0
  Object.defineProperty(video, 'readyState', { get: () => state })
  return (now: number) => {
    state = now
  }
}

/** The film opens while another file is on its way: that one plays instead. */
async function takesOver(
  player: Opened,
  video: HTMLVideoElement,
  reach: (state: number) => void,
  comes: () => void,
) {
  await act(async () => void player.current.attach(video))
  reach(4)
  await act(async () => player.current.loaded(video))
  expect(video.paused).toBe(true)
  await act(async () => comes())
  await ready(player)
  const replacement = filmingVideo().video
  await act(async () => void player.current.attach(replacement))
  await act(async () => player.current.loaded(replacement))
  expect(replacement.paused).toBe(false)
  expect(asked).toHaveLength(2)
  expect(player.current.source?.fileId).toBe(id('b'))
}

async function openRemux(action: string) {
  vi.useFakeTimers()
  originalAudio = ['ja']
  const quality = action === 'quality' || action === 'lower'
  const height = quality ? 2160 : 1080
  files = [
    file(1, 'a', height, ['ja']),
    file(2, 'b', action === 'lower' ? 1080 : height, ['ja']),
  ]
  if (action === 'challenger') files.push(file(3, 'c', height, ['ja']))
  const resolver = fetch
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url === 'http://127.0.0.1:11471/filmes')
      return Response.json({
        service: 'filmes-motor',
        ready: true,
        remux: true,
      })
    const answer = await resolver(url, init)
    if (!url.endsWith('resolver')) return answer
    return Response.json({
      ...((await answer.json()) as Body),
      remux: true,
      manual: action === 'manual',
      ...(action !== 'challenger' &&
        action !== 'manual' &&
        !quality && { sourceDetails: [] }),
      remaining: 1,
    })
  })
  const props = at(1)
  const { result: player, rerender } = renderHook(
    (input: FilmPlayerProps) => usePlayer(input, () => {}),
    {
      initialProps: {
        ...props,
        profile: { ...props.profile, preferredAudioLanguage: 'original' },
      },
    },
  )
  if (quality) await act(() => player.current.chooseQuality(height))
  else await act(() => player.current.play(0))
  expect(player.current.source?.container).toBe('remux')
  return { props, player, rerender, quality, height }
}

it.each([
  'slow master',
  'hung fragment',
  'subtitles only',
  'retry',
  'leave during fragment',
  'viewer change',
  'pause during fragment',
])(
  'bounds the first Motor fragment after a slow playlist (%s)',
  async (action) => {
    const { player, rerender, props } = await openRemux(action)
    const { video } = filmingVideo()
    const reach = openable(video)
    await act(async () => void player.current.attach(video))
    first = id('b')
    const stopLoad = vi.fn<() => void>()
    const engine = { config: { maxBufferLength: 30 }, stopLoad }
    const detach = readBy(
      video,
      playlistReading(video, () => ({ engine })),
    )
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
    const main = { type: 'main', sn: 0 }
    if (action === 'retry') fragmentLoading(video, main)
    // E183: the retried master opens 19.867 s after attachment.
    await pass(19_867)
    fragmentLoading(video, { type: 'subtitle', sn: 0 })
    if (action !== 'subtitles only') fragmentLoading(video, main)
    await pass(10_133)
    const dry = action === 'subtitles only'
    expect(stopLoad).toHaveBeenCalledTimes(Number(dry))
    expect(asked).toHaveLength(1 + Number(dry))
    const during: Acts = {
      'leave during fragment': () =>
        act(() => void window.dispatchEvent(new Event('pagehide'))),
      'viewer change': () => rerender({ ...props, person: 'other' }),
      'pause during fragment': () => startsAndPauses(player, video),
    }
    if (!dry) {
      fragmentLoading(video, main)
      await does(during, action)
      // The successful sample needed 23.325 s for the first segment.
      await pass(13_192)
      if (action === 'slow master') {
        reach(1)
        fireEvent.loadedMetadata(video)
        await act(async () => player.current.loaded(video))
      }
      await pass(1_807)
    }
    expect(stopLoad).toHaveBeenCalledTimes(Number(dry))
    expect(video.paused).toBe(action !== 'slow master')
    await pass(1)
    const expired = dry || action === 'hung fragment' || action === 'retry'
    // One whose segment is on its way goes on loading (#6055).
    expect(stopLoad).toHaveBeenCalledTimes(Number(dry))
    expect(asked).toHaveLength(expired ? 2 : 1)
    expect(askedFor(1).requestedAudio).toBe(expired ? 'ja' : undefined)
    detach()
  },
)

it.each([
  'pause',
  'leave',
  'replace',
  'episode',
  'person',
  'manual',
  'early pause',
  'pagehide',
  'waiting',
  'challenger',
  'quality',
  'lower',
  'timeout',
])(
  'only the active unopened episode remux may recover once (%s)',
  async (action) => {
    const { player, rerender, props, quality, height } = await openRemux(action)
    const { video } = filmingVideo()
    const reach = openable(video)
    await act(async () => void player.current.attach(video))
    first = id('b')
    const pending = Promise.withResolvers<void>()
    const before: Acts = {
      waiting: () => {
        held = pending.promise
      },
      'early pause': () => startsAndPauses(player, video),
      pagehide: pageHides,
      leave: cleanup,
      episode: () => rerender(at(2)),
      person: () => rerender({ ...props, person: 'other' }),
      replace: () =>
        act(async () => void player.current.attach(filmingVideo().video)),
      pause: async () => {
        reach(4)
        await act(async () => player.current.loaded(video))
        await act(async () => {
          video.pause()
          player.current.save(video)
        })
      },
    }
    await does(before, action)
    await act(() => vi.advanceTimersByTimeAsync(31_000))
    expect(Boolean(player.current.failure)).toBe(
      ['manual', 'lower'].includes(action),
    )
    const waiting = ['waiting', 'challenger'].includes(action)
    const recovery = quality || waiting || action === 'timeout'
    expect(asked).toHaveLength(recovery ? 2 : 1)
    expect(askedFor(1).expectedFile).toBe(
      action === 'challenger' ? id('b') : undefined,
    )
    expect(askedFor(1).exactQuality).toBe(quality ? height : undefined)
    if (waiting) await takesOver(player, video, reach, pending.resolve)
    if (!['timeout', 'quality'].includes(action)) return
    expect(asked[1]).toMatchObject({ requestedAudio: 'ja' })
    expect(opened(player)).toBe(id('b'))
    const next = document.createElement('video')
    await act(async () => void player.current.attach(next))
    await act(() => vi.advanceTimersByTimeAsync(60_000))
    expect(asked).toHaveLength(2)
    expect(player.current.failure).toBeDefined()
  },
)

it.each([
  'timeout',
  'proxy',
  'slow',
  'pause',
  'pause before metadata',
  'pagehide',
  'leave',
  'file',
])('bounds direct episode startup after a 4K pick (%s)', async (action) => {
  vi.useFakeTimers()
  files = [file(1, 'a', 2160), file(2, 'b', 2160), file(3, 'c', 1080)]
  if (action === 'proxy') throughProxy({ remux: true })
  const player = open()
  if (action === 'file') await act(() => player.current.chooseSource(1))
  else {
    const { promise, resolve } = Promise.withResolvers<void>()
    held = promise
    act(() => void player.current.play(0))
    await act(() => vi.advanceTimersByTimeAsync(221))
    await act(async () => player.current.viewing.pickQuality(2160))
    await act(async () => resolve())
  }
  expect(askedFor(-1).exactQuality).toBe(action === 'file' ? undefined : 2160)
  expect(opened(player)).toBe(id('a'))
  expect(player.current.source?.container).toBe(
    action === 'proxy' ? 'direct' : undefined,
  )
  const asksBefore = asked.length
  const { video, run } = filmingVideo()
  let state = 0
  Object.defineProperties(video, {
    readyState: { get: () => state },
    videoWidth: { get: () => (state ? 3840 : 0) },
    videoHeight: { get: () => (state ? 2160 : 0) },
  })
  await act(async () => void player.current.attach(video))
  await act(() => vi.advanceTimersByTimeAsync(10_860))
  expect(asked).toHaveLength(asksBefore)
  const before: Acts = {
    leave: cleanup,
    'pause before metadata': () => startsAndPauses(player, video),
    pagehide: pageHides,
  }
  await does(before, action)
  if (['slow', 'pause'].includes(action)) {
    state = 4
    await act(async () => {
      video.dispatchEvent(new Event('loadedmetadata'))
      player.current.loaded(video)
      if (action === 'pause') {
        video.pause()
        player.current.save(video)
      }
    })
    await act(() => run(21_000))
  } else await act(() => vi.advanceTimersByTimeAsync(21_000))
  expect(video.currentTime > 20).toBe(action === 'slow')
  expect(video.paused).toBe(action !== 'slow')
  const retry = action === 'timeout' || action === 'proxy'
  expect(asked).toHaveLength(asksBefore + Number(retry))
  expect(Boolean(player.current.failure)).toBe(action === 'file')
  if (!retry) return
  expect(asked[asksBefore]).toMatchObject({
    exactQuality: 2160,
    expectedFile: id('b'),
  })
  expect(opened(player)).toBe(id('b'))
  const next = document.createElement('video')
  await act(async () => void player.current.attach(next))
  await act(() => vi.advanceTimersByTimeAsync(60_000))
  expect(asked).toHaveLength(asksBefore + 1)
  expect(player.current.failure).toBeDefined()
})

it('reopens the same direct URL without reviving its expired ref', async () => {
  vi.useFakeTimers()
  files = [file(1, 'a', 2160)]
  const player = open()
  await act(() => player.current.chooseSource(1))
  const firstUrl = player.current.source?.url
  expect(firstUrl).toBeDefined()
  expect(player.current.source?.deliveryAttempt).toBeUndefined()
  const expired = document.createElement('video')
  const attach = player.current.attach
  await act(async () => void attach(expired))
  await act(() => vi.advanceTimersByTimeAsync(31_000))
  expect(player.current.failure).toBeDefined()
  await act(() => player.current.chooseSource(1))
  expect(player.current.source?.url).toBe(firstUrl)
  expect(player.current.failure).toBeUndefined()
  const next = document.createElement('video')
  await act(async () => void player.current.attach(next))
  await act(async () => void attach(expired))
  expect(player.current.video()).toBe(next)
  await act(() => vi.advanceTimersByTimeAsync(31_000))
  expect(player.current.failure).toBeDefined()
  expect(asked).toHaveLength(2)
})

it('refuses a dubbed 4K copy when the direct original never opens', async () => {
  vi.useFakeTimers()
  originalAudio = ['ja']
  files = [file(1, 'a', 2160, ['ja']), file(2, 'b', 2160, ['pt-BR'])]
  const props = at(1)
  const player = open({
    ...props,
    profile: { ...props.profile, preferredAudioLanguage: 'original' },
  })
  await act(() => player.current.chooseQuality(2160))
  const video = document.createElement('video')
  await act(async () => void player.current.attach(video))
  first = id('b')
  await act(() => vi.advanceTimersByTimeAsync(31_000))
  expect(asked[1]).toMatchObject({ exactQuality: 2160, requestedAudio: 'ja' })
  expect(player.current.source?.fileId).not.toBe(id('b'))
  expect(player.current.failure).toBeDefined()
})

it('ignores a late direct error while and after a new 4K copy opens', async () => {
  vi.useFakeTimers()
  files = [file(1, 'a', 2160), file(2, 'b', 2160)]
  const player = open()
  await act(() => player.current.chooseQuality(2160))
  const old = document.createElement('video')
  const attach = player.current.attach
  await act(async () => void attach(old))
  const pending = Promise.withResolvers<void>()
  held = pending.promise
  await act(() => vi.advanceTimersByTimeAsync(31_000))
  expect(asked).toHaveLength(2)
  await act(async () => void attach(old))
  expect(player.current.video()).toBeNull()
  await act(async () => void player.current.mediaFailed(old, 1))
  await act(async () => pending.resolve())
  expect(player.current.source?.fileId).toBe(id('b'))
  const next = document.createElement('video')
  await act(async () => void player.current.attach(next))
  await act(async () => player.current.mediaFailed(old, 1))
  expect(player.current.video()).toBe(next)
  expect(asked).toHaveLength(2)
  expect(player.current.failure).toBeUndefined()
  await act(async () => player.current.mediaFailed(next, 2))
  expect(player.current.failure).toBeDefined()
})

it('gives Retry a fresh deadline for the same direct 4K link', async () => {
  vi.useFakeTimers()
  files = [file(1, 'a', 2160), file(2, 'b', 2160)]
  const player = open()
  await act(() => player.current.chooseQuality(2160))
  for (const letter of ['a', 'b']) {
    expect(player.current.source?.fileId).toBe(id(letter))
    const video = document.createElement('video')
    await act(async () => void player.current.attach(video))
    await act(() => vi.advanceTimersByTimeAsync(31_000))
  }
  expect(player.current.failure).toBeDefined()
  const url = player.current.source?.url
  first = id('b')
  await act(() => player.current.play(0))
  expect(player.current.source?.url).toBe(url)
  expect(player.current.failure).toBeUndefined()
  const next = document.createElement('video')
  await act(async () => void player.current.attach(next))
  expect(player.current.video()).toBe(next)
  await act(() => vi.advanceTimersByTimeAsync(31_000))
  expect(player.current.source?.fileId).toBe(id('a'))
})

it.each(['standalone', 'download'])(
  'bounds a quick original 4K pick before loadstart (%s)',
  async (mode) => {
    vi.useFakeTimers()
    originalAudio = ['ja']
    files = [file(1, 'a', 2160, ['ja']), file(2, 'b', 2160, ['ja'])]
    throughProxy({
      selfSufficient: mode === 'standalone',
      download: 'ABCDEFGH12345',
    })
    const props = at(1)
    const player = open({
      ...props,
      profile: { ...props.profile, preferredAudioLanguage: 'original' },
    })
    const pending = Promise.withResolvers<void>()
    held = pending.promise
    act(() => void player.current.play(0))
    await act(() => vi.advanceTimersByTimeAsync(223))
    await act(async () => player.current.viewing.pickQuality(2160))
    await act(() => vi.advanceTimersByTimeAsync(790))
    await act(async () => pending.resolve())
    expect(player.current.source?.fileId).toBe(id('a'))
    const before = asked.length
    const video = document.createElement('video')
    expect(player.current.source?.converted).toBeDefined()
    await act(async () => void player.current.attach(video))
    await act(() => vi.advanceTimersByTimeAsync(80_000))
    expect(asked).toHaveLength(before + 1)
    expect(asked[before]).toMatchObject({
      exactQuality: 2160,
      requestedAudio: 'ja',
    })
    expect(player.current.source?.fileId).toBe(id('b'))
  },
)

/** hls.js on `video`, whose Motor answers the first segment and none after. */
function remuxReader(video: HTMLVideoElement, bound = false) {
  const limits: { maxTimeToFirstByteMs: number; maxLoadTimeMs: number }[] = []
  class Loader {
    load(
      context: { frag: { sn: number } },
      options: { loadPolicy: (typeof limits)[number] },
      callbacks: { onSuccess: () => void },
    ) {
      limits.push(options.loadPolicy)
      if (context.frag.sn === 0) callbacks.onSuccess()
    }
    abort() {}
    destroy() {}
  }
  const stopLoad = vi.fn<() => void>()
  const engine = {
    config: {
      maxBufferLength: 30,
      loader: Loader,
      fragLoadPolicy: { default: { maxTimeToFirstByteMs: 10_000 } },
    },
    media: video,
    on: () => {},
    off: () => {},
    stopLoad,
    startLoad: () => {},
  }
  const detach = bound
    ? undefined
    : readBy(
        video,
        playlistReading(video, () => ({ engine })),
      )
  const release = guardSegments(
    engine as unknown as Parameters<typeof guardSegments>[0],
    {
      only: () => true,
      startsAt: () => 0,
      hadItsTime: () => false,
      again: () => {},
      lost: () => {},
    },
  )
  function load(sn: number, type = 'main') {
    const loader = new engine.config.loader()
    loader.load(
      { frag: { sn, type } } as never,
      {
        loadPolicy: { maxTimeToFirstByteMs: 10_000, maxLoadTimeMs: 120_000 },
      },
      { onSuccess: () => {} },
    )
    return loader
  }
  load(0).destroy()
  return {
    load,
    limits,
    engine,
    stopLoad,
    close() {
      release()
      detach?.()
    },
  }
}

it.each(['slow', 'pause', 'manual', 'viewer'])(
  'waits for a segment the Motor still owes, past any stall limit (%s)',
  async (action) => {
    const { player, props, rerender } = await openRemux(action)
    const { video } = filmingVideo()
    const reload = vi.spyOn(video, 'load')
    const reader = remuxReader(video)
    await act(async () => void player.current.attach(video))
    await act(async () => player.current.loaded(video))
    Object.defineProperty(video, 'readyState', { get: () => 2 })
    first = id('b')
    reader.load(1)
    act(() => {
      video.currentTime = 4.023494
    })
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
    await pass(12_000)
    if (action === 'pause') act(() => video.pause())
    if (action === 'viewer') rerender({ ...props, person: 'other' })
    await pass(100_000)
    // The Motor says when it gives up on one: only a hung Motor meets ours.
    expect(reader.limits[1]).toMatchObject({
      maxTimeToFirstByteMs: 0,
      maxLoadTimeMs: 250_000,
    })
    expect(asked).toHaveLength(1)
    expect(reload).not.toHaveBeenCalled()
    expect(reader.stopLoad).not.toHaveBeenCalled()
    expect(player.current.failure).toBeUndefined()
    reader.close()
  },
)

it('a subtitle that is late is not a segment the film waits for', () => {
  const { video } = filmingVideo()
  const reader = remuxReader(video)
  reader.load(1, 'subtitle')
  expect(awaitsSegment(video)).toBe(false)
  expect(reader.limits[1]!.maxTimeToFirstByteMs).toBe(10_000)
  reader.load(1)
  expect(awaitsSegment(video)).toBe(true)
  reader.close()
})

it('keeps the prepared alternative eligible during a slow Motor segment', async () => {
  const { player } = await openRemux('challenger')
  const { video } = filmingVideo()
  const reader = remuxReader(video)
  await act(async () => void player.current.attach(video))
  await act(async () => player.current.loaded(video))
  await act(async () => player.current.playingVideo(video))
  Object.defineProperty(video, 'readyState', { get: () => 2 })
  reader.load(1)
  await act(() => vi.advanceTimersByTimeAsync(16_500))
  expect(player.current.replacement?.source.fileId).toBe(id('b'))
  await ready(player)
  expect(player.current.source?.fileId).toBe(id('b'))
  reader.close()
})

it.each(['wait', 'replace', 'pause', 'unmount'])(
  'keeps waiting for the segment through Video.js promotion (%s)',
  async (action) => {
    const { player } = await openRemux('hung')
    const adapter: { current: HlsJsAdapter | null } = { current: null }
    const events: string[] = []
    let reader: ReturnType<typeof remuxReader> | undefined
    const expose = (media: HlsJsAdapter | null) => {
      adapter.current = media
      events.push('reader')
      return () => {
        events.push('release')
        reader?.close()
        adapter.current = null
      }
    }
    const preload = () => {
      events.push('preview')
      return () => {
        events.push('unpreview')
      }
    }
    const active = (video: HTMLVideoElement | null) => {
      events.push('active')
      return player.current.attach(video)
    }
    function Film({ preview, file }: { preview: boolean; file: string }) {
      const ref = usePlaylistRef(adapter, preview ? preload : active)
      return <HlsJsVideo key={file} mediaRef={expose} ref={ref} />
    }
    const view = render(<Film preview file="a" />)
    const video = view.container.querySelector('video')!
    const initial = adapter.current
    Object.defineProperties(video, {
      readyState: { get: () => 2 },
      paused: { get: () => false },
      duration: { get: () => 6000 },
      play: { value: async () => {} },
    })
    reader = remuxReader(video, true)
    reader.load(1)
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
    await pass(6_000)
    view.rerender(<Film preview={false} file="a" />)
    expect(events).toEqual(['reader', 'preview', 'unpreview', 'active'])
    expect(view.container.querySelector('video')).toBe(video)
    expect(adapter.current).toBe(initial)
    expect(awaitsSegment(video)).toBe(true)
    await act(async () => player.current.loaded(video))
    first = id('b')
    if (action === 'replace') view.rerender(<Film preview file="b" />)
    if (action === 'unmount') view.unmount()
    if (action === 'pause') fireEvent.pause(video)
    await pass(60_000)
    expect(awaitsSegment(video)).toBe(action === 'wait' || action === 'pause')
    expect(asked).toHaveLength(1)
    if (action !== 'unmount') view.unmount()
    expect(adapter.current).toBeNull()
    expect(events.filter((e) => e === 'active')).toHaveLength(1)
    expect(events.filter((e) => e === 'release')).toHaveLength(
      action === 'replace' ? 2 : 1,
    )
  },
)

it('starts a fresh reading when a different HLS reader takes the same video', () => {
  vi.useFakeTimers()
  const { video } = filmingVideo()
  const old = remuxReader(video)
  const adapter = { current: { engine: old.engine } }
  const preload = () => undefined
  const binding = renderHook(() => usePlaylistRef(adapter, preload))
  let detach: (() => void) | undefined
  act(() => {
    detach = binding.result.current(video)
  })
  old.load(1)
  expect(awaitsSegment(video)).toBe(true)
  act(() => detach?.())
  const replacement = remuxReader(video)
  adapter.current = { engine: replacement.engine }
  act(() => {
    detach = binding.result.current(video)
  })
  expect(awaitsSegment(video)).toBe(false)
  old.close()
  replacement.load(1)
  expect(awaitsSegment(video)).toBe(true)
  act(() => detach?.())
  replacement.close()
  expect(vi.getTimerCount()).toBe(0)
})

async function attachRemux(player: Opened) {
  const screen = filmingVideo()
  const { video } = screen
  const reader = remuxReader(video)
  const reload = vi.spyOn(video, 'load')
  await act(async () => void player.current.attach(video))
  await act(async () => player.current.loaded(video))
  return { ...screen, reader, reload }
}

it.each([
  'second',
  'third',
  'ready',
  'manual',
  'pause',
  'pagehide',
  'seek',
  'replace',
  'challenger',
])(
  'a fast Motor opening never reloads a stalled episode blob (%s)',
  async (action) => {
    Object.assign(HTMLMediaElement, { HAVE_METADATA: 1, HAVE_FUTURE_DATA: 3 })
    const { player } = await openRemux(action)
    first = id('b')
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
    const { video, reader, reload, film, run } = await attachRemux(player)
    await act(async () => player.current.playingVideo(video))
    act(() => {
      video.currentTime = 0.04
    })
    const sn = action === 'third' ? 2 : 1
    // The ones before it came.
    for (let n = 1; n < sn; n++) reader.load(n).destroy()
    const segment = reader.load(sn)
    await act(() => run(7900))
    film.goes = false
    film.picture = false
    Object.defineProperty(video, 'readyState', {
      get: () => 2,
      configurable: true,
    })
    const during: Acts = {
      pause: () => act(() => video.pause()),
      pagehide: () =>
        act(() => void window.dispatchEvent(new Event('pagehide'))),
      replace: () =>
        act(async () => void player.current.attach(filmingVideo().video)),
      seek: () =>
        act(() => {
          video.currentTime = 80
        }),
    }
    await does(during, action)
    await pass(2103)
    segment.destroy()
    reader.load(sn)
    await pass(10_002)
    if (action === 'ready')
      Object.defineProperty(video, 'readyState', { get: () => 4 })
    const challenged = action === 'challenger'
    expect(player.current.replacement?.source.fileId).toBe(
      challenged ? id('b') : undefined,
    )
    if (challenged) {
      const alternative = filmingVideo().video
      Object.defineProperty(alternative, 'audioTracks', {
        value: [{ language: 'ja', enabled: true }],
      })
      await act(async () => player.current.replacement?.check(alternative))
    }
    await pass(4000)
    expect(reload).not.toHaveBeenCalled()
    expect(asked).toHaveLength(1 + Number(challenged))
    expect(player.current.failure).toBeUndefined()
    expect(opened(player)).toBe(id(challenged ? 'b' : 'a'))
    reader.close()
    if (!challenged) return
    expect(reader.stopLoad).not.toHaveBeenCalled()
    first = id('c')
    const next = await attachRemux(player)
    expect(next.video.currentTime).toBeCloseTo(7.94, 4)
    // Metadata and seeking back to the old position are not forward motion.
    Object.defineProperty(next.video, 'readyState', { get: () => 2 })
    await pass(26_000)
    expect(next.reload).not.toHaveBeenCalled()
    expect(next.video.currentTime).toBeCloseTo(7.94, 4)
    expect(asked).toHaveLength(2)
    expect(askedFor(1).requestedAudio).toBe('ja')
    expect(player.current.failure).toBeDefined()
    next.reader.close()
    await act(() => player.current.chooseSource(3))
    expect(asked).toHaveLength(3)
    expect(opened(player)).toBe(id('c'))
    expect(player.current.source?.manual).toBe(true)
    expect(player.current.failure).toBeUndefined()
  },
)
