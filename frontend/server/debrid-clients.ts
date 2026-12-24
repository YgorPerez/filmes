// The services that play, one client each. A service missing here has its key
// kept and checked (`debrid-account.ts`), and plays nothing yet.
import type { DebridClient } from './debrid-client'
import { realDebrid } from './real-debrid-client'

const CLIENTS: Partial<Record<string, (key: string) => DebridClient>> = {
  'real-debrid': realDebrid,
}

/** The client of a Casa's key; undefined when its service plays nothing. */
export const debridClient = ({
  service,
  key,
}: {
  service: string
  key: string
}) => CLIENTS[service]?.(key)

/** An account to play from. A key by itself is of Real-Debrid, the only
 * service there was. */
export type DebridAccess = DebridClient | string

export const clientOf = (access: DebridAccess) =>
  typeof access === 'string' ? realDebrid(access) : access
