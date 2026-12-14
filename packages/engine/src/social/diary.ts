import { Effect, Schema } from 'effect'
import { isIsoDate, pyInt, factId, pyIsoDate } from '../compat/text.ts'
import { existingUsers, DataStore, readAccounts, ENGINE_AUTHOR } from '../data/DataStore.ts'
import {
  formatMarkdown,
  parseMarkdown,
  isMapping,
  isSequence,
  pyStrValue,
  type YamlMapping,
  type YamlValue,
  readMarkdown,
  pyDate,
  stringifyYaml,
  yamlToJson,
} from '../data/yaml.ts'
import { engineError, type EngineError, type Environment } from '../runtime/EngineError.ts'
import { readPersonBySlug } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import type { PersonServices, WrittenBy } from '../people/actions.ts'
import { targetLabel } from '../people/facts.ts'
import { AccountAccess, Owner, Run } from '../runtime/Run.ts'
import type { GitError } from '../data/git.ts'

// The documents of Moderação (#603, map #459), which the visibility rule reads and `moderation.ts` writes:
//
//   blocks/<slug>.md          whom she blocks: `blocking: [{person, since}]`
//   moderation/hidden.md      what the admins hid: `hidden: [{target, by,
//                             on, reason}]`
//   moderation/flags/<id>.md  one Denúncia: reporter, target, owner,
//                             reason, on,
//                             status (and resolved_by, resolved_on); the
//                             text is the body
//
// A target is `<kind>:<id>` (`profile:beto`). The Oculto mark lives here, keyed by the target, not in the item's
// own document: the Diário (#592), the Listas (#595) and the Comentários públicos (#601) need no field for it, only
// their kind in `TARGET_KINDS` of `moderation.ts`, found by `socialTarget` (`targets.ts`).

const BLOCKS_FOLDER = 'blocks'
const FLAGS_FOLDER = 'moderation/flags'
const HIDDEN_FILE = 'moderation/hidden.md'

const blocksFile = (slug: string) => `${BLOCKS_FOLDER}/${slug}.md`
export const flagFile = (id: string) => `${FLAGS_FOLDER}/${id}.md`

/** One Pessoa she blocks, since the day she did. */
interface Block {
  readonly person: string
  readonly since: string
}

/** Oculto [hidden]: who hid the target, when and why. */
interface HiddenMark {
  readonly target: string
  readonly by: string
  readonly on: string
  readonly reason: string
}

export const FLAG_REASONS = ['spam', 'harassment', 'hate', 'sexual', 'spoiler', 'other'] as const
export type FlagReason = (typeof FLAG_REASONS)[number]

export const FLAG_STATUSES = ['open', 'resolved', 'dismissed'] as const
export type FlagStatus = (typeof FLAG_STATUSES)[number]

/** Denúncia [flag], as its document keeps it. */
export interface Flag {
  readonly id: string
  readonly reporter: string
  readonly target: string
  /** Whose the target is. */
  readonly owner: string
  readonly reason: FlagReason
  readonly text: string
  readonly on: string
  readonly status: FlagStatus
  readonly resolvedBy?: string
  readonly resolvedOn?: string
}

const invalid = (file: string, what: string) => engineError('invalid_data', `${file}: ${what}`)

const text = (fields: YamlMapping, key: string) => {
  const value = fields.get(key)
  return value === undefined || value === null ? null : pyStrValue(value)
}

const date = (fields: YamlMapping, key: string) => {
  const value = text(fields, key)
  return value !== null && isIsoDate(value) ? value : null
}

/** The frontmatter's list under `key`, each item a mapping. */
const readList = (path: string, key: string): Effect.Effect<readonly YamlMapping[], EngineError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const content = yield* store.read(path)
    if (content === null) return []
    const file = yield* store.locate(path)
    const { frontmatter } = yield* parseMarkdown(file, content)
    const list = isMapping(frontmatter) ? (frontmatter.get(key) ?? []) : null
    if (!isSequence(list) || !list.every(isMapping)) return yield* invalid(file, `'${key}' não é uma lista`)
    return list
  })

const writeList = (path: string, key: string, items: readonly YamlMapping[]): Effect.Effect<void, EngineError, DataStore> =>
  Effect.flatMap(DataStore, (store) => store.write(path, formatMarkdown(new Map([[key, items]]))))

