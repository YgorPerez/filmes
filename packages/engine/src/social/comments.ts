import { Effect } from 'effect'
import { isIsoDate } from '../compat/text.ts'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import {
  formatMarkdown,
  readMarkdown,
  isMapping,
  pyDate,
  pyStrValue,
  type YamlMapping,
  type YamlValue,
  parseMarkdown,
  isSequence,
} from '../data/yaml.ts'
import {
  engineError,
  type EngineError,
  type Environment,
} from '../runtime/EngineError.ts'
import { type ResultCache, Run, accountBehind } from '../runtime/Run.ts'
import {
  otherReleases,
  Sqlite,
  type SqliteError,
  type Connection,
} from '../sqlite/Sqlite.ts'
import { shownTarget } from '../catalog/shown-target.ts'
import { childAgeOf, readPersonBySlug } from '../people/people.ts'
import { readFilmList } from './lists.ts'
import { importDayItem } from './history-day.ts'
import { diaryWatchItems } from './history.ts'
import {
  blockTarget,
  blockTargetParts,
  importDayTargetParts,
  watchedTargetParts,
} from './target-names.ts'
import { blockItems } from './watch-blocks.ts'
import { watchedFilms } from './watched.ts'
import {
  readFlags,
  readHidden,
  type SocialItem,
  type Visibility,
  visibilityFor,
  type Viewer,
  hiddenNotice,
  type HiddenNotice,
} from './visibility.ts'
import type { PersonWriteError, WrittenBy } from '../people/actions.ts'

// The Comentários públicos' documents (#601, map #459): one per file, at `comments/<kind>/<id>/<comment>.md` in the
// `DataStore`, under the target it is about (`comments/diary/2026-11-20-1/2026-11-21-1.md`). The comment's id is
// the day it was written and a number no other comment of that day has, so it names the comment on its own.
// Frontmatter, in English keys (ADR 0002); the body is the text:
//
//     author: beto
//     written: 2026-11-21
//     edited: 2026-11-22      # absent when never edited

const COMMENTS_FOLDER = 'comments'

const ID = /^(\d{4}-\d{2}-\d{2})-(\d+)$/

