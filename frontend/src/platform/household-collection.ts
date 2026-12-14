import type { HouseholdCollectionCommand } from '#/content/household-inputs'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
  failureOf,
} from './form-post'
// A Casa's Coleção (#656): the Casa page reads it as the logged-in Dono
// (`householdCollection`), and its forms post to `/casas/<slug>/colecao`,
// which puts a film in or takes it out and goes back to the Casa page with
// what happened (`content/household-collection.ts`). A Casa she can no
// longer see goes to the list (`?erro=casa`), as the other Casa forms.
// Server only.

import {
  addToCollection,
  householdCollection,
  removeFromCollection,
  type CollectionFilmJson,
  type Engine,
  type Outcome,
} from '@filmes/engine'
import {
  parseCollectionAction,
  type CollectionAction,
  type CollectionRefusal,
} from '#/content/household-collection'
import { HOUSEHOLDS_PATH, householdPath } from '#/content/household-form'
import { appEngine, logEngineError } from './engine'
import type { Owner } from './owners'

/** A film of the Coleção as the page shows it. */
export type CollectionFilm = CollectionFilmJson

/** What the Coleção needs from the engine, as the Dono. */
export interface HouseholdCollectionPort {
  read(household: string, owner: Owner): Promise<Outcome<CollectionFilm[]>>
  act(
    household: string,
    action: CollectionAction,
    owner: Owner,
  ): Promise<Outcome<unknown>>
}

export const householdCollectionFromEngine = (
  engine: Engine,
): HouseholdCollectionPort => ({
  read: async (household, owner) => {
    const read = await engine.run(householdCollection({ household }), {
      owner: owner.person,
    })
    return read.exitCode === 0
      ? { exitCode: 0, output: [...read.output.films] }
      : read
  },
  act: (household, action, owner) =>
    engine.run(
      action.kind === 'add'
        ? addToCollection({
            household,
            film: action.film,
            format: action.format,
          })
        : removeFromCollection({ household, film: action.film }),
      { owner: owner.person },
    ),
})

/** The Coleção for the page; null when it cannot be read (logged). */
export async function collectionOf(
  port: HouseholdCollectionPort,
  household: string,
  owner: Owner,
): Promise<CollectionFilm[] | null> {
  const read = await port.read(household, owner)
  if (read.exitCode === 0) return read.output
  logEngineError(read)
  return null
}

/** `POST /casas/<slug>/colecao`. */
export async function householdCollectionAction(
  request: HouseholdCollectionCommand,
  household: string,
  owner: Owner | null,
  port: HouseholdCollectionPort,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const back = (query: string) =>
    destination(`${householdPath(household)}?${query}#colecao`)
  const refused = (why: CollectionRefusal) => back(`colecao-erro=${why}`)
  const action = parseCollectionAction(request.data)
  if (typeof action === 'string') return refused(action)
  const done = await port.act(household, action, poster)
  if (done.exitCode === 0)
    return back(`colecao=${action.kind === 'add' ? 'posto' : 'tirado'}`)
  const { code } = done.output.error
  if (code === 'unknown_household')
    return destination(`${HOUSEHOLDS_PATH}?erro=casa`)
  if (code === 'unknown_target') return refused('catalogo')
  logEngineError(done)
  return refused(failureOf(done))
}

// --- the app's ---------------------------------------------------------------

const appPort = () => householdCollectionFromEngine(appEngine())

export const appHouseholdCollection = (household: string, owner: Owner) =>
  collectionOf(appPort(), household, owner)

export const serveHouseholdCollection = async (
  request: HouseholdCollectionCommand,
  household: string,
) => {
  const { owner, origin } = await identity(request.http)
  return householdCollectionAction(request, household, owner, appPort(), origin)
}
