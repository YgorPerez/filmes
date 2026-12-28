// What always holds of her plays on Trakt (#4196), as `service-plays.ts` says it, whatever comes one after the other: her
// changes on each side, sends refused or with no answer, lists an hour old or cut, connections ended and made again. Each
// seed is one such life, and a failure prints its steps. `TRAKT_SEEDS=1-5000` runs others.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import {
  answerServiceStop,
  personRate,
  serviceSummary,
  unmarkEpisodes,
} from '../../src/index.ts'
import { traktPage } from '../sources/trakt-paging.ts'
import { TraktSite, type TraktPlay } from '../sources/trakt-site.ts'
import { FILM, FIRST, HARBOR, MINUTE, OTHER, useTrakt } from './trakt-scene.ts'
import { person, watched } from './two-services.ts'

const only = process.env['TRAKT_SEEDS']?.split('-').map(Number)
const STEPS = 40

const { setTimeout: realTimeout } = globalThis
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  // The pauses between two requests, and before one is tried again, take no time.
  vi.stubGlobal('setTimeout', ((run: () => void, ms = 0) =>
    realTimeout(run, ms < 5000 ? 0 : ms)) as typeof setTimeout)
})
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

const TITLES = [FILM, OTHER, FIRST] as const
type Title = (typeof TITLES)[number]
const kindOf = (title: Title) => (title === FIRST ? 'episodes' : 'movies')
const LISTS = ['history/movies', 'history/episodes', 'ratings/movies']
const FAILS: Record<string, TraktSite['answers']> = {
  missing: () => new Response(null, { status: 418 }),
  empty: () => Response.json([]),
  cut: (_list, _page, url, items) =>
    traktPage(url, items.slice(1), { count: items.length }),
}

/** What is true of one account of hers there, beside what it says. */
class Truth {
  /** The plays she made, by number. */
  readonly hers = new Set<number>()
  /** The ones an undo gave back to her. */
  readonly back = new Set<number>()
  /** The ones the Finder read while it had the watch. */
  readonly known = new Set<number>()
  /** The ones read, and all of what they say taken in. */
  readonly taken = new Set<number>()
  /** The known ones whose watch she then took out here. */
  readonly mayGo = new Set<number>()
  /** The title and date of each one there ever was of hers: another one of
   * the same is as before. */
  readonly dates = new Set<string>()
  /** The Finder's of this connection, which an undo owes. */
  readonly owed = new Set<number>()
  /** One on its way is of the connection before. */
  before = false
  land = 0
  /** It went while an undo ran, which says nothing of it. */
  apart = false
  clear = 0
  constructor(readonly site: TraktSite) {}
  ours(title: string) {
    return this.site
      .of(title)
      .filter(({ id }) => !this.hers.has(id) && !this.back.has(id))
  }
}

