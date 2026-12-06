// A Lista (`FilmList`, #595, map #459): a Pessoa's own collection of films,
// ranked or not, with a note per film, public or only hers. Its document is
// `lists/<owner>/<id>.md` in filmes-dados, only frontmatter, read and
// written through `DataStore`:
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
// `description`, `cloned_from` and an item's `note` are written only when
// there is one. The id is ten hex digits, unique across every owner, so a
// Lista is found by its id alone. The keys this version does not know are
// kept as they are and written back after these.

import { randomBytes } from 'node:crypto'
import { Effect } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import { formatMarkdown, parseMarkdown } from '../data/markdown.ts'
import {
  isMapping,
  isPyDate,
  isSequence,
  pyDate,
  pyStrValue,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'

const LISTS_FOLDER = 'lists'

const ID = /^[0-9a-f]{10}$/

/** A film on a Lista, with her note. */
export interface FilmListItem {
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

/** A new id, ten hex digits. */
export const newFilmListId = (): string => randomBytes(5).toString('hex')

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
export const writeFilmList = (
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
export const removeFilmList = (
  list: FilmList,
): Effect.Effect<void, EngineError, DataStore> =>
  Effect.flatMap(DataStore, (store) =>
    store.remove(filmListFile(list.owner, list.id)),
  )