// --- blocks ------------------------------------------------------------------

/** Whom the Pessoa blocks; none without her document. */
export const readBlocks = (slug: string): Effect.Effect<readonly Block[], EngineError, DataStore> =>
  Effect.gen(function* () {
    const path = blocksFile(slug)
    const items = yield* readList(path, 'blocking')
    return yield* Effect.forEach(items, (fields) => {
      const person = text(fields, 'person')
      const since = date(fields, 'since')
      return person === null || since === null
        ? Effect.fail(invalid(path, 'Bloqueio inválido'))
        : Effect.succeed({ person, since })
    })
  })

export const writeBlocks = (slug: string, blocks: readonly Block[]) =>
  writeList(
    blocksFile(slug),
    'blocking',
    blocks.map(
      (b) =>
        new Map([
          ['person', b.person],
          ['since', b.since],
        ]),
    ),
  )

/** Every pair blocked, either way, as `a\nb` both orders. */
export const blockedPairs: Effect.Effect<ReadonlySet<string>, EngineError, DataStore> = Effect.gen(function* () {
  const store = yield* DataStore
  const pairs = new Set<string>()
  for (const path of yield* store.list(BLOCKS_FOLDER)) {
    const slug = path.slice(BLOCKS_FOLDER.length + 1, -'.md'.length)
    for (const b of yield* readBlocks(slug)) {
      pairs.add(`${slug}\n${b.person}`)
      pairs.add(`${b.person}\n${slug}`)
    }
  }
  return pairs
})

// --- hidden ------------------------------------------------------------------

/** What the admins hid, by target. */
export const readHidden: Effect.Effect<ReadonlyMap<string, HiddenMark>, EngineError, DataStore> = Effect.gen(function* () {
  const items = yield* readList(HIDDEN_FILE, 'hidden')
  const marks = new Map<string, HiddenMark>()
  for (const fields of items) {
    const target = text(fields, 'target')
    const by = text(fields, 'by')
    const on = date(fields, 'on')
    if (target === null || by === null || on === null) return yield* invalid(HIDDEN_FILE, 'Oculto inválido')
    marks.set(target, { target, by, on, reason: text(fields, 'reason') ?? '' })
  }
  return marks
})

export const writeHidden = (marks: Iterable<HiddenMark>) =>
  writeList(
    HIDDEN_FILE,
    'hidden',
    [...marks].map(
      (m) =>
        new Map([
          ['target', m.target],
          ['by', m.by],
          ['on', m.on],
          ['reason', m.reason],
        ]),
    ),
  )

// --- flags -------------------------------------------------------------------

const isOneOf = <T extends string>(list: readonly T[], value: string | null): value is T => list.includes(value as T)

const decodeFlag = (id: string, path: string, fields: YamlValue, body: string): Effect.Effect<Flag, EngineError> => {
  const map = isMapping(fields) ? fields : new Map<string, YamlValue>()
  const reporter = text(map, 'reporter')
  const target = text(map, 'target')
  const owner = text(map, 'owner')
  const reason = text(map, 'reason')
  const on = date(map, 'on')
  const status = text(map, 'status')
  if (
    reporter === null ||
    target === null ||
    owner === null ||
    on === null ||
    !isOneOf(FLAG_REASONS, reason) ||
    !isOneOf(FLAG_STATUSES, status)
  )
    return Effect.fail(invalid(path, 'Denúncia inválida'))
  const resolvedBy = text(map, 'resolved_by')
  const resolvedOn = date(map, 'resolved_on')
  return Effect.succeed({
    id,
    reporter,
    target,
    owner,
    reason,
    text: body.trim(),
    on,
    status,
    ...(resolvedBy !== null && { resolvedBy }),
    ...(resolvedOn !== null && { resolvedOn }),
  })
}

/** Every Denúncia, oldest first (the ids count up). */
export const readFlags: Effect.Effect<readonly Flag[], EngineError, DataStore> = Effect.gen(function* () {
  const store = yield* DataStore
  const flags: Flag[] = []
  for (const path of yield* store.list(FLAGS_FOLDER)) {
    const content = yield* store.read(path)
    if (content === null) continue
    const file = yield* store.locate(path)
    const { frontmatter, body } = yield* parseMarkdown(file, content)
    const id = path.slice(FLAGS_FOLDER.length + 1, -'.md'.length)
    flags.push(yield* decodeFlag(id, file, frontmatter, body))
  }
  return flags
})

