import {
  readArrivalsPage,
  readFeedPage,
  readWriteupsPage,
  readMyHistory,
  readProfileHistory,
} from '#/content/film-page'
import {
  readFriendsLanding,
  readPeopleSearch,
  readFollowList,
  readProfilePage,
} from '#/content/owner'
import type { ArrivalsScreenPage } from '#/platform/people'
import type {
  FeedScreenPage,
  WriteupsScreenPage,
  FollowListPage,
  FollowSide,
  ProfilePage,
  HistoryScreenPage,
} from '#/platform/lists'
import {
  type InfiniteData,
  type QueryClient,
  infiniteQueryOptions,
  queryOptions,
  useQuery,
  keepPreviousData,
  useInfiniteQuery,
  useQueryClient,
  useSuspenseInfiniteQuery,
  type QueryKey,
} from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { followed } from '@filmes/finder/find-people'
import type { ProfileSearchView } from '@filmes/finder/social-views'
import { useCallback, useEffect, useState } from 'react'

// The lists that grow as they scroll (#894, map #887): TanStack Query's infinite query over the engine's cursor, one
// page per call, so the next page never reads the ones before it again. The route's loader fills the query on the
// server (`ensureInfiniteQueryData`), the page arrives with the first page, and the screen asks for the next when
// `VirtualGrid` says the end is near. Client-safe.

/** A list read is never read again on its own: refetching an infinite
 * query reads every page it holds, one after the other, which is what the
 * cursor spares. Left alone for 5 minutes (TanStack Query's `gcTime`), it
 * is dropped, and the next visit starts from the first page. */
const LIST_STALE = Number.POSITIVE_INFINITY

/** The infinite query of a list whose pages say the cursor of the next
 * (`nextOf`, null on the last). `read` reads the page after `cursor`, the
 * first without one; a page that cannot be read is null, and after the
 * first it fails the fetch, so the screen can ask for it again. */
export function cursorListQuery<P>(
  queryKey: QueryKey,
  read: (cursor: string | undefined) => Promise<P | null>,
  nextOf: (page: P) => string | null,
) {
  return infiniteQueryOptions({
    queryKey,
    queryFn: async ({ pageParam }) => {
      const page = await read(pageParam)
      if (page === null && pageParam !== undefined)
        throw new Error('page unavailable')
      return page
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: P | null) =>
      (last === null ? null : nextOf(last)) ?? undefined,
    staleTime: LIST_STALE,
    retry: 1,
  })
}

export type CursorListQuery<P> = ReturnType<typeof cursorListQuery<P>>

/** The pages of a list read so far, and the way to the next. */
export interface ListPages<P> {
  readonly pages: ReadonlyArray<P | null>
  /** Asks for the next page, once at a time; nothing on the last. */
  readonly more: () => void
  readonly loading: boolean
  /** The last ask for a page failed. */
  readonly failed: boolean
}

/** The pages of `query`, which the route's loader already filled. */
export function useListPages<P>(query: CursorListQuery<P>): ListPages<P> {
  const result = useSuspenseInfiniteQuery(query)
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = result
  const more = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])
  return {
    pages: result.data.pages,
    more,
    loading: isFetchingNextPage,
    failed: result.isFetchNextPageError,
  }
}

/** How long a list may take before the screen says it is slow (#2710),
 * as a page that takes long to open (`navigation-recovery.tsx`). */
const SLOW_MS = 3000

/** The pages of `query` where the address changes it in place (the
 * Galeria's filters, #1040), and how its read goes (#2710). While the new
 * list comes, the last one's pages stay, `pending`, so the screen keeps its
 * header and waits only in the grid, never the whole page's skeleton.
 * `list` is null before any list came; `failed`, the read failed with none
 * to show; `slow`, it has taken longer than `SLOW_MS`; `retry` reads it
 * again. */
export function useKeptListPages<P>(query: CursorListQuery<P>): {
  readonly list: (ListPages<P> & { readonly pending: boolean }) | null
  readonly failed: boolean
  readonly slow: boolean
  readonly retry: () => void
} {
  const result = useInfiniteQuery({
    ...query,
    placeholderData: keepPreviousData,
  })
  const { hasNextPage, isFetchingNextPage, fetchNextPage, refetch } = result
  const pending = result.isPlaceholderData
  const more = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage && !pending) void fetchNextPage()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, pending])
  const retry = useCallback(() => void refetch(), [refetch])
  const waiting = pending || result.data === undefined
  const slow = useTakingLong(waiting && result.fetchStatus === 'fetching')
  const failed =
    result.isError && result.data === undefined && !result.isFetching
  return {
    list:
      result.data === undefined
        ? null
        : {
            pages: result.data.pages,
            more,
            loading: isFetchingNextPage,
            failed: result.isFetchNextPageError,
            pending,
          },
    failed,
    slow,
    retry,
  }
}

