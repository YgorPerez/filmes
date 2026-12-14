import { Effect, Schema } from 'effect'
import {
  languageModule,
  withPersonLabel,
} from '../../recommendation/constraints/catalog.ts'
import {
  longestOf,
  makeReader,
  scan,
  type Claim,
  type Found,
  type ReadEffect,
  type Reader,
} from '../reader.ts'
import { phraseOf, phrasesOf, type Phrase, type Words } from '../words.ts'
import {
  searchCatalog,
  SEARCH_MIN_LENGTH,
  type FilmMatch,
} from '../../catalog/search.ts'
import { searchKey } from '../../catalog/search-key.ts'
import { similarModule } from '../../recommendation/constraints/similar.ts'
import { type EngineError, engineError } from '../../runtime/EngineError.ts'
import { Sqlite, type SqliteError } from '../../sqlite/Sqlite.ts'
import { personNamed, type NamedPerson } from '../../catalog/person-name.ts'
import { nameAt } from '../names.ts'
import {
  onlyTagLabel,
  tagLabel,
} from '../../recommendation/constraints/tags.ts'
import { tagPhrases } from '../../recommendation/tag-vocabulary.ts'
import { moodAfter } from './moods.ts'

// The original language: "filme nacional", "em português", "francês", as
// the code the Restrição takes.

export const languageReader = makeReader({
  field: 'language',
  section: 'language',
  vocabulary: Schema.Record(Schema.String, Schema.Array(Schema.String)),
  read: (words, codes) => {
    const table = Object.entries(codes).flatMap(([code, phrases]) =>
      phrases.map((phrase) => [phraseOf(phrase), code] as const),
    )
    return Effect.succeed(
      scan(words, (i) => {
        const best = longestOf(words, i, table)
        return (
          best && {
            start: i,
            end: i + best.length,
            found: {
              request: { language: best.value },
              label: languageModule.label({
                name: 'language',
                language: best.value,
              }),
            },
          }
        )
      }),
    )
  },
})

// Parecido: "parecido com Amélie", "tipo Amélie", "entre Amélie e Her". A
// title ends with its clause, at the next word another item took, or at
// the next "parecido com"; the Catálogo search, on films only, resolves
// it. Only one clear film is taken: the one with a title (any of them,
// #469) that is it whole, or the search's only one. Anything else is ambiguous, with the films found.

interface Search {
  readonly start: number
  readonly films: ReadonlyArray<FilmMatch>
  readonly clear: FilmMatch | undefined
}

interface Split {
  readonly left: Search
  readonly right: Search
  /** Where the "e" is, and where the second title starts. */
  readonly and: number
  readonly rightStart: number
}

const search = (words: Words, start: number, end: number) =>
  Effect.gen(function* () {
    const query = words.text(start, end)
    const films =
      searchKey(query).length < SEARCH_MIN_LENGTH
        ? []
        : (yield* searchCatalog({ query, kinds: ['film'] })).films
    const whole = films.filter((f) => f.exact)
    const [only] = whole.length > 0 ? whole : films
    const clear = whole.length === 1 || films.length === 1 ? only : undefined
    return { start, films, clear } satisfies Search
  })

/** The title from `start` to before `end`, and without the words that
 * only join the others at its start ("ao Poeira") when that makes it
 * clear. Else the first search with any film says what is ambiguous. */
const title = (
  words: Words,
  start: number,
  end: number,
  fillers: ReadonlySet<string>,
): Effect.Effect<Search, EngineError | SqliteError, Sqlite> =>
  Effect.gen(function* () {
    const here = yield* search(words, start, end)
    if (here.clear || start + 1 >= end || !fillers.has(words.key(start)))
      return here
    const rest = yield* title(words, start + 1, end, fillers)
    return rest.clear || here.films.length === 0 ? rest : here
  })

const found = ({ films, clear }: Search): Found =>
  clear
    ? {
        request: { similar: [clear.id] },
        label: similarModule.label({
          name: 'similar',
          films: [clear.id],
          titles: [clear.title],
        }),
      }
    : {
        candidates: films.map((f) => ({
          id: f.id,
          label: f.year === null ? f.title : `${f.title} (${f.year})`,
        })),
      }

/** Where the title from `start` ends, without the words that only join
 * the others at its end. */
const titleEnd = (
  words: Words,
  triggers: ReadonlyArray<Phrase>,
  fillers: ReadonlySet<string>,
  start: number,
) => {
  let end = start
  while (
    words.span(start, end + 1) &&
    (end === start || words.longest(end, triggers) === 0)
  )
    end += 1
  while (end > start && fillers.has(words.key(end - 1))) end -= 1
  return end
}

/** "entre X e Y" from `i`, the titles from `start` to before `end`: the
 * first "e" where both titles are clear, or else the first "e". */
const betweenClaims = (
  words: Words,
  and: ReadonlyArray<Phrase>,
  fillers: ReadonlySet<string>,
  span: { readonly i: number; readonly start: number; readonly end: number },
): Effect.Effect<ReadonlyArray<Claim>, EngineError | SqliteError, Sqlite> =>
  Effect.gen(function* () {
    const { i, start, end } = span
    const splits: Split[] = []
    for (let at = start + 1; at < end - 1; at += 1) {
      const gap = words.longest(at, and)
      if (gap === 0) continue
      splits.push({
        left: yield* title(words, start, at, fillers),
        right: yield* title(words, at + gap, end, fillers),
        and: at,
        rightStart: at + gap,
      })
      if (splits.at(-1)?.left.clear && splits.at(-1)?.right.clear) break
    }
    const chosen =
      splits.find((s) => s.left.clear && s.right.clear) ?? splits[0]
    if (!chosen) return []
    const { left, right, rightStart } = chosen
    return [
      {
        start: i,
        end: rightStart,
        quote: { start: left.start, end: chosen.and },
        found: found(left),
      },
      {
        start: rightStart,
        end,
        quote: { start: right.start, end },
        found: found(right),
      },
    ]
  })

