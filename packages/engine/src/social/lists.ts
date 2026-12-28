import {
  titleKindOf,
  titleKindSql,
  type TitleKindMark,
} from '../catalog/title-kind.ts'
import { randomBytes } from 'node:crypto'
import { Effect } from 'effect'
import { DataStore, authorOf } from '../data/DataStore.ts'
import {
  formatMarkdown,
  parseMarkdown,
  isMapping,
  isPyDate,
  isSequence,
  pyDate,
  pyStrValue,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import {
  engineError,
  type EngineError,
  Environment,
} from '../runtime/EngineError.ts'
import {
  otherReleases,
  Sqlite,
  type Connection,
  type SqliteError,
} from '../sqlite/Sqlite.ts'
import { keptIds, type OtherReleases } from '../catalog/shown-entry.ts'
import { casefold, pyStrip } from '../compat/text.ts'
import type { GitError } from '../data/git.ts'
import { readPersonBySlug, resolvePerson } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import { AccountAccess, Run } from '../runtime/Run.ts'
import { text as rowText } from '../sqlite/row.ts'
import {
  hiddenNotice,
  visibilityFor,
  type HiddenNotice,
  type SocialItem,
  type Viewer,
  type ViewAs,
  type Visibility,
} from './visibility.ts'
import { secondOf, type SecondTitle, titlesSql } from '../catalog/title.ts'
import type { FeedPerson } from './feed.ts'

// A Lista (`FilmList`, #595, map #459): a Pessoa's own collection of films, ranked or not, with a note per film,
// public or only hers. Its document is `lists/<owner>/<id>.md` in filmes-dados, only frontmatter, read and written
// through `DataStore`:
//
//     ---
//     title: Os melhores de terror
//     description: Pra ver de luz apagada
//     ranked: true
//     visibility: public
//     created_on: 2026-11-20
//     edited_on: 2026-11-21
//     cloned_from: 0a1b2c3d4e
//     items:
//     - {film: tt9000101, note: o primeiro que me assustou}
//     - {film: tt9000102}
//     ---
//
// `description`, `cloned_from` and an item's `note` are written only when there is one. The id is ten hex digits,
// unique across every owner, so a Lista is found by its id alone. The keys this version does not know are kept as
// they are and written back after these.

const LISTS_FOLDER = 'lists'

const ID = /^[0-9a-f]{10}$/

/** A film on a Lista, with her note. */
interface FilmListItem {
  /** The IMDb id. */
  readonly film: string
  readonly note: string | null
}

export interface FilmList {
  readonly id: string
  /** Her slug: the `self` of the Conta that made it. */
  readonly owner: string
  readonly title: string
  readonly description: string | null
  /** Whether the order is a ranking (1, 2, 3...). */
  readonly ranked: boolean
  readonly visibility: 'public' | 'private'
  /** `YYYY-MM-DD`. */
  readonly createdOn: string
  readonly editedOn: string
  /** The Lista it was copied from. */
  readonly clonedFrom: string | null
  /** In her order. */
  readonly items: readonly FilmListItem[]
  /** The frontmatter keys this version does not read, kept for the next
   * write. */
  readonly rest: YamlMapping
}

const KNOWN = new Set([
  'title',
  'description',
  'ranked',
  'visibility',
  'created_on',
  'edited_on',
  'cloned_from',
  'items',
])

const filmListFile = (owner: string, id: string): string =>
  `${LISTS_FOLDER}/${owner}/${id}.md`

/** A new Lista's id, the first ten hex digits of `hex`. One that reads as a
 * number (`7555127170`, `12e4567890`) starts with a letter instead: in an
 * address, the web's router would quote it, or lose its digits (#3228). */
const filmListIdOf = (hex: string): string => {
  const id = hex.slice(0, 10)
  return Number.isNaN(Number(id))
    ? id
    : 'abcdef'[Number(id[0]) % 6] + id.slice(1)
}

const newFilmListId = (): string => filmListIdOf(randomBytes(5).toString('hex'))

const invalid = (message: string) => engineError('invalid_data', message)

const text = (value: YamlValue | undefined): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null

const dateText = (value: YamlValue | undefined): string | null =>
  value !== undefined && isPyDate(value) ? pyStrValue(value) : text(value)

/** An entry of `items`, or null when it is not one. */
const item = (value: YamlValue): FilmListItem | null => {
  if (!isMapping(value)) return null
  const film = text(value.get('film'))
  const note = value.get('note') ?? null
  if (film === null || (note !== null && typeof note !== 'string')) return null
  return { film, note }
}

/** The Lista of a document's text; `file` names it in the errors. */
const decodeFilmList = (
  owner: string,
  id: string,
  file: string,
  content: string,
): Effect.Effect<FilmList, EngineError> =>
  Effect.gen(function* () {
    const { frontmatter } = yield* parseMarkdown(file, content)
    if (!isMapping(frontmatter))
      return yield* invalid(`${file}: a Lista precisa de um frontmatter`)
    const title = text(frontmatter.get('title'))
    const ranked = frontmatter.get('ranked')
    const visibility = frontmatter.get('visibility')
    const createdOn = dateText(frontmatter.get('created_on'))
    const editedOn = dateText(frontmatter.get('edited_on'))
    if (
      title === null ||
      typeof ranked !== 'boolean' ||
      (visibility !== 'public' && visibility !== 'private') ||
      createdOn === null ||
      editedOn === null
    )
      return yield* invalid(
        `${file}: a Lista precisa de title, ranked, visibility (public ou private), created_on e edited_on`,
      )
    const items = frontmatter.get('items') ?? []
    const entries = isSequence(items) ? items.map(item) : [null]
    if (entries.some((e) => e === null))
      return yield* invalid(
        `${file}: items precisa ser uma lista de {film, note}`,
      )
    return {
      id,
      owner,
      title,
      description: text(frontmatter.get('description')),
      ranked,
      visibility,
      createdOn,
      editedOn,
      clonedFrom: text(frontmatter.get('cloned_from')),
      items: entries.filter((e): e is FilmListItem => e !== null),
      rest: new Map([...frontmatter].filter(([key]) => !KNOWN.has(key))),
    }
  })

/** The path of every Lista document: `lists/<owner>/<id>.md`. */
const listPaths = Effect.gen(function* () {
  const store = yield* DataStore
  return (yield* store.list(LISTS_FOLDER))
    .map((path) => path.split('/'))
    .filter(
      (parts) =>
        parts.length === 3 && parts[2]!.endsWith('.md') && parts[1] !== '',
    )
    .map(([, owner, file]) => ({
      owner: owner!,
      id: file!.slice(0, -'.md'.length),
    }))
    .filter((found) => ID.test(found.id))
})

const readAt = (owner: string, id: string) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const path = filmListFile(owner, id)
    const content = yield* store.read(path)
    if (content === null) return null
    return yield* decodeFilmList(
      owner,
      id,
      yield* store.locate(path),
      content.replace(/\r\n?/g, '\n'),
    )
  })

