import { GALLERY_YEARS } from './filter-fields.ts'
type BrowseOption = {
  id: string
  label: string
  variants?: readonly { id: string; label: string }[]
}
export type ListOptions = {
  animeSources?: readonly BrowseOption[]
  demographics?: readonly BrowseOption[]
  animeTags?: readonly BrowseOption[]
  genres: readonly BrowseOption[]
  moods: readonly string[]
  countries: readonly BrowseOption[]
  languages: readonly BrowseOption[]
  services: readonly { id: number; name: string }[]
  awards: readonly BrowseOption[]
  curatedLists: readonly BrowseOption[]
  tags: readonly { name: string; label: string | null }[]
}

/** `chip` is what the value says away from its filter's title. */
type FilterOption = {
  value: string
  label: string
  chip?: string
  also?: readonly { value: string; label: string }[]
}
export const GALLERY_RATINGS = [6, 7, 7.5, 8, 8.5]
export const GALLERY_VOTES = [1000, 10000, 100000, 500000]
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
    animeSources: 'Obra original',
    demographics: 'Público',
    animeTags: 'Tags do AniList',
    people: 'Diretor ou ator',
    sagas: 'Saga ou franquia',
    composers: 'Compositor',
    studios: 'Estúdio',
  },
  /** A decade as Explorar and O que assistir? both say it (#1556): "anos 90",
   * "anos 2000". */
  decadeOf: (year: number) =>
    year < 2000 ? `anos ${String(year).slice(2)}` : `anos ${year}`,
  /** The decades with this year and the last (#3175), in Explorar. */
  year: 'Ano',
  years: { este: 'Este ano', passado: 'Ano passado' },
  /** Alone, "Este ano" read as "watched this year" (#1235). */
  yearChips: { este: 'Lançados este ano', passado: 'Lançados no ano passado' },
  nominees: (award: string) => `${award} (indicados)`,
  findTag: 'Buscar tag',
  findSaga: 'Buscar saga',
  findComposer: 'Buscar compositor',
  findStudio: 'Buscar estúdio',
  findPerson: 'Buscar diretor ou ator',
  findCountry: 'Buscar país',
  findLanguage: 'Buscar idioma',
  /** The toast after a tap on the band took a filter out. */
  removed: (label: string) => `Tirei ${label}.`,
  removedExcluded: (label: string) => `Tirei sem ${label}.`,
  undo: 'Desfazer',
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
    'Assinatura, grátis ou com anúncios. Cada título é conferido no serviço depois que você aplica, então a conta é um máximo. Dados: JustWatch.',
}

// The groups of the list filters' sheet (#989), from the engine's options and what the state has on. No value carries
// a count: the engine's options count the whole Catálogo, films and Séries together, and the sheet's button counts
// the selection, so the two disagreed (#1040).

/** The decades the sheet offers, the newest first. */
const DECADES = Array.from({ length: 11 }, (_, i) => 2020 - i * 10)

const browse = (options: readonly BrowseOption[]): FilterOption[] =>
  options.map(({ id, label, variants }) => ({
    value: id,
    label,
    ...(variants && {
      also: variants.map((v) => ({ value: v.id, label: v.label })),
    }),
  }))

/** The lists of País and Idioma, which are long (#3372). */
export const isOrigin = (group: string) =>
  group === 'countries' || group === 'languages'

/** The words that stay as they are when "língua" goes: no masculine of
 * their own ("persa", "croata", "vietnamita"), or the people's own name for
 * it ("malaiala", "xhosa"). */
const SAME_IN_BOTH =
  /(?:ita|ata|persa|maia|malaiala|bambara|xhosa|lingala|kinyarwanda|kuna|venda|luganda|dinka|haida|caxemira|fula|dioula|tswana|rohingya|arikara|wiwa|ticuna|timbira|latgália|tigrínia|purépecha|haraia)$/u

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
  // "Língua de sinais" is the name itself.
  const bare = label.replace(/^(?:língua|idioma)\s+(?!de\s)/iu, '')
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
export function offered(
  options: ListOptions,
): Record<keyof typeof LIST_FILTERS.groups, FilterOption[]> {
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
    animeSources: browse(options.animeSources ?? []),
    demographics: browse(options.demographics ?? []),
    animeTags: browse(options.animeTags ?? []),
    people: [],
    sagas: [],
    composers: [],
    studios: [],
  }
}

/** What each group of Explorar's filters offers: the decades come after
 * this year and the last, one filter, Ano (#3175). */
export function galleryOffered(
  options: ListOptions,
): ReturnType<typeof offered> {
  const lists = offered(options)
  const years = GALLERY_YEARS.map((value) => ({
    value,
    label: LIST_FILTERS.years[value],
    chip: LIST_FILTERS.yearChips[value],
  }))
  return { ...lists, decades: [...years, ...lists.decades] }
}

/** A group's title in Explorar's filters. */
export const galleryTitle = (group: keyof typeof LIST_FILTERS.groups) =>
  group === 'decades' ? LIST_FILTERS.year : LIST_FILTERS.groups[group]

export const SORT_LABELS = {
  votos: 'Mais votados',
  prevista: 'Nota prevista',
  nota: 'Nota do IMDb',
  ano: 'Mais novos',
  antigos: 'Mais antigos',
  curtos: 'Mais curtos',
  longos: 'Mais longos',
  titulo: 'Título (A–Z)',
}
