// Gênero e tag no pedido (#1073): an IMDb genre or a tag of the vocabulary
// outside the Climas, read as the Filtros de lista (#988) send them.
// - After a negation in its clause, with only words that join the others
//   between them ("nada de animação", "sem documentário"), it is excluded:
//   an IMDb genre of `[imdb_genres]` goes in `filters.exclude.genres`, any
//   other tag of the vocabulary in `filters.exclude.tags`.
// - As the head of its clause, by the rule of `[genre_nouns]` ("um noir
//   dos anos 40", "uma animação", "filme de faroeste"; #532), it is the
//   core of the request: an IMDb genre goes in `filters.include.genres`,
//   another tag is "só de uma tag" (`onlyTags`, which pulls too, #587).
// The item takes only the genre's words (and the negation's), so another
// reader's item of as many words wins: this reader is the last, and a
// Clima, Nada lento or the Painel keep the words they read before
// (#532, #272).

import { Effect, Schema } from 'effect'
import { listFiltersLabel } from '../../catalog/list-filters.ts'
import { onlyTagLabel } from '../../recommendation/constraints/only-tag.ts'
import { tagPhrases } from '../../recommendation/tag-vocabulary.ts'
import { engineError } from '../../runtime/EngineError.ts'
import { Sqlite } from '../../sqlite/Sqlite.ts'
import {
  longestOf,
  scan,
  type Claim,
  type ReadFields,
  type Reader,
} from '../reader.ts'
import { phraseOf, type Phrase, type Words } from '../words.ts'
import { MoodSynonyms, moodAfter, moodTable } from './moods.ts'
import { headStart, headsOf, hedged, type Heads } from './only-moods.ts'

/** Each IMDb genre (as `generos_imdb` names it) and its phrases. */
const ImdbGenres = Schema.Record(Schema.String, Schema.Array(Schema.String))

type Value =
  | { readonly genre: string; readonly tag?: undefined }
  | { readonly tag: string; readonly genre?: undefined }

type Table = ReadonlyArray<readonly [Phrase, Value]>

/** The genres first: a phrase that names a genre and a tag ("noir") is
 * the genre, as the first entry wins a tie. A tag whose words only join
 * the others is left out. */
const tableOf = (
  genres: typeof ImdbGenres.Type,
  tags: ReadonlyArray<readonly [ReadonlyArray<string>, string]>,
  fillers: ReadonlySet<string>,
): Table => [
  ...Object.entries(genres).flatMap(([genre, phrases]) =>
    phrases.map((phrase) => [phraseOf(phrase), { genre }] as const),
  ),
  ...tags
    .filter(([phrase]) => phrase.some((key) => !fillers.has(key)))
    .map(([phrase, tag]) => [phrase, { tag }] as const),
]

const excluded = (value: Value): ReadFields => ({
  filters: {
    exclude:
      value.genre !== undefined
        ? { genres: [value.genre] }
        : { tags: [value.tag] },
  },
})

const core = (value: Value): ReadFields =>
  value.genre !== undefined
    ? { filters: { include: { genres: [value.genre] } } }
    : { onlyTags: [value.tag], tags: [value.tag] }

const labelOf = (request: ReadFields): string =>
  request.filters
    ? listFiltersLabel(request.filters)
    : onlyTagLabel(request.onlyTags ?? [])

const claim = (start: number, end: number, request: ReadFields): Claim => ({
  start,
  end,
  found: { request, label: labelOf(request) },
})

/** The genre or tag at `i` as the head of its clause. */
const headAt = (words: Words, i: number, table: Table, heads: Heads) => {
  const found = longestOf(words, i, table)
  if (found === undefined || hedged(words, i, heads.hedges)) return undefined
  const start = headStart(words, i, heads)
  return start === undefined || !words.span(i, i + found.length)
    ? undefined
    : claim(i, i + found.length, core(found.value))
}

export const filtersReader: Reader = {
  field: 'filters',
  open: false,
  read: (words, file, context) =>
    Effect.gen(function* () {
      const genres = yield* Schema.decodeUnknownEffect(ImdbGenres)(
        file['imdb_genres'],
      ).pipe(
        Effect.mapError((error) =>
          engineError(
            'invalid_config',
            `request_reading.toml [imdb_genres]: ${error.message}`,
          ),
        ),
      )
      const synonyms = yield* Schema.decodeUnknownEffect(MoodSynonyms)(
        file['moods'],
      ).pipe(
        Effect.mapError((error) =>
          engineError(
            'invalid_config',
            `request_reading.toml [moods]: ${error.message}`,
          ),
        ),
      )
      const heads = yield* headsOf(file, yield* moodTable(synonyms))
      const tags = yield* (yield* Sqlite).read(tagPhrases)
      const table = tableOf(genres, tags, context.fillers)
      return scan(words, (i) => {
        const negated = moodAfter(words, i, table, context, context.negations)
        return negated === undefined
          ? headAt(words, i, table, heads)
          : claim(i, negated.end, excluded(negated.mood))
      })
    }),
}
