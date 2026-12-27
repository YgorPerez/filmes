import { createFileRoute } from '@tanstack/react-router'
import { readKeyRequestPlaces } from '#/content/household-collection'
import { readProvenTvKinds } from '#/content/tv-kinds'
import { TvGuidePage } from '#/ui/tv-guide-page'

// Finder na sua TV (#4021): the guide, open to anyone, also to who came in by
// the Link da Casa. `tv` is the TV she picked, which the page reads.
export const Route = createFileRoute('/na-tv')({
  validateSearch: ({ tv }): { tv?: string } =>
    typeof tv === 'string' ? { tv } : {},
  // Only a Dono has a Casa to ask the Chave do Finder for (#4022).
  loader: async ({ context }) => {
    const [mayAsk, proven] = await Promise.all([
      context.owner ? readKeyRequestPlaces() : [],
      readProvenTvKinds(),
    ])
    return { mayAsk, proven }
  },
  component: NaTvPage,
})

function NaTvPage() {
  const { mayAsk, proven } = Route.useLoaderData()
  return (
    <TvGuidePage
      owner={Route.useRouteContext().owner}
      address={Route.useSearch().tv}
      mayAsk={mayAsk}
      proven={proven}
    />
  )
}
