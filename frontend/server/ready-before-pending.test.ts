// What is ready plays, and what is pending holds nothing (#6242). Plays drawn
// from fixed seeds go through the real resolver, one file at a time and with
// one, two and three preparations, against the rules of #6240.
import { afterAll, beforeAll, expect, test, vi } from 'vite-plus/test'
import {
  drawRace,
  MODES,
  raceClock,
  raceId,
  runRace,
  SEARCH_MS,
  type Mode,
  type Outcomes,
  type Race,
  type RaceFile,
} from '../test/play-races'

const SEEDS = 500
/** How long a file that says nothing keeps its place beside others, and when a
 * file is opened one at a time: half of the time that is left. */
const SILENCE_MS = 5000
const HALF_MS = SEARCH_MS / 2
/** What an add takes here. */
const ADD_MS = 200
/** What an account has to say of a list that just came. */
const GRACE_MS = 1500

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

type Found = RaceFile & { listed: number }
const isHigh = ({ height }: RaceFile) => height >= 1080
const isSilent = ({ outcome }: RaceFile) => outcome.startsWith('silent')

const isRefused = (outcome: RaceFile['outcome']) =>
  outcome === 'refused' || outcome === 'missing'

const filesOf = (race: Race): Found[] =>
  race.addons.flatMap(({ at, fails, files }) =>
    fails ? [] : files.map((file) => ({ ...file, listed: at ?? Infinity })),
  )

/** When an account says that it has the file; never for one that none has. */
const heldAt = ({ accounts }: Race, { heldBy, listed }: Found) =>
  Math.max(
    listed,
    Math.min(...heldBy.map((account) => accounts[account]!.at ?? Infinity)),
  )

/** Whether the file plays for her, and every listing says so. */
const isGood = (file: RaceFile) =>
  file.outcome === 'plays' && file.speaks === 'ja' && !file.assumed

/** The latest that a file which is ready at `from` may start: the others that are
 * ready too have their turn, and nothing else does. */
function startsBy(race: Race, mode: Mode, from: number, isLow: boolean) {
  const others = filesOf(race).filter(
    (file) =>
      (isLow || isHigh(file)) &&
      (file.link ? isLow : heldAt(race, file) < Infinity),
  )
  const silent = others
    .filter(isSilent)
    .reduce((sum, { heldBy }) => sum + Math.max(1, heldBy.length), 0)
  // One that its account does not give is asked for once more.
  const reading = others.reduce(
    (sum, { takes, outcome }) =>
      sum + 2 * takes + (isRefused(outcome) ? 2 * ADD_MS : 0),
    0,
  )
  const stalls =
    mode === 'serial'
      ? silent * HALF_MS
      : // A service reads two at most.
        Math.floor(silent / Math.min(mode, 2)) * SILENCE_MS
  return from + reading + stalls + (mode === 'serial' ? GRACE_MS : 0)
}

/** What a play did against the rules; empty when it kept them all. */
function broken(race: Race, mode: Mode, played: Outcomes) {
  const { at, file, error, rejected, work } = played
  const files = filesOf(race)
  const wrong: string[] = []
  const end = file ? file.id + ' at ' + String(at) : (error ?? 'a download')
  const good = files.filter(isGood)
  // (a) A high file that is ready starts, whatever is pending.
  for (const ready of good.filter(isHigh)) {
    const from = ready.link ? Infinity : heldAt(race, ready)
    const by = startsBy(race, mode, from, false)
    if (by < SEARCH_MS && !(file && isHigh(file) && at <= by))
      wrong.push(`ready ${ready.id} by ${String(by)}, not ${end}`)
  }
  // (b) and (c) A lower one is never lost: it plays once the time is over.
  for (const ready of good) {
    const from = ready.link ? ready.listed : heldAt(race, ready)
    const by = startsBy(race, mode, from, true)
    if (by < SEARCH_MS - SILENCE_MS && !file)
      wrong.push(`kept ${ready.id} from ${String(from)}, not ${end}`)
  }
  if (file && !isHigh(file) && at < SEARCH_MS) {
    const pending = good.find(
      (other) => isHigh(other) && !other.link && heldAt(race, other) <= at,
    )
    if (pending) wrong.push(`low ${end} before ${pending.id}`)
  }
  if (file && at > SEARCH_MS + GRACE_MS) wrong.push(`late ${end}`)
  // (d) A refusal is of its file alone.
  for (const one of good)
    if (rejected.includes(raceId(one))) wrong.push(`consumed ${one.id}`)
  // (e) Only the original plays.
  if (file && file.speaks !== 'ja') wrong.push(`dubbed ${end}`)
  // (f) Nothing goes on alone, and the limits hold.
  for (const { kind, file: id, to, signal } of work)
    // An add that was sent is never cancelled: nobody would have its entry.
    if (to === undefined && !signal?.aborted && kind !== 'add')
      wrong.push(`loose ${kind} ${id ?? ''}`)
  const most = (kinds: readonly string[], service?: string) => {
    const some = work.filter(
      (one) =>
        kinds.includes(one.kind) && (!service || one.service === service),
    )
    return Math.max(
      0,
      ...some.map(
        ({ from }) =>
          some.filter((one) => one.from <= from && (one.to ?? at) > from)
            .length,
      ),
    )
  }
  if (most(['add']) > 1) wrong.push('two downloads at once')
  if (mode !== 'serial') {
    if (most(['link', 'entry', 'open', 'add']) > mode) wrong.push('over width')
    for (const service of ['torbox', 'real-debrid'])
      if (most(['entry'], service) > 2) wrong.push('over ' + service)
  }
  return wrong
}

