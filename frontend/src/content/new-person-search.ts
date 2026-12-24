import { within } from './form-fields'

// A page with the "Acrescentar Pessoa" form: what it reads from its query. The route's `validateSearch` reads this, so it loads on every page
// (AGENTS.md, "Peso do JavaScript"): keep forms, their parsers and server functions out of here.

/** Why not, in `?erro=`. */
const PERSON_CREATE_REFUSALS = [
  // No name, or one that makes no valid slug.
  'nome',
  // "dono" is how a request finds the Dono.
  'reservado',
  // A Pessoa with that slug exists.
  'existe',
  // The name or an alias already finds another Pessoa.
  'nome-usado',
  // A Dono without an e-mail, or one that is not an address.
  'email',
  // Another Pessoa has that e-mail.
  'email-usado',
  // A birth year that is not four digits, or gives no child's age (#1222).
  'nascimento',
  // The Conta keeps as many Pessoas as `[quotas] people` allows (#527).
  'limite-pessoas',
  // The engine cannot run here, or failed in a way that passes: the reason is in the log.
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258): the reason is in the log.
  'falha',
] as const

export type PersonCreateRefusal = (typeof PERSON_CREATE_REFUSALS)[number]

export const isPersonCreateRefusal = within(PERSON_CREATE_REFUSALS)

/** The same, as it rides in the query: the form's field names (PT). */
export type TypedQuery = {
  nome?: string
  apelidos?: string
  dono?: 'sim'
  email?: string
  nascimento?: string
}

/** The typed values a page keeps from its query: strings only. */
export function typedQuery(search: Record<string, unknown>): TypedQuery {
  const text = (value: unknown) =>
    typeof value === 'string' && value !== '' ? value : undefined
  return {
    nome: text(search.nome),
    apelidos: text(search.apelidos),
    dono: search.dono === 'sim' ? 'sim' : undefined,
    email: text(search.email),
    nascimento: text(search.nascimento),
  }
}
