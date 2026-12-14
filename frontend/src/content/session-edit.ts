// What the edit form of an open Session (#372, map #369) posts
// (`POST /sessoes/<id>/pedido/enviar`) and what its page hears back:
// `/sessoes/<id>?feito=regerada` once the Session was redone, or
// `/sessoes/<id>/pedido?erro=<refusal>`. The fields are Nova Sessão's
// (`session-request.ts`) without the Presentes and the Regra. Shared by the
// page and the server, so nothing here imports the engine.

import { sessionPath } from './session-paths'
import { within } from './form-fields'
import { PROGRAM_SAVE_REFUSALS } from './programs'

/** Why not, in `?erro=`. */
const SESSION_REQUEST_REFUSALS = [
  // "Ler" with no sentence, or one longer than the engine reads.
  'frase',
  'frase-longa',
  // Nobody checked.
  'presentes',
  // "De fulano" with no Pessoa, or one who is not among the Presentes.
  'de',
  // A number field holds something else, or out of its range.
  'quantos',
  'duracao',
  'duracao-min',
  'anos',
  'crianca',
  // A Nota mínima off the engine's steps, or votes out of its range (#648).
  'nota',
  'votos',
  // "Parecido com" holds something that is not an IMDb id, or a film the
  // Catálogo does not have.
  'parecido',
  // Só o que temos with no service marked and no Casa to take them from.
  'servicos',
  // "Com" holds something that is not a Wikidata id, or a person with no
  // film in the Catálogo (#650).
  'com',
  // A Pessoa the engine does not know (removed since the page loaded).
  'pessoa',
  // Another value the engine refused.
  'pedido',
  // "Salvar como Programa" (#635): no name, a name taken, nothing marked.
  ...PROGRAM_SAVE_REFUSALS,
  // The Conta has as many open Sessions as `[quotas] open_sessions`
  // allows (#527).
  'limite-sessoes',
  // The engine cannot run here, or failed in a way that passes: the reason
  // is in the log.
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258): the reason is
  // in the log.
  'falha',
] as const
export type SessionRequestRefusal = (typeof SESSION_REQUEST_REFUSALS)[number]

export const isSessionRequestRefusal = within(SESSION_REQUEST_REFUSALS)

/** Why not, in `?erro=`: the form's own, and the Session that was told
 * meanwhile (`fechada`) or a Dono who was not there (`ausente`). */
const SESSION_EDIT_REFUSALS = [
  ...SESSION_REQUEST_REFUSALS,
  'fechada',
  'ausente',
] as const
export type SessionEditRefusal = (typeof SESSION_EDIT_REFUSALS)[number]
export const isSessionEditRefusal = within(SESSION_EDIT_REFUSALS)

/** Where the edit form goes back to: the Session's page (`sessionPath`). */
export const sessionEditBack = sessionPath

/** The address the edit form lives at. */
export const sessionEditPath = (id: string) => `${sessionEditBack(id)}/pedido`
