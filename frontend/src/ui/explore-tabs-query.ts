import type { QueryClient } from '@tanstack/react-query'
import { arrivalsQuery } from './social-queries'

// Whether Explorar's tabs show Chegou (#1419, #1478): only when one of her
// Casas has Serviços. Its first page says so, and stays in the query cache
// for the tap that opens it. Client-safe.

export async function arrivalsTab(client: QueryClient): Promise<boolean> {
  const query = arrivalsQuery()
  try {
    const first = (await client.ensureInfiniteQueryData(query)).pages[0]
    // The engine cannot run here: nothing kept for Chegou's own read.
    if (!first) client.removeQueries(query)
    return (first?.withServices ?? 0) > 0
  } catch {
    return false
  }
}

/** Up to two initials: the first letter of the first two words. */
export const initialsOf = (name: string) =>
  name
    .split(/[\s+]+/u)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, '').charAt(0))
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase()
