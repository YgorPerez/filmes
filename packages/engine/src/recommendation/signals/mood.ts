// The Clima [mood] bonus: a film line for each Clima asked for that the film
// backs (`recomendacao/sinais/clima.py`). Each Clima of the vocabulary has
// MovieLens tags and genres; a Candidate gets, per Clima, the strongest
// Evidence among them (`tags.ts`). A Clima of popularity has neither: its
// line comes from the film's IMDb votes (`mood-lines.ts`, #387). The
// Evidence has no Pessoa: it adds to the Regra's score, never to anyone's
// utility. The weight is `[mood]`, and `[popularity]` for the votes. A Tag
// do modelo (#390) pulls too, with no line. A tag backs the Clima only if it
// is one of the film's own (#439, `tags.ts`), and, for a Clima with
// `tag_genres`, only on a film of one of those IMDb genres (#530).

import { Effect } from 'effect'
import type { Mood } from '../moods.ts'
import { SLIDERS } from '../panel/index.ts'
import { moodLines } from './mood-lines.ts'
import type { Round, Signal } from './Signal.ts'

/** Whether a Painel slider pulls to the Clima at its step (#481, #484).
 * The chip then gives way to the slider's line: the larger bonus counts,
 * not the sum, and a step pulling to the Clima is at least the chip's. */
const pulledBySlider = (round: Round, m: Mood): boolean =>
  SLIDERS.some(
    (slider) => slider.pulls?.(round.panel.get(slider.name) ?? 0, m) === true,
  )

export const mood: Signal = {
  module: 'clima',
  requested: true,
  forFilm: (round) => {
    const refill = round.refillMoods
    const requested = new Set(round.moods.map((m) => m.name))
    const moods = [
      ...round.moods.filter((m) => !pulledBySlider(round, m)),
      ...(refill?.moods.filter((m) => !requested.has(m.name)) ?? []),
    ]
    return Effect.map(
      Effect.forEach(moods, (m) =>
        Effect.map(moodLines(round, m), (lines) => {
          if (!refill?.moods.some((extra) => extra.name === m.name))
            return lines
          const repeated = requested.has(m.name)
          return lines.flatMap((line) => {
            if (refill.kept(line.filmId)) return repeated ? [line] : []
            return [repeated ? { ...line, base: 2 * line.base } : line]
          })
        }),
      ),
      (lines) => lines.flat(),
    )
  },
}

// The Painel's film lines (#481): each slider's, at the number of its
// step, in the panel's order (`panel/index.ts`). Born after the port, so it
// runs last.

export const panel: Signal = {
  module: 'panel',
  requested: true,
  forFilm: (round) =>
    Effect.map(
      Effect.forEach(SLIDERS, (slider) =>
        slider.forFilm === undefined
          ? Effect.succeed([])
          : slider.forFilm(round, round.panel.get(slider.name) ?? 0),
      ),
      (lines) => lines.flat(),
    ),
}
