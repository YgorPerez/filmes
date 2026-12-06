// The social data of map #459 that names a Pessoa whose Conta is deleted
// (#606), in documents that are not hers. Her own documents (`diary/<slug>/`,
// `lists/<slug>/`, `follows/<slug>.md`, `blocks/<slug>.md`) go with every
// other document under her slug (`people/delete-account.ts`); this takes her
// out of everyone else's:
//
//   follows/<other>.md        the Seguir of others to her go
//   blocks/<other>.md         the Bloqueios of others on her go
//   moderation/flags/<id>.md  a Denúncia she made, or about something of
//                             hers, goes; one she resolved as admin keeps
//                             the resolution, with `pessoa-excluida` as who
//   moderation/hidden.md      the Oculto on her Perfil (or an item filed
//                             under her slug) goes; one she hid as admin
//                             stays, by `pessoa-excluida`
//
// A copy of one of her Listas keeps its `cloned_from`: the id names no one,
// as when she deletes the Lista herself.

import { Effect } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { DELETED_SLUG } from '../sessions/anonymise.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { dropFollow } from './follows.ts'
import {
  flagFile,
  readBlocks,
  readFlags,
  readHidden,
  writeBlocks,
  writeFlag,
  writeHidden,
} from './moderation-data.ts'

const FOLLOWS_FOLDER = 'follows'
const BLOCKS_FOLDER = 'blocks'

/** The slug of `<folder>/<slug>.md`. */
const fileSlug = (folder: string, path: string) =>
  path.slice(folder.length + 1, -'.md'.length)

/** Whether a target (`<kind>:<id>`) is the Perfil of one of them, or an
 * item filed under one's slug (`diary:ana/...`). */
const targetsThem = (target: string, slugs: ReadonlySet<string>) => {
  const id = target.slice(target.indexOf(':') + 1)
  return slugs.has(id) || slugs.has(id.split('/')[0] ?? '')
}

const anonymous = (slug: string, slugs: ReadonlySet<string>) =>
  slugs.has(slug) ? DELETED_SLUG : slug

/** Takes the Pessoas out of the social documents of everyone else; inside
 * the deletion's transaction. Returns the paths it removed. */
export const forgetSocial = (
  db: Connection,
  slugs: ReadonlySet<string>,
): Effect.Effect<string[], EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const removed: string[] = []
    for (const path of yield* store.list(FOLLOWS_FOLDER)) {
      const follower = fileSlug(FOLLOWS_FOLDER, path)
      if (slugs.has(follower)) continue
      for (const slug of slugs) yield* dropFollow(db, follower, slug)
    }
    for (const path of yield* store.list(BLOCKS_FOLDER)) {
      const blocker = fileSlug(BLOCKS_FOLDER, path)
      if (slugs.has(blocker)) continue
      const blocks = yield* readBlocks(blocker)
      const kept = blocks.filter((b) => !slugs.has(b.person))
      if (kept.length !== blocks.length) yield* writeBlocks(blocker, kept)
    }
    for (const flag of yield* readFlags) {
      if (
        slugs.has(flag.reporter) ||
        slugs.has(flag.owner) ||
        targetsThem(flag.target, slugs)
      ) {
        yield* store.remove(flagFile(flag.id))
        removed.push(flagFile(flag.id))
      } else if (flag.resolvedBy !== undefined && slugs.has(flag.resolvedBy))
        yield* writeFlag({ ...flag, resolvedBy: DELETED_SLUG })
    }
    const hidden = [...(yield* readHidden).values()]
    const marks = hidden
      .filter((m) => !targetsThem(m.target, slugs))
      .map((m) => ({ ...m, by: anonymous(m.by, slugs) }))
    if (
      marks.length !== hidden.length ||
      marks.some((m, n) => m.by !== hidden[n]?.by)
    )
      yield* writeHidden(marks)
    return removed
  })
