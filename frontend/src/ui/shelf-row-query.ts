import {
  notifyManager,
  queryOptions,
  useQueryClient,
} from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import { readFailed } from '@filmes/finder/failure-report'
import { ROW_MAX } from '#/content/paths'
import type { ShelfPageView, ShelfView } from '#/platform/sessions'
import { shelvesKey } from './last-shelves'

/** What a row reads: some of its films, and the cursor of the next ones. */
type RowFilms = Pick<ShelfPageView, 'films' | 'next'>
/** 'unknown' once the shelf is gone, null when the engine refused. */
type ReadRow = (
  slug: string,
  cursor: number,
) => Promise<RowFilms | 'unknown' | null>

const GONE: RowFilms = { films: [], next: null }

/** The films of a row of Início past the ones its shelf came with (#1479),
 * up to `ROW_MAX`: each read brings some more, as she nears its end, never on
 * their own. They stay for her return as long as the shelves do, under the
 * same key, and only while the shelf opens on the same films: another order
 * starts over. */
export const shelfRowQuery = (
  person: string,
  { slug, films }: ShelfView,
  read: ReadRow,
) =>
  queryOptions({
    queryKey: [...shelvesKey(person), slug, films.map(({ id }) => id).join()],
    queryFn: async ({ client, queryKey }): Promise<RowFilms> => {
      const had = client.getQueryData<RowFilms>(queryKey)
      const page = await read(slug, had?.next ?? films.length).catch(readFailed)
      // The server has the reason in its log.
      if (page === null) throw new Error('page unavailable')
      const { films: more, next } = page === 'unknown' ? GONE : page
      return {
        films: [...(had?.films ?? []), ...more],
        next: next !== null && next < ROW_MAX ? next : null,
      }
    },
    staleTime: 0,
    gcTime: Infinity,
  })

/** What a row brought so far, and `more` for the next films. It listens to the
 * cache itself: `useInfiniteQuery` would be 9 kB more on every page, since
 * they all load Início's file. */
export function useShelfRow(query: ReturnType<typeof shelfRowQuery>) {
  const client = useQueryClient()
  const now = () => client.getQueryState(query.queryKey)
  const state = useSyncExternalStore(
    (changed) =>
      client.getQueryCache().subscribe(notifyManager.batchCalls(changed)),
    now,
    now,
  )
  const busy = state?.fetchStatus === 'fetching'
  return {
    brought: state?.data,
    busy,
    failed: state?.status === 'error' && !busy,
    more: () => {
      if (!busy) void client.prefetchQuery(query)
    },
  }
}
