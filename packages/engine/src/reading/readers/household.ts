// Casa (#489): a Casa's own name ("Casa do Bruno") or a phrase of
// `[household]` ("lá em casa") starts the Session from the Casa, as its
// chip on Nova Sessão. The phrase is the Dono's one Casa; when she is in
// several, it is any of them, to pick. Only the Casas she is in read.

import { Effect } from 'effect'
import { longestOf, makeReader, Phrases, scan } from '../reader.ts'
import { phraseOf, phrasesOf, type Phrase } from '../words.ts'

/** How a Casa reads on the page. */
const householdLabel = (name: string) => `Casa: ${name}`

/** A phrase of `[household]`: whichever Casa is hers. */
const HERS = null

export const householdReader = makeReader({
  field: 'household',
  section: 'household',
  vocabulary: Phrases,
  read: (words, { phrases }, { households }) => {
    if (households.length === 0) return Effect.succeed([])
    const table: Array<readonly [Phrase, string | typeof HERS]> = [
      ...households.map((h) => [phraseOf(h.name), h.slug] as const),
      ...phrasesOf(phrases).map((phrase) => [phrase, HERS] as const),
    ]
    return Effect.succeed(
      scan(words, (i) => {
        const best = longestOf(words, i, table)
        if (best === undefined) return undefined
        const named =
          best.value === HERS
            ? households.length === 1
              ? households[0]
              : undefined
            : households.find((h) => h.slug === best.value)
        return {
          start: i,
          end: i + best.length,
          found:
            named === undefined
              ? {
                  candidates: households.map((h) => ({
                    id: h.slug,
                    label: h.name,
                  })),
                }
              : {
                  request: { household: named.slug },
                  label: householdLabel(named.name),
                },
        }
      }),
    )
  },
})
