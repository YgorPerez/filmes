import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { closeCheckEntries } from '../../server/check-entries'
import { closeFileTracks, recordTracks } from '../../server/file-tracks'
import { forgetKeyFailures } from '../../server/key-rests'
import { forgetLooks } from '../../server/look-ahead'
import { playbackFile } from '../../server/playback-file'
import { pairedDevice, saveDebrid, tvCasa, tvOrigin } from '../../test/finder'
import { audioTrack, matroska, videoTrack } from '../../test/matroska'
import { hashOf, realDebrid, type Listed } from '../../test/real-debrid'
import { tvPairing, tvRequest } from './households'

// Where a file goes whose picture this device has no decoder for, by what the
// app says it decodes in 10 bits (#5014).

type Detail = { fileId: string; next: number; unshown?: true }
type Answer = {
  status: number
  url?: string
  fileId?: string
  next?: number
  independent?: unknown
  sourceDetails?: Detail[]
  advance?: { fileId: string; reason: string }
}

const idOf = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })
const linkOf = (letter: string) => `https://cdn.example/${letter}1.mkv`
const film = { household: tvCasa, film: 'tt9000102', attendees: ['bruno'] }
const app = {
  video: ['H.264', 'HEVC'],
  audio: ['AC-3'],
  linkHeaders: true,
  skipUnplayable: true,
}
/** A device with only an 8-bit decoder of each codec, and one that reads HEVC
 * in 10 bits, as most do. */
const eightBits = { ...app, tenBits: [] as string[] }
const tenBits = { ...app, tenBits: ['HEVC'] }
const deep = (more: Listed = {}): Listed => ({
  name: 'Filme Dublado 1080p x265 10bit',
  bits: 10,
  ...more,
})
const plain = (more: Listed = {}): Listed => ({
  name: 'Filme Dublado 720p x264',
  quality: '720p',
  ...more,
})

let made = 0
beforeEach(() => {
  made++
  forgetKeyFailures()
  forgetLooks()
  for (const level of ['info', 'warn'] as const)
    vi.spyOn(console, level).mockImplementation(() => {})
  onTestFinished(() => {
    vi.restoreAllMocks()
    closeFileTracks()
    closeCheckEntries()
  })
})

/** Bruno's Casa with Real-Debrid, or none, and an app that has these decoders. */
async function casa(
  fixture: Fixture,
  files: [string, Listed][],
  { debrid = true }: { debrid?: boolean } = {},
) {
  const { api, engine, deviceToken } = await pairedDevice(fixture)
  if (debrid) await saveDebrid(engine, 'real-debrid', `fake-bits-${made}`)
  const rd = realDebrid(files)
  const read = async (answer: Response) =>
    ({
      status: answer.status,
      ...((await answer.json()) as object),
    }) as Answer
  return {
    rd,
    play: async (capabilities: object, more: object = {}) =>
      read(
        await api('resolver', deviceToken, {
          ...film,
          step: true,
          failedFiles: [],
          sources: true,
          capabilities,
          ...more,
        }),
      ),
    look: async (capabilities: object, more: object = {}) =>
      read(
        await tvRequest(
          new Request(`${tvOrigin}/api/tv/conferir`, {
            method: 'POST',
            headers: { authorization: `Bearer ${deviceToken}` },
            body: JSON.stringify({ ...film, capabilities, ...more }),
          }),
          'conferir',
          engine,
          tvPairing(),
          tvOrigin,
          null,
        ),
      ),
  }
}

/** What an earlier play read of the file, before the depth was kept or since. */
const known = (letter: string, isDeep?: boolean) =>
  recordTracks(idOf(letter), {
    source: 'header',
    video: { codec: 'hevc', width: 1920, height: 800, deep: isDeep },
    audio: [
      {
        language: 'pt',
        codec: 'aac',
        channels: 2,
        role: 'main',
        default: true,
      },
    ],
  })

test.each([
  ['its listing says 10 bits', deep()],
  ['its listing says HDR', deep({ name: 'Filme Dublado 1080p x265 HDR10' })],
  ['Dolby Vision', deep({ name: 'Filme Dublado 1080p HEVC DoVi' })],
] as const)(
  'a device of 8 bits begins with a file it shows: %s',
  async (_, file) => {
    const { play } = await casa(useFixture(), [
      ['a', file],
      ['b', plain()],
    ])
    expect(await play(eightBits)).toMatchObject({ url: linkOf('b') })
  },
)

