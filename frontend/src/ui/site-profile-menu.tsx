import { personColors } from '@filmes/engine/person-colors'
import { changeSiteProfile } from '#/content/profile-change'
import { householdPath } from '#/content/session-request'
import { readProfileFaces } from '#/content/profile-faces'
import { ProfileMenu } from './ds/profile-menu'
import type { MenuRead } from './ds/profile-menu-props'
import { leaving } from './profile-follow'

// Her face at the end of the bar, signed in with a Conta (#3678): the profiles of all her Casas, one tap away.

/** The faces of who signed in, each with the Casa it opens in. */
export async function loadFaces(): Promise<MenuRead & { own: Own }> {
  const { own, households } = await readProfileFaces()
  const mine = own && { ...own, own: true }
  return {
    own: mine,
    households: households.map((household) => ({
      ...household,
      faces: household.faces.map((face) => ({
        ...face,
        household: household.id,
        own: face.person === own?.person,
      })),
    })),
    ...(households[0] && { inviteHref: householdPath(households[0].id) }),
  }
}
type Own = MenuRead['households'][number]['faces'][number] | null

const change = leaving(changeSiteProfile())

export function SiteProfileMenu({
  owner: { person, name, avatar },
}: {
  owner: { person: string; name: string; avatar?: string | undefined }
}) {
  const face = {
    person,
    name,
    avatar: {
      initial: name.slice(0, 1).toUpperCase(),
      color: personColors([person]).get(person) ?? 1,
      ...(avatar && { id: avatar }),
    },
  }
  return (
    <ProfileMenu
      viewers={[face]}
      households={[]}
      load={loadFaces}
      change={change}
      createHref="/casas/nova"
      forgotHref="/auth/pin"
    />
  )
}
