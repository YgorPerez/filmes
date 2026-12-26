import { ownSignInOnly } from '#/content/own-sign-in'
import { isTvCode } from '@filmes/finder/tv-code'
import { createFileRoute } from '@tanstack/react-router'
import { readHouseholdsList } from '#/content/household-collection'
import { sessionLinkHeaders } from '#/content/paths'
import { TvPairingScreen } from '#/ui/household'
import { pendingShape } from '#/ui/page-pending'

export const Route = createFileRoute('/_owner/tv')({
  validateSearch: ({
    codigo,
    celular,
    erro,
  }): {
    celular: 'sim' | undefined
    codigo: string | undefined
    erro: 'codigo' | 'casa' | 'limite' | undefined
  } => ({
    celular: celular === 'sim' ? 'sim' : undefined,
    codigo: typeof codigo === 'string' && isTvCode(codigo) ? codigo : undefined,
    erro:
      erro === 'codigo' || erro === 'casa' || erro === 'limite'
        ? erro
        : undefined,
  }),
  loader: async ({ context }) => {
    await ownSignInOnly(context.owner)
    return readHouseholdsList()
  },
  headers: () => sessionLinkHeaders,
  component: TvPage,
  pendingComponent: pendingShape('person'),
})

function TvPage() {
  const { codigo, erro, celular } = Route.useSearch()
  return (
    <TvPairingScreen
      households={Route.useLoaderData()}
      phone={celular === 'sim'}
      code={codigo ?? ''}
      error={erro}
    />
  )
}
