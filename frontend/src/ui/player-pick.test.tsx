// @vitest-environment happy-dom
// A pick in Qualidade, Voz or Fonte that opens another file (#3914): the film
// goes on until the new file is ready, and what is said meanwhile.
import { tracks } from './reel.fixture'
import { receiveFailures } from '@filmes/finder/failure-report'
import { siteFailures } from '@filmes/finder/web-failure-report'
import { usePlayer, type FilmPlayerProps } from '@filmes/finder/web-player'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import {
  afterEach,
  beforeEach,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vite-plus/test'
import { SLOW_FILE, SLOW_FIRST, SLOW_STEP } from '../../test/slow-last-file'
import { film } from './film-props.fixture'
import { qualityGroup } from './player-choices'

type Body = {
  episodeId?: string
  season?: number
  pickedFile?: true
  list?: boolean
  exactQuality?: number
  anyAudio?: boolean
  marksAudio?: boolean
  audio?: string
  expectedFile?: string
  maxResolution?: number
  acceptedAudio?: string[]
  requestedAudio?: string
  from: number
  manual?: boolean
  failedFiles: string[]
}
type File = {
  next: number
  fileId: string
  resolution: number
  audio: string[]
  audioEvidence?: 'confirmed'
  unplayable?: true
}
const id = (letter: string) => letter.repeat(64)
const file = (
  next: number,
  letter: string,
  resolution: number,
  audio = ['pt-BR'],
): File => ({ next, fileId: id(letter), resolution, audio })

let files: File[]
/** The files the server does not open. */
let refused: Set<string>
/** The files the debrid is slow to open: another one plays in their place. */
let slow: Set<string>
let asked: Body[]
let preparing: string | undefined
/** The server says what it passed over before its answer, as it does for a
 * page that asks for the steps. */
let tells: boolean
let restricted: string | undefined
/** What the server answers in place of a file, in turn. */
let steps: object[]
/** The server answers in the order of the list, whatever is asked for. */
let lists: boolean
/** The file that it answers with, whatever the order. */
let first: string | undefined
/** It answers with a file of no name, or with one that was left out. */
let stubborn: string | undefined
/** The requests after so many get no answer. */
let holdsAfter: number | undefined
/** What the resolver waits for. */
let held: Promise<void> | undefined
/** The Relatórios de falha that left. */
let reported: { code: string; ending?: string; file?: { id?: string } }[]
let stopReports: () => void

/** What each report says went wrong, and of which file. */
async function codes() {
  await act(() => new Promise((done) => setTimeout(done)))
  return reported.map(({ code, file }) => [code, file?.id])
}

/** As the server: the language asked for before any other, and in each the
 * quality asked for, the ones below, then above, up to what Ajustes allows. */
function ranked(body: Body) {
  const { exactQuality: exact, maxResolution: cap = 2160 } = body
  const { requestedAudio, acceptedAudio } = body
  const only = requestedAudio ? [requestedAudio] : acceptedAudio
  if (!exact || lists) return files
  const away = ({ audio }: File) => Number(audio[0] !== body.audio)
  const place = ({ resolution }: File) =>
    resolution > exact ? 9999 + resolution : exact - resolution
  return files
    .filter(
      ({ resolution, audio }) =>
        resolution <= cap && (!only || only.includes(audio[0]!)),
    )
    .toSorted((a, b) => away(a) - away(b) || place(a) - place(b))
}
function wanted(body: Body) {
  if (body.manual) return files.find((f) => f.next === body.from + 1)
  if (first) return files.find(({ fileId }) => fileId === id(first!))
  if (stubborn) return ranked(body)[0]
  return ranked(body).find(
    (f) =>
      !f.unplayable &&
      !body.failedFiles.includes(f.fileId) &&
      !refused.has(f.fileId) &&
      !slow.has(f.fileId),
  )
}

/** What the server says of the files it could not open for `body`. */
function passed(body: Body) {
  if (!tells || body.manual) return
  const failures: Record<string, string> = {}
  for (const { fileId } of ranked(body))
    if (slow.has(fileId)) failures[fileId] = 'file_stalled'
    else if (refused.has(fileId)) failures[fileId] = 'no_source'
    else if (fileId === preparing) failures[fileId] = 'preparing'
  return { failures }
}

/** What the server answers of a file that it names in its refusal. */
function refusedFile({ manual }: Body, file?: string) {
  if (file && file === restricted)
    return Response.json({ error: 'file_restricted' }, { status: 451 })
  if (file && manual && slow.has(file))
    return Response.json(
      { error: 'no_source', failures: { [file]: 'file_stalled' } },
      { status: 404 },
    )
}

const saysNo = (error: string, status: number, more = {}) =>
  Response.json({ error, ...more }, { status })

/** The file opens for `body`. */
const opened = (body: Body, found: File) =>
  Response.json({
    ...found,
    originalAudio:
      body.episodeId === 'tt9000601' && body.season === 5
        ? files[0]?.audio
        : undefined,
    ...(stubborn === 'no name' && { fileId: undefined }),
    ...passed(body),
    url: 'https://link.example/' + found.fileId[0],
    sources: files.map((f) => f.next),
    sourceDetails: files,
  })

/** No answer, once it gave as many as it does. */
const goesSilent = async () => {
  if (asked.length > (holdsAfter ?? Infinity)) await new Promise(() => {})
}

async function resolveFile(body: Body) {
  if (!body.list) {
    asked.push(body)
    await goesSilent()
  }
  await held
  const found = wanted(body)
  const refusal = refusedFile(body, found?.fileId)
  if (refusal) return refusal
  if (!found || refused.has(found.fileId)) return saysNo('no_source', 404)
  if (found.fileId === preparing) return saysNo('preparing', 409, passed(body))
  return opened(body, found)
}

beforeEach(() => {
  localStorage.clear()
  files = [
    file(1, 'a', 720),
    file(2, 'b', 1080),
    file(3, 'c', 1080),
    file(4, 'd', 2160),
    file(5, 'e', 720, ['de']),
    file(6, 'f', 480),
  ]
  refused = new Set()
  slow = new Set()
  restricted = undefined
  preparing = undefined
  tells = false
  steps = []
  asked = []
  held = undefined
  lists = false
  first = stubborn = holdsAfter = undefined
  reported = []
  stopReports = receiveFailures(siteFailures('20261226.101500-7ac8dd0a4'))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/falhas')) {
      if (!init) return Response.json({ automatic: true })
      const { report } = JSON.parse(init.body as string) as {
        report: (typeof reported)[number]
      }
      reported.push(report)
      return new Response(null, { status: 204 })
    }
    if (!url.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [1] })
    const body = JSON.parse(init!.body as string) as Body
    const step = body.list ? undefined : steps.shift()
    if (!step) return resolveFile(body)
    asked.push(body)
    return Response.json(step, { status: 202 })
  })
})
afterEach(() => {
  cleanup()
  stopReports()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const props: FilmPlayerProps = {
  ...film,
  profile: { ...film.profile, maxResolution: 2160 },
}

/** The quality of the title's next play. */
const kept = () => {
  const { household, person, film } = props
  const owner = JSON.stringify([household, person, film])
  const height = localStorage.getItem('finder:quality:' + owner)
  return height ? Number(height) : undefined
}

/** An element whose file is open, at `time`. */
function element(time = 0, paused = true, more: PropertyDescriptorMap = {}) {
  const video = document.createElement('video')
  Object.defineProperties(video, {
    readyState: { value: 4 },
    paused: { value: paused, configurable: true },
    currentTime: { value: time, writable: true },
    textTracks: { value: Object.assign(new EventTarget(), { length: 0 }) },
    ...more,
  })
  return video
}

/** The title plays at 720p, 40 s in. */
async function playing(
  paused = false,
  maxResolution = 2160,
  more: PropertyDescriptorMap = {},
  episode?: FilmPlayerProps['episode'],
) {
  const profile = { ...props.profile, maxResolution }
  const { result } = renderHook(() =>
    usePlayer({ ...props, profile, episode }, () => {}),
  )
  const player = () => result.current
  await act(() => player().play(0))
  const video = element(0, paused, more)
  await act(async () => void player().attach(video))
  await act(async () => player().loaded(video))
  await act(async () => player().recovered())
  video.currentTime = 40
  asked = []
  const begin = (pick: () => unknown) => act(async () => void pick())
  return {
    player,
    video,
    quality: (height?: number) => begin(() => player().chooseQuality(height)),
    source: (next: number, language?: string) =>
      begin(() => player().chooseSource(next, language)),
    /** The file prepared beside the film shows a picture, or does not. */
    opens: () => act(async () => player().replacement!.check(element())),
    breaks: () => act(async () => player().replacement!.check()),
    file: () => player().source?.fileId?.[0],
    beside: () => player().replacement?.source.fileId?.[0],
    said: () => player().pick?.told,
    /** Qualidade, as the panel draws it. */
    rows: () =>
      qualityGroup(player(), player().source, () => {}).choices.map(
        ({ label, note }) => [label, note],
      ),
  }
}

async function interrupted(more: PropertyDescriptorMap = {}, confirmed = true) {
  if (confirmed)
    files = files.map((f) => ({ ...f, audioEvidence: 'confirmed' }))
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] })
  onTestFinished(() => void vi.useRealTimers())
  Object.assign(HTMLMediaElement, { HAVE_FUTURE_DATA: 3 })
  let waiting = false
  const view = await playing(
    false,
    2160,
    {
      ...more,
      readyState: { get: () => (waiting ? 2 : 4) },
    },
    { episodeId: 'tt9000601', season: 5, episode: 13, code: 'T5E13' },
  )
  return {
    ...view,
    turn: (event: 'waiting' | 'playing') => {
      waiting = event === 'waiting'
      view.video.dispatchEvent(new Event(event))
    },
    buffer: async (ms: number) => {
      waiting = true
      await pass(ms)
    },
    advance: async () => {
      waiting = false
      view.video.currentTime++
      await pass(1000)
    },
  }
}

it.each(['seeking', 'pause'])(
  'waits between samples open one preview and %s allows a fresh window',
  async (event) => {
    files = [file(1, 'a', 720, ['ja']), file(2, 'b', 720, ['ja'])]
    const view = await interrupted()
    async function repeat(count: number) {
      for (let i = 0; i < count; i++) {
        await pass(50)
        view.turn('waiting')
        await pass(400)
        await act(async () => view.turn('playing'))
        await pass(50)
      }
    }
    await view.advance()
    await repeat(19)
    expect(asked).toHaveLength(0)
    await repeat(1)
    expect(view.beside()).toBe('b')
    const stale = view.player().replacement!
    await act(async () => {
      view.video.dispatchEvent(new Event(event))
      stale.check(element())
    })
    expect(view.file()).toBe('a')
    expect(view.beside()).toBeUndefined()
    await view.advance()
    await repeat(19)
    expect(asked).toHaveLength(1)
    await repeat(1)
    expect(asked).toHaveLength(2)
    await view.opens()
    expect(view.file()).toBe('b')
  },
)

