import type { HouseholdListCommand } from '#/content/household-inputs'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
} from './form-post'
// The Lista da Casa (#502) in the app: its section on the Casa's page; the "Queremos ver" of each Cartaz
// card; and the posts that put a film on it or take it off. A Dono posts
// as herself; a Presente posts from the Link da Sessão
// (`household-list-link.ts`). Server only.

import {
  addToHouseholdList,
  householdSeen,
  listHouseholds,
  readHouseholdList,
  removeFromHouseholdList,
  type Engine,
  type HouseholdListFilm,
  type Outcome,
} from '@filmes/engine'
import { householdPath, HOUSEHOLDS_PATH } from '#/content/household-form'
import {
  noFilmPicked,
  parseHouseholdListForm,
  type HouseholdListForm,
} from '#/content/household-list-form'
import { appEngine, logEngineError } from './engine'
import type { WantedList } from './household-list-wanted'
import { WANTED_COPY } from '#/ui/household-list.copy'
import { shortDate } from '#/ui/dates'
import type { Owner } from './owners'

/** The list's section of a Casa's page: its films, the latest first. */
export type HouseholdListSection = {
  films: readonly HouseholdListFilm[]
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
): Promise<HouseholdListSection | null> {
  const list = await engine.run(readHouseholdList({ household }), {
    owner: owner.person,
  })
  // A Casa she is not in is the page's 404: nothing to log.
  if (list.exitCode !== 0)
    return list.output.error.code === 'unknown_household' ? null : failed(list)
  return { films: list.output.films }
}

/** What the Queremos ver search says beside each film members saw
 * (#1104): "vocês viram em 8 dez 2026", "Iara viu em ...". Empty when
 * nobody saw them or the engine cannot say. */
export async function householdSeenLines(
  engine: Engine,
  household: string,
  films: readonly string[],
  owner: Owner,
): Promise<Record<string, string>> {
  const seen = await engine.run(householdSeen({ household, films }), {
    owner: owner.person,
  })
  if (seen.exitCode !== 0) {
    if (seen.output.error.code !== 'unknown_household') failed(seen)
    return {}
  }
  const { members } = seen.output
  return Object.fromEntries(
    Object.entries(seen.output.films).map(([film, by]) => {
      const date = shortDate(
        by
          .map((p) => p.date)
          .toSorted()
          .at(-1) ?? '',
      )
      const everyone = members.length > 1 && by.length === members.length
      const names = by.map((p) => (p.person === owner.person ? null : p.name))
      return [film, WANTED_COPY.seen(everyone ? 'all' : names, date)]
    }),
  )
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
 * which says so (`?lista=falha`, or `filme` with no film picked). A Casa she cannot
 * see goes to the list of Casas, as its other forms. */
export async function householdListAction(
  request: HouseholdListCommand,
  household: string,
  owner: Owner | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const page = householdPath(household)
  const posted = request.data
  const form = parseHouseholdListForm(posted)
  if (form === null)
    return destination(
      `${page}?lista=${noFilmPicked(posted) ? 'filme' : 'falha'}`,
    )
  const done = await changeList(engine, household, form, poster.person)
  if (done.exitCode !== 0) {
    if (done.output.error.code === 'unknown_household')
      return destination(`${HOUSEHOLDS_PATH}?erro=casa`)
    logEngineError(done)
    return destination(`${page}?lista=falha`)
  }
  return destination(
    form.back ?? `${page}?lista=${form.add ? 'posto' : 'tirado'}`,
  )
}

// --- the app's ---------------------------------------------------------------

export const appHouseholdListSection = (household: string, owner: Owner) =>
  householdListSection(appEngine(), household, owner)

export const appHouseholdSeenLines = (
  household: string,
  films: readonly string[],
  owner: Owner,
) => householdSeenLines(appEngine(), household, films, owner)

export const appCartazWanted = (owner: Owner, household: string | null) =>
  cartazWanted(appEngine(), owner, household)

export const serveHouseholdList = async (
  request: HouseholdListCommand,
  household: string,
) => {
  const { owner, origin } = await identity(request.http)
  return householdListAction(request, household, owner, appEngine(), origin)
}
