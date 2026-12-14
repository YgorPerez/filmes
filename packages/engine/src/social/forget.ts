// The social data of map #459 that names a Pessoa whose Conta is deleted
// (#606), in documents that are not hers. Her own documents (`diary/<slug>/`,
// `lists/<slug>/`, `follows/<slug>.md`, `blocks/<slug>.md`) go with every
// other document under her slug (`people/delete-account.ts`); this takes her
// out of everyone else's:
//
//   hearts/<other>.md         the Curtidas of others on her Diário entries,
//                             Listas and watched marks go (hers,
//                             `hearts/<slug>.md`, go with her documents)
//   comments/<kind>/<id>/     her Comentários públicos go, and so do those
//                             of others on her entries, Listas and watched
//                             marks and import days (`seen:`, `imports:`)
//   follows/<other>.md        the Seguir of others to her go
//   blocks/<other>.md         the Bloqueios of others on her go
//   moderation/flags/<id>.md  a Denúncia she made, or about something of
//                             hers or a comment that went, goes; one she resolved as admin keeps
//                             the resolution, with `pessoa-excluida` as who
//   moderation/hidden.md      the Oculto on her Perfil, an item of hers or
//                             a comment that went goes; one she hid as admin
//                             stays, by `pessoa-excluida`
//
// A copy of one of her Listas keeps its `cloned_from`: the id names no one,
// as when she deletes the Lista herself.

import { Effect } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { DELETED_SLUG } from '../sessions/anonymise.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import {
  commentPath,
  readPublicComments,
  removePublicComment,
  type PublicComment,
} from './comment-file.ts'
import { dropFollow } from './follows.ts'
import { forgetHearts } from './hearts.ts'
import { historyTargetOwner } from './target-names.ts'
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

/** The target of a Lista, or of a Diário entry not yet moved into her
 * Histórico (#1744), among her removed documents (`lists/<slug>/<id>.md`,
 * `diary/<slug>/<id>.md`). */
const ITEM_PATH = /^(diary|lists)\/[^/]+\/([^/]+)\.md$/u

const itemTarget = (path: string): string[] => {
  const match = ITEM_PATH.exec(path)
  if (match === null) return []
  return [`${match[1] === 'lists' ? 'list' : 'diary'}:${match[2]}`]
}

/** Whether the target goes: one of `items`, or a watched mark of hers. */
const goneTarget = (
  target: string,
  slugs: ReadonlySet<string>,
  items: ReadonlySet<string>,
) => items.has(target) || slugs.has(historyTargetOwner(target) ?? '')

/** Her Comentários públicos, and the others' on her items. */
const goneComment = (
  said: PublicComment,
  slugs: ReadonlySet<string>,
  items: ReadonlySet<string>,
) => slugs.has(said.author) || goneTarget(said.target, slugs, items)

const anonymous = (slug: string, slugs: ReadonlySet<string>) =>
  slugs.has(slug) ? DELETED_SLUG : slug

/** Takes the Pessoas out of the social documents of everyone else; inside
 * the deletion's transaction. Returns the paths it removed. */
export const forgetSocial = (
  db: Connection,
  slugs: ReadonlySet<string>,
  removedPaths: readonly string[],
): Effect.Effect<string[], EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const removed: string[] = []
    // Every target that goes: her Perfil, her entries and Listas, then the
    // comments on them and hers.
    const formerEntries = yield* db.all(
      `SELECT 'diary:' || entry AS target FROM watch_notes
        WHERE entry IS NOT NULL AND person IN (SELECT value FROM json_each(?))`,
      JSON.stringify([...slugs]),
    )
    const gone = new Set([
      ...[...slugs].map((slug) => `profile:${slug}`),
      ...removedPaths.flatMap(itemTarget),
      // Her watches that were Diário entries keep the entry's target.
      ...formerEntries.map((row) => String(row['target'])),
    ])
    yield* forgetHearts(db, (t) => goneTarget(t, slugs, gone), slugs)
    for (const said of yield* readPublicComments) {
      if (!goneComment(said, slugs, gone)) continue
      yield* removePublicComment(said)
      yield* db.run('DELETE FROM public_comments WHERE id = ?', said.id)
      removed.push(commentPath(said.target, said.id))
      gone.add(`comment:${said.id}`)
    }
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
        goneTarget(flag.target, slugs, gone)
      ) {
        yield* store.remove(flagFile(flag.id))
        removed.push(flagFile(flag.id))
      } else if (flag.resolvedBy !== undefined && slugs.has(flag.resolvedBy))
        yield* writeFlag({ ...flag, resolvedBy: DELETED_SLUG })
    }
    const hidden = [...(yield* readHidden).values()]
    const marks = hidden
      .filter((m) => !goneTarget(m.target, slugs, gone))
      .map((m) => ({ ...m, by: anonymous(m.by, slugs) }))
    if (
      marks.length !== hidden.length ||
      marks.some((m, n) => m.by !== hidden[n]?.by)
    )
      yield* writeHidden(marks)
    return removed
  })
