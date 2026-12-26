import { createIsomorphicFn } from '@tanstack/react-start'

// What a server function that needs a login says without one
// (`requireOwner`, `requireAdmin`), or in a profile someone else opened (#3676):
// expected, so no Relatório de falha (#2929).

export const OWNER_REQUIRED = 'Dono required'
export const ADMIN_REQUIRED = 'admin required'
/** It takes her own sign-in, and someone else opened her profile. */
export const BORROWED_PROFILE = 'borrowed_profile'
/** The browser is signed in, and nobody's profile is open. */
export const CHOOSE_PROFILE = 'choose_profile'
/** The page was drawn for another profile than the one open now (#3677). */
export const OTHER_PROFILE = 'other_profile'
/** The title is over the limit of the child whose profile is open (#3677). */
export const CHILD_LIMIT = 'child_limit'

/** What the profile in use does not open: the page says why. */
export const PROFILE_REFUSALS: readonly unknown[] = [
  BORROWED_PROFILE,
  CHOOSE_PROFILE,
  OTHER_PROFILE,
  CHILD_LIMIT,
]

/** The page's answer is then a 403 (`withProfileRefusal`). */
const noted = createIsomorphicFn().server(async () => {
  const { noteRefusal } = await import('#/platform/server-env')
  noteRefusal(BORROWED_PROFILE)
})

/** `beforeLoad` of a page that is all of her own sign-in (#3677): in a profile
 * someone else opened it says so, and not with its parts missing. */
export async function ownSignInOnly({
  context: { owner },
}: {
  context: { owner: { borrowed?: true } | null }
}) {
  if (!owner?.borrowed) return
  await noted()
  throw new Error(BORROWED_PROFILE)
}
