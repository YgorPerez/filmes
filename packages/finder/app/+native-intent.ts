import { redirectSystemPath as incoming } from '../incoming-link'
import { visit } from '../use-visit'

/** A link that opens the app: a site path, from the site or as `finder://`. */
export const redirectSystemPath = (link: { path: string; initial: boolean }) =>
  incoming({ ...link, returning: visit.begun() })
