import { createFileRoute } from '@tanstack/react-router'
import { GlobalSearch } from '#/ui/global-search'
import { ExploreLanding } from '#/ui/tab-landings'
import { pendingShape } from '#/ui/page-skeleton'

// Explorar's landing (#987): the Catálogo search and the places to browse
// (the Galeria, the Lançamentos, Avaliar, the results page).
export const Route = createFileRoute('/_owner/explorar')({
  component: () => <ExploreLanding search={<GlobalSearch />} />,
  pendingComponent: pendingShape('grid'),
})