/** Whether `active` has held for `SLOW_MS`. */
function useTakingLong(active: boolean) {
  const [long, setLong] = useState(false)
  useEffect(() => {
    if (!active) return
    const timer = window.setTimeout(() => setLong(true), SLOW_MS)
    return () => {
      window.clearTimeout(timer)
      setLong(false)
    }
  }, [active])
  return active && long
}

// The lists of the Histórico, the Feed, the Perfil and Seguir as TanStack Query holds them (#895, map #887): one infinite
// query each, which the route's loader fills and the screen grows as it scrolls. The Feed pages by the engine's cursor; the
// others by page number, which is the cursor here. Client-safe.

/** The page number a cursor holds; the first without one. */
const pageOf = (cursor: string | undefined) =>
  cursor === undefined ? 1 : Number(cursor)

/** The cursor of the page after `page`, when `more`. */
const after = (page: number, more: boolean) => (more ? String(page + 1) : null)

/** The logged-in Pessoa's Feed. */
const feedQuery = () =>
  cursorListQuery(
    ['feed'],
    (before) => readFeedPage({ data: { before } }),
    (page: FeedScreenPage) => page.next,
  )

/** What `query` finds, or whom to suggest without one (#3200). */
const peopleQuery = (query: string) =>
  queryOptions({
    queryKey: ['people-search', query],
    queryFn: () => readPeopleSearch({ data: query }),
  })

/** Amigos' loader (#1456): the Feed's first page and the suggestions over it, into their queries.
 * The engine that cannot run is the page that failed to open, with nothing kept. */
export async function loadFeed(client: QueryClient, reviews = false) {
  const feedKey = feedQuery().queryKey
  const writeupsKey = writeupsQuery().queryKey
  const { people, feed, writeups } = await readFriendsLanding({
    data: {
      feed: client.getQueryData(feedKey) === undefined,
      writeups: reviews && client.getQueryData(writeupsKey) === undefined,
    },
  })
  if (feed === null) throw new Error('feed unavailable')
  if (writeups === null) throw new Error('writeups unavailable')
  client.setQueryData(peopleQuery('').queryKey, people)
  if (feed !== undefined)
    client.setQueryData(feedKey, { pages: [feed], pageParams: [undefined] })
  if (writeups !== undefined)
    client.setQueryData(writeupsKey, {
      pages: [writeups],
      pageParams: [undefined],
    })
}

/** Adicionar amigos' loader: what `?pessoa=` asks. */
export const loadPeople = (client: QueryClient, query: string) =>
  client.ensureQueryData(peopleQuery(query))

/** What `query` finds; the last answer stays while the next one comes. */
export function usePeople(query: string) {
  const { data, isPlaceholderData, isError, refetch } = useQuery({
    ...peopleQuery(query),
    placeholderData: keepPreviousData,
  })
  return {
    view: data ?? null,
    pending: isPlaceholderData,
    failed: isError,
    retry: () => void refetch(),
  }
}

/** She followed the Perfil at `handle` (`on`), or stopped, on a row (#3200): every row of it says so where it is, and
 * the Feed is read again. */
