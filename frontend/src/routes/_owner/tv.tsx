import { createFileRoute } from '@tanstack/react-router'
import { readHouseholdsList } from '#/content/household-collection'
import { sessionLinkHeaders } from '#/content/paths'
import { TvPairingScreen } from '#/ui/household'
import { pendingShape } from '#/ui/page-pending'

export const Route = createFileRoute('/_owner/tv')({
  validateSearch: ({
    codigo,
    erro,
  }): {
    codigo: string | undefined
    erro: 'codigo' | 'casa' | 'limite' | undefined
  } => ({
    codigo:
      typeof codigo === 'string' && /^[A-HJ-NP-Z]{8}$/.test(codigo)
        ? codigo
        : undefined,
    erro:
      erro === 'codigo' || erro === 'casa' || erro === 'limite'
        ? erro
        : undefined,
  }),
  loader: () => readHouseholdsList(),
  headers: () => sessionLinkHeaders,
  component: TvPage,
  pendingComponent: pendingShape('person'),
})

function TvPage() {
  const { codigo, erro } = Route.useSearch()
  return (
    <TvPairingScreen
      households={Route.useLoaderData()}
      code={codigo ?? ''}
      error={erro}
    />
  )
}
