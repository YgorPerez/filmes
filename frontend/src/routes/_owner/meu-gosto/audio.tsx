import { createFileRoute } from '@tanstack/react-router'
import { readAudioProfile } from '#/content/people'
import { AudioProfilePage } from '#/ui/audio-profile-page'

export const Route = createFileRoute('/_owner/meu-gosto/audio')({
  validateSearch: (search: Record<string, unknown>) => ({
    pessoa:
      typeof search.pessoa === 'string' && search.pessoa !== ''
        ? search.pessoa
        : undefined,
    feito: search.feito === 'salvo' ? ('salvo' as const) : undefined,
    erro:
      typeof search.erro === 'string' && search.erro !== ''
        ? search.erro
        : undefined,
  }),
  loaderDeps: ({ search }) => ({ pessoa: search.pessoa }),
  loader: ({ deps }) => readAudioProfile({ data: deps.pessoa }),
  component: AudioProfileRoute,
})

function AudioProfileRoute() {
  const { pessoa, feito, erro } = Route.useSearch()
  return (
    <AudioProfilePage
      profile={Route.useLoaderData()}
      other={pessoa !== undefined}
      done={feito !== undefined}
      refusal={erro !== undefined}
    />
  )
}
