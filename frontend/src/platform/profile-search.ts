// The people search of `/feed` (#929, map #919): the public Perfis whose
// name or handle has the text (`searchProfiles`) and the ones of the
// Pessoas she shared a Sessão or a Casa with (`followSuggestions`). The
// engine already passed both through the Visibilidade. Server only.

import {
  followSuggestions,
  searchProfiles,
  type Engine,
  type FollowSuggestion,
  type Outcome,
  type ProfileMatch,
} from '@filmes/engine'
import { appEngine, logEngineError } from './engine'

export type ProfileSearchPage = {
  /** The text searched; '' for none. */
  query: string
  /** What it found; empty without a text. */
  results: readonly ProfileMatch[]
  suggestions: readonly FollowSuggestion[]
}

/** What a read gave; empty when there was none or it failed. */
function listOf<T>(outcome: Outcome<readonly T[]> | null): readonly T[] {
  if (outcome === null) return []
  if (outcome.exitCode !== 0) {
    logEngineError(outcome)
    return []
  }
  return outcome.output
}

/** The search and the suggestions for `viewer`; a part the engine could
 * not read comes out empty. */
export async function profileSearch(
  engine: Engine,
  viewer: string,
  query: string,
): Promise<ProfileSearchPage> {
  const options = { owner: viewer }
  const [found, suggested] = await Promise.all([
    query === ''
      ? null
      : engine.run(searchProfiles({ viewer, query }), options),
    engine.run(followSuggestions({ viewer }), options),
  ])
  return {
    query,
    results: listOf(found),
    suggestions: listOf(suggested),
  }
}

/** The search for the app. */
export const appProfileSearch = (viewer: string, query: string) =>
  profileSearch(appEngine(), viewer, query)