export const similarReader = makeReader({
  field: 'similar',
  section: 'similar',
  open: true,
  vocabulary: Schema.Struct({
    phrases: Schema.Array(Schema.String),
    between: Schema.Array(Schema.String),
    and: Schema.Array(Schema.String),
  }),
  read: (words, vocabulary, context): ReadEffect =>
    Effect.gen(function* () {
      const like = phrasesOf(vocabulary.phrases)
      const between = phrasesOf(vocabulary.between)
      const and = phrasesOf(vocabulary.and)
      const triggers: Phrase[] = [...like, ...between]

      const claims: Claim[] = []
      for (let i = 0; i < words.length; i += 1) {
        // The words of "entre" (two titles) or of "parecido com" (one).
        const betweenLength = words.longest(i, between)
        const likeLength = betweenLength > 0 ? 0 : words.longest(i, like)
        const start = i + betweenLength + likeLength
        const end =
          start > i ? titleEnd(words, triggers, context.fillers, start) : start
        if (end === start) continue
        if (likeLength > 0) {
          const read = yield* title(words, start, end, context.fillers)
          claims.push({
            start: i,
            end,
            quote: { start: read.start, end },
            found: found(read),
          })
          continue
        }
        claims.push(
          ...(yield* betweenClaims(words, and, context.fillers, {
            i,
            start,
            end,
          })),
        )
      }
      return claims
    }),
})

// Com fulano (#649): "um do Kubrick", "com a Fernanda Torres", "dirigido
// por Agnès Varda". After a word of `before`, the longest name the Catálogo
// search finds as one person: the one whose whole name it is (#447), or
// the search's only one. A name of more than one person is not read, and
// comes back not understood; so is a Pessoa's name, which stays a
// Presente or the Regra's "de".

const Vocabulary = Schema.Struct({
  before: Schema.Array(Schema.String),
  max_words: Schema.Int.check(Schema.isGreaterThan(0)),
})

/** The longest clear name from `start`, up to `most` words. A longer
 * name finds no more than a shorter one, so the search stops at the
 * first that finds none. */
const longestPerson = (words: Words, start: number, most: number) =>
  Effect.gen(function* () {
    let found:
      | { readonly end: number; readonly person: NamedPerson }
      | undefined
    for (let end = start + 1; end <= start + most; end += 1) {
      if (!words.span(start, end)) break
      const person = yield* personNamed(words.text(start, end))
      if (person === null) break
      if (person) found = { end, person }
    }
    return found
  })

export const withPersonReader = makeReader({
  field: 'withPeople',
  section: 'with_person',
  vocabulary: Vocabulary,
  read: (words, vocabulary, context): ReadEffect =>
    Effect.gen(function* () {
      const before = phrasesOf(vocabulary.before)
      const claims: Claim[] = []
      for (let i = 0; i < words.length; i += 1) {
        const lead = words.longest(i, before)
        const start = i + lead
        if (lead === 0 || nameAt(words, start, context)) continue
        const found = yield* longestPerson(words, start, vocabulary.max_words)
        if (found)
          claims.push({
            start: i,
            end: found.end,
            found: {
              request: { withPeople: [found.person.id] },
              label: withPersonLabel([found.person.label]),
            },
          })
      }
      return claims
    }),
})

// Tag pedida (#587): "tipo enemies to lovers", "com a tag heist" pull the
// tag (`tags`); "só heist" keeps only its films (`onlyTags`) and pulls too,
// as "só terror" does for a Clima. The tag is any name or pt-BR label of
// the tag vocabulary (`searchTags`), after one of the words of `[tags]` (or
// of `[only]`) in its clause, with only words that join the others between
// them. A Clima wins the same words: "só terror" stays `onlyMoods`, because
// the Climas' readers come first.

const Words = Schema.Struct({ words: Schema.Array(Schema.String) })

const decode = (section: string, value: unknown) =>
  Schema.decodeUnknownEffect(Words)(value).pipe(
    Effect.mapError((error) =>
      engineError(
        'invalid_config',
        `request_reading.toml [${section}]: ${error.message}`,
      ),
    ),
  )

export const tagsReader: Reader = {
  field: 'tags',
  open: false,
  read: (words, file, context) =>
    Effect.gen(function* () {
      const pull = phrasesOf((yield* decode('tags', file['tags'])).words)
      const only = phrasesOf((yield* decode('only', file['only'])).words)
      const table = yield* (yield* Sqlite).read(tagPhrases)
      return scan(words, (i) => {
        const pulled = moodAfter(words, i, table, context, pull)
        if (pulled !== undefined)
          return {
            start: i,
            end: pulled.end,
            found: {
              request: { tags: [pulled.mood] },
              label: tagLabel([pulled.mood]),
            },
          }
        const kept = moodAfter(words, i, table, context, only)
        if (kept === undefined) return undefined
        return {
          start: i,
          end: kept.end,
          found: {
            request: { onlyTags: [kept.mood], tags: [kept.mood] },
            label: onlyTagLabel([kept.mood]),
          },
        }
      })
    }),
}
