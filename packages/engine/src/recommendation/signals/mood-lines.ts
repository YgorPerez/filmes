import { Effect } from 'effect'
import type { Mood, Popularity } from '../moods.ts'
import type { Round } from './Signal.ts'
import { strongest } from './tags.ts'
import { factId, pyInt } from '../../compat/fact-id.ts'
import { makeEvidence, type Evidence } from '../../evidence/Evidence.ts'
import { popularityStrength } from '../../evidence/ruler.ts'
import { integerText } from '../../evidence/wording.ts'

// A Clima's film lines, by its tags and genres or, for a Clima of
// popularity, by the IMDb votes (#387). Shared by the Clima signal
// (`mood.ts`) and the Painel's sliders that pull a Clima (`panel/`).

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

// The pull of a Clima of popularity, conhecido or desconhecido (#387): a
// film line from the film's IMDb votes, with no tags or genres. The votes
// sit on a log scale between `[popularity] votes_low` and `votes_high`
// (#386); conhecido pulls the films above its middle (31,623 votes with
// 1,000 and 1,000,000), desconhecido those below, and a film at the middle
// gets no line. The scale is fixed, not a percentile over the Round's
// Candidates: those already passed the Vetos and Restrições, and the pull
// would change with an unrelated "nada de terror".

/** The `fato_id` prefix of the line. */
const POPULARITY_TABLE = 'popularidade'

/** How far the film answers the Clima, from 0 to 1. */
const pull = (
  popularity: Popularity,
  votes: number,
  { votes_low: low, votes_high: high }: Round['weights']['popularity'],
): number => {
  const scale =
    (Math.log10(votes) - Math.log10(low)) / (Math.log10(high) - Math.log10(low))
  const position = Math.min(1, Math.max(0, scale))
  return Math.max(
    0,
    popularity === 'known' ? 2 * position - 1 : 1 - 2 * position,
  )
}

/** The Clima's line for each Candidate that answers it. */
export const popularityLines = (
  round: Round,
  name: string,
  popularity: Popularity,
): Evidence[] => {
  const weights = round.weights.popularity
  const out: Evidence[] = []
  for (const [filmId, film] of round.candidates) {
    const share = pull(popularity, film.votes, weights)
    if (share <= 0 || weights.weight === 0) continue
    out.push(
      makeEvidence({
        person: null,
        filmId,
        text: `Clima ${name}: ${integerText(film.votes)} votos no IMDb`,
        source: 'IMDb',
        date: film.imdbVotesDate,
        strength: popularityStrength(),
        kind: 'metadata',
        factId: factId(POPULARITY_TABLE, filmId, popularity, pyInt(film.votes)),
        base: weights.weight * share,
        countsAsFact: false,
      }),
    )
  }
  return out
}
