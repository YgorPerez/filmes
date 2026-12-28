// Nothing of hers leaves AniList or the Finder unless somebody took it out (#4198): random sequences, by a fixed seed, of what
// she does in the Finder, on AniList (`AniListSite`) and on a second service, with writes refused or whose answer is lost, and an
// undo at the end. A failure prints the steps that led to it.
import { Effect } from 'effect'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import {
  answerServiceStop,
  personSeen,
  personWatchlistOf,
  watchlistAdd,
  watchlistRemove,
  type LiveService,
  type ServiceChange,
} from '../../src/index.ts'
import { useAnime } from '../anime-shows.ts'
import { aniError, type AniEntry } from '../sources/anilist-site.ts'
import { FakeService } from '../sources/fake-service.ts'
import {
  SECOND,
  SPIRITED,
  SPIRITED_THERE,
  THIRD,
  titan,
  aniListScene,
} from './anilist-scene.ts'
import { liveOf, person } from './two-services.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

/** The same numbers each time for a seed. */
const randomOf = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
}

const FORMATS = [
  'POINT_10',
  'POINT_5',
  'POINT_100',
  'POINT_3',
  'POINT_10_DECIMAL',
] as const
/** The first six episodes of two entries, here and there. */
const PARTS = [
  { there: SECOND, mal: '25777', id: (n: number) => titan(2, n) },
  { there: THIRD[1], mal: '38524', id: (n: number) => titan(3, 12 + n) },
] as const
const SIX = [1, 2, 3, 4, 5, 6]
/** What seeing one of them again says of it. */
const ALL = Array.from({ length: 12 }, (_, n) => n + 1)

