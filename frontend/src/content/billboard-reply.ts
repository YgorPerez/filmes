// What the Cartaz's reply route says back to the Session's page, in its
// query: what happened (`feito`), why not (`erro`), and the note of the
// warnings and the acrescentar (`nota`). Client-safe.

import { within } from './form-fields'

/** `aberta`: the form opened the Session; `regerada`: a reply took films
 * off or brought an acrescentar, and the Recomendação was redone;
 * `anotada`: only stars and comments, kept in the Session;
 * `perguntas-gravadas` and `perguntas-descartadas`: the Dono's decision on
 * a Presente's Perguntas par a par (#181); `contada`: the Feedback was
 * recorded and the Sessão closed; `corrigida`: a told Sessão's Feedback
 * was replaced (#344); `hoje`: a Dono confirmed tonight's film (#398);
 * `vistos` and `vistos-nenhum`: the Quem já viu? marks were recorded and
 * the Recomendação redone, or nothing was marked (#543); `ja-contada`:
 * her Contar came after another Dono's and was refused, and the Cartaz
 * says who told it (#1287). */
const SESSION_NOTICES = [
  'aberta',
  'regerada',
  'anotada',
  'perguntas-gravadas',
  'perguntas-descartadas',
  'contada',
  'corrigida',
  'hoje',
  'vistos',
  'vistos-nenhum',
  'ja-contada',
] as const
export type SessionNotice = (typeof SESSION_NOTICES)[number]
export const isSessionNotice = within(SESSION_NOTICES)

const REPLY_REFUSALS = [
  'nada',
  // The acrescentar has words the reading did not take (`palavra`, one
  // per run): nothing was recorded until the Dono sends it as it is.
  'leitura',
  'texto',
  'fechada',
  'regerar',
  // Hoje é este (#398): the film is no longer on the list, or whoever
  // confirms is no Dono among the Presentes.
  'hoje',
  'hoje-presente',
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258).
  'falha',
] as const
export type ReplyRefusal = (typeof REPLY_REFUSALS)[number]
export const isReplyRefusal = within(REPLY_REFUSALS)

/** A note's token: what `rememberNote` gave. */
export const isNoteToken = (value: unknown): value is string =>
  typeof value === 'string' && /^[\w-]{1,64}$/.test(value)
