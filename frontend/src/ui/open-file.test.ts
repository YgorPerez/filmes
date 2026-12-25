// @vitest-environment happy-dom
import { beforeAll, beforeEach, expect, test, vi } from 'vite-plus/test'
import {
  BufferTarget,
  EncodedAudioPacketSource,
  EncodedPacket,
  EncodedVideoPacketSource,
  MkvOutputFormat,
  Output,
} from 'mediabunny'
import type { FileStart } from './file-start'
import { startFile } from './file-start'
import { listTracks, openTracks } from './open-file'

// Who reads a file whose host may not let the page (#3619): the page itself
// first, and the Finder's own path only for what the host refuses it.

const FILE = 'https://vod.example/film.mkv'
const PROXY = '/api/video/token'
const own = new URL(PROXY, location.href).href

/** Two seconds of VP8 with English and German E-AC-3. */
async function film() {
  const target = new BufferTarget()
  const output = new Output({ format: new MkvOutputFormat(), target })
  const picture = new EncodedVideoPacketSource('vp8')
  output.addVideoTrack(picture)
  const sounds = ['eng', 'deu'].map((languageCode) => {
    const sound = new EncodedAudioPacketSource('eac3')
    output.addAudioTrack(sound, { languageCode })
    return sound
  })
  await output.start()
  for (let at = 0; at < 2; at++) {
    const packet = new EncodedPacket(new Uint8Array(64), 'key', at, 1)
    await picture.add(packet, {
      decoderConfig: { codec: 'vp8', codedWidth: 64, codedHeight: 64 },
    })
    for (const sound of sounds)
      await sound.add(packet, {
        decoderConfig: {
          codec: 'ec-3',
          numberOfChannels: 6,
          sampleRate: 48000,
        },
      })
  }
  await output.finalize()
  return new Uint8Array(target.buffer!)
}

let clip: Uint8Array<ArrayBuffer>
beforeAll(async () => {
  clip = await film()
})

/** The clip by the range asked for. */
function ranged(init?: RequestInit) {
  const asked = new Headers(init?.headers).get('range') ?? ''
  const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(asked)!
  const end = to ? Math.min(Number(to), clip.length - 1) : clip.length - 1
  return new Response(clip.slice(Number(from), end + 1), {
    status: 206,
    headers: { 'content-range': `bytes ${from}-${end}/${clip.length}` },
  })
}

type Host = (init?: RequestInit) => Response
let asked: string[]
/** What the file's host and the Finder answer the page. */
function hosts(host: Host, finder: Host = ranged) {
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    asked.push(url)
    return url === own ? finder(init) : host(init)
  })
}
const cors: Host = () => {
  throw new TypeError('Failed to fetch')
}

beforeEach(() => {
  asked = []
  vi.stubGlobal('MediaSource', {
    isTypeSupported: (type: string) => !type.includes('ec-3'),
  })
  return () => vi.unstubAllGlobals()
})

test('the page reads the file from its host while the host lets it', async () => {
  hosts(ranged)
  const file = await openTracks(FILE, { proxy: PROXY })
  expect(file?.reader).toBe('page')
  expect(new Set(asked)).toEqual(new Set([FILE]))
  file?.dispose()
})

test.each<[string, Host]>([
  ['no CORS', cors],
  ['a refusal', () => new Response(null, { status: 403 })],
])(
  'a host that gives the page %s is asked once, and the Finder gives the file',
  async (_, host) => {
    hosts(host)
    const file = await openTracks(FILE, { proxy: PROXY })
    expect(file).toMatchObject({
      reader: 'proxy',
      tracks: [
        { language: 'eng', codec: 'E-AC-3', converts: true },
        { language: 'deu', codec: 'E-AC-3', converts: true },
      ],
    })
    expect(asked[0]).toBe(FILE)
    expect(asked.slice(1).every((url) => url === own)).toBe(true)
    file?.dispose()
    const listed = await listTracks(FILE, { proxy: PROXY })
    expect(listed?.reader).toBe('proxy')
    listed?.dispose()
  },
)

test('a file the page read and cannot play, or that is gone, is not asked of the Finder', async () => {
  for (const host of [
    () => new Response('not a film', { status: 200 }),
    () => new Response(null, { status: 404 }),
  ]) {
    hosts(host)
    expect(await openTracks(FILE, { proxy: PROXY })).toBeUndefined()
  }
  expect(asked).not.toContain(own)
})

test('with neither the host nor the Finder, nobody reads it', async () => {
  hosts(cors, () => new Response(null, { status: 502 }))
  expect(await openTracks(FILE, { proxy: PROXY })).toBeUndefined()
  hosts(cors)
  asked.length = 0
  expect(await openTracks(FILE)).toBeUndefined()
  expect(asked).not.toContain(own)
})

test('the steps of a play say that the Finder read it', async () => {
  hosts(cors)
  const steps: object[] = []
  const from: ReturnType<FileStart> = {
    time: 0,
    languages: ['de'],
    note: (step) => void steps.push(step),
  }
  startFile(document.createElement('video'), FILE, () => from, { proxy: PROXY })
  await vi.waitFor(() => expect(steps.length).toBeGreaterThan(1))
  expect(steps).toEqual([
    { step: 'link', reason: 'read', format: 'proxy' },
    // No Media Source here to play it with.
    expect.objectContaining({
      step: 'conversion',
      reason: 'failed',
      format: 'proxy',
    }),
  ])
})
