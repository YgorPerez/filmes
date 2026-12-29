import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import {
  closeFileTracks,
  recordTracks,
  type FileTracks,
} from '../../server/file-tracks'
import { forgetKeyFailures } from '../../server/key-rests'
import { playbackFile } from '../../server/playback-file'
import { forgetAddonAnswers } from '../../server/sources'
import { pairedDevice, saveDebrid, tvCasa } from '../../test/finder'
import {
  hashOf,
  realDebrid,
  rejected,
  type Listed,
} from '../../test/real-debrid'
import { fakeTorBox, type TorBoxFile } from '../../test/torbox'

// What a play learns of a file whose listing does not say which one of the
// torrent it is, and what it is never told of (#5229).

type Service = 'real-debrid' | 'torbox'
type File = TorBoxFile & Listed
type Answer = {
  status: number
  url?: string
  fileId?: string
  next?: number
  more?: boolean
  sourceDetails?: { fileId: string; index?: number }[]
}

const SERVICES: Service[] = ['real-debrid', 'torbox']
const film = { household: tvCasa, film: 'tt9000102', attendees: ['bruno'] }
const german = { step: true, failedFiles: [] as string[], audio: 'de' }
/** The id that the players have of a file, listed in `index` or in none. */
const idOf = (letter: string, index?: number) =>
  playbackFile({ hash: hashOf(letter), index })
const english: FileTracks = {
  source: 'header',
  video: { codec: 'h264', width: 1920, height: 800 },
  audio: [
    { language: 'en', codec: 'aac', channels: 2, role: 'main', default: true },
  ],
}

let made = 0
beforeEach(() => {
  made++
  forgetKeyFailures()
  for (const level of ['info', 'warn'] as const)
    vi.spyOn(console, level).mockImplementation(() => {})
  onTestFinished(() => {
    vi.restoreAllMocks()
    closeFileTracks()
  })
})

/** One video, listed as German, which it is not. */
const mislabelled = (more: File = {}): [string, File] => [
  'a',
  {
    name: 'Filme 1080p German',
    language: 'eng',
    filename: 'a1.mkv',
    files: { 0: 'a1.mkv', 1: 'readme.txt' },
    alone: true,
    cached: true,
    unplaced: true,
    ...more,
  },
]
/** The same in a pack: the file listed is the first of two videos. */
const inPack = (more: File = {}) =>
  mislabelled({
    files: { 0: 'a1.mkv', 1: 'a2.mkv' },
    alone: undefined,
    ...more,
  })
/** A lower picture that has the language. */
const good: [string, File] = [
  'b',
  {
    name: 'Filme 720p German',
    quality: '720p',
    language: 'ger',
    filename: 'b1.mkv',
    cached: true,
  },
]

/** Bruno's Casa with a key of `service`, and what the addons list. */
async function casa(
  fixture: Fixture,
  service: Service,
  files: [string, File][],
) {
  const { api, engine, deviceToken } = await pairedDevice(fixture)
  await saveDebrid(engine, service, `fake-${service}-unplaced-${made}`)
  const box = fakeTorBox(files)
  const toTorBox = fetch
  const rd = realDebrid(files)
  const toRealDebrid = fetch
  vi.stubGlobal('fetch', (input: string, init: RequestInit = {}) => {
    const { host } = new URL(input)
    const real = host === 'api.real-debrid.com' || host === 'cdn.example'
    return (real ? toRealDebrid : toTorBox)(input, init)
  })
  for (const [letter] of files)
    rd.torrents.set(`KEPT${letter}`, {
      hash: hashOf(letter),
      status: 'downloaded',
      selected: [1],
    })
  const play = async (body: object = {}) => {
    const answer = await api('resolver', deviceToken, {
      ...film,
      ...german,
      ...body,
    })
    return {
      status: answer.status,
      ...((await answer.json()) as object),
    } as Answer
  }
  return {
    rd,
    box,
    play,
    /** A play, and all that it reads beside its answer. */
    playToTheEnd: async () => {
      const answer = await play()
      await new Promise((resolve) => setTimeout(resolve))
      await rd.readsOver()
      await new Promise((resolve) => setTimeout(resolve))
      return answer
    },
    /** The addons list the first file otherwise from now on. */
    relist: (more: File) => {
      Object.assign(files[0]![1], more)
      forgetAddonAnswers()
    },
    /** What the debrid was asked since the last time. */
    asked: () => [...rd.log.splice(0), ...box.log.splice(0)],
  }
}

const opens = (letter: string) => ({
  status: 200,
  url: expect.stringMatching(`^https://cdn.example/${letter}`) as string,
})