/** The Lista of an id, or null when there is none. */
export const readFilmList = (
  id: string,
): Effect.Effect<FilmList | null, EngineError, DataStore> =>
  Effect.gen(function* () {
    if (!ID.test(id)) return null
    const found = (yield* listPaths).find((p) => p.id === id)
    return found === undefined ? null : yield* readAt(found.owner, id)
  })

/** Every Lista, or only the owner's. */
export const readFilmLists = (
  owner?: string,
): Effect.Effect<readonly FilmList[], EngineError, DataStore> =>
  Effect.gen(function* () {
    const paths = (yield* listPaths).filter(
      (p) => owner === undefined || p.owner === owner,
    )
    const found = yield* Effect.forEach(paths, (p) => readAt(p.owner, p.id))
    return found.filter((l): l is FilmList => l !== null)
  })

/** Writes the Lista's document. */
const writeFilmList = (
  list: FilmList,
): Effect.Effect<void, EngineError, DataStore> =>
  Effect.flatMap(DataStore, (store) =>
    store.write(
      filmListFile(list.owner, list.id),
      formatMarkdown(
        new Map<string, YamlValue>([
          ['title', list.title],
          ...(list.description === null
            ? []
            : [['description', list.description] as const]),
          ['ranked', list.ranked],
          ['visibility', list.visibility],
          ['created_on', pyDate(list.createdOn)],
          ['edited_on', pyDate(list.editedOn)],
          ...(list.clonedFrom === null
            ? []
            : [['cloned_from', list.clonedFrom] as const]),
          [
            'items',
            list.items.map(
              (i) =>
                new Map<string, YamlValue>([
                  ['film', i.film],
                  ...(i.note === null ? [] : [['note', i.note] as const]),
                ]),
            ),
          ],
          ...list.rest,
        ]),
      ),
    ),
  )

