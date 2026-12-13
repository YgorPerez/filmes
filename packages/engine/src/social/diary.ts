// The Diário (#592, map #459, ADR 0012): the logged-in Pessoa writes an
// entry each time she watches a film, and anyone reads the ones the
// Visibilidade lets them. Every write is hers (the Conta's `self`, or the
// logged-in Pessoa of a request without a Conta), one commit with the sync
// of the entry's rows (`diary-database.ts`): the entry is a Já visto of
// hers, and its Nota a Nota like the rating screen's, from the next
// Recomendação on. The Resenha is never Evidence.

import { Effect } from 'effect'
import { pyIsoDate } from '../compat/parse.ts'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import type { PersonServices, WrittenBy } from '../people/actions.ts'
import { targetLabel } from '../people/facts.ts'
import { AccountAccess } from '../runtime/AccountAccess.ts'
import type { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Owner } from '../runtime/Owner.ts'
import { Run } from '../runtime/Run.ts'
import type { GitError } from '../data/git.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { diaryFactId, syncDiaryEntry } from './diary-database.ts'
import {
  findDiaryEntry,
  nextDiaryId,
  readDiaryEntries,
  removeDiaryEntry,
  writeDiaryEntry,
  type DiaryEntry,
} from './diary-file.ts'
import {
  hiddenNotice,
  visibilityFor,
  type HiddenNotice,
  type SocialItem,
  type Viewer,
  type ViewAs,
  type Visibility,
} from './visibility.ts'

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

const invalid = (message: string) => engineError('invalid_usage', message)

const noEntry = (id: string) =>
  engineError('not_found', `nenhuma entrada do Diário é '${id}'`)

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
  if (self === null)
    return yield* invalid('o Diário é de quem está logado, e ninguém está')
  return self
})

/** The fields checked, over what the entry had. */
const checked = (
  fields: DiaryFields,
  before: Omit<DiaryEntry, 'id' | 'author' | 'film' | 'title' | 'created'>,
) =>
  Effect.gen(function* () {
    const today = (yield* Run).today
    const watched =
      typeof fields.watched === 'string'
        ? pyIsoDate(fields.watched)
        : fields.watched === undefined
          ? before.watched
          : null
    if (watched === null && typeof fields.watched === 'string')
      return yield* invalid(`data inválida: '${fields.watched}' (AAAA-MM-DD)`)
    if (watched !== null && watched > today)
      return yield* invalid(`'${watched}' ainda não chegou`)
    const rating = fields.rating === undefined ? before.rating : fields.rating
    if (
      rating !== null &&
      !(Number.isInteger(rating) && rating >= 1 && rating <= 10)
    )
      return yield* invalid(`a nota vai de 1 a 10, inteira: ${rating}`)
    const text =
      fields.writeup === undefined ? before.writeup : fields.writeup?.trim()
    if (text !== null && text !== undefined && text.length > WRITEUP_MAX)
      return yield* invalid(`a Resenha passa de ${WRITEUP_MAX} letras`)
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
  use: (
    db: Connection,
  ) => Effect.Effect<Saved, EngineError | SqliteError, PersonServices>,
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
export const diaryAdd = (
  input: DiaryAddInput,
): Effect.Effect<DiaryEntryJson, DiaryWriteError, PersonServices> =>
  Effect.gen(function* () {
    const author = yield* writer
    if (!input.film.startsWith('tt'))
      return yield* invalid(`não é um ID de filme (tt...): ${input.film}`)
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
export const diaryEdit = (
  input: DiaryEditInput,
): Effect.Effect<DiaryEntryJson, DiaryWriteError, PersonServices> =>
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
export const diaryRemove = (
  input: DiaryRemoveInput,
): Effect.Effect<DiaryRemoveResult, DiaryWriteError, PersonServices> =>
  Effect.map(
    save(input, `diário: apagar ${input.id}`, () =>
      Effect.map(hers(input.id), (entry) => ({ entry, removed: true })),
    ),
    (entry) => ({ id: entry.id, removed: true }),
  )

/** Newest watched first, the ones she does not remember last; then the
 * newest written (the id is the day and a number). */
const newestFirst = (a: DiaryEntry, b: DiaryEntry): number => {
  const key = (e: DiaryEntry) =>
    `${e.watched ?? ''} ${e.id.replace(/\d+$/, (n) => n.padStart(9, '0'))}`
  return key(a) < key(b) ? 1 : -1
}

/** The entries of `handle` that `viewer` may see. Her Diário is not found
 * where her Perfil is not. */
export const diaryList = (
  input: DiaryListInput,
): Effect.Effect<DiaryList, EngineError, DataStore | Environment> =>
  Effect.gen(function* () {
    const page = input.page ?? 1
    const size = input.pageSize ?? DIARY_PAGE_SIZE
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      !Number.isInteger(size) ||
      size < 1
    )
      return yield* invalid('a página e o tamanho dela começam em 1')
    const rule = yield* visibilityFor(input.viewer, input.as)
    if (
      !rule.canSee({ owner: input.handle, visibility: 'public', hidden: false })
    )
      return yield* engineError(
        'not_found',
        `nenhum Perfil se chama '${input.handle}'`,
      )
    const seen = (yield* readDiaryEntries(input.handle))
      .filter((entry) => rule.canSee(itemOf(entry)))
      .sort(newestFirst)
    return {
      handle: input.handle,
      page,
      total: seen.length,
      entries: seen
        .slice((page - 1) * size, page * size)
        .map((entry) => json(entry, rule)),
    }
  })

/** One entry, when `viewer` may see it. */
export const diaryEntry = (
  input: DiaryEntryInput,
): Effect.Effect<DiaryEntryJson, EngineError, DataStore | Environment> =>
  Effect.gen(function* () {
    const entry = yield* findDiaryEntry(input.id)
    const rule = yield* visibilityFor(input.viewer)
    if (entry === null || !rule.canSee(itemOf(entry)))
      return yield* noEntry(input.id)
    return json(entry, rule)
  })

/** How many of her entries `viewer` may see, for the Perfil. */
export const visibleDiaryCount = (
  author: string,
  canSee: (item: SocialItem) => boolean,
): Effect.Effect<number, EngineError, DataStore> =>
  Effect.map(
    readDiaryEntries(author),
    (entries) => entries.filter((entry) => canSee(itemOf(entry))).length,
  )
