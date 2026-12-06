// The lowest IMDb rating (#648): "nota 8 ou mais", "nota acima de 7,5",
// "bem avaliado". The number needs "nota" before it, so "8 filmes" stays
// a count; one off the Restrição's steps (7 to 9,5, by 0,5) is not read.
// "muito conhecido" is the Clima of popularity, not this.

import { Effect, Schema } from 'effect'
import {
  minRatingLabel,
  validMinRating,
} from '../../recommendation/constraints/min-rating.ts'
import { makeReader, scan, type Claim } from '../reader.ts'
import { phrasesOf, type Phrase, type Words } from '../words.ts'

const Vocabulary = Schema.Struct({
  before: Schema.Array(Schema.String),
  between: Schema.Array(Schema.String),
  after: Schema.Array(Schema.String),
  good: Schema.Array(Schema.String),
  good_rating: Schema.Finite,
})

const NUMBER = /^\d+(?:\.\d+)?$/u

const claim = (start: number, end: number, rating: number): Claim => ({
  start,
  end,
  found: {
    request: { minRating: rating },
    label: minRatingLabel(rating),
  },
})

/** Where the phrases of `after` that follow `i` end, each at most once. */
const afterAll = (
  words: Words,
  i: number,
  after: ReadonlyArray<Phrase>,
): number => {
  let end = i
  for (let step = 0; step < 2; step += 1) end += words.longest(end, after)
  return end
}

export const minRatingReader = makeReader({
  field: 'minRating',
  section: 'min_rating',
  vocabulary: Vocabulary,
  read: (words, vocabulary) => {
    const before = phrasesOf(vocabulary.before)
    const between = phrasesOf(vocabulary.between)
    const after = phrasesOf(vocabulary.after)
    const good = phrasesOf(vocabulary.good)

    /** "nota acima de 7,5 ou mais" from `i`. */
    const rated = (i: number): Claim | undefined => {
      const lead = words.longest(i, before)
      if (lead === 0) return undefined
      const at = i + lead + words.longest(i + lead, between)
      const key = words.key(at)
      const rating = NUMBER.test(key) ? Number(key) : undefined
      if (rating === undefined || !validMinRating(rating)) return undefined
      const end = afterAll(words, at + 1, after)
      return words.span(i, end) ? claim(i, end, rating) : undefined
    }

    return Effect.succeed(
      scan(words, (i) => {
        const fixed = words.longest(i, good)
        return fixed > 0
          ? claim(i, i + fixed, vocabulary.good_rating)
          : rated(i)
      }),
    )
  },
})
