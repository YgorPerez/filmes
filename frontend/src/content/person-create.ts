import { personCreateInput, type PersonCreateInput } from './people-inputs'
// What the "Acrescentar Pessoa" form of `/pessoas` posts
// (`POST /pessoas/nova/enviar`) and what the list hears back when it is
// refused: `/pessoas?erro=<refusal>` with what the Dono typed, so one typo
// does not make her start over. On success the new Pessoa's page opens with
// `?feito=criada`. Shared by the page and the server
// (`platform/people.ts`), so nothing here imports the engine.
//
// Fields (PT, as the other forms): `nome`, `apelidos` (separated by
// commas), `dono` (checkbox, `sim`), `email` and, for who is no Dono,
// `nascimento`, a child's birth year (#1222).

import { within } from './form-fields'

/** The new Pessoa as the form says it, with the engine's names
 * (`personCreate`). */
export type NewPersonForm = {
  name: string
  aliases: string[]
  owner: boolean
  email?: string
  /** A child's birth year (#1222); never a Dono's. */
  birthYear?: number
}

/** Why not, in `?erro=`. */
export const PERSON_CREATE_REFUSALS = [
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
  // The engine cannot run here, or failed in a way that passes: the reason
  // is in the log.
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258): the reason is
  // in the log.
  'falha',
] as const
export type PersonCreateRefusal = (typeof PERSON_CREATE_REFUSALS)[number]

export const isPersonCreateRefusal = within(PERSON_CREATE_REFUSALS)

/** What the Dono typed, to fill the form again after a refusal. */
export type TypedPerson = {
  name?: string
  aliases?: string
  owner?: boolean
  email?: string
  birthYear?: string
}

/** The same, as it rides in the query: the form's field names (PT). */
export type TypedQuery = {
  nome?: string
  apelidos?: string
  dono?: 'sim'
  email?: string
  nascimento?: string
}

/** What the form held. */
export const typedPerson = (form: PersonCreateInput): TypedPerson => ({
  name: form.name?.trim() || undefined,
  aliases: form.aliases?.trim() || undefined,
  owner: form.owner?.trim() === 'sim' || undefined,
  email: form.email?.trim() || undefined,
  birthYear: form.birthYear?.trim() || undefined,
})

/** The query that brings it back. */
export const queryOfTyped = (typed: TypedPerson): TypedQuery => ({
  nome: typed.name,
  apelidos: typed.aliases,
  dono: typed.owner ? 'sim' : undefined,
  email: typed.email,
  nascimento: typed.birthYear,
})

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

/** The query's values back in the form's terms. */
export const typedOfQuery = (query: TypedQuery): TypedPerson => ({
  name: query.nome,
  aliases: query.apelidos,
  owner: query.dono === 'sim' || undefined,
  email: query.email,
  birthYear: query.nascimento,
})

/** The new Pessoa, or why the form cannot make one. The engine checks the
 * rest (the slug, the address, who has it). An e-mail typed for someone
 * who is not a Dono is left out: only a Dono has one, to log in; so is a
 * birth year typed for a Dono, who is no child. */
export function parseNewPerson(
  source: FormData | PersonCreateInput,
): NewPersonForm | 'nome' | 'email' | 'nascimento' {
  const form =
    source instanceof FormData ? personCreateInput.read(source) : source
  const typed = typedPerson(form)
  if (!typed.name) return 'nome'
  const aliases = (typed.aliases ?? '')
    .split(',')
    .map((alias) => alias.trim())
    .filter((alias) => alias !== '')
  if (!typed.owner) {
    const year = typed.birthYear?.trim()
    if (!year) return { name: typed.name, aliases, owner: false }
    if (!/^\d{4}$/.test(year)) return 'nascimento'
    return { name: typed.name, aliases, owner: false, birthYear: Number(year) }
  }
  if (!typed.email) return 'email'
  return { name: typed.name, aliases, owner: true, email: typed.email }
}