test.each(Array.from({ length: 10 }, (_, seed) => seed))(
  'nothing of hers is lost or changed (seed %i)',
  async (seed) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
    const random = randomOf(seed)
    const one = <A>(all: readonly A[]) =>
      all[Math.floor(random() * all.length)]!
    const kitsu = new FakeService({
      id: 'kitsu',
      numbers: ['mal'],
      sinceCursor: false,
    }).connect(person)
    let lost = false
    const over = (live: LiveService): LiveService => ({
      ...live,
      write: (...args) =>
        lost
          ? Effect.andThen(live.write(...args), kitsu.refuses())
          : live.write(...args),
    })
    const scene = await aniListScene(useAnime(), {
      over,
      others: [liveOf(kitsu)],
    })
    const { site, sync, mark, unmark, rate, run, history, undo, sent } = scene
    site.scoreFormat = FORMATS[seed % FORMATS.length]!
    site.snaps = seed % 2 === 1
    const now = () => new Date().toISOString()

    /** What is only hers there, by title. */
    const hers = new Map<number, Partial<AniEntry> & { floor: number }>()
    /** The titles whose Nota somebody gave outside AniList. */
    const ratedHere = new Set<number>()
    /** The episodes of each entry that she unmarked in the Finder. */
    const lowered = new Map<number, Set<number>>()
    /** The episodes that anybody ever took out. */
    const taken = new Set<string>()
    const onAniList = (id: number, change: Partial<AniEntry>) => {
      site.runUntil(Date.now())
      const known = hers.get(id)
      const progress = change.progress ?? known?.floor ?? 0
      const before = site.of(id)
      site.put(id, change)
      if (change.score !== undefined) ratedHere.delete(id)
      hers.set(id, { ...known, ...change, floor: progress })
      const part = PARTS.find(({ there }) => there === id)
      for (const n of ALL)
        if (part && n > (site.of(id)?.progress ?? 0) && before)
          taken.add(part.id(n))
    }
    const removeThere = (id: number) => {
      if (!site.of(id)) return
      site.remove(id)
      hers.delete(id)
      ratedHere.add(id)
      for (const part of PARTS)
        if (part.there === id) for (const n of ALL) taken.add(part.id(n))
    }
    const film = SPIRITED
    const steps: Record<string, () => unknown> = {
      'marks episodes': () => {
        const { id } = one(PARTS)
        const from = one([1, 2, 4])
        return mark([id(from), id(from + 1)])
      },
      'unmarks an episode': () => {
        const { there, id } = one(PARTS)
        const number = one(SIX)
        taken.add(id(number))
        // Hers may go down by this one, or by the ones before it that she
        // unmarked too, and never below them.
        const own = hers.get(there)
        if (own) {
          const out = lowered.get(there) ?? new Set()
          lowered.set(there, out.add(number))
        }
        return unmark([id(number)])
      },
      'sees the film': () =>
        run(personSeen({ person, film, watched: '2026-10-02' })),
      'rates the film': () => {
        ratedHere.add(SPIRITED_THERE)
        vi.setSystemTime(Date.now() + 86_400_000)
        scene.today(now().slice(0, 10))
        return rate(film, one([3, 5, 7, 8, 9]))
      },
      'lists the film': () => run(watchlistAdd({ person, film })),
      'unlists the film': async () => {
        if ((await run(personWatchlistOf({ person, films: [film] })))[film])
          await run(watchlistRemove({ person, film }))
      },
      'AniList: goes on': () => {
        const { there } = one(PARTS)
        const at = site.of(there)?.progress ?? 0
        onAniList(there, { progress: Math.min(6, at + one([1, 2])) })
      },
      'AniList: goes back': () => {
        const { there } = one(PARTS)
        const at = site.of(there)?.progress ?? 0
        if (at > 0 && site.of(there)?.status !== 'REPEATING')
          onAniList(there, { progress: at - 1 })
      },
      'AniList: scores': () =>
        onAniList(one([SECOND, THIRD[1], SPIRITED_THERE]), {
          score: site.snaps ? 90 : one([37, 64, 87, 90]),
        }),
      'AniList: writes notes': () =>
        onAniList(one([SECOND, THIRD[1], SPIRITED_THERE]), {
          notes: 'mine',
          customLists: ['Best'],
        }),
      'AniList: sees the film': () =>
        onAniList(SPIRITED_THERE, { status: 'COMPLETED', progress: 1 }),
      'AniList: sees it again': () =>
        onAniList(SECOND, { status: 'REPEATING', progress: 1, repeat: 1 }),
      'AniList: pauses': () => {
        const { there } = one(PARTS)
        if (site.of(there)) onAniList(there, { status: 'PAUSED' })
      },
      'AniList: takes one out': () =>
        removeThere(one([SECOND, THIRD[1], SPIRITED_THERE])),
      'Kitsu: watches': () => {
        const { mal } = one(PARTS)
        const title = { kind: 'show', ids: { mal }, anime: true } as const
        kitsu.does(person, {
          change: 'watched',
          title: { ...title, number: one(SIX) },
          at: now(),
        })
      },
      'Kitsu: rates a part': () => {
        const { mal, there } = one(PARTS)
        ratedHere.add(there)
        const change: ServiceChange = {
          change: 'rated',
          title: { kind: 'show', ids: { mal }, anime: true },
          rating: one([4, 7, 9]),
          at: now(),
        }
        kitsu.does(person, change)
      },
    }
    /** Too much of a small list left at once: she says that she meant it. */
    const answer = async () => {
      const { stopped } = await scene.summary()
      if (!stopped) return
      done.push('confirms')
      await run(
        answerServiceStop({
          person,
          service: 'anilist',
          stop: stopped.id,
          answer: 'confirm',
        }),
      )
      await sync()
    }
    /** How far each entry was at the last read, and how much of it was hers.
     * One she moved and moved back since says nothing of it. */
    const agreed = new Map<number, { progress: number; floor: number }>()
    const agree = () => {
      for (const [id, own] of hers) {
        const last = agreed.get(id)
        if (last && last.progress === own.floor) own.floor = last.floor
      }
    }
    const agreeAfter = () => {
      agreed.clear()
      for (const { mediaId, progress } of site.entries.values())
        agreed.set(mediaId, { progress, floor: hers.get(mediaId)?.floor ?? 0 })
    }
    const done: string[] = [site.scoreFormat]
    const seen = new Set<string>()
    /** Whether it went below hers by more than what she unmarked. */
    const tooLow = (id: number, progress: number, floor: number) =>
      Array.from(
        { length: Math.max(0, floor - progress) },
        (_, i) => floor - i,
      ).some((number) => !lowered.get(id)?.has(number))
    /** What went wrong, after the steps that led to it. */
    const wrong: unknown[] = []
    const check = async () => {
      for (const [id, own] of hers) {
        const { floor, score, status, progress: _progress, ...kept } = own
        const entry = site.of(id)
        if (!entry) {
          // The Finder's own removal took it: it had nothing of hers.
          if (kept.notes || kept.repeat) wrong.push([id, 'left with hers'])
          hers.delete(id)
          continue
        }
        if (tooLow(id, entry.progress, floor))
          wrong.push([id, entry.progress, floor])
        for (const field of ['notes', 'customLists', 'repeat'] as const)
          if (
            field in kept &&
            JSON.stringify(entry[field]) !== JSON.stringify(kept[field])
          )
            wrong.push([id, field, entry[field]])
        if (score !== undefined && !ratedHere.has(id) && entry.score !== score)
          wrong.push([id, 'score', entry.score, score])
        if (status === 'REPEATING' && entry.status !== status)
          wrong.push([id, entry.status])
      }
      const here = await history()
      for (const id of here) seen.add(id)
      for (const id of seen)
        if (!taken.has(id) && !here.includes(id)) wrong.push([id, 'not here'])
      if (wrong.length > 0) throw new Error(JSON.stringify([done, wrong]))
    }

    for (let i = 0; i < 22; i++) {
      const name = one(Object.keys(steps))
      done.push(name)
      await steps[name]!()
      vi.setSystemTime(Date.now() + 90_000)
      if (random() < 0.5) continue
      const how = one(['', '', '', 'lost', 'down', 'refused'])
      done.push(`sync ${how}`)
      lost = how === 'lost'
      if (how === 'down') site.answers.push(aniError(400, 'no'))
      if (how === 'refused') site.refuses.add(one([SECOND, THIRD[1]]))
      site.runUntil(Date.now())
      if (how !== 'down') agree()
      await sync()
      await answer()
      if (how !== 'down') agreeAfter()
      lost = false
      site.answers.length = 0
      site.refuses.clear()
      await check()
      vi.setSystemTime(Date.now() + 8 * 60_000)
    }
    done.push('syncs')
    agree()
    await sync(4)
    await answer()
    await check()
    sent()
    await sync(2)
    // Nothing goes back and forth.
    const back = sent()
    vi.setSystemTime(Date.now() + 8 * 60_000)
    done.push('undo')
    await undo()
    await sync(2)
    const { undo: left } = await scene.summary()
    for (const [id, { floor, notes }] of hers) {
      const entry = site.of(id)
      if (notes && entry?.notes !== notes) wrong.push([id, 'notes'])
      if (entry && tooLow(id, entry.progress, floor))
        wrong.push([id, entry.progress, floor])
    }
    expect({ done, back, left, wrong }).toEqual({
      done,
      back: [],
      left: null,
      wrong: [],
    })
  },
)