it('choosing the playing quality cancels an automatic lower preview', async () => {
  files = [file(1, 'a', 1080, ['ja']), file(2, 'b', 720, ['ja'])]
  const view = await interrupted()
  for (let i = 0; i < 4; i++) {
    await view.advance()
    await view.buffer(2000)
  }
  const preview = view.player().replacement!
  expect(view.beside()).toBe('b')
  await view.quality(1080)
  await act(async () => preview.check(element()))
  expect(view.file()).toBe('a')
  expect(view.beside()).toBeUndefined()
})

it('short stalls refuse a listed 1080p copy that decodes at 720p, and leave the fixed quality for a real 720p one (#6253)', async () => {
  files = [
    file(1, 'a', 1080, ['ja']),
    file(2, 'b', 1080, ['ja']),
    file(3, 'c', 720, ['ja']),
  ]
  const view = await interrupted()
  await view.quality(1080)
  asked = []
  for (let i = 0; i < 4; i++) {
    await view.advance()
    await view.buffer(2000)
  }
  expect(view.beside()).toBe('b')
  const video = element(0, true, {
    videoWidth: { value: 1280 },
    videoHeight: { value: 720 },
  })
  await act(async () => view.player().replacement!.check(video))
  expect(view.file()).toBe('a')
  expect(view.beside()).toBe('c')
  expect(asked).toHaveLength(2)
})

it('short stalls reach 720p within three probes despite three broken 1080p alternatives', async () => {
  files = [
    file(1, 'a', 1080, ['ja']),
    file(2, 'b', 1080, ['ja']),
    file(3, 'c', 1080, ['ja']),
    file(4, 'd', 1080, ['ja']),
    file(5, 'e', 720, ['ja']),
  ]
  const view = await interrupted()
  for (let i = 0; i < 4; i++) {
    await view.advance()
    await view.buffer(2000)
  }
  await view.breaks()
  await view.breaks()
  expect(view.beside()).toBe('e')
  expect(view.file()).toBe('a')
  await view.opens()
  expect(view.file()).toBe('e')
  expect(asked.map((body) => body.expectedFile)).toEqual([
    id('b'),
    id('c'),
    id('e'),
  ])
})

it('a stall needs more than listed audio and keeps the fixed decoded quality', async () => {
  files = ['a', 'b', 'c', 'd'].map((letter, i) =>
    file(i + 1, letter, 720, ['ja']),
  )
  const view = await interrupted({}, false)
  await act(async () => void view.player().chooseQuality(720, 'ja'))
  await view.advance()
  await view.buffer(8000)
  expect(view.beside()).toBe('b')
  await view.opens()
  expect(view.file()).toBe('a')
  const original = (height: number) =>
    element(41, true, {
      audioTracks: { value: [{ language: 'ja', enabled: true }] },
      videoWidth: { value: 0 },
      videoHeight: { value: height },
    })
  await act(async () => view.player().replacement!.check(original(480)))
  expect(view.file()).toBe('a')
  expect(view.beside()).toBe('d')
  await act(async () => view.player().replacement!.check(original(720)))
  expect(view.file()).toBe('d')
})

it('short stalls keep the original playing until another original opens at the current mark', async () => {
  files = [
    file(1, 'a', 720, ['ja']),
    file(2, 'b', 720),
    file(3, 'c', 720, ['ja']),
  ]
  const {
    advance,
    buffer,
    player,
    beside,
    opens,
    file: current,
  } = await interrupted()
  for (let i = 0; i < 4; i++) {
    await advance()
    expect(beside()).toBeUndefined()
    await buffer(2000)
  }
  expect(current()).toBe('a')
  expect(beside()).toBe('c')
  expect(asked).toMatchObject([
    {
      expectedFile: id('c'),
      requestedAudio: 'ja',
      episodeId: 'tt9000601',
      season: 5,
      episode: 13,
    },
  ])
  await opens()
  expect(current()).toBe('c')
  const next = element()
  await act(async () => void player().attach(next))
  await act(async () => player().loaded(next))
  expect(next.currentTime).toBe(44)
})

it('confirming the current quality cancels a rescue before its late picture', async () => {
  files = [file(1, 'a', 720, ['ja']), file(2, 'b', 720, ['ja'])]
  const view = await interrupted()
  for (let i = 0; i < 4; i++) {
    await view.advance()
    await view.buffer(2000)
  }
  expect(view.beside()).toBe('b')
  const preview = view.player().replacement!
  await act(async () => void view.player().chooseQuality(720, 'ja'))
  expect(view.beside()).toBeUndefined()
  await act(async () => preview.check(element()))
  expect(view.beside()).toBeUndefined()
  expect(view.file()).toBe('a')
  expect(view.player().pickedQuality).toBe(720)
})

it('short stops during a predicted change share one preview and a seek cancels it', async () => {
  files = [file(1, 'a', 720, ['ja']), file(2, 'b', 720, ['ja'])]
  const view = await interrupted({
    buffered: { value: { length: 1, start: () => 0, end: () => 44 } },
  })
  for (let i = 0; i < 4; i++) {
    await view.advance()
    await view.buffer(2000)
  }
  expect(asked).toHaveLength(1)
  expect(view.beside()).toBe('b')
  const preview = view.player().replacement!
  await act(async () => {
    view.video.dispatchEvent(new Event('seeking'))
    preview.check(element())
  })
  expect(view.beside()).toBeUndefined()
  expect(view.file()).toBe('a')
})

it('short stops during a predicted change leave the preview for those after it (#5304)', async () => {
  files = [file(1, 'a', 720, ['ja']), file(2, 'b', 720, ['ja'])]
  let ranges = 1
  const view = await interrupted({
    buffered: {
      get: () => ({ length: ranges, start: () => 0, end: () => 44 }),
    },
  })
  for (let i = 0; i < 5; i++) {
    await view.advance()
    await view.buffer(2000)
  }
  expect(view.beside()).toBe('b')
  await act(async () => void view.video.dispatchEvent(new Event('seeking')))
  expect(view.beside()).toBeUndefined()
  // With nothing held no slowness is predicted: only the stops ask.
  ranges = 0
  await view.advance()
  await view.buffer(8500)
  expect(view.beside()).toBe('b')
  expect(asked).toHaveLength(2)
})

it('a stalled episode tries its quality first and rejects a shorter cut before stepping down', async () => {
  files = [
    file(1, 'a', 720, ['ja']),
    file(2, 'b', 480, ['ja']),
    file(3, 'c', 720, ['ja']),
  ]
  const view = await interrupted({ duration: { value: 1200 } })
  await view.advance()
  await view.buffer(8000)
  expect(view.beside()).toBe('c')
  const short = element(41, true, { duration: { value: 780 } })
  await act(async () => view.player().replacement!.check(short))
  expect(view.file()).toBe('a')
  expect(view.beside()).toBe('b')
  await view.opens()
  expect(view.file()).toBe('b')
  expect(asked).toHaveLength(2)
})

it('does not trade the original dialogue for a dub on a higher episode quality', async () => {
  files = [file(1, 'a', 720, ['ja']), file(2, 'b', 2160, ['pt-BR'])]
  const view = await interrupted()
  await view.quality(2160)
  expect(view.beside()).toBeUndefined()
  expect(view.file()).toBe('a')
  expect(view.video.currentTime).toBe(40)
})

it('a stalled episode never falls through to a dub after the retry', async () => {
  files = [file(1, 'a', 720, ['ja']), file(2, 'b', 720)]
  const view = await interrupted()
  await view.advance()
  await view.buffer(8500)
  expect(asked).toHaveLength(0)
  await act(async () => void view.player().play(1, true, 'stalled'))
  expect(view.file()).not.toBe('b')
})

it.each(['pt-BR', undefined])(
  'keeps the manual caption choice %s on a continuous stall',
  async (subtitle) => {
    files = [file(1, 'a', 720, ['en']), file(2, 'b', 720, ['en'])]
    const before = tracks()
    const view = await interrupted(before.fakes)
    act(() => before.turns('en', subtitle))
    await view.advance()
    await view.buffer(8000)
    await view.opens()
    const after = tracks()
    const next = element(0, true, after.fakes)
    vi.spyOn(next, 'play').mockResolvedValue()
    await act(async () => void view.player().attach(next))
    await act(async () => view.player().loaded(next))
    expect(view.file()).toBe('b')
    expect(after.on()).toEqual({ voice: 'en', subtitle })
  },
)

it('rejects a dubbed track behind an original label and plays on without PT-BR', async () => {
  files = ['a', 'b', 'c'].map((letter, i) => file(i + 1, letter, 720, ['ja']))
  const view = await interrupted()
  await view.advance()
  await view.buffer(8000)
  const dub = element(0, true, {
    audioTracks: { value: [{ language: 'pt-BR', enabled: true }] },
  })
  await act(async () => view.player().replacement!.check(dub))
  expect(view.file()).toBe('a')
  expect(view.beside()).toBe('c')
  await view.opens()
  const next = element()
  const play = vi.spyOn(next, 'play').mockResolvedValue()
  await act(async () => void view.player().attach(next))
  await act(async () => view.player().loaded(next))
  expect(view.file()).toBe('c')
  expect(play).toHaveBeenCalled()
})

it('consent keeps the original and refuses a dubbed preview before resuming without PT-BR', async () => {
  files = [
    file(1, 'a', 720, ['ja']),
    file(2, 'b', 1080, ['ja']),
    file(3, 'c', 480, ['ja']),
    file(4, 'd', 480, ['ja']),
  ]
  const view = await interrupted()
  refused.add(id('b'))
  await view.quality(1080)
  expect(view.player().qualityOffer?.height).toBe(1080)
  files.push(files.shift()!)
  await act(async () => view.player().qualityOffer!.accept())
  expect(asked.at(-1)?.requestedAudio).toBe('ja')
  expect(view.beside()).toBe('c')
  const dub = element(0, true, {
    audioTracks: { value: [{ language: 'pt-BR', enabled: true }] },
  })
  await act(async () => view.player().replacement!.check(dub))
  expect(view.file()).toBe('a')
  expect(view.beside()).toBe('d')
  await view.opens()
  expect(view.file()).toBe('d')
  expect(kept()).toBeUndefined()
})