export const writeFlag = (flag: Flag) =>
  Effect.flatMap(DataStore, (store) => {
    const fields = new Map<string, YamlValue>([
      ['reporter', flag.reporter],
      ['target', flag.target],
      ['owner', flag.owner],
      ['reason', flag.reason],
      ['on', flag.on],
      ['status', flag.status],
    ])
    if (flag.resolvedBy !== undefined) fields.set('resolved_by', flag.resolvedBy)
    if (flag.resolvedOn !== undefined) fields.set('resolved_on', flag.resolvedOn)
    return store.write(flagFile(flag.id), formatMarkdown(fields, flag.text === '' ? '' : `${flag.text}\n`))
  })

// Who sees what on the public side (#591, map #459, ADR 0012): the one rule every social read asks. A Pessoa is
// public when she has her own Conta (`self`) and has not turned her Perfil off; a guest, a kid and any Pessoa
// without a Conta never are, whatever a keeper does. A social item (a Diário entry, a Lista, a follow, a Comentário
// público) is seen by its author always, and by anyone else only when its author is public, the item is public and
// it is not Oculto. Each step is a barrier in `BARRIERS`. A Bloqueio (#603) keeps the two Pessoas from each other's
// items both ways; an admin passes the Oculto barrier (the item's own mark, the target's in `moderation/hidden.md`,
// or her whole Perfil hidden), never the others.

/** Quem olha [viewer]: her own Pessoa (`self`), or `null` for nobody
 * logged in. */
export type Viewer = string | null

/** How the viewer looks (#1683, map #1676): as herself, or, on her own
 * Perfil, as someone who follows her and is not her ("Como os outros me
 * veem"). A flag on the rule, never another Pessoa's identity: the author's
 * own view and the admin's pass over the Oculto are dropped, and a section
 * that shows only to her followers shows. */
export type ViewAs = 'self' | 'follower'

/** Item social [social item]: what a social read may show. */
export interface SocialItem {
  /** The Pessoa who wrote it, the `self` of her Conta. */
  readonly owner: string
  readonly visibility: 'public' | 'private'
  /** Oculto by its own mark. */
  readonly hidden: boolean
  /** Its target, `<kind>:<id>` (`targets.ts`), when an admin may hide it
   * (#603). */
  readonly target?: string
}

/** The target of her Perfil. */
export const profileTarget = (slug: string) => `profile:${slug}`

/** The rule for one viewer, loaded once per request. */
export interface Visibility {
  readonly viewer: Viewer
  /** Whether the viewer looks as one of her followers (`ViewAs`). */
  readonly asFollower: boolean
  /** Whether the Pessoa's Perfil is public. */
  readonly isPublic: (person: string) => boolean
  /** Whether the viewer is an admin, who sees what is Oculto. */
  readonly admin: boolean
  /** Whether the viewer may see the item. */
  readonly canSee: (item: SocialItem) => boolean
  /** Whether the viewer may see the Perfil at `slug` (and so her items). */
  readonly canSeeProfile: (slug: string) => boolean
  /** The Oculto mark on a target, for the notice its author and the admins
   * see; `null` when it is not hidden. */
  readonly hiddenMark: (target: string) => HiddenMark | null
}

type Rule = Pick<Visibility, 'viewer' | 'isPublic' | 'admin' | 'hiddenMark'> & {
  /** Whether a Bloqueio stands between the two, either way. */
  readonly blocked: (a: string, b: string) => boolean
}

/** Something that keeps a viewer who is not the author from an item. */
type Barrier = (rule: Rule, item: SocialItem) => boolean

const isHidden = (rule: Rule, item: SocialItem) =>
  item.hidden ||
  (item.target !== undefined && rule.hiddenMark(item.target) !== null) ||
  rule.hiddenMark(profileTarget(item.owner)) !== null

const BARRIERS: readonly Barrier[] = [
  (rule, item) => !rule.isPublic(item.owner),
  (_, item) => item.visibility === 'private',
  (rule, item) => rule.viewer !== null && rule.blocked(rule.viewer, item.owner),
  (rule, item) => !rule.admin && isHidden(rule, item),
]

