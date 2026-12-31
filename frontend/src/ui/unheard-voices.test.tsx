// @vitest-environment happy-dom
// A voice that nothing on this computer can play (#6109): the Motor marks it in
// its list, and answers 415 for a segment that needs it. hls.js is the real one.
import { playlistReading, readBy } from '@filmes/finder/media-reading'
import {
  NO_DECODER,
  setUnheard,
  unheardOn,
  type ListedVoice,
} from '@filmes/finder/unheard-voices'
import { usePlayer, type FilmPlayerProps } from '@filmes/finder/web-player'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { Hls } from '@videojs/hlsjs-video'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { guardPlaylist, type SegmentOwner } from './episode-loader'
import { film } from './film-props.fixture'
import { filmingVideo } from './filming-video.fixture'

beforeEach(() => {
  localStorage.clear()
  Object.assign(HTMLMediaElement, { HAVE_METADATA: 1, HAVE_FUTURE_DATA: 3 })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** The Motor's list of voices, `*` for the default and `!` for one it marks. */
const listOf = (...voices: string[]) =>
  [
    '#EXTM3U',
    '#EXT-X-VERSION:4',
    ...voices.map((voice, k) => {
      const lang = voice.replace(/[*!]/g, '')
      const main = voice.includes('*') ? 'YES' : 'NO'
      const mark = voice.includes('!') ? `,CHARACTERISTICS="${NO_DECODER}"` : ''
      return `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",LANGUAGE="${lang}",NAME="${lang}",DEFAULT=${main},AUTOSELECT=${main}${mark},URI="audio${k}.m3u8"`
    }),
    '#EXT-X-STREAM-INF:BANDWIDTH=4000000,CODECS="avc1.640029,mp4a.40.2",AUDIO="aud"',
    'video.m3u8',
  ].join('\n')
const ALONE = [
  '#EXTM3U',
  '#EXT-X-VERSION:4',
  `#EXT-X-SESSION-DATA:DATA-ID="${NO_DECODER}",VALUE="YES"`,
  '#EXT-X-STREAM-INF:BANDWIDTH=4000000,CODECS="avc1.640029,mp4a.40.2"',
  'playlist.m3u8',
].join('\n')
const SEGMENTS = (prefix: string) =>
  [
    '#EXTM3U',
    '#EXT-X-TARGETDURATION:6',
    '#EXT-X-PLAYLIST-TYPE:VOD',
    ...Array.from({ length: 20 }, (_, n) => `#EXTINF:6,\n${prefix}seg${n}.ts`),
    '#EXT-X-ENDLIST',
  ].join('\n')

/** The master playlist `master` read by hls.js; what it asked for since. */
async function opens(
  master: string,
  startsIn: SegmentOwner['startsIn'] = () => undefined,
) {
  vi.useFakeTimers()
  const asked: string[] = []
  class Request extends EventTarget {
    readyState = 0
    status = 0
    statusText = ''
    response = ''
    responseText = ''
    responseURL = ''
    responseType = ''
    onreadystatechange: (() => void) | null = null
    open(_: string, url: string) {
      this.responseURL = url
      this.readyState = 1
    }
    setRequestHeader() {}
    getResponseHeader = () => null
    abort() {}
    send() {
      const name = this.responseURL.split('/').at(-1)!
      asked.push(name)
      if (!name.endsWith('.m3u8')) return
      const voice = /^audio(\d)/.exec(name)?.[1]
      this.responseText = this.response =
        name === 'master.m3u8' ? master : SEGMENTS(voice ? `a${voice}` : '')
      setTimeout(() => {
        Object.assign(this, { status: 200, readyState: 4 })
        this.onreadystatechange?.()
      }, 1)
    }
  }
  class Buffers extends EventTarget {
    static isTypeSupported = () => true
    readyState = 'open'
    duration = Number.NaN
    sourceBuffers = []
    constructor() {
      super()
      setTimeout(() => this.dispatchEvent(new Event('sourceopen')), 1)
    }
    endOfStream() {}
  }
  vi.stubGlobal('XMLHttpRequest', Request)
  vi.stubGlobal('MediaSource', Buffers)
  vi.stubGlobal('status', '')
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:film')
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue()
  const video = document.createElement('video')
  const broke = vi.fn<() => void>()
  video.addEventListener('error', broke)
  const hls = new Hls({ enableWorker: false })
  readBy(
    video,
    playlistReading(video, () => ({ engine: hls }) as never),
  )
  const starts = vi.fn<SegmentOwner['startsIn']>(startsIn)
  const media = Object.assign(new EventTarget(), { engine: hls })
  const release = guardPlaylist(media as never, {
    only: () => true,
    hadItsTime: () => false,
    again: () => {},
    lost: () => {},
    startsIn: starts,
  })
  hls.attachMedia(video)
  hls.loadSource('http://127.0.0.1:11471/hlsv2/a1/master.m3u8')
  await vi.advanceTimersByTimeAsync(3000)
  const voice = hls.audioTrack
  release()
  hls.destroy()
  return { asked, voice, broke, starts, video }
}

it('a list with no mark starts in the voice the player says too, and is never left', async () => {
  const chosen = await opens(listOf('pt*', 'ja'), () => 1)
  expect(chosen.voice).toBe(1)
  expect(chosen.asked.filter((name) => /^(audio0|a0seg)/.test(name))).toEqual(
    [],
  )
  const { asked, broke, video } = await opens(listOf('pt*', 'ja'))
  expect(asked).toContain('audio0.m3u8')
  expect(broke).not.toHaveBeenCalled()
  expect([...unheardOn(video)]).toEqual([])
})

it('starts in the voice the player says, and never asks for the marked default', async () => {
  const { asked, voice, broke, video } = await opens(
    listOf('ja*!', 'pt'),
    () => 1,
  )
  expect(voice).toBe(1)
  expect(asked).toContain('audio1.m3u8')
  expect(asked.filter((name) => /^(audio0|a0seg)/.test(name))).toEqual([])
  expect(broke).not.toHaveBeenCalled()
  expect([...unheardOn(video)]).toEqual(['0'])
})

it.each([
  ['the voice to start in', listOf('pt', 'ja*!')],
  ['the only voice', ALONE],
])('leaves before it asks for anything (%s)', async (_, master) => {
  const { asked, broke, starts } = await opens(master)
  // hls.js may ask for the lists of its segments first, which cost nothing.
  expect(asked.filter((name) => name.endsWith('.ts'))).toEqual([])
  expect(broke).toHaveBeenCalledOnce()
  expect(starts).toHaveBeenCalledOnce()
})

type Heard = { fragment?: string; code?: number }
/** A film at 12 s whose voice `now` was turned to after `before` sounded. */
function turnsTo(now: number, before?: number) {
  const video = document.createElement('video')
  Object.defineProperties(video, {
    readyState: { get: () => 4 },
    currentTime: { value: 12 },
  })
  const heard = new Map<string, (name: string, data: object) => void>()
  let answer: { onSuccess: () => void } | undefined
  const engine = {
    config: {
      loader: class {
        load(_: object, __: object, callbacks: typeof answer) {
          answer = callbacks
        }
        abort() {}
        destroy() {}
      },
      fragLoadPolicy: { default: {} },
    },
    media: video,
    audioTrack: before ?? now,
    on: (name: string, listener: (name: string, data: object) => void) =>
      heard.set(name, listener),
    off: () => {},
    startLoad: vi.fn<(at: number) => void>(),
    stopLoad: () => {},
  }
  readBy(
    video,
    playlistReading(video, () => ({ engine }) as never),
  )
  const lost = vi.fn<SegmentOwner['lost']>()
  guardPlaylist(Object.assign(new EventTarget(), { engine }) as never, {
    only: () => true,
    hadItsTime: () => false,
    again: () => {},
    lost,
    startsIn: () => 0,
  })
  if (before !== undefined) {
    new engine.config.loader().load(
      { frag: { type: 'audio' } },
      { loadPolicy: {} },
      { onSuccess: () => {} },
    )
    answer!.onSuccess()
    engine.audioTrack = now
  }
  return {
    video,
    engine,
    lost,
    refuses: ({ fragment = 'audio', code = 415 }: Heard = {}) =>
      heard.get('hlsError')!('hlsError', {
        fatal: true,
        details: 'fragLoadError',
        frag: { type: fragment },
        response: { code },
      }),
  }
}

it('a voice that turns out not to play gives way to the one before', () => {
  const { engine, video, lost, refuses } = turnsTo(1, 0)
  setUnheard(video, ['2'])
  refuses()
  expect(engine.audioTrack).toBe(0)
  expect(engine.startLoad).toHaveBeenCalledWith(12)
  expect([...unheardOn(video)]).toEqual(['2', '1'])
  expect(lost).not.toHaveBeenCalled()
})

it('a session that is gone is still told as such', () => {
  const { engine, lost, refuses } = turnsTo(1, 0)
  refuses({ code: 404 })
  expect(engine.audioTrack).toBe(1)
  expect(lost.mock.calls[0]?.[0]).toBe('session_gone')
})

it('the first voice, refused with no mark, leaves the file', () => {
  const { lost, refuses } = turnsTo(0)
  refuses()
  expect(lost.mock.calls[0]?.[0]).toBe('no_decoder')
})

const voice = (language: string, unheard = false, main = false) => ({
  language,
  unheard,
  kind: main ? ('main' as const) : ('alternative' as const),
})
const inOrder = (...voices: Omit<ListedVoice, 'id'>[]) =>
  voices.map((each, id) => ({ ...each, id: String(id) }))
type Asked = {
  from?: number
  failedFiles?: string[]
  requestedAudio?: string
}
const url = (n: number) => `http://127.0.0.1:11471/hlsv2/${n}/master.m3u8`

/** A title made in Japanese, of these files, the first through the Motor. */
async function title(
  files: string[][],
  {
    profile = {},
    manual = false,
  }: { profile?: Partial<FilmPlayerProps['profile']>; manual?: boolean } = {},
) {
  const asked: Asked[] = []
  const sourceDetails = files.map((audio, n) => ({
    next: n + 1,
    fileId: String(n + 1).repeat(64),
    resolution: 1080,
    audio,
  }))
  vi.stubGlobal('fetch', async (address: string, init?: RequestInit) => {
    if (!address.endsWith('resolver'))
      return Response.json({ position: 0, revisions: [1] })
    const body = JSON.parse(init?.body as string) as Asked
    asked.push(body)
    const found = sourceDetails.find(
      ({ next, fileId, audio }) =>
        next > (body.from ?? 0) &&
        !body.failedFiles?.includes(fileId) &&
        (!body.requestedAudio || audio.includes(body.requestedAudio)),
    )
    if (!found) return Response.json({ error: 'no_source' }, { status: 404 })
    return Response.json({
      ...found,
      url: url(found.next),
      container: 'remux',
      originalAudio: ['ja'],
      sources: sourceDetails.map(({ next }) => next),
      sourceDetails,
      remaining: files.length - found.next,
    })
  })
  const { result } = renderHook(() =>
    usePlayer(
      {
        ...film,
        profile: {
          ...film.profile,
          preferredAudioLanguage: 'original',
          fallbackAudioLanguage: 'pt-BR',
          audioLanguages: undefined,
          ...profile,
        },
      },
      () => {},
    ),
  )
  await act(() => result.current.play(0, false, 'error', manual))
  const { video } = filmingVideo()
  await act(async () => result.current.attach(video))
  return {
    player: result,
    asked,
    /** The list of the file on the screen, and the film leaves it if told so. */
    lists: async (...voices: Omit<ListedVoice, 'id'>[]) => {
      let first: number | undefined
      await act(async () => {
        first = result.current.segments.startsIn(
          result.current.source!.url,
          inOrder(...voices),
        )
      })
      if (first === undefined)
        await act(async () => void result.current.mediaFailed(video, 1))
      return first
    },
  }
}

it('another file with the original has its turn, and not the dub before it', async () => {
  const { player, asked, lists } = await title([
    ['ja', 'pt-BR'],
    ['pt-BR'],
    ['ja'],
  ])
  expect(await lists(voice('por'), voice('jpn', true, true))).toBeUndefined()
  await waitFor(() => expect(player.current.source?.next).toBe(3))
  const search = asked.at(-1)
  expect(search?.failedFiles).toContain('1'.repeat(64))
  // By the title's own code, and not the one of the file.
  expect(search?.requestedAudio).toBe('ja')
  expect(player.current.failure).toBeUndefined()
})

it('an only voice with no language is taken for the one the file says', async () => {
  const { player, lists } = await title([['ja'], ['pt-BR'], ['ja']])
  expect(await lists(voice('', true, true))).toBeUndefined()
  await waitFor(() => expect(player.current.source?.next).toBe(3))
})

it('with no other file that has it, says so and starts no dub', async () => {
  const { player, lists } = await title([['ja', 'pt-BR'], ['pt-BR']])
  await lists(voice('por'), voice('jpn', true, true))
  await waitFor(() =>
    expect(player.current.failure?.message).toBe(
      'Este computador não consegue tocar a voz original deste arquivo, e nenhum outro arquivo com essa voz abriu.',
    ),
  )
  expect(player.current.source?.next).toBe(1)
})

it('the next original that does not play here either does not open the way to a dub', async () => {
  const { player, lists } = await title([
    ['ja', 'pt-BR'],
    ['ja', 'pt-BR'],
    ['pt-BR'],
  ])
  await lists(voice('por'), voice('jpn', true, true))
  await waitFor(() => expect(player.current.source?.next).toBe(2))
  await lists(voice('por'), voice('jpn', true, true))
  await waitFor(() =>
    expect(player.current.failure?.message).toContain('voz original'),
  )
})

it('a file she picked by hand is not left for another', async () => {
  const { player, asked, lists } = await title([['ja', 'pt-BR'], ['ja']], {
    manual: true,
  })
  const before = asked.length
  await lists(voice('por'), voice('jpn', true, true))
  await waitFor(() =>
    expect(player.current.failure?.message).toBe(
      'Este computador não consegue tocar a voz deste arquivo. Escolha outra fonte.',
    ),
  )
  expect(asked).toHaveLength(before)
})

it.each([
  ['her dub plays, and the original is only marked', false, 0],
  ['her dub does not play, and no other file has it', true, 1],
])('for a profile that asks for a dub: %s', async (_, unheard, first) => {
  const { player, lists } = await title([['pt-BR', 'ja'], ['ja']], {
    profile: {
      preferredAudioLanguage: 'pt-BR',
      fallbackAudioLanguage: 'original',
    },
  })
  expect(await lists(voice('por', unheard), voice('jpn', !unheard, true))).toBe(
    first,
  )
  expect(player.current.source?.next).toBe(1)
  expect(player.current.failure).toBeUndefined()
})
