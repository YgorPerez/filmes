// A device's id is 16 hexadecimal digits, and about 1 in 1,000 reads as a number (`12e4567890123456`). The router
// would parse it, lose its digits and rewrite the address before the Casa's page saw it, so the server quotes it
// first: the router keeps a quoted value as text (#3039).

import { sessionLinkHeaders } from '#/content/paths'

const HOUSEHOLD_PAGE = /^\/casas\/[a-z0-9-]+$/

const readsAsNumber = (value: string) => {
  try {
    return typeof JSON.parse(value) === 'number'
  } catch {
    return false
  }
}

/** The way to the same approval with its device and Pessoa quoted, when one of
 * them reads as a number; null for any other address, a quoted one too. */
export function approvalRequestRedirect(request: Request): Response | null {
  const { pathname, searchParams } = new URL(request.url)
  if (request.method !== 'GET' || !HOUSEHOLD_PAGE.test(pathname)) return null
  if (!searchParams.has('aprovar')) return null
  const numbers = ['aparelho', 'perfil'].flatMap((key) => {
    const value = searchParams.get(key)
    return value !== null && readsAsNumber(value) ? [{ key, value }] : []
  })
  if (numbers.length === 0) return null
  for (const { key, value } of numbers)
    searchParams.set(key, JSON.stringify(value))
  // No fragment: the browser carries `#tvs` over.
  return new Response(null, {
    status: 302,
    headers: {
      ...sessionLinkHeaders,
      Location: `${pathname}?${searchParams}`,
    },
  })
}
