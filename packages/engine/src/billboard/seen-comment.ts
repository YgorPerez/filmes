// A Cartaz comment that is only a seen phrase ("já vi", "já vimos, 7") is
// the Dono's Já vi of the film, as the button (#545). The phrases are in
// `[seen_comment]` of `config/request_reading.toml`.

import { Effect, Schema } from 'effect'
import { Environment } from '../runtime/Environment.ts'
import { phraseOf, phrasesOf } from '../reading/words.ts'
import type { ReadMarks } from './reply.ts'

const Vocabulary = Schema.Struct({
  seen_comment: Schema.Struct({
    phrases: Schema.Array(Schema.String),
    rating: Schema.Array(Schema.String),
  }),
})

/** What a seen comment says: a Já vi, with the Nota from 1 to 10 if one
 * came; null for any other comment. */
export type SeenComment = (comment: string) => { rating: number | null } | null

const NOTA = /^\d{1,2}$/u

/** The Nota at the end of the words, and the words before it. */
const trailingRating = (
  keys: ReadonlyArray<string>,
  ratingWords: ReadonlySet<string>,
): { keys: ReadonlyArray<string>; rating: number | null } | null => {
  const last = keys.at(-1) ?? ''
  if (!NOTA.test(last)) return { keys, rating: null }
  const rating = Number(last)
  if (rating < 1 || rating > 10) return null
  const before = keys.slice(0, -1)
  const word = before.at(-1)
  return {
    keys:
      word !== undefined && ratingWords.has(word)
        ? before.slice(0, -1)
        : before,
    rating,
  }
}

/** Reads the seen phrases and returns the reader of a comment. */
export const seenCommentReader = Effect.gen(function* () {
  const file = yield* (yield* Environment).readConfig(
    'request_reading',
    Vocabulary,
  )
  const phrases = new Set(
    phrasesOf(file.seen_comment.phrases).map((p) => p.join(' ')),
  )
  const ratingWords = new Set(file.seen_comment.rating.flatMap(phraseOf))
  const read: SeenComment = (comment) => {
    const split = trailingRating(phraseOf(comment), ratingWords)
    return split !== null && phrases.has(split.keys.join(' '))
      ? { rating: split.rating }
      : null
  }
  return read
})

/** The `já vi:` value with the Dono in it, as the button writes it. */
const withOwner = (
  seen: string | null,
  owner: string,
  rating: number | null,
): string => {
  const mark = rating === null ? owner : `${owner}=${rating}`
  if (seen === null) return mark
  if (seen === 'todos') return seen
  const names = seen.split(',').map((name) => name.trim().split('=')[0])
  return names.includes(owner) ? seen : `${seen}, ${mark}`
}

/** Each film whose comment is a seen phrase gets the Dono's Já vi in place
 * of the comment, when the Dono is among the version's Presentes. */
export const withSeenComments = (
  films: ReadonlyArray<ReadMarks>,
  read: SeenComment,
  owner: string | undefined,
  attendees: ReadonlyArray<string>,
): ReadMarks[] =>
  films.map((marks) => {
    if (marks.comment === null || owner === undefined) return marks
    if (!attendees.includes(owner)) return marks
    const said = read(marks.comment)
    if (said === null) return marks
    return {
      ...marks,
      comment: null,
      seen: withOwner(marks.seen, owner, said.rating),
    }
  })
