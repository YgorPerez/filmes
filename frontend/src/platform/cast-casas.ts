// The Casas a Chromecast plays in (#4029). Server only.

import { castProfile } from '@filmes/engine'
import type { PlaybackPreferences } from '@filmes/finder/settings'
import { appEngine, logEngineError } from './engine'

/** The Casa as the receiver needs it, for the Pessoa who asks; `out` when she
 * is in none by that name, and `unavailable` when nobody could say. */
export type CastCasas = (
  household: string,
  person: string,
) => Promise<
  | {
      membership: string
      casa: {
        playback: boolean
        playbackTerms?: { pending: readonly string[] }
        profiles: readonly {
          person: string
          playbackProfile: PlaybackPreferences
        }[]
      }
    }
  | 'out'
  | 'unavailable'
>

export const castCasas: CastCasas = async (household, person) => {
  const found = await appEngine().run(castProfile(household), { owner: person })
  if (found.exitCode === 0) return found.output
  if (found.output.error.code === 'unknown_household') return 'out'
  logEngineError(found)
  return 'unavailable'
}
