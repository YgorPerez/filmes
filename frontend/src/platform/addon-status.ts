// The Stremio addons on Operações (#3606): which ones this server asks and
// whether each one rests. `stremio.ts` keeps an addon's address to itself, so
// none can leave from here.
import { requireAdmin } from '#/content/owner'
import { addonStatuses } from '../../server/sources'

/** Each active addon; anyone but an admin is refused. */
export function addonStatusPage(owner: { admin: boolean } | null) {
  requireAdmin(owner)
  return addonStatuses()
}
