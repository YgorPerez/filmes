import { Effect, Schema } from 'effect'
import {
  ONLY_OURS_LABEL,
  unseenModule,
  watchlistOnlyModule,
} from '../../recommendation/constraints/viewing.ts'
import {
  decodeVocabulary,
  onlyPhrases,
  scan,
  type Reader,
  flagReader,
} from '../reader.ts'
import { phraseOf, type Phrase } from '../words.ts'
import { moodAfter } from './moods.ts'
import {
  noSadModule,
  noSlowModule,
  noViolenceModule,
} from '../../recommendation/constraints/content-warnings.ts'

// Só o que temos (#496): "só", "somente" or "apenas" and then, in its
// clause, what the group has ("só o que temos") or a service ("só na
// Netflix"), with only words that join the others between them. What the
// group has reads with no services, for the app to put the Casa's in; a
// service reads as its TMDB provider id, and its name as written in
// `[only_ours.services]`.

const Vocabulary = Schema.Struct({
  ours: Schema.Array(Schema.String),
  services: Schema.Record(Schema.String, Schema.Int),
})

/** What the group has, or a service by its name. */
const OURS = ''

export const onlyOursReader: Reader = {
  field: 'onlyOurs',
  open: false,
  read: (words, file, context) =>
    Effect.gen(function* () {
      const only = yield* onlyPhrases(file['only'])
      const vocabulary = yield* decodeVocabulary(
        Vocabulary,
        'only_ours',
        file['only_ours'],
      )
      const table: Array<readonly [Phrase, string]> = [
        ...vocabulary.ours.map((phrase) => [phraseOf(phrase), OURS] as const),
        ...Object.keys(vocabulary.services).map(
          (name) => [phraseOf(name), name] as const,
        ),
      ]
      return scan(words, (i) => {
        const found = moodAfter(words, i, table, context, only)
        if (found === undefined) return undefined
        const name = found.mood
        return {
          start: i,
          end: found.end,
          found:
            name === OURS
              ? { request: { onlyOurs: {} }, label: ONLY_OURS_LABEL }
              : {
                  request: {
                    onlyOurs: { services: [vocabulary.services[name] ?? 0] },
                  },
                  label: `só ${name}`,
                },
        }
      })
    }),
}

// The Restrição unseen: "que ninguém viu".

export const unseenReader = flagReader(
  'unseen',
  'unseen',
  { unseen: true },
  unseenModule.label({ name: 'unseen' }),
)

// The Restrição watchlist_only: "das nossas listas", "da watchlist" (#504).

export const watchlistOnlyReader = flagReader(
  'watchlistOnly',
  'watchlist_only',
  { watchlistOnly: true },
  watchlistOnlyModule.label({ name: 'watchlist_only' }),
)

// The Restrição no_sad: "nada triste".

export const noSadReader = flagReader(
  'noSad',
  'no_sad',
  { noSad: true },
  noSadModule.label({ name: 'no_sad' }),
)

// The Restrição no_slow: "nada lento".

export const noSlowReader = flagReader(
  'noSlow',
  'no_slow',
  { noSlow: true },
  noSlowModule.label({ name: 'no_slow' }),
)

// The Restrição no_violence: "nada violento", "sem tiroteio" (#539).

export const noViolenceReader = flagReader(
  'noViolence',
  'no_violence',
  { noViolence: true },
  noViolenceModule.label({ name: 'no_violence' }),
)
