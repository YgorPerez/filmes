// Tag pedida (#587): "tipo enemies to lovers", "com a tag heist" pull the
// tag (`tags`); "só heist" keeps only its films (`onlyTags`) and pulls too,
// as "só terror" does for a Clima. The tag is any name or pt-BR label of
// the tag vocabulary (`searchTags`), after one of the words of `[tags]` (or
// of `[only]`) in its clause, with only words that join the others between
// them. A Clima wins the same words: "só terror" stays `onlyMoods`, because
// the Climas' readers come first.

import { Effect, Schema } from 'effect'
import { onlyTagLabel } from '../../recommendation/constraints/only-tag.ts'
import { tagLabel } from '../../recommendation/constraints/tag.ts'
import { tagPhrases } from '../../recommendation/tag-vocabulary.ts'
import { engineError } from '../../runtime/EngineError.ts'
import { Sqlite } from '../../sqlite/Sqlite.ts'
import { scan, type Reader } from '../reader.ts'
import { phrasesOf } from '../words.ts'
import { moodAfter } from './moods.ts'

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
