import type { HouseholdListInput } from '#/content/household-inputs'
// The Lista da Casa's forms (#502) and what they hear back. A Dono posts
// to `POST /casas/<slug>/lista` from the Casa's page or a Cartaz card; a
// Presente posts to `POST /participar/lista` from the Link da Sessão's film
// sheet. Each form says `acao` (`por` or `tirar`) and `filme`, and the
// Dono's may say `volta`, the page of this site to go back to (the Cartaz).
// Shared by the pages and the server, so nothing here imports the engine.

import { oneOf } from './form-fields'
import { householdPath } from './household-form'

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
