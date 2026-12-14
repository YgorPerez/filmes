// The Diário's entries move into the Histórico (#1744, map #1740). Each
// `diary/<slug>/<id>.md` of the Diário (#592) becomes a `## Já vistos` line
// of hers: the day she watched it (none for "não lembro"), the Nota, the
// Resenha as "o que achou", its spoiler, "só eu" for a private entry and
// "já tinha visto" for the Revisão, with the entry's id (`· diário <id>`),
// which keeps its fato_id and its target (`diary:<id>`): the Curtidas, the
// comments and the Ocultos of the entry still find it. The line is dated
// the day the entry's Fato was (the day watched, else the day written), so
// the Nota's age and the Nota in force do not move.
//
// The start-up reload runs it before it loads the Pessoas, in one commit,
// and then nothing is left to move: a second run finds no entry. An entry
// of a Pessoa who is no longer there goes, and the log names it. An entry
// that does not read (a field out of format) is never deleted: it stays
// where it is, the log names it, and the others move. In maintenance the
// store refuses the write and the reload goes on; the next start moves
// them.
// A restored package (`imports/restore.ts`) turns its entries into lines
// the same way (`entrySeen`).

import { Effect } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import { addItem } from '../people/Person.ts'
import type { Seen } from '../people/Person.ts'
import { personFile, readPersonBySlug, savePerson } from '../people/people.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import type { GitError } from '../data/git.ts'
import type { SqliteError } from '../sqlite/Sqlite.ts'
import {
  diaryPath,
  readDiaryEntriesLeniently,
  removeDiaryEntry,
  type DiaryEntry,
} from './diary-file.ts'

/** The Fonte of a watch that was a Diário entry. */
export const DIARY_SOURCE = 'diário'

/** The entry as a line of her `## Já vistos`. */
export const entrySeen = (entry: DiaryEntry): Seen => ({
  date: entry.watched ?? entry.created,
  source: DIARY_SOURCE,
  target: entry.film,
  label: entry.title,
  rating: entry.rating === null ? null : entry.rating / 2,
  ...(entry.watched === null ? {} : { watched: entry.watched }),
  ...(entry.rewatched ? { rewatch: true as const } : {}),
  ...(entry.visibility === 'private' ? { private: true as const } : {}),
  ...(entry.spoiler && entry.writeup !== null
    ? { spoiler: true as const }
    : {}),
  ...(entry.writeup === null ? {} : { text: entry.writeup }),
  entry: entry.id,
  ...(entry.edited === undefined ? {} : { edited: entry.edited }),
})

/** Moves every Diário entry into its author's file, in one commit. */
export const migrateDiary: Effect.Effect<
  number,
  EngineError | SqliteError | GitError,
  DataStore | Environment
> = Effect.gen(function* () {
  const store = yield* DataStore
  const { entries, unread } = yield* readDiaryEntriesLeniently
  for (const path of unread)
    yield* Effect.logWarning(
      `diário: ${path} não foi lido e fica onde está; corrija o arquivo e reinicie`,
    )
  if (entries.length === 0) return 0
  return yield* store
    .transactionFiles(
      { author: ENGINE_AUTHOR, message: 'diário: entradas no Histórico' },
      () =>
        Effect.gen(function* () {
          for (const [author, hers] of Map.groupBy(entries, (e) => e.author)) {
            if ((yield* store.read(personFile(author))) !== null) {
              let person = yield* readPersonBySlug(author)
              for (const entry of hers)
                person = (yield* addItem(person, 'seen', entrySeen(entry)))
                  .person
              yield* savePerson(person)
            } else
              for (const entry of hers)
                yield* Effect.logWarning(
                  `diário: ${diaryPath(entry.author, entry.id)} é de uma Pessoa que não existe mais: apagada`,
                )
            for (const entry of hers) yield* removeDiaryEntry(entry)
          }
          return entries.length
        }),
    )
    .pipe(
      Effect.catchIf(
        (error) => 'code' in error && error.code === 'maintenance',
        () => Effect.succeed(0),
      ),
    )
})
