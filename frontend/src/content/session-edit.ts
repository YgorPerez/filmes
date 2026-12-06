// What the edit form of an open Session (#372, map #369) posts
// (`POST /sessoes/<id>/pedido/enviar`) and what its page hears back:
// `/sessoes/<id>?feito=regerada` once the Session was redone, or
// `/sessoes/<id>/pedido?erro=<refusal>`. The fields are Nova Sessão's
// (`session-request.ts`) without the Presentes and the Regra. Shared by the
// page and the server, so nothing here imports the engine.

import { sessionPath } from './session-paths'
import {
  SESSION_REQUEST_REFUSALS,
  type SessionRequestEditForm,
  type SessionRequestForm,
} from './session-request'

/** Why not, in `?erro=`: the form's own, and the Session that was told
 * meanwhile (`fechada`) or a Dono who was not there (`ausente`). */
const SESSION_EDIT_REFUSALS = [
  ...SESSION_REQUEST_REFUSALS,
  'fechada',
  'ausente',
] as const
export type SessionEditRefusal = (typeof SESSION_EDIT_REFUSALS)[number]
export const isSessionEditRefusal = (
  value: unknown,
): value is SessionEditRefusal =>
  (SESSION_EDIT_REFUSALS as readonly unknown[]).includes(value)

/** Where the edit form goes back to: the Session's page (`sessionPath`). */
export const sessionEditBack = sessionPath

/** The address the edit form lives at. */
export const sessionEditPath = (id: string) => `${sessionEditBack(id)}/pedido`

/** The edit page with the form as the Dono left it when she saved it as a
 * Programa (#635): the note's fields in place of the version's, the
 * Presentes and the Regra left out. */
export function withEditDraft<
  P extends { readonly fields: SessionRequestEditForm },
  S extends string,
>(
  page: P | S | null,
  draft: { fields: Partial<SessionRequestForm> } | null,
): P | S | null {
  if (draft === null || page === null || typeof page === 'string') return page
  const { attendees: _a, rule: _r, by: _b, ...fields } = draft.fields
  return { ...page, fields: { moods: [], ...fields } }
}
