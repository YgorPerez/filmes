// A Clima's film lines, by its tags and genres or, for a Clima of
// popularity, by the IMDb votes (#387). Shared by the Clima signal
// (`mood.ts`) and the Painel's sliders that pull a Clima (`panel/`).

import { Effect } from 'effect'
import type { Mood } from '../moods.ts'
import { popularityLines } from './popularity.ts'
import type { Round } from './Signal.ts'
import { strongest } from './tags.ts'

/** The Clima's lines, each with the `[mood]` (or `[popularity]`) bonus. */
export const moodLines = (round: Round, m: Mood) => {
  const { popularity } = m
  return popularity === null
    ? strongest(
        round,
        `Clima ${m.name}`,
        m.tags,
        m.genres,
        round.weights.mood.weight,
        {
          genome: round.weights.mood.genome_own_tags,
          movielens: round.weights.mood.movielens_own_tags,
          genres: m.tagGenres,
        },
      )
    : Effect.sync(() => popularityLines(round, m.name, popularity))
}
