import type { HouseholdJson } from '@filmes/engine'
import { mergeReadFields } from '@filmes/engine/merge-fields'
import type { SessionRequestForm } from './session-request'
import type {
  HouseholdCreateInput,
  HouseholdActionInput,
  HouseholdListInput,
} from '#/content/list-mutations'
import { oneOf, within } from './form-fields'

// What a Casa's chip does to Nova Sessão (#489): its members as the
// Presentes, its Padrões on top of what the Dono had set (as a Programa),
// the Casa kept. The server's `usar-casa` (with no JavaScript) and the
// browser's tap (#1578) fill the form by this same rule.

/** A Casa as the chip knows it. */
type HouseholdFill = {
  household: string
  members: readonly string[]
  defaults: HouseholdJson['defaults']
}

/** `draft` with the Casa's members as the Presentes, its defaults on top
 * and the Casa kept. */
export const fillFromHousehold = (
  draft: Partial<SessionRequestForm>,
  household: HouseholdFill,
): Partial<SessionRequestForm> => ({
  ...mergeReadFields(
    { ...draft, attendees: [...household.members] },
    household.defaults,
  ),
  household: household.household,
})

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

// The Lista da Casa's forms (#502) and what they hear back. A Dono posts
// to `POST /casas/<slug>/lista` from the Casa's page or a Cartaz card; a
// Presente posts to `POST /participar/lista` from the Link da Sessão's film
// sheet. Each form says `acao` (`por` or `tirar`) and `filme`, and the
// Dono's may say `volta`, the page of this site to go back to (the Cartaz).
// Shared by the pages and the server, so nothing here imports the engine.

/** Where a Dono's forms post. */
export const householdListPath = (slug: string) =>
  `${householdPath(slug)}/lista`

/** Where a Presente's form posts, from the Link da Sessão. */
export const LINK_LIST_PATH = '/participar/lista'

/** What the form asks. */
export type HouseholdListForm = {
  readonly add: boolean
  readonly film: string
  /** A page of this site to go back to; absent, the Casa's page. */
  readonly back?: string
}

/** A path of this site, never another site's (`//x`, `/\x`). */
const isLocalPath = (path: string | undefined): path is string =>
  path !== undefined && /^\/(?![/\\])/.test(path)

/** The form, or null when it is not one. */
export function parseHouseholdListForm(
  form: HouseholdListInput,
): HouseholdListForm | null {
  const action = oneOf(
    ['por', 'tirar'] as const,
    form.action?.trim() || undefined,
  )
  const film = form.film?.trim() || undefined
  if (action === undefined || film === undefined || !/^tt\d+$/.test(film))
    return null
  const back = form.back?.trim() || undefined
  return {
    add: action === 'por',
    film,
    ...(isLocalPath(back) && { back }),
  }
}

/** A Dono's "Pôr na lista" with no film picked from the search (#938). */
export const noFilmPicked = (form: HouseholdListInput) =>
  form.action?.trim() === 'por' && !form.film?.trim()

/** What the Casa's page says after a list form (`?lista=`); `filme` is a
 * "Pôr na lista" with no film picked. */
export const LIST_NOTICES = ['posto', 'tirado', 'falha', 'filme'] as const
export type HouseholdListNotice = (typeof LIST_NOTICES)[number]

export const MY_LISTS = '/listas'

/** Her editor of the Lista. */
export const listEditorPath = (id: string) =>
  `${MY_LISTS}/${encodeURIComponent(id)}`

/** The Lista as anyone sees it, under her Perfil. */
export const publicListPath = (handle: string, id: string) =>
  `/u/${encodeURIComponent(handle)}/lista/${encodeURIComponent(id)}`

/** What a post did, in `?feito=`. */
const LIST_DONE = ['criada', 'salva', 'copiada', 'excluida'] as const
export type ListDone = (typeof LIST_DONE)[number]

/** Why a post was refused, in `?erro=`. */
const LIST_REFUSALS = [
  'titulo',
  'longo',
  'muitos',
  'filme',
  'falha',
  'indisponivel',
] as const
export type ListRefusal = (typeof LIST_REFUSALS)[number]

export const listDone = (value: unknown): ListDone | undefined =>
  within(LIST_DONE)(value) ? value : undefined

export const listRefusal = (value: unknown): ListRefusal | undefined =>
  within(LIST_REFUSALS)(value) ? value : undefined

/** A film on the editor: what it posts and what it shows. */
export type EditorItem = {
  readonly film: string
  readonly title: string
  readonly year: number | null
  readonly note: string
}

/** The films with the one at `index` moved `by` places (-1 up, 1 down);
 * the same films past either end. */
export function reorderFilms<T>(
  items: readonly T[],
  index: number,
  by: -1 | 1,
) {
  const to = index + by
  if (index < 0 || index >= items.length || to < 0 || to >= items.length)
    return [...items]
  const next = [...items]
  const [item] = next.splice(index, 1)
  next.splice(to, 0, item!)
  return next
}

/** The films with the one at `from` dropped at `to` (a drag). */
export function dropped<T>(items: readonly T[], from: number, to: number) {
  if (from === to || from < 0 || from >= items.length) return [...items]
  const next = [...items]
  const [item] = next.splice(from, 1)
  next.splice(Math.min(Math.max(to, 0), next.length), 0, item!)
  return next
}
