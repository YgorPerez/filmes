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
import { forgetPreparations } from '../../server/preparation'
import { debridCasa, type File, type Service } from '../../test/debrid-casa'
import { hashOf } from '../../test/real-debrid'

// The app says the height that played last when she comes back to a title, by
// "Continuar" and by "Começar do início" (#4669). Nobody picked it: it is a hint
// among the files in her language, and never a reason to play another one.

const idOf = (letter: string) =>
  playbackFile({ hash: hashOf(letter), index: 0 })
/** What the app sends in both, after English played by itself at 480p. */
const RETURNS = {
  audio: 'pt-BR',
  originalAudio: ['en'],
  waits: true,
  step: true,
  failedFiles: [] as string[],
  blocked: [] as string[],
  links: [] as string[],
  sources: true,
  maxResolution: 2160,
  pickedQuality: false,
  context: { client: 'app', device: 'phone' },
  resolution: 480,
}
const preparing = (letter: string) => ({
  status: 202,
  advance: { fileId: idOf(letter), reason: 'preparing', remaining: 0 },
})
const plays = (letter: string) => ({ status: 200, fileId: idOf(letter) })
const file =
  (words: string) =>
  (height: number, more: File = {}): File => ({
    name: `${words} ${height}p`,
    filename: `${height}p.mkv`,
    ...more,
  })
const pt = file('Filme Dublado')
const en = file('Film English')
const unread = file('Film')
const ready = { cached: true }

let made = 0
beforeEach(() => {
  made++
  forgetKeyFailures()
  forgetOutsideFailures()
  forgetPreparations()
  for (const level of ['log', 'info', 'warn', 'error'] as const)
    vi.spyOn(console, level).mockImplementation(() => {})
  onTestFinished(() => {
    vi.restoreAllMocks()
    closeCheckEntries()
    closeFileTracks()
  })
})
let play = 0
async function casa(
  fixture: Fixture,
  files: Record<string, File>,
  services: Service[] = ['torbox'],
) {
  const { box, rd, device } = await debridCasa(
    fixture,
    services,
    // Match the first file of the fake Real-Debrid pack. A height alone
    // cannot identify the episode when the service reorders the files.
    Object.entries(files).map(([letter, file]) => [
      letter,
      services.includes('real-debrid')
        ? { ...file, filename: letter + '1.mkv' }
        : file,
    ]),
    `last-height-${made}`,
  )
  return {
    box,
    /** What the account of Real-Debrid has. */
    held: () => [...rd.torrents.values()].map(({ hash }) => hash),
    /** The entry of the torrent has another episode, as Real-Debrid keeps only
     * the files chosen in it. */
    hasAnother: (letter: string) => {
      rd.torrents.get(`KEPT${letter}`)!.selected = [2]
    },
    /** What Real-Debrid was asked. */
    log: rd.log,
    hooks: rd.hooks,
    gate: rd.gate,
    /** A new play each time, as the app names each one. */
    asks: (body: object = {}) =>
      device({ ...RETURNS, play: `play-${made}-${++play}`, ...body }),
  }
}
const afterEnglish = { preferredFile: idOf('a') }

test.each([['torbox'], ['real-debrid']] as [Service][])(
  'her language plays, though English is all there is at the last height: %s',
  async (service) => {
    const { asks } = await casa(
      useFixture(),
      {
        a: en(480, { ...ready, held: true }),
        b: pt(1080, { ...ready, held: true }),
      },
      [service],
    )
    for (const body of [
      afterEnglish,
      {},
      { requestedAudio: 'pt-BR' },
      { audio: 'original', originalAudio: ['pt-BR'], ...afterEnglish },
      { acceptedAudio: ['pt-BR', 'en'], ...afterEnglish },
    ])
      expect(await asks(body)).toMatchObject(plays('b'))
  },
)

test('her language is downloaded, and waited for, though English is ready at the last height', async () => {
  const { box, asks } = await casa(useFixture(), {
    a: en(480, ready),
    b: pt(1080),
  })
  expect(await asks(afterEnglish)).toMatchObject(preparing('b'))
  box.prepares('b', 10)
  expect(await asks(afterEnglish)).toMatchObject(preparing('b'))
  box.prepares('b', 'ready')
  expect(await asks(afterEnglish)).toMatchObject(plays('b'))
  expect(box.fetched).toEqual(['b'])
})

test('once the one in her language fails at the last height, the next in it has its turn before English', async () => {
  const { asks } = await casa(useFixture(), {
    a: en(480, ready),
    b: pt(1080, ready),
    c: pt(480, ready),
  })
  expect(await asks(afterEnglish)).toMatchObject(plays('c'))
  expect(
    await asks({ ...afterEnglish, failedFiles: [idOf('c')] }),
  ).toMatchObject(plays('b'))
})

