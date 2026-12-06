// Com fulano (#649): "um do Kubrick", "com a Fernanda Torres", "dirigido
// por Agnès Varda". After a word of `before`, the longest name the Catálogo
// search finds as one person: the one whose whole name it is (#447), or
// the search's only one. A name of more than one person is not read, and
// comes back not understood; so is a Pessoa's name, which stays a
// Presente or the Regra's "de".

import { Effect, Schema } from 'effect'
import { personNamed, type NamedPerson } from '../../catalog/person-name.ts'
import { withPersonLabel } from '../../recommendation/constraints/with-person.ts'
import { nameAt } from '../names.ts'
import { makeReader, type Claim, type ReadEffect } from '../reader.ts'
import { phrasesOf, type Words } from '../words.ts'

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
