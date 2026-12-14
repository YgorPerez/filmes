import type { HouseholdCollectionInput } from '#/content/household-inputs'
import { oneOf, within } from './form-fields'
import { householdPath, LIST_NOTICES } from './household-form'
import type { SessionRequestEditForm } from './session-request'
import type { SessionRequestRefusal } from './session-edit'
import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'

// A Casa's Coleção (#656): the films it has on disc or as a file, which Só o
// que temos lets through. The Casa page's Coleção forms post to
// `POST /casas/<slug>/colecao` with `acao` (`por`: `filme`, a tconst the
// Catálogo search fills, and `formato`, `disco` or `arquivo`; `tirar`:
// `filme`), and go back to the Casa page with `?colecao=posto|tirado` or
// `?colecao-erro=` with why not, at `#colecao`. Shared by the page and the
// server, so nothing here imports the engine.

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

// A Casa's Padrões (#489): the Climas and Restrições a Session started from
// the Casa takes, the same fields as a Programa (`config/presets.toml`). The
// Casa page's "Padrões" form posts to `POST /casas/<slug>/padroes`, with the
// field names of Nova Sessão (`climas`, `sem-climas`, `crianca`, `duracao`,
// `desde`, `ate`, `idioma`, `sem-ja-visto`, `sem-lento`, `sem-tristeza`,
// `so-o-que-temos`, #500, and the Painel's `painel-<slider>` next to its
// default, #505), and goes back to the Casa page with `?padroes=salvos` or
// `?padroes-erro=`.
// Shared by the page and the server, so nothing here imports the engine.

/** Where the Padrões form posts. */
export const householdDefaultsPath = (slug: string) =>
  `${householdPath(slug)}/padroes`

/** A Casa's defaults, with the engine's names (`PresetFields`). */
export type HouseholdDefaults = {
  readonly moods?: readonly string[]
  readonly noMoods?: readonly string[]
} & Pick<
  SessionRequestEditForm,
  | 'child'
  | 'maxDuration'
  | 'since'
  | 'until'
  | 'language'
  | 'unseen'
  | 'noSlow'
  | 'noSad'
  | 'panel'
> & {
    /** Só o que temos (#500), with the Casa's services: `{}`. */
    readonly onlyOurs?: { readonly services?: readonly number[] }
    /** A Casa's child has an age: off is a night's, never a default
     * (#1116). */
    readonly child?: number
  }

/** Why the form was refused, in `?padroes-erro=`: a field Nova Sessão
 * refuses the same way, the Clima or Restrição the engine refused
 * (`pedido`), or the engine's failure. */
export type HouseholdDefaultsRefusal = Extract<
  SessionRequestRefusal,
  'duracao' | 'anos' | 'crianca' | 'pedido' | 'indisponivel' | 'falha'
>

const HOUSEHOLD_DEFAULTS_REFUSALS: ReadonlyArray<HouseholdDefaultsRefusal> = [
  'duracao',
  'anos',
  'crianca',
  'pedido',
  'indisponivel',
  'falha',
]

export const isHouseholdDefaultsRefusal = (
  value: unknown,
): value is HouseholdDefaultsRefusal =>
  HOUSEHOLD_DEFAULTS_REFUSALS.includes(value as HouseholdDefaultsRefusal)

/** The query the Casa page keeps for the Padrões. */
export const householdDefaultsSearch = (search: Record<string, unknown>) => ({
  padroes: search.padroes === 'salvos' ? ('salvos' as const) : undefined,
  'padroes-erro': isHouseholdDefaultsRefusal(search['padroes-erro'])
    ? search['padroes-erro']
    : undefined,
})

// What the Lista da Casa (#502) reads, as the logged-in Dono: the section
// of a Casa's page and the lists a Cartaz card toggles.

/** `/casas/<slug>`: the list (`householdListSection`). */
export const readHouseholdListSection = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => pathSlug(value))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appHouseholdListSection } =
      await import('#/platform/household-list')
    return appHouseholdListSection(data, context.owner)
  })

/** Which members of the Casa saw the films the Queremos ver search found
 * (#1104): film → the line beside it. */
export const readHouseholdSeen = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const input = (value ?? {}) as Record<string, unknown>
    const ids = input.ids
    if (
      !Array.isArray(ids) ||
      ids.length > 50 ||
      !ids.every((id) => typeof id === 'string' && /^tt\d+$/.test(id))
    )
      throw new Error('film ids required')
    return { household: pathSlug(input.household), ids: ids as string[] }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appHouseholdSeenLines } = await import('#/platform/household-list')
    return appHouseholdSeenLines(data.household, data.ids, context.owner)
  })

/** A Cartaz: the lists its cards toggle (`cartazWanted`), the Session's
 * Casa's when it has one. */
export const readCartazWanted = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) =>
    typeof value === 'string' ? pathSlug(value) : null,
  )
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appCartazWanted } = await import('#/platform/household-list')
    return appCartazWanted(context.owner, data)
  })

/** What the Casa's page keeps of its query for the list: the notice
 * (`?lista=`). */
export const householdListSearch = (search: Record<string, unknown>) => ({
  lista: within(LIST_NOTICES)(search.lista) ? search.lista : undefined,
})

// The Progresso da Casa (#526) on a Casa's page: what the page reads of
// the Casa's shows, as the logged-in Dono. Its forms are the ones of a
// Pessoa's Continuar assistindo (`show-progress.ts`), sent to the Casa's
// address (`householdShowsPath`), and the page hears back with the same
// query.

/** `/casas/<slug>`: the Casa's shows (`householdShowsOf`); null when the
 * engine cannot say. */
export const readHouseholdShows = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appHouseholdShows } = await import('#/platform/household-shows')
    return appHouseholdShows(data, context.owner)
  })

// What the Estatísticas of a Casa's page read (#626), as the logged-in
// Dono: a request with no Dono is refused, as the other Casa reads.

/** The Casa's group stats; null when the engine cannot read them here or
 * the Casa is not hers (the page is the 404 then anyway). */
export const readHouseholdStats = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appHouseholdStats } = await import('#/platform/household-stats')
    return appHouseholdStats(data, context.owner.person)
  })
