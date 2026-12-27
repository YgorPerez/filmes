import { createFileRoute } from '@tanstack/react-router'
import { readKeyRequestPlaces } from '#/content/household-collection'
import { TvGuidePage } from '#/ui/tv-guide-page'

// Finder na sua TV (#4021): the guide, open to anyone, also to who came in by
// the Link da Casa. `tv` is the TV she picked, which the page reads.
export const Route = createFileRoute('/na-tv')({
  validateSearch: ({ tv }): { tv?: string } =>
    typeof tv === 'string' ? { tv } : {},
  // Only a Dono has a Casa to ask the Chave do Finder for (#4022).
  loader: ({ context }) => (context.owner ? readKeyRequestPlaces() : []),
  component: NaTvPage,
})

function NaTvPage() {
  return (
    <TvGuidePage
      owner={Route.useRouteContext().owner}
      address={Route.useSearch().tv}
      mayAsk={Route.useLoaderData()}
    />
  )
}
