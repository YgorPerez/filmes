import { timeResolver } from './playback-stages'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vite-plus/test'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import { audioTrack, hevcSetup, matroska, videoTrack } from '../test/matroska'
import { closeFileTracks, knownTracks } from './file-tracks'
import { forgetLinkTracks, learnLinkTracks } from './direct-tracks'
import { learnTracks } from './learn-tracks'
import { forgetOutsideFailures } from './outside-failure'

const READ = 256 * 1024
const link = 'https://cdn.example/d/SECRETLINK/Invented.Film.mkv'
/** Where the link may lead: a public address, so that no name is looked up. */
const moved = 'https://93.184.215.14/d/SECRETLINK/Invented.Film.mkv'
const key = 'secret-key'
const fileId = 'a'.repeat(64)
const file = { fileIds: [fileId], url: link, download: 'ABCDEFGH12345' }

const german = audioTrack({
  codec: 'A_EAC3',
  language: 'ger',
  channels: 6,
})
const video = videoTrack('V_MPEG4/ISO/AVC', 1280, 536)

/** The store at a path of its own, the link's host and Real-Debrid's track
 * list, which has none unless the test gives one. */
function setup(host: () => Response | Promise<Response>, list?: object) {
  const path = join(tempFolder('file-tracks'), 'file-tracks.sqlite')
  vi.stubEnv('FILMES_FILE_TRACKS', path)
  const asked: { url: string; headers: Headers }[] = []
  const answers = { host, list, moved: host }
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    asked.push({ url: input, headers: new Headers(init.headers) })
    if (input === link) return answers.host()
    if (input === moved) return answers.moved()
    expect(init.redirect).toBe('error')
    return answers.list
      ? Response.json(answers.list)
      : new Response(null, { status: 503 })
  })
  onTestFinished(() => {
    closeFileTracks()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })
  return { path, asked, answers }
}

const partial = (bytes: Uint8Array) => () =>
  new Response(bytes.slice(0, READ), {
    status: 206,
    headers: { 'Content-Range': `bytes 0-${READ - 1}/9000000` },
  })
const mkv = (tracks: number[][], before?: number) =>
  partial(matroska(tracks, before))

function fragmented(header: Uint8Array, block: number, status: number) {
  const bytes = new Uint8Array(READ)
  bytes.set(header)
  const cost = { sent: 0, cancelled: false }
  const stream = new ReadableStream(
    {
      pull(controller) {
        const chunk = bytes.subarray(cost.sent, cost.sent + block)
        cost.sent += chunk.length
        controller.enqueue(chunk)
      },
      cancel() {
        cost.cancelled = true
      },
    },
    { highWaterMark: 0 },
  )
  const { asked } = setup(
    () =>
      new Response(stream, {
        status,
        headers:
          status === 206 ? { 'Content-Range': 'bytes 0-262143/9000000' } : {},
      }),
  )
  return { asked, cost }
}

const japanese = audioTrack({ codec: 'A_AAC', language: 'jpn', channels: 2 })

test('debrid stops on the block completing Tracks, including the last language', async () => {
  const header = matroska(
    [
      videoTrack('V_MPEGH/ISO/HEVC', 3840, 2160, hevcSetup(10)),
      japanese,
      audioTrack({ codec: 'A_AC3', bcp47: 'pt-BR', channels: 6 }),
    ],
    4096,
  )
  const { asked, cost } = fragmented(header, 1024, 206)
  const learned = await learnTracks(file, key)
  expect(learned?.audio.map((track) => track.language)).toEqual(['ja', 'pt-BR'])
  expect(asked).toHaveLength(1)
  expect(cost).toEqual({ sent: 5120, cancelled: true })
})

test('direct HTTP needs no Cluster or Portuguese track, even one byte at a time', async () => {
  onTestFinished(forgetLinkTracks)
  const header = matroska([video, japanese])
  const { asked, cost } = fragmented(header, 1, 200)
  const learned = await learnLinkTracks(
    { hash: fileId },
    { url: new URL(moved), type: 'video/x-matroska' },
    new AbortController().signal,
  )
  expect(learned?.audio.map((track) => track.language)).toEqual(['ja'])
  expect(asked).toHaveLength(1)
  // The fixture ends with an eleven-byte Cluster.
  expect(cost).toEqual({ sent: header.length - 11, cancelled: true })
})

