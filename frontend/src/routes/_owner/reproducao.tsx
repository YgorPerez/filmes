import { createFileRoute } from '@tanstack/react-router'
import { readAudioProfile } from '#/content/people'
import { PlaybackSettings } from '#/ui/audio-profile-page'
import { pendingShape } from '#/ui/page-pending'

export const Route = createFileRoute('/_owner/reproducao')({
  validateSearch: (search: Record<string, unknown>) => ({
    pessoa:
      typeof search.pessoa === 'string' && search.pessoa !== ''
        ? search.pessoa
        : undefined,
    feito: (['salvo', 'avatar', 'pin', 'removido'] as const).find(
      (saved) => saved === search.feito,
    ),
    erro:
      typeof search.erro === 'string' && search.erro !== ''
        ? search.erro
        : undefined,
  }),
  loaderDeps: ({ search }) => ({ pessoa: search.pessoa }),
  loader: ({ deps }) => readAudioProfile({ data: deps.pessoa }),
  component: AudioProfileRoute,
  pendingComponent: pendingShape('person'),
})

function AudioProfileRoute() {
  const { pessoa, feito, erro } = Route.useSearch()
  return (
    <PlaybackSettings
      profile={Route.useLoaderData()}
      other={pessoa !== undefined}
      done={feito}
      refusal={erro !== undefined}
    />
  )
}
