import type { OtherReleases } from './shown-entry.ts'

/** What a target names (`seen:olga.tt0214341`, `Q42`, `tt0214341`), with the entry shown in the place of a Título's
 * id: a Curtida on a mark of either id is on the one mark she has. */
export const shownTarget = (releases: OtherReleases, target: string): string =>
  target.replace(/tt\d+$/u, releases.shown)