it('a cancelled preview cannot take over when the resolver answers late', async () => {
  files = [file(1, 'a', 720, ['ja']), file(2, 'c', 720, ['ja'])]
  const view = await interrupted()
  await view.advance()
  const late = Promise.withResolvers<void>()
  held = late.promise
  await view.buffer(8000)
  expect(asked).toHaveLength(1)
  await act(async () => {
    view.video.dispatchEvent(new Event('seeking'))
    late.resolve()
  })
  expect(view.beside()).toBeUndefined()
  expect(view.file()).toBe('a')
})

it('three broken previews leave the current file alone and never start another round', async () => {
  files = ['a', 'b', 'c', 'd', 'e'].map((letter, index) =>
    file(index + 1, letter, 720, ['ja']),
  )
  const view = await interrupted()
  await view.advance()
  await view.buffer(8000)
  for (let i = 0; i < 3; i++) await view.breaks()
  await view.advance()
  await view.buffer(9000)
  expect(asked).toHaveLength(3)
  expect(view.beside()).toBeUndefined()
  expect(view.file()).toBe('a')
})

it('says the quality at once, and the film goes on until the new file has a picture', async () => {
  const { promise, resolve } = Promise.withResolvers<void>()
  const { player, quality, opens, file, beside, said, video } = await playing()
  const before = player().source
  held = promise
  await quality(1080)
  expect(said()).toEqual({
    button: '1080p',
    changing: true,
    notice: 'Mudando para 1080p…',
  })
  // Nothing covers the film while the server looks.
  expect(player().recovering).toBe('')
  expect(player().source).toBe(before)
  await act(async () => resolve())
  expect(beside()).toBe('b')
  expect(file()).toBe('a')
  expect(said()?.changing).toBe(true)
  video.currentTime = 52
  await opens()
  expect(file()).toBe('b')
  expect(said()).toBeUndefined()
  expect(player().source?.told).toBe('Tocando em 1080p.')
  const next = element()
  const play = vi.spyOn(next, 'play').mockResolvedValue()
  await act(async () => void player().attach(next))
  await act(async () => player().loaded(next))
  expect(next.currentTime).toBe(52)
  expect(play).toHaveBeenCalled()
})

it('skips a blocked voice and refuses a stale tap on its alias', async () => {
  files.push(file(7, 'e', 720, ['de']), file(8, 'g', 720, ['de']))
  const { source, beside, opens, file: current } = await playing(true)
  restricted = id('e')
  await source(5, 'de')
  expect(beside()).toBe('g')
  await opens()
  await source(7)
  expect(asked.map((body) => body.expectedFile)).toEqual([id('e'), id('g')])
  expect(current()).toBe('g')
})

it('a source cannot switch to another file under the same number', async () => {
  const { source, file: current, beside } = await playing(true)
  files = [files[0], file(2, 'x', 1080)]
  await source(2)
  expect(asked[0].expectedFile).toBe(id('b'))
  expect(beside()).toBeUndefined()
  expect(current()).toBe('a')
})

it('checks the decoded quality before switching to a labelled copy', async () => {
  const { player, quality, file, beside } = await playing(true)
  await quality(1080)
  const picture = async (width: number, height: number) => {
    const video = element()
    Object.defineProperties(video, {
      videoWidth: { value: width },
      videoHeight: { value: height },
    })
    await act(async () => player().replacement!.check(video))
  }
  await picture(1280, 720)
  expect(file()).toBe('a')
  expect(beside()).toBe('c')
  await picture(1920, 800)
  expect(file()).toBe('c')
  expect(kept()).toBe(1080)
})

it('a film she paused stays paused in the new file', async () => {
  const { player, quality, opens } = await playing(true)
  await quality(1080)
  await opens()
  const next = element()
  const play = vi.spyOn(next, 'play').mockResolvedValue()
  await act(async () => void player().attach(next))
  await act(async () => player().loaded(next))
  expect(next.currentTime).toBe(40)
  expect(play).not.toHaveBeenCalled()
})

it('tries every file of the quality, and leaves the film alone when none opens', async () => {
  const { player, quality, breaks, beside, said } = await playing()
  const before = player().source
  refused = new Set([id('b')])
  await quality(1080)
  expect(beside()).toBe('c')
  await breaks()
  expect(player().replacement).toBeUndefined()
  expect(player().source).toBe(before)
  expect(player().pending).toBe(false)
  expect(player().failure).toBeUndefined()
  expect(said()).toEqual({
    button: '720p',
    changing: false,
    notice: '1080p não abriu. Continua em 720p.',
  })
  expect(player().pickedQuality).toBe(1080)
  expect(player().qualityOffer?.height).toBe(1080)
  expect(kept()).toBe(1080)
})

const UNTRIED = [
  ['Automática', 'agora em 720p'],
  ['4K', 'a confirmar'],
  ['1080p', 'a confirmar'],
  ['720p', 'já tocou'],
  ['480p', 'a confirmar'],
]

const FIXED = [['Automática', undefined], ...UNTRIED.slice(1)]

it('says which quality played, and takes one away once its last copy failed', async () => {
  tells = true
  const { player, quality, source, breaks, beside, rows, file, video } =
    await playing(true)
  expect(rows()).toEqual(UNTRIED)
  // Nothing is asked to find that out.
  expect(asked).toEqual([])
  refused = new Set([id('b')])
  await source(2)
  // The other copy may still open.
  expect(rows()).toEqual(UNTRIED)
  await quality(1080)
  expect(beside()).toBe('c')
  await breaks()
  expect(rows()).toEqual(FIXED.filter(([label]) => label !== '1080p'))
  expect(file()).toBe('a')
  expect(video).toMatchObject({ paused: true, currentTime: 40 })
  expect(player().failure).toBeUndefined()
  expect(asked).toHaveLength(3)
})

it('a quality whose copy was only slow is still offered, and opens when asked again', async () => {
  tells = true
  slow = new Set([id('b')])
  const { player, quality, opens, breaks, beside, rows, file } =
    await playing(true)
  await quality(1080)
  expect(beside()).toBe('c')
  await breaks()
  // The search of this pick goes on without it.
  expect(asked.at(-1)!.failedFiles).toEqual([id('b'), id('c')])
  expect(asked).toHaveLength(2)
  expect(file()).toBe('a')
  expect(rows()).toEqual(FIXED)
  slow.clear()
  await quality(1080)
  expect(asked.at(-1)!.failedFiles).toEqual([id('c')])
  expect(beside()).toBe('b')
  await opens()
  expect(file()).toBe('b')
  expect(player().failure).toBeUndefined()
})

it('a source she picked that was only slow keeps its quality', async () => {
  const { player, source, rows } = await playing(true)
  slow = new Set([id('d')])
  await source(4)
  expect(player().failure?.message).toMatch(/^Fonte 4 não abriu./)
  expect(rows()).toEqual(UNTRIED)
})

it('a voice whose file was only slow leaves the film as it is', async () => {
  const { player, source, file, rows } = await playing(true)
  slow = new Set([id('e')])
  await source(5, 'de')
  expect(file()).toBe('a')
  expect(player().failure?.message).toMatch(/^Alemão não abriu./)
  expect(asked.every((body) => body.requestedAudio === 'de')).toBe(true)
  expect(rows()).toEqual(UNTRIED)
})

it('the time of a request ends on a slow file: the next one opens the file left, and its quality stays', async () => {
  files = [
    { ...file(1, 'x', 2160), fileId: SLOW_FIRST },
    { ...file(2, 'x', 1080), fileId: SLOW_FILE },
    file(3, 'c', 720),
  ]
  slow = new Set([SLOW_FIRST, SLOW_FILE])
  steps = [SLOW_STEP]
  const { result } = renderHook(() => usePlayer(props, () => {}))
  await act(() => result.current.play(0))
  expect(asked).toHaveLength(2)
  expect(asked[0]).toMatchObject({ step: true, failedFiles: [] })
  expect(new Set(asked[1].failedFiles)).toEqual(
    new Set([SLOW_FIRST, SLOW_FILE]),
  )
  expect(result.current.source).toMatchObject({ fileId: id('c') })
  expect(result.current.copies.spent).toEqual([])
  expect(
    qualityGroup(result.current, result.current.source, () => {}).choices.map(
      ({ label }) => label,
    ),
  ).toEqual(['Automática', '4K', '1080p', '720p'])
})

/** What the requests after a pick ask for. */
const requests = () =>
  asked.map(({ exactQuality, anyAudio, manual, from, failedFiles }) => ({
    exactQuality,
    anyAudio,
    manual,
    from,
    failedFiles: failedFiles.map((file) => file[0]),
  }))
const both = [file(2, 'b', 720), file(3, 'c', 720), file(4, 'd', 1080)]

it.each([480, 1080])(
  'both copies of 720p fail over a film in %ip: 1080p does not open, and the film goes on',
  async (height) => {
    files = [file(1, 'a', height), ...both]
    const {
      player,
      quality,
      breaks,
      beside,
      file: plays,
      said,
    } = await playing()
    await quality(720)
    expect(beside()).toBe('b')
    await breaks()
    expect(beside()).toBe('c')
    await breaks()
    const pick = { exactQuality: 720, anyAudio: true, from: 0 }
    expect(requests()).toEqual([
      { ...pick, failedFiles: [] },
      { ...pick, failedFiles: ['b'] },
      { ...pick, failedFiles: ['b', 'c'] },
    ])
    expect(player().replacement).toBeUndefined()
    expect(plays()).toBe('a')
    expect(said()).toEqual({
      button: `${height}p`,
      changing: false,
      notice: `720p não abriu. Continua em ${height}p.`,
    })
    expect(player().pickedQuality).toBe(720)
    expect(kept()).toBe(720)
  },
)

it.each([480, 1080])(
  'a %ip answer cannot override an opening 720p pick',
  async (height) => {
    files = [...both, file(5, 'e', height)]
    refused = new Set([id('b'), id('c')])
    const { promise, resolve } = Promise.withResolvers<void>()
    held = promise
    const { result } = renderHook(() => usePlayer(props, () => {}))
    act(() => void result.current.play(0))
    await act(async () => result.current.viewing.pickQuality(720))
    first = 'e'
    await act(async () => resolve())
    expect(requests().at(-1)).toMatchObject({
      exactQuality: 720,
      anyAudio: true,
    })
    expect(result.current.source).toBeUndefined()
    expect(result.current.qualityOffer?.height).toBe(720)
    expect(kept()).toBe(720)
  },
)

it('a saved quality survives a failed start and recovers on retry', async () => {
  files = [file(1, 'a', 2160), file(2, 'b', 1080)]
  // Another height would play (#5985), but nothing opens.
  refused = new Set([id('a'), id('b')])
  const owner = JSON.stringify([props.household, props.person, props.film])
  localStorage.setItem('finder:quality:' + owner, '720')
  const { result } = renderHook(() => usePlayer(props, () => {}))
  await act(() => result.current.play(0))
  expect(requests()[0]).toMatchObject({ exactQuality: 720 })
  expect(result.current.source).toBeUndefined()
  const offer = result.current.qualityOffer!
  act(() => offer.dismiss())
  refused = new Set()
  files.push(file(3, 'c', 720))
  await act(() => result.current.play(0))
  act(() => offer.accept())
  expect(result.current.source?.fileId).toBe(id('c'))
  expect(kept()).toBe(720)
})

