import { readArrivalsPage } from '#/content/arrivals'
import { DIARY_PAGE_SIZE } from '#/content/diary-form'
import { readMyDiary } from '#/content/diary'
import { readFeedPage, readFeedWatched } from '#/content/feed'
import { readWriteupsPage } from '#/content/public-writeups'
import { readFriendsLanding } from '#/content/profile-search'
import { readFollowList } from '#/content/follows'
import {
  readProfileDiary,
  readProfilePage,
  readProfileWatched,
} from '#/content/profile'
import type { DiaryList } from '@filmes/engine'
import type { ArrivalsScreenPage } from '#/platform/arrivals'
import type { FeedScreenPage } from '#/platform/feed'
import type { WriteupsScreenPage } from '#/platform/public-writeups'
import type { FollowListPage, FollowSide } from '#/platform/follows'
import type {
  ProfileDiaryPage,
  ProfilePage,
  ProfileWatchedScreenPage,
} from '#/platform/profile'
import { queryOptions, useQuery, type QueryClient } from '@tanstack/react-query'
import { cursorListQuery, useListPages } from './infinite-list'

// The lists of the Diário, the Feed, the Perfil and Seguir as TanStack
// Query holds them (#895, map #887): one infinite query each, which the
// route's loader fills and the screen grows as it scrolls. The Feed pages
// by the engine's cursor; the others by page number, which is the cursor
// here. Client-safe.

/** The page number a cursor holds; the first without one. */
const pageOf = (cursor: string | undefined) =>
  cursor === undefined ? 1 : Number(cursor)

/** The cursor of the page after `page`, when `more`. */
const after = (page: number, more: boolean) => (more ? String(page + 1) : null)

/** The logged-in Pessoa's Feed. */
export const feedQuery = () =>
  cursorListQuery(
    ['feed'],
    (before) => readFeedPage({ data: { before } }),
    (page: FeedScreenPage) => page.next,
  )

/** "Também viram" under the Feed (#1681): the first rows. */
const feedWatchedQuery = () =>
  queryOptions({
    queryKey: ['feed', 'viram'],
    queryFn: () => readFeedWatched(),
  })

/** The rows of "Também viram" the loader read; none while they come. */
export const useFeedWatched = () => useQuery(feedWatchedQuery()).data ?? []

/** A Feed route's loader (`/feed`, Amigos, #1456): the Feed's first page
 * and "Também viram" into their queries and the people search for
 * `pessoa`. The engine that cannot run is the page that failed to open,
 * with nothing kept. */
export async function loadFeed(
  client: QueryClient,
  pessoa: string,
  reviews = false,
) {
  const feedKey = feedQuery().queryKey
  const watchedKey = feedWatchedQuery().queryKey
  const writeupsKey = writeupsQuery().queryKey
  const { people, feed, watched, writeups } = await readFriendsLanding({
    data: {
      query: pessoa,
      feed: client.getQueryData(feedKey) === undefined,
      watched: client.getQueryData(watchedKey) === undefined,
      writeups: reviews && client.getQueryData(writeupsKey) === undefined,
    },
  })
  if (feed === null) throw new Error('feed unavailable')
  if (writeups === null) throw new Error('writeups unavailable')
  if (feed !== undefined)
    client.setQueryData(feedKey, { pages: [feed], pageParams: [undefined] })
  if (watched !== undefined) client.setQueryData(watchedKey, watched)
  if (writeups !== undefined)
    client.setQueryData(writeupsKey, {
      pages: [writeups],
      pageParams: [undefined],
    })
  return { people }
}

/** The Feed's pages read so far, as one, and the way to the next. */
export function useFeedPages() {
  const list = useListPages(feedQuery())
  const read = list.pages.filter((page) => page !== null)
  const page: FeedScreenPage = {
    items: read.flatMap((p) => p.items),
    next: read.at(-1)?.next ?? null,
  }
  return { page, list }
}

/** The Resenhas tab of Amigos (#1680): public Resenhas from anyone. */
const writeupsQuery = () =>
  cursorListQuery(
    ['resenhas'],
    (cursor) => readWriteupsPage({ data: { cursor } }),
    (page: WriteupsScreenPage) => page.next,
  )

