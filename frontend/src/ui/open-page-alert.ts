import type { QueryClient } from '@tanstack/react-query'
import type { PushStatus } from '@filmes/engine'
import { pushAlertQuery, readPushAlert } from '#/content/operations'

/** An open page's admin push strip (#2061), as `_owner`'s loader reads it;
 * null for anyone else. */
export const openPageAlert = (
  owner: { admin: boolean } | null,
  queryClient: QueryClient | undefined,
): Promise<PushStatus | null> =>
  owner?.admin
    ? queryClient
      ? queryClient.ensureQueryData(pushAlertQuery)
      : readPushAlert()
    : Promise.resolve(null)
