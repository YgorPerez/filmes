// The request O que assistir? and Editar o pedido hold on the phone and the
// TV (#2956, #3192): the form's fields as Filtros keeps its own, a comma list
// each, with the names of what no list has.
import {
  ADJUST,
  MIN_RATINGS,
  MIN_VOTES,
  OFFER_WORDS,
  ONLY_OURS_WORDS,
  REQUEST_FIELDS,
  TAG_PICKER,
  ONLY_OURS_FIELD,
  UNSEEN_SHOWN,
} from './ask-fields.ts'
import { optionOf } from './option-names.ts'
import {
  askRowLines,
  chipMoods,
  movedSteps,
  requestLine,
  withListSize,
  listSizeOf,
  type Fields,
  type Slider,
} from './ask-lines.ts'
import {
  ASK_FILM,
  kindFields,
  kindOfFields,
  type AskedKind,
} from './ask-words.ts'
import { pick, type Filters, type Group, type Option } from './discovery.ts'
import { nextTriState, type TriState } from './filter-cycle.ts'
import type { FacetValue } from './filter-facets.ts'
import {
  GALLERY_AGE_RATINGS,
  GALLERY_PARAMS,
  LIST_GROUPS,
  ORIGIN_GROUPS,
} from './filter-fields.ts'
import type { FilterPage } from './filter-layout.ts'
import { isOrigin, LIST_FILTERS, offered } from './filter-options.ts'
import { SESSION_PARAMS } from './filter-query.ts'
import { MAX_SEEDS, pickNames, type SeedPick } from './seed-tiles.ts'

export type RequestGuide = {
  lists: Parameters<typeof offered>[0]
  moods: string[]
  sliders: Slider[]
}

/** The request as she leaves it. `found` has the names of what is on and no
 * list has: a film, a person, a saga, a tag. */
export type AskDraft = {
  filters: Filters
  found: readonly Found[]
}

/** A title's has the cover it was found with too: the tiles that suggest a
 * Parecido com may not have the title (#3759). */
type Found = Option & Pick<SeedPick, 'poster'>

/** The current request of a Sessão, as Editar o pedido reads it (#2980):
 * the form's fields, and the names of the values the guide does not list. */
export type AskedRequest = {
  version: number
  fields: Record<string, string[]>
  labels: Record<string, string>
  /** The covers of the titles; an older server sends none. */
  posters?: Record<string, string>
  words?: string
}

const BY = 'de:'

/** The fields that hold a list of values; a comma in another is hers. */
const LISTS: ReadonlySet<string> = new Set([
  ...LIST_GROUPS.flatMap((name) => Object.values(SESSION_PARAMS[name])),
  'climas',
  'oferta',
  'servico',
  'tags',
])

/** The draft the screen starts with, for the request `asked`. */
export function draftOf({
  fields,
  labels,
  posters = {},
}: AskedRequest): AskDraft {
  const filters: Filters = {}
  for (const [name, values] of Object.entries(fields))
    if (values.length > 0) filters[name] = values.join(',')
  if (filters.servico) filters[ONLY_OURS_FIELD] = 'sim'
  return {
    filters,
    found: Object.entries(labels).map(([value, label]) => ({
      value,
      label,
      poster: posters[value],
    })),
  }
}

/** What a Nova Sessão parecida starts with, from the page of `title`. */
export const similarDraft = (title: {
  id: string
  title: string
  poster?: string | null
  kind?: 'film' | 'show' | null
  anime?: boolean | null
}): AskDraft => {
  const { id, title: label, poster, kind, anime } = title
  return {
    filters: {
      parecido: id,
      ...((kind === 'show' || anime) &&
        kindFields({ kind: kind ?? 'film', anime: !!anime })),
    },
    found: [{ value: id, label, poster }],
  }
}

/** What O que assistir? starts with from the page of a person (#4518). */
export const personDraft = (id: string, name: string): AskDraft => ({
  filters: { [SESSION_PARAMS.people.include]: id },
  found: [{ value: id, label: name }],
})

