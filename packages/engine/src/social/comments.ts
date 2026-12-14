// Comentários públicos (#601, map #459, ADR 0012): a Pessoa with her own
// Conta writes under a public entry of the Diário or a public Lista she
// sees (the item's author answers there too), edits what she wrote, and
// takes it out; the item's author takes out any comment on her item. Each
// comment is a document (`comment-file.ts`) mirrored in the derived table
// `public_comments` (the rebuild step, the start-up reload and each write).
// A comment is an item of its author's, with its own target
// (`comment:<id>`) for the Moderação (#603): the reads go through
// `visibilityFor`, the item's and each comment's.

import { Effect } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import type { PersonWriteError, WrittenBy } from '../people/actions.ts'
import { readPersonBySlug } from '../people/people.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { ResultCache } from '../runtime/ResultCache.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import {
  findPublicComment,
  nextCommentId,
  oldestFirst,
  readPublicComments,
  removePublicComment,
  writePublicComment,
  type PublicComment,
} from './comment-file.ts'
import { reactor } from './hearts.ts'
import { reactableTarget, socialTarget, visibleTarget } from './targets.ts'
import {
  visibilityFor,
  type SocialItem,
  type Viewer,
  type Visibility,
  hiddenNotice,
  type HiddenNotice,
} from './visibility.ts'

/** The longest Comentário público, in characters. */
export const COMMENT_MAX = 2000

/** How many comments a page has. */
export const COMMENT_PAGE_SIZE = 50

/** A comment as the edges show it, with its author's name. */
export interface PublicCommentJson extends PublicComment {
  readonly name: string
  /** Only when an admin hid it (#603): the notice its author and the
   * admins see. */
  readonly hidden?: HiddenNotice
}

type Services = DataStore | Environment | Sqlite | ResultCache | Run

const noComment = (id: string) =>
  engineError('not_found', `nenhum Comentário público é '${id}'`)

/** The comment, as the Visibilidade asks it. */
const commentItem = (said: PublicComment): SocialItem => ({
  owner: said.author,
  visibility: 'public',
  hidden: false,
  target: `comment:${said.id}`,
})

const textOf = (raw: string) => {
  const text = raw.trim()
  if (text === '')
    return Effect.fail(
      engineError(
        'invalid_usage',
        'o comentário precisa de um texto',
        'text_required',
      ),
    )
  if (text.length > COMMENT_MAX)
    return Effect.fail(
      engineError(
        'invalid_usage',
        `o comentário passa de ${COMMENT_MAX} letras`,
        'text_too_long',
      ),
    )
  return Effect.succeed(text)
}

/** The comment as the edges show it; read through `rule`, with its Oculto
 * notice. */
const json = (said: PublicComment, rule?: Visibility) =>
  Effect.map(
    readPersonBySlug(said.author).pipe(
      Effect.map((person) => person.name),
      Effect.orElseSucceed(() => said.author),
    ),
    (name): PublicCommentJson => ({
      ...said,
      name,
      ...(rule !== undefined && hiddenNotice(rule, `comment:${said.id}`)),
    }),
  )

const insert = (db: Connection, said: PublicComment) =>
  db.run(
    `INSERT INTO public_comments (id, target, author, text, written, edited)
     VALUES (?, ?, ?, ?, ?, ?)`,
    said.id,
    said.target,
    said.author,
    said.text,
    said.written,
    said.edited,
  )

/** Every comment into the table (the rebuild step and the reload). */
export const loadPublicComments = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const all = yield* readPublicComments
    yield* db.run('DELETE FROM public_comments')
    yield* Effect.forEach(all, (said) => insert(db, said), { discard: true })
  })

/** One commit that writes the comment (or removes it) and its row. */
const save = (
  by: WrittenBy,
  message: string,
  said: PublicComment,
  removed = false,
) =>
  Effect.flatMap(DataStore, (store) =>
    store.transactionFiles(
      { author: by.author ?? ENGINE_AUTHOR, message },
      (db) =>
        Effect.gen(function* () {
          if (removed) yield* removePublicComment(said)
          else yield* writePublicComment(said)
          if (db === null) return
          yield* db.run('DELETE FROM public_comments WHERE id = ?', said.id)
          if (!removed) yield* insert(db, said)
        }),
    ),
  )

