// The Diário's documents (#592, map #459), read only to move them into the
// Histórico (#1744, `diary-migration.ts`) and to restore an old package:
// one entry per file, at
// `diary/<slug>/<id>.md` in the `DataStore`, the slug its author's. The id is
// the day it was written and a number that no other entry of that day has
// (`2026-11-20-1`), so it names the entry on its own. Frontmatter, in English
// keys (ADR 0002); the body is the Resenha, when there is one:
//
//     film: tt9000101
//     title: O Farol de Areia
//     watched: 2026-11-18        # null: she does not remember
//     rating: 9                  # 1 to 10; absent without a Nota
//     rewatched: false
//     spoiler: false
//     visibility: public         # or private
//     created: 2026-11-20
//     edited: 2026-11-21         # absent when never edited

import { Effect, Schema } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import { parseMarkdown, readMarkdown } from '../data/markdown.ts'
import { yamlToJson, type YamlValue } from '../data/yaml.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'

/** The Diário's folder in the store. */
const DIARY_FOLDER = 'diary'

/** Entrada do diário [DiaryEntry]: one time she watched a film. */
export interface DiaryEntry {
  readonly id: string
  /** Her slug. */
  readonly author: string
  readonly film: string
  readonly title: string
  /** `null` when she does not remember. */
  readonly watched: string | null
  /** 1 to 10, or `null` without a Nota. */
  readonly rating: number | null
  readonly rewatched: boolean
  /** The Resenha, or `null`. */
  readonly writeup: string | null
  readonly spoiler: boolean
  readonly visibility: 'public' | 'private'
  readonly created: string
  /** The day of the last edit, absent when never edited. */
  readonly edited?: string
}

const Frontmatter = Schema.Struct({
  film: Schema.String,
  title: Schema.String,
  watched: Schema.NullOr(Schema.String),
  rating: Schema.optionalKey(Schema.Int),
  rewatched: Schema.Boolean,
  spoiler: Schema.Boolean,
  visibility: Schema.Literals(['public', 'private']),
  created: Schema.String,
  edited: Schema.optionalKey(Schema.String),
})

const decode = Schema.decodeUnknownEffect(Frontmatter)

const ID = /^(\d{4}-\d{2}-\d{2})-(\d+)$/

/** `diary/<slug>/<id>.md`. */
export const diaryPath = (author: string, id: string): string =>
  `${DIARY_FOLDER}/${author}/${id}.md`

/** Every entry's path, `[author, id]`. */
const entryPaths = Effect.gen(function* () {
  const paths = yield* (yield* DataStore).list(DIARY_FOLDER)
  return paths.flatMap((path) => {
    const [, author, file, ...rest] = path.split('/')
    const id = file?.replace(/\.md$/, '')
    return author !== undefined && id !== undefined && ID.test(id) && !rest[0]
      ? [{ author, id }]
      : []
  })
})

/** `diary/<slug>/<id>.md`'s author and id, or `null`. */
export const diaryPathParts = (
  path: string,
): { readonly author: string; readonly id: string } | null => {
  const [folder, author, file, ...rest] = path.split('/')
  const id = file?.replace(/\.md$/, '')
  return folder === DIARY_FOLDER &&
    author !== undefined &&
    id !== undefined &&
    file !== id &&
    ID.test(id) &&
    rest.length === 0
    ? { author, id }
    : null
}

/** The entry of a document's text. */
export const decodeDiaryEntry = (
  author: string,
  id: string,
  text: string,
): Effect.Effect<DiaryEntry, EngineError> =>
  Effect.gen(function* () {
    const path = diaryPath(author, id)
    const { frontmatter, body } = yield* parseMarkdown(path, text)
    return yield* entryOf(path, author, id, frontmatter, body)
  })

/** The entry at its path. */
const readEntry = (
  author: string,
  id: string,
): Effect.Effect<DiaryEntry, EngineError, DataStore> =>
  Effect.gen(function* () {
    const path = diaryPath(author, id)
    const { frontmatter, body } = yield* readMarkdown(path)
    return yield* entryOf(path, author, id, frontmatter, body)
  })

const entryOf = (
  path: string,
  author: string,
  id: string,
  frontmatter: YamlValue,
  body: string,
): Effect.Effect<DiaryEntry, EngineError> =>
  Effect.gen(function* () {
    const fields = yield* decode(yamlToJson(frontmatter)).pipe(
      Effect.mapError((error) =>
        engineError('invalid_data', `${path}: ${error.message}`),
      ),
    )
    const writeup = body.trimEnd()
    const { rating, edited, ...rest } = fields
    return {
      id,
      author,
      ...rest,
      rating: rating ?? null,
      writeup: writeup === '' ? null : writeup,
      ...(edited !== undefined && { edited }),
    }
  })

/** Every entry that reads, with the paths of those that do not (a field
 * out of format): the migration keeps those and says so. */
export const readDiaryEntriesLeniently: Effect.Effect<
  {
    readonly entries: readonly DiaryEntry[]
    readonly unread: readonly string[]
  },
  EngineError,
  DataStore
> = Effect.gen(function* () {
  const entries: DiaryEntry[] = []
  const unread: string[] = []
  for (const p of yield* entryPaths) {
    const read = yield* Effect.result(readEntry(p.author, p.id))
    if (read._tag === 'Success') entries.push(read.success)
    else unread.push(diaryPath(p.author, p.id))
  }
  return { entries, unread }
})

/** Deletes the entry's document. */
export const removeDiaryEntry = (
  entry: DiaryEntry,
): Effect.Effect<void, EngineError, DataStore> =>
  Effect.flatMap(DataStore, (store) =>
    store.remove(diaryPath(entry.author, entry.id)),
  )