/** The kind the request asks. */
export const askedKind = ({ tipo, anime }: Filters): AskedKind =>
  kindOfFields(tipo, anime)

/** The fields as the server reads them. */
export function guideFields({ filters }: AskDraft) {
  const fields: Record<string, string[]> = {}
  for (const [name, value] of Object.entries(filters))
    if (value) fields[name] = LISTS.has(name) ? value.split(',') : [value]
  // Off, the services wait on its page and do not go.
  if (!fields[ONLY_OURS_FIELD]) delete fields.servico
  if (filters.regra?.startsWith(BY)) {
    fields.de = [filters.regra.slice(BY.length)]
    fields.regra = ['de']
  }
  return fields
}

/** The kinds of list a search finds, by its field on Explorar. */
const LOOKUPS: Readonly<Record<string, string>> = {
  tags: GALLERY_PARAMS.tags.include,
  ...Object.fromEntries(
    (['people', 'sagas', 'studios', 'composers', 'tags'] as const).map(
      (name) => [SESSION_PARAMS[name].include, GALLERY_PARAMS[name].include],
    ),
  ),
}

/** The field a search of `key` asks for. */
export const lookupField = (key: string) => LOOKUPS[key] ?? key

type ListName = (typeof LIST_GROUPS)[number]

const one = (value: string | number, label: string): Option => ({
  value: String(value),
  label,
})

/** Every filter of the request that is chosen among values: the lists of
 * Explorar under the request's own fields, and the ones of one choice. */
export function askGroups(guide: RequestGuide) {
  const menu = offered(guide.lists)
  const listOf = (name: ListName, title = LIST_FILTERS.groups[name]): Group => {
    const { include, exclude } = SESSION_PARAMS[name]
    return {
      key: include,
      title,
      exclude,
      options: menu[name],
      ...(LOOKUPS[include] && { lookup: true }),
      ...(isOrigin(name) && { letters: true }),
    }
  }
  const { exclude: _, ...services } = listOf('services', ADJUST.services)
  return {
    genres: listOf('genres'),
    decades: listOf('decades'),
    origin: ORIGIN_GROUPS.map((name) => listOf(name)),
    people: listOf('people', ADJUST.people),
    /** The tags that pull the order. */
    tags: {
      key: 'tags',
      title: TAG_PICKER.label,
      many: true,
      lookup: true,
      options: menu.tags,
    } satisfies Group,
    onlyTags: listOf('tags'),
    /** Only marked: a service is never taken out here. */
    services: { ...services, many: true } satisfies Group,
    /** What Só o que temos counts. */
    ours: {
      key: 'servico',
      title: ONLY_OURS_WORDS.picker,
      many: true,
      options: menu.services,
    } satisfies Group,
    offers: {
      key: 'oferta',
      title: OFFER_WORDS.offers,
      options: Object.entries(OFFER_WORDS.offerNames).map(([value, label]) =>
        one(value, label),
      ),
    } satisfies Group,
    minRating: {
      key: 'nota-minima',
      title: REQUEST_FIELDS.minRating,
      options: MIN_RATINGS.map((n) =>
        one(n, REQUEST_FIELDS.minRatingChoice(n)),
      ),
    } satisfies Group,
    minVotes: {
      key: 'votos-minimos',
      title: REQUEST_FIELDS.minVotes,
      options: MIN_VOTES.map((n) => one(n, REQUEST_FIELDS.minVotesChoice(n))),
    } satisfies Group,
    ageRating: {
      key: 'classificacao',
      title: OFFER_WORDS.ageRating,
      options: GALLERY_AGE_RATINGS.map((badge) =>
        one(badge, OFFER_WORDS.ageRatingOf(String(badge))),
      ),
    } satisfies Group,
  }
}

export type AskGroups = ReturnType<typeof askGroups>

