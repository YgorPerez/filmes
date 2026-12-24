// What the request says in words (#1531, #2956, #3191): the line by
// Recomendar, what each row of O que assistir? holds and the Painel's steps,
// read from the form's fields by name, once for the site, the phone and the
// TV (#3192). Client-safe.
import {
  ADJUST,
  DEFAULT_OFFERS,
  DEFAULT_SIZE,
  OFFER_WORDS,
  PANEL_WORDS,
  PRESENT_CHILD,
  REQUEST_FIELDS,
  UNSEEN_SHOWN,
} from './ask-fields.ts'
import {
  ASK_ROWS,
  kindLine,
  kindOfFields,
  timeOf,
  type AskRow,
} from './ask-words.ts'
import { ORIGIN_GROUPS } from './filter-fields.ts'
import { LIST_FILTERS } from './filter-options.ts'
import { listStateOf, SESSION_PARAMS } from './filter-query.ts'
import { SEED_GRID } from './seed-tiles.ts'
import { capitalized } from './stats-words.ts'
import { listed } from './words.ts'

const { night } = REQUEST_FIELDS

/** The form's fields by name, each a list of values. */
export type Fields = Readonly<Record<string, readonly string[] | undefined>>

const text = (data: Fields, name: string) => data[name]?.[0]?.trim() ?? ''
const has = (data: Fields, name: string) => (data[name]?.length ?? 0) > 0

/** The words of a list field ("assustador, tenso"). */
const wordsIn = (data: Fields, name: string) =>
  text(data, name)
    .split(',')
    .map((word) => word.trim())
    .filter((word) => word !== '')

const said = (items: readonly (string | null | undefined | false)[]) =>
  items.filter((item): item is string => !!item)

const short = (decade: number) =>
  decade < 2000 ? String(decade).slice(2) : String(decade)

/** The decades as the summary says them: "anos 80", "anos 80 e 90",
 * "anos 70, 80 e 2000"; null with none. */
export function decadesLine(decades: readonly number[]): string | null {
  const sorted = [...decades].sort((a, b) => a - b)
  if (sorted.length === 0) return null
  if (sorted.length === 1) return LIST_FILTERS.decadeOf(sorted[0]!)
  return `anos ${listed(sorted.map(short))}`
}

/** "até 2h", "pelo menos 1h30" (#540), "de 1h30 a 2h"; null with no
 * minutes. */
export const durationOf = (max: number | undefined, min?: number) => {
  const [most, least] = [timeOf(max), timeOf(min)]
  if (most && least) return `de ${least} a ${most}`
  if (least) return `pelo menos ${least}`
  return most && `até ${most}`
}

/** A slider of the Painel. */
export type Slider = {
  readonly name: string
  readonly label: string
  readonly defaultStep: number
  readonly steps: readonly { readonly label: string; readonly value?: number }[]
}

/** The label of each slider's step off its default ("Desconhecido"), in
 * the Painel's order. */
export function movedSteps(
  sliders: readonly Slider[],
  steps: Readonly<Record<string, number>> | undefined,
): string[] {
  return sliders.flatMap((slider) => {
    const step = steps?.[slider.name] ?? slider.defaultStep
    const label = slider.steps[step - 1]?.label
    return step === slider.defaultStep || label === undefined
      ? []
      : [capitalized(label)]
  })
}

/** The Climas with a chip: every one but those a slider has as a step. */
export const chipMoods = (
  sliders: readonly Slider[],
  moods: readonly string[],
) => {
  const steps = new Set(
    sliders.flatMap((slider) => slider.steps.map((step) => step.label)),
  )
  return moods.filter((mood) => !steps.has(mood))
}

/** The films a request asks for: "Quantos títulos", or the default. */
export function listSizeOf(count: string | undefined): number {
  const asked = Number(count)
  return Number.isInteger(asked) && asked > 0 ? asked : DEFAULT_SIZE
}

/** The sliders with the discovery's steps said for a list of `size`. */
export function withListSize<S extends Slider>(
  sliders: readonly S[],
  size: number,
): S[] {
  return sliders.map((slider) =>
    slider.name !== 'discovery'
      ? slider
      : {
          ...slider,
          steps: slider.steps.map((step, i) => {
            if (!step.value) return step
            const bets =
              i + 1 === slider.defaultStep
                ? 1
                : Math.floor(step.value * size + 0.5)
            return {
              ...step,
              label: PANEL_WORDS.risk(Math.min(bets, size), size),
            }
          }),
        },
  )
}

