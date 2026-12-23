import { AS_FOLLOWER } from '#/content/paths'
import { asFollowerSearch } from '#/content/owner'
import { historyWatchPath } from '#/content/person-action'
import { buttonClass } from './ds/button-class'

// What the pieces of a Perfil share (#2984).

/** The latest of the Diário: two lines of three on the phone, one of six where it is wide. */
export const LATEST_GRID = 'grid grid-cols-3 gap-3 min-[560px]:grid-cols-6'

/** The action beside a section's title, on the title's line. */
export const HEAD_ACTION = buttonClass({
  variant: 'quiet',
  className: '-my-2.5 -mr-2 shrink-0 text-control-m',
})

/** The id that, in the address of an entry, is the whole Diário: a route of its own would weigh on every page. */
export const WHOLE = 'tudo'

/** A Perfil's whole Diário, or as one of her followers sees her own. */
export const wholeDiaryPath = (handle: string, asFollower = false) =>
  `${historyWatchPath(handle, WHOLE)}${asFollower ? `?como=${AS_FOLLOWER}` : ''}`

/** Whether the address reads her own as one of her followers does: read by the page, not by its `validateSearch`, which
 * every page would load. */
export const followerIn = (search: object) =>
  asFollowerSearch((search as { como?: unknown }).como)
