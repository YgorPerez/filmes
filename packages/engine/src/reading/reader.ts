import type { PlaceholderServices } from '../catalog/placeholder-seasons.ts'
import { searchKey } from '../catalog/title.ts'
import { Effect, Schema } from 'effect'
import type { RecommendRequest } from '../recommendation/recommend.ts'
import {
  type Environment,
  engineError,
  type EngineError,
} from '../runtime/EngineError.ts'
import type { Sqlite, SqliteError } from '../sqlite/Sqlite.ts'

// The words of a sentence as the Leitura do pedido matches them: each with its key (no case, no accent, as the
// Catálogo search folds a name) and where it is in the sentence, so an item can quote the words as typed. A comma,
// a period and the like end a clause: no phrase crosses one.

/** A phrase as matched: its words' keys. */
export type Phrase = ReadonlyArray<string>

interface Token {
  readonly key: string
  readonly start: number
  readonly end: number
  /** The clause it is in, counted from 0. */
  readonly clause: number
}

/** "7,5" and "8.5" are one word, a decimal number (#648). */
const DECIMAL = /^\d+[.,]\d+$/u
const WORD = /\d+[.,]\d+(?![\p{L}\p{M}\p{N}])|[\p{L}\p{M}\p{N}]+/gu
const CLAUSE_END = /[,;.!?:\n]/u

/** The keys of a phrase from the vocabulary ("Pra rir" is pra, rir). */
export const phraseOf = (text: string): Phrase =>
  searchKey(text)
    .split(' ')
    .filter((key) => key !== '')

export const phrasesOf = (texts: ReadonlyArray<string>): Phrase[] =>
  texts.map(phraseOf).filter((phrase) => phrase.length > 0)

export interface Words {
  readonly length: number
  /** The key of the word at `i`, or '' past the end. */
  readonly key: (i: number) => string
  /** The clause of the word at `i`, or -1 past the end. */
  readonly clause: (i: number) => number
  /** Whether the word at `i` is there for a reader: inside the sentence,
   * not in a clause about taste, not taken by an item already. */
  readonly free: (i: number) => boolean
  /** Whether the words from `start` to before `end` are free and in one
   * clause. */
  readonly span: (start: number, end: number) => boolean
  /** How many words the longest of `phrases` takes at `i`, or 0. */
  readonly longest: (i: number, phrases: ReadonlyArray<Phrase>) => number
  /** The words from `start` to before `end`, as typed. */
  readonly text: (start: number, end: number) => string
  /** The number the word at `i` is, in digits or by name. */
  readonly number: (i: number) => number | undefined
}

export interface Sentence {
  readonly tokens: ReadonlyArray<Token>
  readonly text: string
}

export const sentenceOf = (text: string): Sentence => {
  const tokens: Token[] = []
  let clause = 0
  let last = 0
  for (const match of text.matchAll(WORD)) {
    if (tokens.length > 0 && CLAUSE_END.test(text.slice(last, match.index)))
      clause += 1
    last = match.index + match[0].length
    tokens.push({
      // A decimal's key is its number with a point: "7.5".
      key: DECIMAL.test(match[0])
        ? match[0].replace(',', '.')
        : searchKey(match[0]),
      start: match.index,
      end: last,
      clause,
    })
  }
  return { tokens, text }
}

const DIGITS = /^\d+$/u

/** The words of `sentence` for the readers, where `taken(i)` says the word
 * is not free. */
export const wordsOf = (
  sentence: Sentence,
  numbers: ReadonlyMap<string, number>,
  taken: (i: number) => boolean,
): Words => {
  const { tokens } = sentence
  const free = (i: number) => i >= 0 && i < tokens.length && !taken(i)
  const span = (start: number, end: number) => {
    for (let i = start; i < end; i += 1)
      if (!free(i) || tokens[i]?.clause !== tokens[start]?.clause) return false
    return end > start
  }
  const key = (i: number) => tokens[i]?.key ?? ''
  return {
    length: tokens.length,
    key,
    clause: (i) => tokens[i]?.clause ?? -1,
    free,
    span,
    longest: (i, phrases) =>
      phrases.reduce(
        (best, phrase) =>
          phrase.length > best &&
          span(i, i + phrase.length) &&
          phrase.every((word, at) => key(i + at) === word)
            ? phrase.length
            : best,
        0,
      ),
    text: (start, end) => {
      const from = tokens[start]?.start ?? 0
      const to = tokens[end - 1]?.end ?? from
      const quoted = sentence.text.slice(from, to)
      // "Reprise (2004)": the closing parenthesis of one it opened.
      const opened = quoted.split('(').length > quoted.split(')').length
      return opened && sentence.text[to] === ')' ? `${quoted})` : quoted
    },
    number: (i) => (DIGITS.test(key(i)) ? Number(key(i)) : numbers.get(key(i))),
  }
}

// What a reader of the Leitura do pedido is: one kind of field, its section of `request_reading.toml`, and the
// words it claims in a sentence. A new kind belongs with related readers and is listed in `readers/index.ts`.

/** The kinds of field a sentence is read into, one reader each. */
export type ReadField =
  | 'attendees'
  | 'kind'
  | 'moods'
  | 'duration'
  | 'child'
  | 'year'
  | 'language'
  | 'unseen'
  | 'noSlow'
  | 'noViolence'
  | 'noSad'
  | 'noMoods'
  | 'onlyMoods'
  | 'tags'
  | 'minRating'
  | 'withPeople'
  | 'onlyOurs'
  | 'watchlistOnly'
  | 'similar'
  | 'count'
  | 'by'
  | 'preset'
  | 'panel'
  | 'household'
  | 'filters'

/** The fields of a recommendation request a sentence can fill, with the
 * same names and values: what one item read, or a whole reading. */