it('once both copies break the player asks before going above or below 720p', async () => {
  files = [file(1, 'a', 480), ...both]
  const { player, quality, opens, file: plays } = await playing()
  await quality(720)
  await opens()
  expect(plays()).toBe('b')
  await act(async () => void player().play(2, true))
  expect(plays()).toBe('c')
  expect(player().qualityOffer).toBeUndefined()
  asked = []
  await act(async () => void player().play(3, true))
  expect(player().qualityOffer?.height).toBe(720)
  expect(asked.every((body) => !body.expectedFile)).toBe(true)
  expect(kept()).toBe(720)
})

/** Each language in each height, but for what `without` names. The film plays
 * in English, though she asks for Portuguese. */
const inEach = (languages: string[], without: string[] = []) =>
  languages
    .flatMap((audio) => [1080, 2160, 720, 480].map((height) => [audio, height]))
    .filter(([audio, height]) => !without.includes(`${audio}-${height}`))
    .map(([audio, height], index) =>
      file(index + 1, 'abcdefghijkl'[index]!, Number(height), [String(audio)]),
    )
const nameOf = (id?: string) => {
  const found = files.find(({ fileId }) => fileId === id)
  return found && `${found.audio[0]}-${found.resolution}`
}
const LIMITED = {
  onlyAudioLanguages: true,
  audioLanguages: ['pt-BR', 'de'],
}
function watch(profile: object = {}, more: Partial<FilmPlayerProps> = {}) {
  const { result } = renderHook(() =>
    usePlayer(
      { ...props, ...more, profile: { ...props.profile, ...profile } },
      () => {},
    ),
  )
  const player = () => result.current
  const takes = () => act(async () => player().replacement?.check(element(40)))
  return {
    player,
    plays: () => nameOf(player().source?.fileId),
    open: async () => {
      await act(() => player().play(0))
      await act(async () => player().recovered())
    },
    /** A tap on the row of `height`, as the panel sends it. */
    row: async (height: number) => {
      const group = qualityGroup(
        player(),
        player().source,
        (...picked) => void player().chooseQuality(...picked),
      )
      const note = group.choices.find((c) => c.value === String(height))?.note
      await act(async () => group.choose(String(height)))
      await takes()
      return note
    },
    voice: async (name: string) => {
      const next = files.find(({ audio }) => audio[0] === name)!.next
      await act(async () => void player().chooseSource(next, name))
      await takes()
    },
    /** What plays, and then what takes over each time it breaks. */
    untilNothing: async () => {
      const played: (string | undefined)[] = []
      while (!player().failure && played.length < 14) {
        played.push(nameOf(player().source!.fileId))
        await act(async () => player().recovered())
        await act(async () => void player().play(player().source!.next, true))
      }
      return played
    },
  }
}

it.each([
  { profile: {}, order: ['pt-BR-720', 'en-720'] },
  { profile: { maxResolution: 1080 }, order: ['pt-BR-720', 'en-720'] },
  { profile: LIMITED, order: ['pt-BR-720'] },
])(
  'a picked quality stays fixed through eligible copies for $profile',
  async ({ profile, order }) => {
    files = inEach(['en', 'pt-BR'])
    const { open, plays, row, untilNothing } = watch(profile)
    await open()
    expect(plays()).toBe('en-1080')
    asked = []
    expect(await row(720)).toBe('a confirmar')
    expect(await untilNothing()).toEqual(order)
    const only = 'onlyAudioLanguages' in profile
    // The question of "Só estes" at the end picks no quality.
    for (const body of asked.filter((body) => body.exactQuality)) {
      expect(body).toMatchObject({ audio: 'pt-BR', marksAudio: true })
      expect(body.requestedAudio).toBeUndefined()
      // An ordinary row never brings another language into "Só estes".
      expect(body.acceptedAudio).toEqual(
        only && !body.manual ? ['pt-BR', 'de'] : undefined,
      )
    }
  },
)

it.each([{}, { ...LIMITED, audioLanguages: ['pt-BR'] }])(
  'the voice she picked by hand is the only one that plays after she picks a quality, one outside "Só estes" too: %o',
  async (profile) => {
    files = inEach(['pt-BR', 'en', 'de'], ['de-2160'])
    const { open, plays, voice, row, untilNothing, player } = watch(profile)
    await open()
    await voice('de')
    expect(plays()).toBe('de-1080')
    asked = []
    await row(720)
    expect(await untilNothing()).toEqual(['de-720'])
    for (const body of asked) {
      expect(body).toMatchObject({ requestedAudio: 'de', exactQuality: 720 })
      expect(body.acceptedAudio).toBeUndefined()
    }
    expect(player().failure).toBeDefined()
    expect(player().failure?.languages).toBeUndefined()
  },
)

// The server has files to download last, and may answer with one that comes after
// the film while a lower one in hers is left (#4669).
it.each([
  { left: ['pt-BR-480'], takes: undefined, turns: 1 },
  { left: [], takes: undefined, turns: 1 },
])(
  'over a film in 1080p, 720p in English is passed by while $left is left, and ends the pick with nothing before the film',
  async ({ left, takes, turns }) => {
    const names = ['pt-BR-1080', 'pt-BR-720', 'en-720', 'en-480', ...left]
    files = names.map((name, at) => {
      const height = name.split('-').at(-1)!
      const audio = name.slice(0, -height.length - 1)
      return file(at + 1, 'abcdefg'[at]!, Number(height), [audio])
    })
    const { open, plays, row, player } = watch()
    await open()
    refused = new Set([id('b')])
    // In the order of the list: the English ones come before it.
    lists = tells = true
    asked = []
    await row(720)
    expect(plays()).toBe(takes ?? 'pt-BR-1080')
    expect(asked).toHaveLength(turns)
    expect(player().pick?.told.notice).toBe(
      takes ? undefined : '720p não abriu. Continua em 1080p.',
    )
  },
)

it('ten ineligible copies cost one request and do not unlock 480p', async () => {
  const ready = Array.from({ length: 10 }, (_, at) => ({
    ...file(at + 3, 'x', 720, ['en']),
    fileId: String(at).repeat(64),
  }))
  files = [
    file(1, 'a', 1080),
    file(2, 'b', 720),
    ...ready,
    file(14, 'd', 2160),
    file(13, 'c', 480),
  ]
  const { open, plays, row } = watch()
  await open()
  refused = new Set([id('b')])
  // What is to download comes last in the order of the server. The 4K is above
  // her pick, and after the film: it is left out with the English ones.
  files.push(files.shift()!)
  lists = tells = true
  asked = []
  await row(720)
  expect(plays()).toBe('pt-BR-1080')
  expect(asked).toHaveLength(1)
})

it('one "Tentar de novo" goes back to the file that stopped when another one opened and broke before its picture', async () => {
  files = [file(1, 'a', 720)]
  const { open, player } = watch()
  await open()
  await act(async () => void player().play(1, true, 'stalled'))
  files.push(file(2, 'b', 720))
  asked = []
  await act(async () => void player().play(0))
  expect(player().source).toMatchObject({ fileId: id('b') })
  await act(async () => void player().play(2, true))
  expect(player().source).toMatchObject({ fileId: id('a') })
  expect(player().failure).toBeUndefined()
  expect(asked.at(-1)!.failedFiles).toEqual([id('b')])
  // After its picture, a file that breaks brings nothing back by itself.
  await act(async () => player().recovered())
  await act(async () => void player().play(1, true, 'stalled'))
  expect(player().failure).toBeDefined()
})

/** She picked 1080p over a film in 720p, playing or paused, and the server
 * answers with the 480p before it. */
async function worseFirst(paused: boolean, only = false) {
  files = [file(2, 'b', 480), file(1, 'a', 720)]
  if (!only) files.push(file(3, 'c', 1080))
  first = 'a'
  lists = true
  const film = await playing(paused)
  const { player, video, quality, file: plays, said } = film
  const pause = vi.spyOn(video, 'pause')
  const before = player().source
  /** The film goes on as it was, and the pick says that it found nothing. */
  const ends = (requests: number) => {
    expect(player().source?.fileId).toBe(before?.fileId)
    expect(player().replacement).toBeUndefined()
    expect(player().pending).toBe(false)
    expect(video.currentTime).toBe(40)
    expect(pause).not.toHaveBeenCalled()
    expect(asked).toHaveLength(requests)
    expect(said()).toEqual({
      button: '720p',
      changing: false,
      notice: '1080p não abriu. Continua em 720p.',
    })
  }
  first = undefined
  return { ...film, pause, ends, pick: () => quality(1080), plays }
}
const leftOutOf = () =>
  asked.map(({ failedFiles }) => failedFiles.map((each) => each[0]).join(''))

it.each([false, true])(
  'after a lower quality that came first the picked one is tried, and with nothing left the pick ends once (paused: %s)',
  async (paused) => {
    const { pick, ends, breaks, beside, plays, said, video } =
      await worseFirst(paused)
    await pick()
    expect(leftOutOf()).toEqual(['', 'b', 'ba'])
    expect(asked.every(({ exactQuality }) => exactQuality === 1080)).toBe(true)
    expect(plays()).toBe('a')
    expect(beside()).toBe('c')
    expect(video.currentTime).toBe(40)
    expect(said()?.notice).toBe('Mudando para 1080p…')
    await breaks()
    ends(4)
  },
)

it.each([false, true])(
  'after a lower quality that came first the picked one takes the place once it is ready (paused: %s)',
  async (paused) => {
    const { pick, opens, plays } = await worseFirst(paused)
    await pick()
    expect(plays()).toBe('a')
    await opens()
    expect(plays()).toBe('c')
    expect(asked).toHaveLength(3)
  },
)

it.each([false, true])(
  'with only a lower quality beside the film the pick ends at once (paused: %s)',
  async (paused) => {
    const { pick, ends } = await worseFirst(paused, true)
    await pick()
    ends(1)
    expect(leftOutOf()).toEqual([''])
  },
)

it.each(['no name', 'the same again'])(
  'the pick ends when the server answers with a file of %s',
  async (what) => {
    const { pick, ends } = await worseFirst(false)
    stubborn = what
    await pick()
    ends(what === 'no name' ? 1 : 2)
    expect(leftOutOf().at(-1)).toBe(what === 'no name' ? '' : 'b')
  },
)

