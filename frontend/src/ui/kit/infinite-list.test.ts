// A list that grows as it scrolls, read again while its order changes
// (#1723): Explorar's Nota prevista order reads its pages again every 5 s
// while her Notas previstas are computed, and the order of the first page
// changes when they are done. Refetching reads every page again from the
// new first page, each with the cursor the page before it gave, so the
// list never splices pages of two orders.
import { InfiniteQueryObserver, QueryClient } from '@tanstack/react-query'
import { expect, it } from 'vite-plus/test'
import { cursorListQuery } from './infinite-list'

interface Page {
  readonly films: ReadonlyArray<string>
  readonly next: string | null
}

/** Six films in pages of two, in the order of `order()`; the cursor names
 * the order it came from and the place, as the engine's does. */
const reader =
  (order: () => { name: string; films: string[] }) =>
  async (cursor: string | undefined): Promise<Page> => {
    const { name, films } = order()
    const [of, at] = cursor === undefined ? [name, 0] : cursor.split(':')
    // A cursor of the other order goes on in that order, as a Mais votados
    // cursor goes on while the Notas previstas are computed.
    const list = of === name ? films : OTHER[of as keyof typeof OTHER]
    const from = Number(at)
    const next = from + 2 < list.length ? `${of}:${from + 2}` : null
    return { films: list.slice(from, from + 2), next }
  }

const OTHER = {
  votes: ['a', 'b', 'c', 'd', 'e', 'f'],
  predicted: ['f', 'c', 'a', 'e', 'b', 'd'],
}

it('refetching reads every page again from the new first page', async () => {
  let current: 'votes' | 'predicted' = 'votes'
  const client = new QueryClient()
  const observer = new InfiniteQueryObserver(
    client,
    cursorListQuery(
      ['list'],
      reader(() => ({ name: current, films: OTHER[current] })),
      (page: Page) => page.next,
    ),
  )
  await observer.refetch()
  await observer.fetchNextPage()
  expect(observer.getCurrentResult().data?.pages.length).toBe(2)

  current = 'predicted'
  await observer.refetch()

  const films = observer
    .getCurrentResult()
    .data!.pages.flatMap((page) => page?.films ?? [])
  expect(films).toEqual(['f', 'c', 'a', 'e'])
  client.clear()
})
