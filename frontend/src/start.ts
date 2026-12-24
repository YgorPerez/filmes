import {
  createCsrfMiddleware,
  createMiddleware,
  createStart,
} from '@tanstack/react-start'
import { reportThrown } from './platform/server-failures'

// What every server function goes through. Only the server's build has this file: the browser's gets one with just
// how it reads (`ui/page-reads.ts`, given by `vite.config.ts`), since a page pays for each byte of the entry.

const failures = createMiddleware({ type: 'function' }).server(({ next }) =>
  reportThrown(async () => next()),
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
