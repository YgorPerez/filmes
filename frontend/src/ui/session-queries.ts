import { queryOptions } from '@tanstack/react-query'
import {
  readSessionNote,
  readSessionSeenCheck,
  readSurprise,
} from '#/content/sessions'

// What the Session's page reads apart from its loader (#1041): the note a
// reply left under `?nota=`, the film Surpreenda-me drew under
// `?surpresa=` and Quem já viu? (#1059), a Recomendação of its own that
// the Cartaz does not wait for. None is a loader dep, so changing them
// never opens the page again (no skeleton over the Cartaz): the screen asks
// for them itself, and the loader fills them on the server for the first
// load and for the page without the JavaScript. Client-safe.

/** The note under `token`. */
export const sessionNoteQuery = (token: string) =>
  queryOptions({
    queryKey: ['sessao', 'nota', token],
    queryFn: () => readSessionNote({ data: token }),
  })

/** The draw of Session `session` after the films of `param` (`sim` for
 * the first): deterministic, so the same address draws the same film. */
export const surpriseQuery = (session: string, param: string) =>
  queryOptions({
    queryKey: ['sessao', 'surpresa', session, param],
    queryFn: () => readSurprise({ data: { session, after: param } }),
  })

/** Quem já viu? of Session `session` at its version `version`: a new
 * version (Enviar redid the list) asks again, and never shows the list of
 * the version before. */
export const seenCheckQuery = (session: string, version: number) =>
  queryOptions({
    queryKey: ['sessao', 'quem-ja-viu', session, version],
    queryFn: () => readSessionSeenCheck({ data: session }),
  })
