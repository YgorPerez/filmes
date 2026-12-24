import type { QueryClient } from '@tanstack/react-query'
import { pushAlertQuery, readPushAlert } from './operations'

/** The push strip a page's loader reads (`_owner`, a title's page, an open
 * page): the cached query on the client, the server fn on the server; null
 * for anyone but an admin. */
export const adminPushAlert = (
  owner: { admin: boolean } | null,
  queryClient: QueryClient | undefined,
) =>
  owner?.admin
    ? queryClient
      ? queryClient.ensureQueryData(pushAlertQuery)
      : readPushAlert()
    : null
