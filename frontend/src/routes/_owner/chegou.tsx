import { createFileRoute } from '@tanstack/react-router'
import { ArrivalsScreen, ArrivalsSkeleton } from '#/ui/explore-tabs'
import { useListPages } from '#/ui/social-queries'
import { arrivalsQuery } from '#/ui/social-queries'

// The Chegou page (#1176, map #1173): what arrived on the Serviços of the
// Dono's Casas, by day, a page at a time in an infinite query (#895).
export const Route = createFileRoute('/_owner/chegou')({
  loader: async ({ context }) => {
    const query = arrivalsQuery()
    const list = await context.queryClient.ensureInfiniteQueryData(query)
    if (list.pages[0] === null) {
      // The engine cannot run here: the page that failed to open, and
      // nothing kept for the next visit.
      context.queryClient.removeQueries({ queryKey: query.queryKey })
      throw new Error('arrivals unavailable')
    }
  },
  pendingComponent: ArrivalsSkeleton,
  component: ArrivalsRoute,
})

function ArrivalsRoute() {
  const list = useListPages(arrivalsQuery())
  const read = list.pages.filter((page) => page !== null)
  const first = read[0]
  return (
    <ArrivalsScreen
      page={{
        items: read.flatMap((p) => p.items),
        next: read.at(-1)?.next ?? null,
        households: first?.households ?? 0,
        withServices: first?.withServices ?? 0,
      }}
      more={list}
    />
  )
}
