import type { ToggleWatchlistCommand } from '#/content/catalog-inputs'
import { authorize, identity, isResult, failureOf } from './form-post'
// The Galeria's "Quero ver" (#566, map #452): the toggle in a poster's menu
// puts the film on the logged-in Dono's Lista do filmes (`watchlistAdd`) or
// takes it off (`watchlistRemove`), and answers the list the film is on
// now. Server only.

import {
  personWatchlistOf,
  watchlistAdd,
  watchlistRemove,
  type Engine,
  type ErrorOutput,
  type Outcome,
} from '@filmes/engine'
import {
  parseWatchlist,
  type WatchlistAnswer,
  type WatchlistRefusal,
  type WatchlistRequest,
} from '#/content/gallery-watchlist'
import { appEngine, logEngineError } from './engine'
import type { Viewer } from './gallery-rating'

function refusalOf(outcome: { output: ErrorOutput }): WatchlistRefusal {
  const { code, reason } = outcome.output.error
  if (code === 'unknown_target') return 'alvo'
  if (reason === 'imported_watchlist') return 'importado'
  if (code === 'invalid_usage') return 'pedido'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** Writes the toggle, then reads the list the film is on now. */
async function toggle(
  engine: Engine,
  by: { person: string; author: { name: string; email: string } },
  { film, on }: WatchlistRequest,
): Promise<Outcome<WatchlistAnswer>> {
  const owner = { owner: by.person }
  const written = await engine.run(
    on ? watchlistAdd({ ...by, film }) : watchlistRemove({ ...by, film }),
    owner,
  )
  // Taking off a film on no list of hers leaves it off.
  if (
    written.exitCode !== 0 &&
    written.output.error.code !== 'unknown_watchlist'
  )
    return written
  const now = await engine.run(
    personWatchlistOf({ person: by.person, films: [film] }),
    owner,
  )
  if (now.exitCode !== 0) return now
  return { exitCode: 0, output: { watchlist: now.output[film] ?? null } }
}

/** `POST /galeria/quero-ver`: writes the toggle to the logged-in Dono, who
 * signs the commit, and answers the page's script in JSON. */
export async function toggleWatchlistAction(
  request: ToggleWatchlistCommand,
  owner: Viewer | null,
  engine: Engine,
  origin: string | undefined,
) {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const answer = (body: WatchlistAnswer) => ({ value: body })
  const asked = parseWatchlist(request.data)
  if (asked === null) return answer({ error: 'pedido' })
  const outcome = await toggle(
    engine,
    {
      person: poster.person,
      author: { name: poster.name, email: poster.email },
    },
    asked,
  )
  return answer(
    outcome.exitCode === 0 ? outcome.output : { error: refusalOf(outcome) },
  )
}

/** The "Quero ver" for the app, as the logged-in Dono. */
export const serveToggleWatchlist = async (request: ToggleWatchlistCommand) => {
  const { owner, origin } = await identity(request.http)
  return toggleWatchlistAction(request, owner, appEngine(), origin)
}
