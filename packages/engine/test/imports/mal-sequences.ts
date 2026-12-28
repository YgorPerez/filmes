// The Finder never costs her anything on MyAnimeList (#4199): random sequences, by a fixed seed, of what she does in the
// Finder, there (`MalSite`), on Simkl (`FakeService`) and with new files, with writes refused or whose answer is lost, and undos.
// A failure prints the steps that led to it.
import { onTestFinished, vi } from 'vite-plus/test'
import {
  forgetService,
  importAnimeFile,
  personEdit,
  syncServices,
  type ServiceChange,
} from '../../src/index.ts'
import { NARUTO, type useAnime } from '../anime-shows.ts'
import { FakeService } from '../sources/fake-service.ts'
import type { MalStatus, MalThere, Trouble } from '../sources/mal-site.ts'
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
const EIGHT = [1, 2, 3, 4, 5, 6, 7, 8]
const SIX = EIGHT.slice(0, 6)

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
  /** The ones she said are not there. */
  const said = new Set<number>()
  /** Her last export. */
  let last = new Map<number, MalThere>()
  /** What the Finder wrote and an older file takes back: it may be hers from
   * there on, and an undo may leave it. */
  const either = new Map<number, Partial<MalThere>>()
  const isHers = (id: number, field: keyof MalThere, is: MalThere) =>
    is[field] === hers.get(id)?.[field] || is[field] === either.get(id)?.[field]
  const done: string[] = []
  const fail = (...what: unknown[]) => {
    throw new Error(JSON.stringify([seed, done, what]))
  }

  const summary = async () => {
    const { undo, sends } = await s.summary()
    return { undo, sends: sends! }
  }
  /** Pausado or Larguei, as the Finder shows it. */
  const halted = () => {
    const path = `show-states/${person}.json`
    const { docs } = s.fixture
    if (!docs.list('show-states').includes(path)) return null
    const marks = JSON.parse(docs.read(path)) as {
      show: string
      state: 'paused' | 'left'
    }[]
    const mark = marks.find(({ show }) => show === NARUTO)
    return mark
      ? ({ paused: 'on_hold', left: 'dropped' } as const)[mark.state]
      : null
  }
  /** Of what went since the last time. An undo has its own rule. */
  const checkSent = async (when: string) => {
    for (const id of site.created.splice(0))
      if (!said.delete(id)) fail(when, id, 'created without her word')
    for (const id of site.unscored.splice(0))
      fail(when, id, 'created with a Nota of 0')
    const seen = s.seen()
    for (const { id, from, to } of site.rose.splice(0)) {
      const part = PARTS.find(({ there }) => there === id)
      for (let n = from + 1; part && n <= to; n++)
        if (!seen.has(part.id(n))) fail(when, id, 'counted one not seen', n, to)
    }
    const state = halted()
    for (const id of site.restated.splice(0))
      if (id === SHOW && state && s.site.list.get(id)?.status !== state)
        fail(when, id, 'repeated a state of hers')
    for (const one of s.sent()) {
      const id = Number(one.split(' ')[0])
      const form = new URLSearchParams(one.split(' ')[1])
      const film = id === FILM ? SPIRITED : id === SHOW ? NARUTO : null
      const score = form.get('score')
      if (score !== null && film) {
        const given = s.given(film)
        if (score === '0' && given.length > 0)
          fail(when, id, 'took out a Nota the Finder shows', given)
        if (score !== '0' && given.length === 0)
          fail(when, id, 'a Nota nobody gave', score)
      }
      const status = form.get('status')
      if (id === SHOW && state && status && status !== state)
        if (status !== hers.get(id)?.status)
          fail(when, id, 'a state of nobody', status, state)
    }
  }
  const check = async (when: string) => {
    await checkSent(when)
    for (const [id, own] of hers) {
      const is = site.list.get(id)
      if (!is) return fail(when, id, 'gone', own)
      if (is.progress < own.progress) fail(when, id, 'lower', is, own)
      if (!rated.has(id) && !isHers(id, 'score', is))
        fail(when, id, 'score', is, own)
      if (unknown.has(id) && JSON.stringify(is) !== JSON.stringify(own))
        fail(when, id, 'was not known', is, own)
    }
  }
  /** Syncs until nothing more goes. */
  const settle = async () => {
    for (let i = 0; i < 2; i++) {
      await s.sync()
      await checkSent('settled')
    }
    await check('settled')
    await s.sync()
    if (site.sent.length > 0) fail('back and forth', s.sent())
  }
  const bring = () =>
    s.file(
      row(1772, 'plan_to_watch'),
      ...[...last].map(([id, { status, progress, score }]) =>
        row(id, status, progress, score),
      ),
    )
  /** She does something there and brings the file of it. */
  const inFile = async (change: () => void) => {
    await settle()
    // One that got no answer and then was refused: the Finder does not know
    // which of its own values is there, and takes the file's as hers.
    for (const { id, known, out } of s.record()?.entries ?? []) {
      const is = site.list.get(id)
      if (out === 'refused' && is && known?.progress !== is.progress)
        either.set(id, { ...is })
    }
    change()
    unknown.clear()
    last = new Map(site.list)
    await bring()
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
    const maybe = either.get(id)
    for (const field of FIELDS)
      if (next[field] !== is?.[field]) delete maybe?.[field]
    const scored = change.score !== undefined && next.score !== is?.score
    // A Nota given here goes again after a file with none.
    const film = id === FILM ? SPIRITED : id === SHOW ? NARUTO : null
    if (scored && !(next.score === 0 && film && s.given(film).length > 0))
      rated.delete(id)
    // What the Finder created and she then changed is hers, all of it.
    if (!own) hers.set(id, { ...next })
    else {
      const moved = next.progress !== is?.progress
      hers.set(id, {
        score: scored ? next.score : own.score,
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
      const { there, show, id } = one(PARTS)
      const next = Math.min(7, (site.list.get(there)?.progress ?? 0) + 1)
      const from = one([1, 2, 4, next, next])
      return s.mark(show, [id(from), id(from + 1)], '2026-10-30')
    },
    'unmarks an episode': () => s.unmark(one(PARTS).id(one(SIX))),
    'unmarks the last ones': () => {
      const { id } = one(PARTS)
      const from = one([1, 2, 3, 4])
      return s.unmark(...EIGHT.slice(from - 1).map(id))
    },
    'sees the film': () => s.see(SPIRITED),
    'rates the film': () => {
      rated.add(FILM)
      return s.rate(SPIRITED, one([3, 5, 7, 8]))
    },
    // An entry of hers with nothing in it, and nothing of the title here.
    'begins it there, and not here': async () => {
      await s.unmark(...EIGHT.map(naruto))
      await s.state(NARUTO, null)
      await s.engine.run(
        personEdit({ person, kind: 'seen', id: NARUTO, rating: null }),
      )
      rated.add(SHOW)
      await inFile(() =>
        onMal(SHOW, { status: 'watching', progress: 0, score: 0 }),
      )
      await s.mark(NARUTO, [naruto(1)], '2026-10-30')
      await s.sync()
      await checkSent('sync')
      await s.unmark(naruto(1))
    },
    'rates the show': () => {
      rated.add(SHOW)
      return s.rate(NARUTO, one([3, 5, 7, 8]))
    },
    // From three on, the Finder calculates a Nota that nobody gave.
    'rates episodes': async () => {
      const seen = site.list.get(SHOW)?.progress ?? 0
      const last = Math.max(3, Math.min(7, seen))
      await s.rateEpisodes(
        NARUTO,
        [last - 2, last - 1, last].map(naruto),
        one([2, 8]),
      )
    },
    'removes a Nota': async () => {
      const [id, film] = one([
        [FILM, SPIRITED],
        [SHOW, NARUTO],
      ] as const)
      const { exitCode } = await s.engine.run(
        personEdit({ person, kind: 'seen', id: film, rating: null }),
      )
      // With none of her own, there is nothing to take out.
      if (exitCode === 0) rated.add(id)
    },
    // Her own goes, and the one of her file is left.
    'rates over her file': async () => {
      await inFile(() => onMal(SHOW, { score: one([4, 8]) }))
      rated.add(SHOW)
      await s.rate(NARUTO, 6)
      await s.sync()
      await checkSent('sync')
      await s.engine.run(
        personEdit({ person, kind: 'seen', id: NARUTO, rating: null }),
      )
    },
    'pauses the show': () => s.state(NARUTO, one(['paused', 'left'])),
    // One stopped state here and another there, and then more episodes.
    'stops it otherwise there': async () => {
      await s.state(NARUTO, 'paused')
      await inFile(() => onMal(SHOW, { status: 'dropped' }))
      const at = site.list.get(SHOW)!.progress
      if (at < 7) await s.mark(NARUTO, [naruto(at + 1)], '2026-10-30')
    },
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
    'Simkl: pauses': () =>
      simkl.does(person, {
        change: 'state',
        title: simklTitle(SHOW),
        state: 'paused',
        at: now(),
      }),
    'Simkl: leaves': async () => {
      // A state only Simkl says, which leaves with it.
      if (random() < 0.5) {
        await s.state(NARUTO, null)
        await settle()
        await steps['Simkl: pauses']!()
      }
      await settle()
      simkl.disconnect(person)
      await s.run(forgetService({ person, service: 'simkl' }))
      await s.sync()
      if (site.sent.length > 0) fail('sent for a lost service', s.sent())
      simkl.connect(person)
    },
    // It leaves in the middle of a send, or with a write still open.
    'Simkl: leaves as it goes': async () => {
      await inFile(() => {
        for (const id of [FILM, SHOW])
          if (!site.list.has(id))
            onMal(id, { status: 'plan_to_watch', progress: 0, score: 0 })
      })
      await settle()
      const next = Math.min(8, (site.list.get(SHOW)?.progress ?? 0) + 1)
      const at = now()
      const film = { ...simklTitle(FILM), kind: 'film' } as const
      simkl.does(
        person,
        { change: 'rated', title: simklTitle(SHOW), rating: one([4, 9]), at },
        { change: 'watched', title: simklTitle(SHOW, next), at },
        { change: 'watched', title: film, at },
        { change: 'rated', title: film, rating: one([4, 9]), at },
      )
      rated.add(SHOW).add(FILM)
      const leave = async () => {
        simkl.disconnect(person)
        await s.run(forgetService({ person, service: 'simkl' }))
      }
      const nth = one([1, 1, 1, 2])
      const how = one([
        'at once',
        'at once',
        'at once',
        'lost',
        'offline',
        'down',
      ])
      let requests = 0
      site.onRequest = async () => {
        if (++requests !== nth) return
        if (how === 'at once') await leave()
        else if (how === 'down')
          site.troubles.push(new Response('', { status: 503 }))
        else site.troubles.push(how as Trouble)
      }
      await s.sync()
      site.onRequest = null
      site.troubles.length = 0
      if (how !== 'at once' || requests < nth) await leave()
      vi.setSystemTime(Date.now() + 2 * HOUR)
      let then = new Map(site.list)
      for (let i = 0; i < 3; i++) {
        await s.sync()
        for (const [id, was] of then) {
          const is = site.list.get(id)
          if (!is || is.progress < was.progress || (was.score && !is.score))
            fail('took out what a lost service brought', id, was, is)
        }
        then = new Map(site.list)
      }
      // Only the one on its way as she disconnected gets there.
      if (how === 'at once' && requests >= nth && site.sent.length > nth)
        fail('sent what a lost service brought', s.sent())
      // What it brought may go with none of it left here.
      s.sent()
      site.unscored.length = 0
      site.restated.length = 0
      site.rose.length = 0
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
    'file: went back': () =>
      inFile(() => {
        const { there } = one(PARTS)
        const at = site.list.get(there)?.progress ?? 0
        if (at > 1) onMal(there, { progress: at - one([1, at - 1]) })
      }),
    'file: an older one': async () => {
      await settle()
      // One with what the Finder wrote and changed since, or took out, says it
      // was she: nobody can tell.
      for (const [id, was] of last) {
        const [is, own] = [site.list.get(id), hers.get(id)]
        for (const field of FIELDS)
          if (was[field] !== is?.[field] && was[field] !== own?.[field]) return
      }
      for (const id of last.keys()) either.set(id, { ...site.list.get(id) })
      await bring()
      // One the Finder created and the file does not have may be hers.
      for (const [id, is] of site.list)
        if (!last.has(id) && !hers.has(id)) {
          hers.set(id, { ...is })
          unknown.add(id)
        }
    },
    'file: manga': async () => {
      const before = s.record()
      const load = importAnimeFile({
        person,
        content: Buffer.from('<myanimelist><manga/></myanimelist>'),
      })
      const { exitCode } = await s.engine.run(load)
      if (exitCode === 0) fail('took a manga list')
      if (JSON.stringify(before) !== JSON.stringify(s.record()))
        fail('a manga list changed the record')
    },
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
        said.delete(id)
        rated.add(id)
      }),
    'there: adds one': () => {
      const id = one([SHOW, THIRD[1], FILM])
      if (site.list.has(id) || said.has(id)) return
      onMal(id, { progress: 1, score: 7, status: 'on_hold' })
      unknown.add(id)
    },
    answers: async () => {
      const { asks } = (await summary()).sends
      // She answers of what she knows not to be there.
      const free = asks.map(({ id }) => id).filter((id) => !site.list.has(id))
      const create = one([true, true, true, false])
      if (free.length > 0) await s.answer(create, free)
      if (create) for (const id of free) said.add(id)
    },
    undoes: async () => {
      await settle()
      const { undo } = await summary()
      if (!undo) return
      // It takes no write for a while, and the undo is asked for right then.
      if (random() < 0.3) {
        await steps['marks episodes']!()
        for (const id of [SHOW, THIRD[1], FILM]) site.unknown.add(id)
        await s.sync()
        site.unknown.clear()
      }
      // A file comes while nothing of the undo got there: it is from before.
      const isCut =
        random() < 0.4 &&
        // With one new to the Finder, more of what she saw may go.
        unknown.size === 0 &&
        [...site.list.keys()].every((id) => hers.has(id))
      if (isCut) site.troubles.push('offline', 'offline', 'offline')
      else if (random() < 0.4)
        site.troubles.push(one(['lost', 'offline'] as const))
      await s.undo()
      site.troubles.length = 0
      if (isCut) {
        last = new Map(site.list)
        await bring()
      }
      await s.sync()
      if ((await summary()).undo?.running) fail('undo does not end')
      for (const id of new Set([...hers.keys(), ...site.list.keys()])) {
        const [is, own] = [site.list.get(id), hers.get(id)]
        if (!is || !own || !FIELDS.every((field) => isHers(id, field, is)))
          fail('undo', id, is, own)
        hers.set(id, { ...is! })
      }
      either.clear()
      rated.clear()
      said.clear()
      s.sent()
      site.unscored.length = 0
      site.restated.length = 0
      site.rose.length = 0
      await s.sync()
      // A file from before may have brought back episodes she took out here.
      if (!isCut && site.sent.length > 0) fail('sent after an undo', s.sent())
    },
  }
  await inFile(() => {
    if (random() < 0.6) onMal(SHOW, { progress: one([0, 2, 5]), score: 9 })
    if (random() < 0.4) onMal(THIRD[1], { progress: 3, status: 'on_hold' })
  })
  // Some of the steps in each sequence: the same few meet more often.
  const names = Object.keys(steps).filter(
    (name) => name === 'answers' || random() < 0.35,
  )
  for (let i = 0; i < 18; i++) {
    const name = one(names)
    done.push(name)
    await steps[name]!()
    vi.setSystemTime(Date.now() + one([2, 2, 5, 30]) * HOUR)
    if (random() < 0.5) continue
    const how = one(['', '', 'lost', 'offline', 'down', 'twice', 'refused'])
    done.push(`sync ${how}`)
    if (how === 'lost') site.troubles.push('lost', 'offline', 'offline')
    if (how === 'offline') site.troubles.push('offline')
    if (how === 'down')
      site.troubles.push(new Response('', { status: one([429, 500, 403]) }))
    // It takes no entry of any of them for a while.
    if (how === 'refused')
      for (const id of [SHOW, THIRD[1], FILM]) site.unknown.add(id)
    if (how === 'twice')
      await Promise.all([
        s.run(syncServices({ person, asked: true })),
        s.run(syncServices({ person, asked: true })),
      ])
    else await s.sync()
    site.troubles.length = 0
    site.unknown.clear()
    await check('sync')
    vi.setSystemTime(Date.now() + 2 * HOUR)
  }
  await settle()
  done.push('undoes')
  await steps['undoes']!()
  if (!(await login.connection.connected!(person))) fail('disconnected')
  return done
}

const FIELDS = ['status', 'progress', 'score'] as const
const sorted = (of: MalThere | undefined) =>
  of && [of.status, of.progress, of.score]
