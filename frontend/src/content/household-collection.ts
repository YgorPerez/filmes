import type { HouseholdCollectionInput } from '#/content/household-inputs'
// A Casa's Coleção (#656): the films it has on disc or as a file, which Só o
// que temos lets through. The Casa page's Coleção forms post to
// `POST /casas/<slug>/colecao` with `acao` (`por`: `filme`, a tconst the
// Catálogo search fills, and `formato`, `disco` or `arquivo`; `tirar`:
// `filme`), and go back to the Casa page with `?colecao=posto|tirado` or
// `?colecao-erro=` with why not, at `#colecao`. Shared by the page and the
// server, so nothing here imports the engine.

import { oneOf, within } from './form-fields'
import { householdPath } from './household-form'

/** Where the Coleção forms post. */
export const householdCollectionPath = (slug: string) =>
  `${householdPath(slug)}/colecao`

/** How a Casa has a film, as the form says it, and the engine's word. */
const COLLECTION_FORMATS = {
  disco: 'disc',
  arquivo: 'file',
} as const
type CollectionFormField = keyof typeof COLLECTION_FORMATS

/** What a Coleção form asks, with the engine's names. */
export type CollectionAction =
  | { kind: 'add'; film: string; format: 'disc' | 'file' }
  | { kind: 'remove'; film: string }

const NOTICES = ['posto', 'tirado'] as const
export type CollectionNotice = (typeof NOTICES)[number]

const REFUSALS = [
  // No film picked, or not a tconst.
  'filme',
  // A film the Catálogo does not have.
  'catalogo',
  // Neither disco nor arquivo.
  'formato',
  // The engine cannot run here, or failed in a way that passes.
  'indisponivel',
  // The engine failed in a way waiting does not fix.
  'falha',
] as const
export type CollectionRefusal = (typeof REFUSALS)[number]

/** The action of a Coleção form, or why not. */
export function parseCollectionAction(
  form: HouseholdCollectionInput,
): CollectionAction | CollectionRefusal {
  const film = form.film?.trim() || undefined
  if (film === undefined || !/^tt\d+$/.test(film)) return 'filme'
  if (form.action?.trim() === 'tirar') return { kind: 'remove', film }
  const format = oneOf(
    Object.keys(COLLECTION_FORMATS) as CollectionFormField[],
    form.format?.trim() || undefined,
  )
  if (format === undefined) return 'formato'
  return { kind: 'add', film, format: COLLECTION_FORMATS[format] }
}

const isNotice = within(NOTICES)
const isRefusal = within(REFUSALS)

/** The query the Casa page keeps for its Coleção. */
export const householdCollectionSearch = (search: Record<string, unknown>) => ({
  colecao: isNotice(search.colecao) ? search.colecao : undefined,
  'colecao-erro': isRefusal(search['colecao-erro'])
    ? search['colecao-erro']
    : undefined,
})
