import { infiniteQueryOptions } from '@tanstack/react-query'
import { readShelfPage } from '#/content/gallery'
import { ROW_MAX, ROW_PAGE } from '#/content/paths'
import type { ShelfPageView, ShelfView } from '#/platform/sessions'
import { shelvesKey } from './last-shelves'

/** What a row reads: some of its films, and the cursor of the next ones. */
type RowPage = Pick<ShelfPageView, 'films' | 'next'>
type ReadRow = (slug: string, cursor: number) => Promise<RowPage | null>

/** A shelf that is gone meanwhile has no more to bring. */
const readRow: ReadRow = async (slug, cursor) => {
  const page = await readShelfPage({ data: { slug, cursor, size: ROW_PAGE } })
  return page === 'unknown' ? { films: [], next: null } : page
}

/** The films of a row of Início past the ones its shelf came with (#1479),
 * up to `ROW_MAX`: read as she nears its end, never on their own. They stay
 * for her return as long as the shelves do, under the same key, and only
 * while the shelf opens on the same films: another order starts over. */
export const shelfRowQuery = (
  person: string,
  { slug, films }: ShelfView,
  read = readRow,
) =>
  infiniteQueryOptions({
    queryKey: [...shelvesKey(person), slug, films.map(({ id }) => id).join()],
    queryFn: async ({ pageParam }) => {
      const page = await read(slug, pageParam)
      if (page === null) throw new Error('page unavailable')
      return page
    },
    initialPageParam: films.length,
    getNextPageParam: ({ next }) =>
      next !== null && next < ROW_MAX ? next : undefined,
    enabled: false,
    gcTime: Infinity,
  })