/** The Resenhas read so far, as one page, and the way to the next. */
export function useWriteupsPages() {
  const list = useListPages(writeupsQuery())
  const read = list.pages.filter((page) => page !== null)
  const page: WriteupsScreenPage = {
    items: read.flatMap((p) => p.items),
    next: read.at(-1)?.next ?? null,
  }
  return { page, list }
}

/** What arrived on the Serviços of the logged-in Dono's Casas (#1176). */
export const arrivalsQuery = () =>
  cursorListQuery(
    ['chegou'],
    (before) => readArrivalsPage({ data: { before } }),
    (page: ArrivalsScreenPage) => page.next,
  )

/** The logged-in Dono's Diário (`/diario`). */
export const myDiaryQuery = () =>
  cursorListQuery(
    ['diario'],
    (cursor) => readMyDiary({ data: { page: pageOf(cursor) } }),
    (list: DiaryList) =>
      after(list.page, list.page * DIARY_PAGE_SIZE < list.total),
  )

/** The Perfil at `handle`: the first page is the whole Perfil, the
 * others only its Diário. */
export const profileQuery = (handle: string, asFollower = false) =>
  cursorListQuery<ProfilePage | ProfileDiaryPage | 'unknown'>(
    asFollower ? ['perfil', handle, 'seguidor'] : ['perfil', handle],
    (cursor) => {
      const view = asFollower ? { asFollower } : {}
      return cursor === undefined
        ? readProfilePage({ data: { handle, page: 1, ...view } })
        : readProfileDiary({ data: { handle, page: pageOf(cursor), ...view } })
    },
    (page) =>
      page === 'unknown'
        ? null
        : after(page.diary.page, page.diary.page < page.diary.pages),
  )

/** The Perfil's "Já viu" (#1681), a page at a time by the engine's
 * cursor, as `/u/<handle>` (or its follower's view) shows it. */
export const profileWatchedQuery = (handle: string, asFollower = false) =>
  cursorListQuery<ProfileWatchedScreenPage | null>(
    asFollower
      ? ['perfil', handle, 'viu', 'seguidor']
      : ['perfil', handle, 'viu'],
    (after) =>
      readProfileWatched({
        data: { handle, ...(after !== undefined && { after }), asFollower },
      }),
    (page) => page?.next ?? null,
  )

/** Who follows the Perfil at `handle`, or whom it follows. */
export const followListQuery = (handle: string, side: FollowSide) =>
  cursorListQuery<FollowListPage | 'unknown'>(
    ['seguir', handle, side],
    (cursor) =>
      readFollowList({ data: { handle, side, page: pageOf(cursor) } }),
    (page) =>
      page === 'unknown' ? null : after(page.list.page, page.list.more),
  )

/** The follow list the pages hold: whose it is (the first page's) and the
 * people in order; null when the first could not be read. */
export function followListView(
  pages: ReadonlyArray<FollowListPage | 'unknown' | null>,
) {
  const first = pages[0]
  if (first === undefined || first === null || first === 'unknown') return null
  const read = pages.filter((page) => page !== null && page !== 'unknown')
  return {
    profile: first.profile,
    list: {
      total: first.list.total,
      people: read.flatMap((page) => page.list.people),
      more: read.at(-1)?.list.more ?? false,
    },
  }
}

/** The Perfil the pages hold: the first page's Perfil, Favoritos and Listas, and
 * her Diário on every page read; null when the first could not be read. */
export function profileView(
  pages: ReadonlyArray<ProfilePage | ProfileDiaryPage | 'unknown' | null>,
) {
  const first = pages[0]
  if (first === undefined || first === null || first === 'unknown') return null
  if (!('profile' in first)) return null
  const read = pages.filter((page) => page !== null && page !== 'unknown')
  const last = read.at(-1)?.diary
  return {
    profile: first.profile,
    ...(first.asFollower && { asFollower: first.asFollower }),
    lists: first.lists,
    favorites: first.favorites,
    diary: {
      entries: read.flatMap((page) => page.diary.entries),
      counts: Object.fromEntries(
        read.flatMap((page) => Object.entries(page.diary.counts)),
      ),
      more: last !== undefined && last.page < last.pages,
    },
  }
}

/** The Perfil the pages hold, as `profileView` gives it. */
export type ProfileView = NonNullable<ReturnType<typeof profileView>>
