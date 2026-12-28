// The Finder never costs her anything on MyAnimeList (#4199): random sequences, by a fixed seed, of what she does in the
// Finder, there (`MalSite`), on Simkl (`FakeService`) and with new files, with writes refused or whose answer is lost, and undos.
// A failure prints the steps that led to it.
import { onTestFinished, vi } from 'vite-plus/test'
import {
  forgetService,
  syncServices,
  type ServiceChange,
} from '../../src/index.ts'
import { NARUTO, type useAnime } from '../anime-shows.ts'
import { FakeService } from '../sources/fake-service.ts'
import type { MalStatus, MalThere } from '../sources/mal-site.ts'
import {
  FILM,
  malScene,
  naruto,
  row,
  SHOW,
  SPIRITED,
  THIRD,
  titan,
} from './mal-scene.ts'
import { liveOf, person } from './two-services.ts'

const HOUR = 3_600_000
/** The same numbers each time for a seed. */
const randomOf = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
}

/** A show in one entry, and a part of one in several. */
const PARTS = [
  { there: SHOW, show: NARUTO, id: naruto },
  { there: THIRD[1], show: 'tt2560140', id: (n: number) => titan(3, 12 + n) },
] as const
const SIX = [1, 2, 3, 4, 5, 6]

/** Plays the sequence of `seed`. Throws what of hers was lost or changed. */
export async function played(anime: ReturnType<typeof useAnime>, seed: number) {
  onTestFinished(() => void vi.useRealTimers())
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-01T10:00:00Z'))
  const random = randomOf(seed)
  const one = <A>(all: readonly A[]) => all[Math.floor(random() * all.length)]!
  const simkl = new FakeService({
    id: 'simkl',
    numbers: ['mal'],
    sinceCursor: false,
    oneEntry: false,
  }).connect(person)
  const s = await malScene(anime, { others: [liveOf(simkl)] })
  const { site, login } = s

  /** What is there by her own hand: all an undo may leave. */
  const hers = new Map<number, MalThere>()
  /** The titles somebody rated outside MyAnimeList since her Nota there. */
  const rated = new Set<number>()
  /** The ones she added there with no file since: nothing may touch them. */
  const unknown = new Set<number>()
  let fileAt = 0
  const done: string[] = []
  const fail = (...what: unknown[]) => {
    throw new Error(JSON.stringify([seed, done, what]))
  }

  const summary = async () => {
    const { undo, sends } = await s.summary()
    return { undo, sends: sends! }
  }
  const check = (when: string) => {
    for (const [id, own] of hers) {
      const is = site.list.get(id)
      if (!is) return fail(when, id, 'gone', own)
      if (is.progress < own.progress) fail(when, id, 'lower', is, own)
      if (!rated.has(id) && is.score !== own.score)
        fail(when, id, 'score', is, own)
      if (unknown.has(id) && JSON.stringify(is) !== JSON.stringify(own))
        fail(when, id, 'was not known', is, own)
    }
  }
  /** Syncs until nothing more goes. */
  const settle = async () => {
    for (let i = 0; i < 2; i++) await s.sync()
    check('settled')
    s.sent()
    await s.sync()
    if (site.sent.length > 0) fail('back and forth', s.sent())
  }
  /** She does something there and brings the file of it. */
  const inFile = async (change: () => void) => {
    await settle()
    change()
    unknown.clear()
    fileAt = Date.now()
    await s.file(
      row(1772, 'plan_to_watch'),
      ...[...site.list].map(([id, { status, progress, score }]) =>
        row(id, status, progress, score),
      ),
    )
  }
  const onMal = (id: number, change: Partial<MalThere>) => {
    const is = site.list.get(id)
    const own = hers.get(id)
    const next: MalThere = {
      ...(is ?? { status: 'watching', progress: 0, score: 0 }),
      ...change,
    }
    // The same as there tells nobody that it was she.
    if (
      is &&
      !own &&
      JSON.stringify(sorted(is)) === JSON.stringify(sorted(next))
    )
      return
    site.list.set(id, next)
    if (change.score !== undefined) rated.delete(id)
    // What the Finder created and she then changed is hers, all of it.
    if (!own) hers.set(id, { ...next })
    else {
      const moved = next.progress !== is?.progress
      hers.set(id, {
        score: change.score ?? own.score,
        progress: moved ? next.progress : own.progress,
        status: moved || next.status !== is?.status ? next.status : own.status,
      })
    }
  }
  const simklTitle = (id: number, number?: number) =>
    ({
      kind: number === undefined ? 'show' : 'episode',
      ids: { mal: String(id) },
      anime: true,
      ...(number !== undefined && { number }),
    }) as const
  const now = () => new Date().toISOString()

  const steps: Record<string, () => unknown> = {
    'marks episodes': () => {
      const { show, id } = one(PARTS)
      const from = one([1, 1, 2, 4])
      return s.mark(show, [id(from), id(from + 1)], '2026-10-30')
    },
    'unmarks an episode': () => s.unmark(one(PARTS).id(one(SIX))),
    'sees the film': () => s.see(SPIRITED),
    'rates the film': () => {
      rated.add(FILM)
      return s.rate(SPIRITED, one([3, 5, 7, 8]))
    },
    'rates the show': () => {
      rated.add(SHOW)
      return s.rate(NARUTO, one([3, 5, 7, 8]))
    },
    'pauses the show': () => s.state(NARUTO, one(['paused', 'left'])),
    'goes on with the show': () => s.state(NARUTO, null),
    'Simkl: watches': () =>
      simkl.does(person, {
        change: 'watched',
        title: simklTitle(one(PARTS).there, one(SIX)),
        at: now(),
      }),
    'Simkl: rates': () => {
      const change: ServiceChange = {
        change: 'rated',
        title: simklTitle(SHOW),
        rating: one([4, 6, 9]),
        at: now(),
      }
      rated.add(SHOW)
      simkl.does(person, change)
    },
    'Simkl: leaves': async () => {
      await settle()
      simkl.disconnect(person)
      await s.run(forgetService({ person, service: 'simkl' }))
      await s.sync()
      if (site.sent.length > 0) fail('sent for a lost service', s.sent())
      simkl.connect(person)
    },
    'file: went on': () =>
      inFile(() => {
        const { there } = one(PARTS)
        const at = site.list.get(there)?.progress ?? 0
        onMal(there, {
          progress: Math.min(8, at + one([1, 2])),
          status: 'watching',
        })
      }),
    'file: scored': () =>
      inFile(() =>
        onMal(one([SHOW, THIRD[1], FILM]), { score: one([2, 6, 10]) }),
      ),
    'file: paused': () =>
      inFile(() =>
        onMal(one(PARTS).there, {
          status: one<MalStatus>(['on_hold', 'dropped']),
        }),
      ),
    'file: took one out': () =>
      inFile(() => {
        const id = one([SHOW, THIRD[1], FILM])
        site.list.delete(id)
        hers.delete(id)
        rated.add(id)
      }),
    'there: adds one': () => {
      const id = one([SHOW, THIRD[1], FILM])
      if (site.list.has(id) || Date.now() - fileAt < 25 * HOUR) return
      onMal(id, { progress: 1, score: 7, status: 'on_hold' })
      unknown.add(id)
    },
    answers: async () => {
      const { asks } = (await summary()).sends
      // She answers of what she knows not to be there.
      const free = asks.filter(({ id }) => !site.list.has(id))
      if (free.length > 0)
        await s.answer(
          one([true, true, false]),
          free.map(({ id }) => id),
        )
    },
    undoes: async () => {
      await settle()
      const { undo } = await summary()
      if (!undo) return
      if (random() < 0.4) site.troubles.push(one(['lost', 'offline'] as const))
      await s.undo()
      site.troubles.length = 0
      await s.sync()
      if ((await summary()).undo?.running) fail('undo does not end')
      const left = Object.fromEntries(site.list)
      const own = Object.fromEntries(hers)
      for (const id of new Set([...hers.keys(), ...site.list.keys()]))
        if (
          JSON.stringify(sorted(left[id])) !== JSON.stringify(sorted(own[id]))
        )
          fail('undo', id, left[id], own[id])
      rated.clear()
      s.sent()
      await s.sync()
      if (site.sent.length > 0) fail('sent after an undo', s.sent())
    },
  }
  await inFile(() => {
    if (random() < 0.6) onMal(SHOW, { progress: one([0, 2, 5]), score: 9 })
    if (random() < 0.4) onMal(THIRD[1], { progress: 3, status: 'on_hold' })
  })
  for (let i = 0; i < 18; i++) {
    const name = one(Object.keys(steps))
    done.push(name)
    await steps[name]!()
    vi.setSystemTime(Date.now() + one([2, 2, 5, 30]) * HOUR)
    if (random() < 0.5) continue
    const how = one(['', '', 'lost', 'offline', 'down', 'twice'])
    done.push(`sync ${how}`)
    if (how === 'lost') site.troubles.push('lost', 'offline', 'offline')
    if (how === 'offline') site.troubles.push('offline')
    if (how === 'down')
      site.troubles.push(new Response('', { status: one([429, 500, 403]) }))
    if (how === 'twice')
      await Promise.all([
        s.run(syncServices({ person, asked: true })),
        s.run(syncServices({ person, asked: true })),
      ])
    else await s.sync()
    site.troubles.length = 0
    check('sync')
    vi.setSystemTime(Date.now() + 2 * HOUR)
  }
  await settle()
  done.push('undoes')
  await steps['undoes']!()
  if (!(await login.connection.connected!(person))) fail('disconnected')
  return done
}

const sorted = (of: MalThere | undefined) =>
  of && [of.status, of.progress, of.score]
