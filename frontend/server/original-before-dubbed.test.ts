// A file that is known to be dubbed never plays before an original that may still
// open (#6242). Where the play asks for the original, it never plays at all. Where
// her language is only what she prefers, it plays once nothing in it is left (#2703).
import { afterAll, beforeAll, expect, test, vi } from 'vite-plus/test'
import {
  drawListed,
  drawLong,
  drawPlay,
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
