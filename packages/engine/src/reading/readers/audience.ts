import { Effect, Schema } from 'effect'
import { nameAt, personFound } from '../names.ts'
import {
  makeReader,
  scan,
  type Found,
  type PersonName,
  longestOf,
  Phrases,
} from '../reader.ts'
import { phrasesOf, phraseOf, type Phrase } from '../words.ts'
import { childModule } from '../../recommendation/constraints/child.ts'

// Presentes: a Pessoa by slug, name or nickname, and "eu" for the Dono.

const attendee = (person: PersonName): Found => ({
  request: { attendees: [person.slug] },
  label: `Presente: ${person.name}`,
})

export const attendeesReader = makeReader({
  field: 'attendees',
  section: 'attendees',
  vocabulary: Schema.Struct({ me: Schema.Array(Schema.String) }),
  read: (words, { me }, context) => {
    const mePhrases = phrasesOf(me)
    return Effect.succeed(
      scan(words, (i) => {
        const length = words.longest(i, mePhrases)
        if (length > 0 && context.owner)
          return { start: i, end: i + length, found: attendee(context.owner) }
        const name = nameAt(words, i, context)
        return (
          name && {
            start: i,
            end: name.end,
            found: personFound(name.people, attendee),
          }
        )
      }),
    )
  },
})

// Casa (#489): a Casa's own name ("Casa do Bruno") or a phrase of
// `[household]` ("lá em casa") starts the Session from the Casa, as its
// chip on Nova Sessão. The phrase is the Dono's one Casa; when she is in
// several, it is any of them, to pick. Only the Casas she is in read.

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

// Criança: "tem criança de 7", "com uma criança de 7 anos", "com criança"
// (no age: 0, as `--crianca` with none). An age out of 0 to 17 is not read.

const MAX_AGE = 17

export const childReader = makeReader({
  field: 'child',
  section: 'child',
  vocabulary: Schema.Struct({
    words: Schema.Array(Schema.String),
    of: Schema.Array(Schema.String),
    years: Schema.Array(Schema.String),
  }),
  read: (words, vocabulary) => {
    const child = phrasesOf(vocabulary.words)
    const of = phrasesOf(vocabulary.of)
    const years = phrasesOf(vocabulary.years)
    return Effect.succeed(
      scan(words, (i) => {
        const length = words.longest(i, child)
        if (length === 0) return undefined
        const at = i + length + words.longest(i + length, of)
        const age = words.span(i, at + 1) ? words.number(at) : undefined
        if (age !== undefined && (age < 0 || age > MAX_AGE)) return undefined
        const end =
          age === undefined ? i + length : at + 1 + words.longest(at + 1, years)
        return {
          start: i,
          end,
          found: {
            request: { child: age ?? 0 },
            label: childModule.label({ name: 'child', age: age ?? 0 }),
          },
        }
      }),
    )
  },
})