test('a device that decodes 10 bits, and an app that says nothing of them, begin as before', async () => {
  const files: [string, Listed][] = [
    ['a', deep()],
    ['b', plain()],
  ]
  const { play } = await casa(useFixture(), files)
  const before = await play(app)
  expect(before).toMatchObject({ url: linkOf('a') })
  const after = await play(tenBits)
  expect(after).toMatchObject({ url: linkOf('a') })
  // The first play read the file, which taught the server its audio codec.
  const listed = ({ sourceDetails }: Answer) =>
    sourceDetails!.map((detail) => ({ ...detail, audioCodec: undefined }))
  expect(listed(after)).toEqual(listed(before))
  known('a', true)
  expect(await play(tenBits)).toMatchObject({ url: linkOf('a') })
})

test('the file is marked, and is still tried when nothing else is left', async () => {
  const { play } = await casa(useFixture(), [
    ['a', deep()],
    ['b', plain()],
  ])
  const { sourceDetails } = await play(eightBits)
  expect(
    sourceDetails!.map(({ fileId, unshown }) => [fileId, unshown]),
  ).toEqual([
    [idOf('b'), undefined],
    [idOf('a'), true],
  ])
  expect(await play(eightBits, { failedFiles: [idOf('b')] })).toMatchObject({
    url: linkOf('a'),
  })
})

test('the tracks that were read say more than the listing', async () => {
  const { play } = await casa(useFixture(), [
    ['a', deep()],
    ['b', plain()],
  ])
  known('a', false)
  expect(await play(eightBits)).toMatchObject({ url: linkOf('a') })
  known('a', true)
  expect(await play(eightBits)).toMatchObject({ url: linkOf('b') })
})

test('a file nobody is sure of keeps its place', async () => {
  const { play } = await casa(useFixture(), [
    ['a', deep({ name: 'Filme Dublado 1080p x265' })],
    ['b', plain()],
  ])
  expect(await play(eightBits)).toMatchObject({ url: linkOf('a') })
  // Its tracks were kept before the depth was.
  known('a')
  expect(await play(eightBits)).toMatchObject({ url: linkOf('a') })
})

test('what one play reads of the file moves it in the next, which numbers the files the same', async () => {
  const { rd, play } = await casa(useFixture(), [
    ['a', deep({ name: 'Filme Dublado 1080p x265', bits: 10 })],
    ['b', plain()],
  ])
  const one = { play: `ten-bits-${made}` }
  expect(await play(eightBits, one)).toMatchObject({
    url: linkOf('a'),
    next: 1,
  })
  await vi.waitFor(() => expect(rd.reads).toHaveLength(1))
  await rd.readsOver()
  await vi.waitFor(async () =>
    expect(await play(eightBits)).toMatchObject({ url: linkOf('b') }),
  )
  expect(
    await play(eightBits, { ...one, failedFiles: [idOf('a')] }),
  ).toMatchObject({ url: linkOf('b'), next: 2 })
  expect(await play(tenBits)).toMatchObject({ url: linkOf('a') })
})

test('a file read before it is given lets one the device shows go first', async () => {
  const { play } = await casa(useFixture(), [
    ['a', { name: 'Filme Dual 1080p x265', language: 'por', bits: 10 }],
    ['b', plain()],
  ])
  const portuguese = { audio: 'pt-BR', requestedAudio: 'pt-BR' }
  expect(await play(eightBits, portuguese)).toMatchObject({ url: linkOf('b') })
  closeFileTracks()
  expect(await play(tenBits, portuguese)).toMatchObject({ url: linkOf('a') })
})

test('the codec read in the file counts, and not the one its listing leaves out', async () => {
  const { rd, play } = await casa(useFixture(), [
    ['a', { name: 'Filme Dual 1080p' }],
    ['b', plain()],
  ])
  rd.hooks.set('read', () => {
    if (rd.reads.at(-1) !== 'a') return undefined
    const setup = [1, 110, 0, 40, 0xff, 0xe0]
    return new Response(
      matroska([
        videoTrack('V_MPEG4/ISO/AVC', 1920, 800, setup),
        audioTrack({ codec: 'A_AAC', language: 'por', channels: 2 }),
      ]),
    )
  })
  // HEVC in 10 bits it reads, and H.264 it does not.
  const answer = await play(tenBits, {
    audio: 'pt-BR',
    requestedAudio: 'pt-BR',
  })
  expect(answer).toMatchObject({ url: linkOf('b') })
  expect(
    answer.sourceDetails!.find(({ fileId }) => fileId === idOf('a')),
  ).toMatchObject({ unshown: true })
})