it('a pick that waits after a lower quality came first ends with its time, or when she leaves it or picks again', async () => {
  const { pick, ends, quality, player, plays, said } = await worseFirst(false)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  onTestFinished(() => void vi.useRealTimers())
  const waits = () => {
    asked = []
    holdsAfter = 1
  }
  waits()
  await pick()
  expect(leftOutOf()).toEqual(['', 'b'])
  await act(() => vi.advanceTimersByTimeAsync(60_000))
  ends(2)
  waits()
  await pick()
  await quality(720)
  expect(player().pending).toBe(false)
  expect(said()?.notice).toBe('Continua em 720p.')
  expect(asked.filter(({ list }) => !list)).toHaveLength(2)
  waits()
  await pick()
  holdsAfter = undefined
  asked = []
  await quality(480)
  expect(asked[0]).toMatchObject({ exactQuality: 480, failedFiles: [] })
  expect(plays()).toBe('a')
})

it('with nothing left in the voice she picked the film stays, and it is said', async () => {
  files = inEach(['pt-BR', 'de'], ['de-2160', 'de-480'])
  const { open, plays, voice, row, player } = watch()
  await open()
  await voice('de')
  refused = new Set(
    files.filter((f) => nameOf(f.fileId) === 'de-720').map((f) => f.fileId),
  )
  await row(720)
  expect(plays()).toBe('de-1080')
  expect(player().pick?.told.notice).toBe('720p não abriu. Continua em 1080p.')
})

// "Usar inglês só nessa reprodução e manter a preferência por alemão" (#4669).
it.each([undefined, 'de'])(
  'a row marked "só em inglês" is for that playback alone, after a voice she picked too (%s)',
  async (picked) => {
    files = inEach(['pt-BR', 'en', 'de'], ['pt-BR-720', 'de-720'])
    const first = watch(LIMITED)
    await first.open()
    if (picked) await first.voice(picked)
    asked = []
    expect(await first.row(720)).toBe('só em inglês · a confirmar')
    expect(first.plays()).toBe('en-720')
    // English goes on being the first one.
    await act(async () => first.player().recovered())
    await act(
      async () => void first.player().play(first.player().source!.next, true),
    )
    expect(first.player().qualityOffer?.height).toBe(720)
    for (const body of asked) {
      expect(body.audio).toBe('en')
      expect(body.requestedAudio).toBeUndefined()
      expect(body.acceptedAudio).toEqual(
        body.manual ? undefined : ['en', 'pt-BR', 'de'],
      )
    }
    // What the next play starts from says nothing of English.
    const stored = Object.entries(localStorage).filter(([, value]) =>
      /"en"/.test(String(value)),
    )
    expect(stored).toEqual([])
    // An ordinary row goes back to the voice she picked, or to hers.
    await first.row(1080)
    expect(first.plays()).toBe((picked ?? 'pt-BR') + '-1080')
    await first.row(720)
    await act(async () => first.player().leave())
    cleanup()
    const again = { film: props.film }
    const episode = {
      episodeId: 'tt9000601',
      season: 1,
      episode: 2,
      code: 'T1E2',
    }
    for (const more of [again, { episode }, { film: 'tt9000777' }]) {
      const next = watch(LIMITED, more as Partial<FilmPlayerProps>)
      asked = []
      await next.open()
      expect(next.plays()).toMatch(/^pt-BR/)
      expect(asked[0]).toMatchObject({
        audio: 'pt-BR',
        acceptedAudio: ['pt-BR', 'de'],
      })
      expect(asked[0]).not.toHaveProperty('marksAudio')
      cleanup()
    }
  },
)

it.each([false, true])(
  'the next play after a row marked "só em inglês" says nothing of its file as hers, and one she picked by hand comes back: %s',
  async (byHand) => {
    files = inEach(['pt-BR', 'en'], ['pt-BR-720'])
    const more = { film: byHand ? 'tt9000778' : 'tt9000779' }
    const first = watch({}, more)
    await first.open()
    const note = byHand ? await first.voice('en') : await first.row(720)
    expect(note).toBe(byHand ? undefined : 'só em inglês · a confirmar')
    expect(first.plays()).toMatch(/^en/)
    await act(async () => first.player().recovered())
    const film = element(40, true, {
      audioTracks: {
        value: Object.assign(new EventTarget(), {
          0: { language: 'en', enabled: true },
          length: 1,
        }),
      },
    })
    await act(async () => void first.player().attach(film))
    await act(async () => first.player().loaded(film))
    await act(async () => first.player().recovered())
    await act(async () => first.player().leave())
    cleanup()
    asked = []
    const next = watch({}, more)
    await next.open()
    // Without 720p in hers, the nearest one in it plays (#5985).
    expect(next.plays()).toMatch(byHand ? /^en/ : /^pt-BR-480$/)
    expect(asked[0]?.pickedFile).toBe(byHand || undefined)
    expect(asked[0]).not.toHaveProperty('marksAudio')
  },
)

it('one "Tentar de novo" after the only file stopped looks for another one, and then goes back to it once', async () => {
  files = [file(1, 'a', 720)]
  const { open, player } = watch()
  await open()
  await act(async () => void player().play(1, true, 'stalled'))
  expect(player().failure?.mediaFailed).toBe(true)
  asked = []
  await act(async () => void player().play(0))
  expect(asked.map(({ failedFiles }) => failedFiles)).toEqual([[id('a')], []])
  expect(player().failure).toBeUndefined()
  expect(player().source).toMatchObject({ fileId: id('a') })
  // No loop: with nothing at all the try ends, and says so.
  await act(async () => void player().play(1, true, 'stalled'))
  refused = new Set([id('a')])
  asked = []
  await act(async () => void player().play(0))
  expect(asked).toHaveLength(2)
  expect(player().failure).toBeDefined()
})

/** An episode made in Japanese stopped. After its file, 30 in German and `more`. */
async function stoppedAmongOthers(...more: File[]) {
  const others = Array.from({ length: 30 }, (_, at) => ({
    ...file(at + 3, 'x', 720, ['de']),
    fileId: String(at).padStart(64, '0'),
  }))
  files = [file(1, 'a', 720, ['ja']), ...others, ...more]
  refused = new Set(others.map(({ fileId }) => fileId))
  const episode = { episodeId: 'tt9000601', season: 5, episode: 13 }
  const view = await playing(false, 2160, {}, { ...episode, code: 'T5E13' })
  await act(async () => void view.player().play(1, true, 'stalled'))
  await waitFor(() => expect(view.player().pending).toBe(false))
  return view
}

// The server opens no file in another language then: each one cost a request,
// and a long list half a minute (Falha 44).
it('a film that stopped asks for no file known to be only in another language than the original', async () => {
  const { player } = await stoppedAmongOthers()
  // The server's own step alone, which reads what names no language.
  expect(asked.map((b) => [b.manual, b.requestedAudio])).toEqual([
    [undefined, 'ja'],
  ])
  expect(player().failure).toBeDefined()
})

it('a film that stopped goes on with another file in the original, past those in other languages', async () => {
  const view = await stoppedAmongOthers(file(2, 'b', 480, ['ja']))
  expect(asked.map((b) => b.expectedFile)).toEqual([id('b')])
  expect(view.file()).toBe('b')
})

// A converter that went silent for the film says nothing of the next try (#4783).
it('the file that "Tentar de novo" goes back to may be converted again', async () => {
  files = [{ ...file(1, 'a', 720), download: 'converted' } as File]
  const send = fetch
  let converts = false
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.endsWith('conversao')) return send(url, init)
    if (!converts) return new Response(null, { status: 503 })
    return Response.json({ url: 'https://converter.example', audio: [] })
  })
  const { open, player } = watch()
  await open()
  const about = () => player().source!.converted!.about()
  for (const _ of [1, 2]) await act(async () => void (await about()))
  converts = true
  expect(await about()).toBeUndefined()
  await act(async () => void player().play(1, true, 'stalled'))
  await act(async () => void player().play(0))
  expect(await about()).toMatchObject({ download: 'converted' })
})

it.each([
  { pick: 'quality', status: 503, again: true },
  { pick: 'source', status: 503, again: true },
  { pick: 'quality', status: 451, again: false },
  { pick: 'source', status: 451, again: false },
] as const)(
  'a file she picks as a $pick over the film, whose converter had answered $status, is converted again: $again (#4783)',
  async ({ pick, status, again }) => {
    files = [
      { ...file(1, 'a', 720), download: 'converted' } as File,
      file(2, 'b', 1080),
    ]
    const send = fetch
    const conversions: number[] = []
    let answers = status as number
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (!url.endsWith('conversao')) return send(url, init)
      conversions.push(answers)
      return Response.json(
        { url: 'https://converter.example', audio: [] },
        { status: answers },
      )
    })
    const { player, file: plays, beside, ...picks } = await playing()
    const first = player().source!.converted!
    for (const _ of [1, 2]) await act(async () => void (await first.about()))
    await act(async () => void player().play(1, true, 'stalled'))
    expect(plays()).toBe('b')
    const video = element()
    await act(async () => void player().attach(video))
    await act(async () => player().loaded(video))
    await act(async () => player().recovered())
    answers = 200
    const before = conversions.length
    await picks[pick](pick === 'quality' ? 720 : 1)
    expect(beside()).toBe('a')
    const about = await player().replacement!.source.converted!.about()
    expect(about?.download).toBe(again ? 'converted' : undefined)
    expect(conversions.slice(before)).toEqual(again ? [200] : [])
  },
)

// Taller files never take the place of a fixed height, regardless of language.
it.each([
  { film: 'pt-BR-1080', plays: undefined },
  { film: 'en-1080', plays: 'en-720' },
  { film: 'en-1080', without: true, plays: 'en-720' },
])(
  'over a film in $film, with 720p in hers refused and 720p in English ready, $plays takes over (no higher one in hers: $without)',
  async ({ film, without, plays: takes }) => {
    const names = [film, 'pt-BR-720', 'pt-BR-2160', 'pt-BR-1440', 'en-720']
    files = names
      .filter((name) => !without || !/BR-(2160|1440)/.test(name))
      .map((name, at) => {
        const [, audio, height] = /^(.*)-(\d+)$/.exec(name)!
        return file(at + 1, 'abcde'[at]!, Number(height), [audio!])
      })
    refused = new Set([id('b')])
    const { open, plays, row, player } = watch()
    await open()
    expect(plays()).toBe(film)
    await row(720)
    expect(plays()).toBe(takes ?? film)
    expect(player().pick?.told.notice).toBe(
      takes ? undefined : '720p não abriu. Continua em 1080p.',
    )
    expect(player().source?.told).toBe(takes && 'Tocando em 720p.')
    expect(kept()).toBe(720)
  },
)

/** A pick of 1080p over a film in 720p that ended: 480p came first, and the 1080p
 * did not open. */
