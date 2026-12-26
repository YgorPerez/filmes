import { createIsomorphicFn } from '@tanstack/react-start'
import { BORROWED_PROFILE } from './profile-reasons'

/** The page's answer is then a 403 (`withProfileRefusal`). */
const noted = createIsomorphicFn().server(async () => {
  const { noteRefusal } = await import('#/platform/server-env')
  noteRefusal(BORROWED_PROFILE)
})

/** The loader's `read` of a page that is all of her own sign-in (#3677): in a profile someone else opened the page says
 * so, and not with its parts missing. */
export async function withOwnSignIn<A>(
  owner: { borrowed?: true } | null,
  read: () => Promise<A>,
): Promise<A> {
  if (!owner?.borrowed) return read()
  await noted()
  throw new Error(BORROWED_PROFILE)
}
