import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, vi } from 'vite-plus/test'
import {
  personRate,
  personRatingsOf,
  personSeen,
  type ServiceConnection,
} from '../../src/index.ts'
import type { useAnime } from '../anime-shows.ts'
import { FakeService } from '../sources/fake-service.ts'
import { aniListScene } from './anilist-scene.ts'
import { liveOf, person } from './two-services.ts'

// Many films of hers on AniList and on Simkl (#4198), for an undo that takes more than one request.

const DAY_MS = 86_400_000

/** That many films, each with its place in the anime map. */
export const manyMapped = (
  anime: ReturnType<typeof useAnime>,
  count: number,
  /** Shows of one season with that many, and not films. */
  episodes?: number,
) => {
  const films = Array.from({ length: count }, (_, n) => ({
    id: `tt88${String(n).padStart(5, '0')}`,
    there: 880_000 + n,
  }))
  const path = join(anime.recordings, 'anime', 'mappings.json')
  const map = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
  for (const { id, there } of films) {
    anime.add(id, episodes === undefined ? undefined : [episodes])
    const own =
      episodes === undefined ? `imdb_movie:${id}` : `imdb_show:${id}:s1`
    const range = episodes === undefined ? '1' : `1-${episodes}`
    const names = [`anilist:${there}`, own, `mal:${there}`]
    for (const from of [`anilist:${there}`, `mal:${there}`])
      map[from] = Object.fromEntries(
        names
          .filter((name) => name !== from)
          .map((to) => [to, { [range]: range }]),
      )
  }
  writeFileSync(path, JSON.stringify(map))
  const lists = join(anime.recordings, 'anime', 'anime-lists.json')
  const known = JSON.parse(readFileSync(lists, 'utf8')) as unknown[]
  const listed = films.map(({ id, there }) => ({
    type: episodes === undefined ? 'MOVIE' : 'TV',
    anidb_id: there,
    anilist_id: there,
    mal_id: there,
    kitsu_id: there,
    imdb_id: [id],
  }))
  writeFileSync(lists, JSON.stringify([...known, ...listed]))
  return films
}

export const filmThere = ({ there }: { readonly there: number }) => ({
  id: there,
  idMal: there,
  episodes: 1,
  format: 'MOVIE',
})

/** The process dies as the Finder asks the app for something of her connection
 * for the `at`th time from now on: before each request, and before and after
 * each thing it keeps. The answer brings it back, and says whether it died. */
export const diesAt = (
  logins: { connection: ServiceConnection; running: string | null },
  at: number,
) => {
  const { connection } = logins
  let calls = 0
  let isDead = false
  const methods = ['accessToken', 'lastSync', 'stageSync'] as const
  const were = methods.map((name) => [name, connection[name]] as const)
  for (const [name, was] of were)
    Object.assign(connection, {
      [name]: async (...args: never[]) => {
        if (++calls === at) isDead = true
        if (isDead) throw new Error('the process died')
        return (was as (...args: never[]) => unknown)(...args)
      },
    })
  return () => {
    Object.assign(connection, Object.fromEntries(were))
    logins.running = null
    return isDead
  }
}

/** `count` films planned on AniList; each got a 6 here, and then the first
 * `edited` ones a 63 there and a 9 here. */
export const manyFilms = async (
  anime: ReturnType<typeof useAnime>,
  {
    count,
    edited = count,
    isSeen = false,
  }: {
    count: number
    edited?: number
    /** She has seen them here, on a day, before the first Nota. */
    isSeen?: boolean
  },
) => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-01T10:00:00Z'))
  const films = manyMapped(anime, count)
  const simkl = new FakeService({
    id: 'simkl',
    numbers: ['mal'],
    sinceCursor: false,
  }).connect(person)
  const scene = await aniListScene(anime, { others: [liveOf(simkl)] })
  const { site, today, run, sync, undo } = scene
  site.scoreFormat = 'POINT_100'
  site.knows(...films.map(filmThere))
  const passes = (ms: number) => {
    vi.setSystemTime(Date.now() + ms)
    today(new Date().toISOString().slice(0, 10))
    site.runUntil(Date.now())
  }
  const nextDay = () => passes(DAY_MS)
  const rate = (some: typeof films, rating: number) =>
    run(
      personRate({
        person,
        ratings: some.map(({ id }) => ({ film: id, rating })),
      }),
    )
  const hers = films.slice(0, edited)
  nextDay()
  for (const { there } of films) site.put(there, { status: 'PLANNING' })
  await sync()
  nextDay()
  if (isSeen)
    for (const { id: film } of films)
      await run(personSeen({ person, film, watched: '2026-10-02' }))
  await rate(films, 6)
  await sync()
  if (edited > 0) {
    nextDay()
    for (const { there } of hers) site.put(there, { score: 63 })
    await sync()
    nextDay()
    await rate(hers, 9)
    await sync()
  }
  nextDay()
  /** How many titles have each: here, on Simkl and on AniList. */
  const now = async () => {
    const here = await run(
      personRatingsOf({ person, films: films.map(({ id }) => id) }),
    )
    const onSimkl = new Map(
      simkl
        .list(person)
        .flatMap((one) =>
          one.change === 'rated' ? [[one.title.ids.mal, one.rating]] : [],
        ),
    )
    const count: Record<string, number> = {}
    for (const { id, there } of films) {
      const entry = site.of(there)
      const is = `${here[id]} ${onSimkl.get(String(there))} ${entry?.score} ${entry?.status}`
      count[is] = (count[is] ?? 0) + 1
    }
    return count
  }
  /** All of it is undone, and her Notas here are the ones she gave. */
  const isRight = async () => {
    const rest = count - edited
    const all = {
      ...(edited > 0 && { '9 9 63 PLANNING': edited }),
      ...(rest > 0 && { '6 6 0 PLANNING': rest }),
    }
    expect(await now()).toEqual(all)
    const { undo: over } = await scene.summary()
    expect(over?.running ?? false).toBe(false)
    expect(over?.stayed ?? 0).toBe(0)
    for (let i = 0; i < 2; i++) {
      nextDay()
      await sync()
    }
    expect(await now()).toEqual(all)
  }
  return {
    ...scene,
    dies: (at: number) => diesAt(scene.logins, at),
    films,
    simkl,
    passes,
    nextDay,
    now,
    rate,
    isRight,
    /** Goes on with the undo until it is over; how many tries it took. */
    ends: async () => {
      for (let tries = 0; tries < 12; tries++) {
        const undone = await undo()
        if (undone.status !== 'running') return tries
        passes(3 * 60_000)
      }
      throw new Error('the undo does not end')
    },
  }
}
