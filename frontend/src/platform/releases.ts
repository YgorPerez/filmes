// The Lançamentos page (#641): the engine's `releases` (#640) for the
// logged-in Dono, her Nota prevista on the Catálogo's films, and Today, so
// the page splits what is in cinemas from what is coming. Server only.

import {
  releases,
  requestToday,
  type Engine,
  type Release,
  type ReleaseSort,
} from '@filmes/engine'
import { appEngine, logEngineError } from './engine'

export type ReleasesPage = {
  /** `YYYY-MM-DD`: a release on it or before is in cinemas. */
  readonly today: string
  readonly items: ReadonlyArray<Release>
  readonly warnings: ReadonlyArray<string>
}

/** The page, or null when the engine refused it (the log says why). */
export async function releasesPage(
  engine: Engine,
  viewer: string,
  sort: ReleaseSort,
): Promise<ReleasesPage | null> {
  const [today, listed] = await Promise.all([
    engine.run(requestToday),
    engine.run(releases({ viewer, sort }), { owner: viewer }),
  ])
  if (listed.exitCode !== 0) {
    logEngineError(listed)
    return null
  }
  // Today never fails: it only reads `FILMES_HOJE` or the clock.
  return { today: today.exitCode === 0 ? today.output : '', ...listed.output }
}

export const appReleases = (viewer: string, sort: ReleaseSort) =>
  releasesPage(appEngine(), viewer, sort)