test.each(SERVICES)(
  'a play teaches the next one a file listed without a place, when its torrent has one video: %s',
  async (service) => {
    const { play, playToTheEnd } = await casa(useFixture(), service, [
      mislabelled(),
      good,
    ])
    // The players know it by the id they always had.
    expect(await playToTheEnd()).toMatchObject({
      ...opens('a'),
      fileId: idOf('a', 0),
    })
    await vi.waitFor(async () => expect(await play()).toMatchObject(opens('b')))
  },
)

test.each(SERVICES)(
  'the debrid is asked no more for it than for one listed with a place: %s',
  async (service) => {
    const requests = async (fixture: Fixture, file: [string, File]) => {
      made++
      closeFileTracks()
      const it = await casa(fixture, service, [file, good])
      await it.playToTheEnd()
      return it.asked()
    }
    const [one, other] = [useFixture(), useFixture()]
    const placed = await requests(one, mislabelled({ unplaced: undefined }))
    expect(await requests(other, mislabelled())).toEqual(placed)
  },
)

test.each(SERVICES)(
  'a pack listed without a place is told nothing of the file in its first place, and teaches nothing: %s',
  async (service) => {
    recordTracks(idOf('a', 0), english)
    const { rd, playToTheEnd } = await casa(useFixture(), service, [
      inPack(),
      good,
    ])
    for (let i = 0; i < 2; i++)
      expect(await playToTheEnd()).toMatchObject(opens('a'))
    expect(rd.reads).toEqual([])
  },
)

test.each(SERVICES)(
  'what is learned through a listing with a place reaches one without, of a single video alone: %s',
  async (service) => {
    for (const [file, then] of [
      [mislabelled({ unplaced: undefined }), 'b'],
      [inPack({ unplaced: undefined }), 'a'],
    ] as const) {
      made++
      closeFileTracks()
      const { play, playToTheEnd, relist } = await casa(useFixture(), service, [
        file,
        good,
      ])
      expect(await playToTheEnd()).toMatchObject(opens('a'))
      await vi.waitFor(async () =>
        expect(await play()).toMatchObject(opens('b')),
      )
      relist({ unplaced: true })
      expect(await play()).toMatchObject(opens(then))
    }
  },
)

test.each(SERVICES)(
  'what is learned without a place reaches a listing that has one: %s',
  async (service) => {
    const { play, playToTheEnd, relist } = await casa(useFixture(), service, [
      mislabelled(),
      good,
    ])
    await playToTheEnd()
    await vi.waitFor(async () => expect(await play()).toMatchObject(opens('b')))
    relist({ unplaced: undefined })
    expect(await play()).toMatchObject(opens('b'))
  },
)

test.each(SERVICES)(
  'the place that a late addon gives tells the play what is known, and the file keeps its id and number: %s',
  async (service) => {
    recordTracks(idOf('a', 1), english)
    const { box, play } = await casa(useFixture(), service, [
      inPack({ files: { 0: 'a2.mkv', 1: 'a1.mkv' }, placedLate: 1 }),
      good,
    ])
    const { promise, resolve } = Promise.withResolvers<void>()
    box.late = promise
    const same = { play: `late-place-${service}` }
    expect(await play(same)).toMatchObject({
      ...opens('a'),
      fileId: idOf('a'),
      next: 1,
      more: true,
    })
    resolve()
    const goesOn = { ...same, failedFiles: ['e'.repeat(64)] }
    await vi.waitFor(async () =>
      expect(await play(goesOn)).toMatchObject({ ...opens('b'), next: 2 }),
    )
    // Behind, and by the id and the number that the player has.
    expect(await play({ ...same, failedFiles: [idOf('b', 0)] })).toMatchObject({
      ...opens('a'),
      fileId: idOf('a'),
      next: 1,
    })
  },
)

test('a refusal without a place holds for the same video with one, and not for another of the pack', async () => {
  const pack = inPack({
    filename: 'c1.mkv',
    files: { 0: 'c1.mkv', 1: 'c2.mkv' },
  })[1]
  const cases: [[string, File], File, string][] = [
    [mislabelled(), { unplaced: undefined }, 'b'],
    [['c', pack], { filename: 'c2.mkv' }, 'c2'],
  ]
  for (const [file, relisted, then] of cases) {
    made++
    const { rd, play, relist, asked } = await casa(
      useFixture(),
      'real-debrid',
      [file, good],
    )
    // Real-Debrid has the whole torrent, and refuses its first file.
    rd.torrents.get(`KEPT${file[0]}`)!.selected = [1, 2]
    rd.hooks.set('unrestrict/link', () => rejected(451, 35))
    await play()
    rd.hooks.clear()
    // It is remembered: the next play asks for the other file alone.
    asked()
    expect(await play()).toMatchObject(opens('b'))
    expect(asked().filter((path) => path === 'unrestrict/link')).toHaveLength(1)
    relist(relisted)
    expect(await play()).toMatchObject(opens(then))
  }
})
