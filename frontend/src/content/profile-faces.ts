import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { OWNER_REQUIRED } from './required'
import { householdPath } from './session-request'

/** The faces the menu and the picker offer (#3678): of who signed in, whatever
 * profile is open, also with none. */
const readProfileFaces = createServerFn({ method: 'GET' }).handler(async () => {
  const { openableFaces } = await import('#/platform/owners')
  setResponseHeader('Cache-Control', 'private, no-store')
  const faces = await openableFaces(getRequest())
  if (!faces) throw new Error(OWNER_REQUIRED)
  return faces
})

/** The faces of who signed in, each with the Casa it opens in. */
export async function loadFaces() {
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
    // Only her own sign-in puts someone in the Casa: on its browser, where
    // nobody signed in, the page would refuse.
    ...(own &&
      households[0] && { inviteHref: householdPath(households[0].id) }),
  }
}
