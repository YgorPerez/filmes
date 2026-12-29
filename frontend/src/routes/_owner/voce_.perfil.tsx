import { createFileRoute } from '@tanstack/react-router'
import { profileNotice } from '#/content/owner'
import { readAudioProfile } from '#/content/people'
import { readProfileSwitch } from '#/content/profile-reads'
import { MyProfile } from '#/ui/my-profile-page'
import { savesAnswered } from '#/ui/preference-saves'
import { onReadAgain } from '#/ui/read-again'

// Editar perfil (#2961, #3685), from Você: her Avatar, her PIN and the theme, or
// those of a Pessoa she keeps (`?pessoa=`). In a profile someone else opened,
// the switches of its Perfil too (`?perfil=` says what they did): Conta, where
// they are, does not open there (#3671).
export const Route = createFileRoute('/_owner/voce_/perfil')({
  validateSearch: (search: {
    pessoa?: string
    feito?: string
    erro?: string
    perfil?: string
  }) => search,
  loaderDeps: ({ search }) => ({ pessoa: search.pessoa }),
  loader: async (page) => {
    await savesAnswered(page)
    const { deps, context } = page
    const switches = context.owner.borrowed && deps.pessoa === undefined
    const [profile, visibility] = await Promise.all([
      readAudioProfile({ data: deps.pessoa }),
      switches ? readProfileSwitch() : null,
    ])
    return { profile, visibility }
  },
  shouldReload: onReadAgain,
  component: MyProfileRoute,
})

function MyProfileRoute() {
  const { pessoa, feito, erro, perfil } = Route.useSearch()
  return (
    <MyProfile
      {...Route.useLoaderData()}
      other={!!pessoa}
      borrowed={Route.useRouteContext().owner.borrowed}
      notice={profileNotice(perfil)}
      done={feito}
      refusal={!!erro}
    />
  )
}
