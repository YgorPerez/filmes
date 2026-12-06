// The Notas de conteúdo of one film (#639), for the section that loads them
// when it opens: the film sheet of the Link da Sessão, and any Dono page.
// Server only. Does the Dog Die is a network source, so only a Dono or
// whoever holds a signed Session link may ask.

import { contentNotes, type ContentNotes, type Engine } from '@filmes/engine'
import type { SessionLinkSearch } from '#/content/session-link-address'
import { appEngine, logEngineError } from './engine'
import { serverEnv } from './server-env'
import { signedSession } from './session-link'

/** Who asks: a logged-in Dono, or the link of the page. */
export type NotesAsker = {
  readonly owner: boolean
  readonly link: SessionLinkSearch | null
  readonly database: string
}

/** The film's notes, or null: the asker may not, or the engine refused
 * (a film out of the Catálogo). */
export async function contentNotesFor(
  engine: Engine,
  film: string,
  { owner, link, database }: NotesAsker,
): Promise<ContentNotes | null> {
  if (!owner && (link === null || signedSession(link, database) === null))
    return null
  const outcome = await engine.run(contentNotes({ film }))
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return null
}

/** `contentNotesFor`, for the app. */
export const appContentNotes = (
  film: string,
  asker: Omit<NotesAsker, 'database'>,
) =>
  contentNotesFor(appEngine(), film, {
    ...asker,
    database: serverEnv().AUTH_DATABASE_PATH,
  })