const listed = (audio: object, more: object = {}) => ({
  details: {
    video: { und1: { codec: 'hevc', width: 1920, height: 800, ...more } },
    audio,
  },
})
const english = { eng1: { lang_iso: 'eng', codec: 'aac', channels: 2 } }

const avc = (profile: number) => [1, profile, 0, 40, 0xff, 0xe0]
const av1 = (depth: number) => [0x81, 0x08, depth, 0]
test.each([
  ['HEVC Main', 'V_MPEGH/ISO/HEVC', hevcSetup(8), false],
  ['HEVC Main 10', 'V_MPEGH/ISO/HEVC', hevcSetup(10), true],
  ['H.264 High', 'V_MPEG4/ISO/AVC', avc(100), false],
  ['H.264 High 10', 'V_MPEG4/ISO/AVC', avc(110), true],
  ['AV1 in 8 bits', 'V_AV1', av1(0x0c), false],
  ['AV1 in 10 bits', 'V_AV1', av1(0x4c), true],
  ['no configuration', 'V_MPEGH/ISO/HEVC', undefined, undefined],
  ['one of another format', 'V_MPEGH/ISO/HEVC', [0, 0, 0, 1], undefined],
  ['one cut short', 'V_MPEGH/ISO/HEVC', [1], undefined],
  ['H.264 cut short', 'V_MPEG4/ISO/AVC', [1], undefined],
  ['AV1 cut short', 'V_AV1', [0x81], undefined],
  ['AV1 cut before its depth', 'V_AV1', [0x81, 0x08], undefined],
])(
  'the header says whether the picture needs more than 8 bits: %s (#5014)',
  async (_, codec, configuration, deep) => {
    setup(mkv([videoTrack(codec, 1920, 800, configuration), german]))
    await learnTracks(file, key)
    expect(knownTracks([fileId]).get(fileId)?.video?.deep).toBe(deep)
  },
)

test('one bounded read of the start of a file gives its tracks in file order', async () => {
  const { asked } = setup(
    mkv([
      video,
      german,
      audioTrack({
        codec: 'A_AAC/MPEG4/LC',
        bcp47: 'en-US',
        channels: 2,
        notDefault: true,
      }),
    ]),
  )
  const reply = await timeResolver({}, 'debrid', undefined, async () =>
    Response.json(await learnTracks(file, key)),
  )
  expect(
    JSON.parse(reply.headers.get('Finder-Discovery') ?? 'null'),
  ).toMatchObject({
    inspections: 1,
    inspected: 1,
  })
  const learned = await reply.json()
  expect(learned).toEqual({
    source: 'header',
    video: { codec: 'h264', width: 1280, height: 536 },
    audio: [
      {
        language: 'de',
        codec: 'eac3',
        channels: 6,
        role: 'main',
        default: true,
      },
      {
        language: 'en-US',
        codec: 'aac',
        channels: 2,
        role: 'main',
        default: false,
      },
    ],
  })
  expect(asked.map((a) => a.url)).toEqual([link])
  expect(asked[0]!.headers.get('range')).toBe('bytes=0-262143')
  // The link's host is not Real-Debrid's API: it gets no key.
  expect(asked[0]!.headers.get('authorization')).toBeNull()
  expect(knownTracks([fileId, 'b'.repeat(64)])).toEqual(
    new Map([[fileId, learned]]),
  )
})

test.each([
  ['BCP 47 wins', { language: 'eng', bcp47: 'pt-BR' }, 'pt-BR'],
  ['BCP 47 alone', { bcp47: 'de' }, 'de'],
  ['the old field alone', { language: 'fre' }, 'fr'],
  ['the old field, padded', { language: 'ger\0' }, 'de'],
  ['neither', {}, null],
  ['und', { language: 'und' }, null],
  ['und in BCP 47', { language: 'eng', bcp47: 'und' }, null],
  ['several languages', { language: 'mul' }, null],
  ['no language at all', { language: 'Deutsch!' }, null],
] as const)('the language of a track: %s', async (_, said, language) => {
  setup(mkv([video, audioTrack({ codec: 'A_OPUS', ...said })]))
  const learned = await learnTracks(file, key)
  expect(learned?.audio.map((t) => t.language)).toEqual([language])
})

