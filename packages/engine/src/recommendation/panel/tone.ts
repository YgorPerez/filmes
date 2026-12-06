// Leve ↔ Pesado (#484): the bonus of the Clima leve or sombrio, times the
// step's number, as if the Clima were asked (`[mood] weight` times the
// Strength's multiplier, with the same "Clima leve: ..." line). A positive
// number pulls the leve films, a negative one the sombrio, and 0 adds
// nothing. A nudge only: `only_mood` and `no_mood` stay the filters. When
// the Clima of the same end is asked too, the larger bonus counts, not the
// sum: the chip's line gives way to the slider's (`pulls`).

import { Effect } from 'effect'
import { readMoods } from '../moods.ts'
import { moodLines } from '../signals/mood-lines.ts'
import type { Round } from '../signals/Signal.ts'
import type { Slider } from './Slider.ts'

/** The Clima the slider's number pulls to, if any. */
const toneMood = (value: number): string | null =>
  value > 0 ? 'leve' : value < 0 ? 'sombrio' : null

export const tone: Slider<'tone'> = {
  name: 'tone',
  pulls: (value, mood) => mood.name === toneMood(value),
  forFilm: (round: Round, value: number) =>
    Effect.gen(function* () {
      const name = toneMood(value)
      const mood = (yield* readMoods).find((m) => m.name === name)
      if (mood === undefined) return []
      const lines = yield* moodLines(round, mood)
      return lines.map((line) => ({
        ...line,
        base: line.base * Math.abs(value),
      }))
    }),
}
