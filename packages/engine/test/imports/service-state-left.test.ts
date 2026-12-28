// A Pausado that leaves the Finder with the service that said it (#4199), with her AniList and her Kitsu both connected, by
// their APIs in memory: it is no removal of hers, so the other account keeps it, and a file of hers may still say it.
import { expect, test } from 'vite-plus/test'
import {
  AniListGate,
  aniListService,
  forgetService,
  kitsuService,
  showStates,
  undoServiceSends,
} from '../../src/index.ts'
import { NARUTO, useAnime } from '../anime-shows.ts'
import { AniListLogins } from '../sources/anilist-logins.ts'
import { AniListSite } from '../sources/anilist-site.ts'
import { KitsuLogins } from '../sources/kitsu-logins.ts'
import { KitsuSite } from '../sources/kitsu-site.ts'
import { malScene, person, row, SHOW } from './mal-scene.ts'

const KITSU = 11
const PAUSED = { anilist: 'PAUSED', kitsu: 'on_hold' } as const
const GOING = { anilist: 'CURRENT', kitsu: 'current' } as const
type Read = keyof typeof PAUSED
const other = (id: Read): Read => (id === 'anilist' ? 'kitsu' : 'anilist')

/** She paused Naruto on `first`, has it going on the other one, and the Finder
 * has sent the pause there. */
const useBoth = async (anime: ReturnType<typeof useAnime>, first: Read) => {
  const aniList = new AniListSite()
  aniList.knows({ id: SHOW, idMal: SHOW, episodes: 220, title: 'Naruto' })
  const kitsu = new KitsuSite().knows({
    id: KITSU,
    title: 'Naruto',
    episodes: 220,
    ageRating: 'PG',
    mappings: { 'myanimelist/anime': String(SHOW) },
  })
  const logins = {
    anilist: new AniListLogins(aniList, person),
    kitsu: new KitsuLogins(kitsu, person),
  }
  const s = await malScene(anime, {
    others: [
      aniListService(logins.anilist.connection, new AniListGate(0)),
      kitsuService(logins.kitsu.connection, 0),
    ],
    sites: { 'graphql.anilist.co': aniList.fetch, 'kitsu.app': kitsu.fetch },
  })
  const put = {
    anilist: (status: 'PAUSED' | 'CURRENT') =>
      aniList.put(SHOW, { status, progress: 3 }),
    kitsu: (status: 'on_hold' | 'current') =>
      kitsu.put(KITSU, { status, progress: 3 }),
  }
  put.anilist(GOING.anilist)
  put.kitsu(GOING.kitsu)
  await s.sync()
  kitsu.runUntil(Date.now() + 1000)
  if (first === 'anilist') put.anilist(PAUSED.anilist)
  else put.kitsu(PAUSED.kitsu)
  await s.sync()
  const there = (id: Read) =>
    id === 'anilist' ? aniList.of(SHOW)?.status : kitsu.of(KITSU)?.status
  const mark = async () => (await s.run(showStates({ person }))) as unknown
  expect(there(other(first))).toBe(PAUSED[other(first)])
  expect(JSON.stringify(await mark())).toContain('paused')
  return {
    ...s,
    there,
    paused: async () => JSON.stringify(await mark()).includes('paused'),
    written: () => [...aniList.sent.splice(0), ...kitsu.written.splice(0)],
    remove: (id: Read) =>
      id === 'anilist' ? aniList.remove(SHOW) : kitsu.remove(KITSU),
    undoOf: (service: Read) => s.run(undoServiceSends({ person, service })),
    leave: async (service: Read) => {
      logins[service].people.delete(person)
      await s.run(forgetService({ person, service }))
    },
  }
}

const EACH = ['anilist', 'kitsu'] as const

test.each(EACH)(
  'she disconnects %s, which said it: the other one keeps the pause, and so does the Finder',
  async (first) => {
    const s = await useBoth(useAnime(), first)
    s.written()
    await s.leave(first)
    await s.sync()
    await s.sync()
    expect(s.written()).toEqual([])
    expect(s.there(other(first))).toBe(PAUSED[other(first)])
    expect(await s.paused()).toBe(true)
    // Her next edit is one as ever.
    await s.state(NARUTO, null)
    await s.sync()
    expect(s.there(other(first))).toBe(GOING[other(first)])
  },
)

test.each(EACH)(
  'she disconnects %s and her MyAnimeList file says it too: it stays, and nothing goes to any list',
  async (first) => {
    const s = await useBoth(useAnime(), first)
    s.site.put(SHOW, 'on_hold', 3)
    await s.file(row(SHOW, 'on_hold', 3))
    await s.sync()
    s.written()
    s.sent()
    await s.leave(first)
    expect(await s.paused()).toBe(true)
    await s.sync()
    expect(await s.paused()).toBe(true)
    expect(s.written()).toEqual([])
    expect(s.sent()).toEqual([])
  },
)

test.each(EACH)(
  'the undo on the other one still puts back what it had, after she disconnects %s',
  async (first) => {
    const s = await useBoth(useAnime(), first)
    await s.leave(first)
    await s.undoOf(other(first))
    await s.sync()
    expect(s.there(other(first))).toBe(GOING[other(first)])
    s.written()
    await s.sync()
    expect(s.written()).toEqual([])
  },
)

test.each(EACH)(
  'one she undid on the other does not go there again as she disconnects %s',
  async (first) => {
    const s = await useBoth(useAnime(), first)
    await s.file(row(SHOW, 'on_hold', 3))
    await s.undoOf(other(first))
    await s.sync()
    expect(s.there(other(first))).toBe(GOING[other(first)])
    s.written()
    await s.leave(first)
    await s.sync()
    await s.sync()
    expect(s.written()).toEqual([])
    expect(s.there(other(first))).toBe(GOING[other(first)])
  },
)

test.each(EACH)(
  'an entry she takes out on %s herself is a removal, whatever her file says',
  async (first) => {
    const s = await useBoth(useAnime(), first)
    await s.file(row(SHOW, 'on_hold', 3))
    await s.sync()
    s.remove(first)
    await s.sync()
    expect(await s.paused()).toBe(false)
    await s.sync()
    expect(await s.paused()).toBe(false)
    expect(s.there(first)).not.toBe(PAUSED[first])
  },
)
