// The tag bonus (#587): a film line for each tag asked for (`tags`) that
// backs the film, by the rules of a Clima tag (`mood.ts`, `tags.ts`): one of
// the film's own tags in the Tag Genome (`[mood] genome_own_tags`) or among
// MovieLens's (`movielens_own_tags`), a Wikidata genre edge, a Tag do modelo
// from `min_confidence` or a TMDB keyword (#1404) on a film with no genome,
// or, after them, an IMDb genre. The weight is `[mood] weight`, per tag. The line says "tag:
// enemies to lovers" and is never a Fato. Born after the port: no Python
// name, so it goes at the end of the signals.

import { Effect } from 'effect'
import { makeEvidence, type Evidence } from '../../evidence/Evidence.ts'
import { moodGenreStrength } from '../../evidence/ruler.ts'
import { text } from '../../sqlite/row.ts'
import { tagText, type Tag } from '../tag-vocabulary.ts'
import { candidatesJson, type Round, type Signal } from './Signal.ts'
import { strongest } from './tags.ts'

const marks = (values: ReadonlyArray<unknown>): string =>
  values.map(() => '?').join(',')

/** The films with one of the Tag's IMDb genres, by id. */
const imdbGenreFilms = (round: Round, tag: Tag) =>
  tag.imdbGenres.length === 0
    ? Effect.succeed([] as string[])
    : Effect.map(
        round.db.all(
          `SELECT DISTINCT filme_id FROM generos_imdb WHERE genero IN (${marks(tag.imdbGenres)}) AND +filme_id IN (SELECT value FROM json_each(?)) ORDER BY filme_id`,
          ...tag.imdbGenres,
          candidatesJson(round),
        ),
        (rows) => rows.map((row) => text(row, 'filme_id')),
      )

const linesOf = (round: Round, tag: Tag) =>
  Effect.gen(function* () {
    const { mood } = round.weights
    const label = `tag: ${tagText(tag)}`
    const found = yield* strongest(
      round,
      label,
      [...new Set([...tag.genome, ...tag.movielens, ...tag.tmdb])],
      tag.genres,
      mood.weight,
      {
        genome: mood.genome_own_tags,
        movielens: mood.movielens_own_tags,
        genres: [],
      },
    )
    const lines: Evidence[] = found.map((e) => ({
      ...e,
      text: label,
      countsAsFact: false,
    }))
    const backed = new Set(lines.map((e) => e.filmId))
    for (const filmId of yield* imdbGenreFilms(round, tag)) {
      if (backed.has(filmId)) continue
      lines.push(
        makeEvidence({
          person: null,
          filmId,
          text: label,
          source: 'IMDb',
          date: round.candidates.get(filmId)?.imdbDate ?? null,
          strength: moodGenreStrength(),
          kind: 'metadata',
          factId: null,
          base: mood.weight,
          countsAsFact: false,
        }),
      )
    }
    return lines
  })

export const tag: Signal = {
  module: 'tag',
  requested: true,
  forFilm: (round) =>
    Effect.map(
      Effect.forEach(round.tags, (t) => linesOf(round, t)),
      (lines) => lines.flat(),
    ),
}