const listIn = (filters: Filters, name: string) =>
  filters[name]?.split(',') ?? []

/** The filters with `values` in the field `name`; none takes it off. */
export function withField(
  filters: Filters,
  name: string,
  values: string | readonly string[] | undefined,
): Filters {
  const { [name]: _, ...rest } = filters
  const value = typeof values === 'string' ? values : values?.join(',')
  return value ? { ...rest, [name]: value } : rest
}

/** Where an on or off field of the request stands. "Só o que ninguém viu"
 * comes on, and its field says when it is off (#996). */
export const isOn = (filters: Filters, name: string) =>
  (filters[name] === 'sim') !== (name === UNSEEN_SHOWN)

export const flipped = (filters: Filters, name: string) =>
  withField(filters, name, filters[name] ? undefined : 'sim')

/** A value of a list turned on or off. */
const turned = (values: readonly string[], value: string) =>
  values.includes(value)
    ? values.filter((each) => each !== value)
    : [...values, value]

/** A press on a value of `group`. The offers go with the services of the
 * request, which Explorar keeps in another field. */
export function pressed(filters: Filters, group: Group, value: string) {
  if (group.key === 'oferta')
    return withField(
      filters,
      'oferta',
      turned(listIn(filters, 'oferta'), value),
    )
  return withField(pick(filters, group, value), 'oferta', filters.oferta)
}

/** The offers as they are marked: none shows none, and the default counts. */
export const offerValues = (group: Group, filters: Filters): FacetValue[] => {
  const on = listIn(filters, group.key)
  return group.options.map((option) => ({
    ...option,
    state: on.includes(option.value) ? 'include' : 'none',
  }))
}

const MOODS = SESSION_PARAMS.moods

const moodState = (filters: Filters, mood: string): TriState =>
  listIn(filters, MOODS.exclude).includes(mood)
    ? 'exclude'
    : ['climas', MOODS.include].some((name) =>
          listIn(filters, name).includes(mood),
        )
      ? 'include'
      : 'none'

/** The Climas with a chip, and any the request has on (a slider's step). */
export function moodValues(guide: RequestGuide, filters: Filters) {
  const chips = chipMoods(guide.sliders, guide.moods)
  const asked = ['climas', MOODS.include, MOODS.exclude].flatMap((name) =>
    listIn(filters, name),
  )
  return [...new Set([...chips, ...asked])].map((mood) => ({
    value: mood,
    label: mood,
    state: moodState(filters, mood),
  }))
}

/** "Só esses climas": on while one of them is kept alone. */
export const onlyMoodsOn = (filters: Filters) => !!filters[MOODS.include]

/** The Climas that pull are the only ones, or no longer. */
export const withOnlyMoods = (filters: Filters, only: boolean) => {
  const kept = listIn(filters, MOODS.include)
  const pulled = [...new Set([...listIn(filters, 'climas'), ...kept])]
  return withField(
    withField(filters, 'climas', pulled),
    MOODS.include,
    only ? pulled : undefined,
  )
}

/** A press on a Clima: it pulls, then it is out, then neither; one the
 * lists do not have cannot be out. */
export function pressMood(guide: RequestGuide, filters: Filters, mood: string) {
  let to = nextTriState(moodState(filters, mood))
  if (to === 'exclude' && !guide.lists.moods.includes(mood)) to = 'none'
  const only = onlyMoodsOn(filters)
  const without = (name: string) =>
    listIn(filters, name).filter((each) => each !== mood)
  let next = filters
  for (const name of ['climas', MOODS.include, MOODS.exclude])
    next = withField(next, name, without(name))
  if (to === 'include') {
    next = withField(next, 'climas', [...without('climas'), mood])
    if (only || onlyMoodsOn(next)) next = withOnlyMoods(next, true)
  }
  if (to === 'exclude')
    next = withField(next, MOODS.exclude, [...without(MOODS.exclude), mood])
  return next
}