/** The Pessoas with their own Conta, by slug; none before users.sqlite. */
export const claimedPeople: Effect.Effect<readonly string[], EngineError, Environment> = Effect.gen(function* () {
  if (!(yield* existingUsers)) return []
  return yield* readAccounts((db) =>
    db
      .prepare('SELECT person FROM accounts ORDER BY person')
      .all()
      .map((row) => String(row['person'])),
  )
})

/** Her file, or `null` when the Conta's Pessoa is gone. */
const personOrNull = (slug: string) => readPersonBySlug(slug).pipe(Effect.orElseSucceed(() => null))

/** Whether a claimed Pessoa keeps her Perfil open. */
const open = (person: Person | null): person is Person => person !== null && person.profile.public

/** The slugs of every public Perfil. */
const publicPeople = Effect.gen(function* () {
  const people = yield* Effect.forEach(yield* claimedPeople, personOrNull)
  return new Set(people.filter(open).map((p) => p.slug))
})

/** The Oculto notice its author and the admins see. */
export interface HiddenNotice {
  readonly on: string
  readonly reason: string
}

/** `{ hidden }` when the target is Oculto, to spread into what the edges
 * show; only the author and the admins see an Oculto item at all. */
export const hiddenNotice = (rule: Visibility, target: string): { readonly hidden?: HiddenNotice } => {
  const mark = rule.hiddenMark(target)
  return mark === null ? {} : { hidden: { on: mark.on, reason: mark.reason } }
}

/** The rule for `viewer`, over the Perfis public now, the Bloqueios and
 * what the admins hid. `as: 'follower'` reads as one of her followers
 * (`ViewAs`): she is no author of anything and no admin. */
export const visibilityFor = (
  viewer: Viewer,
  as: ViewAs = 'self',
): Effect.Effect<Visibility, EngineError, DataStore | Environment> =>
  Effect.gen(function* () {
    const open = yield* publicPeople
    const pairs = yield* blockedPairs
    const hidden = yield* readHidden
    const asFollower = as === 'follower'
    const admin = !asFollower && viewer !== null && ((yield* personOrNull(viewer))?.admin ?? false)
    const rule: Rule = {
      viewer,
      admin,
      isPublic: (person) => open.has(person),
      hiddenMark: (target) => hidden.get(target) ?? null,
      blocked: (a, b) => pairs.has(`${a}\n${b}`),
    }
    const canSee = (item: SocialItem) =>
      (!asFollower && item.owner === viewer) || !BARRIERS.some((barrier) => barrier(rule, item))
    return {
      viewer,
      asFollower,
      admin,
      isPublic: rule.isPublic,
      hiddenMark: rule.hiddenMark,
      canSee,
      canSeeProfile: (slug) => canSee({ owner: slug, visibility: 'public', hidden: false }),
    }
  })

/** Whether the Pessoa has a public Perfil: her own Conta, and not turned
 * off. */
export const isPublic = (person: string): Effect.Effect<boolean, EngineError, DataStore | Environment> =>
  Effect.map(visibilityFor(null), (rule) => rule.isPublic(person))

/** Whether `viewer` may see `item`. A read of many items loads the rule
 * once, with `visibilityFor`. */
export const canSee = (viewer: Viewer, item: SocialItem): Effect.Effect<boolean, EngineError, DataStore | Environment> =>
  Effect.map(visibilityFor(viewer), (rule) => rule.canSee(item))

// The Diário's documents (#592, map #459): one entry per file, at `diary/<slug>/<id>.md` in the `DataStore`, the
// slug its author's. The id is the day it was written and a number that no other entry of that day has
// (`2026-11-20-1`), so it names the entry on its own. Frontmatter, in English keys (ADR 0002); the body is the
// Resenha, when there is one:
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
const diaryPath = (author: string, id: string): string => `${DIARY_FOLDER}/${author}/${id}.md`

/** Every entry's path, `[author, id]`. */
const entryPaths = Effect.gen(function* () {
  const paths = yield* (yield* DataStore).list(DIARY_FOLDER)
  return paths.flatMap((path) => {
    const [, author, file, ...rest] = path.split('/')
    const id = file?.replace(/\.md$/, '')
    return author !== undefined && id !== undefined && ID.test(id) && !rest[0] ? [{ author, id }] : []
  })
})

