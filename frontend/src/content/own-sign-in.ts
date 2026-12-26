import { createIsomorphicFn } from '@tanstack/react-start'
import { BORROWED_PROFILE } from './required'

/** The page's answer is then a 403 (`withProfileRefusal`). */
const noted = createIsomorphicFn().server(async () => {
  const { noteRefusal } = await import('#/platform/server-env')
  noteRefusal(BORROWED_PROFILE)
})

/** First in the loader of a page that is all of her own sign-in (#3677): in a profile
 * someone else opened it says so, and not with its parts missing. */
export async function ownSignInOnly(owner: { borrowed?: true } | null) {
  if (!owner?.borrowed) return
  await noted()
  throw new Error(BORROWED_PROFILE)
}