const live = async (seed: number, all: ReturnType<typeof useTrakt>) => {
  const random = randomOf(seed)
  const pick = <A>(from: readonly A[]) =>
    from[Math.floor(random() * from.length)]!
  // One title alone goes through more of it.
  const titles = random() < 0.6 ? [pick(TITLES)] : TITLES
  const upTo = (most: number) => Math.floor(random() * most)
  vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
  const { simkl, run, here } = all
  const accounts = [all.site, new TraktSite()].map((site) => {
    site.showOf.set(FIRST, HARBOR)
    return new Truth(site)
  })
  let account = accounts[0]!
  const { fetch: first } = all.site
  const log: string[] = []
  const wrong = (what: string): never => {
    throw new Error(`seed ${seed}: ${what}\n${log.join('\n')}`)
  }
  // Thrown inside a request, it would pass for a failure of the network.
  let fault: string | null = null
  const faulty = () => {
    if (fault !== null) wrong(fault)
  }
  let connected = false
  let onSimkl = false
  let failing = false
  let undoing = false
  let syncing = false
  Object.assign(all.site, {
    fetch: (async (input, init) => {
      const site: TraktSite = account.site
      const before = new Map(site.plays.map((play) => [play.id, play]))
      try {
        return await (site === all.site ? first : site.fetch)(input, init)
      } finally {
        if (init?.method === 'POST') settle(account, before)
        if (site.awaits && !account.land) {
          account.land = Date.now() + (1 + upTo(4)) * MINUTE
          account.apart = undoing
        }
      }
    }) satisfies typeof globalThis.fetch,
  })
  /** What a write of the Finder's did to the plays there. */
  const settle = (truth: Truth, before: ReadonlyMap<number, TraktPlay>) => {
    const { site, hers, back, mayGo, owed, dates } = truth
    const now = new Set(site.plays.map(({ id }) => id))
    for (const [id, play] of before) {
      const own = hers.has(id) || back.has(id)
      // Of a connection before this one, no undo takes it for the Finder's.
      if (own || !owed.has(id)) dates.add(`${play.imdb} ${play.at}`)
      if (now.has(id)) continue
      log.push(`    Finder removes ${play.id} ${play.imdb} ${play.at}`)
      // A sync goes on with an undo, and then sends what she changed since.
      if (own && ((undoing && !syncing) || !mayGo.has(id)))
        fault ??= `it took out her play ${id} of ${play.imdb}, of ${play.at}`
    }
    for (const play of site.plays) {
      if (before.has(play.id)) continue
      log.push(`    Finder adds ${play.id} ${play.imdb} ${play.at}`)
      const again = dates.has(`${play.imdb} ${play.at}`)
      if (undoing && again) {
        back.add(play.id)
        // It knows the one it gave back with no need of a read.
        truth.known.add(play.id)
        truth.taken.add(play.id)
      }
      if (!truth.before && !truth.apart && !undoing && !again) owed.add(play.id)
      if (truth.ours(play.imdb).length > 1)
        fault ??= `it added a second play of ${play.imdb}`
    }
  }
  const later = (minutes: number) => {
    all.later(minutes)
    for (const truth of accounts) {
      if (truth.land && Date.now() >= truth.land) {
        truth.land = 0
        const before = new Map(truth.site.plays.map((one) => [one.id, one]))
        truth.site.land()
        settle(truth, before)
        truth.before = false
        truth.apart = false
      }
      if (truth.clear && Date.now() >= truth.clear) {
        truth.clear = 0
        truth.site.clears()
      }
    }
  }
  /** What she took out here with nothing newer anywhere, and what she has here
   * and took out nowhere. */
  const out = new Set<string>()
  const has = new Set<string>()
  /** What she took out there, or watched on Simkl, that no read has told. */
  const untold = new Map<string, number>()
  const stayed = new Set<string>()
  const check = () => {
    faulty()
    const now = here()
    for (const title of out)
      if (now.has(title)) wrong(`${title} is back here, and she took it out`)
    for (const title of has)
      if (!now.has(title)) wrong(`${title} is gone from here`)
  }
  /** An undo ended: what is there of the Finder's, it counts. The next one
   * says nothing of that. */
  const undone = async () => {
    const stayed = (await all.summary()).undo?.stayed ?? 0
    const { site, owed, mayGo } = account
    // One she took out here since is hers to take out, and a sync tries again.
    const stays = site.plays.filter(({ id }) => owed.has(id) && !mayGo.has(id))
    if (stays.length > stayed)
      wrong(`the undo says ${stayed} stay, and ${stays.length} do`)
    owed.clear()
  }
  const sync = async () => {
    undoing = connected && ((await all.summary()).undo?.running ?? false)
    syncing = true
    await all.sync()
    // While one runs, not all that it reads is taken in.
    const runs = connected && ((await all.summary()).undo?.running ?? false)
    if (undoing && !runs) await undone()
    undoing = false
    syncing = false
    const { site, known, taken } = account
    const now = here()
    for (const { id, imdb } of site.plays)
      if (connected && site.told.has(id) && now.has(imdb)) {
        known.add(id)
        if (!runs) taken.add(id)
      }
    if (connected && !failing)
      for (const [title, since] of untold)
        if (Date.now() > since + 61 * MINUTE) untold.delete(title)
    check()
  }
  let minute = 0
  /** A second of its own, on a day no title came out near. */
  const dayOf = (kind: 'before' | 'after') =>
    new Date(
      Date.parse(
        kind === 'before' ? '2017-02-01T20:00:07Z' : '2026-11-05T20:00:07Z',
      ) +
        ++minute * 17 * MINUTE,
    ).toISOString()
  /** She has it from elsewhere by now, so it may come here. */
  const arrives = (title: Title) => out.delete(title)
  const connects = (to: Truth) => {
    account = to
    all.connects()
    connected = true
    // The first read brings what is there, whatever she takes out before it.
    for (const title of TITLES) {
      arrives(title)
      untold.set(title, Date.now())
    }
  }
  const leaves = async () => {
    connected = false
    // What an account brought stays hers without it, and one more is no way
    // to take that out.
    for (const title of here()) stayed.add(title)
    await all.disconnects()
    for (const truth of accounts) {
      for (const set of [truth.known, truth.taken, truth.mayGo, truth.owed])
        set.clear()
      truth.before = truth.site.awaits
    }
  }
  /** Too much gone at once stops a service, until she says what it was. */
  const answers = async (answer: 'confirm' | 'keep') => {
    for (const service of ['simkl', 'trakt'] as const) {
      const { stopped } = await run(serviceSummary({ person, service }))
      if (!stopped) continue
      log.push(`      ${service} ${answer}`)
      await run(
        answerServiceStop({ person, service, stop: stopped.id, answer }),
      )
    }
  }
  const steps: Record<string, () => unknown> = {
    marks: async () => {
      const title = pick(titles)
      const on = pick([null, '2026-10-02', '2026-09-14', '2026-11-19'])
      log.push(`      ${title} ${on}`)
      if (title === FIRST) await all.marks([title], on)
      else await all.sees(title, on)
      out.delete(title)
      if (!untold.has(title)) has.add(title)
      for (const { mayGo, site } of accounts)
        for (const { id } of site.of(title)) mayGo.delete(id)
    },
    unmarks: async () => {
      const mine = titles.filter((title) => here().has(title))
      if (mine.length === 0) return
      const title = pick(mine)
      log.push(`      ${title}`)
      if (title === FIRST)
        await run(unmarkEpisodes({ person, episodes: [title] }))
      else
        try {
          await all.unsees(title)
        } catch (error) {
          // A film that came from a service has no way out on its page.
          if (!String(error).includes('seen_elsewhere')) throw error
          log.push('      not from here')
          return
        }
      has.delete(title)
      for (const { site, known, mayGo } of accounts)
        for (const { id } of site.of(title)) if (known.has(id)) mayGo.add(id)
      // One the Finder has not read may be a newer watch.
      const { site, hers, taken } = account
      if (
        !stayed.has(title) &&
        !untold.has(title) &&
        (!connected ||
          site.of(title).every(({ id }) => !hers.has(id) || taken.has(id)))
      )
        out.add(title)
    },
    rates: async () => {
      const film = pick([FILM, OTHER])
      log.push(`      ${film}`)
      await run(
        personRate({ person, ratings: [{ film, rating: 1 + upTo(10) }] }),
      )
      // A film with a Nota is a watched one.
      out.delete(film)
    },
    'Trakt: adds a play': () => {
      const title =
        out.size > 0 && random() < 0.7
          ? (pick([...out]) as Title)
          : pick(titles)
      const { site, hers } = account
      const play = site.watch(
        kindOf(title),
        title,
        dayOf(pick(['before', 'before', 'after'])),
      )
      hers.add(play.id)
      log.push(`      ${play.id} ${title} ${play.at}`)
      if (connected) arrives(title)
    },
    'Trakt: removes a play': () => {
      const { site } = account
      if (site.plays.length === 0) return
      const { id, imdb } = pick(site.plays)
      log.push(`      ${id} ${imdb}`)
      site.plays = site.plays.filter((play) => play.id !== id)
      has.delete(imdb)
      untold.set(imdb, Date.now())
    },
    'Trakt: replaces the plays': () => {
      const { site, hers } = account
      if (site.plays.length === 0) return
      const { imdb, kind } = pick(site.plays)
      site.plays = site.plays.filter((play) => play.imdb !== imdb)
      const play = site.watch(kind, imdb, dayOf(pick(['before', 'after'])))
      hers.add(play.id)
      log.push(`      ${play.id} ${imdb} ${play.at}`)
      has.delete(imdb)
      untold.set(imdb, Date.now())
      arrives(imdb as Title)
    },
    'Trakt: refuses a request': () => {
      const path = pick(['history', 'history', 'history/remove', 'ratings'])
      const status = pick([429, 503, 422])
      log.push(`      ${path} ${status}`)
      account.site.refuses = (asked) => (asked === path ? status : null)
    },
    'Trakt: takes all again': () => {
      for (const { site } of accounts) {
        site.refuses = null
        site.answers = () => undefined
      }
      failing = false
    },
    'Trakt: loses an answer': () => {
      const how = pick(['before', 'after', 'late'] as const)
      log.push(`      ${how}`)
      account.site.loses = how
    },
    'Trakt: answers as before for a while': () => {
      if (account.clear) return
      const minutes = 1 + upTo(59)
      const lists = random() < 0.6 ? undefined : [pick(LISTS)]
      log.push(`      ${minutes} min ${lists?.join(' ') ?? 'all'}`)
      account.site.caches(lists)
      account.clear = Date.now() + minutes * MINUTE
    },
    'Trakt: fails a list': () => {
      const [list, how] = [pick(LISTS), pick(Object.keys(FAILS))]
      log.push(`      ${list} ${how}`)
      account.site.answers = (asked, ...rest) =>
        asked === list ? FAILS[how]!(asked, ...rest) : undefined
      failing = true
    },
    'connects or not': () => (connected ? leaves() : connects(pick(accounts))),
    'connects again': async () => {
      if (connected) await leaves()
      connects(random() < 0.7 ? account : pick(accounts))
    },
    'Simkl: watches a film': () => {
      if (!onSimkl) return steps['connects Simkl']!()
      const title = pick(titles)
      if (title === FIRST) return
      log.push(`      ${title}`)
      simkl.does(person, watched(title, dayOf('after')))
      untold.set(title, Date.now())
      arrives(title)
      return undefined
    },
    'connects Simkl': () => {
      if (!onSimkl) simkl.connect(person)
      onSimkl = true
      for (const title of [FILM, OTHER]) arrives(title)
    },
    undo: async () => {
      if (connected && (await all.undo()).status === 'undone') await undone()
    },
    'answers the question': () => answers(random() < 0.5 ? 'confirm' : 'keep'),
    'a few minutes': () => later(1 + upTo(20)),
    'an hour': () => later(61),
    'some days': () => later(60 * 24 * (1 + upTo(5))),
    'the clock steps back': () => all.later(-(1 + upTo(3))),
  }
  const step = async (name: string) => {
    log.push(`${new Date().toISOString().slice(5, 16)} ${name}`)
    undoing = name === 'undo'
    await steps[name]!()
    undoing = false
    faulty()
  }
  await all.disconnects()
  await step(random() < 0.5 ? 'connects or not' : 'connects Simkl')
  const names = [
    ...Object.keys(steps),
    // The ones that make a history come more often.
    'marks',
    'marks',
    'unmarks',
    'unmarks',
    'unmarks',
    'Trakt: adds a play',
    'Trakt: adds a play',
    'a few minutes',
    'a few minutes',
    'an hour',
    'Trakt: takes all again',
  ]
  return {
    all,
    log,
    wrong,
    step,
    answers,
    sync,
    later,
    random,
    account: () => account,
    isConnected: () => connected,
    names,
    pick,
  }
}

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i)
// 137 and 243 are of #4898, and 436 is one that needs `stayed`.
const seeds = only
  ? range(only[0]!, only[1]!)
  : [...range(1, 24), 137, 243, 436]

test.each(seeds)('her plays are safe, seed %i', async (seed) => {
  const life = await live(seed, useTrakt())
  const { step, sync, answers, log, random, pick, names, later, all } = life
  for (let i = 0; i < STEPS; i++) {
    await step(pick(names))
    if (random() < 0.6) {
      log.push('  sync')
      await sync()
    }
  }
  // All of it settles once Trakt answers again.
  await step('Trakt: takes all again')
  if (!life.isConnected()) await step('connects again')
  life.account().site.loses = null
  const settles = async () => {
    for (let i = 0; i < 3; i++) {
      later(6 * 61)
      await answers('confirm')
      log.push('  sync')
      await sync()
    }
  }
  await settles()
  await step('undo')
  await settles()
  expect((await all.summary()).undo?.running ?? false).toBe(false)
})
