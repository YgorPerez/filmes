// The Diário's documents (#592, map #459): one entry per file, at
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
import { pyInt } from '../compat/fact-id.ts'
import { DataStore } from '../data/DataStore.ts'
import { readMarkdown } from '../data/markdown.ts'
import {
  pyDate,
  stringifyYaml,
  yamlToJson,
  type YamlValue,
} from '../data/yaml.ts'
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
const diaryPath = (author: string, id: string): string =>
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

/** The id of a new entry written on `day`. */
export const nextDiaryId = (day: string) =>
  Effect.map(entryPaths, (entries) => {
    const taken = entries
      .map(({ id }) => ID.exec(id))
      .filter((match) => match?.[1] === day)
      .map((match) => Number(match?.[2]))
    return `${day}-${Math.max(0, ...taken) + 1}`
  })

/** The entry at its path. */
const readEntry = (
  author: string,
  id: string,
): Effect.Effect<DiaryEntry, EngineError, DataStore> =>
  Effect.gen(function* () {
    const path = diaryPath(author, id)
    const { frontmatter, body } = yield* readMarkdown(path)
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

/** Every entry, or only the author's. */
export const readDiaryEntries = (
  author?: string,
): Effect.Effect<readonly DiaryEntry[], EngineError, DataStore> =>
  Effect.flatMap(entryPaths, (paths) =>
    Effect.forEach(
      paths.filter((p) => author === undefined || p.author === author),
      (p) => readEntry(p.author, p.id),
    ),
  )

/** The entry with that id, or `null`. */
export const findDiaryEntry = (
  id: string,
): Effect.Effect<DiaryEntry | null, EngineError, DataStore> =>
  Effect.gen(function* () {
    const found = (yield* entryPaths).find((p) => p.id === id)
    return found === undefined ? null : yield* readEntry(found.author, id)
  })

/** Writes the entry whole. */
export const writeDiaryEntry = (
  entry: DiaryEntry,
): Effect.Effect<void, EngineError, DataStore> => {
  const fields: Array<[string, YamlValue]> = [
    ['film', entry.film],
    ['title', entry.title],
    ['watched', entry.watched === null ? null : pyDate(entry.watched)],
    ...(entry.rating === null
      ? []
      : [['rating', pyInt(entry.rating)] as [string, YamlValue]]),
    ['rewatched', entry.rewatched],
    ['spoiler', entry.spoiler],
    ['visibility', entry.visibility],
    ['created', pyDate(entry.created)],
    ...(entry.edited === undefined
      ? []
      : [['edited', pyDate(entry.edited)] as [string, YamlValue]]),
  ]
  const body = entry.writeup === null ? '' : `${entry.writeup}\n`
  // One key per line, as a Pessoa's file reads, not PyYAML's flow mapping.
  const frontmatter = fields
    .map(([key, value]) => `${key}: ${stringifyYaml(value)}`)
    .join('')
  return Effect.flatMap(DataStore, (store) =>
    store.write(
      diaryPath(entry.author, entry.id),
      `---\n${frontmatter}---\n${body}`,
    ),
  )
}

/** Deletes the entry's document. */
export const removeDiaryEntry = (
  entry: DiaryEntry,
): Effect.Effect<void, EngineError, DataStore> =>
  Effect.flatMap(DataStore, (store) =>
    store.remove(diaryPath(entry.author, entry.id)),
  )
