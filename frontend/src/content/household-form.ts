import type {
  HouseholdCreateInput,
  HouseholdActionInput,
} from '#/content/household-inputs'
// The Casa pages' forms (#487) and what they hear back in the query. The
// new-Casa form posts to `POST /casas/nova/enviar`; a Casa page's forms to
// `POST /casas/<slug>/acao` with `acao`. Both go back to a page with
// `?feito=<notice>` or `?erro=<refusal>`. Shared by the pages and the
// server (`platform/households.ts`), so nothing here imports the engine.
//
// Fields (PT, as the other forms): `nome`, the Casa's name; `pessoas`
// (checkboxes, the new Casa's members besides the Dono), `pessoa` (the
// one to put in or take out) and `servico` (checkboxes, the TMDB ids of the
// Casa's Serviços, #494).

import { oneOf, within } from './form-fields'

export const HOUSEHOLDS_PATH = '/casas'
export const NEW_HOUSEHOLD_PATH = `${HOUSEHOLDS_PATH}/nova`
export const NEW_HOUSEHOLD_POST = `${NEW_HOUSEHOLD_PATH}/enviar`

/** A Casa's page. */
export const householdPath = (slug: string) =>
  `${HOUSEHOLDS_PATH}/${encodeURIComponent(slug)}`

/** Where a Casa page's forms post. */
export const householdActionPath = (slug: string) =>
  `${householdPath(slug)}/acao`

/** Where the Progresso da Casa's forms post (#526): "Vimos", the marking
 * sheet and the undo. */
export const householdShowsPath = (slug: string) =>
  `${householdPath(slug)}/series`

/** Where the Casa's Continuar assistindo is on its page (#526): a marking
 * comes back there. */
export const HOUSEHOLD_SHOWS_ANCHOR = 'continuar-assistindo'

/** The new Casa as the form says it, with the engine's names. */
export type NewHouseholdForm = { name: string; members: string[] }

/** What a Casa page asks, by its `acao`. */
export type HouseholdAction =
  | { kind: 'rename'; name: string }
  | { kind: 'add'; person: string }
  | { kind: 'remove'; person: string }
  | { kind: 'delete' }
  | { kind: 'services'; services: number[] }

const ACTIONS = ['renomear', 'por', 'tirar', 'excluir', 'servicos'] as const

/** What a Casa page says after a form went through. */
const HOUSEHOLD_NOTICES = [
  'criada',
  'renomeada',
  'posta',
  'tirada',
  'servicos',
] as const
export type HouseholdNotice = (typeof HOUSEHOLD_NOTICES)[number]
const isHouseholdNotice = within(HOUSEHOLD_NOTICES)

/** Why a form was refused, in `?erro=`. */
const HOUSEHOLD_REFUSALS = [
  // No name.
  'nome',
  // A name over 60 letters.
  'nome-longo',
  // The Pessoa to put in or take out is not in filmes-dados.
  'pessoa',
  // "Pôr na Casa" with no one picked (#938).
  'quem',
  // Taking out someone who is not in the Casa.
  'fora',
  // Taking out the Casa's last Dono.
  'ultimo-dono',
  // A Serviço that is not on TMDB's list of Brazil (#494).
  'servico',
  // A new Serviço while TMDB's list cannot be read.
  'servicos-fora',
  // A form with no action the page has.
  'acao',
  // The engine cannot run here, or failed in a way that passes.
  'indisponivel',
  // The engine failed in a way waiting does not fix.
  'falha',
] as const
export type HouseholdRefusal = (typeof HOUSEHOLD_REFUSALS)[number]
export const isHouseholdRefusal = within(HOUSEHOLD_REFUSALS)

/** What `/casas` says after a Casa was deleted, or when the Casa a form
 * was about is gone (another Dono deleted it, or took her out of it). */
export const isHouseholdsNotice = (value: unknown): value is 'excluida' =>
  value === 'excluida'
export const isHouseholdsRefusal = (value: unknown): value is 'casa' =>
  value === 'casa'

/** The new Casa, or why not. */
export function parseNewHousehold(
  form: HouseholdCreateInput,
): NewHouseholdForm | HouseholdRefusal {
  const name = form.name?.trim() || undefined
  if (name === undefined) return 'nome'
  return {
    name,
    members: [
      ...new Set(form.members.map((value) => value.trim()).filter(Boolean)),
    ],
  }
}

/** The action of a Casa page's form, or why not. */
export function parseHouseholdAction(
  form: HouseholdActionInput,
): HouseholdAction | HouseholdRefusal {
  const action = oneOf(ACTIONS, form.action?.trim() || undefined)
  if (action === 'excluir') return { kind: 'delete' }
  if (action === 'renomear') {
    const name = form.name?.trim() || undefined
    return name === undefined ? 'nome' : { kind: 'rename', name }
  }
  if (action === 'servicos') {
    const ids = [
      ...new Set(form.services.map((value) => value.trim()).filter(Boolean)),
    ].map(Number)
    return ids.every((id) => Number.isSafeInteger(id) && id > 0)
      ? { kind: 'services', services: ids }
      : 'servico'
  }
  if (action === undefined) return 'acao'
  const person = form.person?.trim() || undefined
  if (person === undefined) return action === 'por' ? 'quem' : 'pessoa'
  return { kind: action === 'por' ? 'add' : 'remove', person }
}

/** The query a Casa page keeps: a notice or a refusal it knows. */
export const householdSearch = (search: Record<string, unknown>) => ({
  feito: isHouseholdNotice(search.feito) ? search.feito : undefined,
  erro: isHouseholdRefusal(search.erro) ? search.erro : undefined,
})