test.each([
  ['English', 'a'],
  ['the one in her language that has to be downloaded', 'c'],
])(
  'what is ready in her language plays before the last height is downloaded: the last file was %s',
  async (_, last) => {
    const files = { a: en(480, ready), b: pt(1080, ready), c: pt(480) }
    const { box, asks } = await casa(useFixture(), files)
    const body = { preferredFile: idOf(last) }
    expect(await asks(body)).toMatchObject(plays('b'))
    expect(box.fetched).toEqual([])
    const picked = { ...body, pickedFile: true }
    expect(await asks(picked)).toMatchObject(
      last === 'c' ? preparing('c') : plays('a'),
    )
  },
)

// Real-Debrid does not say what it has ready: only the account's own files are
// known to be.
const inAccount = { ...ready, held: true }

test.each([
  ['the phone', {}],
  ['an app that also plays torrents', { torrents: true, check: true }],
])(
  'what the account holds in her language plays, and nothing is added to it for the last height: %s',
  async (_, more) => {
    const { held, asks } = await casa(
      useFixture(),
      { a: en(480, inAccount), b: pt(1080, inAccount), c: pt(480, ready) },
      ['real-debrid'],
    )
    const before = held()
    expect(await asks({ ...afterEnglish, ...more })).toMatchObject(plays('b'))
    expect(held()).toEqual(before)
    expect(
      await asks({ ...more, preferredFile: idOf('c'), pickedFile: true }),
    ).toMatchObject(plays('c'))
  },
)

test.each([
  ['the account holds it there too', inAccount, inAccount],
  ['the account holds none of hers', ready, ready],
])('the last height leads on Real-Debrid when %s', async (_, other, there) => {
  const { asks } = await casa(
    useFixture(),
    { a: en(480, inAccount), b: pt(1080, other), c: pt(480, there) },
    ['real-debrid'],
  )
  expect(await asks(afterEnglish)).toMatchObject(plays('c'))
})

const EPISODE = {
  film: 'tt9050703',
  season: 1,
  episode: 1,
  episodeId: 'tt9050731',
}
const seasons = { a: en(480, inAccount), b: pt(1080, inAccount) }

test('a season whose entry has another episode does not hold hers: the last height adds nothing while the account has it at another', async () => {
  const { held, hasAnother, asks } = await casa(
    useFixture(),
    { ...seasons, c: pt(480, inAccount) },
    ['real-debrid'],
  )
  hasAnother('c')
  const before = held()
  expect(await asks({ ...EPISODE, ...afterEnglish })).toMatchObject(plays('b'))
  expect(held()).toEqual(before)
})

test('a season whose entry has another episode is no reason to leave the last height', async () => {
  const { hasAnother, asks } = await casa(
    useFixture(),
    { ...seasons, c: pt(480, ready) },
    ['real-debrid'],
  )
  hasAnother('b')
  expect(await asks({ ...EPISODE, ...afterEnglish })).toMatchObject(plays('c'))
})

test('a season whose entry has hers holds it at the last height, among others that do not', async () => {
  const { hasAnother, asks } = await casa(
    useFixture(),
    { ...seasons, c: pt(480, inAccount), d: pt(480, inAccount) },
    ['real-debrid'],
  )
  hasAnother('c')
  const answer = await asks({ ...EPISODE, ...afterEnglish })
  expect(answer).toMatchObject({ status: 200 })
  expect([idOf('c'), idOf('d')]).toContain(answer.fileId)
})

test('no entry is read when it cannot change the choice, and three at most when it can', async () => {
  const reads = (log: string[]) =>
    log.filter((path) => path.startsWith('torrents/info/KEPT')).length
  const one = await casa(useFixture(), seasons, ['real-debrid'])
  expect(await one.asks({ ...EPISODE, ...afterEnglish })).toMatchObject(
    plays('b'),
  )
  // The one that opens it.
  expect(reads(one.log)).toBe(1)
  const others = Object.fromEntries(
    ['c', 'd', 'e', 'f'].map((letter) => [letter, pt(480, inAccount)]),
  )
  const many = await casa(useFixture(), { ...seasons, ...others }, [
    'real-debrid',
  ])
  for (const letter of ['b', ...Object.keys(others)]) many.hasAnother(letter)
  await many.asks({ ...EPISODE, ...afterEnglish })
  // Three for the choice, and the one it opens.
  expect(reads(many.log)).toBeLessThanOrEqual(4)
})

test('hers held at both heights: only the entry of the last one is read', async () => {
  const { log, asks } = await casa(
    useFixture(),
    { ...seasons, c: pt(480, inAccount) },
    ['real-debrid'],
  )
  expect(await asks({ ...EPISODE, ...afterEnglish })).toMatchObject(plays('c'))
  expect(log).toContain('torrents/info/KEPTc')
  expect(log).not.toContain('torrents/info/KEPTb')
})

