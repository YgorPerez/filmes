// Conhecido ↔ Desconhecido (#481): the `[popularity]` bonus of the Climas
// conhecido and desconhecido (#387), times the step's number. A positive
// number pulls the known films (the conhecido's line), a negative one the
// unknown (the desconhecido's), and 0 adds nothing. The two Climas are the
// steps 2 and 4: asked as a Clima, the line is the same. When the Clima of
// the same end is asked too, the larger bonus counts, not the sum: the
// Clima's line gives way to the slider's (`pulls`, `signals/mood.ts`).

import { Effect } from 'effect'
import { readMoods, type Popularity } from '../moods.ts'
import { popularityLines } from '../signals/popularity.ts'
import type { Round } from '../signals/Signal.ts'
import type { Slider } from './Slider.ts'

/** The end the slider's number pulls to, if any. */
const popularityEnd = (value: number): Popularity | null =>
  value > 0 ? 'known' : value < 0 ? 'unknown' : null

export const popularity: Slider<'popularity'> = {
  name: 'popularity',
  pulls: (value, mood) =>
    mood.popularity !== null && mood.popularity === popularityEnd(value),
  forFilm: (round: Round, value: number) =>
    Effect.gen(function* () {
      const end = popularityEnd(value)
      if (end === null) return []
      const mood = (yield* readMoods).find((m) => m.popularity === end)
      return popularityLines(round, mood?.name ?? end, end).map((line) => ({
        ...line,
        base: line.base * Math.abs(value),
      }))
    }),
}
