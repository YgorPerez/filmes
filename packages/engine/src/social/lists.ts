// The Lista operations at the `makeEngine` edge (#595, map #459): create,
// edit, delete and clone, by the request's own Pessoa (the `self` of her
// Conta; the Dono without a login), and the two reads, through the
// visibility rule. A Lista someone may not see, or edit, is `not_found`, as
// one that does not exist. Listas are not Evidence: nothing here writes a
// Fato, and the recommendation never reads them. Distinct from the
// Watchlist (#564) and the Lista da Casa (#502).
//
// Each write is one `DataStore` transaction, signed by her, that reads the
// Lista again inside the lock and syncs its rows (`list-tables.ts`).

import { Effect } from 'effect'
import { casefold, pyStrip } from '../compat/text.ts'
import { authorOf, DataStore } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import { readPersonBySlug, resolvePerson } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import { AccountAccess } from '../runtime/AccountAccess.ts'
import { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { text } from '../sqlite/row.ts'
import {
  newFilmListId,
  readFilmList,
  readFilmLists,
  removeFilmList,
  writeFilmList,
  type FilmList,
  type FilmListItem,
} from './FilmList.ts'
import { syncFilmList } from './list-tables.ts'
import {
  hiddenNotice,
  visibilityFor,
  type HiddenNotice,
  type SocialItem,
  type Viewer,
  type ViewAs,
  type Visibility,
} from './visibility.ts'
import { displayTitleSql } from '../catalog/title.ts'

/** A film on a Lista, as the edges show it. */
export interface FilmListItemJson {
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
    const seen = new Set<string>()
    const items: FilmListItem[] = []
    for (const i of raw) {
      const film = pyStrip(i.film)
      if (seen.has(film)) continue
      seen.add(film)
      items.push({ film, note: optional(i.note) })
    }
    const max = (yield* Environment).weights.film_lists.max_films
    if (items.length > max)
      return yield* engineError(
        'invalid_usage',
        `uma Lista vai até ${max} filmes; esta tem ${items.length}`,
        'too_many_films',
      )
    const known = new Set(
      (yield* catalog(items.map((i) => i.film))).map((row) => text(row, 'id')),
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
        `SELECT id, ${displayTitleSql('filmes')} AS titulo, ano FROM filmes
          WHERE id IN (SELECT value FROM json_each(?))`,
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

/** The Lista as the edges show it; read through `rule`, with its Oculto
 * notice. */
const toJson = (list: FilmList, rule?: Visibility) =>
  Effect.gen(function* () {
    const rows = yield* catalog(list.items.map((i) => i.film))
    const films = new Map(rows.map((row) => [text(row, 'id'), row]))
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
      items: list.items.map((i) => {
        const row = films.get(i.film)
        const year = row?.['ano']
        return {
          film: i.film,
          title: row === undefined ? i.film : text(row, 'titulo'),
          year: typeof year === 'number' ? year : null,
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
    const list: FilmList = {
      id: newFilmListId(),
      owner: by.slug,
      title: yield* titleOf(input.title),
      description: optional(input.description),
      ranked: input.ranked ?? false,
      visibility: input.visibility ?? 'public',
      createdOn: today,
      editedOn: today,
      clonedFrom: null,
      items: yield* itemsOf(input.items ?? []),
      rest: new Map(),
    }
    yield* commit(
      by,
      `criar ${list.title}`,
      list.id,
      Effect.as(writeFilmList(list), list),
    )
    return yield* toJson(list)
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
          items: items ?? list.items,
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