async function afterThePick() {
  const film = await worseFirst(false)
  await film.pick()
  await film.breaks()
  film.ends(4)
  asked = []
  lists = false
  return film
}

it.each([480, 2160, undefined])(
  'what a pick left out has its turn in the next one: %s',
  async (height) => {
    files.push(file(4, 'd', 2160))
    const { quality, player } = await afterThePick()
    files.push(file(4, 'd', 2160))
    await quality(height)
    expect(asked[0]!.exactQuality).toBe(height)
    // Only the one that did not play in this browser is still out.
    expect(asked[0]!.failedFiles).toEqual([id('c')])
    expect(player().failure).toBeUndefined()
  },
)

it('a later failure still respects the fixed choice', async () => {
  const { player, file: plays } = await afterThePick()
  await act(async () => void player().play(1, true))
  expect(plays()).toBe('a')
  expect(player().qualityOffer?.height).toBe(1080)
})

it('a file whose height or language nobody is sure of is not left out unseen, and a new one is judged by itself', async () => {
  const unsure = [
    { ...file(3, 'c', 720), audio: [] },
    { ...file(4, 'd', 720, ['en']), ambiguousAudio: true },
    { ...file(5, 'e', 720, ['en']), assumedAudio: true },
    { ...file(6, 'f', 720, ['en']), resolution: undefined },
  ]
  files = [
    file(1, 'a', 1080),
    file(2, 'b', 720, ['en']),
    file(7, 'g', 720, ['en', 'fr']),
    ...unsure,
    file(8, 'h', 480),
  ] as File[]
  const { open, row } = watch()
  await open()
  files.push(files.shift()!)
  lists = true
  asked = []
  const late = { ...file(9, 'i', 720), audio: ['en'] }
  const answers = asked.push.bind(asked)
  asked.push = (body) => {
    // The list of the second answer has a new one.
    if (asked.length === 1) files.unshift(late)
    return answers(body)
  }
  await row(720)
  // Both languages of G are known, and none is hers.
  expect(leftOutOf().slice(0, 3)).toEqual(['', 'bgh', 'bghi'])
})

it.each([360, 1080, 1440, 2160])(
  'a failed 720p copy does not unlock %ip',
  async (height) => {
    files = [
      file(1, 'b', 720),
      { ...file(2, 'c', 720), unplayable: true },
      file(3, 'd', height),
    ]
    const { player, quality } = await playing()
    await quality(720)
    asked = []
    await act(async () => void player().play(1, true))
    expect(player().qualityOffer?.height).toBe(720)
    expect(asked.flatMap(({ expectedFile }) => expectedFile ?? [])).toEqual([])
    expect(kept()).toBe(720)
  },
)

/** An element that failed as the browser says: 2 is the network. */
function broken(code: number) {
  const video = element()
  Object.defineProperty(video, 'error', { value: { code } })
  return video
}

it.each([
  ['the connection drops', 2, true],
  ['the picture is not decoded', 3, false],
])(
  'when %s, the play goes on and only a broken file takes its quality away',
  async (_, code, stays) => {
    const { player, quality, opens, rows, file } = await playing(true)
    await quality(2160)
    await opens()
    await act(async () => player().recovered())
    const offered = () => rows().some(([label]) => label === '4K')
    expect(offered()).toBe(true)
    await act(async () => void player().attach(broken(code)))
    asked = []
    await act(async () => void player().play(4, true))
    expect(asked[0]!.failedFiles).toContain(id('d'))
    expect(file()).toBe('d')
    expect(player().qualityOffer?.height).toBe(2160)
    expect(player().copies.spent.includes(id('d'))).toBe(!stays)
    asked = []
    await quality(2160)
    if (!stays) return
    // Her own pick may go back to it.
    expect(asked[0]!.failedFiles).not.toContain(id('d'))
  },
)

it.each([
  ['the time is over', undefined, true],
  ['the connection drops', 2, true],
  ['the picture is not decoded', 3, false],
])('a quality on its way when %s', async (_, code, stays) => {
  const { player, quality, rows, file, beside } = await playing(true)
  vi.useFakeTimers()
  try {
    await quality(2160)
    expect(beside()).toBe('d')
    if (code) await act(async () => player().replacement!.check(broken(code)))
    else await pass(20_000)
    expect(beside()).toBeUndefined()
    expect(player().qualityOffer?.height).toBe(2160)
    expect(asked.at(-1)!.failedFiles).toEqual([id('d')])
    await quality(720)
    expect(file()).toBe('a')
    expect(rows().some(([label]) => label === '4K')).toBe(stays)
  } finally {
    vi.useRealTimers()
  }
})

it('a quality she left is known to have played', async () => {
  const { player, quality, opens, rows } = await playing(true)
  await quality(1080)
  await opens()
  expect(rows()[2]).toEqual(['1080p', 'a confirmar'])
  await act(async () => player().recovered())
  await quality(480)
  await opens()
  await act(async () => player().recovered())
  expect(rows().slice(1)).toEqual([
    ['4K', 'a confirmar'],
    ['1080p', 'já tocou'],
    ['720p', 'já tocou'],
    ['480p', 'já tocou'],
  ])
})

it('a picture that is not of the quality of its label proves nothing of it', async () => {
  const { player, quality, opens, rows } = await playing(true)
  await quality(1080)
  await opens()
  const video = element()
  Object.defineProperties(video, {
    videoWidth: { value: 854 },
    videoHeight: { value: 480 },
  })
  await act(async () => void player().attach(video))
  await act(async () => player().recovered())
  expect(rows().slice(2)).toEqual([
    ['1080p', 'a confirmar'],
    ['720p', 'já tocou'],
    ['480p', 'já tocou'],
  ])
})

it('a quality being prepared is offered and says so, and closing forgets it', async () => {
  tells = true
  refused = new Set([id('c')])
  const { player, quality, source, rows } = await playing(true)
  vi.useFakeTimers()
  try {
    preparing = id('b')
    await quality(1080)
    expect(rows()[2]).toEqual(['1080p', 'preparando'])
    // She gives up: it was not refused.
    await source(1)
    expect(rows()[2]).toEqual(['1080p', 'preparando'])
    await pass(60_000)
    expect(asked).toHaveLength(1)
    await act(async () => player().leave())
    await act(() => player().play(0))
    expect(rows()).toEqual(
      UNTRIED.map(([label, note]) => [
        label,
        label === '720p' ? 'a confirmar' : note,
      ]),
    )
  } finally {
    vi.useRealTimers()
  }
})

it('keeps the manual delay on its edition when the next file has no hash', async () => {
  files = [file(1, 'a', 720), file(2, 'b', 720)]
  const before = tracks()
  const firstCue = { startTime: 40, endTime: 42 }
  Object.assign(before.fakes.textTracks.value[0]!, { cues: [firstCue] })
  const { player, source, opens } = await playing(true, 2160, before.fakes)
  act(() => before.turns('en', 'pt-BR'))
  act(() => player().subtitleDelay.shift(1, 1200))
  expect(firstCue.startTime).toBeCloseTo(41.2)
  await source(2)
  await opens()
  const after = tracks()
  const cue = { startTime: 43, endTime: 45 }
  Object.assign(after.fakes.textTracks.value[0]!, { cues: [cue] })
  const next = element(0, true, after.fakes)
  await act(async () => void player().attach(next))
  await act(async () => player().loaded(next))
  expect(after.on()).toEqual({ voice: 'en', subtitle: 'pt-BR' })
  expect(cue.startTime).toBeCloseTo(43)
  act(() => player().subtitleDelay.shift(-1, 300))
  next.dispatchEvent(new Event('load'))
  expect(cue.startTime).toBeCloseTo(42.7)

  await source(1)
  await opens()
  const back = tracks()
  const restored = { startTime: 40, endTime: 42 }
  Object.assign(back.fakes.textTracks.value[0]!, { cues: [restored] })
  const again = element(0, true, back.fakes)
  await act(async () => void player().attach(again))
  await act(async () => player().loaded(again))
  expect(restored.startTime).toBeCloseTo(41.2)
})

it('moves the lines that come later with the film to the delay, once each (#5982)', async () => {
  files = [file(1, 'a', 720)]
  const text = tracks()
  const { fakes } = text
  // The Motor gives a subtitle in pieces, each with lines of the one before.
  const line = (n: number) => ({ startTime: n * 4 + 1, endTime: n * 4 + 3 })
  const cues: ReturnType<typeof line>[] = [line(0), line(1)]
  Object.assign(fakes.textTracks.value[0]!, { cues })
  const video = element(0, true, fakes)
  const { player } = await playing(true, 2160, fakes)
  await act(async () => void player().attach(video))
  await act(async () => player().loaded(video))
  act(() => text.turns('en', 'pt-BR'))
  const late = (delay: number) => {
    video.dispatchEvent(new Event('timeupdate'))
    cues.forEach((cue, n) => {
      expect(cue.startTime).toBeCloseTo(n * 4 + 1 + delay)
      expect(cue.endTime).toBeCloseTo(n * 4 + 3 + delay)
    })
  }
  act(() => player().subtitleDelay.shift(1, 1200))
  cues.push(line(2), line(3))
  late(1.2)
  act(() => player().subtitleDelay.shift(1, 800))
  cues.push(line(4))
  late(2)
  // After a seek hls.js may add a line again that it had dropped.
  cues.splice(1, 2, line(1), line(2))
  late(2)
  act(() => player().subtitleDelay.shift(-1, 2000))
  cues.push(line(5))
  late(0)
})

it('keeps PT-BR without trusting a track number reused by another edition', async () => {
  files = [file(1, 'a', 720), file(2, 'b', 720)]
  const before = tracks()
  Object.assign(before.fakes.textTracks.value[0]!, { id: 'finder-imdb-0' })
  const { player, source, opens } = await playing(true, 2160, before.fakes)
  act(() => before.turns('en', 'es'))
  act(() => before.turns('en', 'pt-BR'))
  await source(2)
  await opens()
  const after = tracks()
  const text = after.fakes.textTracks.value
  Object.assign(text[0]!, { id: 'finder-imdb-0' })
  Object.assign(text[1]!, { id: 'finder-hash-1', language: 'pt-BR' })
  const next = element(0, true, after.fakes)
  await act(async () => void player().attach(next))
  await act(async () => player().loaded(next))
  expect(text[0]!.mode).toBe('disabled')
  expect(text[1]!.mode).toBe('showing')
})

/** Files whose subtitles come from the server, as `<track>`s, and what is asked
 * of their time. */
