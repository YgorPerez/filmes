import { infiniteQueryOptions } from '@tanstack/react-query'
import { readFailed } from '@filmes/finder/failure-report'
import { ROW_MAX } from '#/content/paths'
import type { ShelfPageView, ShelfView } from '#/platform/sessions'
import { shelvesKey } from './last-shelves'

/** What a row reads: some of its films, and the cursor of the next ones. */
type RowPage = Pick<ShelfPageView, 'films' | 'next'>
/** 'unknown' once the shelf is gone, null when the engine refused. */
type ReadRow = (
  slug: string,
  cursor: number,
) => Promise<RowPage | 'unknown' | null>

const GONE: RowPage = { films: [], next: null }

/** The films of a row of Início past the ones its shelf came with (#1479),
 * up to `ROW_MAX`: read as she nears its end, never on their own. They stay
 * for her return as long as the shelves do, under the same key, and only
 * while the shelf opens on the same films: another order starts over. */
export const shelfRowQuery = (
  person: string,
  { slug, films }: ShelfView,
  read: ReadRow,
) =>
  infiniteQueryOptions({
    queryKey: [...shelvesKey(person), slug, films.map(({ id }) => id).join()],
    queryFn: async ({ pageParam }) => {
      const page = await read(slug, pageParam).catch(readFailed)
      // The server has the reason in its log.
      if (page === null) throw new Error('page unavailable')
      return page === 'unknown' ? GONE : page
    },
    initialPageParam: films.length,
    getNextPageParam: ({ next }) =>
      next !== null && next < ROW_MAX ? next : undefined,
    enabled: false,
    gcTime: Infinity,
  })
