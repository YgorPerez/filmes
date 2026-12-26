import {
  createCsrfMiddleware,
  createMiddleware,
  createStart,
} from '@tanstack/react-start'
import { profileRefusal } from './platform/profile-session'
import { reportThrown } from './platform/server-failures'

// What every server function goes through. Only the server's build has this file: the browser's gets one with just
// how it reads (`ui/page-reads.ts`, given by `vite.config.ts`), since a page pays for each byte of the entry.

const failures = createMiddleware({ type: 'function' }).server(({ next }) =>
  reportThrown(async () => next()),
)

/** A route of its own that asks who she is in a profile it does not open
 * answers 403 (#3676). A server function says so in its error. */
const refusals = createMiddleware().server(async ({ next, handlerType }) => {
  try {
    return await next()
  } catch (error) {
    const refusal = handlerType === 'router' ? profileRefusal(error) : null
    if (refusal) return refusal
    throw error
  }
})

export const startInstance = createStart(() => ({
  // Start's own default, which an instance of ours replaces.
  requestMiddleware: [
    createCsrfMiddleware({
      filter: ({ handlerType }) => handlerType === 'serverFn',
    }),
    refusals,
  ],
  functionMiddleware: [failures],
}))