/** The id of a new entry written on `day`. */
const nextDiaryId = (day: string) =>
  Effect.map(entryPaths, (entries) => {
    const taken = entries
      .map(({ id }) => ID.exec(id))
      .filter((match) => match?.[1] === day)
      .map((match) => Number(match?.[2]))
    return `${day}-${Math.max(0, ...taken) + 1}`
  })

/** The entry at its path. */
const readEntry = (author: string, id: string): Effect.Effect<DiaryEntry, EngineError, DataStore> =>
  Effect.gen(function* () {
    const path = diaryPath(author, id)
    const { frontmatter, body } = yield* readMarkdown(path)
    const fields = yield* decode(yamlToJson(frontmatter)).pipe(
      Effect.mapError((error) => engineError('invalid_data', `${path}: ${error.message}`)),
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
const readDiaryEntries = (author?: string): Effect.Effect<readonly DiaryEntry[], EngineError, DataStore> =>
  Effect.flatMap(entryPaths, (paths) =>
    Effect.forEach(
      paths.filter((p) => author === undefined || p.author === author),
      (p) => readEntry(p.author, p.id),
    ),
  )

/** The entry with that id, or `null`. */
export const findDiaryEntry = (id: string): Effect.Effect<DiaryEntry | null, EngineError, DataStore> =>
  Effect.gen(function* () {
    const found = (yield* entryPaths).find((p) => p.id === id)
    return found === undefined ? null : yield* readEntry(found.author, id)
  })

/** Writes the entry whole. */
const writeDiaryEntry = (entry: DiaryEntry): Effect.Effect<void, EngineError, DataStore> => {
  const fields: Array<[string, YamlValue]> = [
    ['film', entry.film],
    ['title', entry.title],
    ['watched', entry.watched === null ? null : pyDate(entry.watched)],
    ...(entry.rating === null ? [] : [['rating', pyInt(entry.rating)] as [string, YamlValue]]),
    ['rewatched', entry.rewatched],
    ['spoiler', entry.spoiler],
    ['visibility', entry.visibility],
    ['created', pyDate(entry.created)],
    ...(entry.edited === undefined ? [] : [['edited', pyDate(entry.edited)] as [string, YamlValue]]),
  ]
  const body = entry.writeup === null ? '' : `${entry.writeup}\n`
  // One key per line, as a Pessoa's file reads, not PyYAML's flow mapping.
  const frontmatter = fields.map(([key, value]) => `${key}: ${stringifyYaml(value)}`).join('')
  return Effect.flatMap(DataStore, (store) => store.write(diaryPath(entry.author, entry.id), `---\n${frontmatter}---\n${body}`))
}

/** Deletes the entry's document. */
const removeDiaryEntry = (entry: DiaryEntry): Effect.Effect<void, EngineError, DataStore> =>
  Effect.flatMap(DataStore, (store) => store.remove(diaryPath(entry.author, entry.id)))

// The database's copy of the Diário (#592): every entry in `diary_entries`, for the Feed and "Amigos que viram",
// and its Fato, a Já visto of the author with the Fonte "diário" (a row of `notas` when it has a Nota, of
// `ja_visto` when not), dated the day she watched it or, when she does not remember, the day she wrote it. The
// Fato's id is the entry's, so editing the Nota keeps it. A rebuild loads them all (the loading step), the start-up
// reload too, and a write syncs its one entry in the same transaction.

/** The Fonte of a Diário Fato. */
const DIARY_SOURCE = 'diário'

/** The entry's Fato id. */
const diaryFactId = (entry: DiaryEntry): string => factId('diario', entry.author, entry.id)

/** The entry's rows. */
const insertEntry = (db: Connection, entry: DiaryEntry) =>
  Effect.gen(function* () {
    const fact = diaryFactId(entry)
    yield* db.run(
      `INSERT INTO diary_entries (id, person, film_id, watched, rating, rewatched, writeup, spoiler, visibility, created, edited, fato_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      entry.id,
      entry.author,
      entry.film,
      entry.watched,
      entry.rating,
      entry.rewatched ? 1 : 0,
      entry.writeup,
      entry.spoiler ? 1 : 0,
      entry.visibility,
      entry.created,
      entry.edited ?? null,
      fact,
    )
    const date = entry.watched ?? entry.created
    if (entry.rating === null)
      yield* db.run(
        "INSERT INTO ja_visto (fato_id, pessoa, filme_id, tipo, data, fonte) VALUES (?, ?, ?, 'declarado', ?, ?)",
        fact,
        entry.author,
        entry.film,
        date,
        DIARY_SOURCE,
      )
    else
      yield* db.run(
        "INSERT INTO notas (fato_id, pessoa, filme_id, nota, data, fonte, tipo) VALUES (?, ?, ?, ?, ?, ?, 'nota')",
        fact,
        entry.author,
        entry.film,
        entry.rating / 2,
        date,
        DIARY_SOURCE,
      )
  })

/** Deletes the entry's rows, or every entry's. */
const deleteRows = (db: Connection, entry: DiaryEntry | null) =>
  Effect.gen(function* () {
    if (entry === null) {
      yield* db.run('DELETE FROM diary_entries')
      yield* db.run("DELETE FROM notas WHERE fato_id LIKE 'diario:%'")
      yield* db.run("DELETE FROM ja_visto WHERE fato_id LIKE 'diario:%'")
      return
    }
    const fact = diaryFactId(entry)
    yield* db.run('DELETE FROM diary_entries WHERE id = ?', entry.id)
    yield* db.run('DELETE FROM notas WHERE fato_id = ?', fact)
    yield* db.run('DELETE FROM ja_visto WHERE fato_id = ?', fact)
  })

/** Replaces the entry's rows: with its new state, or none when removed. */
const syncDiaryEntry = (db: Connection, entry: DiaryEntry, removed = false): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    yield* deleteRows(db, entry)
    if (!removed) yield* insertEntry(db, entry)
  })

/** Loads every entry (the rebuild's step). */
export const loadDiary = (db: Connection): Effect.Effect<void, EngineError | SqliteError, DataStore | Environment> =>
  Effect.gen(function* () {
    yield* deleteRows(db, null)
    for (const entry of yield* readDiaryEntries()) yield* insertEntry(db, entry)
  })

/** Reloads every entry's rows from the store, at start-up. */
export const reloadDiary: Effect.Effect<void, EngineError | SqliteError, Environment | Sqlite | DataStore> = Effect.flatMap(
  Sqlite,
  (sqlite) => sqlite.write(loadDiary),
)

// The Diário (#592, map #459, ADR 0012): the logged-in Pessoa writes an entry each time she watches a film, and
// anyone reads the ones the Visibilidade lets them. Every write is hers (the Conta's `self`, or the logged-in
// Pessoa of a request without a Conta), one commit with the sync of the entry's rows (`diary-database.ts`): the
// entry is a Já visto of hers, and its Nota a Nota like the rating screen's, from the next Recomendação on. The
// Resenha is never Evidence.

/** The longest Resenha, in characters. */
export const WRITEUP_MAX = 20_000

/** Entries in a page of `diaryList` when the request names no size. */
export const DIARY_PAGE_SIZE = 20

/** An entry as a read gives it, with its Fato's id. */
export interface DiaryEntryJson extends DiaryEntry {
  readonly factId: string
  /** Only when an admin hid it (#603): the notice its author and the
   * admins see. */
  readonly hidden?: HiddenNotice
}

type DiaryWriteError = EngineError | SqliteError | GitError

/** What an entry says, for a new one or an edit. */
interface DiaryFields {
  /** `YYYY-MM-DD`, or `null` when she does not remember. A new entry
   * without it was watched today. */
  readonly watched?: string | null
  /** 1 to 10; `null` takes the Nota out. */
  readonly rating?: number | null
  readonly rewatched?: boolean
  /** The Resenha; empty or `null` takes it out. */
  readonly writeup?: string | null
  readonly spoiler?: boolean
  readonly visibility?: 'public' | 'private'
}

export interface DiaryAddInput extends WrittenBy, DiaryFields {
  /** The film's Catalog id (tt...). */
  readonly film: string
}

export interface DiaryEditInput extends WrittenBy, DiaryFields {
  readonly id: string
}

export interface DiaryRemoveInput extends WrittenBy {
  readonly id: string
}

export interface DiaryRemoveResult {
  readonly id: string
  readonly removed: true
}

export interface DiaryListInput {
  /** Her slug. */
  readonly handle: string
  readonly viewer: Viewer
  /** As one of her followers (#1683); herself when absent. */
  readonly as?: ViewAs
  /** From 1. */
  readonly page?: number
  readonly pageSize?: number
}

export interface DiaryList {
  readonly handle: string
  readonly page: number
  /** The entries the viewer may see, on every page. */
  readonly total: number
  readonly entries: readonly DiaryEntryJson[]
}

export interface DiaryEntryInput {
  readonly id: string
  readonly viewer: Viewer
}

const diaryInvalid = (message: string) => engineError('invalid_usage', message)

const noEntry = (id: string) => engineError('not_found', `nenhuma entrada do Diário é '${id}'`)

/** The entry, as the Visibilidade asks it. */
const itemOf = (entry: DiaryEntry): SocialItem => ({
  owner: entry.author,
  visibility: entry.visibility,
  hidden: false,
  target: `diary:${entry.id}`,
})

/** The entry as the edges show it; read through `rule`, with its Oculto
 * notice. */
const json = (entry: DiaryEntry, rule?: Visibility): DiaryEntryJson => ({
  ...entry,
  factId: diaryFactId(entry),
  ...(rule !== undefined && hiddenNotice(rule, `diary:${entry.id}`)),
})

/** Who writes: her own Pessoa. */
const writer = Effect.gen(function* () {
  const access = yield* AccountAccess
  const self = access?.self ?? (yield* Owner)
  if (self === null) return yield* diaryInvalid('o Diário é de quem está logado, e ninguém está')
  return self
})

/** The fields checked, over what the entry had. */
const checked = (fields: DiaryFields, before: Omit<DiaryEntry, 'id' | 'author' | 'film' | 'title' | 'created'>) =>
  Effect.gen(function* () {
    const today = (yield* Run).today
    const watched =
      typeof fields.watched === 'string' ? pyIsoDate(fields.watched) : fields.watched === undefined ? before.watched : null
    if (watched === null && typeof fields.watched === 'string')
      return yield* diaryInvalid(`data inválida: '${fields.watched}' (AAAA-MM-DD)`)
    if (watched !== null && watched > today) return yield* diaryInvalid(`'${watched}' ainda não chegou`)
    const rating = fields.rating === undefined ? before.rating : fields.rating
    if (rating !== null && !(Number.isInteger(rating) && rating >= 1 && rating <= 10))
      return yield* diaryInvalid(`a nota vai de 1 a 10, inteira: ${rating}`)
    const text = fields.writeup === undefined ? before.writeup : fields.writeup?.trim()
    if (text !== null && text !== undefined && text.length > WRITEUP_MAX)
      return yield* diaryInvalid(`a Resenha passa de ${WRITEUP_MAX} letras`)
    return {
      watched,
      rating,
      rewatched: fields.rewatched ?? before.rewatched,
      writeup: text || null,
      spoiler: fields.spoiler ?? before.spoiler,
      visibility: fields.visibility ?? before.visibility,
    }
  })

/** What a write hands `save`: the entry as it is to be, or to go. */
interface Saved {
  readonly entry: DiaryEntry
  readonly removed?: boolean
}

/** Writes and syncs the entry, in one commit. */
const save = (
  by: WrittenBy,
  message: string,
  use: (db: Connection) => Effect.Effect<Saved, EngineError | SqliteError, PersonServices>,
) =>
  Effect.flatMap(DataStore, (store) =>
    store.transaction({ author: by.author ?? ENGINE_AUTHOR, message }, (db) =>
      Effect.gen(function* () {
        const { entry, removed = false } = yield* use(db)
        if (removed) yield* removeDiaryEntry(entry)
        else yield* writeDiaryEntry(entry)
        yield* syncDiaryEntry(db, entry, removed)
        return entry
      }),
    ),
  )

/** A new entry in her Diário. The film must be in the Catálogo. */
export const diaryAdd = (input: DiaryAddInput): Effect.Effect<DiaryEntryJson, DiaryWriteError, PersonServices> =>
  Effect.gen(function* () {
    const author = yield* writer
    if (!input.film.startsWith('tt')) return yield* diaryInvalid(`não é um ID de filme (tt...): ${input.film}`)
    const today = (yield* Run).today
    const entry = yield* save(input, `diário ${author}: ${input.film}`, (db) =>
      Effect.gen(function* () {
        const title = yield* targetLabel(db, input.film)
        const fields = yield* checked(input, {
          watched: today,
          rating: null,
          rewatched: false,
          writeup: null,
          spoiler: false,
          visibility: 'public',
        })
        const id = yield* nextDiaryId(today)
        return {
          entry: {
            id,
            author,
            film: input.film,
            title,
            ...fields,
            created: today,
          },
        }
      }),
    )
    return json(entry)
  })

/** Her entry by id; anyone else's, or none, is `not_found`. */
const hers = (id: string) =>
  Effect.gen(function* () {
    const author = yield* writer
    const entry = yield* findDiaryEntry(id)
    if (entry === null || entry.author !== author) return yield* noEntry(id)
    return entry
  })

/** Changes what the entry says; the film stays. Its Fato keeps its id. */
export const diaryEdit = (input: DiaryEditInput): Effect.Effect<DiaryEntryJson, DiaryWriteError, PersonServices> =>
  Effect.gen(function* () {
    const today = (yield* Run).today
    const entry = yield* save(input, `diário: editar ${input.id}`, () =>
      Effect.gen(function* () {
        const before = yield* hers(input.id)
        const fields = yield* checked(input, before)
        return { entry: { ...before, ...fields, edited: today } }
      }),
    )
    return json(entry)
  })

/** Removes the entry and its Fato. */
export const diaryRemove = (input: DiaryRemoveInput): Effect.Effect<DiaryRemoveResult, DiaryWriteError, PersonServices> =>
  Effect.map(
    save(input, `diário: apagar ${input.id}`, () => Effect.map(hers(input.id), (entry) => ({ entry, removed: true }))),
    (entry) => ({ id: entry.id, removed: true }),
  )

/** Newest watched first, the ones she does not remember last; then the
 * newest written (the id is the day and a number). */
const newestFirst = (a: DiaryEntry, b: DiaryEntry): number => {
  const key = (e: DiaryEntry) => `${e.watched ?? ''} ${e.id.replace(/\d+$/, (n) => n.padStart(9, '0'))}`
  return key(a) < key(b) ? 1 : -1
}

/** The entries of `handle` that `viewer` may see. Her Diário is not found
 * where her Perfil is not. */
export const diaryList = (input: DiaryListInput): Effect.Effect<DiaryList, EngineError, DataStore | Environment> =>
  Effect.gen(function* () {
    const page = input.page ?? 1
    const size = input.pageSize ?? DIARY_PAGE_SIZE
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(size) || size < 1)
      return yield* diaryInvalid('a página e o tamanho dela começam em 1')
    const rule = yield* visibilityFor(input.viewer, input.as)
    if (!rule.canSee({ owner: input.handle, visibility: 'public', hidden: false }))
      return yield* engineError('not_found', `nenhum Perfil se chama '${input.handle}'`)
    const seen = (yield* readDiaryEntries(input.handle)).filter((entry) => rule.canSee(itemOf(entry))).sort(newestFirst)
    return {
      handle: input.handle,
      page,
      total: seen.length,
      entries: seen.slice((page - 1) * size, page * size).map((entry) => json(entry, rule)),
    }
  })

/** One entry, when `viewer` may see it. */
export const diaryEntry = (input: DiaryEntryInput): Effect.Effect<DiaryEntryJson, EngineError, DataStore | Environment> =>
  Effect.gen(function* () {
    const entry = yield* findDiaryEntry(input.id)
    const rule = yield* visibilityFor(input.viewer)
    if (entry === null || !rule.canSee(itemOf(entry))) return yield* noEntry(input.id)
    return json(entry, rule)
  })

/** How many of her entries `viewer` may see, for the Perfil. */
export const visibleDiaryCount = (
  author: string,
  canSee: (item: SocialItem) => boolean,
): Effect.Effect<number, EngineError, DataStore> =>
  Effect.map(readDiaryEntries(author), (entries) => entries.filter((entry) => canSee(itemOf(entry))).length)
