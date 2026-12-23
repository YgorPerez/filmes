import { createFileRoute } from '@tanstack/react-router'
import { readAudioProfile } from '#/content/people'
import { MyProfile } from '#/ui/my-profile-page'

// Meu perfil (#2961), from Ajustes: her Avatar, her PIN and the theme, or
// those of a Pessoa she keeps (`?pessoa=`).
export const Route = createFileRoute('/_owner/voce_/perfil')({
  validateSearch: (search: {
    pessoa?: string
    feito?: string
    erro?: string
  }) => search,
  loaderDeps: ({ search }) => ({ pessoa: search.pessoa }),
  loader: ({ deps }) => readAudioProfile({ data: deps.pessoa }),
  component: MyProfileRoute,
})

function MyProfileRoute() {
  const { pessoa, feito, erro } = Route.useSearch()
  return (
    <MyProfile
      profile={Route.useLoaderData()}
      other={!!pessoa}
      done={feito === 'pin' || feito === 'removido' ? feito : undefined}
      refusal={!!erro}
    />
  )
}