/** Deletes the Lista's document. */
const removeFilmList = (
  list: FilmList,
): Effect.Effect<void, EngineError, DataStore> =>
  Effect.flatMap(DataStore, (store) =>
    store.remove(filmListFile(list.owner, list.id)),
  )

// The Listas in the derived database (`film_lists`, `film_list_items`, #595) for the Feed (#598): a rebuild loads
// them all (the step `70_film_lists`), the start-up reload too, and each write of a Lista syncs that one in the
// same transaction.

const clear = (db: Connection, id: string) =>
  Effect.all([
    db.run('DELETE FROM film_lists WHERE id = ?', id),
    db.run('DELETE FROM film_list_items WHERE list = ?', id),
  ])

const insert = (db: Connection, list: FilmList) =>
  Effect.gen(function* () {
    yield* db.run(
      `INSERT INTO film_lists (id, owner, title, description, ranked,
         visibility, created_on, edited_on, cloned_from)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      list.id,
      list.owner,
      list.title,
      list.description,
      list.ranked ? 1 : 0,
      list.visibility,
      list.createdOn,
      list.editedOn,
      list.clonedFrom,
    )
    yield* db.runMany(
      'INSERT INTO film_list_items (list, position, film, note) VALUES (?, ?, ?, ?)',
      shownItems(db.releases(), list.items).map((i, n) => [
        list.id,
        n + 1,
        i.film,
        i.note,
      ]),
    )
  })

/** The Lista's rows as its document says; `null` takes them out. */
const syncFilmList = (
  db: Connection,
  id: string,
  list: FilmList | null,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    yield* clear(db, id)
    if (list !== null) yield* insert(db, list)
  })

/** Every Lista into `db`, over what was there. */
export const loadFilmLists = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const lists = yield* readFilmLists()
    yield* db.exec('DELETE FROM film_lists; DELETE FROM film_list_items')
    yield* Effect.forEach(lists, (list) => insert(db, list), { discard: true })
  })

/** The reload's step: every Lista, in its own write. */
export const reloadFilmLists: Effect.Effect<
  void,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> = Effect.flatMap(Sqlite, (sqlite) => sqlite.write(loadFilmLists))

// The Lista operations at the `makeEngine` edge (#595, map #459): create, edit, delete and clone, by the request's
// own Pessoa (the `self` of her Conta; the Dono without a login), and the two reads, through the visibility rule. A
// Lista someone may not see, or edit, is `not_found`, as one that does not exist. Listas are not Evidence: nothing
// here writes a Fato, and the recommendation never reads them. Distinct from the Watchlist (#564) and the Lista da
// Casa (#502).
//
// Each write is one `DataStore` transaction, signed by her, that reads the Lista again inside the lock and syncs
// its rows (`list-tables.ts`).

/** A film on a Lista, as the edges show it. */
export interface FilmListItemJson extends TitleKindMark, SecondTitle {
  readonly film: string
  /** The Catálogo's title, or the id when the film left it. */
  readonly title: string
  readonly year: number | null
  readonly note: string | null
}

/** A Lista, as the edges show it. */
export interface FilmListJson {
  readonly id: string
  readonly owner: string
  readonly title: string
  readonly description: string | null
  readonly ranked: boolean
  readonly visibility: 'public' | 'private'
  readonly createdOn: string
  readonly editedOn: string
  readonly clonedFrom: string | null
  readonly items: readonly FilmListItemJson[]
  /** Only when an admin hid it (#603): the notice its author and the
   * admins see. */
  readonly hidden?: HiddenNotice
}

/** A film as the edges give it: the IMDb id and an optional note. */
export interface FilmListItemInput {
  readonly film: string
  readonly note?: string | null
}

export interface ListCreateInput {
  /** Server-issued, scoped to the authenticated reader and one queued creation. */
  readonly operationKey?: string
  readonly title: string
  readonly description?: string | null
  /** Default: not ranked. */
  readonly ranked?: boolean
  /** Default: public. */
  readonly visibility?: 'public' | 'private'
  readonly items?: readonly FilmListItemInput[]
}

export interface ListEditInput {
  readonly id: string
  readonly title?: string
  /** `null` takes it out. */
  readonly description?: string | null
  readonly ranked?: boolean
  readonly visibility?: 'public' | 'private'
  /** The whole Lista in its new order: reorder, add, take out and notes
   * are all this. A film twice keeps its first place. */
  readonly items?: readonly FilmListItemInput[]
}

type WriteError = EngineError | SqliteError | GitError

/** The longest title a Lista takes. */
const TITLE_MAX = 100

const notFound = (id: string) =>
  engineError('not_found', `nenhuma Lista '${id}'`)

/** The request's own Pessoa: her Conta's `self`, or the Dono without one. */
const author = Effect.gen(function* () {
  const access = yield* AccountAccess
  return yield* resolvePerson(access === null ? 'dono' : access.self)
})

const titleOf = (raw: string) => {
  const title = pyStrip(raw).replace(/\s+/g, ' ')
  if (title === '')
    return Effect.fail(
      engineError(
        'invalid_usage',
        'a Lista precisa de um título',
        'name_required',
      ),
    )
  if (title.length > TITLE_MAX)
    return Effect.fail(
      engineError(
        'invalid_usage',
        `o título da Lista vai até ${TITLE_MAX} letras`,
        'name_too_long',
      ),
    )
  return Effect.succeed(title)
}

/** Blank text is none. */
const optional = (raw: string | null | undefined): string | null => {
  const value = raw === null || raw === undefined ? '' : pyStrip(raw)
  return value === '' ? null : value
}

/** The films, once each, in the Catálogo and up to `[film_lists]
 * max_films`. */
const itemsOf = (raw: readonly FilmListItemInput[]) =>
  Effect.gen(function* () {
    const { shown } = yield* otherReleases
    const byWork = new Map<string, FilmListItem>()
    for (const i of raw) {
      const film = pyStrip(i.film)
      const before = byWork.get(shown(film))
      if (before === undefined)
        byWork.set(shown(film), { film, note: optional(i.note) })
      // The other id of a work already there (#3377) brings only its note.
      else if (before.film !== film && optional(i.note) !== null)
        byWork.set(shown(film), { ...before, note: optional(i.note) })
    }
    const items = [...byWork.values()]
    const max = (yield* Environment).weights.film_lists.max_films
    if (items.length > max)
      return yield* engineError(
        'invalid_usage',
        `uma Lista vai até ${max} filmes; esta tem ${items.length}`,
        'too_many_films',
      )
    const known = new Set(
      (yield* catalog(items.map((i) => i.film))).map((row) =>
        rowText(row, 'id'),
      ),
    )
    const unknown = items.find((i) => !known.has(i.film))
    if (unknown !== undefined)
      return yield* engineError(
        'unknown_film',
        `nenhum filme '${unknown.film}' no Catálogo`,
      )
    return items
  })

/** The Catálogo rows of the films. */
const catalog = (films: readonly string[]) =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) =>
      db.all(
        `SELECT f.id, ${titlesSql('f')}, f.ano, ${titleKindSql('f')}
           FROM filmes f WHERE f.id IN (SELECT value FROM json_each(?))`,
        JSON.stringify(films),
      ),
    ),
  )

/** The item the Visibilidade asks about. */
const itemOf = (list: FilmList): SocialItem => ({
  owner: list.owner,
  visibility: list.visibility,
  hidden: false,
  target: `list:${list.id}`,
})

/** The items as everyone sees them: a work the IMDb lists twice is once, as its entry shown (#3377), where its first item
 * is. The document keeps the id each item was added with. */
export const shownItems = (
  releases: OtherReleases,
  items: readonly FilmListItem[],
) => {
  const shown = new Map<string, FilmListItem>()
  for (const item of items) {
    const film = releases.shown(item.film)
    if (!shown.has(film)) shown.set(film, { ...item, film })
  }
  return [...shown.values()]
}

/** What the document keeps of the items an edit gives, which name the entries shown: a work already in the Lista stays under
 * its ids, and its first item takes the note the edit says. */
const keptItems = (
  releases: OtherReleases,
  before: readonly FilmListItem[],
  given: readonly FilmListItem[],
) => {
  const old = new Map(before.map((item) => [item.film, item.note]))
  const notes = new Map(given.map((i) => [releases.shown(i.film), i.note]))
  return keptIds(
    releases,
    before.map((item) => item.film),
    given.map((item) => item.film),
  ).map((film): FilmListItem => {
    const work = releases.shown(film)
    const note = notes.get(work) ?? null
    if (!notes.delete(work)) return { film, note: old.get(film) ?? null }
    return { film, note }
  })
}

/** The Lista as the edges show it; read through `rule`, with its Oculto
 * notice. */
const toJson = (list: FilmList, rule?: Visibility) =>
  Effect.gen(function* () {
    const items = shownItems(yield* otherReleases, list.items)
    const rows = yield* catalog(items.map((i) => i.film))
    const films = new Map(rows.map((row) => [rowText(row, 'id'), row]))
    return {
      id: list.id,
      owner: list.owner,
      title: list.title,
      description: list.description,
      ranked: list.ranked,
      visibility: list.visibility,
      createdOn: list.createdOn,
      editedOn: list.editedOn,
      clonedFrom: list.clonedFrom,
      items: items.map((i) => {
        const row = films.get(i.film)
        const year = row?.['ano']
        return {
          film: i.film,
          title: row === undefined ? i.film : rowText(row, 'titulo'),
          ...(row && secondOf(row)),
          year: typeof year === 'number' ? year : null,
          ...titleKindOf(row),
          note: i.note,
        }
      }),
      ...(rule !== undefined && hiddenNotice(rule, `list:${list.id}`)),
    } satisfies FilmListJson
  })

/** One commit, by her, that writes `list` (or deletes the one `id` names
 * when `null`) and syncs its rows. */
const commit = <A extends FilmList | null>(
  by: Person,
  message: string,
  id: string,
  write: Effect.Effect<A, EngineError, DataStore>,
): Effect.Effect<A, WriteError, DataStore> =>
  Effect.flatMap(DataStore, (store) =>
    store.transactionFiles(
      { author: authorOf(by), message: `lista ${message}` },
      (db) =>
        Effect.gen(function* () {
          const list = yield* write
          if (db !== null) yield* syncFilmList(db, id, list)
          return list
        }),
    ),
  )

/** Her Lista; anyone else's is not found. */
const own = (id: string, by: Person) =>
  readFilmList(id).pipe(
    Effect.filterOrFail(
      (list): list is FilmList => list !== null && list.owner === by.slug,
      () => notFound(id),
    ),
  )

/** The Lista, if `rule` lets its viewer see it. */
const seen = (id: string, rule: Visibility) =>
  readFilmList(id).pipe(
    Effect.filterOrFail(
      (list): list is FilmList => list !== null && rule.canSee(itemOf(list)),
      () => notFound(id),
    ),
  )

/** The Lista the viewer may open from the Galeria, regardless of whose
 * seen marks the query uses. */
export const visibleFilmList = (id: string) =>
  Effect.gen(function* () {
    const viewer = (yield* AccountAccess)?.self ?? null
    return yield* seen(id, yield* visibilityFor(viewer))
  })

// The short ID locates the document. Only the full key and owner identify
// a replay. Keep the key in the same transaction as the Lista, across edits.
const createOnce = (list: FilmList, key: string) =>
  Effect.gen(function* () {
    const current = yield* readFilmList(list.id)
    if (current) {
      if (
        current.owner !== list.owner ||
        current.rest.get('creation_key') !== key
      )
        return yield* invalid('Identificador de Lista já utilizado.')
      return current
    }
    yield* writeFilmList(list)
    return list
  })

/** A new Lista of hers, public unless she says otherwise. */
export const listCreate = (
  input: ListCreateInput,
): Effect.Effect<
  FilmListJson,
  WriteError,
  DataStore | Sqlite | Environment | Run
> =>
  Effect.gen(function* () {
    const by = yield* author
    const today = (yield* Run).today
    const key = input.operationKey
    if (key !== undefined && !/^[a-f0-9]{64}$/.test(key))
      return yield* invalid('Identificador de criação inválido.')
    const list: FilmList = {
      id: key ? filmListIdOf(key) : newFilmListId(),
      owner: by.slug,
      title: yield* titleOf(input.title),
      description: optional(input.description),
      ranked: input.ranked ?? false,
      visibility: input.visibility ?? 'public',
      createdOn: today,
      editedOn: today,
      clonedFrom: null,
      items: yield* itemsOf(input.items ?? []),
      rest: new Map(key ? [['creation_key', key]] : []),
    }
    const created = yield* commit(
      by,
      `criar ${list.title}`,
      list.id,
      key ? createOnce(list, key) : Effect.as(writeFilmList(list), list),
    )
    return yield* toJson(created)
  })

/** Changes what she gives of her Lista; the rest stays. */
export const listEdit = (
  input: ListEditInput,
): Effect.Effect<
  FilmListJson,
  WriteError,
  DataStore | Sqlite | Environment | Run
> =>
  Effect.gen(function* () {
    const by = yield* author
    const today = (yield* Run).today
    const title =
      input.title === undefined ? undefined : yield* titleOf(input.title)
    const items =
      input.items === undefined ? undefined : yield* itemsOf(input.items)
    const releases = yield* otherReleases
    const edited = yield* commit(
      by,
      `editar ${input.id}`,
      input.id,
      Effect.gen(function* () {
        const list = yield* own(input.id, by)
        const next: FilmList = {
          ...list,
          title: title ?? list.title,
          description:
            input.description === undefined
              ? list.description
              : optional(input.description),
          ranked: input.ranked ?? list.ranked,
          visibility: input.visibility ?? list.visibility,
          items:
            items === undefined
              ? list.items
              : keptItems(releases, list.items, items),
          editedOn: today,
        }
        yield* writeFilmList(next)
        return next
      }),
    )
    return yield* toJson(edited)
  })

/** Deletes her Lista. A copy of it keeps its `cloned_from`. */
export const listDelete = (input: {
  readonly id: string
}): Effect.Effect<{ readonly id: string }, WriteError, DataStore> =>
  Effect.gen(function* () {
    const by = yield* author
    yield* commit(
      by,
      `excluir ${input.id}`,
      input.id,
      Effect.gen(function* () {
        yield* removeFilmList(yield* own(input.id, by))
        return null
      }),
    )
    return { id: input.id }
  })

/** A private copy, for her, of a Lista she can see (her own too): the
 * same title, description, order and notes, with `cloned_from`. */
export const listClone = (input: {
  readonly id: string
}): Effect.Effect<
  FilmListJson,
  WriteError,
  DataStore | Sqlite | Environment | Run
> =>
  Effect.gen(function* () {
    const by = yield* author
    const today = (yield* Run).today
    const rule = yield* visibilityFor(by.slug)
    const source = yield* seen(input.id, rule)
    const copy: FilmList = {
      ...source,
      id: newFilmListId(),
      owner: by.slug,
      visibility: 'private',
      createdOn: today,
      editedOn: today,
      clonedFrom: source.id,
      rest: new Map(),
    }
    yield* commit(
      by,
      `copiar ${source.id}`,
      copy.id,
      Effect.as(writeFilmList(copy), copy),
    )
    return yield* toJson(copy)
  })

export interface ListGetInput {
  readonly id: string
  /** Quem olha: the logged-in Pessoa, `null` for nobody. */
  readonly viewer: Viewer
}

/** The Lista, to a viewer who may see it. */
export const listGet = (
  input: ListGetInput,
): Effect.Effect<
  FilmListJson,
  EngineError | SqliteError,
  DataStore | Sqlite | Environment
> =>
  Effect.gen(function* () {
    const rule = yield* visibilityFor(input.viewer)
    return yield* toJson(yield* seen(input.id, rule), rule)
  })

export interface ListsOfInput {
  /** Her slug. */
  readonly handle: string
  readonly viewer: Viewer
  /** As one of her followers (#1683); herself when absent. */
  readonly as?: ViewAs
}

/** Her Listas the viewer may see: all of them to her, the public ones to
 * others. */
const visibleLists = (owner: string, rule: Visibility) =>
  Effect.map(readFilmLists(owner), (lists) =>
    lists.filter((l) => rule.canSee(itemOf(l))),
  )

/** How many of her Listas the viewer may see, for the Perfil. */
export const visibleListCount = (
  owner: string,
  rule: Visibility,
): Effect.Effect<number, EngineError, DataStore> =>
  Effect.map(visibleLists(owner, rule), (lists) => lists.length)

/** Her Listas the viewer may see, the last edited first. Someone whose
 * Perfil the viewer cannot see is not found. */
export const listsOf = (
  input: ListsOfInput,
): Effect.Effect<
  { readonly lists: readonly FilmListJson[] },
  EngineError | SqliteError,
  DataStore | Sqlite | Environment
> =>
  Effect.gen(function* () {
    const rule = yield* visibilityFor(input.viewer, input.as)
    const person = yield* readPersonBySlug(input.handle).pipe(
      Effect.orElseSucceed(() => null),
    )
    if (
      person === null ||
      !rule.canSee({ owner: person.slug, visibility: 'public', hidden: false })
    )
      return yield* engineError(
        'not_found',
        `nenhum Perfil se chama '${input.handle}'`,
      )
    const lists = (yield* visibleLists(person.slug, rule)).toSorted(
      (a, b) =>
        b.editedOn.localeCompare(a.editedOn) ||
        casefold(a.title).localeCompare(casefold(b.title)) ||
        a.id.localeCompare(b.id),
    )
    return {
      lists: yield* Effect.forEach(lists, (list) => toJson(list, rule)),
    }
  })

// "Em N Listas" (#1174, map #1173): on a film's page, the public Listas that hold the film and that the viewer may
// see, the ones of the Pessoas she follows first, then the last edited and, on the same day, by title. It reads the
// derived tables (`film_lists`, `film_list_items`, `follows`) and asks the visibility rule about each Lista, like
// the Feed (#598): a closed Perfil, a Bloqueio and an Oculto keep it out, and a private Lista never shows here,
// hers neither. Not Evidência: nothing of the Recomendação reads it.

/** How many Listas a page has. */
export const LISTS_WITH_FILM_PAGE_SIZE = 50

export interface ListsWithFilmInput {
  /** The film's Catalog id (tt...). */
  readonly film: string
  /** Quem olha; `null` follows no one. */
  readonly viewer: Viewer
  /** 1 and up; 1 when left out. */
  readonly page?: number
  /** How many a page has; `LISTS_WITH_FILM_PAGE_SIZE` when left out. */
  readonly pageSize?: number
}

export interface ListWithFilm {
  readonly id: string
  readonly title: string
  readonly owner: FeedPerson
  /** How many films the Lista has. */
  readonly films: number
  readonly ranked: boolean
  /** The viewer follows its owner. */
  readonly followed: boolean
}

/** Listas com o filme [lists with film]. */
export interface ListsWithFilm extends TitleKindMark, SecondTitle {
  readonly film: string
  /** The film's title as the screens show it; null out of the Catálogo. */
  readonly title: string | null
  readonly page: number
  /** How many the viewer may see, over every page. */
  readonly total: number
  /** Whether a later page has more. */
  readonly more: boolean
  readonly lists: readonly ListWithFilm[]
}

type Row = Omit<ListWithFilm, 'owner'> & { readonly owner: string }

/** The public Listas with the film that the rule lets through, the
 * followed owners' first, then the last edited, then by title (the id is
 * random, so it only breaks a tie of both). */
const listsWithFilmVisibleLists = (
  db: Connection,
  rule: Visibility,
  viewer: Viewer,
  film: string,
) =>
  Effect.map(
    db.all(
      `SELECT l.id, l.owner, l.title, l.ranked,
              (SELECT COUNT(*) FROM film_list_items n WHERE n.list = l.id)
                AS films,
              EXISTS (SELECT 1 FROM follows f
                       WHERE f.follower = ? AND f.followed = l.owner)
                AS followed
         FROM film_lists l
        WHERE l.visibility = 'public'
          AND l.id IN (SELECT list FROM film_list_items WHERE film = shown_title(?))
        ORDER BY followed DESC, l.edited_on DESC, l.title COLLATE NOCASE, l.id`,
      viewer,
      film,
    ),
    (rows) =>
      rows
        .map((row): Row => ({
          id: String(row['id']),
          title: String(row['title']),
          owner: String(row['owner']),
          films: Number(row['films']),
          ranked: row['ranked'] === 1,
          followed: row['followed'] === 1,
        }))
        .filter((list) =>
          rule.canSee({
            owner: list.owner,
            visibility: 'public',
            hidden: false,
            target: `list:${list.id}`,
          }),
        ),
  )

/** The films of every Lista of `people`, a JSON list of slugs, by Lista and in its order: what the Feed shows. */
export const filmsOfLists = (db: Connection, people: string) =>
  Effect.map(
    db.all(
      `SELECT i.list, i.film, ${titlesSql('f', 'title')}, f.ano AS year
         FROM film_list_items i
         JOIN film_lists l ON l.id = i.list
         LEFT JOIN filmes f ON f.id = i.film
        WHERE l.owner IN (SELECT value FROM json_each(?))
        ORDER BY i.list, i.position`,
      people,
    ),
    (rows) => Map.groupBy(rows, (row) => String(row['list'])),
  )

/** The film's title and kind; none out of the Catálogo. */
const filmOf = (db: Connection, film: string) =>
  db.get(
    `SELECT ${titlesSql('filmes')}, ${titleKindSql('filmes')} FROM filmes WHERE id = ?`,
    film,
  )

/** The public Listas with `film` that `viewer` may see, a page at a time. */
export const listsWithFilm = (
  input: ListsWithFilmInput,
): Effect.Effect<
  ListsWithFilm,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite
> =>
  Effect.gen(function* () {
    const { film, viewer } = input
    const page = input.page ?? 1
    const size = input.pageSize ?? LISTS_WITH_FILM_PAGE_SIZE
    if (!Number.isInteger(page) || page < 1)
      return yield* engineError('invalid_usage', `página inválida: ${page}`)
    if (!Number.isInteger(size) || size < 1)
      return yield* engineError('invalid_usage', `página de ${size} Listas`)
    const rule = yield* visibilityFor(viewer)
    const sqlite = yield* Sqlite
    const { all, row } = yield* sqlite.read((db) =>
      Effect.all({
        all: listsWithFilmVisibleLists(db, rule, viewer, film),
        row: filmOf(db, film),
      }),
    )
    const start = (page - 1) * size
    const lists = yield* Effect.forEach(
      all.slice(start, start + size),
      (list) =>
        Effect.map(readPersonBySlug(list.owner), (person) => ({
          ...list,
          owner: { handle: list.owner, name: person.name },
        })),
    )
    return {
      film,
      title: row === undefined ? null : String(row['titulo']),
      ...(row && secondOf(row)),
      ...titleKindOf(row),
      page,
      total: all.length,
      more: start + size < all.length,
      lists,
    }
  })
