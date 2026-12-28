import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { closeCheckEntries } from '../../server/check-entries'
import { closeFileTracks } from '../../server/file-tracks'
import { forgetKeyFailures } from '../../server/key-rests'
import { forgetOutsideFailures } from '../../server/outside-failure'
import { playbackFile } from '../../server/playback-file'
import { debridCasa, type File, type Service } from '../../test/debrid-casa'
import { hashOf } from '../../test/real-debrid'
import { refusedBy } from '../../test/torbox'

// A file that the debrid has to download, in the language she asks for (#4669):
// it comes after what is ready in that language, and before any other one.

const idOf = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })
const urlOf = (letter: string) => `https://cdn.example/${letter}/film/0`
/** What the app and the page of a computer ask, and what a TV's page and Cast
 * do, which have no steps. */
const STEPPED = { audio: 'pt-BR', step: true, failedFiles: [] as string[] }
const PLAIN = { audio: 'pt-BR', failedFiles: [] as string[] }
const without = (...letters: string[]) => ({
  ...STEPPED,
  failedFiles: letters.map(idOf),
})
const preparing = (letter: string) => ({
  status: 202,
  advance: { fileId: idOf(letter), reason: 'preparing', remaining: 0 },
})
const PREPARING = { status: 409, error: 'preparing' }
const plays = (letter: string) => ({ status: 200, url: urlOf(letter) })

const file =
  (words: string) =>
  (height: number, more: File = {}): File => ({
    name: `${words} ${height}p`,
    filename: `${height}p.mkv`,
    ...more,
  })
const pt = file('Filme Dublado')
const en = file('Film English')
const ready = { cached: true }

let made = 0
beforeEach(() => {
  made++
  const logged: string[] = []
  forgetKeyFailures()
  forgetOutsideFailures()
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 10, 20, 12) })
  for (const level of ['log', 'info', 'warn', 'error'] as const)
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => {
      logged.push(line.map(String).join(' '))
    })
  onTestFinished(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    closeCheckEntries()
    closeFileTracks()
    if (logged.some((line) => /fake-|SECRET|Film/.test(line)))
      throw new Error('a key, a title or a message in the log')
  })
})
const casa = (
  fixture: Fixture,
  files: Record<string, File>,
  services: Service[] = ['torbox'],
) => debridCasa(fixture, services, Object.entries(files), `preparing-${made}`)

test.each([
  ['the only key', ['torbox']],
  ['the first of two', ['torbox', 'real-debrid']],
] as [string, Service[]][])(
  'the file in her language is waited for while English is ready, and plays once it is there: TorBox is %s',
  async (_, services) => {
    const { box, device } = await casa(
      useFixture(),
      { a: en(1080, ready), b: pt(1080) },
      services,
    )
    expect(await device(STEPPED)).toMatchObject(preparing('b'))
    for (const step of ['queued', 10, 60] as const) {
      box.prepares('b', step)
      expect(await device(STEPPED)).toMatchObject(preparing('b'))
      expect(await device(PLAIN)).toMatchObject(PREPARING)
    }
    box.prepares('b', 'ready')
    expect(await device(STEPPED)).toMatchObject(plays('b'))
    expect(await device(PLAIN)).toMatchObject(plays('b'))
    expect(box.fetched).toEqual(['b'])
  },
)

test('what is ready in her language, though smaller, plays before anything is downloaded', async () => {
  const { box, device } = await casa(useFixture(), {
    a: en(1080, ready),
    b: pt(2160),
    c: pt(480, ready),
  })
  expect(await device(STEPPED)).toMatchObject(plays('c'))
  expect(await device(PLAIN)).toMatchObject(plays('c'))
  expect(box.fetched).toEqual([])
  // It broke in the player.
  expect(await device(without('c'))).toMatchObject(preparing('b'))
  expect(box.fetched).toEqual(['b'])
})

