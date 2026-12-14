import type { BrowseOption, FilterItemField } from '@filmes/engine'
import { readFilterItems } from '#/content/gallery'
import {
  LIST_GROUPS,
  NOMINATED,
  type ListOptions,
  type ListState,
} from '#/content/list-filter-params'
import { searchTagsFor } from '#/content/tag-search'
import type { FilterGroup, FilterOption } from './ds/filter-sheet'
import { searchCatalog } from './film-search'

export const LIST_FILTERS = {
  groups: {
    genres: 'Gênero',
    moods: 'Clima',
    decades: 'Década',
    services: 'Onde assistir',
    countries: 'País',
    languages: 'Idioma original',
    awards: 'Prêmio',
    curatedLists: 'Lista curada',
    tags: 'Tag',
    people: 'Diretor ou ator',
    sagas: 'Saga ou franquia',
    composers: 'Compositor',
    studios: 'Estúdio',
  },
  /** A decade as Explorar and Pedir filme both say it (#1556): "anos 90",
   * "anos 2000". */
  decadeOf: (year: number) =>
    year < 2000 ? `anos ${String(year).slice(2)}` : `anos ${year}`,
  nominees: (award: string) => `${award} (indicados)`,
  findTag: 'Buscar tag',
  findSaga: 'Buscar saga',
  findComposer: 'Buscar compositor',
  findStudio: 'Buscar estúdio',
  findPerson: 'Buscar diretor ou ator',
  /** The toast after a tap on the band took a filter out. */
  removed: (label: string) => `Tirei ${label}.`,
  removedExcluded: (label: string) => `Tirei sem ${label}.`,
  undo: 'Desfazer',
  /** The plain form's disclosure, before the script runs. */
  summary: (n: number) => (n === 0 ? 'Filtros' : `Filtros · ${n}`),
  /** The Clima group in Nova Sessão's and Editar o pedido's sheet: the
   * page's Clima chips pull the order, these keep or take out (#1040).
   * Only "Só de" and "Nada de" here (#1294), never the page's meaning. */
  sessionMoods: 'Só de um Clima, ou nada de um',
  /** A chip of it, on: "só leve", "nada de leve". */
  sessionMoodOf: (label: string, state: 'include' | 'exclude') =>
    state === 'include' ? `só ${label}` : `nada de ${label}`,
  /** Under it: the page's picks, which keep pulling. */
  sessionMoodsHint: (picked: readonly string[]) =>
    picked.length === 0
      ? 'Um toque deixa só o Clima, outro tira. Os Climas da página continuam puxando.'
      : `Na página: ${picked.join(', ')}. Os Climas da página continuam puxando; aqui, um toque deixa só o Clima, outro tira.`,
  servicesHint:
    'Assinatura, grátis ou com anúncios. Cada filme é conferido no serviço depois que você aplica, então a conta é um máximo. Dados: JustWatch.',
}

// The groups of the list filters' sheet (#989), from the engine's options
// and what the state has on. No value carries a count: the engine's
// options count the whole Catálogo, films and Séries together, and the
// sheet's button counts the selection, so the two disagreed (#1040).

/** The decades the sheet offers, the newest first. */
const DECADES = Array.from({ length: 11 }, (_, i) => 2020 - i * 10)

/** The names she learned since the page came: values a search found. */
export type Learned = Readonly<Record<string, Readonly<Record<string, string>>>>

const findTags = async (text: string): Promise<FilterOption[]> => {
  const answer = await searchTagsFor(text)
  return 'found' in answer
    ? answer.found.map((tag) => ({
        value: tag.name,
        label: tag.label ?? tag.name,
      }))
    : []
}

export const findPeople = async (text: string): Promise<FilterOption[]> => {
  const answer = await searchCatalog(text, 'people')
  return answer && 'found' in answer
    ? answer.found.people.map((p) => ({ value: p.id, label: p.label }))
    : []
}

const findItems = (field: FilterItemField) => async (query: string) =>
  (await readFilterItems({ data: { field, query } })).map(({ id, label }) => ({
    value: id,
    label,
  }))

/** The searches that can also name a QID in a link. */
export const ITEM_SEARCHES: Readonly<
  Record<string, NonNullable<FilterGroup['search']>>
> = {
  people: { label: LIST_FILTERS.findPerson, find: findPeople },
  sagas: { label: LIST_FILTERS.findSaga, find: findItems('sagas') },
  composers: { label: LIST_FILTERS.findComposer, find: findItems('composers') },
  studios: { label: LIST_FILTERS.findStudio, find: findItems('studios') },
}

const browse = (options: readonly BrowseOption[]): FilterOption[] =>
  options.map((o) => ({ value: o.id, label: o.label }))

/** The words that stay as they are when "língua" goes: no masculine of
 * their own ("persa", "croata", "vietnamita"). */
const SAME_IN_BOTH = /(?:ita|ata|persa|maia)$/u