test('read before it is given, it plays when it is the only one', async () => {
  const { play } = await casa(useFixture(), [
    ['a', { name: 'Filme 1080p', language: 'por', bits: 10 }],
    ['b', plain({ refused: true })],
  ])
  const portuguese = { audio: 'pt-BR', requestedAudio: 'pt-BR' }
  await play(eightBits, portuguese)
  expect(
    await play(eightBits, { ...portuguese, failedFiles: [idOf('b')] }),
  ).toMatchObject({ url: linkOf('a') })
})

test.each([
  ['with a picked quality', { exactQuality: 1080 }],
  ['as her last file', { preferredFile: idOf('a') }],
  ['with peers of its own', { torrents: true }],
])('the order holds %s', async (_, more) => {
  const { play } = await casa(useFixture(), [
    ['a', deep()],
    ['b', plain({ name: 'Film English 720p x264' })],
  ])
  expect(await play(eightBits, more)).toMatchObject({ fileId: idOf('b') })
})

test('a file she picks by hand opens whatever it needs', async () => {
  const { play } = await casa(useFixture(), [
    ['a', deep()],
    ['b', plain()],
  ])
  const { sourceDetails } = await play(eightBits)
  const { next } = sourceDetails!.find(({ fileId }) => fileId === idOf('a'))!
  expect(
    await play(eightBits, {
      manual: true,
      from: next - 1,
      expectedFile: idOf('a'),
    }),
  ).toMatchObject({ url: linkOf('a') })
})

test('her last file goes after the ones the device shows, with no debrid', async () => {
  const { play } = await casa(
    useFixture(),
    [
      ['a', deep()],
      ['b', plain()],
    ],
    { debrid: false },
  )
  const last = { torrents: true, preferredFile: idOf('a') }
  expect(await play(eightBits, last)).toMatchObject({ fileId: idOf('b') })
  expect(await play(tenBits, last)).toMatchObject({ fileId: idOf('a') })
  expect(
    await play(eightBits, { ...last, failedFiles: [idOf('b')] }),
  ).toMatchObject({ fileId: idOf('a') })
})

test.each([
  ['with a debrid', true],
  ['with none', false],
])(
  'a file that turns out to need a decoder the device lacks keeps the numbers, %s, on one that reads HEVC in 10 bits',
  async (_, debrid) => {
    const { play } = await casa(
      useFixture(),
      [
        ['a', { name: 'Filme Dublado 1080p x264' }],
        ['b', plain()],
      ],
      { debrid },
    )
    const one = { play: `ten-bits-kept-${made}`, torrents: !debrid }
    const numbers = ({ sourceDetails }: Answer) =>
      Object.fromEntries(sourceDetails!.map((s) => [s.fileId, s.next]))
    const first = await play(tenBits, one)
    expect(first).toMatchObject({ fileId: idOf('a') })
    recordTracks(idOf('a'), {
      source: 'header',
      video: { codec: 'h264', width: 1920, height: 800, deep: true },
      audio: [],
    })
    const second = await play(tenBits, { ...one, failedFiles: [idOf('f')] })
    expect(second).toMatchObject({ fileId: idOf('b') })
    expect(numbers(second)).toEqual(numbers(first))
  },
)

test('a torrent the device cannot show goes after the others, with no debrid', async () => {
  const { play } = await casa(
    useFixture(),
    [
      ['a', deep()],
      ['b', plain()],
    ],
    { debrid: false },
  )
  const { sourceDetails } = await play(eightBits, {
    torrents: true,
    check: true,
  })
  expect(sourceDetails!.map(({ fileId }) => fileId)).toEqual([
    idOf('b'),
    idOf('a'),
  ])
})

test('the look at a page passes over what the device cannot show, known or read there', async () => {
  const { look } = await casa(useFixture(), [
    ['a', deep({ language: 'por', bits: 10 })],
    ['b', { name: 'Filme Dublado 1080p x265', language: 'por', bits: 10 }],
    ['c', plain({ language: 'por' })],
  ])
  const portuguese = { audio: 'pt-BR', requestedAudio: 'pt-BR' }
  expect(await look(eightBits, portuguese)).toMatchObject({
    fileId: idOf('c'),
  })
  expect(await look(tenBits, portuguese)).toMatchObject({ fileId: idOf('a') })
})