export type ReadFields = Partial<
  Pick<
    RecommendRequest,
    | 'attendees'
    | 'kind'
    | 'anime'
    | 'moods'
    | 'count'
    | 'rule'
    | 'by'
    | 'maxDuration'
    | 'minDuration'
    | 'child'
    | 'since'
    | 'until'
    | 'language'
    | 'unseen'
    | 'noSlow'
    | 'noViolence'
    | 'noSad'
    | 'noMoods'
    | 'onlyMoods'
    | 'tags'
    | 'onlyTags'
    | 'minRating'
    | 'withPeople'
    | 'onlyOurs'
    | 'watchlistOnly'
    | 'similar'
    | 'panel'
    | 'filters'
  >
> & {
  /** The Casa the Session starts from (#489), by slug. */
  readonly household?: string
}

/** One of the Pessoas or films a name or title may be: the id that goes in
 * the request, and how it reads. */
export interface ReadCandidate {
  readonly id: string
  readonly label: string
}

/** What a reader found in some words: an item of the request, or a name
 * or title that is more than one thing (or, for a title, nothing). */
export type Found =
  | { readonly request: ReadFields; readonly label: string }
  | { readonly candidates: ReadonlyArray<ReadCandidate> }

export interface Claim {
  /** The words it takes, from `start` to before `end`. */
  readonly start: number
  readonly end: number
  /** The words it quotes, when fewer than it takes (a title without
   * "parecido com"). */
  readonly quote?: { readonly start: number; readonly end: number }
  readonly found: Found
  /** It takes its words with no item: a vague phrase that another claim of
   * the same reader says exactly ("mais curto" beside "até 1h45", #1072). */
  readonly silent?: boolean
}

export interface PersonName {
  readonly slug: string
  readonly name: string
}

/** What every reader may use, read once per sentence. */
export interface ReadingContext {
  /** The Pessoas by the key of a slug, a name or a nickname (its words'
   * keys with one space), each list in slug order. */
  readonly people: ReadonlyMap<string, ReadonlyArray<PersonName>>
  /** The most words a name in `people` has. */
  readonly longestName: number
  /** The logged-in Dono, or `null` when there is none. */
  readonly owner: PersonName | null
  /** The Casas the Dono is in (#489), by slug. */
  readonly households: ReadonlyArray<PersonName>
  /** The keys of the words that only join the others. */
  readonly fillers: ReadonlySet<string>
  /** The phrases that deny what follows them in their clause ("nada de",
   * "sem", "não"). */
  readonly negations: ReadonlyArray<Phrase>
}

export type ReadEffect = Effect.Effect<
  ReadonlyArray<Claim>,
  EngineError | SqliteError,
  Sqlite | Environment | PlaceholderServices
>

export interface Reader {
  readonly field: ReadField
  /** An open reader (a title, which ends anywhere) runs after the others,
   * on the words they left. */
  readonly open: boolean
  /** The claims in `words`, given the whole vocabulary file. */
  readonly read: (
    words: Words,
    file: Readonly<Record<string, unknown>>,
    context: ReadingContext,
  ) => ReadEffect
}

/** A reader whose section of the vocabulary is decoded by `vocabulary`; a
 * section that does not fit is `invalid_config`. */
export const makeReader = <
  S extends Schema.ConstraintDecoder<unknown>,
>(reader: {
  readonly field: ReadField
  readonly section: string
  readonly vocabulary: S
  readonly open?: boolean
  readonly read: (
    words: Words,
    vocabulary: S['Type'],
    context: ReadingContext,
  ) => ReadEffect
}): Reader => ({
  field: reader.field,
  open: reader.open ?? false,
  read: (words, file, context) =>
    decodeVocabulary(
      reader.vocabulary,
      reader.section,
      file[reader.section],
    ).pipe(
      Effect.flatMap((vocabulary) => reader.read(words, vocabulary, context)),
    ),
})

/** The claim `at` makes at each free word. */
export const scan = (
  words: Words,
  at: (i: number) => Claim | undefined,
): ReadonlyArray<Claim> => {
  const claims: Claim[] = []
  for (let i = 0; i < words.length; i += 1) {
    const claim = words.free(i) ? at(i) : undefined
    if (claim) claims.push(claim)
  }
  return claims
}

/** The value of the longest phrase of `table` at `i`, and its length; the
 * first in the table wins a tie. */
export const longestOf = <V>(
  words: Words,
  i: number,
  table: ReadonlyArray<readonly [Phrase, V]>,
): { readonly length: number; readonly value: V } | undefined => {
  let best: { readonly length: number; readonly value: V } | undefined
  for (const [phrase, value] of table) {
    const length = words.longest(i, [phrase])
    if (length > (best?.length ?? 0)) best = { length, value }
  }
  return best
}

/** A section that is only a list of phrases. */
export const Phrases = Schema.Struct({ phrases: Schema.Array(Schema.String) })

/** A reader of a yes-or-no Restrição: any of its phrases asks for it. */
export const flagReader = (
  field: ReadField,
  section: string,
  request: ReadFields,
  label: string,
): Reader =>
  makeReader({
    field,
    section,
    vocabulary: Phrases,
    read: (words, { phrases }) => {
      const table = phrasesOf(phrases)
      return Effect.succeed(
        scan(words, (i) => {
          const length = words.longest(i, table)
          return length > 0
            ? { start: i, end: i + length, found: { request, label } }
            : undefined
        }),
      )
    },
  })

export const decodeVocabulary = <S extends Schema.ConstraintDecoder<unknown>>(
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

const Only = Schema.Struct({ words: Schema.Array(Schema.String) })
export const onlyPhrases = (value: unknown) =>
  decodeVocabulary(Only, 'only', value).pipe(
    Effect.map(({ words }) => phrasesOf(words)),
  )
