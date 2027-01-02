// @vitest-environment happy-dom
// How long each failure of the Motor lasts, by the real hls.js: what it does
// with a failure is its own to say, and its versions change it (#6022).
import {
  firstFragmentAt,
  playlistReading,
  readBy,
} from '@filmes/finder/media-reading'
import { Hls } from '@videojs/hlsjs-video'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { guardPlaylist, type SegmentOwner } from './episode-loader'

const PLAYLIST = 'http://127.0.0.1:11471/hlsv2/a1/video0.m3u8'
const TEXT = [
  '#EXTM3U',
  '#EXT-X-VERSION:3',
  '#EXT-X-TARGETDURATION:6',
  '#EXT-X-PLAYLIST-TYPE:VOD',
  ...Array.from({ length: 200 }, (_, n) => `#EXTINF:6,\nseg${n}.ts`),
  '#EXT-X-ENDLIST',
].join('\n')

type Answer = { status: number; after: number; type?: string } | 'never'
/** What the Motor does with the `turn`th request for the film. */
let motor: (turn: number) => Answer
let asked: number[]
/** The playlist hls.js asks for, unless the engine is down. */
let lists: (url: string) => string | undefined
/** What the engine behind the Motor answers when its playlist is asked for
 * again, and when it was. */
let engine: () => Response | Promise<Response>
let masters: number[]
let playlist: string
const seconds = (since: number) => (performance.now() - since) / 1000
let opened: Hls[]
/** What the element says of the film it holds. */
let readyState: number
let paused: boolean
/** The file broke for 10 minutes already. */
let tried: boolean

