import { createFileRoute, redirect } from '@tanstack/react-router'
import { isOwnProfileRefusal, ownDestination } from '#/content/own-profile-path'
import { signInPath, loginBack } from '#/content/paths'
import { BackToOwn } from '#/ui/profile-picker'
import { changeSiteProfile } from '#/content/profile-change'
import { leaving, useProfileFollow } from '#/ui/profile-follow'
import { loadFaces } from '#/content/profile-faces'
import { OutsideShell } from '#/ui/outside-shell'

// A page of who signed in, whatever profile is open (#3678): `?ir=` says which. With nobody's open the root draws the
// picker here, which then goes on. What it does is in the loader, out of the entry.
export const Route = createFileRoute('/voltar')({
  loader: ({ context: { owner }, location }) => {
    const search = new URLSearchParams(location.searchStr)
    const to = ownDestination(search.get('ir'))
    const recusa = search.get('recusa')
    if (!owner?.borrowed || owner.casa)
      throw redirect({
        href: owner && !owner.casa ? to : signInPath(loginBack(to) ?? '/'),
        replace: true,
      })
    return {
      name: owner.name,
      to,
      refusal: isOwnProfileRefusal(recusa) ? recusa : undefined,
    }
  },
  component: BackRoute,
})

function BackRoute() {
  const { to, ...page } = Route.useLoaderData()
  // Hers for this page, and the other tabs' too.
  useProfileFollow(Route.useRouteContext().owner?.person ?? '')
  return (
    <OutsideShell>
      <BackToOwn
        {...page}
        load={loadFaces}
        change={leaving(changeSiteProfile(to))}
      />
    </OutsideShell>
  )
}
