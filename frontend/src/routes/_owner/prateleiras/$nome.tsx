import { createFileRoute, notFound } from '@tanstack/react-router'
import { useListPages } from '#/ui/social-queries'
import { shelfQuery } from '#/ui/my-taste-queries'
import { homeSends } from '#/ui/last-shelves'
import { ShelfScreen, ShelfSkeleton, UnknownShelf } from '#/ui/shelf-page'

// A shelf's own page (#1479): "Ver todos" of a Hoje row, every film the
// shelf keeps in her taste order, a page at a time in an infinite query.
// A shelf she has none of today is a 404.
export const Route = createFileRoute('/_owner/prateleiras/$nome')({
  loader: async ({ context, params }) => {
    const query = shelfQuery(params.nome)
    const list = await context.queryClient.ensureInfiniteQueryData(query)
    const first = list.pages[0]
    if (first === null || first === 'unknown') {
      // Nothing kept for the next visit.
      context.queryClient.removeQueries({ queryKey: query.queryKey })
      if (first === 'unknown') throw notFound()
      throw new Error('shelf unavailable')
    }
  },
  notFoundComponent: UnknownShelf,
  pendingComponent: ShelfSkeleton,
  component: ShelfRoute,
})

function ShelfRoute() {
  const { nome } = Route.useParams()
  const { owner, queryClient } = Route.useRouteContext()
  const list = useListPages(shelfQuery(nome))
  const read = list.pages.flatMap((page) =>
    page === null || page === 'unknown' ? [] : [page],
  )
  const first = read[0]
  if (first === undefined) return <UnknownShelf />
  return (
    <ShelfScreen
      page={{
        title: first.title,
        total: first.total,
        films: read.flatMap((p) => p.films),
        next: read.at(-1)?.next ?? null,
      }}
      more={list}
      sends={homeSends(queryClient, owner.person)}
    />
  )
}
