// The elo [link] an Evidência line goes through, read back from its
// wording (`recommendation/reason.ts`), for a screen that groups the lines
// by elo (#1591): "Elenco · 2". A line grouped by its elo (#1535) has its
// own words ("com Maria Bello, de Gente Grande e Os Suspeitos"); its first
// detail still has the content path's.
//
// Pure and free of Node: the app imports it from
// `@filmes/engine/line-link`.

import { readLink, type ReasonLink } from '../recommendation/reason.ts'

/** The content path's elos a line can go through; a Declarado about the
 * entity itself has none. */
export type LineLink = Exclude<ReasonLink, 'stated'>

/** The elo of a line, or null: no content path line. */
export const lineLink = (line: {
  readonly text: string
  readonly details?: ReadonlyArray<{ readonly text: string }>
}): LineLink | null => {
  const link =
    readLink(line.text)?.link ??
    (line.details?.[0] ? readLink(line.details[0].text)?.link : undefined)
  return link === undefined || link === 'stated' ? null : link
}
