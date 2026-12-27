import { createFileRoute } from '@tanstack/react-router'
import { TvGuidePage } from '#/ui/tv-guide-page'

// Finder na sua TV (#4021): the guide, open to anyone, also to who came in by
// the Link da Casa. `tv` is the TV she picked, which the page reads.
export const Route = createFileRoute('/na-tv')({
  validateSearch: ({ tv }): { tv?: string } =>
    typeof tv === 'string' ? { tv } : {},
  component: NaTvPage,
})

function NaTvPage() {
  return (
    <TvGuidePage
      owner={Route.useRouteContext().owner}
      address={Route.useSearch().tv}
    />
  )
}
