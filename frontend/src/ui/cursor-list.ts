import {
  infiniteQueryOptions,
  keepPreviousData,
  useInfiniteQuery,
  useSuspenseInfiniteQuery,
  type QueryKey,
} from '@tanstack/react-query'
import { useCallback } from 'react'

// The lists that grow as they scroll (#894, map #887): TanStack Query's infinite query over the engine's cursor, one
// page per call, so the next page never reads the ones before it again. The route's loader fills the query on the
// server (`ensureInfiniteQueryData`), the page arrives with the first page, and the screen asks for the next when
// `VirtualGrid` says the end is near. Client-safe.

/** A list read is never read again on its own: refetching an infinite
 * query reads every page it holds, one after the other, which is what the
 * cursor spares. Left alone for 5 minutes (TanStack Query's `gcTime`), it
 * is dropped, and the next visit starts from the first page. A first page
 * that could not be read is kept for no visit: the next one asks again. */
const listStale = (query: {
  state: { data?: { pages: readonly unknown[] } | undefined }
}) => (query.state.data?.pages[0] === null ? 0 : Number.POSITIVE_INFINITY)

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
    staleTime: listStale,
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

/** The pages of `query` where the address changes it in place (the
 * Galeria's filters, #1040), and how its read goes (#2710). While the new
 * list comes, the last one's pages stay, `pending`, so the screen keeps its
 * header and waits only in the grid, never the whole page's skeleton.
 * `list` is null before any list came; `failed`, it did not come. */
export function useKeptListPages<P>(query: CursorListQuery<P>): {
  readonly list: (ListPages<P> & { readonly pending: boolean }) | null
  readonly failed: boolean
} {
  const result = useInfiniteQuery({
    ...query,
    placeholderData: keepPreviousData,
  })
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = result
  const pending = result.isPlaceholderData
  const more = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage && !pending) void fetchNextPage()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, pending])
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
  }
}
