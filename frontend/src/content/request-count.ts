import type { BrowseCountRequest, ListFilter } from '@filmes/engine'
import type { SessionRequestForm } from './session-request'

// Pedir filme's live count (#1634, map #1503): the request as the form
// holds it, read as the Galeria's count of the Candidatos (`browseCount`
// with `candidates`), the duration too (#1639). What it cannot read: the
// services (asked film by film of the TMDB), the child's age, the tag
// Restrições, the lists and the Parecido are left out, and named, so the
// number never claims them.

/** What the count leaves out, in the order the line names them. */
export const UNCOUNTED = [
  'services',
  'child',
  'themes',
  'lists',
  'similar',
] as const

export type Uncounted = (typeof UNCOUNTED)[number]

/** The steps whose fields the count reads, in Pedir filme's order: the
 * ones the warning of few films names to loosen. */
export const COUNTED_STEPS = [
  'clima',
  'parecido',
  'tempo',
  'limites',
  'genero',
  'origem',
  'tags',
] as const

export type CountedStep = (typeof COUNTED_STEPS)[number]

/** The answer of `/sessoes/nova/contar`: how many pass (null when the
 * engine could not count), what the number leaves out and the steps set
 * that narrow it. */
export type RequestCount = {
  readonly total: number | null
  readonly uncounted: readonly Uncounted[]
  readonly narrowing: readonly CountedStep[]
}

type Form = Partial<SessionRequestForm>

const some = (values: readonly unknown[] | undefined) =>
  values !== undefined && values.length > 0

/** `base`'s values and `more`'s, once each; absent when none. */
const joined = <T>(base: readonly T[] | undefined, more: readonly T[] = []) => {
  const all = [...new Set([...(base ?? []), ...more])]
  return all.length > 0 ? all : undefined
}

/** The filter without its services, which the count cannot read. */
const withoutServices = (filter: ListFilter | undefined): ListFilter =>
  Object.fromEntries(
    Object.entries(filter ?? {}).filter(([field]) => field !== 'services'),
  ) as ListFilter

/** The include side the count reads: the list filters', with the "Só
 * esses climas", "Com fulano" and "só" tags of the request on top (a film
 * of either passes: the count is a bound, not the Recomendação). */
function includeOf(form: Form): ListFilter {
  const include = withoutServices(form.filters?.include)
  const moods = joined(include.moods, form.onlyMoods)
  const people = joined(include.people, form.withPeople)
  const tags = joined(include.tags, form.onlyTags)
  return {
    ...include,
    ...(moods && { moods }),
    ...(people && { people }),
    ...(tags && { tags }),
  }
}

/** What the form asks that the count leaves out. */
function uncountedOf(form: Form): Uncounted[] {
  const left: Record<Uncounted, boolean> = {
    services:
      form.onlyOurs !== undefined ||
      some(form.filters?.include?.services) ||
      some(form.filters?.exclude?.services),
    child: typeof form.child === 'number',
    themes:
      form.noSad === true ||
      form.noSlow === true ||
      form.noViolence === true ||
      some(form.noMoods) ||
      some(form.triggers),
    lists: form.watchlistOnly === true,
    similar: some(form.similar),
  }
  return UNCOUNTED.filter((part) => left[part])
}

const anyValue = (filter: ListFilter, fields: readonly (keyof ListFilter)[]) =>
  fields.some((field) => some(filter[field]))

/** The steps set that the count reads, for the warning to name. */
function narrowingOf(
  form: Form,
  include: ListFilter,
  exclude: ListFilter,
): CountedStep[] {
  const either = (fields: readonly (keyof ListFilter)[]) =>
    anyValue(include, fields) || anyValue(exclude, fields)
  const on: Record<CountedStep, boolean> = {
    clima: either(['moods']),
    parecido: either(['people']),
    tempo: form.maxDuration !== undefined || form.minDuration !== undefined,
    limites: form.minRating !== undefined || form.minVotes !== undefined,
    genero:
      either(['genres', 'decades']) ||
      form.since !== undefined ||
      form.until !== undefined,
    origem:
      either(['countries', 'languages', 'awards', 'curatedLists']) ||
      form.filters?.topRated === true ||
      form.filters?.maxAgeRating !== undefined,
    tags: either(['tags']),
  }
  return COUNTED_STEPS.filter((step) => on[step])
}

/** The count's request for the form `form`, what it leaves out and the
 * steps that narrow it. */
export function countRequestOf(form: Form): {
  request: BrowseCountRequest
  uncounted: Uncounted[]
  narrowing: CountedStep[]
} {
  const include = includeOf(form)
  const exclude = withoutServices(form.filters?.exclude)
  const request: BrowseCountRequest = {
    candidates: true,
    ...(form.kind === 'show' && { kind: 'show' as const }),
    ...(form.since !== undefined && { since: form.since }),
    ...(form.until !== undefined && { until: form.until }),
    ...(form.minDuration !== undefined && { minDuration: form.minDuration }),
    ...(form.maxDuration !== undefined && { maxDuration: form.maxDuration }),
    ...(form.minRating !== undefined && { minRating: form.minRating }),
    ...(form.minVotes !== undefined && { minVotes: form.minVotes }),
    ...(form.filters?.topRated === true && { topRated: true }),
    ...(form.filters?.maxAgeRating !== undefined && {
      maxAgeRating: form.filters.maxAgeRating,
    }),
    ...(Object.keys(include).length > 0 && { include }),
    ...(Object.keys(exclude).length > 0 && { exclude }),
  }
  return {
    request,
    uncounted: uncountedOf(form),
    narrowing: narrowingOf(form, include, exclude),
  }
}
