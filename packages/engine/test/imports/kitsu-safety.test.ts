// Nothing she has on Kitsu leaves because of the Finder or of a second service (#4200), but the last episodes she took out here:
// random sequences by a fixed seed, with writes and reads that fail, changes of hers before any request of a sync, a title that
// Kitsu keeps back for a while, and an undo here and there. A failure prints the steps that led to it.
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { setShowState } from '../../src/index.ts'
import { NARUTO } from '../anime-shows.ts'
import { refusal } from '../sources/kitsu-site.ts'
import { KITSU_NARUTO, useSync } from './kitsu-scene.ts'
import { person } from './two-services.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const randomOf = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
}

/** Each opening four times: with an entry there already or none, and on an
 * account that hides the adult titles or only marks them. */
const SEEDS = 52
const OTHER = 99
/** What only she may move, once she did it in the middle of a sync. */
const MOVED = ['progress', 'status', 'ratingTwenty'] as const
const DATES = ['startedAt', 'finishedAt', 'progressedAt'] as const
const STEPS = 12

/** Its clock is ahead of ours. */
const AHEAD = 'Kitsu: next, and back at once'

interface Opening {
  readonly step: string
  /** What she does there once the Finder has looked at the entry to write. */
  readonly during?: string
  readonly fails?: true
  readonly undo?: 'as it is' | 'after she moves it'
}
/** How a seed starts, before its random steps: each has what one rule is for,
 * which chance alone would seldom bring together. */
const OPENINGS: readonly (readonly Opening[])[] = [
  [{ step: 'rates low', undo: 'as it is' }],
  [
    { step: 'marks the rest' },
    { step: 'unmarks the last' },
    { step: 'marks the next', undo: 'as it is' },
  ],
  [{ step: 'marks the next as it turns adult', undo: 'as it is' }],
  [{ step: 'marks the next' }, { step: 'marks the next', during: 'leaves it' }],
  [
    { step: 'marks the next' },
    { step: 'marks the next', during: 'watches the next', undo: 'as it is' },
  ],
  [{ step: 'marks the next' }, { step: 'rates low', during: 'gives 7.5' }],
  [
    { step: 'marks the next' },
    { step: 'pauses', during: 'leaves it' },
    { step: AHEAD },
  ],
  [
    { step: 'Kitsu: next' },
    { step: 'Kitsu: next', undo: 'as it is' },
    { step: 'unmarks the last' },
    { step: 'unmarks the last', undo: 'after she moves it' },
  ],
  [
    { step: 'marks the next' },
    { step: 'unmarks the last', fails: true },
    { step: 'unmarks the last', during: 'watches the next' },
  ],
  [
    { step: 'Kitsu: next' },
    { step: 'Kitsu: leaves', undo: 'as it is' },
    { step: 'unmarks the last', undo: 'as it is' },
  ],
  [
    { step: 'pauses' },
    { step: 'marks the rest' },
    { step: 'unmarks the last' },
  ],
  [
    { step: 'Kitsu: next' },
    { step: 'marks the fourth' },
    { step: 'unmarks the last' },
    { step: 'Kitsu: all, and leaves' },
  ],
  [
    { step: 'pauses' },
    { step: 'marks the next' },
    { step: 'Kitsu: notes' },
    { step: 'takes all out' },
  ],
]

