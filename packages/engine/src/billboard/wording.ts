import { Effect, Schema } from 'effect'
import { Environment, type EngineError } from '../runtime/EngineError.ts'
import { phraseOf, phrasesOf } from '../reading/reader.ts'
import type { ReadMarks } from './reply.ts'
import {
  isMapping,
  isSequence,
  yamlToJson,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import {
  tagLabels,
  displayTitleSql,
  genreLabels,
  type GenreLabel,
} from '../catalog/title.ts'
import type { StoredConstraint } from '../recommendation/constraints.ts'
import { constraintLabel } from '../recommendation/constraints/index.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'

// A Cartaz comment that is only a seen phrase ("já vi", "já vimos, 7") is the Dono's Já vi of the film, as the
// button (#545). The phrases are in `[seen_comment]` of `config/request_reading.toml`.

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

// What the tag Restrições took out, on the Cartaz (#538): the films of the current version's `removed` (#537), by
// Restrição, each with the tag that took it, for "Trazer de volta". A film a Veto by tag group took is left out:
// the Exceções never lift a Veto. Only an open Session shows it. The tag is shown by its pt-BR label from
// `config/tag_labels.toml` (#560); a hidden or unlabelled tag is not shown at all (#934).

/** A film a tag Restrição took out. */
export interface BillboardRemovedFilm {
  readonly id: string
  readonly title: string
  /** The pt-BR label of the tag that took it ("deprimente"), or null
   * when `tag_labels.toml` hides the tag or has no label for it. */
  readonly tag: string | null
}

/** The films one tag Restrição took out of the top. */
export interface BillboardRemoved {
  /** The Restrição's name (`no_sad`). */
  readonly constraint: string
  /** "3 tirados por nada triste". */
  readonly text: string
  readonly films: ReadonlyArray<BillboardRemovedFilm>
}

interface Removal {
  readonly filmId: string
  readonly constraint: string
  readonly tag: string
}

const jsonList = (value: YamlValue | undefined): unknown[] => {
  const json = value === undefined ? null : yamlToJson(value)
  return Array.isArray(json) ? json : []
}

const removalsOf = (front: YamlMapping): Removal[] =>
  jsonList(front.get('removed'))
    .map((item) => item as Removal)
    .filter((item) => item.constraint !== 'veto')

const storedOf = (front: YamlMapping): StoredConstraint[] => {
  const context = front.get('context')
  return isMapping(context) && isSequence(context.get('constraints'))
    ? (jsonList(context.get('constraints')) as StoredConstraint[])
    : []
}

const textOf = (count: number, label: string): string =>
  `${count} ${count === 1 ? 'tirado' : 'tirados'} por ${label}`

/** The strip of an open Session's current version, by Restrição in the
 * order they first come; empty when nothing was taken out. */
export const removedStrip = (
  db: Connection,
  front: YamlMapping,
): Effect.Effect<
  ReadonlyArray<BillboardRemoved>,
  SqliteError | EngineError,
  Environment
> =>
  Effect.gen(function* () {
    const stored = storedOf(front)
    const removals = removalsOf(front)
    if (!removals.length) return []
    const { labels } = yield* tagLabels
    const titles = new Map(
      (yield* db.all(
        `SELECT f.id, ${displayTitleSql('f')} AS titulo FROM filmes f
       WHERE f.id IN (SELECT value FROM json_each(?))`,
        JSON.stringify(removals.map((item) => item.filmId)),
      )).map((row) => [String(row['id']), String(row['titulo'])]),
    )
    const groups = new Map<string, BillboardRemovedFilm[]>()
    for (const { filmId, constraint, tag } of removals) {
      const films = groups.get(constraint) ?? []
      films.push({
        id: filmId,
        title: titles.get(filmId) ?? filmId,
        tag: labels.get(tag.toLowerCase()) ?? null,
      })
      groups.set(constraint, films)
    }
    return [...groups].map(([constraint, films]) => {
      const own = stored.find((s) => s.name === constraint)
      const label =
        (own && constraintLabel(own)) ?? constraint.replaceAll('_', ' ')
      return { constraint, text: textOf(films.length, label), films }
    })
  })

// The words the Cartaz says a Wikidata genre in (#1220). A line about a genre ("do gênero filme sobre crimes, como
// 3 filmes a que deu nota alta") and the title of its section say the genome tag's label of
// `config/tag_labels.toml` when it has the same genre: by its English label first ("crime film" is "crime"), which
// the line's labeller never saw when Wikidata had a Portuguese one, then by the label the line says. A Portuguese
// label loses a leading "filme de" (#1296). A genre with no such words stays as the Session wrote it.

/** By film, each label a line may say its genre in → the screen words. */
export type GenreWords = ReadonlyMap<string, ReadonlyMap<string, string>>

const GENRES = `
SELECT a.filme_id, e.rotulo, r.pt, r.pt_br, r.en
FROM arestas a
JOIN entidades e ON e.id = a.entidade_id
LEFT JOIN rotulos_wikidata r ON r.item = e.id
WHERE a.predicado = 'genero'
  AND a.filme_id IN (SELECT value FROM json_each(?1))
`

const textOrNull = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null

/** A Portuguese label the line said with a leading "filme de", without
 * it (#1296); null when it has none. */
const bareLabel = (
  label: GenreLabel,
  portuguese: string | null,
): string | null => {
  if (portuguese === null) return null
  const bare = label(portuguese, true)
  return bare === portuguese ? null : bare
}

/** The screen words of the genres of `films`; a film with none to change
 * has no entry. */
export const genreWords = (
  db: Connection,
  films: ReadonlyArray<string>,
): Effect.Effect<GenreWords, SqliteError, Environment> =>
  Effect.gen(function* () {
    const label = yield* genreLabels
    const out = new Map<string, Map<string, string>>()
    for (const row of yield* db.all(GENRES, JSON.stringify(films))) {
      const said = ['rotulo', 'pt', 'pt_br', 'en'].flatMap(
        (column) => textOrNull(row[column]) ?? [],
      )
      const english = textOrNull(row['en'])
      const words =
        (english === null ? null : label(english, false)) ??
        said.map((s) => label(s, false)).find((w) => w !== null) ??
        bareLabel(label, textOrNull(row['pt_br']) ?? textOrNull(row['pt']))
      if (words === undefined || words === null) continue
      const film = String(row['filme_id'])
      const byLabel = out.get(film) ?? new Map<string, string>()
      for (const s of said) if (s !== words) byLabel.set(s, words)
      if (byLabel.size > 0) out.set(film, byLabel)
    }
    return out
  })

const GENRE_PHRASE = /(^|; )do gênero (.+?)(?=, como |$)/u

/** A line with its genre in the screen words: "do gênero filme sobre
 * crimes, como ..." is "do gênero crime, como ...". */
export const saidInWords = (
  text: string,
  words: ReadonlyMap<string, string> | undefined,
): string =>
  words === undefined
    ? text
    : text.replace(
        GENRE_PHRASE,
        (_whole: string, lead: string, genre: string) =>
          `${lead}do gênero ${words.get(genre) ?? genre}`,
      )
