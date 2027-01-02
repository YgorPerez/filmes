import type { QueryClient } from '@tanstack/react-query'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'

// The mark of the login this page was drawn for (`startsAccess`), which each
// start that waits on the device has (ADR 0010). Every login loads a whole
// page, so the browser keeps the one of its document.

const KEY = ['page-access']

const readAccess = createServerFn({ method: 'GET' }).handler(async () => {
  const { startsAccess } = await import('#/platform/owners')
  return startsAccess(getRequest())
})

/** On the server, before the page draws: also the one that does not open. */
export const notePageAccess = async (client: QueryClient) => {
  if (import.meta.env.SSR) client.setQueryData(KEY, await readAccess())
}

export const pageAccess = (client: QueryClient) =>
  import.meta.env.SSR
    ? (client.getQueryData<string | null>(KEY) ?? undefined)
    : document.documentElement.dataset.access
