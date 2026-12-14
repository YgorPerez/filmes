import { readArrivalsPage } from '#/content/arrivals'
import { DIARY_PAGE_SIZE } from '#/content/diary-form'
import { readMyDiary } from '#/content/diary'
import { readFeedPage } from '#/content/feed'
import { readWriteupsPage } from '#/content/public-writeups'
import { readProfileSearch } from '#/content/profile-search'
import { readFollowList } from '#/content/follows'
import { readProfileDiary, readProfilePage } from '#/content/profile'
import { readMyHistory, readProfileHistory } from '#/content/history'
import type { DiaryList } from '@filmes/engine'
import type { ArrivalsScreenPage } from '#/platform/arrivals'
import type { FeedScreenPage } from '#/platform/feed'
import type { WriteupsScreenPage } from '#/platform/public-writeups'
import type { FollowListPage, FollowSide } from '#/platform/follows'
import type { ProfileDiaryPage, ProfilePage } from '#/platform/profile'
import type { HistoryScreenPage } from '#/platform/history'
import type { QueryClient } from '@tanstack/react-query'
import { cursorListQuery, useListPages } from './kit/infinite-list'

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

/** A Feed route's loader (`/feed`, Amigos, #1456): the Feed's first page
 * into its query and the people search for
 * `pessoa`. The engine that cannot run is the page that failed to open,
 * with nothing kept. */
export async function loadFeed(queryClient: QueryClient, pessoa: string) {
  const query = feedQuery()
  const [feed, people] = await Promise.all([
    queryClient.ensureInfiniteQueryData(query),
    readProfileSearch({ data: { query: pessoa } }),
  ])
  if (feed.pages[0] === null) {
    queryClient.removeQueries({ queryKey: query.queryKey })
    throw new Error('feed unavailable')
  }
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

/** Amigos' Resenhas loader: the first page into the query. The engine that
 * cannot run is the page that failed to open, with nothing kept. */
export async function loadWriteups(queryClient: QueryClient) {
  const query = writeupsQuery()
  const writeups = await queryClient.ensureInfiniteQueryData(query)
  if (writeups.pages[0] === null) {
    queryClient.removeQueries({ queryKey: query.queryKey })
    throw new Error('writeups unavailable')
  }
}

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

/** The logged-in Dono's Histórico (`/historico`, #1743), a page at a
 * time by the engine's cursor. */
export const myHistoryQuery = () =>
  cursorListQuery<HistoryScreenPage>(
    ['historico'],
    (before) => readMyHistory({ data: { before } }),
    (page) => page.next,
  )

/** The Histórico on the Perfil at `handle` (#1743), or its follower's
 * view, a page at a time by the engine's cursor. */
export const profileHistoryQuery = (handle: string, asFollower = false) =>
  cursorListQuery<HistoryScreenPage>(
    asFollower
      ? ['perfil', handle, 'historico', 'seguidor']
      : ['perfil', handle, 'historico'],
    (before) => readProfileHistory({ data: { handle, before, asFollower } }),
    (page) => page.next,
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
