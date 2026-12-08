// Só de um Clima: "só", "somente" or "apenas" and then a Clima in its
// clause ("só terror", "só filme de comédia"), with only words that join
// the others between them, is the Restrição only_mood of that Clima
// (#444). So is a genre noun of a Clima as the head of its clause ("filme
// de romance", "um suspense", "romance leve"; #532): from the start of the
// clause to the noun there are only the words of `[genre_nouns] before`
// and other Climas, and no hedge ("tipo", "meio") in the clause or
// starting the next one.
// The Clima read either way pulls the order too, as one asked for alone.
// The item takes the word, the words between and the Clima. A Clima of
// popularity has nothing to keep by, so "só conhecido" stays a Clima.

import { Effect, Schema } from 'effect'
import { onlyMoodLabel } from '../../recommendation/constraints/only-mood.ts'
import { engineError } from '../../runtime/EngineError.ts'
import { longestOf, scan, type Claim, type Reader } from '../reader.ts'
import { phrasesOf, type Phrase, type Words } from '../words.ts'
import {
  MoodSynonyms,
  moodAfter,
  moodTable,
  popularityOpposites,
} from './moods.ts'

const Only = Schema.Struct({ words: Schema.Array(Schema.String) })

const GenreNouns = Schema.Struct({
  before: Schema.Array(Schema.String),
  hedges: Schema.Array(Schema.String),
  moods: MoodSynonyms,
})

const decode = <S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  section: string,
  value: unknown,
) =>
  Schema.decodeUnknownEffect(schema)(value).pipe(
    Effect.mapError((error) =>
      engineError(
        'invalid_config',
        `request_reading.toml [${section}]: ${error.message}`,
      ),
    ),
  )

type Table = ReadonlyArray<readonly [Phrase, string]>

export interface Heads {
  readonly nouns: Table
  readonly moods: Table
  readonly before: ReadonlySet<string>
  readonly hedges: ReadonlyArray<Phrase>
}

/** The first word of the clause of the word at `i`. */
const clauseStart = (words: Words, i: number): number => {
  let at = i
  while (at > 0 && words.clause(at - 1) === words.clause(i)) at -= 1
  return at
}

const hedgeAt = (words: Words, at: number, hedges: ReadonlyArray<Phrase>) =>
  hedges.some((phrase) => phrase.every((key, n) => words.key(at + n) === key))

/** Whether one of `hedges` is anywhere in the clause of the word at `i`,
 * or starts the clause after it ("um terror, pode ser"). */
export const hedged = (
  words: Words,
  i: number,
  hedges: ReadonlyArray<Phrase>,
) => {
  let at = clauseStart(words, i)
  for (; words.clause(at) === words.clause(i); at += 1)
    if (hedgeAt(words, at, hedges)) return true
  return words.clause(at) === words.clause(i) + 1 && hedgeAt(words, at, hedges)
}

/** Where the words before the noun at `i` start, when from the start of
 * its clause there are only words of `before` and Climas; the Climas are
 * left out. */
export const headStart = (words: Words, i: number, heads: Heads) => {
  let start = clauseStart(words, i)
  let at = start
  while (at < i) {
    if (heads.before.has(words.key(at))) at += 1
    else {
      const mood = longestOf(words, at, heads.moods)
      if (mood === undefined) return undefined
      at += mood.length
      start = at
    }
  }
  return at === i ? start : undefined
}

const onlyClaim = (start: number, end: number, mood: string): Claim => ({
  start,
  end,
  found: {
    request: { onlyMoods: [mood], moods: [mood] },
    label: onlyMoodLabel([mood]),
  },
})

/** The genre noun at `i` as the head of its clause. */
const headNoun = (words: Words, i: number, heads: Heads) => {
  const noun = longestOf(words, i, heads.nouns)
  if (noun === undefined || hedged(words, i, heads.hedges)) return undefined
  const start = headStart(words, i, heads)
  return start === undefined || !words.span(start, i + noun.length)
    ? undefined
    : onlyClaim(start, i + noun.length, noun.value)
}

export const headsOf = (
  file: Readonly<Record<string, unknown>>,
  moods: Table,
) =>
  Effect.gen(function* () {
    const genre = yield* decode(GenreNouns, 'genre_nouns', file['genre_nouns'])
    const keys = new Set(
      phrasesOf(Object.values(genre.moods).flat()).map((p) => p.join(' ')),
    )
    const nouns = (yield* moodTable(genre.moods)).filter(([phrase]) =>
      keys.has(phrase.join(' ')),
    )
    return {
      nouns,
      moods,
      before: new Set(phrasesOf(genre.before).map((p) => p.join(' '))),
      hedges: phrasesOf(genre.hedges),
    }
  })

export const onlyMoodsReader: Reader = {
  field: 'onlyMoods',
  open: false,
  read: (words, file, context) =>
    Effect.gen(function* () {
      const only = phrasesOf((yield* decode(Only, 'only', file['only'])).words)
      const synonyms = yield* decode(MoodSynonyms, 'moods', file['moods'])
      const table = yield* moodTable(synonyms)
      const heads = yield* headsOf(file, table)
      const opposites = yield* popularityOpposites
      return scan(words, (i) => {
        const found = moodAfter(words, i, table, context, only)
        if (found === undefined) return headNoun(words, i, heads)
        if (opposites.has(found.mood)) return undefined
        return onlyClaim(i, found.end, found.mood)
      })
    }),
}
