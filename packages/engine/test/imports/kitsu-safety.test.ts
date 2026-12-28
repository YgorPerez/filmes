// Nothing she has on Kitsu leaves because of the Finder or of a second service (#4200): random sequences by a fixed seed, with
// writes that Kitsu refuses. A failure prints the steps that led to it.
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

test.each(Array.from({ length: 24 }, (_, seed) => seed))(
  'nothing of hers on Kitsu is lost, and all three settle (seed %i)',
  async (seed) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
    const random = randomOf(seed)
    const pick = <A>(all: readonly A[]) =>
      all[Math.floor(random() * all.length)]!
    const { site, simkl, sync, mark, unmark, here, rate, run, summary } =
      await useSync(true)
    const entry = () => site.of(KITSU_NARUTO)
    const title = { kind: 'show', ids: { imdb: NARUTO } } as const
    const watch = (number: number) =>
      ({ ...title, kind: 'episode', season: 1, number }) as const
    const now = () => new Date().toISOString()
    const steps: Record<string, () => unknown> = {
      'marks the next': async () =>
        mark([Math.min(4, (await here()).length + 1)], '2026-11-19'),
      'marks one': () => mark([pick([1, 2, 3, 4])], '2026-11-19'),
      'unmarks one': () => unmark([pick([1, 2, 3, 4])]),
      rates: () => rate(pick([2, 3, 4])),
      pauses: () =>
        run(setShowState({ person, show: NARUTO, state: 'paused' })),
      'goes on': () => run(setShowState({ person, show: NARUTO, state: null })),
      'Kitsu: next': () =>
        site.put(KITSU_NARUTO, {
          progress: Math.min(4, (entry()?.progress ?? 0) + 1),
        }),
      'Kitsu: score': () =>
        entry() && site.put(KITSU_NARUTO, { ratingTwenty: pick([5, 11, 15]) }),
      'Kitsu: notes': () => entry() && site.put(KITSU_NARUTO, { notes: 'x' }),
      'Kitsu: again': () =>
        entry()?.progress === 4 &&
        site.put(KITSU_NARUTO, {
          status: 'current',
          progress: 1,
          reconsuming: true,
        }),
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
    if (seed % 2) site.put(KITSU_NARUTO, { progress: 2, ratingTwenty: 15 })
    await sync(2)
    for (let i = 0; i < 12; i++) {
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
      const before = entry() && { ...entry()! }
      const mine = await here()
      if (random() < 0.2) {
        log.push('(fails)')
        site.refusesWrites.push(refusal(503, 'down'))
      }
      await sync()
      site.refusesWrites.length = 0
      await sync(3)
      const after = entry()
      const has = await here()
      const wrong: string[] = []
      if (before && !after) wrong.push('the entry left Kitsu')
      if (before && after) {
        if (after.progress < before.progress) wrong.push('progress went down')
        if (after.notes !== before.notes) wrong.push('notes changed')
        if (after.reconsuming !== before.reconsuming)
          wrong.push('the rewatch changed')
      }
      // What she sees here did not come from nowhere, nor left by itself.
      if (!name.includes('un') && mine.some((n) => !has.includes(n)))
        wrong.push('a watch left the Finder')
      if (name === 'Kitsu: next' && !has.includes(before?.progress ?? 0))
        wrong.push('her watch there did not come')
      if ((await summary()).stopped !== null) wrong.push('it stopped')
      expect({ said: log.join(' > '), wrong }).toEqual({
        said: log.join(' > '),
        wrong: [],
      })
      const sent = site.written.length
      await sync()
      expect({ said: log.join(' > '), sent: site.written.length }).toEqual({
        said: log.join(' > '),
        sent,
      })
    }
  },
  60_000,
)
