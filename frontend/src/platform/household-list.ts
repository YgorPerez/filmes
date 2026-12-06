// The Lista da Casa (#502) in the app: its section on the Casa's page, with
// a Catálogo search to put films on it; the "Queremos ver" of each Cartaz
// card; and the posts that put a film on it or take it off. A Dono posts
// as herself; a Presente posts from the Link da Sessão
// (`household-list-link.ts`). Server only.

import {
  addToHouseholdList,
  listHouseholds,
  readHousehold,
  readHouseholdList,
  removeFromHouseholdList,
  type Engine,
  type HouseholdListFilm,
  type Outcome,
} from '@filmes/engine'
import { householdPath, HOUSEHOLDS_PATH } from '#/content/household-form'
import {
  parseHouseholdListForm,
  type HouseholdListForm,
} from '#/content/household-list-form'
import { catalogSearch, type SearchAnswer } from './catalog-search'
import { appEngine, logEngineError } from './engine'
import { appPoster, formPoster, seeOther } from './form-post'
import type { Owner } from './owners'

/** The list's section of a Casa's page: its films, the latest first, and
 * the Catálogo search the Dono asked for. */
export type HouseholdListSection = {
  films: readonly HouseholdListFilm[]
  search: SearchAnswer | null
}

/** A Casa's list as a Cartaz card or the film sheet toggles it: the Casa
 * and the films on it. */
export type WantedList = {
  household: string
  name: string
  films: readonly string[]
}

const failed = (outcome: Outcome<unknown>): null => {
  if (outcome.exitCode !== 0) logEngineError(outcome)
  return null
}

/** The section of `/casas/<slug>`; null when the engine cannot run (the
 * Casa itself the page already read). */
export async function householdListSection(
  engine: Engine,
  household: string,
  owner: Owner,
  query: string | undefined,
): Promise<HouseholdListSection | null> {
  const list = await engine.run(readHouseholdList({ household }), {
    owner: owner.person,
  })
  // A Casa she is not in is the page's 404: nothing to log.
  if (list.exitCode !== 0)
    return list.output.error.code === 'unknown_household' ? null : failed(list)
  return {
    films: list.output.films,
    search:
      query === undefined
        ? null
        : await catalogSearch(engine.run, query, 'films'),
  }
}

/** The lists a Cartaz card toggles, for the Dono: the Session's Casa's
 * when it has one she is in, else each of her Casas'. Empty when she is in
 * none, or the engine cannot run. */
export async function cartazWanted(
  engine: Engine,
  owner: Owner,
  household: string | null,
): Promise<WantedList[]> {
  const as = { owner: owner.person }
  const mine = await engine.run(listHouseholds({}), as)
  if (mine.exitCode !== 0) return failed(mine) ?? []
  const casas = mine.output.households.filter(
    (h) => household === null || h.household === household,
  )
  const lists: WantedList[] = []
  for (const h of casas) {
    const list = await engine.run(
      readHouseholdList({ household: h.household }),
      as,
    )
    if (list.exitCode !== 0) return failed(list) ?? []
    lists.push({
      household: h.household,
      name: h.name,
      films: list.output.films.map((f) => f.film),
    })
  }
  return lists
}

/** The list a Presente toggles on the Link da Sessão: the Session's Casa's
 * (`household`), when she is in it, read as the Session's Dono (`owner`),
 * who signs her posts. Absent otherwise, or when the engine cannot run. */
export async function linkWanted(
  engine: Engine,
  household: string | null,
  owner: string | null,
  person: string,
): Promise<{ wanted?: { list: WantedList; signer: string } }> {
  if (household === null || owner === null) return {}
  const casa = await engine.run(readHousehold({ household }), { owner })
  if (casa.exitCode !== 0 || !casa.output.members.includes(person)) return {}
  const list = await engine.run(readHouseholdList({ household }), { owner })
  if (list.exitCode !== 0) return failed(list) ?? {}
  return {
    wanted: {
      list: {
        household,
        name: casa.output.name,
        films: list.output.films.map((f) => f.film),
      },
      signer: owner,
    },
  }
}

/** Puts the film on the list or takes it off, by `person` or the Dono. */
export const changeList = (
  engine: Engine,
  household: string,
  form: HouseholdListForm,
  owner: string,
  person?: string,
) => {
  const input = {
    household,
    film: form.film,
    ...(person !== undefined && { person }),
  }
  return engine.run(
    form.add ? addToHouseholdList(input) : removeFromHouseholdList(input),
    { owner },
  )
}

/** `POST /casas/<slug>/lista`: puts the form's film on the Casa's list or
 * takes it off, as the logged-in Dono, and goes back to `volta` or the
 * Casa's page (`?lista=posto|tirado`); a failure goes to the Casa's page,
 * which says so (`?lista=falha`). A Casa she cannot
 * see goes to the list of Casas, as its other forms. */
export async function householdListAction(
  request: Request,
  household: string,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Response> {
  const poster = formPoster(request, owner, origin)
  if (poster instanceof Response) return poster
  const page = householdPath(household)
  const form = parseHouseholdListForm(await request.formData())
  if (form === null) return seeOther(`${page}?lista=falha`)
  const done = await changeList(engine, household, form, poster.person)
  if (done.exitCode !== 0) {
    if (done.output.error.code === 'unknown_household')
      return seeOther(`${HOUSEHOLDS_PATH}?erro=casa`)
    logEngineError(done)
    return seeOther(`${page}?lista=falha`)
  }
  return seeOther(form.back ?? `${page}?lista=${form.add ? 'posto' : 'tirado'}`)
}

// --- the app's ---------------------------------------------------------------

export const appHouseholdListSection = (
  household: string,
  owner: Owner,
  query: string | undefined,
) => householdListSection(appEngine(), household, owner, query)

export const appCartazWanted = (owner: Owner, household: string | null) =>
  cartazWanted(appEngine(), owner, household)

export const serveHouseholdList = async (
  request: Request,
  household: string,
) => {
  const { owner, origin } = await appPoster(request)
  return householdListAction(request, household, owner, appEngine(), origin)
}