test('commentary and audio description are told by flag or by name', async () => {
  setup(
    mkv([
      video,
      audioTrack({ codec: 'A_AC3', language: 'eng', commentary: true }),
      audioTrack({ codec: 'A_AC3', name: 'Director Commentary' }),
      audioTrack({ codec: 'A_AC3', language: 'eng', description: true }),
      audioTrack({ codec: 'A_WHAT/EVER', name: 'Surround' }),
    ]),
  )
  const learned = await learnTracks(file, key)
  expect(learned?.audio.map((t) => [t.role, t.codec, t.channels])).toEqual([
    ['commentary', 'ac3', 1],
    ['commentary', 'ac3', 1],
    ['description', 'ac3', 1],
    ['main', null, 1],
  ])
})

test('a host that ignores the range is cut off, and tracks past the limit come from Real-Debrid', async () => {
  let sent = 0
  let cancelled = false
  const bytes = matroska([video, german], READ)
  const { asked } = setup(
    () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            controller.enqueue(bytes.slice(sent, sent + 65_536))
            sent += 65_536
          },
          cancel() {
            cancelled = true
          },
        }),
      ),
    listed({ ger1: { lang_iso: 'ger', codec: 'eac3', channels: 5.1 } }),
  )
  expect(await learnTracks(file, key)).toEqual({
    source: 'provider',
    video: { codec: 'hevc', width: 1920, height: 800 },
    audio: [
      {
        language: 'de',
        codec: 'eac3',
        channels: 6,
        role: null,
        default: null,
      },
    ],
  })
  expect(cancelled).toBe(true)
  // The stream may have one more piece waiting, never the rest of the film.
  expect(sent).toBeLessThanOrEqual(READ + 2 * 65_536)
  expect(asked.map((a) => new URL(a.url).pathname)).toEqual([
    '/d/SECRETLINK/Invented.Film.mkv',
    '/rest/1.0/streaming/mediaInfos/ABCDEFGH12345',
  ])
})

test('a known header still needs just one byte to verify a new link', async () => {
  const { asked, answers } = setup(mkv([video, japanese]))
  const known = await learnTracks(file, key)
  answers.host = partial(Uint8Array.of(1))
  expect(await learnTracks({ ...file, requireRead: true }, key)).toEqual(known)
  expect(asked.map(({ headers }) => headers.get('range'))).toEqual([
    'bytes=0-262143',
    'bytes=0-0',
  ])
})

const whole = matroska([video, german])
const twoTracks = matroska([video, japanese, german])
// Replace the unknown Segment size with a finite size ending one byte
// before Tracks ends. The final eleven bytes are the fixture's Cluster.
const shortSegment = Buffer.from(twoTracks)
const sizeAt = shortSegment.indexOf(Buffer.from('18538067', 'hex')) + 4
shortSegment.writeBigUInt64BE(
  (1n << 56n) | BigInt(shortSegment.length - sizeAt - 8 - 12),
  sizeAt,
)
const clusterFirst = Buffer.concat([
  twoTracks.subarray(0, sizeAt + 8),
  twoTracks.subarray(-11),
  twoTracks.subarray(sizeAt + 8),
])

test.each([
  ['a refusal', () => new Response(null, { status: 503 })],
  ['no connection', () => Promise.reject(new TypeError('fetch failed'))],
  [
    'another part of the file',
    () =>
      new Response(whole, {
        status: 206,
        headers: { 'Content-Range': 'bytes 500-900/9000' },
      }),
  ],
  ['an MP4', partial(new Uint8Array(Buffer.from('\0\0\0 ftypisom0000')))],
  ['a header cut short', partial(whole.slice(0, whole.length - 40))],
  ['a missing last byte of Tracks', partial(twoTracks.slice(0, -12))],
  ['Tracks crossing the Segment boundary', partial(shortSegment)],
  ['a Cluster before Tracks', partial(clusterFirst)],
  ['no audio track', mkv([video])],
] as const)('%s leaves the word to Real-Debrid', async (_, host) => {
  setup(host, listed(english))
  const learned = await learnTracks(file, key)
  expect(learned?.source).toBe('provider')
  expect(learned?.audio[0]?.language).toBe('en')
})