/** A filter's value by its group's name, or null when the page does not
 * have it (a person a search found). */
export type FilterLabel = (group: string, value: string) => string | null

/** The list filters of the groups `wanted` says, each one named, as the
 * chips say it ("Drama", "sem Terror"), when `label` knows it (#1239), and
 * the rest counted. */
function filtersIn(
  data: Fields,
  wanted: (group: string) => boolean,
  label: FilterLabel | undefined,
): string[] {
  const names = Object.entries(listStateOf(data, SESSION_PARAMS))
    .filter(([group]) => wanted(group))
    .flatMap(([group, values]) =>
      Object.entries(values).map(([value, state]) => {
        const name = label?.(group, value) ?? null
        return name && state === 'exclude' ? ADJUST.excluded(name) : name
      }),
    )
  const unnamed = names.filter((name) => name === null).length
  return said([...names, unnamed > 0 && night.filters(unnamed)])
}

/** The Galeria's filters of the request (#1531), each as the night says it,
 * or null: the offers that count with a service, "Os 250 de maior nota" and
 * the "Classificação indicativa". */
function galleryParts(data: Fields) {
  const offers = data.oferta ?? []
  const service = has(data, SESSION_PARAMS.services.include)
  const plain =
    !service || offers.length === 0 || offers.join() === DEFAULT_OFFERS
  const rating = text(data, 'classificacao')
  return {
    offers: plain ? null : OFFER_WORDS.offersLine(offers),
    topRated: text(data, 'maior-nota') === 'sim' && OFFER_WORDS.topRatedLine,
    ageRating: rating !== '' && OFFER_WORDS.ageRatingLine(rating),
  }
}

const yearsOf = (data: Fields) => {
  const year = (name: string) =>
    text(data, name) === '' ? null : Number(text(data, name))
  const [since, until] = [year('desde'), year('ate')]
  return since === null && until === null ? null : night.years(since, until)
}

const childOf = (data: Fields) => {
  const child = text(data, 'crianca') || text(data, PRESENT_CHILD)
  return child !== '' && night.child(child)
}

const ratingOf = (data: Fields) => {
  const rating = text(data, 'nota-minima')
  return rating !== '' && night.minRating(Number(rating))
}

const votesOf = (data: Fields) => {
  const votes = text(data, 'votos-minimos')
  return votes !== '' && night.minVotes(Number(votes))
}

const triggersOf = (data: Fields) => {
  const triggers = wordsIn(data, 'gatilhos')
  return triggers.length > 0 && night.triggers(triggers)
}

const seenToo = (data: Fields) =>
  has(data, UNSEEN_SHOWN) && text(data, 'sem-ja-visto') !== 'sim'

/** The Restrições the form asks for so far, as the Cartaz's label says
 * them (#272), each one named (#1103); the filters named by `label`, or
 * counted. */
function limitsOf(data: Fields, label: FilterLabel | undefined): string[] {
  const noMoods = data['sem-climas'] ?? []
  const onlyMoods = data['so-climas'] ?? []
  const language = text(data, 'idioma')
  return said([
    ratingOf(data),
    onlyMoods.length > 0 && night.onlyMoods(onlyMoods),
    noMoods.length > 0 && night.noMoods(noMoods),
    has(data, 'sem-lento') && night.noSlow,
    has(data, 'sem-violencia') && night.noViolence,
    has(data, 'sem-tristeza') && night.noSad,
    seenToo(data) && night.seenToo,
    has(data, 'so-das-listas') && night.watchlistOnly,
    text(data, 'so-o-que-temos') === 'sim' && night.onlyOurs,
    childOf(data),
    yearsOf(data),
    language !== '' && night.language(language),
    triggersOf(data),
    votesOf(data),
    ...Object.values(galleryParts(data)),
    ...filtersIn(data, (group) => group !== 'moods', label),
  ])
}

/** The count, the Regra and the Série na ordem off their defaults. */
function choicesOf(data: Fields): string[] {
  const count = Number(text(data, 'quantos'))
  const { rules, seriesOrders } = ADJUST
  return said([
    count > 0 && count !== DEFAULT_SIZE && ADJUST.listOf(count),
    rules[text(data, 'regra') as keyof typeof rules],
    seriesOrders[text(data, 'serie') as keyof typeof seriesOrders],
  ])
}

/** What the night line says besides the form's own fields: the Painel's
 * steps and tags and the films of "Parecido com" (#1166). */
