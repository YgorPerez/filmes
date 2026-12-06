// The Comentários públicos' documents (#601, map #459): one per file, at
// `comments/<kind>/<id>/<comment>.md` in the `DataStore`, under the target
// it is about (`comments/diary/2026-11-20-1/2026-11-21-1.md`). The comment's
// id is the day it was written and a number no other comment of that day
// has, so it names the comment on its own. Frontmatter, in English keys
// (ADR 0002); the body is the text:
//
//     author: beto
//     written: 2026-11-21
//     edited: 2026-11-22      # absent when never edited

import { Effect } from 'effect'
import { isIsoDate } from '../compat/parse.ts'
import { DataStore } from '../data/DataStore.ts'
import { formatMarkdown, readMarkdown } from '../data/markdown.ts'
import {
  isMapping,
  pyDate,
  pyStrValue,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'

const COMMENTS_FOLDER = 'comments'

const ID = /^(\d{4}-\d{2}-\d{2})-(\d+)$/

/** Comentário público [PublicComment]. */
export interface PublicComment {
  readonly id: string
  /** What it is about, `<kind>:<id>`. */
  readonly target: string
  /** The slug of the Pessoa who wrote it. */
  readonly author: string
  readonly text: string
  readonly written: string
  /** The day of the last edit, `null` when never edited. */
  readonly edited: string | null
}

interface CommentPath {
  readonly path: string
  readonly target: string
  readonly id: string
}

/** `comments/<kind>/<id>/<comment>.md`. */
export const commentPath = (target: string, id: string) =>
  `${COMMENTS_FOLDER}/${target.replace(':', '/')}/${id}.md`

/** Every comment's path, with its target and id. */
const commentPaths = Effect.gen(function* () {
  const paths = yield* (yield* DataStore).list(COMMENTS_FOLDER)
  return paths.flatMap((path): CommentPath[] => {
    const [, kind, target, file, ...rest] = path.split('/')
    const id = file?.replace(/\.md$/, '') ?? ''
    return kind !== undefined && target !== undefined && ID.test(id) && !rest[0]
      ? [{ path, target: `${kind}:${target}`, id }]
      : []
  })
})

/** The id of a new comment written on `day`. */
export const nextCommentId = (day: string) =>
  Effect.map(commentPaths, (paths) => {
    const taken = paths
      .map(({ id }) => ID.exec(id))
      .filter((match) => match?.[1] === day)
      .map((match) => Number(match?.[2]))
    return `${day}-${Math.max(0, ...taken) + 1}`
  })

const field = (fields: YamlMapping, key: string) => {
  const value = fields.get(key)
  return value === undefined || value === null ? null : pyStrValue(value)
}

const readComment = ({
  path,
  target,
  id,
}: CommentPath): Effect.Effect<PublicComment, EngineError, DataStore> =>
  Effect.gen(function* () {
    const { frontmatter, body } = yield* readMarkdown(path)
    const fields: YamlMapping = isMapping(frontmatter) ? frontmatter : new Map()
    const author = field(fields, 'author')
    const written = field(fields, 'written')
    const edited = field(fields, 'edited')
    if (
      author === null ||
      written === null ||
      !isIsoDate(written) ||
      (edited !== null && !isIsoDate(edited))
    )
      return yield* engineError(
        'invalid_data',
        `${yield* (yield* DataStore).locate(path)}: Comentário público inválido`,
      )
    return { id, target, author, text: body.trimEnd(), written, edited }
  })

/** Every comment, oldest first. */
export const readPublicComments: Effect.Effect<
  readonly PublicComment[],
  EngineError,
  DataStore
> = Effect.flatMap(commentPaths, (paths) =>
  Effect.map(Effect.forEach(paths, readComment), (comments) =>
    comments.toSorted(oldestFirst),
  ),
)

/** By the day written, then the number of that day. */
export const oldestFirst = (a: PublicComment, b: PublicComment): number => {
  const key = (c: PublicComment) =>
    c.id.replace(/\d+$/, (n) => n.padStart(9, '0'))
  return key(a) < key(b) ? -1 : 1
}

/** The comment with that id, or `null`. */
export const findPublicComment = (
  id: string,
): Effect.Effect<PublicComment | null, EngineError, DataStore> =>
  Effect.gen(function* () {
    const found = (yield* commentPaths).find((p) => p.id === id)
    return found === undefined ? null : yield* readComment(found)
  })

/** Writes the comment whole. */
export const writePublicComment = (
  said: PublicComment,
): Effect.Effect<void, EngineError, DataStore> =>
  Effect.flatMap(DataStore, (store) =>
    store.write(
      commentPath(said.target, said.id),
      formatMarkdown(
        new Map<string, YamlValue>([
          ['author', said.author],
          ['written', pyDate(said.written)],
          ...(said.edited === null
            ? []
            : [['edited', pyDate(said.edited)] as const]),
        ]),
        `${said.text}\n`,
      ),
    ),
  )

/** Deletes the comment's document. */
export const removePublicComment = (
  said: PublicComment,
): Effect.Effect<void, EngineError, DataStore> =>
  Effect.flatMap(DataStore, (store) =>
    store.remove(commentPath(said.target, said.id)),
  )
