// The services that play, one client each. A service missing here has its key
// kept and checked (`debrid-account.ts`), and plays nothing yet.
import type { DebridClient } from './debrid-client'
import { keyRenewed } from './key-rests'
import { realDebrid } from './real-debrid-client'
import { torBox } from './torbox-client'

const CLIENTS: Partial<Record<string, (key: string) => DebridClient>> = {
  'real-debrid': realDebrid,
  torbox: torBox,
}

/** The client of the key a Casa plays with, its own or a Chave do Finder
 * (`platform`); undefined when its service plays nothing. */
export function debridClient({
  service,
  key,
  platform,
}: {
  service: string
  key: string
  platform?: true
}): DebridClient | undefined {
  const client = CLIENTS[service]?.(key)
  return client && platform
    ? { ...client, cachedOnly: true, fetch: undefined }
    : client
}

/** A key saved again plays at once: it rests no more (#3451), and its plan may
 * be another one (#3603). */
export function keySaved(saved: { service: string; key: string }) {
  const client = debridClient(saved)
  if (client) keyRenewed(client)
}

/** An account to play from. A key by itself is of Real-Debrid, the only
 * service there was. */
export type DebridAccess = DebridClient | string

export const clientOf = (access: DebridAccess) =>
  typeof access === 'string' ? realDebrid(access) : access

/** One account, or all the Casa plays from, in its order (#3455). */
export type DebridAccesses = DebridAccess | readonly DebridAccess[]

export const clientsOf = (accesses: DebridAccesses) =>
  [accesses].flat().map((access) => clientOf(access))