export function useFollowed() {
  const client = useQueryClient()
  const router = useRouter()
  return (handle: string, on: boolean) => {
    client.setQueriesData<ProfileSearchView>(
      { queryKey: ['people-search'] },
      (view) => view && followed(view, handle, on),
    )
    // Her Perfil and her follow lists changed too: they are read as they open.
    router.clearCache()
    void client.invalidateQueries({
      predicate: ({ queryKey }) => queryKey[0] !== 'people-search',
      refetchType: 'none',
    })
    const { queryKey } = feedQuery()
    client.removeQueries({ queryKey, type: 'inactive' })
    void client.refetchQueries({ queryKey, type: 'active' })
  }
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

/** Says her heart on `target` in the pages of the Feed and of Resenhas already read (#2960). */
export function useHearted() {
  const client = useQueryClient()
  return (target: string, hearted: boolean) => {
    for (const { queryKey } of [feedQuery(), writeupsQuery()])
      client.setQueryData<InfiniteData<FeedScreenPage | null>>(
        queryKey,
        (list) =>
          list && {
            ...list,
            pages: list.pages.map(
              (page) =>
                page && {
                  ...page,
                  items: page.items.map((item) =>
                    item.counts && item.target === target
                      ? {
                          ...item,
                          counts: {
                            ...item.counts,
                            hearted,
                            hearts: item.counts.hearts + (hearted ? 1 : -1),
                          },
                        }
                      : item,
                  ),
                },
            ),
          },
      )
  }
}

/** What arrived on the Serviços of the logged-in Dono's Casas (#1176). */
export const arrivalsQuery = () =>
  cursorListQuery(
    ['chegou'],
    (before) => readArrivalsPage({ data: { before } }),
    (page: ArrivalsScreenPage) => page.next,
  )

/** The Perfil at `handle`: one page, the whole Perfil; her Histórico is its own query (`profileHistoryQuery`). */
export const profileQuery = (handle: string, asFollower = false) =>
  cursorListQuery<ProfilePage | 'unknown'>(
    asFollower ? ['perfil', handle, 'seguidor'] : ['perfil', handle],
    () =>
      readProfilePage({ data: { handle, ...(asFollower && { asFollower }) } }),
    () => null,
  )

/** The logged-in Dono's Histórico (`/historico`, #1743), a page at a time by the engine's cursor. */
export const myHistoryQuery = () =>
  cursorListQuery<HistoryScreenPage>(
    ['historico'],
    (before) => readMyHistory({ data: { before } }),
    (page) => page.next,
  )

/** The Histórico on the Perfil at `handle` (#1743), or its follower's view, a page at a time by the engine's cursor. */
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

/** Reads the start of a follow list into its query: false where the Perfil
 * has none for who looks. */
export async function loadFollowList(
  client: QueryClient,
  handle: string,
  side: FollowSide,
): Promise<boolean> {
  const query = followListQuery(handle, side)
  const first = (await client.ensureInfiniteQueryData(query)).pages[0] ?? null
  if (first === 'unknown' || first === null)
    client.removeQueries({ queryKey: query.queryKey })
  if (first === null) throw new Error('follow list unavailable')
  return first !== 'unknown'
}

/** Reads the Perfil at `handle` and the start of its Diário into their
 * queries: false where it has none for who looks. */
export async function loadProfile(
  client: QueryClient,
  handle: string,
  asFollower: boolean,
): Promise<boolean> {
  const query = profileQuery(handle, asFollower)
  const [read] = await Promise.all([
    client.ensureInfiniteQueryData(query),
    client.ensureInfiniteQueryData(profileHistoryQuery(handle, asFollower)),
  ])
  const first = read.pages[0] ?? null
  if (first === 'unknown' || first === null)
    client.removeQueries({ queryKey: query.queryKey })
  // The engine cannot run here: the page that failed to open.
  if (first === null) throw new Error('profile unavailable')
  return first !== 'unknown'
}

/** The Perfil the pages hold: the first page's Perfil, Favoritos and Listas; null when it could not be read. */
export function profileView(
  pages: ReadonlyArray<ProfilePage | 'unknown' | null>,
) {
  const first = pages[0]
  if (first === undefined || first === null || first === 'unknown') return null
  return {
    profile: first.profile,
    ...(first.asFollower && { asFollower: first.asFollower }),
    lists: first.lists,
    covers: first.listCovers ?? {},
    favorites: first.favorites,
    avatar: first.avatar,
    today: first.today ?? null,
  }
}

/** The Perfil the pages hold, as `profileView` gives it. */
export type ProfileView = NonNullable<ReturnType<typeof profileView>>

// Whether Explorar's tabs show Chegou (#1419, #1478): only when one of her Casas has Serviços. Its first page says
// so, and stays in the query cache for the tap that opens it. Client-safe.

export async function arrivalsTab(client: QueryClient): Promise<boolean> {
  const query = arrivalsQuery()
  try {
    const first = (await client.ensureInfiniteQueryData(query)).pages[0]
    // The engine cannot run here: nothing kept for Chegou's own read.
    if (!first) client.removeQueries(query)
    return (first?.withServices ?? 0) > 0
  } catch {
    return false
  }
}

/** Up to two initials: the first letter of the first two words. */
export const initialsOf = (name: string) =>
  name
    .split(/[\s+]+/u)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, '').charAt(0))
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase()
