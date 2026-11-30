// Só de um Clima: "só", "somente" or "apenas" and then a Clima in its
// clause ("só terror", "só filme de comédia"), with only words that join
// the others between them, is the Restrição only_mood of that Clima
// (#444). The Clima read this way pulls the order too, as one asked for
// alone. The item takes the word, the words between and the Clima. A Clima
// of popularity has nothing to keep by, so "só conhecido" stays a Clima.

import { Effect, Schema } from 'effect'
import { onlyMoodLabel } from '../../recommendation/constraints/only-mood.ts'
import { engineError } from '../../runtime/EngineError.ts'
import { scan, type Reader } from '../reader.ts'
import { phrasesOf } from '../words.ts'
import {
  MoodSynonyms,
  moodAfter,
  moodTable,
  popularityOpposites,
} from './moods.ts'

const Only = Schema.Struct({ words: Schema.Array(Schema.String) })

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

export const onlyMoodsReader: Reader = {
  field: 'onlyMoods',
  open: false,
  read: (words, file, context) =>
    Effect.gen(function* () {
      const only = phrasesOf((yield* decode(Only, 'only', file['only'])).words)
      const synonyms = yield* decode(MoodSynonyms, 'moods', file['moods'])
      const table = yield* moodTable(synonyms)
      const opposites = yield* popularityOpposites
      return scan(words, (i) => {
        const found = moodAfter(words, i, table, context, only)
        if (found === undefined || opposites.has(found.mood)) return undefined
        return {
          start: i,
          end: found.end,
          found: {
            request: { onlyMoods: [found.mood], moods: [found.mood] },
            label: onlyMoodLabel([found.mood]),
          },
        }
      })
    }),
}
