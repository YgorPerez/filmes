import { queryOptions } from '@tanstack/react-query'
import { readSessionNote, readSurprise } from '#/content/sessions'

// What the Session's page reads apart from its loader (#1041): the note a
// reply left under `?nota=` and the film Surpreenda-me drew under
// `?surpresa=`. Neither is a loader dep, so changing them never opens the
// page again (no skeleton over the Cartaz): the screen asks for them
// itself, and the loader fills them on the server for the first load and
// for the page without the JavaScript. Client-safe.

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