test.each([
  ['a track it cannot name', listed({ odd: {}, ...english })],
  ['no audio', listed({})],
  ['no details', {}],
] as const)('a list with %s teaches nothing', async (_, list) => {
  setup(() => new Response(null, { status: 503 }), list)
  expect(await learnTracks(file, key)).toBeUndefined()
  expect(knownTracks([fileId]).size).toBe(0)
})

const leadsTo = (location: string) => () =>
  new Response(null, { status: 302, headers: { Location: location } })

test('the start of a file is read where its link leads', async () => {
  const { asked, answers } = setup(leadsTo(moved), listed(english))
  answers.moved = mkv([video, german])
  const learned = await learnTracks(file, key)
  expect(learned?.source).toBe('header')
  expect(learned?.audio[0]?.language).toBe('de')
  expect(asked.map(({ url }) => url)).toEqual([link, moved])
  for (const { headers } of asked)
    expect(headers.get('Range')).toBe(`bytes=0-${READ - 1}`)
})

test.each([
  ['a private address', 'https://10.0.0.8/film.mkv', 'unsafe', 1],
  ['itself without end', moved, 'redirects', 4],
])(
  'a link that leads to %s is not followed, and says why',
  async (_, to, why, times) => {
    const { asked, answers } = setup(leadsTo(to))
    answers.moved = leadsTo(moved)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    onTestFinished(() => warn.mockRestore())
    forgetOutsideFailures()
    expect(await learnTracks(file, key)).toBeUndefined()
    const hosts = asked.map(({ url }) => new URL(url).host)
    expect(hosts.filter((host) => host !== 'api.real-debrid.com')).toHaveLength(
      times,
    )
    expect(warn).toHaveBeenCalledWith(`outside: real-debrid file start: ${why}`)
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/SECRET|10\.0|93\.184/)
  },
)

test("Real-Debrid's list gives way to a header, never the reverse", async () => {
  const { asked, answers } = setup(
    () => new Response(null, { status: 503 }),
    listed(english),
  )
  await learnTracks(file, key)
  // The next play reads the header again, and asks for no second list.
  await learnTracks(file, key)
  expect(asked.filter((a) => a.url !== link)).toHaveLength(1)
  answers.host = mkv([video, german])
  expect((await learnTracks(file, key))?.source).toBe('header')
  answers.host = () => new Response(null, { status: 503 })
  const before = asked.length
  expect((await learnTracks(file, key))?.audio[0]?.language).toBe('de')
  expect(asked).toHaveLength(before)
})

test('a list that arrives after a header does not replace it', async () => {
  const { answers } = setup(
    () => new Response(null, { status: 503 }),
    listed(english),
  )
  const waiting = Promise.withResolvers<Response>()
  answers.host = () => waiting.promise
  const slow = learnTracks(file, key)
  answers.host = mkv([video, german])
  await learnTracks(file, key)
  waiting.resolve(new Response(null, { status: 503 }))
  expect((await slow)?.source).toBe('header')
  expect(knownTracks([fileId]).get(fileId)?.source).toBe('header')
})

test('the store outlives the process and holds nothing but the tracks', async () => {
  const { path } = setup(
    mkv([
      video,
      audioTrack({ codec: 'A_AAC', language: 'ger', name: 'Invented Name' }),
    ]),
  )
  const said = (['log', 'warn', 'error'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => undefined),
  )
  onTestFinished(() => said.forEach((spy) => spy.mockRestore()))
  const learned = await learnTracks(file, key)
  closeFileTracks()
  expect(knownTracks([fileId]).get(fileId)).toEqual(learned)
  closeFileTracks()
  const bytes = readFileSync(path, 'latin1')
  expect(bytes).toContain(fileId)
  for (const secret of ['Invented', 'SECRETLINK', key, file.download])
    expect(bytes).not.toContain(secret)
  for (const spy of said) expect(spy).not.toHaveBeenCalled()
})

test('a store that cannot be used knows nothing, and what was read still answers', async () => {
  const { path } = setup(mkv([video, german]))
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  onTestFinished(() => warn.mockRestore())
  writeFileSync(path, 'not a database, only text that is long enough'.repeat(9))
  expect(knownTracks([fileId])).toEqual(new Map())
  expect((await learnTracks(file, key))?.audio[0]?.language).toBe('de')
  expect(warn).toHaveBeenCalled()
  expect(JSON.stringify(warn.mock.calls)).not.toMatch(
    /cdn|SECRET|Invented|aaaa/,
  )
})