async function withServerSubtitles() {
  files = [file(1, 'a', 720, ['en']), file(2, 'b', 720, ['en'])].map((f) => ({
    ...f,
    fileLines: 'opened',
  }))
  const at = (letter: string) => `/api/legendas/${letter.repeat(32)}.vtt`
  const listed = (letter: string, more = {}) => ({
    url: at(letter),
    language: 'pt-BR',
    match: 'imdb',
    ...more,
  })
  const server = {
    subtitles: [listed('a'), listed('b')] as object[],
    questions: [] as { subtitle: string; others: string[] }[],
  }
  const others = fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!url.endsWith('legendas')) return others(url, init)
    const { alignment } = JSON.parse(init!.body as string) as {
      alignment?: (typeof server.questions)[number]
    }
    if (!alignment) return Response.json({ subtitles: server.subtitles })
    if (!alignment.others)
      return Response.json({ answer: 'unsure', alignment: null })
    server.questions.push(alignment)
    return Response.json(
      alignment.others.includes('b'.repeat(32))
        ? {
            answer: 'another',
            subtitle: 'b'.repeat(32),
            url: at('d'),
            alignment: { ratio: 1, offset: -3000 },
            sure: true,
          }
        : { answer: 'none' },
    )
  })
  const made = new WeakMap<Element, object>()
  vi.spyOn(HTMLTrackElement.prototype, 'track', 'get').mockImplementation(
    function (this: HTMLTrackElement) {
      if (!made.has(this)) {
        const { id, srclang: language, label } = this
        const cues = [{ startTime: 1000, endTime: 1001 }]
        const kind = 'subtitles'
        const own = { id, language, label, kind, cues, mode: 'disabled' }
        made.set(this, Object.assign(new EventTarget(), own))
      }
      return made.get(this) as TextTrack
    },
  )
  function screen() {
    const text = new EventTarget()
    const video = element(40, false, { textTracks: { value: text } })
    const now = () =>
      Array.from(video.querySelectorAll('track'), ({ track }) => track)
    Object.defineProperties(text, {
      length: { get: () => now().length },
      [Symbol.iterator]: { value: () => now().values() },
    })
    return {
      video,
      lists: () =>
        act(async () => void text.dispatchEvent(new Event('addtrack'))),
      on: () => now().find(({ mode }) => mode === 'showing'),
      /** The file of the one on, and where its first line shows. */
      shows() {
        const on = now().find(({ mode }) => mode === 'showing')
        const { src } = Array.from(video.querySelectorAll('track')).find(
          ({ track }) => track === on,
        )!
        return [/([a-z])\1+\.vtt/.exec(src)![1], on!.cues![0]!.startTime]
      },
      async picks(index: number) {
        now().forEach((track, i) => {
          track.mode = i === index ? 'showing' : 'disabled'
        })
        await act(async () => void text.dispatchEvent(new Event('change')))
      },
      async goesOn(seconds: number) {
        for (let i = 0; i < seconds; i += 5) {
          video.currentTime += 5
          await act(
            async () => void video.dispatchEvent(new Event('timeupdate')),
          )
        }
      },
    }
  }
  const { player, source, opens } = await playing()
  const shown = async (next: ReturnType<typeof screen>) => {
    await act(async () => void player().attach(next.video))
    await act(async () => player().loaded(next.video))
    await waitFor(async () => {
      await next.lists()
      expect(next.on()).toBeDefined()
    })
    return next
  }
  return {
    server,
    listed,
    first: await shown(screen()),
    /** What brings back the one before, for the one on. */
    back: (view: ReturnType<typeof screen>) =>
      player().subtitleSync.before(view.on()!.id),
    delay: () => player().subtitleDelay,
    next: async (n: number) => {
      await source(n)
      await opens()
      return shown(screen())
    },
  }
}

it('the subtitle that took the place of another goes on in the next file, without its time there, and she can go back (#5462, #5607)', async () => {
  const { server, first, next, ...film } = await withServerSubtitles()
  expect(first.shows()).toEqual(['a', 1000])
  await first.goesOn(130)
  expect(first.shows()).toEqual(['b', 997])
  act(() => film.delay().shift(1, 1200))
  const second = await next(2)
  expect(second.shows()).toEqual(['b', 1000])
  // The two minutes are of each file.
  await second.goesOn(110)
  expect(server.questions).toHaveLength(1)
  await second.goesOn(20)
  expect(server.questions[1]).toMatchObject({
    subtitle: 'b'.repeat(32),
    others: [],
  })
  await act(async () => film.back(second)!())
  await second.picks(0)
  expect(second.shows()).toEqual(['a', 1000])
  expect(film.back(second)).toBeUndefined()
  // Brought back by her, it is hers in every file, with the delay she set there.
  const third = await next(1)
  expect(third.shows()).toEqual(['a', 1001.2])
  await third.goesOn(130)
  expect(third.shows()).toEqual(['a', 1001.2])
})

it('one that has its time in the next file comes first, but never before the one she picked (#5462, #5607)', async () => {
  for (const [picks, time, later] of [
    [false, { synced: true }, 'c'],
    // One Casa confirmed it for that file: with nothing to bear it out in two
    // minutes, it gives its place as any other.
    [false, { kept: true }, 'b'],
    [true, { synced: true }, 'b'],
  ] as const) {
    const { server, listed, first, next, back } = await withServerSubtitles()
    if (picks) await first.picks(1)
    else await first.goesOn(130)
    expect(first.shows()[0]).toBe('b')
    const raw = `/api/legendas/${'a'.repeat(32)}.vtt`
    server.subtitles = [listed('c', { raw, ...time }), listed('b')]
    const second = await next(2)
    expect(second.shows()).toEqual([picks ? 'b' : 'c', 1000])
    expect(back(second)).toBeUndefined()
    await second.goesOn(130)
    expect(second.shows()[0]).toBe(later)
    cleanup()
  }
})

it.each([
  ['playing', false],
  ['paused', true],
])(
  'over a film in 1080p, %s, a lower quality takes over only with consent',
  async (_, paused) => {
    files = [
      file(1, 'a', 1080),
      file(2, 'b', 720),
      file(3, 'c', 720),
      file(4, 'd', 480),
    ]
    const {
      player,
      quality,
      breaks,
      opens,
      beside,
      said,
      file: plays,
      video,
    } = await playing(paused)
    const film = player().source
    await quality(720)
    await breaks()
    expect(beside()).toBe('c')
    await breaks()
    expect(player().source).toBe(film)
    expect(said()?.changing).toBe(false)
    expect(beside()).toBeUndefined()
    video.currentTime = 52
    expect(plays()).toBe('a')
    first = 'd'
    await act(async () => player().qualityOffer!.accept())
    await opens()
    expect(plays()).toBe('d')
    expect(kept()).toBeUndefined()
    const next = element()
    const play = vi.spyOn(next, 'play').mockResolvedValue()
    await act(async () => void player().attach(next))
    await act(async () => player().loaded(next))
    expect(next.currentTime).toBe(52)
    expect(play).toHaveBeenCalledTimes(paused ? 0 : 1)
  },
)

it.each([
  ['another one', 'es'],
  ['none', undefined],
])(
  'the voice, the subtitle (%s), the speed and the volume of the film go on in the lower quality',
  async (_, subtitle) => {
    files = [file(1, 'a', 1080), file(2, 'b', 720), file(3, 'd', 480)]
    const before = tracks()
    const { player, quality, breaks, opens, video } = await playing(
      false,
      2160,
      before.fakes,
    )
    act(() => before.turns('en', subtitle))
    video.playbackRate = 1.5
    video.dispatchEvent(new Event('ratechange'))
    video.volume = 0.4
    video.muted = true
    video.dispatchEvent(new Event('volumechange'))
    await quality(720)
    await breaks()
    first = 'd'
    await act(async () => player().qualityOffer!.accept())
    await opens()
    const after = tracks()
    const next = element(0, true, after.fakes)
    vi.spyOn(next, 'play').mockResolvedValue()
    await act(async () => void player().attach(next))
    await act(async () => player().loaded(next))
    expect(after.on()).toEqual({ voice: 'en', subtitle })
    // A file that loads goes back to the speed that is the element's own.
    expect(next).toMatchObject({
      playbackRate: 1.5,
      defaultPlaybackRate: 1.5,
      volume: 0.4,
      muted: true,
    })
  },
)

/** How each pick that found no source ended, as its report says. */
async function endings() {
  await codes()
  return reported
    .filter(({ code }) => code === 'no_source')
    .map(({ ending }) => ending)
}

it('a quality whose only file is the one in play says it was the same file', async () => {
  const { quality } = await playing()
  files = [files[0]]
  await quality(1080)
  expect(await endings()).toEqual(['same_file'])
})

it('a quality that finds only a worse file says it was not better', async () => {
  const { quality } = await playing()
  files = [file(6, 'f', 480)]
  await quality(1080)
  expect(await endings()).toEqual(['not_better'])
})

it('a quality that passed a worse file by, and found nothing else, says it was not better', async () => {
  const { quality, said } = await playing()
  files = [file(6, 'f', 480), file(2, 'b', 1080)]
  refused = new Set([id('b')])
  lists = true
  asked = []
  await quality(1080)
  const without = asked.map(({ failedFiles }) => failedFiles.includes(id('f')))
  expect(without.shift()).toBe(false)
  expect(new Set(without)).toEqual(new Set([true]))
  expect(said()?.changing).toBe(false)
  expect(await endings()).toEqual(['not_better'])
})

it('a source whose number is another file now says it left the list', async () => {
  const { source } = await playing()
  files = [files[0], file(2, 'x', 1080)]
  await source(2)
  // Two reports leave at once, and each may be sent again with the other.
  expect([...new Set(await endings())]).toEqual(['left_list'])
})

it('a voice none of whose files opens says the language ran out', async () => {
  const { source } = await playing()
  refused = new Set([id('e')])
  await source(5, 'de')
  expect(await endings()).toEqual(['no_language'])
})

it('a quality or a source the server finds nothing of says so', async () => {
  const { quality, source } = await playing()
  refused = new Set(files.map((f) => f.fileId))
  await quality(1080)
  await source(2)
  expect(await endings()).toEqual(['nothing_found', 'nothing_found'])
})

it('the last of two picks remains fixed after exhaustion', async () => {
  const { player, quality, opens } = await playing()
  await quality(1080)
  await opens()
  expect(kept()).toBe(1080)
  refused = new Set([id('d')])
  await quality(720)
  await quality(2160)
  expect(player().pickedQuality).toBe(2160)
  expect(kept()).toBe(2160)
})

it('a quality left for the source that plays is not kept', async () => {
  const { player, quality, source } = await playing()
  await quality(1080)
  await source(1)
  expect(player().pickedQuality).toBeUndefined()
  expect(kept()).toBeUndefined()
  await quality(1080)
  await quality(720)
  expect(player().pickedQuality).toBe(720)
  expect(kept()).toBe(720)
})

