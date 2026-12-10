import {
  PRESENT_CHILD,
  UNSEEN_SHOWN,
  type SessionRequestRefusal,
} from '#/content/session-request'
import {
  SESSION_PARAMS,
  fieldsOf,
  listStateOf,
} from '#/content/list-filter-params'
import { ADJUST } from './adjust.copy'
import { activeFilters } from './ds/filter-state'
import { SESSIONS } from './sessions.copy'

// The Restrições a request form asks for so far, read from its fields:
// the night on the bar by Recomendar (#272) and the chips by "Ajustar"
// (#1157).

/** A text field's value; a file (none here) is no text. */
const fieldText = (data: FormData, name: string): string => {
  const value = data.get(name)
  return typeof value === 'string' ? value : ''
}

/** The words of a list field ("assustador, tenso"). */
const listed = (data: FormData, name: string) =>
  fieldText(data, name)
    .split(',')
    .map((word) => word.trim())
    .filter((word) => word !== '')

/** A filter's value by its name in the sheet, or null when the page does
 * not have it (a person a search found). */
export type FilterLabel = (group: string, value: string) => string | null

/** The list filters but the Climas: each one named, as "Ajustar" says it
 * ("Drama", "sem Terror"), when `label` knows it (#1239), and the rest
 * counted. */
function filtersOf(
  lists: ReturnType<typeof listStateOf>,
  label: FilterLabel | undefined,
): string[] {
  const on = activeFilters(lists).filter((f) => f.group !== 'moods')
  const named: string[] = []
  let unnamed = 0
  for (const filter of on) {
    const name = label?.(filter.group, filter.value) ?? null
    if (name === null) unnamed += 1
    else named.push(filter.state === 'exclude' ? ADJUST.excluded(name) : name)
  }
  return unnamed > 0 ? [...named, SESSIONS.form.night.filters(unnamed)] : named
}

/** The Restrições the form asks for so far, as the Cartaz's label says
 * them (#272), each one named (#1103); the filters named by `label`, or
 * counted. Without `withLists`, the list filters stay out: "Ajustar"
 * names each one itself (#1157). */
export function limitsOf(
  data: FormData,
  {
    withLists = true,
    label,
  }: { withLists?: boolean; label?: FilterLabel } = {},
): string[] {
  const { night } = SESSIONS.form
  const filled = (name: string) => fieldText(data, name).trim() !== ''
  const noMoods = data.getAll('sem-climas').map(String)
  const onlyMoods = data.getAll('so-climas').map(String)
  const child = fieldText(data, 'crianca') || fieldText(data, PRESENT_CHILD)
  const rating = fieldText(data, 'nota-minima')
  const lists = listStateOf(fieldsOf(data), SESSION_PARAMS)
  const year = (name: string) =>
    filled(name) ? Number(fieldText(data, name)) : null
  const [since, until] = [year('desde'), year('ate')]
  const triggers = listed(data, 'gatilhos')
  const votes = fieldText(data, 'votos-minimos')
  return [
    rating === '' ? null : night.minRating(Number(rating)),
    withLists && onlyMoods.length > 0 ? night.onlyMoods(onlyMoods) : null,
    withLists && noMoods.length > 0 ? night.noMoods(noMoods) : null,
    data.has('sem-lento') ? night.noSlow : null,
    data.has('sem-violencia') ? night.noViolence : null,
    data.has('sem-tristeza') ? night.noSad : null,
    data.has(UNSEEN_SHOWN) && data.get('sem-ja-visto') !== 'sim'
      ? night.seenToo
      : null,
    data.has('so-das-listas') ? night.watchlistOnly : null,
    data.has('so-o-que-temos') ? night.onlyOurs : null,
    child === '' ? null : night.child(child),
    since === null && until === null ? null : night.years(since, until),
    filled('idioma') ? night.language(fieldText(data, 'idioma').trim()) : null,
    triggers.length > 0 ? night.triggers(triggers) : null,
    votes === '' ? null : night.minVotes(Number(votes)),
    ...(withLists ? filtersOf(lists, label) : []),
  ].filter((item): item is string => item !== null)
}

/** The refusals about a field in "Ajustar" (#1157), which opens to show
 * it. */
const ADJUST_REFUSALS: ReadonlySet<string> = new Set<SessionRequestRefusal>([
  'duracao-min',
  'de',
  'quantos',
  'anos',
  'crianca',
  'nota',
  'votos',
  'servicos',
  'parecido',
  'com',
])

/** Whether the form came back refused on a field of "Ajustar". */
export const adjustRefused = (refusal: string | undefined) =>
  refusal !== undefined && ADJUST_REFUSALS.has(refusal)