const WHAT = MODES.map(
  (mode) =>
    [
      mode === 'serial' ? 'one file at a time' : 'width ' + String(mode),
      mode,
    ] as const,
)

test.each(WHAT)(
  'what is ready plays and nothing that is pending holds it (%s)',
  async (_, mode) => {
    const wrong: string[] = []
    for (let seed = 1; seed <= SEEDS; seed++) {
      const race = drawRace(seed)
      const found = broken(race, mode, await runRace(race, mode))
      wrong.push(...found.map((what) => `seed ${String(seed)}: ${what}`))
    }
    expect(wrong).toEqual([])
  },
)

const named = (id: string, more: Partial<RaceFile>): RaceFile => ({
  id,
  height: 1080,
  speaks: 'ja',
  heldBy: more.link ? [] : [0],
  outcome: 'plays',
  takes: 0,
  ...more,
})
type Scene = Omit<Race, 'seed' | 'step' | 'accounts'> & {
  accounts?: Race['accounts']
}
const torbox = { service: 'torbox', at: 0 } as const
const silentLinks = (count: number): Scene => ({
  addons: [
    {
      at: 0,
      files: 'abcdef'
        .split('')
        .slice(0, count)
        .map((id) =>
          named(id, { height: 2160, link: true, outcome: 'silent entry' }),
        ),
    },
    { at: 300, files: [named('0', {})] },
  ],
})
const low = named('b', { height: 720 })

/** Each with the file that plays, and when with one file at a time and with one,
 * two and three preparations. */
const SCENES: Record<string, Scene & { plays: string; by: number[] }> = {
  'a refused HD leaves the 720p, with an addon that says nothing': {
    addons: [
      { at: 0, files: [named('a', { outcome: 'refused' }), low] },
      { files: [] },
    ],
    plays: 'b',
    by: [15_000, 15_000, 15_000, 15_000],
  },
  'an HD refused after 1.5 s leaves the 720p': {
    addons: [
      { at: 0, files: [named('a', { outcome: 'refused', takes: 1500 }), low] },
      { files: [] },
    ],
    plays: 'b',
    by: [15_000, 15_000, 15_000, 15_000],
  },
  'an HD that two accounts refuse leaves the 720p': {
    accounts: [torbox, torbox],
    addons: [
      {
        at: 0,
        files: [named('a', { outcome: 'refused', heldBy: [0, 1] }), low],
      },
      { files: [] },
    ],
    plays: 'b',
    by: [15_000, 15_000, 15_000, 15_000],
  },
  'a refused HD leaves the search to a late HD that the account holds': {
    addons: [
      { at: 0, files: [named('a', { outcome: 'refused' }), low] },
      { at: 4000, files: [named('c', {})] },
    ],
    plays: 'c',
    by: [4000, 4000, 4000, 4000],
  },
  'an HD gone from the account leaves the 720p and no download': {
    addons: [{ at: 0, files: [named('a', { outcome: 'missing' }), low] }],
    plays: 'b',
    by: [200, 200, 200, 200],
  },
  'an HD gone from the account leaves the 720p, with an addon that says nothing':
    {
      addons: [
        { at: 0, files: [named('a', { outcome: 'missing' }), low] },
        { files: [] },
      ],
      plays: 'b',
      by: [15_000, 15_000, 15_000, 15_000],
    },
  'a held HD takes the place of a UHD link that says nothing': {
    ...silentLinks(1),
    plays: '0',
    by: [300, 300, 300, 300],
  },
  'a held HD takes the place of three UHD links that say nothing': {
    ...silentLinks(3),
    plays: '0',
    by: [300, 300, 300, 300],
  },
  'a held HD takes the place of six UHD links that say nothing': {
    ...silentLinks(6),
    plays: '0',
    by: [300, 300, 300, 300],
  },
  'the last height holds no HD that is ready': {
    lastHeight: 2160,
    addons: [{ at: 0, files: [named('a', {})] }, { files: [] }],
    plays: 'a',
    by: [0, 0, 0, 0],
  },
  'a UHD that opens and says nothing does not hold the HD of another account': {
    accounts: [torbox, { service: 'real-debrid', at: 0 }],
    addons: [
      {
        at: 0,
        files: [
          named('a', { height: 2160, outcome: 'silent open' }),
          named('c', { heldBy: [1] }),
        ],
      },
    ],
    plays: 'c',
    // One at a time, the first has its share before the second.
    by: [7500, 5000, 0, 0],
  },
}

test.each(Object.keys(SCENES))('%s', async (name) => {
  const { plays, by, accounts = [torbox], ...scene } = SCENES[name]!
  for (const step of [false, true])
    for (const [index, mode] of MODES.entries()) {
      const race = { seed: 0, step, accounts, ...scene }
      const played = await runRace(race, mode)
      const what = { mode, step, file: played.file?.id, at: played.at }
      expect(what).toEqual({ mode, step, file: plays, at: expect.any(Number) })
      expect(played.at).toBeLessThanOrEqual(by[index]!)
      expect(broken(race, mode, played)).toEqual([])
    }
})
