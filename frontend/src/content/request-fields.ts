// A request written back as its form's fields (#2980): out of
// `session-request.ts`, which every page loads for its refusals.
import { DEFAULT_SIZE, UNSEEN_SHOWN } from '@filmes/finder/ask-fields'
import { kindFields, type AskedKind } from '@filmes/finder/ask-words'
import {
  SESSION_PARAMS,
  listFieldsOf,
  listStateOfFilters,
  type ListState,
} from './gallery-search'
import {
  SERIES_ORDER_CHOICES,
  SESSION_OFFERS,
  panelField,
  type SessionRequestEditForm,
  type SessionRequestForm,
} from './request-form'

type ListsAsked = Pick<
  Partial<SessionRequestForm>,
  'filters' | 'onlyMoods' | 'noMoods' | 'onlyTags' | 'withPeople'
>

/** The sheet's state of a request: its list filters, and the Restrições
 * the sheet stands for (Só de and Nada de a Clima, Só de a tag, Com
 * fulano). */
export function sessionListState(asked: ListsAsked): ListState {
  const state: Record<string, Record<string, 'include' | 'exclude'>> = {
    ...listStateOfFilters(asked.filters),
  }
  const put = (
    group: string,
    values: readonly string[] | undefined,
    side: 'include' | 'exclude',
  ) => {
    for (const value of values ?? []) {
      state[group] = { ...state[group], [value]: side }
    }
  }
  put('moods', asked.onlyMoods, 'include')
  put('tags', asked.onlyTags, 'include')
  put('people', asked.withPeople, 'include')
  // Excluded last: a value both ways is excluded, as the parser reads it.
  put('moods', asked.noMoods, 'exclude')
  return state
}

/** The tags of a request that only pull the order: the ones that keep their
 * films alone, or every one of them (`allTags`, #3843), are the sheet's. */
export function pullingTags({
  tags = [],
  onlyTags = [],
  filters,
}: Pick<
  Partial<SessionRequestForm>,
  'tags' | 'onlyTags' | 'filters'
>): string[] {
  const only = new Set([...onlyTags, ...(filters?.include?.tags ?? [])])
  return [...new Set(tags)].filter((tag) => !only.has(tag))
}

const keyOf = <K extends string, V>(choices: Record<K, V>, value: V) =>
  (Object.keys(choices) as K[]).find((key) => choices[key] === value)

/** The fields of `asked` that are one text each, none for the ones it
 * leaves out. */
function textFields(
  asked: SessionRequestEditForm,
): Record<string, string | number | false | undefined> {
  const yes = (on: boolean | undefined) => (on ? 'sim' : undefined)
  const { filters } = asked
  return {
    duracao: asked.maxDuration,
    'duracao-min': asked.minDuration,
    desde: asked.since,
    ate: asked.until,
    idioma: asked.language,
    crianca: asked.child,
    gatilhos: asked.triggers?.join(', '),
    'sem-lento': yes(asked.noSlow),
    'sem-violencia': yes(asked.noViolence),
    'sem-tristeza': yes(asked.noSad),
    'so-das-listas': yes(asked.watchlistOnly),
    // Shown and not marked: the films she saw may come too (#996).
    [UNSEEN_SHOWN]: yes(asked.unseen === false),
    'nota-minima': asked.minRating,
    'votos-minimos': asked.minVotes,
    quantos: asked.count === DEFAULT_SIZE ? undefined : asked.count,
    serie: asked.seriesOrder && keyOf(SERIES_ORDER_CHOICES, asked.seriesOrder),
    'todas-tags': yes(filters?.allTags),
    'maior-nota': yes(filters?.topRated),
    classificacao: filters?.maxAgeRating,
    ...Object.fromEntries(
      Object.entries(asked.panel ?? {}).map(([slider, step]) => [
        panelField(slider),
        step,
      ]),
    ),
  }
}

/** The request `asked` as the fields a device sends (`deviceRequestFields`),
 * with the kind an open Sessão keeps, for the screen to say it. */
export function requestGuideOf(
  asked: SessionRequestEditForm & AskedKind,
): Record<string, string[]> {
  const fields: Record<string, string[]> = {}
  const put = (name: string, value: string | number) =>
    (fields[name] ??= []).push(String(value))
  for (const [name, value] of [
    ...Object.entries(textFields(asked)),
    ...Object.entries(kindFields(asked)),
  ])
    if (value !== undefined && value !== false && value !== '') put(name, value)
  for (const mood of asked.moods) put('climas', mood)
  for (const film of asked.similar ?? []) put('parecido', film)
  for (const service of asked.onlyOurs?.services ?? []) put('servico', service)
  for (const type of asked.filters?.offerTypes ?? []) {
    const offer = keyOf(SESSION_OFFERS, type)
    if (offer) put('oferta', offer)
  }
  for (const tag of pullingTags(asked)) put('tags', tag)
  for (const [name, value] of listFieldsOf(
    sessionListState(asked),
    SESSION_PARAMS,
  ))
    put(name, value)
  return fields
}
