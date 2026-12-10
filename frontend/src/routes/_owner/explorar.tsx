import { createFileRoute } from '@tanstack/react-router'
import { GlobalSearch } from '#/ui/global-search'
import { ExploreLanding } from '#/ui/tab-landings'
import { pendingShape } from '#/ui/page-pending'
import { arrivalsQuery } from '#/ui/social-queries'

// Explorar's landing (#987): the Catálogo search and the places to browse
// (the Galeria, the Lançamentos, Chegou, Avaliar). Chegou only when one of
// her Casas has Serviços (#1419): its first page says so, and stays in the
// query cache for the tap that opens it.
export const Route = createFileRoute('/_owner/explorar')({
  loader: async ({ context }) => {
    const query = arrivalsQuery()
    try {
      const first = (await context.queryClient.ensureInfiniteQueryData(query))
        .pages[0]
      // The engine cannot run here: nothing kept for Chegou's own read.
      if (!first) context.queryClient.removeQueries(query)
      return { arrivals: (first?.withServices ?? 0) > 0 }
    } catch {
      return { arrivals: false }
    }
  },
  component: ExploreRoute,
  pendingComponent: pendingShape('grid'),
})

function ExploreRoute() {
  const { arrivals } = Route.useLoaderData()
  return <ExploreLanding search={<GlobalSearch />} arrivals={arrivals} />
}