const EVERY = {
  a: en(2160),
  b: en(720, ready),
  c: pt(2160),
  d: pt(720),
  e: pt(480, ready),
  f: en(1080, ready),
  1: pt(1080),
  2: pt(480),
}
test.each([
  ['Automática', {}, 'ec1d2fba'],
  [
    '720p picked now',
    { exactQuality: 720, anyAudio: true, marksAudio: true },
    'ed21cbfa',
  ],
  // The heights above one kept from another play go down from the highest.
  ['720p kept from another play', { exactQuality: 720 }, 'ed2c1bfa'],
])(
  'with %s, each language has what is ready and then what has to be downloaded',
  async (_, asked, order) => {
    const { device } = await casa(useFixture(), EVERY)
    const { sourceDetails = [] } = await device({
      ...STEPPED,
      ...asked,
      sources: true,
      check: true,
    })
    expect(sourceDetails.map(({ fileId }) => fileId)).toEqual(
      order.split('').map(idOf),
    )
    // The players leave these out of what they prepare side by side.
    expect(
      sourceDetails.filter((one) => one.toFetch).map(({ fileId }) => fileId),
    ).toEqual(
      order
        .split('')
        .filter((one) => 'acd12'.includes(one))
        .map(idOf),
    )
  },
)

test.each([
  ['refuses to add it', 'DOWNLOAD_TOO_LARGE'],
  ['gives it up', undefined],
])(
  'when TorBox %s, the next in her language has its turn, and then English',
  async (_, code) => {
    const { box, device } = await casa(useFixture(), {
      a: en(1080, ready),
      b: pt(1080),
      c: pt(720),
    })
    if (code) box.hooks.set('torrents/createtorrent', refusedBy(400, code))
    else for (const one of ['b', 'c']) box.prepares(one, 'refused')
    const refused = (letter: string) => ({
      advance: { fileId: idOf(letter), reason: 'no_source' },
    })
    expect(await device(STEPPED)).toMatchObject(refused('b'))
    expect(await device(without('b'))).toMatchObject(refused('c'))
    box.hooks.clear()
    expect(await device(without('b', 'c'))).toMatchObject(plays('a'))
  },
)

test('who has no steps gets past two refused downloads in one request', async () => {
  const { box, device } = await casa(useFixture(), {
    a: en(1080, ready),
    b: pt(1080),
    c: pt(720),
  })
  for (const one of ['b', 'c']) box.prepares(one, 'refused')
  expect(await device(PLAIN)).toMatchObject(plays('a'))
})

test('with "Só estes", her first language is waited for though the second is ready', async () => {
  const { box, device } = await casa(useFixture(), {
    a: en(1080, ready),
    b: pt(1080),
  })
  const acceptedAudio = ['pt-BR', 'en']
  expect(await device({ ...STEPPED, acceptedAudio })).toMatchObject(
    preparing('b'),
  )
  expect(await device({ ...PLAIN, acceptedAudio })).toMatchObject(PREPARING)
  expect(box.fetched).toEqual(['b'])
  box.prepares('b', 'refused')
  expect(await device({ ...PLAIN, acceptedAudio })).toMatchObject(plays('a'))
})

test('the ceiling holds, and the language she asks for now is the one that counts', async () => {
  const { box, device } = await casa(useFixture(), {
    a: en(1080, ready),
    b: pt(2160),
  })
  for (const asked of [
    { maxResolution: 1080 },
    { requestedAudio: 'en' },
    // "Assistir em outro idioma" ends the wait.
    { avoidAudio: 'pt-BR' },
    // The row "só em inglês" of the quality list.
    { audio: 'en', exactQuality: 1080, anyAudio: true, marksAudio: true },
  ])
    expect(await device({ ...STEPPED, ...asked })).toMatchObject(plays('a'))
  expect(box.fetched).toEqual([])
})

test('a voice she picked has no other language after it', async () => {
  const { box, device } = await casa(useFixture(), {
    a: en(1080, ready),
    b: pt(1080),
  })
  box.prepares('b', 'refused')
  const voice = { ...PLAIN, requestedAudio: 'pt-BR' }
  expect(await device(voice)).toMatchObject({ status: 404 })
})

test('the last file she saw, in English, does not end the wait unless she picked it', async () => {
  const { device } = await casa(useFixture(), {
    a: en(1080, ready),
    b: pt(1080),
  })
  const last = { ...STEPPED, preferredFile: idOf('a') }
  expect(await device(last)).toMatchObject(preparing('b'))
  expect(await device({ ...last, pickedFile: true })).toMatchObject(plays('a'))
})

test('a Download, which says no language, takes what is ready as before', async () => {
  const { box, device } = await casa(useFixture(), {
    a: en(1080, ready),
    b: pt(1080),
  })
  expect(await device({})).toMatchObject(plays('a'))
  expect(box.fetched).toEqual([])
})
