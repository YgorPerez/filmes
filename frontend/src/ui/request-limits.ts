import {
  DEFAULT_SESSION_OFFERS,
  PRESENT_CHILD,
  SESSION_OFFERS,
  UNSEEN_SHOWN,
  type SessionOffer,
} from '#/content/session-request'
import {
  SESSION_PARAMS,
  fieldsOf,
  listStateOf,
} from '#/content/list-filter-params'
import { ADJUST } from './adjust.copy'
import { activeFilters } from './ds/filter-state'
import { REQUEST_STEPS } from './request-steps.copy'
import { SESSIONS } from './sessions.copy'

// The Restrições a request form asks for so far, read from its fields:
// the night on the bar by Recomendar (#272) and the summary's lines
// (#1531).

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

/** The list filters but the Climas: each one named, as the steps say it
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

/** The Galeria's filters of Pedir filme's steps (#1531), each as the
 * night says it, or null: the offers that count with a service, "Os 250
 * de maior nota" and the "Classificação indicativa". */
export function galleryParts(data: FormData) {
  const { gallery } = REQUEST_STEPS
  const offers = data
    .getAll('oferta')
    .map(String)
    .filter((offer): offer is SessionOffer => offer in SESSION_OFFERS)
  const service =
    Object.keys(listStateOf(fieldsOf(data), SESSION_PARAMS).services ?? {})
      .length > 0
  const plain =
    !service ||
    offers.length === 0 ||
    offers.join() === DEFAULT_SESSION_OFFERS.join()
  const rating = fieldText(data, 'classificacao')
  return {
    offers: plain ? null : gallery.offersLine(offers),
    topRated: data.get('maior-nota') === 'sim' ? gallery.topRatedLine : null,
    ageRating: rating === '' ? null : gallery.ageRatingLine(rating),
  }
}

function detailLimits(data: FormData): (string | null)[] {
  const { night } = SESSIONS.form
  const filled = (name: string) => fieldText(data, name).trim() !== ''
  const child = fieldText(data, 'crianca') || fieldText(data, PRESENT_CHILD)
  const year = (name: string) =>
    filled(name) ? Number(fieldText(data, name)) : null
  const [since, until] = [year('desde'), year('ate')]
  const triggers = listed(data, 'gatilhos')
  const votes = fieldText(data, 'votos-minimos')
  return [
    child === '' ? null : night.child(child),
    since === null && until === null ? null : night.years(since, until),
    filled('idioma') ? night.language(fieldText(data, 'idioma').trim()) : null,
    triggers.length > 0 ? night.triggers(triggers) : null,
    votes === '' ? null : night.minVotes(Number(votes)),
    ...Object.values(galleryParts(data)),
  ]
}

/** The Restrições the form asks for so far, as the Cartaz's label says
 * them (#272), each one named (#1103); the filters named by `label`, or
 * counted. Without `withLists`, the list filters stay out: the steps
 * name each one themselves (#1531). */
export function limitsOf(
  data: FormData,
  {
    withLists = true,
    label,
  }: { withLists?: boolean; label?: FilterLabel } = {},
): string[] {
  const { night } = SESSIONS.form
  const noMoods = data.getAll('sem-climas').map(String)
  const onlyMoods = data.getAll('so-climas').map(String)
  const rating = fieldText(data, 'nota-minima')
  const lists = listStateOf(fieldsOf(data), SESSION_PARAMS)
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
    data.get('so-o-que-temos') === 'sim' ? night.onlyOurs : null,
    ...detailLimits(data),
    ...(withLists ? filtersOf(lists, label) : []),
  ].filter((item): item is string => item !== null)
}