/** Comentário público [PublicComment]. */
export interface PublicComment {
  readonly spoiler?: boolean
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
const nextCommentId = (day: string) =>
  Effect.gen(function* () {
    // Removing the last comment of the day can leave a report or an
    // Oculto behind. A new comment must never inherit either one.
    const reserved = [
      ...(yield* readHidden).keys(),
      ...(yield* readFlags).map((flag) => flag.target),
    ]
    const taken = [
      ...(yield* commentPaths).map((p) => p.id),
      ...reserved
        .filter((t) => t.startsWith('comment:'))
        .map((t) => t.slice('comment:'.length)),
    ]
      .map((id) => ID.exec(id))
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
    return {
      id,
      target,
      author,
      text: body.trimEnd(),
      written,
      edited,
      ...(isEpisode(target) && { spoiler: fields.get('spoiler') === true }),
    }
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
const oldestFirst = (a: PublicComment, b: PublicComment): number => {
  const key = (c: PublicComment) =>
    c.id.replace(/\d+$/, (n) => n.padStart(9, '0'))
  return key(a) < key(b) ? -1 : 1
}

/** The comment with that id, or `null`. */
const findPublicComment = (
  id: string,
): Effect.Effect<PublicComment | null, EngineError, DataStore> =>
  Effect.gen(function* () {
    const found = (yield* commentPaths).find((p) => p.id === id)
    return found === undefined ? null : yield* readComment(found)
  })

/** Writes the comment whole. */
const writePublicComment = (
  said: PublicComment,
): Effect.Effect<void, EngineError, DataStore> =>
  Effect.flatMap(DataStore, (store) =>
    store.write(
      commentPath(said.target, said.id),
      formatMarkdown(
        new Map<string, YamlValue>([
          ['author', said.author],
          ...(said.spoiler ? [['spoiler', true] as const] : []),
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

// Alvos (#601, map #459): a social item named by `<kind>:<id>`, as the Curtidas, the Comentários públicos and the Moderação
// (#603) name what they are about. `diary:2026-11-20-1` is a watch of the Histórico that was that entry of the Diário
// (#1744: it keeps the entry's target), `list:0123456789` a Lista, `comment:2026-11-20-1` a Comentário público.
// `seen:beto.tt0000001` is a watched mark (#1678, map #1676): Beto's film in his Perfil's "Já viu", the target of every
// watch of the film that was no Diário entry, and `imports:olga.letterboxd.2023-03-12` an import day of the Histórico
// (#1747; both named in `target-names.ts`). Each kind finds its item, with the target in it, so the Oculto keyed by target
// (#603) reaches it through `visibilityFor`. A watched mark is public while the film is in her "Já viu" (the switch on, a Já
// visto outside her public Diário); when it goes, the item turns private: its reactions stay stored, for her eyes only, and
// come back with the mark.

/** The kinds a Curtida or a Comentário público is about. */
const REACTABLE_KINDS = ['diary', 'list', 'seen', 'imports', 'watches'] as const

/** A target's kind and id. */
interface TargetName {
  readonly kind: string
  readonly id: string
}

const NAME = /^([a-z]+):([0-9a-z.-]+)$/

/** `<kind>:<id>` apart, or `null` when it is not one. */
const parseTarget = (target: string): TargetName | null => {
  const match = NAME.exec(target)
  return match === null ? null : { kind: match[1] ?? '', id: match[2] ?? '' }
}

type Services = DataStore | Environment | Sqlite | ResultCache | Run

/** Whose watch each Diário entry became (#1744). */
const diaryOwners = (ids: readonly string[]) =>
  Effect.map(
    Effect.flatMap(Sqlite, (sqlite) =>
      sqlite.read((db) =>
        db.all(
          `SELECT entry, person FROM watch_notes
            WHERE entry IN (SELECT value FROM json_each(?))`,
          JSON.stringify(ids),
        ),
      ),
    ),
    (rows) =>
      new Map(rows.map((row) => [String(row['entry']), String(row['person'])])),
  )

type FindError = EngineError | SqliteError

const finders: Readonly<
  Record<
    string,
    (id: string) => Effect.Effect<SocialItem | null, FindError, Services>
  >
> = {
  diary: (id) =>
    Effect.flatMap(diaryOwners([id]), (owners) => {
      const owner = owners.get(id)
      return owner === undefined
        ? Effect.succeed(null)
        : Effect.map(
            diaryWatchItems(owner),
            (items) => items.get(`diary:${id}`) ?? null,
          )
    }),
  list: (id) =>
    Effect.map(readFilmList(id), (list) =>
      list === null
        ? null
        : { owner: list.owner, visibility: list.visibility, hidden: false },
    ),
  imports: (id) => {
    const day = importDayTargetParts(`imports:${id}`)
    return day === null
      ? Effect.succeed(null)
      : importDayItem(day.handle, day.id)
  },
  watches: (id) => {
    const block = blockTargetParts(`watches:${id}`)
    return block === null
      ? Effect.succeed(null)
      : Effect.map(
          blockItems(block.handle),
          (items) => items.get(block.id) ?? null,
        )
  },
  comment: (id) =>
    Effect.map(findPublicComment(id), (said) =>
      said === null
        ? null
        : { owner: said.author, visibility: 'public', hidden: false },
    ),
}

/** The watches among `targets` that were Diário entries, and whose each is:
 * one read of a Histórico per Pessoa. */
const diaryItemsOf = (targets: readonly string[]) =>
  Effect.gen(function* () {
    const entries = targets.flatMap((t) => {
      const name = parseTarget(t)
      return name?.kind === 'diary' ? [name.id] : []
    })
    const owners: ReadonlyMap<string, string> =
      entries.length === 0 ? new Map() : yield* diaryOwners(entries)
    const diaries = new Map<string, SocialItem>()
    for (const owner of new Set(owners.values()))
      for (const [target, item] of yield* diaryWatchItems(owner))
        diaries.set(target, item)
    return { owners, diaries }
  })

/** The blocks of the Pessoas `targets` name: a Feed names many of one
 * Pessoa, so one read of a Histórico each too. */
const blockItemsOf = (targets: readonly string[]) =>
  Effect.gen(function* () {
    const blocks = new Map<string, SocialItem>()
    const authors = targets.flatMap((t) => blockTargetParts(t)?.handle ?? [])
    for (const author of new Set(authors))
      for (const [id, item] of yield* blockItems(author))
        blocks.set(blockTarget(author, id), item)
    return blocks
  })

/** Finds the items at `targets` and the like: the watched marks among
 * them read her "Já viu" once per Pessoa, so a Feed's posters cost one
 * read each. */
const targetFinder = (
  targets: readonly string[],
): Effect.Effect<
  (target: string) => Effect.Effect<SocialItem | null, FindError, Services>,
  FindError,
  Services
> =>
  Effect.gen(function* () {
    const releases = yield* otherReleases
    const marks = targets.flatMap((t) => watchedTargetParts(t) ?? [])
    const films = yield* watchedFilms(marks.map((mark) => mark.handle))
    const people = new Set(marks.map((mark) => mark.handle))
    const { owners, diaries } = yield* diaryItemsOf(targets)
    const blocks = yield* blockItemsOf(targets)
    const seen = (
      target: string,
    ): Effect.Effect<SocialItem | null, FindError, Services> => {
      const mark = watchedTargetParts(target)
      if (mark === null) return Effect.succeed(null)
      const known = people.has(mark.handle)
        ? Effect.succeed(films.get(mark.handle))
        : Effect.map(watchedFilms([mark.handle]), (all) => all.get(mark.handle))
      return Effect.flatMap(known, (shown) =>
        Effect.map(personExists(mark.handle), (exists) =>
          exists
            ? {
                owner: mark.handle,
                visibility:
                  shown?.has(releases.shown(mark.film)) === true
                    ? 'public'
                    : 'private',
                hidden: false,
              }
            : null,
        ),
      )
    }
    return (target) => {
      const name = parseTarget(target)
      const find =
        name === null
          ? undefined
          : name.kind === 'seen'
            ? () => seen(target)
            : blocks.has(target)
              ? () => Effect.succeed(blocks.get(target) ?? null)
              : name.kind === 'diary' && owners.has(name.id)
                ? () => Effect.succeed(diaries.get(target) ?? null)
                : finders[name.kind]
      if (name === null || find === undefined) return Effect.succeed(null)
      return Effect.map(find(name.id), (item) =>
        item === null
          ? null
          : { ...item, target: shownTarget(releases, target) },
      )
    }
  })

/** Whether the Pessoa has a file. */
const personExists = (slug: string) =>
  Effect.map(
    readPersonBySlug(slug).pipe(Effect.orElseSucceed(() => null)),
    (person) => person !== null,
  )

/** The item at `target`, with the target in it; `null` for none there or a
 * kind none of these is (a Perfil is the Moderação's own). */
export const socialTarget = (
  target: string,
): Effect.Effect<SocialItem | null, FindError, Services> =>
  Effect.flatMap(targetFinder([target]), (find) => find(target))

const notFound = (target: string) =>
  engineError('not_found', `nada encontrado em '${target}'`)

/** The target, when the rule's viewer sees it (her own private item too):
 * what the reads ask. A kind no Curtida or Comentário público is about is
 * `invalid_target`; none there, or unseen, `not_found`. */
const visibleTarget = (
  rule: Visibility,
  target: string,
  find: (
    target: string,
  ) => Effect.Effect<SocialItem | null, FindError, Services> = socialTarget,
): Effect.Effect<SocialItem, FindError, Services> =>
  Effect.gen(function* () {
    const name = parseTarget(target)
    if (name === null || !REACTABLE_KINDS.some((kind) => kind === name.kind))
      return yield* engineError(
        'invalid_usage',
        `alvo inválido: '${target}' (diary:<id>, list:<id>, seen:<pessoa>.<filme>, imports:<pessoa>.<fonte>.<dia> ou watches:<pessoa>.<bloco>)`,
        'invalid_target',
      )
    const item = yield* find(target)
    if (item === null || !rule.canSee(item)) return yield* notFound(target)
    return item
  })

/** A public target the rule's viewer sees: what a Curtida or a Comentário
 * público may be about. Her own private item is `not_found` too. */
const reactableTarget = (
  rule: Visibility,
  target: string,
): Effect.Effect<SocialItem, FindError, Services> =>
  Effect.filterOrFail(
    visibleTarget(rule, target),
    (item) => item.visibility === 'public',
    () => notFound(target),
  )

// Curtidas (#601, map #459, ADR 0012): a Pessoa with her own Conta hearts a public entry of the Diário or a public
// Lista of someone else's that she sees, and takes the heart back. What she hearted is her document
// `hearts/<slug>.md`:
//
//     ---
//     hearts:
//     - {target: 'diary:2026-11-20-1', since: '2026-11-21'}
//     ---
//
// mirrored in the derived table `hearts` (the rebuild step, the start-up reload and each write), which
// `socialCounts` reads. A Curtida is an item of hers: the counts go through `visibilityFor`, so the hearts of a
// Perfil closed later count only for her.

const HEARTS_FOLDER = 'hearts'

/** One target she hearted, since the day she did. */
interface Heart {
  readonly target: string
  readonly since: string
}

const heartsFile = (slug: string) => `${HEARTS_FOLDER}/${slug}.md`

const decodeHeart = (file: string, item: YamlValue) => {
  const fields = isMapping(item) ? item : new Map<string, YamlValue>()
  const target = fields.get('target')
  const since = pyStrValue(fields.get('since') ?? null)
  if (typeof target !== 'string' || !isIsoDate(since))
    return Effect.fail(engineError('invalid_data', `${file}: Curtida inválida`))
  return Effect.succeed({ target, since })
}

/** What the Pessoa hearted, as her document keeps it; none without one. */
const readHearts = (
  slug: string,
): Effect.Effect<readonly Heart[], EngineError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const path = heartsFile(slug)
    const text = yield* store.read(path)
    if (text === null) return []
    const file = yield* store.locate(path)
    const { frontmatter } = yield* parseMarkdown(file, text)
    const list = isMapping(frontmatter)
      ? (frontmatter.get('hearts') ?? [])
      : null
    if (!isSequence(list))
      return yield* engineError(
        'invalid_data',
        `${file}: 'hearts' não é uma lista`,
      )
    return yield* Effect.forEach(list, (item) => decodeHeart(file, item))
  })

/** Her rows of `hearts`, as her document has them. */
const syncHearts = (db: Connection, person: string, hearts: readonly Heart[]) =>
  Effect.gen(function* () {
    yield* db.run('DELETE FROM hearts WHERE person = ?', person)
    yield* db.runMany(
      'INSERT OR IGNORE INTO hearts (person, target, since) VALUES (?, shown_target(?), ?)',
      hearts.map((h) => [person, h.target, h.since]),
    )
  })

/** Her document, whole. */
const writeHearts = (slug: string, hearts: readonly Heart[]) =>
  Effect.flatMap(DataStore, (store) =>
    store.write(
      heartsFile(slug),
      formatMarkdown(
        new Map([
          [
            'hearts',
            hearts.map(
              (h) =>
                new Map([
                  ['target', h.target],
                  ['since', h.since],
                ]),
            ),
          ],
        ]),
      ),
    ),
  )

/** The person of `hearts/<slug>.md`. */
const heartsOwner = (path: string) =>
  path.slice(HEARTS_FOLDER.length + 1, -'.md'.length)

/** Takes the Curtidas on the targets that go out of every document but
 * those of `skip`, and out of the table (an account deletion, #606). */
export const forgetHearts = (
  db: Connection | null,
  goes: (target: string) => boolean,
  skip: ReadonlySet<string>,
): Effect.Effect<void, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    for (const path of yield* store.list(HEARTS_FOLDER)) {
      const person = heartsOwner(path)
      if (skip.has(person)) continue
      const hearts = yield* readHearts(person)
      const kept = hearts.filter((h) => !goes(h.target))
      if (kept.length === hearts.length) continue
      yield* writeHearts(person, kept)
      if (db !== null) yield* syncHearts(db, person, kept)
    }
  })

/** Every `hearts/` document into the table (the rebuild step and the
 * start-up reload). */
const loadHearts = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    yield* db.run('DELETE FROM hearts')
    for (const path of yield* store.list(HEARTS_FOLDER)) {
      const person = heartsOwner(path)
      yield* syncHearts(db, person, yield* readHearts(person))
    }
  })

// --- heart and unheart -------------------------------------------------------

export interface HeartInput extends WrittenBy {
  /** A social target, including an episode comment for a heart. */
  readonly target: string
}

export interface HeartResult {
  readonly target: string
  /** Whether she hearts the target now. */
  readonly hearted: boolean
  /** Her document changed. */
  readonly new: boolean
}

/** Her own Pessoa: only a Conta hearts or comments. */
const reactor = Effect.gen(function* () {
  const access = yield* accountBehind
  if (access === null)
    return yield* engineError(
      'invalid_usage',
      'só quem entrou com a própria Conta curte ou comenta',
      'no_account',
    )
  return access.self
})

/** Writes her document whole, and her rows when there is a database. */
const saveHearts = (
  input: HeartInput,
  message: string,
  self: string,
  change: (
    hearts: readonly Heart[],
    isTarget: (heart: Heart) => boolean,
  ) => Effect.Effect<readonly Heart[] | null, EngineError, Run>,
) =>
  Effect.flatMap(Effect.all([DataStore, otherReleases]), ([store, releases]) =>
    store.transactionFiles(
      { author: input.author ?? ENGINE_AUTHOR, message },
      (db) =>
        Effect.gen(function* () {
          const { target } = input
          const changed = yield* change(
            yield* readHearts(self),
            (h) =>
              shownTarget(releases, h.target) === shownTarget(releases, target),
          )
          if (changed === null) return false
          yield* writeHearts(self, changed)
          if (db !== null) yield* syncHearts(db, self, changed)
          return true
        }),
    ),
  )

type HeartsServices = DataStore | Environment | Sqlite | ResultCache | Run

/** She hearts a public item of someone else's that she sees, from today;
 * twice is one Curtida. */
export const heart = (
  input: HeartInput,
): Effect.Effect<HeartResult, PersonWriteError, HeartsServices> =>
  Effect.gen(function* () {
    const self = yield* reactor
    const rule = yield* visibilityFor(self)
    const item = input.target.startsWith('comment:')
      ? yield* episodeComment(rule, input.target)
      : yield* reactableTarget(rule, input.target)
    if (item.owner === self)
      return yield* engineError(
        'invalid_usage',
        'ninguém curte o que é dela',
        'self_heart',
      )
    const changed = yield* saveHearts(
      input,
      `curtir ${input.target}`,
      self,
      (hearts, isTarget) =>
        Effect.gen(function* () {
          if (hearts.some(isTarget)) return null
          const since = (yield* Run).today
          return [...hearts, { target: input.target, since }]
        }),
    )
    return { target: input.target, hearted: true, new: changed }
  })

/** She takes her heart back; one she did not give is no change. */
export const unheart = (
  input: HeartInput,
): Effect.Effect<HeartResult, PersonWriteError, HeartsServices> =>
  Effect.gen(function* () {
    const self = yield* reactor
    const changed = yield* saveHearts(
      input,
      `descurtir ${input.target}`,
      self,
      (hearts, isTarget) =>
        Effect.succeed(
          hearts.some(isTarget) ? hearts.filter((h) => !isTarget(h)) : null,
        ),
    )
    return { target: input.target, hearted: false, new: changed }
  })

// Comentários públicos (#601, map #459, ADR 0012): a Pessoa with her own Conta writes under a public entry of the
// Diário or a public Lista she sees (the item's author answers there too), edits what she wrote, and takes it out;
// the item's author takes out any comment on her item. Each comment is a document (`comment-file.ts`) mirrored in
// the derived table `public_comments` (the rebuild step, the start-up reload and each write). A comment is an item
// of its author's, with its own target (`comment:<id>`) for the Moderação (#603): the reads go through
// `visibilityFor`, the item's and each comment's.

/** The longest Comentário público, in characters. */
export const COMMENT_MAX = 2000

/** How many comments a page has. */
export const COMMENT_PAGE_SIZE = 50

/** A comment as the edges show it, with its author's name. */
export interface PublicCommentJson extends PublicComment {
  readonly watched?: boolean
  readonly hearts?: number
  readonly hearted?: boolean
  readonly name: string
  /** Only when an admin hid it (#603): the notice its author and the
   * admins see. */
  readonly hidden?: HiddenNotice
}

type CommentsServices = DataStore | Environment | Sqlite | ResultCache | Run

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
     VALUES (?, shown_target(?), ?, ?, ?, ?)`,
    said.id,
    said.target,
    said.author,
    said.text,
    said.written,
    said.edited,
  )

/** Every comment into the table (the rebuild step and the reload). */
const loadPublicComments = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const all = yield* readPublicComments
    yield* db.run('DELETE FROM public_comments')
    yield* Effect.forEach(all, (said) => insert(db, said), { discard: true })
  })

/** One commit that writes the comment (or removes it) and its row. `comment`
 * is worked out under the write lock: what was read before it may be gone, and
 * its id another's (#3706). */
const save = <E, R>(
  by: WrittenBy,
  message: string,
  comment: Effect.Effect<PublicComment, E, R>,
  removed = false,
) =>
  Effect.flatMap(DataStore, (store) =>
    store.transactionFiles(
      { author: by.author ?? ENGINE_AUTHOR, message },
      (db) =>
        Effect.gen(function* () {
          const said = yield* comment
          if (removed) {
            yield* removePublicComment(said)
            if (isEpisode(said.target))
              yield* forgetHearts(
                db,
                (target) => target === `comment:${said.id}`,
                new Set(),
              )
          } else yield* writePublicComment(said)
          if (db === null) return said
          yield* db.run('DELETE FROM public_comments WHERE id = ?', said.id)
          if (!removed) yield* insert(db, said)
          return said
        }),
    ),
  )

export interface CommentInput extends WrittenBy {
  readonly spoiler?: boolean
  /** A social target or `episode:<show>.<season>.<number>` (`episode:<id>` when unnumbered or ambiguous). */
  readonly target: string
  readonly text: string
}

// An episode belongs to no profile. Its place survives a provisional id
// being replaced by the IMDb id. Resolve it against the current catalog.
const isEpisode = (target: string) => target.startsWith('episode:')

const episodeReader = Effect.fnUntraced(function* (viewer: Viewer) {
  return (
    viewer !== null &&
    (yield* childAgeOf(yield* readPersonBySlug(viewer))) === null
  )
})

const episodeWatched = Effect.fnUntraced(function* (
  target: string,
  viewer: Viewer,
) {
  const [, show, season, number] =
    /^episode:(tt[0-9]+)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/u.exec(target) ?? []
  const id = /^episode:(tt[0-9]+)$/u.exec(target)?.[1]
  if (!show && !id) return yield* notFound(target)
  const duplicate = `EXISTS(SELECT 1 FROM episodios other WHERE other.serie_id = e.serie_id
    AND other.temporada = e.temporada AND other.numero = e.numero AND other.id <> e.id)`
  const where = id
    ? `e.id = ? AND (e.temporada IS NULL OR e.numero IS NULL OR ${duplicate})`
    : `e.serie_id = ? AND e.temporada = ? AND e.numero = ? AND NOT ${duplicate}`
  const row = yield* (yield* Sqlite).read((db) =>
    db.get(
      `SELECT EXISTS(SELECT 1 FROM episodios_vistos v
        WHERE v.pessoa = ? AND v.serie_id = shown_title(e.serie_id)
          AND shown_episode(v.episodio_id) = shown_episode(e.id)) AS watched
      FROM episodios e WHERE ${where}`,
      viewer,
      ...(id ? [id] : [show ?? '', Number(season), Number(number)]),
    ),
  )
  if (row === undefined) return yield* notFound(target)
  return row['watched'] === 1
})

const episodeComment = Effect.fnUntraced(function* (
  rule: Visibility,
  target: string,
) {
  const said = yield* findPublicComment(target.slice('comment:'.length))
  if (
    said === null ||
    !isEpisode(said.target) ||
    !(yield* episodeReader(rule.viewer))
  )
    return yield* notFound(target)
  const item = commentItem(said)
  if (!rule.canSee(item)) return yield* notFound(target)
  return item
})

/** She writes under a public item she sees. */
export const comment = (
  input: CommentInput,
): Effect.Effect<PublicCommentJson, PersonWriteError, CommentsServices> =>
  Effect.gen(function* () {
    const self = yield* reactor
    const text = yield* textOf(input.text)
    if (isEpisode(input.target)) {
      if (!(yield* episodeReader(self))) return yield* notFound(input.target)
      yield* episodeWatched(input.target, self)
    } else yield* reactableTarget(yield* visibilityFor(self), input.target)
    const today = (yield* Run).today
    const said = yield* save(
      input,
      `comentar ${input.target}`,
      // Two comments sent at once must not take the same id.
      Effect.map(nextCommentId(today), (id): PublicComment => ({
        id,
        target: input.target,
        author: self,
        text,
        written: today,
        ...(isEpisode(input.target) && { spoiler: input.spoiler ?? false }),
        edited: null,
      })),
    )
    return yield* json(said)
  })

export interface CommentEditInput extends WrittenBy {
  readonly spoiler?: boolean
  readonly id: string
  readonly text: string
}

/** She changes what she wrote; anyone else's comment is `not_found`. */
export const commentEdit = (
  input: CommentEditInput,
): Effect.Effect<PublicCommentJson, PersonWriteError, CommentsServices> =>
  Effect.gen(function* () {
    const self = yield* reactor
    const text = yield* textOf(input.text)
    const edited = (yield* Run).today
    const said = yield* save(
      input,
      `editar comentário ${input.id}`,
      Effect.flatMap(findPublicComment(input.id), (before) =>
        before === null || before.author !== self
          ? noComment(input.id)
          : Effect.succeed({
              ...before,
              text,
              edited,
              ...(isEpisode(before.target) && {
                spoiler: input.spoiler ?? before.spoiler ?? false,
              }),
            }),
      ),
    )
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
): Effect.Effect<CommentRemoveResult, PersonWriteError, CommentsServices> =>
  Effect.gen(function* () {
    const self = yield* reactor
    const said = yield* save(
      input,
      `apagar comentário ${input.id}`,
      Effect.gen(function* () {
        const found = yield* findPublicComment(input.id)
        const about = found === null ? null : yield* socialTarget(found.target)
        if (found === null || (found.author !== self && about?.owner !== self))
          return yield* noComment(input.id)
        return found
      }),
      true,
    )
    return { id: said.id, removed: true as const }
  })

export interface CommentsInput {
  /** Open an unwatched episode without marking it watched. */
  readonly reveal?: boolean
  /** A social target or `episode:<show>.<season>.<number>` (`episode:<id>` when unnumbered or ambiguous). */
  readonly target: string
  readonly viewer: Viewer
  /** From 1. */
  readonly page?: number
}

export interface CommentPage {
  /** Present only for an episode that this profile can open. */
  readonly watched?: boolean
  readonly target: string
  readonly page: number
  /** The comments the viewer may see, on every page. */
  readonly total: number
  readonly more: boolean
  readonly comments: readonly PublicCommentJson[]
}

/** The comments on `target` the rule lets through, oldest first. */
const visibleComments = (db: Connection, rule: Visibility, target: string) =>
  Effect.map(
    db.all(
      'SELECT id, target, author, text, written, edited FROM public_comments WHERE target = shown_target(?)',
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
    if (isEpisode(input.target) && !(yield* episodeReader(input.viewer)))
      return { target: input.target, page, total: 0, more: false, comments: [] }
    const watched = isEpisode(input.target)
      ? yield* episodeWatched(input.target, input.viewer)
      : undefined
    if (watched === undefined) yield* visibleTarget(rule, input.target)
    const sqlite = yield* Sqlite
    const all = yield* sqlite.read((db) =>
      visibleComments(db, rule, input.target),
    )
    const start = (page - 1) * COMMENT_PAGE_SIZE
    if (watched === false && !input.reveal)
      return {
        target: input.target,
        page,
        total: all.length,
        more: false,
        comments: [],
        watched,
      }
    return {
      target: input.target,
      page,
      ...(watched !== undefined && { watched }),
      total: all.length,
      more: start + COMMENT_PAGE_SIZE < all.length,
      comments: yield* Effect.forEach(
        all.slice(start, start + COMMENT_PAGE_SIZE),
        (said) =>
          Effect.gen(function* () {
            if (watched === undefined) return yield* json(said, rule)
            const doc = yield* readComment({
              ...said,
              path: commentPath(said.target, said.id),
            })
            const hearts = yield* sqlite.read((db) =>
              heartCount(db, rule, `comment:${said.id}`),
            )
            return {
              ...(yield* json(said, rule)),
              watched,
              spoiler: doc.spoiler ?? false,
              ...hearts,
            }
          }),
      ),
    }
  })

// The Curtidas and the Comentários públicos in the derived database (#601): a rebuild loads them all (the step
// `71_hearts_comments`), the start-up reload too, and each write syncs its own rows.

/** `hearts` and `public_comments` from the documents, over what was there. */
export const loadHeartsComments = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError, DataStore> =>
  Effect.andThen(loadHearts(db), loadPublicComments(db))

/** The reload's step, in its own write. */
export const reloadHeartsComments: Effect.Effect<
  void,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> = Effect.flatMap(Sqlite, (sqlite) => sqlite.write(loadHeartsComments))

// The counts under an entry of the Diário, a Lista or a watched mark (#601, map #459; #1678, map #1676): how many
// Curtidas and Comentários públicos the viewer may see, and whether she hearted it. Both from the derived tables,
// through `visibilityFor`. Many targets at once (the Feed's posters) read each Pessoa's "Já viu" once.

export interface SocialCountsInput {
  /** Social items and episodes, in display order. */
  readonly targets: readonly string[]
  readonly viewer: Viewer
}

export interface SocialCount {
  readonly target: string
  readonly hearts: number
  readonly comments: number
  /** Whether the viewer hearted it. */
  readonly hearted: boolean
}

const heartCount = (db: Connection, rule: Visibility, target: string) =>
  Effect.gen(function* () {
    const hearts = (yield* db.all(
      'SELECT person FROM hearts WHERE target = shown_target(?)',
      target,
    ))
      .map((row) => String(row['person']))
      .filter((person) =>
        rule.canSee({ owner: person, visibility: 'public', hidden: false }),
      )
    return {
      hearts: hearts.length,
      hearted: hearts.includes(rule.viewer ?? ''),
    }
  })

export const countOf = (db: Connection, rule: Visibility, target: string) =>
  Effect.gen(function* () {
    return {
      target,
      ...(yield* heartCount(db, rule, target)),
      comments: (yield* visibleComments(db, rule, target)).length,
    }
  })

/** The counts of each target, in the order given; a target the viewer
 * does not see is `not_found`. */
export const socialCounts = (
  input: SocialCountsInput,
): Effect.Effect<
  readonly SocialCount[],
  EngineError | SqliteError,
  DataStore | Environment | Sqlite | ResultCache | Run
> =>
  Effect.gen(function* () {
    const rule = yield* visibilityFor(input.viewer)
    const find = yield* targetFinder(input.targets)
    const allowed =
      !input.targets.some(isEpisode) || (yield* episodeReader(input.viewer))
    for (const target of input.targets) {
      if (!isEpisode(target)) yield* visibleTarget(rule, target, find)
      else if (allowed) yield* episodeWatched(target, input.viewer)
    }
    const sqlite = yield* Sqlite
    return yield* sqlite.read((db) =>
      Effect.forEach(input.targets, (target) =>
        !allowed && isEpisode(target)
          ? Effect.succeed({ target, hearts: 0, comments: 0, hearted: false })
          : countOf(db, rule, target),
      ),
    )
  })