class Request extends EventTarget {
  readyState = 0
  status = 0
  statusText = ''
  response: unknown = null
  responseText = ''
  responseURL = ''
  responseType = ''
  timeout = 0
  onreadystatechange: (() => void) | null = null
  onprogress: (() => void) | null = null
  private timer?: ReturnType<typeof setTimeout>
  private contentType: string | null = null
  open(_: string, url: string) {
    this.responseURL = url
    this.readyState = 1
  }
  setRequestHeader() {}
  getResponseHeader(name: string) {
    return name.toLowerCase() === 'content-type' ? this.contentType : null
  }
  send() {
    if (this.responseURL.endsWith('.m3u8')) {
      const text = lists(this.responseURL)
      this.contentType = text ? null : JSON_TYPE
      this.response = this.responseText = text ?? '{}'
      return this.comes(text ? 200 : 503, 1)
    }
    asked.push(performance.now())
    const answer = motor(asked.length)
    if (answer === 'never') return
    this.contentType = answer.type ?? null
    this.comes(answer.status, answer.after)
  }
  private comes(status: number, after: number) {
    this.timer = setTimeout(() => {
      Object.assign(this, { status, readyState: 4 })
      this.onreadystatechange?.()
    }, after)
  }
  abort() {
    clearTimeout(this.timer)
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

beforeEach(() => {
  asked = []
  masters = []
  playlist = PLAYLIST
  lists = () => TEXT
  opened = []
  tried = false
  readyState = 2
  paused = false
  vi.useFakeTimers()
  vi.stubGlobal('XMLHttpRequest', Request)
  vi.stubGlobal('MediaSource', Buffers)
  vi.stubGlobal('fetch', async (url: string) => {
    if (url !== playlist) return new Response('', { status: 400 })
    masters.push(performance.now())
    return engine()
  })
  // hls.js logs the browser's own `window.status`, which happy-dom lacks.
  vi.stubGlobal('status', '')
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:film')
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue()
  Object.assign(HTMLMediaElement, { HAVE_FUTURE_DATA: 3 })
})
afterEach(() => {
  for (const hls of opened) hls.destroy()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Plays with nothing held, until the player hears it is over. `each` runs once a
 * second. With `searches`, a search of 1 second finds no other file, and the
 * player goes on with this one. It ends by itself after `lasts` seconds. */
async function plays(
  only: boolean,
  each: (at: number, video: HTMLVideoElement, hls: Hls) => void = () => {},
  searches = false,
  lasts = 2000,
) {
  const video = document.createElement('video')
  Object.defineProperties(video, {
    readyState: { get: () => readyState },
    paused: { get: () => paused },
    currentTime: { value: 12, writable: true },
  })
  const hls = new Hls({ enableWorker: false })
  opened.push(hls)
  readBy(
    video,
    playlistReading(video, () => ({ engine: hls }) as never),
  )
  const began = performance.now()
  const at = () => Math.round((performance.now() - began) / 1000)
  const said: number[] = []
  let why: string | undefined
  let ended: { reason: string; at: number; goOn: boolean } | undefined
  let found: 'nothing' | undefined
  const owner: SegmentOwner = {
    only: () => only || found === 'nothing',
    startsAt: () => 0,
    hadItsTime: () => tried,
    again: (on, reason) => {
      if (!on) return
      said.push(at())
      why = reason
    },
    lost: (reason, _, goOn) => {
      if (searches && goOn) {
        setTimeout(() => {
          found = 'nothing'
          goOn()
        }, 1000)
        return
      }
      ended ??= { reason, at: at(), goOn: Boolean(goOn) }
    },
  }
  const media = Object.assign(new EventTarget(), { engine: hls })
  const release = guardPlaylist(
    media as unknown as Parameters<typeof guardPlaylist>[0],
    owner,
  )
  hls.attachMedia(video)
  hls.loadSource(playlist)
  const startLoad = vi.spyOn(hls, 'startLoad')
  while (!ended && at() < lasts) {
    each(at(), video, hls)
    await vi.advanceTimersByTimeAsync(1000)
  }
  release()
  return {
    ended,
    requests: asked.length,
    said: said[0],
    times: said.length,
    why,
    /** The places asked for again. */
    starts: startLoad.mock.calls.map(([place]) => place).filter((n) => n! > 0),
    first: firstFragmentAt(video),
  }
}

it.each([true, false])(
  'a Motor that hangs ends with its own limit, after one request (only: %s)',
  async (only) => {
    motor = () => 'never'
    const { ended, requests, first } = await plays(only)
    expect(requests).toBe(1)
    // The limit of an opening goes by it.
    expect(first).toBe(asked[0])
    expect(ended).toMatchObject({ reason: 'motor_silent' })
    expect(ended!.at).toBeGreaterThanOrEqual(250)
    expect(ended!.at).toBeLessThan(254)
  },
)

it('a segment the Motor gave up on is asked again 2 seconds later, and ends at 4 minutes', async () => {
  motor = () => ({ status: 504, after: 120_000 })
  const { ended, requests, said } = await plays(true)
  expect(said).toBeLessThan(124)
  expect(requests).toBe(2)
  expect(ended).toMatchObject({ reason: 'segment_timeout' })
  expect(ended!.at).toBeLessThan(250)
})

it.each([
  [0, 'motor_gone'],
  [503, 'refused'],
  [415, 'no_decoder'],
])('a closed Motor or a refusal ends at once (%i)', async (status, reason) => {
  motor = () => ({ status, after: 1, type: 'text/plain' })
  const { ended, requests } = await plays(true)
  expect(ended).toMatchObject({ reason, goOn: false })
  expect(ended!.at).toBeLessThan(3)
  expect(requests).toBe(1)
  expect(masters).toEqual([])
})

const JSON_TYPE = 'application/json'
const DOWN = () => new Response('{}', { status: 503, headers: JSON_HEADERS })
const JSON_HEADERS = { 'content-type': JSON_TYPE }

/** What `gate.go` answers as the engine ends, and until it starts again; and
 * what the next engine says of a play it does not know (#6093). */
const GONE = [
  [502, JSON_TYPE, 'motor_gone'],
  [503, JSON_TYPE, 'motor_gone'],
  [404, 'text/plain', 'session_gone'],
] as const

it.each(GONE.flatMap((gone) => [true, false].map((only) => [...gone, only])))(
  'an engine back in 3 seconds goes on in the same place (%i, %s, %s, only: %s)',
  async (status, type, reason, only) => {
    engine = () => (seconds(masters[0]!) < 3 ? DOWN() : new Response(TEXT))
    motor = (turn) =>
      turn === 1
        ? { status: status as number, after: 1, type: type as string }
        : 'never'
    const { ended, said, why, starts } = await plays(
      only as boolean,
      (at, video) => {
        // She goes on within what the film holds, and the place is hers.
        if (at === 2) video.currentTime = 15
      },
      false,
      30,
    )
    expect(ended).toBeUndefined()
    expect(masters).toHaveLength(4)
    expect(starts).toEqual([15])
    expect(asked).toHaveLength(2)
    // The film stands still, and the page says of what.
    expect(said).toBeLessThan(3)
    expect(why).toBe(reason)
  },
)

it.each(GONE)(
  'an engine still down after 15 seconds ends the film (%i, %s)',
  async (status, type, reason) => {
    engine = DOWN
    motor = () => ({ status, after: 1, type })
    const { ended, requests } = await plays(false)
    expect(ended).toMatchObject({ reason, goOn: false })
    expect(ended!.at).toBeGreaterThanOrEqual(15)
    expect(ended!.at).toBeLessThan(19)
    expect(requests).toBe(1)
  },
)

it('an engine that ends again at the same place has the same 15 seconds', async () => {
  engine = () => new Response(TEXT)
  motor = () => ({ status: 502, after: 1000, type: JSON_TYPE })
  const { ended } = await plays(true)
  expect(ended).toMatchObject({ reason: 'motor_gone' })
  expect(masters.length).toBeGreaterThan(5)
  expect(ended!.at).toBeGreaterThanOrEqual(14)
  expect(ended!.at).toBeLessThan(20)
})

it('an engine that is back and refuses the same segment is asked once a second', async () => {
  engine = () => new Response(TEXT)
  motor = () => ({ status: 404, after: 1, type: 'text/plain' })
  const { ended, requests } = await plays(true)
  expect(ended).toMatchObject({ reason: 'session_gone', goOn: false })
  expect(ended!.at).toBeLessThan(19)
  expect(requests).toBeLessThan(20)
  expect(masters.length).toBeLessThan(20)
})

it('a voice she picks in the wait is the one that goes on', async () => {
  playlist = 'http://127.0.0.1:11471/hlsv2/a1/master.m3u8'
  const voice = (n: number, language: string) =>
    `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="${language}",LANGUAGE="${language}",DEFAULT=${n ? 'NO' : 'YES'},AUTOSELECT=YES,URI="audio${n}.m3u8"`
  const master = [
    '#EXTM3U',
    voice(0, 'en'),
    voice(1, 'ja'),
    '#EXT-X-STREAM-INF:BANDWIDTH=300000,CODECS="avc1.64000c,mp4a.40.2",AUDIO="a"',
    'video0.m3u8',
  ].join('\n')
  let down = false
  const voices: string[] = []
  lists = (url) => {
    const audio = /audio\d/.exec(url)?.[0]
    if (audio) voices.push(audio)
    if (down) return undefined
    return url === playlist ? master : TEXT
  }
  engine = () => (down ? DOWN() : new Response(master))
  motor = () => {
    if (masters.length && !down) return 'never'
    down = true
    return { status: 503, after: 1, type: JSON_TYPE }
  }
  const { ended, starts } = await plays(
    true,
    (at, _, hls) => {
      if (at === 3) hls.audioTrack = 1
      if (at === 6) down = false
    },
    false,
    30,
  )
  expect(ended).toBeUndefined()
  expect(starts.at(-1)).toBe(12)
  expect(voices).toEqual(['audio0', 'audio1'])
  expect(opened[0]!.audioTrack).toBe(1)
})

it.each([0, 14])(
  'a playlist that stalls at second %i only has the remaining time',
  async (stall) => {
    engine = () =>
      seconds(masters[0]!) < stall ? DOWN() : new Promise<Response>(() => {})
    motor = () => ({ status: 503, after: 1, type: JSON_TYPE })
    const { ended } = await plays(true)
    expect(masters).toHaveLength(stall + 1)
    expect(ended).toMatchObject({ reason: 'motor_gone', at: 15 })
  },
)

it('repeated seeks do not renew the 15 seconds of a single outage', async () => {
  engine = DOWN
  motor = () => ({ status: 503, after: 1, type: JSON_TYPE })
  const { ended } = await plays(true, (at, video) => {
    if (![3, 8, 14].includes(at)) return
    video.currentTime += 60
    video.dispatchEvent(new Event('seeking'))
  })
  expect(ended).toMatchObject({ reason: 'motor_gone', at: 15 })
})

it.each([
  [502, 'source_failed'],
  [415, 'no_decoder'],
] as const)(
  'a refusal after the engine returns keeps its own reason (%i)',
  async (status, reason) => {
    engine = () => new Response('', { status })
    motor = () => ({ status: 503, after: 1, type: JSON_TYPE })
    const { ended } = await plays(true)
    expect(masters).toHaveLength(1)
    expect(ended).toMatchObject({ reason, goOn: false })
  },
)

it('another place she goes to in the wait is the one asked for', async () => {
  engine = () => (seconds(masters[0]!) < 6 ? DOWN() : new Response(TEXT))
  motor = (turn) =>
    turn === 1 ? { status: 503, after: 1, type: JSON_TYPE } : 'never'
  const { ended, starts } = await plays(
    true,
    (at, video) => {
      if (at !== 3) return
      video.currentTime = 600
      video.dispatchEvent(new Event('seeking'))
    },
    false,
    30,
  )
  expect(ended).toBeUndefined()
  expect(starts).toEqual([600])
})

it('a film she pauses in the wait has its place asked for, and stays paused', async () => {
  engine = () => (seconds(masters[0]!) < 6 ? DOWN() : new Response(TEXT))
  motor = (turn) =>
    turn === 1 ? { status: 503, after: 1, type: JSON_TYPE } : 'never'
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play')
  const { ended, starts } = await plays(
    true,
    (at, video) => {
      if (at !== 3) return
      paused = true
      video.dispatchEvent(new Event('pause'))
    },
    false,
    30,
  )
  expect(ended).toBeUndefined()
  expect(starts).toEqual([12])
  expect(play).not.toHaveBeenCalled()
})

it('a film that is left in the wait asks for nothing more', async () => {
  engine = DOWN
  motor = () => ({ status: 503, after: 1, type: JSON_TYPE })
  await plays(true, undefined, false, 5)
  const before = masters.length
  expect(before).toBeGreaterThan(2)
  await vi.advanceTimersByTimeAsync(30_000)
  expect(masters).toHaveLength(before)
})

it('an episode of its own address cannot come back, and ends at once', async () => {
  playlist = 'http://127.0.0.1:11471/filmes/episodes/e1/video0.m3u8'
  motor = () => ({ status: 503, after: 1, type: JSON_TYPE })
  const { ended } = await plays(true)
  expect(ended).toMatchObject({ reason: 'motor_gone' })
  expect(ended!.at).toBeLessThan(3)
  expect(masters).toEqual([])
})

it('a segment the Motor could not write has 2 minutes and no search, with other files listed', async () => {
  motor = () => ({ status: 500, after: 1, type: 'text/plain' })
  const { ended, said, requests } = await plays(false)
  expect(said).toBeLessThan(3)
  expect(requests).toBeGreaterThan(10)
  expect(ended).toMatchObject({ reason: 'not_written', goOn: false })
  expect(ended!.at).toBeGreaterThan(110)
  expect(ended!.at).toBeLessThan(140)
})

it('a source that fails once the disk has room is looked beyond', async () => {
  motor = (n) => ({ status: n < 4 ? 500 : 502, after: 1 })
  const { ended, requests } = await plays(false)
  expect(requests).toBe(4)
  expect(ended).toMatchObject({ reason: 'source_failed', goOn: true })
})

it.each([502, 504])(
  'with other files listed, the search begins at the first %i',
  async (status) => {
    motor = () => ({ status, after: 1 })
    const { ended, requests } = await plays(false)
    expect(ended!.at).toBeLessThan(3)
    expect(ended!.goOn).toBe(true)
    expect(requests).toBe(1)
  },
)

it('with film in hand, hls.js asks again after 2, 4 and 8 seconds until the film runs dry', async () => {
  readyState = 4
  motor = () => ({ status: 502, after: 1 })
  const { ended } = await plays(false, (at, video) => {
    video.currentTime++
    if (at !== 25) return
    readyState = 2
    video.dispatchEvent(new Event('waiting'))
  })
  const gaps = asked
    .slice(1)
    .map((at, n) => Math.round((at - asked[n]!) / 1000))
  expect(gaps).toEqual([2, 4, 8, 8])
  expect(ended).toMatchObject({ reason: 'source_failed', goOn: true })
  expect(ended!.at).toBeGreaterThanOrEqual(25)
})

it('the only file has 2 minutes of a source that fails at once', async () => {
  motor = () => ({ status: 502, after: 1 })
  const { ended, said } = await plays(true)
  expect(said).toBeLessThan(40)
  expect(ended).toMatchObject({ reason: 'source_failed', goOn: false })
  expect(ended!.at).toBeGreaterThan(110)
  expect(ended!.at).toBeLessThan(190)
})

it('another place she goes to has its own 2 minutes', async () => {
  motor = () => ({ status: 502, after: 1 })
  const { ended } = await plays(true, (at, video) => {
    if (at !== 100) return
    video.currentTime = 600
    video.dispatchEvent(new Event('seeking'))
  })
  expect(ended!.at).toBeGreaterThan(215)
  expect(ended!.at).toBeLessThan(240)
})

it.each([
  ['she stays', undefined, [0, 1], 121],
  ['she goes elsewhere', 60, [0, 1, 60, 182], 302],
] as const)(
  'the 2 minutes run from the first request after an empty search (%s)',
  async (_, seeks, requests, end) => {
    motor = (turn) =>
      turn === 1 ? { status: 502, after: 1 } : { status: 504, after: 120_000 }
    const { ended } = await plays(
      false,
      (at, video) => {
        if (at !== seeks) return
        video.currentTime = 600
        video.dispatchEvent(new Event('seeking'))
      },
      true,
    )
    const times = asked.map((at) => Math.round((at - asked[0]!) / 1000))
    expect(times).toEqual(requests)
    expect(ended).toMatchObject({ reason: 'segment_timeout', goOn: false })
    expect(Math.abs(ended!.at - end)).toBeLessThanOrEqual(2)
  },
)

it.each([true, false])(
  'a file that had its time is not asked for again (only: %s)',
  async (only) => {
    tried = true
    motor = () => ({ status: 502, after: 1 })
    const { ended, requests } = await plays(only)
    expect(ended).toMatchObject({ reason: 'source_failed', goOn: false })
    expect(requests).toBe(1)
  },
)

it.each([
  [502, undefined, 'source_failed'],
  [404, undefined, 'session_gone'],
  [500, undefined, 'not_written'],
  // The engine inside the Motor is down.
  [502, 'application/json', 'motor_gone'],
  [503, 'application/json', 'motor_gone'],
])(
  'an opening whose first segment always fails with %i (%s) tells the player, once hls.js had its tries',
  async (status, type, reason) => {
    readyState = 0
    motor = () => ({ status, after: 1, type })
    let told = false
    const { ended, requests, said, times } = await plays(false, (_, video) => {
      video.onerror = () => (told = true)
    })
    // Said at the first, before another file is looked for.
    expect(said).toBe(status === 500 ? 0 : undefined)
    expect(times).toBe(status === 500 ? 1 : 0)
    expect(requests).toBeGreaterThan(1)
    expect(ended).toMatchObject({ reason, goOn: false })
    expect(ended!.at).toBeLessThan(60)
    expect(told).toBe(true)
  },
)
