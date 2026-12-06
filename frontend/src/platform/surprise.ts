// Surpreenda-me (#652): the film drawn from the open Session's list for the
// logged-in Dono (`surpriseDraw`), with the films drawn before it. Nothing
// is stored: the drawn films ride in the page's address. Server only.

import { surpriseDraw, type Engine, type SurpriseDraw } from '@filmes/engine'
import { appEngine, logEngineError } from './engine'

/** A draw as the Session's page shows it: the film (null once "Outro"
 * drew them all) and the films drawn before it. */
export type SurpriseState = {
  after: string[]
  draw: SurpriseDraw | null
}

/** The draw, or null when the engine refused it (the log says why). */
export async function surpriseState(
  engine: Engine,
  session: string,
  after: string[],
  viewer: string,
): Promise<SurpriseState | null> {
  const drawn = await engine.run(surpriseDraw({ session, after }), {
    owner: viewer,
  })
  if (drawn.exitCode === 0) return { after, draw: drawn.output }
  logEngineError(drawn)
  return null
}

export const appSurprise = (session: string, after: string[], viewer: string) =>
  surpriseState(appEngine(), session, after, viewer)
