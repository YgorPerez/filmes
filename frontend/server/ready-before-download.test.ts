// What is ready plays in the place of a download, and nothing is downloaded that
// nobody asked for (#6242). Real-Debrid takes any file, and only its entry says
// whether it is ready; TorBox says what it has cached, and downloads the rest.
import { afterAll, beforeAll, expect, test, vi } from 'vite-plus/test'
import {
  drawLong,
  drawPlay,
  filesOf,
  isGood,
  MODES,
  named,
  raceClock,
  runRace,
  SEARCH_MS,
  type Draw,
  type Race,
  type RaceFile,
} from '../test/play-races'

let restore = () => {}
beforeAll(() => {
  for (const level of ['info', 'warn', 'error'] as const)
    vi.spyOn(console, level).mockReturnValue(undefined)
  restore = raceClock()
})
afterAll(() => {
  restore()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const torbox = { service: 'torbox', at: 0 } as const
const realDebrid = { service: 'real-debrid', at: 0 } as const
const uhd = named('a', { height: 2160, heldBy: [] })
/** One of an account that tells no cache: only its entry says that it is ready. */
const untold = named('b', { heldBy: [], added: 'ready' })
const cached = named('b', { height: 720 })
type Waited = Omit<Race, 'seed' | 'step' | 'accounts'> & {
  accounts?: Race['accounts']
  plays: string
  /** When, one at a time and with one, two and three preparations. */
  by: number[]
  /** What a service is left to download. */
  leaves: string[]
}
const WAITED: [string, Waited][] = []

/** Real-Debrid downloads the UHD, and has the other ready: it plays, whenever the
 * second addon answers, if it does (#4669). */
for (const at of [600, 900, 1600, 2500, 7000, undefined]) {
  const pending = { at, files: [] }
  const scene = (files: RaceFile[], by: number[], more?: Partial<Waited>) => ({
    accounts: [realDebrid],
    addons: [{ at: 600, files }, pending],
    plays: 'b',
    by,
    leaves: ['a'],
    ...more,
  })
  const when = at === undefined ? 'never answers' : `answers at ${String(at)}`
  const late = Math.max(at ?? SEARCH_MS, 3000)
  const four = (ms: number) => [ms, ms, ms, ms]
  WAITED.push(
    [
      `a ready HD plays in the place of a download, and an addon ${when}`,
      scene([uhd, untold], four(3000)),
    ],
    [
      `a ready 720p plays in the place of a download, and an addon ${when}`,
      scene([uhd, { ...untold, height: 720 }], four(late)),
    ],
    [
      `a ready HD plays after two to download, and an addon ${when}`,
      scene([uhd, named('c', { heldBy: [] }), untold], four(3700)),
    ],
    [
      `a ready HD of an episode plays in the place of a download, and an addon ${when}`,
      scene([uhd, untold], four(3000), { episode: 'plain' }),
    ],
  )
}
WAITED.push([
  'a ready HD plays in the place of a download, with no other addon',
  {
    accounts: [realDebrid],
    addons: [{ at: 600, files: [uhd, untold] }],
    plays: 'b',
    by: [3000, 3000, 3000, 3000],
    leaves: ['a'],
  },
])

/** TorBox has the other cached, and is asked to download nothing (#3454). */
for (const at of [4000, 6000, 9000, undefined]) {
  const when = at === undefined ? 'never answers' : `answers at ${String(at)}`
  const late = at ?? SEARCH_MS
  for (const [what, more, file] of [
    ['', {}, cached],
    [' NZB', {}, { ...cached, usenet: true as const }],
    [
      ' file of a Finder key',
      { accounts: [{ ...torbox, shared: true as const }] },
      cached,
    ],
    [' episode', { episode: 'plain' as const }, cached],
  ] as const)
    WAITED.push([
      `a cached 720p${what} plays and nothing is downloaded, and an addon ${when}`,
      {
        addons: [
          { at: 600, files: [uhd, file] },
          { at, files: [] },
        ],
        plays: 'b',
        by: [late, late, late, late],
        leaves: [],
        ...more,
      },
    ])
  if (at !== undefined)
    WAITED.push([
      `a cached HD of an addon that answers at ${String(at)} plays, and nothing is downloaded`,
      {
        // Where only the original will do, one that comes after the time to read a
        // language is opened no more (#4864).
        accepts: true,
        addons: [
          { at: 600, files: [uhd] },
          { at, files: [named('b', {})] },
        ],
        plays: 'b',
        by: [at, at, at, at],
        leaves: [],
      },
    ])
}
// It opens for longer than a lower file has before the next one begins.
WAITED.push([
  'a cached 720p that takes 7 s to open plays, and nothing is downloaded',
  {
    addons: [{ at: 0, files: [named('b', { height: 720, opens: 7000 }), uhd] }],
    plays: 'b',
    by: [7000, 7000, 7000, 7000],
    leaves: [],
  },
])

/** The first file turns out to be dubbed, and the list is arranged again: the next one
 * is not downloaded for it while a cached 720p is left. */
const dubbed = named('9', { height: 2160, speaks: 'en', assumed: true })
for (const episode of [undefined, 'plain'] as const)
  for (const [at, files, plays, by] of [
    [3000, [], 'b', 3000],
    [6000, [], 'b', 6000],
    [undefined, [], 'b', SEARCH_MS],
    [3000, [named('d', {})], 'd', 3000],
  ] as const)
    WAITED.push([
      `nothing is downloaded after a dubbed file (${episode ?? 'film'}), and an addon answers at ${String(at)} with ${String(files.length)}`,
      {
        ...(episode && { episode }),
        addons: [
          { at: 800, files: [dubbed, named('c', { heldBy: [] }), cached] },
          { at, files },
        ],
        plays,
        by: [by, by, by, by],
        leaves: [],
      },
    ])
/** The ready HD comes last of a long list: what a play looks at goes to no 720p
 * before it. */
const long = [
  uhd,
  ...['b', 'c'].map((id) => named(id, { heldBy: [] })),
  ...['d', 'e'].map((id) => named(id, { height: 720, heldBy: [] })),
  named('f', { heldBy: [], added: 'ready' }),
]
for (const at of [3000, 8000, undefined])
  for (const episode of [undefined, 'plain', 'mapped'] as const)
    WAITED.push([
      `a ready HD after two HDs and two 720p to download plays (${episode ?? 'film'}), and an addon answers at ${String(at)}`,
      {
        ...(episode && { episode }),
        accounts: [realDebrid],
        addons: [
          { at: 500, files: long },
          { at, files: [] },
        ],
        plays: 'f',
        by: [4300, 4300, 4300, 4300],
        leaves: ['a'],
      },
    ])
/** TorBox says nothing of its cache in time, and is asked for each file. */
for (const at of [2000, undefined])
  for (const episode of ['plain', 'mapped'] as const)
    WAITED.push([
      `a cached HD of a ${episode} episode plays when the cache check takes ${String(at)}`,
      {
        episode,
        accounts: [{ ...torbox, at }],
        addons: [{ at: 300, files: [uhd, named('b', {})] }],
        plays: 'b',
        by: [3300, 3300, 3300, 3300],
        leaves: [],
      },
    ])

test.each(WAITED)('%s', async (_, waited) => {
  const { plays, by, leaves, accounts = [torbox], ...scene } = waited
  for (const step of [false, true])
    for (const [index, mode] of MODES.entries()) {
      const race = { seed: 0, step, accounts, ...scene }
      const { file, at, downloads } = await runRace(race, mode)
      const what = { mode, step, file: file?.id, downloads }
      expect(what).toEqual({ mode, step, file: plays, downloads: leaves })
      expect(at).toBeLessThanOrEqual(by[index]!)
    }
})

/** A cached 720p opened already when the time to read a language ends, and an addon
 * brings HDs then: none of them is downloaded beside it. */
test.each([8700, 9000, 9300, 9600])(
  'nothing is downloaded beside an episode that opened, and an addon answers at %i',
  async (at) => {
    const late = [
      named('c', { heldBy: [] }),
      named('d', { height: 720, heldBy: [] }),
      named('e', {}),
    ]
    for (const step of [false, true]) {
      const { file, downloads } = await runRace(
        {
          seed: 0,
          step,
          episode: 'plain',
          accounts: [{ ...torbox, at: 300 }],
          addons: [
            { at: 800, files: [cached] },
            { at, files: late },
          ],
        },
        'serial',
      )
      const plays = file !== undefined
      expect({ step, plays, downloads }).toEqual({
        step,
        plays: true,
        downloads: [],
      })
    }
  },
)

/** From here on a download begins even so: a file that says nothing may never
 * open, and the play would end with neither. */
const LAST_CALL_MS = 13_000
/** TorBox plays that once had another file downloaded beside the one that played. */
const DOWNLOADED: [string, Draw, number[]][] = [
  [
    'which answers at once',
    { services: ['torbox'] },
    [156, 318, 388, 439, 506, 536, 540],
  ],
  [
    'which takes long',
    { services: ['torbox'], isSlow: true },
    [11, 23, 48, 122, 183, 193, 195, 196, 204, 206, 291, 323, 337, 338, 366],
  ],
]
test.each(DOWNLOADED)(
  'a play that has a file downloads no other (%s)',
  async (_, more, seeds) => {
    const unasked: string[] = []
    for (const seed of seeds)
      for (const mode of MODES) {
        const played = await runRace(drawPlay(seed, more), mode)
        const { file, work } = played
        const isUnasked = work.some(
          ({ kind, file: id, from }) =>
            kind === 'add' && id !== file?.id && from < LAST_CALL_MS,
        )
        if (file && isUnasked)
          unasked.push(`${String(mode)}, seed ${String(seed)}`)
      }
    expect(unasked).toEqual([])
  },
)
/** A long play whose second addon answers from the end of the search for a language on,
 * or never; with the seeds that once had another file downloaded. */
const LATE: [string, Draw, number[]][] = [
  ['TorBox', { services: ['torbox'] }, [185, 216, 409, 453, 518, 546, 675]],
  [
    'TorBox before Real-Debrid',
    { services: ['torbox', 'real-debrid'], usenet: true },
    [83, 137, 212, 362, 445, 675, 739],
  ],
]
test.each(LATE)(
  'an episode that plays has no other file downloaded, however late an addon is (%s)',
  async (_, more, seeds) => {
    const unasked: string[] = []
    for (const seed of [...Array(80).keys(), ...seeds]) {
      const race = drawLong(seed, { ...more, episodes: true, late: true })
      const { file, work } = await runRace(race, 'serial')
      const isUnasked = work.some(
        ({ kind, service, file: id, from }) =>
          kind === 'add' &&
          service === 'torbox' &&
          id !== file?.id &&
          from < LAST_CALL_MS,
      )
      if (file && isUnasked) unasked.push(`seed ${String(seed)}`)
    }
    expect(unasked).toEqual([])
  },
)

/** No addon is late and the files fit in what a play looks at: nothing keeps one
 * that Real-Debrid has ready from playing (#4669). */
function hasUntold(race: Race) {
  const files = filesOf(race)
  return (
    !race.picked &&
    race.addons.every(({ at }) => at === 0) &&
    files.filter(({ link }) => !link).length <= 5 &&
    files.some((one) => isGood(one) && !one.link && one.added === 'ready')
  )
}
test.each([0.4, 0.7])(
  'a ready file of an account that tells no cache plays (%s)',
  async (ready) => {
    const lost: string[] = []
    for (let seed = 1; seed <= 600; seed++) {
      const race = drawPlay(seed, { services: ['real-debrid'], ready })
      if (!hasUntold(race)) continue
      for (const mode of MODES) {
        const { file } = await runRace(race, mode)
        if (!file) lost.push(`${String(mode)}, seed ${String(seed)}`)
      }
    }
    expect(lost).toEqual([])
  },
)

/** As many HDs as a play looks at, or fewer, one of them ready: the others, and when
 * the addons answer, keep it from nothing. */
function hasHighToLook(race: Race) {
  const high = filesOf(race).filter(({ height }) => height >= 1080)
  return (
    high.length <= 5 &&
    race.addons.some(
      // One that answers later leaves no time to read a language and answer.
      ({ at, files }) =>
        at !== undefined &&
        at <= 5000 &&
        files.some(
          (one) => one.height >= 1080 && isGood(one) && one.added === 'ready',
        ),
    )
  )
}
test.each([
  ['a film', {}],
  ['an episode', { episodes: true as const }],
])(
  'a ready HD of a long list plays, whenever the addons answer (%s)',
  async (_, more) => {
    const lost: string[] = []
    for (let seed = 1; seed <= 500; seed++) {
      const race = drawLong(seed, { services: ['real-debrid'], ...more })
      if (!hasHighToLook(race)) continue
      // Of a film, what the listing says will do where she accepts more languages.
      const { file } = await runRace(
        race.episode ? race : { ...race, accepts: true },
        'serial',
      )
      if (!file) lost.push(`seed ${String(seed)}`)
    }
    expect(lost).toEqual([])
  },
)

/** Plays of long lists that a slow cache check once ended with an error: some have a
 * file cached, and the others one to download. */
const TOLD_LATE: [string, Draw, number[]][] = [
  ['has one cached', { services: ['torbox'], episodes: true }, [466]],
  [
    'downloads one',
    { services: ['torbox'], episodes: true },
    [60, 66, 195, 211, 212, 294, 343, 349, 367, 402, 443],
  ],
  // None of those was read: they take nothing from the six whose language is.
  [
    'has one cached after six that are not',
    { services: ['torbox'], episodes: true },
    [167, 575, 688, 962, 1221, 1228],
  ],
  [
    'has one cached after six that are not, of a Finder key',
    { shared: true, episodes: true },
    [52, 254, 592, 992, 1047, 1165, 1195],
  ],
]
test.each(TOLD_LATE)(
  'an episode whose cache check is slow %s',
  async (_, more, seeds) => {
    const ends: (string | undefined)[] = []
    for (const seed of seeds)
      ends.push((await runRace(drawLong(seed, more), 'serial')).error)
    expect(ends).toEqual(seeds.map(() => undefined))
  },
)