test('three entries with another episode at the last height: hers plays from the one that has it, and nothing is added', async () => {
  const { held, hasAnother, asks } = await casa(
    useFixture(),
    {
      ...seasons,
      c: pt(480, inAccount),
      d: pt(480, inAccount),
      e: pt(480, inAccount),
    },
    ['real-debrid'],
  )
  for (const letter of ['c', 'd', 'e']) hasAnother(letter)
  const before = held()
  expect(await asks({ ...EPISODE, ...afterEnglish })).toMatchObject(plays('b'))
  expect(held()).toEqual(before)
})

test('an entry that nobody tells of in time is taken for what the list says, and the play goes on', async () => {
  const { hooks, gate, asks } = await casa(
    useFixture(),
    { ...seasons, c: pt(480, inAccount) },
    ['real-debrid'],
  )
  const { promise } = gate()
  // Only the look before the choice hangs.
  const hung = new Set<string>()
  for (const entry of ['b', 'c'])
    hooks.set(`torrents/info/KEPT${entry}`, () => {
      if (hung.has(entry)) return
      hung.add(entry)
      return promise.then(() => {})
    })
  expect(await asks({ ...EPISODE, ...afterEnglish })).toMatchObject(plays('c'))
  expect(hung.has('c')).toBe(true)
})

/** From before the app said that nobody picked the quality: the height may be
 * her pick, and holds as it did. */
const older = { pickedQuality: undefined, maxResolution: 1080 }

// The others stay behind the last height, for when it does not play (#6242).
test.each<[string, Record<string, File>, object, string, number]>([
  [
    'her language has the height',
    { a: en(1080, ready), b: pt(1080, ready), c: pt(480, ready) },
    { preferredFile: idOf('c') },
    'c',
    2,
  ],
  [
    'her language has the height, and the last file was English',
    { a: en(480, ready), b: pt(1080, ready), c: pt(480, ready) },
    afterEnglish,
    'c',
    2,
  ],
  [
    'none in her language is ready at any height',
    { a: en(480, ready), b: pt(1080), c: pt(480) },
    afterEnglish,
    'c',
    0,
  ],
  [
    'the title has none in her language',
    { a: en(1080, ready), b: en(480, ready) },
    { preferredFile: idOf('b') },
    'b',
    1,
  ],
  [
    'she picked the file by hand',
    { a: en(480, ready), b: pt(1080, ready) },
    { ...afterEnglish, pickedFile: true },
    'a',
    0,
  ],
  [
    'she picked the voice by hand',
    { a: en(480, ready), b: pt(1080, ready), c: en(1080, ready) },
    { requestedAudio: 'en' },
    'a',
    1,
  ],
  [
    'she asked for any other language',
    { a: en(480, ready), b: pt(1080, ready) },
    { avoidAudio: 'pt-BR' },
    'a',
    1,
  ],
  [
    'her last file names no language',
    { a: unread(480, ready), b: pt(1080, ready) },
    afterEnglish,
    'a',
    1,
  ],
])(
  'the last height leads as before when %s',
  async (_, files, body, letter, remaining) => {
    const { asks } = await casa(useFixture(), files)
    const answer = await asks({ ...body, maxResolution: 1080 })
    const waited = 'advance' in answer
    expect(answer).toMatchObject(waited ? preparing(letter) : plays(letter))
    const legacy = await asks({ ...body, ...older })
    const deliveryAttempt = expect.stringMatching(/^[a-f0-9]{32}$/)
    const expected = { ...legacy, ...(!waited && { deliveryAttempt }) }
    expect(legacy).toEqual(expected)
    expect(answer).toEqual(waited ? expected : { ...expected, remaining })
  },
)

test('a height that an older app may have picked still limits the play', async () => {
  const { asks } = await casa(useFixture(), {
    a: en(480, ready),
    b: pt(1080, ready),
  })
  expect(await asks({ ...older, ...afterEnglish })).toMatchObject(plays('a'))
})

test('an Episode goes by her language too', async () => {
  const { asks } = await casa(useFixture(), {
    a: en(480, ready),
    b: pt(1080, ready),
  })
  const answer = await asks({
    ...afterEnglish,
    film: 'tt9050703',
    season: 1,
    episode: 1,
    episodeId: 'tt9050731',
  })
  expect(answer).toMatchObject(plays('b'))
})

test('a Casa without a debrid plays the torrent in her language too', async () => {
  const files = { a: en(480), b: pt(1080) }
  const { asks } = await casa(useFixture(), files, [])
  const torrents = { ...afterEnglish, torrents: true, check: true }
  expect(await asks(torrents)).toMatchObject(plays('b'))
  expect(await asks({ ...torrents, ...older })).toMatchObject(plays('a'))
})
