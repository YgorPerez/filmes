import type { GuestImportRefusal } from '#/content/guest-link'
import { GUEST_IMPORT } from './guest-link.copy'

/** The fold's refusals in its own words, by the form that posted. */
export const MORE_REFUSALS: Partial<Record<GuestImportRefusal, string>> =
  GUEST_IMPORT.more.refusals

/** Whether a refusal of the fold's forms is told under them, not over the
 * page. */
export const moreRefusal = (refusal: GuestImportRefusal | undefined) =>
  refusal !== undefined && MORE_REFUSALS[refusal] !== undefined