export type NightExtras = {
  steps: readonly string[]
  tags: readonly string[]
  similar: readonly string[]
  /** The list filters' names (#1239); without it, they are counted. */
  label?: FilterLabel
}

/** The kind the form asks. */
export const kindIn = (data: Fields) =>
  kindOfFields(text(data, 'tipo'), text(data, 'anime'))

/** "série", "anime, filme"; null for films, the default. */
const kindSaid = (data: Fields) => {
  const asked = kindIn(data)
  return asked.kind || asked.anime ? kindLine(asked).toLowerCase() : null
}

/** Who the night is for: "Só você", "Para Iara", "Para vocês dois"; null
 * with nobody. `alone` is the one present, or whether she is who asks. */
export const forWhom = (count: number, alone: string | true | undefined) => {
  if (count > 1) return REQUEST_FIELDS.together(count)
  if (count === 0 || alone === undefined) return null
  return alone === true ? REQUEST_FIELDS.alone : REQUEST_FIELDS.forOne(alone)
}

/** What the form asks besides who: the kind, the Climas (on the page
 * since #933), the duration, the Painel and the tags off their default and the
 * Restrições, as the request line would say them. */
export const requestLine = (data: Fields, extras: NightExtras): string[] =>
  said([
    kindSaid(data),
    ...(data.climas ?? []),
    durationOf(
      Number(text(data, 'duracao')),
      Number(text(data, 'duracao-min')),
    ),
    ...extras.steps,
    ...extras.tags,
    extras.similar.length > 0 && SEED_GRID.summary(extras.similar),
    ...limitsOf(data, extras.label),
    ...choicesOf(data),
  ])

/** What the rows' lines need besides the form. */
export type RowContext = {
  label?: FilterLabel
  /** The Painel's steps off their default, as the bar says them. */
  panel?: readonly string[]
  /** The tag picker's chips, as the bar says them. */
  tags?: readonly string[]
  /** The Programa that filled the request, while it still holds. */
  preset?: string
}

function limitsLine(data: Fields): string[] {
  return said([
    // On by default, and named when on (#1556): the line never says
    // "tanto faz" with a chip on.
    has(data, UNSEEN_SHOWN) && (seenToo(data) ? night.seenToo : night.unseen),
    has(data, 'sem-tristeza') && night.noSad,
    has(data, 'sem-lento') && night.noSlow,
    has(data, 'sem-violencia') && night.noViolence,
    childOf(data),
    ratingOf(data),
    votesOf(data),
    triggersOf(data),
    has(data, 'so-das-listas') && night.watchlistOnly,
    durationOf(undefined, Number(text(data, 'duracao-min'))),
  ])
}

/** Época, origem e prêmios: the decades and years, country, language, prize,
 * curated list, saga, credits, the top 250 and the Classificação indicativa. */
function originLine(data: Fields, label: FilterLabel | undefined): string[] {
  const { topRated, ageRating } = galleryParts(data)
  const decades = Object.entries(
    listStateOf(data, SESSION_PARAMS).decades ?? {},
  )
  const origin: readonly string[] = ORIGIN_GROUPS
  return said([
    decadesLine(
      decades.flatMap(([decade, side]) =>
        side === 'include' ? [Number(decade)] : [],
      ),
    ),
    ...decades.map(
      ([decade, side]) =>
        side === 'exclude' &&
        ADJUST.excluded(LIST_FILTERS.decadeOf(Number(decade))),
    ),
    yearsOf(data),
    ...filtersIn(data, (group) => origin.includes(group), label),
    topRated,
    ageRating,
  ])
}

/** The rows of O que assistir? and Editar o pedido (#2956, #3191): what each
 * holds, null with nothing set in it. "Só o que ninguém viu" comes on,
 * so it is said; the shortest time is a limit here. */
export function askRowLines(
  data: Fields,
  { label, panel = [], tags = [], preset }: RowContext,
): Record<AskRow, string | null> {
  const words = text(data, 'pedido')
  const items: Record<AskRow, readonly string[]> = {
    limites: limitsLine(data),
    origem: originLine(data, label),
    tags: [
      ...new Set([
        ...tags,
        ...filtersIn(data, (group) => group === 'tags', label),
      ]),
    ],
    ajuste: [...panel, ...choicesOf(data)],
    frase: said([words && `“${words}”`, preset]),
  }
  return Object.fromEntries(
    ASK_ROWS.map((row) => [row, items[row].join(' · ') || null]),
  ) as Record<AskRow, string | null>
}
