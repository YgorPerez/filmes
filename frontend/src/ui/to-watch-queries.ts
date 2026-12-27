import {
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query'
import type {
  ToWatchCard,
  ToWatchFields,
  ToWatchView,
} from '@filmes/finder/to-watch'
import { readToWatch } from '#/content/to-watch'
import { cursorListQuery, useKeptListPages } from './cursor-list'

// Para ver (#3683) as TanStack Query holds it, which the page and the row of Você both read. Client-safe.

const TO_WATCH_KEY = ['para-ver']

/** What the first page of Para ver says for the ones after it: her Notas
 * previstas are being computed, and the page is read again until they are. */
const COMPUTING_REFETCH_MS = 5000

/** Para ver under `fields` (#3683), a page at a time. What she plays changes
 * it, so a page she comes back to shows what it had and is read again. */
export const toWatchQuery = (fields: ToWatchFields = {}) => ({
  ...cursorListQuery<ToWatchView>(
    [...TO_WATCH_KEY, fields],
    (cursor) => readToWatch({ data: { ...fields, cursor } }),
    (page) => page.next,
  ),
  staleTime: 10_000,
  refetchInterval: (query: {
    state: { data?: InfiniteData<ToWatchView | null> }
  }) =>
    query.state.data?.pages[0]?.computing
      ? COMPUTING_REFETCH_MS
      : (false as const),
})

/** Reads the start of Para ver into its query; the engine that cannot run is
 * the page that did not open, with nothing kept: Você may have left one. */
export async function loadToWatch(client: QueryClient, fields: ToWatchFields) {
  const query = toWatchQuery(fields)
  if (client.getQueryData(query.queryKey)?.pages[0] === null)
    client.removeQueries({ queryKey: query.queryKey })
  const { pages } = await client.ensureInfiniteQueryData(query)
  if (pages[0]) return
  client.removeQueries({ queryKey: query.queryKey })
  throw new Error('to watch unavailable')
}

/** Para ver under `fields`: the titles read so far, the way to the next, and
 * what a card's sheet changes of them. */
export function useToWatch(fields: ToWatchFields) {
  const client = useQueryClient()
  const query = toWatchQuery(fields)
  const { list, failed } = useKeptListPages(query)
  const read = (list?.pages ?? []).filter((page) => page !== null)
  // The other filters have the title too: they are read as she opens them.
  const forgetOthers = () =>
    client.removeQueries({ queryKey: TO_WATCH_KEY, type: 'inactive' })
  return {
    list,
    failed: failed || (list !== null && read.length === 0),
    page: {
      films: read.flatMap((page) => page.films),
      total: read.at(-1)?.total ?? 0,
      next: read.at(-1)?.next ?? null,
      ...(read.at(-1)?.aside && { aside: read.at(-1)?.aside }),
      ...(read[0]?.computing && { computing: true as const }),
    } satisfies ToWatchView,
    /** Takes `film` out of the pages read; the next ones go on from where
     * they were, as the cursor is a place in the order. */
    leave: async ({ id }: ToWatchCard) => {
      await client.cancelQueries({ queryKey: query.queryKey })
      client.setQueryData<InfiniteData<ToWatchView | null>>(
        query.queryKey,
        (kept) => kept && { ...kept, pages: without(kept.pages, id) },
      )
      forgetOthers()
    },
    readAgain: async () => {
      forgetOthers()
      await client.invalidateQueries({ queryKey: query.queryKey })
    },
  }
}

const without = (pages: readonly (ToWatchView | null)[], id: string) =>
  pages.some((page) => page?.films.some((film) => film.id === id))
    ? pages.map(
        (page) =>
          page && {
            ...page,
            films: page.films.filter((film) => film.id !== id),
            total: page.total - 1,
          },
      )
    : [...pages]
