// Só o que temos (#496): "só", "somente" or "apenas" and then, in its
// clause, what the group has ("só o que temos") or a service ("só na
// Netflix"), with only words that join the others between them. What the
// group has reads with no services, for the app to put the Casa's in; a
// service reads as its TMDB provider id, and its name as written in
// `[only_ours.services]`.

import { Effect, Schema } from 'effect'
import { ONLY_OURS_LABEL } from '../../recommendation/constraints/only-ours.ts'
import { engineError } from '../../runtime/EngineError.ts'
import { scan, type Reader } from '../reader.ts'
import { phraseOf, phrasesOf, type Phrase } from '../words.ts'
import { moodAfter } from './moods.ts'

const Vocabulary = Schema.Struct({
  ours: Schema.Array(Schema.String),
  services: Schema.Record(Schema.String, Schema.Int),
})
const Only = Schema.Struct({ words: Schema.Array(Schema.String) })

/** What the group has, or a service by its name. */
const OURS = ''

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

export const onlyOursReader: Reader = {
  field: 'onlyOurs',
  open: false,
  read: (words, file, context) =>
    Effect.gen(function* () {
      const only = phrasesOf((yield* decode(Only, 'only', file['only'])).words)
      const vocabulary = yield* decode(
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