it('keeps a paused episode and offers HD when the requested 4K fails', async () => {
  const view = await playing(
    true,
    2160,
    {},
    {
      episodeId: 'tt9000601',
      season: 5,
      episode: 13,
      code: 'T5E13',
    },
  )
  refused.add(id('d'))
  await view.quality(2160)
  expect(view.beside()).toBeUndefined()
  expect(view.file()).toBe('a')
  expect(view.video.currentTime).toBe(40)
  expect(view.video.paused).toBe(true)
  expect(view.rows().map(([label]) => label)).toContain('1080p')
  await view.quality(1080)
  expect(view.beside()).toBe('b')
})

it('a failed 4K pick leaves the film in place until automatic is accepted', async () => {
  const { player, quality, opens, beside } = await playing()
  refused = new Set([id('d')])
  await quality(2160)
  expect(beside()).toBeUndefined()
  expect(kept()).toBe(2160)
  first = 'b'
  await act(async () => player().qualityOffer!.accept())
  expect(beside()).toBe('b')
  await opens()
  expect(player().source?.fileId).toBe(id('b'))
  expect(kept()).toBeUndefined()
})

it('the last pick is the one that plays, and the answer to the first changes nothing', async () => {
  const { promise, resolve } = Promise.withResolvers<void>()
  const { quality, source, opens, file, beside, said } = await playing()
  held = promise
  await quality(1080)
  await quality(2160)
  expect(said()?.button).toBe('4K')
  await source(3)
  expect(said()?.notice).toBe('Mudando para a Fonte 3…')
  await act(async () => resolve())
  expect(beside()).toBe('c')
  await opens()
  expect(file()).toBe('c')
})

it.each<[string, (page: Awaited<ReturnType<typeof playing>>) => Promise<void>]>(
  [
    ['its quality', ({ quality }) => quality(720)],
    ['Automática, which chose it', ({ quality }) => quality()],
    ['its source', ({ source }) => source(1)],
  ],
)('a tap on what plays, by %s, cancels the change', async (_, tap) => {
  const { promise, resolve } = Promise.withResolvers<void>()
  const page = await playing()
  const before = page.player().source?.url
  held = promise
  await page.quality(1080)
  await tap(page)
  expect(page.player().pending).toBe(false)
  expect(page.said()).toMatchObject({ button: '720p', changing: false })
  expect(page.said()?.notice).toMatch(/^Continua /)
  await act(async () => resolve())
  expect(page.player().replacement).toBeUndefined()
  expect(page.player().source?.url).toBe(before)
})

it('cancelled with the new file almost ready, its picture changes nothing', async () => {
  const { player, quality, file } = await playing()
  await quality(1080)
  const late = player().replacement!
  await quality(720)
  await act(async () => late.check(element()))
  expect(file()).toBe('a')
  expect(player().replacement).toBeUndefined()
})

it('Automática that finds the file in play leaves it alone', async () => {
  const { player, quality, opens, said } = await playing()
  await quality(1080)
  await opens()
  files = [files[1]!, ...files.filter((f) => f.next !== 2)]
  const before = player().source?.url
  await quality()
  expect(player().replacement).toBeUndefined()
  expect(player().source?.url).toBe(before)
  expect(said()).toMatchObject({
    changing: false,
    notice: 'Continua em 1080p.',
  })
})

it('a voice in another file is said the same way', async () => {
  const { player, source, breaks, opens, file, said } = await playing()
  await source(5, 'de')
  expect(said()).toEqual({
    button: 'Alemão',
    changing: true,
    notice: 'Mudando para alemão…',
  })
  await breaks()
  expect(file()).toBe('a')
  // The failure says it over the film, with its ways on: once.
  expect(said()).toBeUndefined()
  expect(player().failure?.message).toBe(
    'Alemão não abriu. Continua em português.',
  )
  await source(5, 'de')
  await opens()
  expect(file()).toBe('e')
  expect(player().source?.told).toBe('Áudio: Alemão')
})

it('a source that does not open says which one goes on', async () => {
  const { player, source, breaks, said } = await playing()
  await source(2)
  expect(said()).toMatchObject({ button: '1080p', changing: true })
  await breaks()
  expect(player().failure?.message).toBe(
    'Fonte 2 não abriu. Continua na Fonte 1.',
  )
})

it('asks before changing height when the film dies during a failed pick', async () => {
  const { player, quality, file } = await playing()
  const { promise, resolve } = Promise.withResolvers<void>()
  held = promise
  await quality(1080)
  await act(async () => void player().play(1, true))
  refused = new Set([id('b'), id('c')])
  await act(async () => resolve())
  expect(player().pickedQuality).toBe(1080)
  expect(file()).toBe('a')
  expect(player().qualityOffer?.height).toBe(1080)
})

it('a file ready while a TV decides waits for the answer (#3768)', async () => {
  const film = await playing()
  film.video.pause = () => {}
  film.video.play = () => Promise.resolve()
  await film.quality(1080)
  await act(async () => void film.player().toTv.hold())
  await film.opens()
  expect(film.file()).toBe('a')
  expect(film.said()?.changing).toBe(true)
  await act(async () => film.player().toTv.goOn('declined'))
  expect(film.file()).toBe('b')
  expect(film.said()).toBeUndefined()
})

it('a file ready while a TV decides never plays once the TV has the film', async () => {
  const film = await playing()
  film.video.pause = () => {}
  await film.quality(1080)
  await act(async () => void film.player().toTv.hold())
  await film.opens()
  await act(async () => film.player().toTv.handOver())
  expect(film.player().source).toBeUndefined()
  expect(film.player().left?.onTv).toBe(true)
  // Nor is it there, hidden, in the next play.
  expect(film.player().replacement).toBeUndefined()
})

it('cancelled while a TV decides, the file that was ready is let go', async () => {
  const film = await playing()
  film.video.pause = () => {}
  await film.quality(1080)
  await act(async () => void film.player().toTv.hold())
  await film.opens()
  await film.quality(720)
  expect(film.player().replacement).toBeUndefined()
})

it('a film that breaks during a pick says why, once, though the pick opens', async () => {
  const { player, quality, opens, file } = await playing()
  await quality(1080)
  await act(async () => void player().play(1, true, 'silent'))
  await act(async () => void player().play(1, true, 'silent'))
  await opens()
  expect(file()).toBe('b')
  expect(await codes()).toEqual([['media_silent', id('a')]])
})

it('a film that breaks during a pick that fails says why only once', async () => {
  const { player, quality, breaks } = await playing()
  refused = new Set([id('b')])
  await quality(1080)
  await act(async () => void player().play(1, true, 'silent'))
  await breaks()
  expect(player().qualityOffer?.height).toBe(1080)
  expect(
    (await codes()).filter(([code]) => code === 'media_silent'),
  ).toHaveLength(1)
})

it('a file the converter gave nothing of says why, though a later one opens', async () => {
  const { player, quality, opens, beside, file } = await playing()
  await quality(1080)
  await act(async () => void player().replacement!.unconverted!())
  expect(beside()).toBe('c')
  await opens()
  expect(file()).toBe('c')
  expect(await codes()).toEqual([['preview_unconfirmed', id('b')]])
})

/** The clock from here on, with what the page waits for in between. */
const pass = (ms: number) =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

it('rechecks the preparing voice after the other copies fail', async () => {
  files.push(file(7, 'g', 720, ['de']), file(8, 'h', 720, ['de']))
  const { source, beside, opens, file: current } = await playing(true)
  vi.useFakeTimers()
  try {
    restricted = id('e')
    preparing = id('g')
    refused.add(id('h'))
    await source(5, 'de')
    preparing = undefined
    await pass(10_000)
    expect(asked.map((body) => body.expectedFile)).toEqual([
      id('e'),
      id('g'),
      id('h'),
      id('g'),
    ])
    expect(beside()).toBe('g')
    await opens()
    expect(current()).toBe('g')
  } finally {
    vi.useRealTimers()
  }
})

it('rechecks a preparing quality without losing the paused film', async () => {
  const { quality, file, beside, opens } = await playing(true)
  vi.useFakeTimers()
  try {
    preparing = id('b')
    await quality(1080)
    expect(file()).toBe('a')
    preparing = undefined
    await pass(10_000)
    expect(beside()).toBe('b')
    await opens()
    expect(file()).toBe('b')
    expect(kept()).toBe(1080)
  } finally {
    vi.useRealTimers()
  }
})

it.each([true, false])(
  'waits for the explicit file while paused unless cancelled (%s)',
  async (cancel) => {
    const { source, file, beside, opens, video } = await playing(true)
    vi.useFakeTimers()
    try {
      preparing = id('b')
      await source(2)
      expect(file()).toBe('a')
      if (cancel) await source(1)
      preparing = undefined
      await pass(10_000)
      expect(asked.map((body) => body.expectedFile)).toEqual(
        cancel ? [id('b')] : [id('b'), id('b')],
      )
      expect(beside()).toBe(cancel ? undefined : 'b')
      if (!cancel) await opens()
      expect(file()).toBe(cancel ? 'a' : 'b')
      expect(video.currentTime).toBe(40)
      expect(video.paused).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  },
)

it.each(['the server never answers', 'no file shows its picture'])(
  'a pick ends in a minute when %s, and the film goes on',
  async (why) => {
    const page = await playing()
    const { player, quality, said, beside } = page
    vi.useFakeTimers()
    try {
      const silent = why === 'the server never answers'
      if (silent) held = new Promise(() => {})
      else files.push(file(7, 'g', 1080), file(8, 'h', 1080))
      await quality(1080)
      await pass(19_000)
      expect(beside()).toBe(silent ? undefined : 'b')
      // The next file has its turn, and the last one only what is left.
      await pass(2_000)
      expect(beside()).toBe(silent ? undefined : 'c')
      await pass(38_000)
      expect(said()?.changing).toBe(true)
      await pass(2_000)
      expect(said()).toEqual({
        button: '720p',
        changing: false,
        notice: '1080p não abriu. Continua em 720p.',
      })
      expect(player().pending).toBe(false)
      expect(player().replacement).toBeUndefined()
      expect(player().failure).toBeUndefined()
      expect(page.file()).toBe('a')
      expect(kept()).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  },
)

it('a source she picked ends in a minute too, and one that opened stays', async () => {
  const { player, source, quality, opens, file } = await playing()
  vi.useFakeTimers()
  try {
    await source(2)
    await pass(59_000)
    expect(player().pending).toBe(true)
    await pass(2_000)
    expect(player().pending).toBe(false)
    expect(player().failure?.message).toMatch(
      /^Fonte 2 não abriu. Continua na Fonte 1./,
    )
    await quality(1080)
    await opens()
    await pass(61_000)
    expect(file()).toBe('b')
    expect(player().failure).toBeUndefined()
  } finally {
    vi.useRealTimers()
  }
})