/** The films of Parecido com, with their names and covers. */
export const similarOf = ({ filters, found }: AskDraft) =>
  listIn(filters, 'parecido').map((id): SeedPick => {
    const { label, poster } = found.find(({ value }) => value === id) ?? {}
    return { id, label, poster }
  })

/** A film taken for Parecido com, or taken off; at the most, only off. */
export function pressSeed(
  { filters, found }: AskDraft,
  { id, label, poster }: SeedPick & { label: string },
  max = MAX_SEEDS,
): AskDraft {
  const chosen = listIn(filters, 'parecido')
  const next = turned(chosen, id)
  if (next.length > Math.max(max, chosen.length)) return { filters, found }
  return {
    filters: withField(filters, 'parecido', next),
    found: [
      ...found.filter(({ value }) => value !== id),
      { value: id, label, poster },
    ],
  }
}

/** The Painel's sliders with a step each, for a list of the size asked; the
 * Época is Década's (#1531). */
export const panelOf = (guide: RequestGuide, filters: Filters) =>
  withListSize(guide.sliders, listSizeOf(filters.quantos)).filter(
    ({ name }) => name !== 'era',
  )

const stepField = (slider: Pick<Slider, 'name'>) => 'painel-' + slider.name

export const stepOf = (filters: Filters, slider: Slider) =>
  Number(filters[stepField(slider)] ?? slider.defaultStep)

/** The step of a slider; its default leaves the request without it. */
export const withStep = (filters: Filters, slider: Slider, step: number) =>
  withField(
    filters,
    stepField(slider),
    step === slider.defaultStep ? undefined : String(step),
  )

/** The Regra as one choice: the default, the average, or whose taste. */
export const ruleOptions = (people: readonly Option[]): Option[] => [
  one('padrao', REQUEST_FIELDS.rules.padrao),
  one('media', REQUEST_FIELDS.rules.media),
  ...people.map(({ value, label }) =>
    one(BY + value, REQUEST_FIELDS.byOne(label)),
  ),
]

/** The filters once `person` is out: hers cannot be the taste that rules. */
export const withoutTaste = (filters: Filters, person: string) =>
  filters.regra === BY + person
    ? withField(filters, 'regra', undefined)
    : filters

/** A row's page of lists under one search. */
export const listsPage = (
  key: keyof typeof ASK_FILM.rows | 'genero' | 'parecido',
  groups: readonly Group[],
  search: string | null,
): FilterPage => ({
  key,
  title: { ...ASK_FILM.lines, ...ASK_FILM.rows }[key],
  groups,
  search,
})

/** The name of a value: the list's, or what a search found. */
const labelIn = (guide: RequestGuide, found: readonly Option[]) => {
  const menu = offered(guide.lists)
  return (group: string, value: string) =>
    optionOf([...(menu[group as ListName] ?? []), ...found], value)?.label ??
    null
}

/** The request in words: the line by Recomendar and what each row holds, as
 * the site says them (`ask-lines.ts`). */
export function saidOf(
  guide: RequestGuide,
  draft: AskDraft,
  words: string,
  preset?: string,
) {
  const { filters, found } = draft
  const fields: Fields = {
    ...guideFields(draft),
    [UNSEEN_SHOWN]: ['sim'],
    ...(isOn(filters, UNSEEN_SHOWN) && { 'sem-ja-visto': ['sim'] }),
    pedido: [words],
  }
  const label = labelIn(guide, found)
  const sliders = panelOf(guide, filters)
  const steps = movedSteps(
    sliders,
    Object.fromEntries(
      sliders.map((slider) => [slider.name, stepOf(filters, slider)]),
    ),
  )
  const tags = listIn(filters, 'tags').map((tag) => label('tags', tag) ?? tag)
  return {
    request: requestLine(fields, {
      steps,
      tags,
      similar: pickNames(similarOf(draft)),
      label,
    }),
    rows: askRowLines(fields, { label, panel: steps, tags, preset }),
  }
}