/** A word of a language's name said of "idioma", not of "língua" (#1556):
 * "turca" is "turco", "inglesa" "inglês", "alemã" "alemão", "espanhola"
 * "espanhol". */
const masculine = (word: string) => {
  if (SAME_IN_BOTH.test(word)) return word
  if (word.endsWith('esa')) return `${word.slice(0, -3)}ês`
  if (word.endsWith('ã')) return `${word.slice(0, -1)}ão`
  if (word.endsWith('ola')) return word.slice(0, -1)
  if (word.endsWith('a')) return `${word.slice(0, -1)}o`
  return word
}

/** A language as the chip says it (#1043): the Wikidata label without its
 * "língua", in lower case, so "Língua tâmil" is "tâmil" beside "inglês";
 * the words that agreed with "língua" in the masculine (#1556), so
 * "Língua turca" is "turco". */
const languageLabel = (label: string) => {
  const bare = label.replace(/^(?:língua|idioma)\s+/iu, '')
  const lower = bare.charAt(0).toLocaleLowerCase('pt-BR') + bare.slice(1)
  return bare === label ? lower : lower.split(' ').map(masculine).join(' ')
}

/** A label as a key: no case, no accent. */
const keyOf = (label: string) =>
  label
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('pt-BR')
    .trim()

/** What each group offers, before the values on are added. The tags leave
 * out what another group already offers by the same name: a prize, a
 * list, a genre or a Clima (#1043). */
function offered(
  options: ListOptions,
): Record<(typeof LIST_GROUPS)[number], FilterOption[]> {
  const taken = new Set(
    [
      ...options.genres.map((g) => g.label),
      ...options.moods,
      ...options.awards.map((a) => a.label),
      ...options.curatedLists.map((l) => l.label),
    ].map(keyOf),
  )
  return {
    genres: browse(options.genres),
    moods: options.moods.map((mood) => ({ value: mood, label: mood })),
    decades: DECADES.map((year) => ({
      value: String(year),
      label: LIST_FILTERS.decadeOf(year),
    })),
    services: options.services.map((s) => ({
      value: String(s.id),
      label: s.name,
    })),
    countries: browse(options.countries),
    languages: browse(options.languages).map((o) => ({
      ...o,
      label: languageLabel(o.label),
    })),
    awards: options.awards.map((a) => ({ value: a.id, label: a.label })),
    curatedLists: options.curatedLists.map((l) => ({
      value: l.id,
      label: l.label,
    })),
    tags: options.tags
      .map((t) => ({ value: t.name, label: t.label ?? t.name }))
      .filter((t) => !taken.has(keyOf(t.label))),
    people: [],
    sagas: [],
    composers: [],
    studios: [],
  }
}

/** A value's name when the group does not list it: one she found, an
 * award's nominees (an old link's `-indicado`), or the value itself. */
function nameOf(
  group: string,
  value: string,
  listed: readonly FilterOption[],
  learned: Learned,
): string {
  const found = listed.find((o) => o.value === value)?.label
  if (found !== undefined) return found
  if (learned[group]?.[value] !== undefined) return learned[group][value]
  if (group === 'awards' && value.endsWith(NOMINATED)) {
    const award = value.slice(0, -NOMINATED.length)
    return LIST_FILTERS.nominees(
      listed.find((o) => o.value === award)?.label ?? award,
    )
  }
  return value
}

/** The sheet's groups, each with the values on that it does not list (a
 * person, a tag found, an old link's value), so they show and can go. */
export function listGroups(
  options: ListOptions,
  state: ListState,
  learned: Learned = {},
  only: ReadonlyArray<(typeof LIST_GROUPS)[number]> = LIST_GROUPS,
): FilterGroup[] {
  const lists = offered(options)
  return only.map((group) => {
    const listed = lists[group]
    const missing = Object.keys(state[group] ?? {})
      .filter((value) => !listed.some((o) => o.value === value))
      .map((value) => ({
        value,
        label: nameOf(group, value, listed, learned),
      }))
    return {
      id: group,
      title: LIST_FILTERS.groups[group],
      options: [...missing, ...listed],
      ...(group === 'services' && {
        hint: LIST_FILTERS.servicesHint,
        uncounted: true,
      }),
      ...(group === 'tags' && {
        search: { label: LIST_FILTERS.findTag, find: findTags },
      }),
      ...(ITEM_SEARCHES[group] && { search: ITEM_SEARCHES[group] }),
    }
  })
}

/** A value's name when the groups know it, or null for an item known
 * only by its QID: the night line by Recomendar
 * (#1239). */
export const knownLabelIn =
  (groups: readonly FilterGroup[]) =>
  (group: string, value: string): string | null => {
    const label = labelIn(groups)(group, value)
    return ITEM_SEARCHES[group] && label === value ? null : label
  }

/** A value's name in the band, from the groups. */
export const labelIn =
  (groups: readonly FilterGroup[]) => (group: string, value: string) =>
    groups.find((g) => g.id === group)?.options.find((o) => o.value === value)
      ?.label ?? value
