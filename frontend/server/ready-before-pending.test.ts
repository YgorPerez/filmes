// What is ready plays, and what is pending holds nothing (#6242). Plays drawn
// from fixed seeds go through the real resolver, one file at a time and with
// one, two and three preparations, against the rules of #6240.
import { afterAll, beforeAll, expect, test, vi } from 'vite-plus/test'
import {
  ADD_MS,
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
/** How long a file that says nothing keeps its place beside others. */
const SILENCE_MS = 5000
/** One at a time: what an account has to say before a file is added, and until
 * when one that says nothing holds the lists. */
const ADDS_MS = 5000
const RELEASE_MS = 10_000
/** What an account that asks for fewer requests is waited for. */
const RATE_MS = 7000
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
  const files = filesOf(race)
  const isSerial = mode === 'serial'
  const isMute = isSerial && race.accounts.some(({ at }) => at === undefined)
  // With one preparation, a low one may have it before the high one comes. With an
  // account that says nothing, the links go first.
  const isAny = isLow || mode === 1 || isMute
  const others = files.filter(
    (file) =>
      (isAny || isHigh(file)) &&
      (file.link ? isAny : heldAt(race, file) < Infinity),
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
  // A service reads two at most.
  const stalls =
    Math.floor(silent / (isSerial ? 1 : Math.min(mode, 2))) * SILENCE_MS
  if (!isSerial) return from + reading + stalls
  const adds = files.filter((file) => !file.link && file.added !== 'downloads')
  const waits =
    adds.length * ADD_MS +
    (adds.some(({ added }) => added === 'limited') ? RATE_MS : 0)
  const since = isMute ? RELEASE_MS : adds.length ? ADDS_MS : 0
  return Math.max(from, since) + waits + reading + stalls + GRACE_MS
}

/** What a play did against the rules; empty when it kept them all. */
function broken(race: Race, mode: Mode, played: Outcomes) {
  const { at, file, error, rejected, work, longest } = played
  const files = filesOf(race)
  const wrong: string[] = []
  const end = file ? file.id + ' at ' + String(at) : (error ?? 'a download')
  // What she picked goes first, and nothing takes its place.
  const good = race.picked ? [] : files.filter(isGood)
  const added = new Set(
    work.filter(({ kind }) => kind === 'add').map(({ file: id }) => id),
  )
  // An account refused to add it before it said that it has it.
  const known = good.filter(({ id }) => !added.has(id))
  // (a) A high file that is ready starts, whatever is pending.
  for (const ready of known.filter(isHigh)) {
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
    const pending = known.find(
      (other) => isHigh(other) && !other.link && heldAt(race, other) <= at,
    )
    if (pending) wrong.push(`low ${end} before ${pending.id}`)
  }
  // No request outlives the time of a search.
  if (longest > SEARCH_MS + ADD_MS) wrong.push(`late by ${String(longest)}`)
  // (d) A refusal is of its file alone. One that no account has may be refused as
  // it is added.
  for (const one of good)
    if (
      (one.link || heldAt(race, one) < Infinity) &&
      rejected.includes(raceId(one))
    )
      wrong.push(`consumed ${one.id}`)
  // (e) Only the original plays.
  if (file && !race.picked && file.speaks !== 'ja') wrong.push(`dubbed ${end}`)
  // (f) Nothing goes on alone, and the limits hold.
  for (const { kind, file: id, to, signal } of work)
    // An add that was sent is never cancelled: nobody would have its entry.
    if (to === undefined && !signal?.aborted && kind !== 'add')
      wrong.push(`loose ${kind} ${id ?? ''}`)
  const downloads = new Set(
    files.filter(({ added }) => added === 'downloads').map(({ id }) => id),
  )
  const most = (kinds: readonly string[], service?: string) => {
    const some = work.filter(
      (one) =>
        (one.kind !== 'add' || downloads.has(one.file!)) &&
        kinds.includes(one.kind) &&
        (!service || one.service === service),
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
  // One at a time has a slow one or two go on beside it, as it always did.
  if (most(['entry', 'open']) > 3) wrong.push('over three')
  if (mode !== 'serial' && !race.picked) {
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
  'two refused HD links leave the 720p, with an addon that says nothing': {
    addons: [
      {
        at: 300,
        files: [
          named('a', { link: true, outcome: 'missing', takes: 1000 }),
          low,
        ],
      },
      {
        at: 600,
        files: [named('c', { link: true, outcome: 'missing', takes: 1000 })],
      },
      { files: [] },
    ],
    plays: 'b',
    by: [11_500, 15_000, 15_000, 15_000],
  },
  'a 720p that was added in vain leaves the one that the account holds': {
    addons: [
      {
        at: 0,
        files: [
          named('a', { heldBy: [], added: 'full' }),
          named('c', { heldBy: [], added: 'silent' }),
          low,
        ],
      },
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
    by: [5000, 5000, 0, 0],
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

/** Plays that ended with an error, or waited for a download, while a file of theirs
 * was ready: by the modes that lost it once. */
const WIDTHS = [1, 2, 3] as const
const LOST: [string, readonly Mode[], number[]][] = [
  [
    'one file at a time',
    ['serial'],
    [
      318, 1013, 1095, 2152, 2204, 2349, 2585, 2887, 2905, 3812, 3902, 3943,
      4734, 5196, 5246, 5571, 5796, 5934, 8038, 8689, 12_500,
    ],
  ],
  [
    'beside each other',
    WIDTHS,
    [202, 302, 2538, 2541, 3110, 3203, 3704, 4563, 4627, 23_069],
  ],
  [
    'in every mode',
    ['serial', ...WIDTHS],
    [3964, 4049, 4337, 4343, 5266, 5951, 10_171],
  ],
]
test.each(LOST)(
  'no play loses a file that is ready (%s)',
  async (_, modes, seeds) => {
    const lost: string[] = []
    for (const seed of seeds)
      for (const mode of modes) {
        const { file, error } = await runRace(drawRace(seed), mode)
        if (!file)
          lost.push(`${String(mode)}, seed ${String(seed)}: ${String(error)}`)
      }
    expect(lost).toEqual([])
  },
)

test('a download that the service accepted is never answered as an error', async () => {
  for (const mode of MODES) {
    const played = await runRace(
      {
        seed: 0,
        step: false,
        accounts: [torbox],
        addons: [
          {
            at: 0,
            files: [
              named('a', { heldBy: [] }),
              named('c', { outcome: 'refused', added: 'missing' }),
            ],
          },
          { at: 4000, files: [named('d', { link: true, outcome: 'refused' })] },
        ],
      },
      mode,
    )
    expect({ mode, ...played }).toMatchObject({ mode, preparing: true })
  }
  for (const seed of [1023, 1718, 3169, 3695]) {
    const played = await runRace(drawRace(seed), 'serial')
    expect({ seed, ...played }).toMatchObject({ seed, preparing: true })
  }
})
