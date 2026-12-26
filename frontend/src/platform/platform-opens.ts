import {
  countPlatformCheck,
  countPlatformOpen,
  type Engine,
} from '@filmes/engine'
import type { DebridClient } from '../../server/debrid-client'
import { logEngineError } from './engine-log'

// Which plays already counted as an open of the Chave do Finder (#3452). A
// player opens several files of one play, side by side or after a failure,
// and names the play in each request; Operações counts the play once. Nothing
// here leaves the process: the engine keeps the Casa, the day and the number.

const MOST_PLAYS = 5000
/** Longer than any film with a pause in it, as the numbers of its files
 * (`source-numbers.ts`). */
const KEPT_MS = 12 * 60 * 60_000
/** When each play last opened a file, the latest at the end. */
const plays = new Map<string, number>()

/** Whether the play is new; it is known from now on. */
function begins(play: string) {
  const now = Date.now()
  const last = plays.get(play)
  plays.delete(play)
  plays.set(play, now)
  for (const [old, asked] of plays) {
    if (plays.size <= MOST_PLAYS && now - asked < KEPT_MS) break
    plays.delete(old)
  }
  return last === undefined || now - last >= KEPT_MS
}

/** Counts a link handed out through a Chave do Finder. `play` names the play
 * and its title; without one, a Download or an older app, each link counts.
 * The film plays even when the count fails. */
export async function countOpen(
  engine: Pick<Engine, 'run'>,
  household: string,
  play: string | undefined,
) {
  if (play !== undefined && !begins(play)) return
  const counted = await engine.run(countPlatformOpen(household))
  if (counted.exitCode === 0) return
  if (play !== undefined) plays.delete(play)
  logEngineError(counted)
}

/** Counts the Conferência do arquivo of one request, apart from the opens
 * (#3456), when it looks at a file through a Chave do Finder. One that joins
 * another Casa's asks nothing of the service, and counts nothing. */
export function checkCounter(engine: Pick<Engine, 'run'>, household: string) {
  let counting: Promise<void> | undefined
  const count = async () => {
    const counted = await engine.run(countPlatformCheck(household))
    if (counted.exitCode !== 0) logEngineError(counted)
  }
  return {
    looks: ({ cachedOnly }: DebridClient) => {
      if (cachedOnly) counting ??= count()
    },
    counted: async () => await counting,
  }
}
