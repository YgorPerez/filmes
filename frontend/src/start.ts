import {
  createCsrfMiddleware,
  createMiddleware,
  createStart,
} from '@tanstack/react-start'
import { isNotFound, isRedirect } from '@tanstack/react-router'
import { failedRequest } from '@filmes/finder/error-facts'
import { ADMIN_REQUIRED, OWNER_REQUIRED } from './content/owner'
import { serverFailed } from './platform/server-env'

// What every server function goes through. Only the server's build has this file: the browser's gets an empty one
// (`vite.config.ts`), since a page has nothing to do here and pays for each byte of the entry.

/** Refusals the page expects: a login that ended, a page of admins. */
const EXPECTED = new Set([OWNER_REQUIRED, ADMIN_REQUIRED, 'Forbidden'])

const isExpected = (error: unknown) =>
  isRedirect(error) ||
  isNotFound(error) ||
  error instanceof Response ||
  (error instanceof Error && EXPECTED.has(error.message))

/** Reports what a server function did not expect (#2929). The page gets the
 * request's number in place of the error, so the two reports are one, and
 * nothing of the server's in its message. */
const failures = createMiddleware({ type: 'function' }).server(
  async ({ next }) => {
    try {
      return await next()
    } catch (error) {
      if (isExpected(error)) throw error
      throw new Error(failedRequest(serverFailed(error)))
    }
  },
)

export const startInstance = createStart(() => ({
  // Start's own default, which an instance of ours replaces.
  requestMiddleware: [
    createCsrfMiddleware({
      filter: ({ handlerType }) => handlerType === 'serverFn',
    }),
  ],
  functionMiddleware: [failures],
}))