export interface CommentInput extends WrittenBy {
  /** `diary:<id>` or `list:<id>`. */
  readonly target: string
  readonly text: string
}

/** She writes under a public item she sees. */
export const comment = (
  input: CommentInput,
): Effect.Effect<PublicCommentJson, PersonWriteError, Services> =>
  Effect.gen(function* () {
    const self = yield* reactor
    const text = yield* textOf(input.text)
    yield* reactableTarget(yield* visibilityFor(self), input.target)
    const today = (yield* Run).today
    const said: PublicComment = {
      id: yield* nextCommentId(today),
      target: input.target,
      author: self,
      text,
      written: today,
      edited: null,
    }
    yield* save(input, `comentar ${input.target}`, said)
    return yield* json(said)
  })

export interface CommentEditInput extends WrittenBy {
  readonly id: string
  readonly text: string
}

/** She changes what she wrote; anyone else's comment is `not_found`. */
export const commentEdit = (
  input: CommentEditInput,
): Effect.Effect<PublicCommentJson, PersonWriteError, Services> =>
  Effect.gen(function* () {
    const self = yield* reactor
    const text = yield* textOf(input.text)
    const before = yield* findPublicComment(input.id)
    if (before === null || before.author !== self)
      return yield* noComment(input.id)
    const said = { ...before, text, edited: (yield* Run).today }
    yield* save(input, `editar comentário ${input.id}`, said)
    return yield* json(said)
  })

export interface CommentRemoveInput extends WrittenBy {
  readonly id: string
}

export interface CommentRemoveResult {
  readonly id: string
  readonly removed: true
}

/** Its author, or the author of the item it is about, takes the comment
 * out; for anyone else it is `not_found`. */
export const commentRemove = (
  input: CommentRemoveInput,
): Effect.Effect<CommentRemoveResult, PersonWriteError, Services> =>
  Effect.gen(function* () {
    const self = yield* reactor
    const said = yield* findPublicComment(input.id)
    const about = said === null ? null : yield* socialTarget(said.target)
    if (said === null || (said.author !== self && about?.owner !== self))
      return yield* noComment(input.id)
    yield* save(input, `apagar comentário ${input.id}`, said, true)
    return { id: said.id, removed: true as const }
  })

export interface CommentsInput {
  /** `diary:<id>` or `list:<id>`. */
  readonly target: string
  readonly viewer: Viewer
  /** From 1. */
  readonly page?: number
}

export interface CommentPage {
  readonly target: string
  readonly page: number
  /** The comments the viewer may see, on every page. */
  readonly total: number
  readonly more: boolean
  readonly comments: readonly PublicCommentJson[]
}

/** The comments on `target` the rule lets through, oldest first. */
export const visibleComments = (
  db: Connection,
  rule: Visibility,
  target: string,
) =>
  Effect.map(
    db.all(
      'SELECT id, target, author, text, written, edited FROM public_comments WHERE target = ?',
      target,
    ),
    (rows) =>
      rows
        .map((row): PublicComment => ({
          id: String(row['id']),
          target: String(row['target']),
          author: String(row['author']),
          text: String(row['text']),
          written: String(row['written']),
          edited: row['edited'] === null ? null : String(row['edited']),
        }))
        .filter((said) => rule.canSee(commentItem(said)))
        .toSorted(oldestFirst),
  )

/** The comments on an item the viewer sees, a page at a time. */
export const publicComments = (
  input: CommentsInput,
): Effect.Effect<
  CommentPage,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite | ResultCache | Run
> =>
  Effect.gen(function* () {
    const page = input.page ?? 1
    if (!Number.isInteger(page) || page < 1)
      return yield* engineError('invalid_usage', `página inválida: ${page}`)
    const rule = yield* visibilityFor(input.viewer)
    yield* visibleTarget(rule, input.target)
    const sqlite = yield* Sqlite
    const all = yield* sqlite.read((db) =>
      visibleComments(db, rule, input.target),
    )
    const start = (page - 1) * COMMENT_PAGE_SIZE
    return {
      target: input.target,
      page,
      total: all.length,
      more: start + COMMENT_PAGE_SIZE < all.length,
      comments: yield* Effect.forEach(
        all.slice(start, start + COMMENT_PAGE_SIZE),
        (said) => json(said, rule),
      ),
    }
  })
