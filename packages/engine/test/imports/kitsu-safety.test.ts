// Nothing she has on Kitsu leaves because of the Finder or of a second service (#4200), but the last episodes she took out here:
// random sequences by a fixed seed, with writes and reads that fail, changes of hers right in the middle of a sync, and an undo
// here and there. A failure prints the steps that led to it.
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

const SEEDS = 32
const STEPS = 12

test.each(Array.from({ length: SEEDS }, (_, seed) => seed))(
  'nothing of hers on Kitsu is lost, and all three settle (seed %i)',
  async (seed) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
    const random = randomOf(seed)
    const pick = <A>(all: readonly A[]) =>
      all[Math.floor(random() * all.length)]!
    const scene = await useSync(true)
    const { site, simkl, sync, mark, unmark, here, rate, run, summary, undo } =
      scene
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
      site.put(KITSU_NARUTO, change)
    }
    const moves = (by: number) => {
      const progress = Math.max(0, Math.min(4, (entry()?.progress ?? 0) + by))
      hers({
        progress,
        // As Kitsu moves it.
        ...(!entry()?.reconsuming && {
          status: progress === 4 ? 'completed' : 'current',
        }),
      })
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
      pauses: () =>
        run(setShowState({ person, show: NARUTO, state: 'paused' })),
      'goes on': () => run(setShowState({ person, show: NARUTO, state: null })),
      'Kitsu: next': () => moves(1),
      'Kitsu: back': () => entry() && moves(-1),
      'Kitsu: score': () =>
        entry() && hers({ ratingTwenty: pick([5, 11, 15]) }),
      'Kitsu: notes': () => entry() && hers({ notes: 'x' }),
      'Kitsu: again': () =>
        entry()?.progress === 4 &&
        hers({ status: 'current', progress: 1, reconsuming: true }),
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
    const log: string[] = []
    const holds = (wrong: readonly string[]) =>
      expect({ said: log.join(' > '), wrong }).toEqual({
        said: log.join(' > '),
        wrong: [],
      })
    /** What no write of the Finder's may touch. */
    const kept = (before: ReturnType<typeof entry>) => {
      const after = entry()
      if (!before) return []
      if (!after) return ['the entry left Kitsu']
      return (['notes', 'reconsuming', 'reconsumeCount', 'private'] as const)
        .filter((name) => after[name] !== before[name])
        .map((name) => `${name} changed`)
    }
    if (seed % 2) site.put(KITSU_NARUTO, { progress: 2, ratingTwenty: 15 })
    found = { entry: entry() }
    await sync(2)
    for (let i = 0; i < STEPS; i++) {
      vi.setSystemTime(Date.now() + 10 * 60_000)
      site.runUntil(Date.now())
      const name = pick(Object.keys(steps))
      log.push(name)
      try {
        await steps[name]!()
      } catch {
        // The Finder refuses some, as unmarking what is not marked.
        log.push('(refused)')
      }
      let before = entry()
      const mine = await here()
      const chance = random()
      if (chance < 0.15) {
        log.push('(a write fails)')
        site.refusesWrites.push(refusal(503, 'down'))
      } else if (chance < 0.3) {
        log.push('(a read fails)')
        site.answers.push(refusal(429, 'wait'))
      } else if (chance < 0.5 && before) {
        // She moves it while the Finder has an older read.
        const by = pick([-1, 1])
        const after = pick([1, 2, 3, 4])
        log.push(`(she moves it by ${by} at question ${after})`)
        site.before.push(
          ...Array.from({ length: after }, () => () => {}),
          () => {
            moves(by)
            before = entry()
          },
        )
      }
      await sync()
      site.refusesWrites.length = 0
      site.answers.length = 0
      site.before.length = 0
      vi.setSystemTime(Date.now() + 10 * 60_000)
      await sync(3)
      const after = entry()
      const has = await here()
      const wrong = kept(before)
      // It goes down only by what is out of the Finder too.
      if (before && after)
        for (let n = after.progress + 1; n <= before.progress; n++)
          if (has.includes(n)) wrong.push(`episode ${n} left Kitsu`)
      // What she sees here did not come from nowhere, nor left by itself.
      const takes = /un|back|-1/.test(`${name} ${log.at(-1)}`)
      if (!takes && mine.some((n) => !has.includes(n)))
        wrong.push('a watch left the Finder')
      if (
        name === 'Kitsu: next' &&
        !takes &&
        !has.includes(before?.progress ?? 0)
      )
        wrong.push('her watch there did not come')
      if ((await summary()).stopped !== null) wrong.push('it stopped')
      holds(wrong)
      const sent = site.written.length
      await sync()
      if (site.written.length !== sent) wrong.push('it goes on writing')
      holds(wrong)

      if (random() < 0.25 || i === STEPS - 1) {
        log.push('undo')
        const there = entry()
        // At times she moves it first, and that is no more the Finder's.
        const moved = there !== undefined && random() < 0.4
        if (moved) {
          log.push('(after she moves it)')
          moves(there.progress === 4 ? -1 : 1)
        }
        const last = entry()
        const answer = await undo()
        const now = entry()
        if (found) {
          const { entry: was } = found
          if (answer.status === 'undone' && answer.left > 0)
            wrong.push('it says that something stayed')
          for (const field of ['progress', 'ratingTwenty', 'status'] as const)
            if (now?.[field] !== was?.[field])
              wrong.push(`${field}: ${was?.[field]} is ${now?.[field]}`)
        } else if (last) wrong.push(...kept(last))
        if (moved && now?.progress !== last?.progress)
          wrong.push('the undo moved her progress')
        holds(wrong)
        await sync(2)
        if (answer.status === 'undone' && entry()?.progress !== now?.progress)
          wrong.push('it did not stay undone')
        holds(wrong)
        found = { entry: entry() }
      }
    }
  },
  60_000,
)