test.each(Array.from({ length: SEEDS }, (_, seed) => seed))(
  'nothing of hers on Kitsu is lost, and all three settle (seed %i)',
  async (seed) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
    const random = randomOf(seed)
    const pick = <A>(all: readonly A[]) =>
      all[Math.floor(random() * all.length)]!
    const scene = await useSync(true)
    const { site, simkl, sync, mark, unmark, here, rate, rating, run } = scene
    const { summary, undo } = scene
    const entry = () => {
      const now = site.of(KITSU_NARUTO)
      return now && { ...now }
    }
    const title = { kind: 'show', ids: { imdb: NARUTO } } as const
    const watch = (number: number) =>
      ({ ...title, kind: 'episode', season: 1, number }) as const
    const now = () => new Date().toISOString()
    /** Her entry as the next undo has to leave it: as it was when the Finder
     * had written nothing. Null once she has changed it herself. */
    let found: { readonly entry: ReturnType<typeof entry> } | null = null
    /** What only she moves there. */
    const hers = (change: Parameters<typeof site.put>[1]) => {
      found = null
      const isNew = !entry()
      site.put(KITSU_NARUTO, change)
      if (isNew) own.add(entry()!.id)
      if (change.ratingTwenty !== undefined) herScore = true
      // With an episode less, the end it has is as she left it.
      if (change.progress !== undefined) {
        herEnd = entry()!.finishedAt
        herCountAt = site.written.length
      }
    }
    /** How much the Finder had written when she last moved the count. */
    let herCountAt: number | null = null
    const own = new Set<number>()
    /** One that the Finder made, or that she took out here by its state, with
     * nothing of hers in it. */
    const isOurs = (one: NonNullable<ReturnType<typeof entry>>) =>
      (letGo || (!own.has(one.id) && one.status !== 'dropped')) &&
      (one.ratingTwenty === null || !herScore) &&
      one.notes === null
    let letGo = false
    let herScore = seed % 2 === 1
    /** The end that she gave it, by her own hand. */
    let herEnd: string | null = null
    let undone = false
    const about = site.anime.get(KITSU_NARUTO)!
    site.hidesAdult = seed % SEEDS >= SEEDS / 2
    const isAdult = () => about.ageRating === 'R18'
    let others = 0
    /** One more entry than the new ones, and her whole list there is read. */
    const readsAll = () => {
      const id = OTHER + ++others
      site.knows({ id, title: `Other ${id}`, episodes: 9 })
      site.put(id, { createdAt: '2020-01-01T00:00:00.000Z' })
    }
    const moves = (by: number) => {
      const progress = Math.max(0, Math.min(4, (entry()?.progress ?? 0) + by))
      if (entry()?.progress === progress) return
      const ends = progress === 4 && !entry()?.reconsuming
      if (ends) herEnd = now()
      hers({
        progress,
        // As Kitsu moves it.
        ...(!entry()?.reconsuming && {
          status: progress === 4 ? 'completed' : 'current',
        }),
        ...(ends && { finishedAt: herEnd }),
      })
    }
    /** What she may do there at any moment. */
    const touches: Record<string, () => void> = {
      'watches the next': () => moves(1),
      'takes the last out': () => moves(-1),
      'gives 2.5': () => hers({ ratingTwenty: 5 }),
      'gives 7.5': () => hers({ ratingTwenty: 15 }),
      'leaves it': () => hers({ status: 'dropped' }),
    }
    const steps: Record<string, () => unknown> = {
      'marks the next': async () =>
        mark([Math.min(4, (await here()).length + 1)], '2026-11-19'),
      'marks one': () => mark([pick([1, 2, 3, 4])], '2026-11-19'),
      'unmarks the last': async () => {
        const last = (await here()).at(-1)
        return last && unmark([last])
      },
      'unmarks one': () => unmark([pick([1, 2, 3, 4])]),
      rates: () => rate(pick([3, 6, 8])),
      pauses: () => {
        letGo = false
        return run(setShowState({ person, show: NARUTO, state: 'paused' }))
      },
      'goes on': () => {
        letGo = true
        return run(setShowState({ person, show: NARUTO, state: null }))
      },
      'Kitsu: next': () => moves(1),
      'Kitsu: back': () => entry() && moves(-1),
      'Kitsu: score': () =>
        entry() && hers({ ratingTwenty: pick([5, 11, 15]) }),
      'Kitsu: notes': () => entry() && hers({ notes: 'x' }),
      'Kitsu: again': () =>
        entry()?.progress === 4 &&
        hers({ status: 'current', progress: 1, reconsuming: true }),
      'Kitsu: turns adult': () => {
        about.ageRating = 'R18'
        readsAll()
      },
      'Kitsu: another title moves': readsAll,
      'Simkl: watches': () =>
        simkl.does(person, {
          change: 'watched',
          title: watch(pick([1, 2, 3, 4])),
          at: now(),
        }),
      'Simkl: unwatches': () =>
        simkl.does(person, {
          change: 'unwatched',
          title: watch(pick([1, 2, 3, 4])),
        }),
      'Simkl: rates': () =>
        simkl.does(person, {
          change: 'rated',
          title,
          rating: pick([4, 9]),
          at: now(),
        }),
    }
    const rest = async () => {
      const has = await here()
      await mark(
        [1, 2, 3, 4].filter((n) => !has.includes(n)),
        '2026-11-19',
      )
    }
    /** The ones that only an opening has. */
    const onlyFirst: Record<string, () => unknown> = {
      'rates low': () => rate(3),
      'marks the rest': rest,
      'marks the fourth': () => mark([4], '2026-11-19'),
      'marks the next as it turns adult': async () => {
        await steps['marks the next']!()
        await sync()
        await steps['Kitsu: turns adult']!()
      },
      'takes all out': async () => {
        letGo = true
        await unmark(await here())
        await run(setShowState({ person, show: NARUTO, state: null }))
      },
      [AHEAD]: async () => {
        site.runUntil(Date.now() + 30_000)
        moves(1)
        await sync()
        moves(-1)
      },
      'Kitsu: leaves': () => entry() && hers({ status: 'dropped' }),
      'Kitsu: all, and leaves': () =>
        hers({ progress: 4, status: 'dropped', reconsuming: false }),
    }
    const opening = [...OPENINGS[Math.floor(seed / 2) % OPENINGS.length]!]
    const log: string[] = []
    let herNext = false
    const holds = (wrong: readonly string[]) =>
      expect({ said: log.join(' > '), wrong }).toEqual({
        said: log.join(' > '),
        wrong: [],
      })
    /** What no write of the Finder's may touch. */
    const kept = (before: ReturnType<typeof entry>, has: readonly number[]) => {
      const after = entry()
      if (!before) return []
      if (!after)
        return isOurs(before) && has.length === 0
          ? []
          : ['the entry left Kitsu']
      return (['notes', 'reconsuming', 'reconsumeCount', 'private'] as const)
        .filter((name) => after[name] !== before[name])
        .map((name) => `${name} changed`)
    }
    if (seed % 2)
      site.put(KITSU_NARUTO, {
        progress: 2,
        ratingTwenty: 15,
        progressedAt: '2015-03-04T12:00:00.000Z',
      })
    if (entry()) own.add(entry()!.id)
    found = { entry: entry() }
    await sync(2)
    for (let i = 0; i < STEPS; i++) {
      vi.setSystemTime(Date.now() + 10 * 60_000)
      site.runUntil(Date.now())
      let told = false
      if (isAdult() && opening.length === 0 && random() < 0.5) {
        log.push('Kitsu: is not adult')
        about.ageRating = 'PG'
        if (entry()) site.put(KITSU_NARUTO, {})
        // What she took out meanwhile is only told now.
        told = true
      }
      const first = opening.shift()
      const name = first?.step ?? pick(Object.keys(steps))
      log.push(name)
      try {
        const had = entry()?.progress
        await (steps[name] ?? onlyFirst[name])!()
        herNext = entry()?.progress !== had
      } catch {
        // The Finder refuses some, as unmarking what is not marked.
        log.push('(refused)')
      }
      let before = entry()
      const mine = await here()
      const noted = (await rating()).length
      /** What she moved during the sync, once no save was under way. */
      let moved: Partial<NonNullable<ReturnType<typeof entry>>> = {}
      /** How far she was there before that. */
      let earlier = 0
      const chance = first ? (first.fails ? 0 : 1) : random()
      const countedBefore = (await summary()).counted
      const lowers =
        name === 'unmarks the last' && mine.length + 1 === entry()?.progress
      const how =
        first?.during ??
        (chance >= 0.3 && chance < 0.65 && before
          ? pick(Object.keys(touches))
          : null)
      if (chance < 0.15) {
        log.push('(a write fails)')
        site.refusesWrites.push(refusal(503, 'down'))
      } else if (chance < 0.3) {
        log.push('(a read fails)')
        site.answers.push(refusal(429, 'wait'))
      } else if (how !== null) {
        // She moves it while the Finder has an older read: at any request, or
        // right after it looked at the entry to write.
        const at = first || random() < 0.5 ? null : pick([2, 3, 4, 5, 6])
        log.push(`(she ${how} ${at ? `at request ${at}` : 'once it looked'})`)
        let asked = 0
        let looked = false
        let done = false
        site.onRequest = (method, path) => {
          asked += 1
          const was = entry()
          const isNow = at === null ? looked : asked === at
          looked ||= path.includes('animeId')
          if (done || !isNow || !was) return
          done = true
          touches[how]!()
          before = entry()!
          // One that goes in the middle of a save has no way to be seen.
          if (method !== 'GET' && at !== null) return
          const is = before
          earlier = was.progress
          moved = Object.fromEntries(
            MOVED.flatMap((name) =>
              was[name] === is[name] ? [] : [[name, is[name]]],
            ),
          )
        }
      }
      const written = site.written.length
      await sync()
      site.onRequest = null
      if (
        chance < 0.15 &&
        lowers &&
        !undone &&
        !isAdult() &&
        (await summary()).counted > countedBefore
      )
        holds(['it tells one that waits to go as one that stays'])
      const inTheMiddle = await here()
      for (const field of MOVED) {
        const [is, was] = [entry()?.[field], moved[field]]
        if (was === undefined || is === was) continue
        // One she has here may come next to the one that she watched there.
        const fills =
          field === 'progress' &&
          Number(is) > Number(was) &&
          [1, 2, 3, 4].every(
            (n) =>
              n <= Number(was) || n > Number(is) || inTheMiddle.includes(n),
          )
        // One she had unmarked here, and is the last there by now, goes.
        const goes =
          field === 'progress' &&
          Number(is) < Number(was) &&
          [1, 2, 3, 4].every(
            (n) =>
              n <= Number(is) ||
              n > Number(was) ||
              // And no other than she had before that.
              (n <= earlier && !mine.includes(n)),
          )
        if (!fills && !goes)
          holds([`her ${field}, of the middle of the sync, went`])
      }
      if (isAdult() && site.written.length !== written)
        holds(['it wrote on one that it cannot read'])
      site.refusesWrites.length = 0
      site.answers.length = 0
      vi.setSystemTime(Date.now() + 10 * 60_000)
      site.runUntil(Date.now())
      await sync(3)
      const after = entry()
      const has = await here()
      const wrong = kept(before, has)
      // It goes down only by what is out of the Finder too.
      if (before && after)
        for (let n = after.progress + 1; n <= before.progress; n++)
          if (has.includes(n)) wrong.push(`episode ${n} left Kitsu`)
      // And up only by what she had in it.
      if (after && !after.reconsuming && !name.startsWith('Simkl'))
        for (let n = (before?.progress ?? 0) + 1; n <= after.progress; n++)
          if (!mine.includes(n)) wrong.push(`episode ${n} got to Kitsu`)
      // What she sees here did not come from nowhere, nor left by itself.
      const takes = told || /un|back|takes/.test(`${name} ${log.at(-1)}`)
      if (!takes && mine.some((n) => !has.includes(n)))
        wrong.push('a watch left the Finder')
      if (
        /next|all/.test(name) &&
        name.startsWith('Kitsu') &&
        herNext &&
        // In a rewatch it is one that she had seen.
        !before?.reconsuming &&
        !takes &&
        !isAdult() &&
        !has.includes(before?.progress ?? 0)
      )
        wrong.push('her watch there did not come')
      if (name === AHEAD && after?.progress !== before?.progress)
        wrong.push('what she took back there came again')
      const { stopped, counted } = await summary()
      if (stopped !== null) wrong.push('it stopped')
      if ((await rating()).length < noted) wrong.push('a Nota left the Finder')
      if (after && !isAdult()) {
        const seen = after.reconsuming ? 4 : after.progress
        const extra = [1, 2, 3, 4].filter((n) => n <= seen && !has.includes(n))
        if (!undone && counted !== extra.length)
          wrong.push(`it tells ${counted} that stay, and not ${extra.length}`)
        // An end that only the Finder wrote is of no episode that is left.
        const { finishedAt } = after
        if (
          !undone &&
          !after.reconsuming &&
          after.progress < 4 &&
          finishedAt !== null &&
          finishedAt !== herEnd
        )
          wrong.push('the end the Finder wrote stayed')
      }
      holds(wrong)
      const sent = site.written.length
      await sync()
      if (site.written.length !== sent) wrong.push('it goes on writing')
      holds(wrong)

      if (first ? first.undo : random() < 0.25 || i === STEPS - 1) {
        log.push('undo')
        const there = entry()
        // At times she moves it first, and that is no more the Finder's.
        const moved =
          there !== undefined &&
          (first ? first.undo === 'after she moves it' : random() < 0.4)
        if (moved) {
          log.push('(after she moves it)')
          moves(there.progress === 4 ? -1 : 1)
        }
        const last = entry()
        const answer = await undo()
        undone = true
        const now = entry()
        if (isAdult() && JSON.stringify(now) !== JSON.stringify(last))
          wrong.push('the undo wrote on one that it cannot read')
        if (isAdult() && answer.status === 'undone' && answer.undone > 0)
          wrong.push('it says that it undid what it cannot read')
        if (found && !isAdult()) {
          const { entry: was } = found
          if (answer.status === 'undone' && answer.left > 0)
            wrong.push('it says that something stayed')
          for (const field of ['progress', 'ratingTwenty', 'status'] as const)
            if (now?.[field] !== was?.[field])
              wrong.push(`${field}: ${was?.[field]} is ${now?.[field]}`)
          // Kitsu finishes a whole one at any save that is only of its dates.
          if (was && (was.progress < 4 || was.status === 'completed'))
            for (const field of DATES)
              if (now?.[field] !== was[field])
                wrong.push(`${field}: ${was[field]} is ${now?.[field]}`)
        } else wrong.push(...kept(last, []))
        // Back at the very number that the Finder left, it is as the Finder's.
        const left = site.written
          .slice(0, sent)
          .findLast(({ attributes }) => attributes.progress !== undefined)
        if (
          (moved ||
            (herCountAt !== null &&
              site.written
                .slice(herCountAt, sent)
                .every(
                  ({ attributes }) => attributes.progress === undefined,
                ))) &&
          now &&
          last?.progress !== left?.attributes.progress &&
          now.progress !== last?.progress
        )
          wrong.push('the undo moved her progress')
        holds(wrong)
        // What goes there from here on is of a new undo.
        found = { entry: now }
        await sync(2)
        if (answer.status === 'undone' && entry()?.progress !== now?.progress)
          wrong.push('it did not stay undone')
        holds(wrong)
      }
    }
  },
  60_000,
)
