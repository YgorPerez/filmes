// A watch given in the app (#1742), as the tests write one where they used
// to write a Diário entry (#1744): a Nota or a Já vi on the film page, of
// today unless the test names the day (`null`: "não lembro").

import { Effect } from 'effect'
import { personSeen } from '../../src/index.ts'

export interface TestWatch {
  readonly film: string
  /** `YYYY-MM-DD`; `null`: "não lembro"; today when absent. */
  readonly watched?: string | null
  /** 1 to 10. */
  readonly rating?: number
  readonly text?: string
  readonly spoiler?: boolean
  readonly private?: boolean
  readonly rewatch?: boolean
}

/** Her watch of the film, and what names it. */
export const watch = (person: string, fields: TestWatch) =>
  Effect.map(
    personSeen({
      person,
      film: fields.film,
      source: 'página do filme',
      watched: fields.watched === undefined ? 'today' : fields.watched,
      ...(fields.rating !== undefined && { rating: `${fields.rating}/10` }),
      ...(fields.text !== undefined && { text: fields.text }),
      ...(fields.spoiler !== undefined && { spoiler: fields.spoiler }),
      ...(fields.private !== undefined && { private: fields.private }),
      ...(fields.rewatch !== undefined && { rewatch: fields.rewatch }),
    }),
    (result) => ({
      id: result.seen.factId,
      title: result.seen.title,
      film: fields.film,
      target: `seen:${result.person}.${fields.film}`,
    }),
  )

export interface LegacyEntry {
  readonly film: string
  /** `null`: "não lembro". */
  readonly watched: string | null
  /** 1 to 10. */
  readonly rating?: number
  readonly rewatched?: boolean
  readonly writeup?: string
  readonly spoiler?: boolean
  readonly private?: boolean
  /** The day it was written; the day watched when absent. */
  readonly created?: string
}

/** A Diário entry as the Diário (#592) left it in the store, for the
 * start-up reload to move into the Histórico (#1744). */
export const legacyEntry = (
  docs: { readonly write: (path: string, content: string) => void },
  author: string,
  id: string,
  entry: LegacyEntry,
) =>
  docs.write(
    `diary/${author}/${id}.md`,
    [
      '---',
      `film: ${entry.film}`,
      `title: ${entry.film}`,
      `watched: ${entry.watched ?? 'null'}`,
      ...(entry.rating === undefined ? [] : [`rating: ${entry.rating}`]),
      `rewatched: ${entry.rewatched === true}`,
      `spoiler: ${entry.spoiler === true}`,
      `visibility: ${entry.private === true ? 'private' : 'public'}`,
      `created: ${entry.created ?? entry.watched ?? id.slice(0, 10)}`,
      '---',
      entry.writeup ?? '',
    ].join('\n'),
  )
