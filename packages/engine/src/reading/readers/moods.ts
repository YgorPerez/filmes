// Clima: the names of `moods.toml`, the same as the chips, and their
// synonyms. A Clima after a negation in its clause ("nada de terror",
// "sem comédia") is never read as that Clima: `noMoodsReader` reads it as
// the Clima turned away (#272). A Clima of popularity has nothing to turn
// away (#387), so the negation reads as its opposite here: "nada muito
// conhecido" is the Clima desconhecido, "nada desconhecido" conhecido.

import { Effect, Schema } from 'effect'
import { readMoods } from '../../recommendation/moods.ts'
import type { Environment } from '../../runtime/Environment.ts'
import { engineError, type EngineError } from '../../runtime/EngineError.ts'
import {
  decodeVocabulary,
  onlyPhrases,
  longestOf,
  makeReader,
  scan,
  type ReadingContext,
  type Claim,
  type Reader,
} from '../reader.ts'
import { phraseOf, type Phrase, type Words, phrasesOf } from '../words.ts'
import {
  onlyMoodLabel,
  noMoodLabel,
} from '../../recommendation/constraints/moods.ts'

/** Whether one of `negations` starts before `i` in its clause. */
export const denied = (
  words: Words,
  i: number,
  negations: ReadonlyArray<Phrase>,
): boolean => {
  for (let at = i - 1; at >= 0 && words.clause(at) === words.clause(i); at -= 1)
    if (
      negations.some((phrase) =>
        phrase.every((key, n) => at + n < i && words.key(at + n) === key),
      )
    )
      return true
  return false
}

/** The `[moods]` section: each Clima's synonyms. */
export const MoodSynonyms = Schema.Record(
  Schema.String,
  Schema.Array(Schema.String),
)

/** Every phrase that names a Clima (its name and its synonyms), with the
 * Clima's name; a synonym of a name outside `moods.toml` is
 * `invalid_config`. */
export const moodTable = (
  synonyms: typeof MoodSynonyms.Type,
): Effect.Effect<Array<readonly [Phrase, string]>, EngineError, Environment> =>
  Effect.gen(function* () {
    const moods = new Map(
      (yield* readMoods).map((mood) => [
        phraseOf(mood.name).join(' '),
        mood.name,
      ]),
    )
    const table: Array<readonly [Phrase, string]> = [...moods].map(
      ([key, name]) => [key.split(' '), name],
    )
    for (const [mood, phrases] of Object.entries(synonyms)) {
      const name = moods.get(phraseOf(mood).join(' '))
      if (name === undefined)
        return yield* engineError(
          'invalid_config',
          `request_reading.toml [moods]: '${mood}' não é um Clima de moods.toml`,
        )
      for (const phrase of phrases) table.push([phraseOf(phrase), name])
    }
    return table
  })

/** One of `starts` at `i` and then a Clima in its clause, with only words
 * that join the others between them: the Clima and where its words end. */
export const moodAfter = <V = string>(
  words: Words,
  i: number,
  table: ReadonlyArray<readonly [Phrase, V]>,
  context: ReadingContext,
  starts: ReadonlyArray<Phrase>,
): { readonly mood: V; readonly end: number } | undefined => {
  const negation = words.longest(i, starts)
  if (negation === 0) return undefined
  let at = i + negation
  while (
    words.clause(at) === words.clause(i) &&
    context.fillers.has(words.key(at)) &&
    longestOf(words, at, table) === undefined
  )
    at += 1
  if (words.clause(at) !== words.clause(i)) return undefined
  const best = longestOf(words, at, table)
  if (best === undefined || !words.span(i, at + best.length)) return undefined
  return { mood: best.value, end: at + best.length }
}

/** A negation at `i` and then a Clima in its clause ("nada de terror"). */
const negatedMood = (
  words: Words,
  i: number,
  table: ReadonlyArray<readonly [Phrase, string]>,
  context: ReadingContext,
) => moodAfter(words, i, table, context, context.negations)

/** Each Clima of popularity and the one of the other popularity. */
const popularityOpposites: Effect.Effect<
  ReadonlyMap<string, string>,
  EngineError,
  Environment
> = Effect.map(
  readMoods,
  (moods) =>
    new Map(
      moods.flatMap((mood) => {
        const other = moods.find(
          (m) => m.popularity !== null && m.popularity !== mood.popularity,
        )
        return mood.popularity !== null && other
          ? [[mood.name, other.name] as const]
          : []
      }),
    ),
)

export const moodsReader = makeReader({
  field: 'moods',
  section: 'moods',
  vocabulary: MoodSynonyms,
  read: (words, synonyms, context) =>
    Effect.gen(function* () {
      const table = yield* moodTable(synonyms)
      const opposites = yield* popularityOpposites
      return scan(words, (i) => {
        const negated = negatedMood(words, i, table, context)
        const opposite = negated && opposites.get(negated.mood)
        if (negated && opposite !== undefined)
          return {
            start: i,
            end: negated.end,
            found: {
              request: { moods: [opposite] },
              label: `Clima: ${opposite}`,
            },
          }
        if (denied(words, i, context.negations)) return undefined
        const best = longestOf(words, i, table)
        return (
          best && {
            start: i,
            end: i + best.length,
            found: {
              request: { moods: [best.value] },
              label: `Clima: ${best.value}`,
            },
          }
        )
      })
    }),
})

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

const GenreNouns = Schema.Struct({
  before: Schema.Array(Schema.String),
  hedges: Schema.Array(Schema.String),
  moods: MoodSynonyms,
})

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
    const genre = yield* decodeVocabulary(
      GenreNouns,
      'genre_nouns',
      file['genre_nouns'],
    )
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
      const only = yield* onlyPhrases(file['only'])
      const synonyms = yield* decodeVocabulary(
        MoodSynonyms,
        'moods',
        file['moods'],
      )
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

// Nada de um Clima: a negation and then a Clima in its clause ("nada de
// terror", "sem comédia", "não quero nada tenso"), with only words that
// join the others between them, is the Restrição no_mood of that Clima
// (#272). The item takes the negation, the words between and the Clima.
// "nada triste" and "nada de chorar" stay the Restrição no_sad: those
// phrases are as long, and that reader comes first. A Clima of popularity
// turned away is its opposite, which `moods.ts` reads (#387).

export const noMoodsReader = makeReader({
  field: 'noMoods',
  section: 'moods',
  vocabulary: MoodSynonyms,
  read: (words, synonyms, context) =>
    Effect.gen(function* () {
      const table = yield* moodTable(synonyms)
      const opposites = yield* popularityOpposites
      return scan(words, (i) => {
        const negated = negatedMood(words, i, table, context)
        if (negated === undefined || opposites.has(negated.mood))
          return undefined
        return {
          start: i,
          end: negated.end,
          found: {
            request: { noMoods: [negated.mood] },
            label: noMoodLabel([negated.mood]),
          },
        }
      })
    }),
})
