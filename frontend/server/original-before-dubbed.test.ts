// A file that is known to be dubbed never plays before an original that may still
// open (#6242). Where the play asks for the original, it never plays at all. Where
// her language is only what she prefers, it plays once nothing in it is left (#2703).
import { afterAll, beforeAll, expect, test, vi } from 'vite-plus/test'
import {
  drawListed,
  drawLong,
  drawPlay,
  drawUnread,
  named,
  raceClock,
  runRace,
  SEARCH_MS,
  type Draw,
  type Race,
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

const realDebrid = { service: 'real-debrid', at: 0 } as const
const torbox = { service: 'torbox', at: 0 } as const
/** Its listing says nothing, and its tracks are in English. */
const untoldDub = named('a', { height: 480, speaks: 'en', assumed: true })
const dub = named('a', { speaks: 'en' })
const dubLink = named('a', { speaks: 'en', link: true })
const dead = named('e', { link: true, outcome: 'refused' })
const lateHd = named('d', { heldBy: [1], takes: 1000 })
/** The six that a play may try of those that name no language, and one more, which
 * is in hers (#4864). */
const untold = [
  ...Array.from('ghijkl', (id) =>
    named(id, { untold: true, heldBy: [], added: 'missing' }),
  ),
  named('m', { untold: true, heldBy: [], added: 'ready' }),
]

type Scene = Omit<Race, 'seed' | 'step' | 'accounts'>
/** What plays, and by when. */
type Ends = { plays: string | undefined; by: number }
const SCENES: [string, Scene, Ends][] = [
  [
    'an episode whose time to start is over waits for the HD that came late',
    {
      episode: 'mapped',
      addons: [
        { at: 0, files: [untoldDub] },
        { at: 4000, files: [lateHd] },
      ],
    },
    { plays: 'd', by: 5000 },
  ],
  [
    'an episode with only a dubbed file plays nothing',
    { episode: 'mapped', addons: [{ at: 0, files: [untoldDub] }] },
    { plays: undefined, by: SEARCH_MS },
  ],
  ...[dub, dubLink].map((file): [string, Scene, Ends] => [
    `a dubbed ${file.link ? 'link' : 'file'} that opened gives way to an original that comes later`,
    {
      prefers: true,
      addons: [
        { at: 0, files: [file] },
        { at: 6000, files: [lateHd] },
      ],
    },
    { plays: 'd', by: 7000 },
  ]),
  [
    'an original 480p that is ready plays before a dubbed HD',
    {
      prefers: true,
      addons: [
        { at: 0, files: [dub, named('e', { height: 480, takes: 2000 })] },
      ],
    },
    { plays: 'e', by: 3000 },
  ],
  [
    'a dubbed file plays as soon as nothing in her language is left',
    {
      prefers: true,
      addons: [
        { at: 0, files: [dub] },
        { at: 2000, files: [dead] },
      ],
    },
    { plays: 'a', by: 2000 },
  ],
  [
    'a dubbed file plays at the end when an addon never answers',
    { prefers: true, addons: [{ at: 0, files: [dub, dead] }, { files: [] }] },
    { plays: 'a', by: SEARCH_MS },
  ],
  [
    'after six files that name no language, a dubbed one plays before the seventh',
    { prefers: true, addons: [{ at: 0, files: [...untold, dub] }] },
    { plays: 'a', by: 9000 },
  ],
  [
    'after those six, a file that names her language still plays before a dubbed one',
    {
      prefers: true,
      addons: [
        { at: 0, files: [...untold, dub] },
        { at: 6000, files: [lateHd] },
      ],
    },
    { plays: 'd', by: 7000 },
  ],
  [
    'a dubbed file that she picked plays before an original',
    {
      prefers: true,
      picked: 'a',
      addons: [
        { at: 0, files: [dub] },
        { at: 6000, files: [lateHd] },
      ],
    },
    { plays: 'a', by: 6000 },
  ],
]
test.each(SCENES)('%s', async (_, scene, { plays, by }) => {
  for (const step of [false, true]) {
    const accounts = [realDebrid, torbox]
    const { file, at } = await runRace(
      { seed: 0, step, accounts, ...scene },
      'serial',
    )
    expect({ step, file: file?.id }).toEqual({ step, file: plays })
    expect(at).toBeLessThanOrEqual(by)
  }
})

const both: Draw = { services: ['real-debrid', 'torbox'] }
const DRAWN: [string, Race, string][] = [
  ['429', drawPlay(429, { ...both, episodes: true }), 'd'],
  ['9', { ...drawPlay(9, both), prefers: true }, 'c'],
  ['21', { ...drawPlay(21, { services: ['torbox'] }), prefers: true }, 'd'],
  [
    '86',
    { ...drawPlay(86, { services: ['torbox'], isSlow: true }), prefers: true },
    'd',
  ],
  // Its player asks for one file at a time, and the dubbed one is kept meanwhile.
  ['298', { ...drawLong(298, both), prefers: true }, 'd'],
]
// A 1080p that names no language opens before a 4K original, and is dubbed.
const guessed: Draw = {
  untold: true,
  watched: true,
  links: true,
  slowAccounts: true,
  prefers: true,
  episodes: true,
}
DRAWN.push(
  ['87 of a list', drawListed(87, { services: ['torbox'], ...guessed }), '0'],
  [
    '280 of a list',
    drawListed(280, { services: ['torbox', 'real-debrid'], ...guessed }),
    '4',
  ],
)
test.each(DRAWN)('the original of draw %s plays', async (_, race, plays) => {
  expect((await runRace(race, 'serial')).file?.id).toBe(plays)
})

// A file of an earlier list that is read only after the next one came is still dubbed.
const quiet: Draw = { untold: true, watched: true }
const all: Draw = { ...quiet, episodes: true }
const film: Draw = { ...quiet, links: true, slowAccounts: true }
const one: Draw = { services: ['real-debrid'] }
const ONLY_ORIGINAL: [string, Race][] = [
  ['304', drawLong(304, { ...one, ...all })],
  ['775', drawLong(775, { ...one, ...all })],
  ['49', drawListed(49, { ...both, ...film })],
  ['775 of a list', drawListed(775, { ...both, ...film })],
  ['878 of a list', drawListed(878, { ...one, ...film, episodes: true })],
]
test.each(ONLY_ORIGINAL)(
  'where only the original will do, draw %s plays no other',
  async (_, race) => {
    const { file } = await runRace(race, 'serial')
    expect(file?.speaks ?? 'ja').toBe('ja')
  },
)

// The reserve reads a file whose tracks name no language, and the play comes to it
// later: it has no end if the play leaves it in its list and refuses it each time.
test.each([
  ['the original alone', {}],
  ['the original first', { prefers: true }],
] as const)(
  'a file that the reserve could not tell never holds the play (%s)',
  async (_, more) => {
    for (let seed = 1; seed <= 600; seed++) {
      const { longest, file } = await runRace(drawUnread(seed, more), 'serial')
      const told = `seed ${String(seed)}`
      // Each request of a stepped player has the time of a search.
      expect(longest, `${told}`).toBeLessThanOrEqual(SEARCH_MS)
      const speaks = 'prefers' in more ? undefined : file?.speaks
      expect({ told, speaks }).not.toEqual({ told, speaks: 'en' })
    }
  },
)

const original = named('b', { height: 720, takes: 100, opens: 200 })
/** In another language, by its listing, and it never opens. */
const silentDub = named('a', { speaks: 'en', outcome: 'silent open' })
const download = named('c', { heldBy: [] })
const readDub = named('d', { speaks: 'en', untold: true, takes: 100 })
const NOT_HELD: [string, Race['addons'], number][] = [
  [
    'while an addon is waited for',
    [
      { at: 300, files: [silentDub, original] },
      { at: 4000, files: [] },
    ],
    // What is below an HD waits for the addon, as it does with no dubbed file.
    4300,
  ],
  [
    'of 4K, while an addon is waited for',
    [
      { at: 300, files: [{ ...silentDub, height: 2160 }, original] },
      { at: 4000, files: [] },
    ],
    4300,
  ],
  [
    'beside one that was read and an HD to download',
    [
      { at: 0, files: [readDub, silentDub, download, original] },
      { at: 300, files: [] },
    ],
    900,
  ],
  [
    'beside one that is read while it opens',
    [
      { at: 300, files: [readDub, silentDub, original] },
      { at: 4000, files: [] },
    ],
    4300,
  ],
]
test.each(NOT_HELD)(
  'a dubbed HD that never opens does not hold an original 720p (%s)',
  async (_, addons, by) => {
    for (const { service } of [realDebrid, torbox])
      for (const step of [false, true])
        for (const episode of [undefined, 'plain'] as const) {
          const race = {
            seed: 0,
            step,
            prefers: true,
            episode,
            addons,
          } as const
          const { file, at } = await runRace(
            { ...race, accounts: [{ service, at: 0 }] },
            'serial',
          )
          const told = { service, step, episode }
          expect({ ...told, file: file?.id }).toEqual({ ...told, file: 'b' })
          // Real-Debrid is asked first whether it has the HD to download.
          const asks = addons[0]!.files.includes(download)
          const extra = service === 'real-debrid' && asks ? 2200 : 0
          expect(at, `in ${JSON.stringify(told)}`).toBeLessThanOrEqual(
            by + extra,
          )
        }
  },
)

// The reserve begins early only for what it may play: here it would take the place of
// the original, or wait for a silent file again, and a play that nobody waited for when
// it opened would be heard late.
const watched = { untold: true, watched: true } as const
const links = {
  ...watched,
  links: true,
  slowAccounts: true,
  prefers: true,
} as const
const twoServices = ['torbox', 'real-debrid'] as const
const IN_TIME: [string, Race, string, number][] = [
  [
    '805 of a list: the link of the original keeps its turn',
    drawListed(805, { ...links, services: twoServices, episodes: true }),
    '9',
    3600,
  ],
  [
    '319 of a list: one that nobody could tell is no better than hers',
    drawListed(319, { ...links, services: ['torbox'] }),
    '5',
    2100,
  ],
  [
    '507: what was silent before the step is not waited for again',
    drawPlay(507, {
      ...watched,
      prefers: true,
      services: twoServices,
      usenet: true,
    }),
    'a',
    9000,
  ],
  [
    '168: one that opened at once is heard at once',
    drawLong(168, {
      ...watched,
      services: ['real-debrid', 'torbox'],
      episodes: true,
    }),
    'c',
    2800,
  ],
]
test.each(IN_TIME)('plays in time (%s)', async (_, race, id, by) => {
  const { file, at } = await runRace(race, 'serial')
  expect(file?.id).toBe(id)
  expect(at).toBeLessThanOrEqual(by)
})

test('an HD whose language nobody knows still holds an original 720p', async () => {
  const unknown = { ...silentDub, untold: true as const }
  const { file, at } = await runRace(
    {
      seed: 0,
      step: true,
      prefers: true,
      accounts: [torbox],
      addons: [
        { at: 0, files: [unknown] },
        { at: 4000, files: [original] },
      ],
    },
    'serial',
  )
  expect(file?.id).toBe('b')
  expect(at).toBeGreaterThan(9000)
})

// The search for a language ends at 9 s (#4864), and the HD had only its turn after
// the 4K: it is given up as it opens (#6323).
test('a film with an HD that takes 7 s beside a silent 4K ends with no source', async () => {
  for (const step of [false, true]) {
    const { file, error, at } = await runRace(
      {
        seed: 0,
        step,
        accounts: [torbox],
        addons: [
          {
            at: 200,
            files: [
              named('a', { height: 2160, outcome: 'silent open' }),
              named('b', { opens: 7000 }),
            ],
          },
        ],
      },
      'serial',
    )
    expect({ file, error }).toEqual({ file: undefined, error: 'no_source' })
    expect(at).toBeLessThanOrEqual(9200)
  }
})
