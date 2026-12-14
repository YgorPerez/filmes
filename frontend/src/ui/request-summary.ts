import { SESSIONS } from './session-actions'
import {
  ADJUST,
  limitsOf,
  type FilterLabel,
  SEED_GRID,
  galleryParts,
} from './request-limits'
import { durationOf } from './preset-summary'
import {
  STEPS,
  type Step,
  type StepScreenId,
  PRESENT_CHILD,
  UNSEEN_SHOWN,
} from '#/content/session-request'
import {
  ORIGIN_GROUPS,
  SESSION_PARAMS,
  fieldsOf,
  listStateOf,
} from '#/content/list-filter-params'
import { LIST_FILTERS } from './list-filter-groups'
import { activeFilters } from './ds/filter-state'
import { decadesLine } from './decade-choice'
import { REQUEST_STEPS } from './request-step-events'

// What the request's form says in words: the pieces of the night line by
// Recomendar and of the summary, read from the form's data.

/** The count, the Regra and the Série na ordem off their defaults. */
function choicesOf(data: FormData): string[] {
  const text = (name: string) => {
    const value = data.get(name)
    return typeof value === 'string' ? value.trim() : ''
  }
  const count = Number(text('quantos'))
  const rule = text('regra') as keyof typeof ADJUST.rules
  const series = text('serie') as keyof typeof ADJUST.seriesOrders
  return [
    count > 0 ? ADJUST.listOf(count) : null,
    ADJUST.rules[rule] ?? null,
    ADJUST.seriesOrders[series] ?? null,
  ].filter((item): item is string => item !== null)
}

/** Where a section of the steps lands: its id. */
export const ADJUST_IDS = {
  similar: 'ajustar-parecido',
  constraints: 'ajustar-restricoes',
} as const

/** The Presentes the form holds: the chips marked, and never the select
 * of "Chamar mais alguém" left on "Escolha" (#1156). */
export const presentOf = (data: FormData) =>
  data
    .getAll('presentes')
    .map(String)
    .filter((slug) => slug !== '')

/** What the night line says besides the form's own fields: the Painel's
 * steps and tags and the films of "Parecido com", which live in the page's
 * state (#1166). */
export type NightExtras = {
  steps: readonly string[]
  tags: readonly string[]
  similar: readonly string[]
  /** The list filters' names (#1239); without it, they are counted. */
  label?: FilterLabel
}

/** What the form asks besides who: the kind, the Climas (on the page
 * since #933), the duration, the Painel and the tags off their default and the
 * Restrições, as the shelf label would say them. */
export function requestOf(data: FormData, extras: NightExtras): string[] {
  return [
    data.get('tipo') === 'serie' ? SESSIONS.form.night.show : null,
    ...data.getAll('climas').map(String),
    durationOf(Number(data.get('duracao')), Number(data.get('duracao-min'))),
    ...extras.steps,
    ...extras.tags,
    extras.similar.length > 0 ? SEED_GRID.summary(extras.similar) : null,
    ...limitsOf(data, extras.label ? { label: extras.label } : {}),
    ...choicesOf(data),
  ].filter((item): item is string => item !== null)
}

// Pedir filme step by step (#1480, map #1209): the request's form as twelve
// questions, one per screen, then the summary, a line per step (#1531,
// map #1503: every Galeria filter but the order has a step, and there
// is no Ajustar). The steps
// are only where a field shows: every field is still the one form's, under
// the name it always posted, so the summary of Editar o pedido (#1481)
// reads the same lines from its own form.

export {
  STEPS,
  isStepScreen,
  type Step,
  type StepScreenId,
} from '#/content/session-request'

/** The screen after `screen`, and the one before; null at either end. */
export const nextOf = (screen: StepScreenId): StepScreenId | null =>
  screen === 'resumo' ? null : (STEPS[STEPS.indexOf(screen) + 1] ?? 'resumo')

export const previousOf = (screen: StepScreenId): StepScreenId | null =>
  screen === 'resumo'
    ? STEPS[STEPS.length - 1]
    : (STEPS[STEPS.indexOf(screen) - 1] ?? null)

/** What the summary needs besides the form: the names of the Pessoas,
 * the services, the films of the Parecido and the people's labels. */
type StepContext = {
  people: readonly { person: string; name: string; owner?: boolean }[]
  services: readonly { id: number; name: string | null }[]
  /** The services of the Casa the form was filled from, by name. */
  householdServices?: readonly string[]
  similar: readonly string[]
  label?: FilterLabel
  /** The Painel's steps off their default, as the bar says them. */
  panel?: readonly string[]
  /** The tag picker's chips, as the bar says them. */
  tags?: readonly string[]
}

const text = (data: FormData, name: string) => {
  const value = data.get(name)
  return typeof value === 'string' ? value.trim() : ''
}

function whoOf(data: FormData, context: StepContext): string | null {
  const names = presentOf(data).map((slug) => {
    const person = context.people.find((p) => p.person === slug)
    return person?.owner ? REQUEST_STEPS.you : (person?.name ?? slug)
  })
  return names.length === 0 ? null : REQUEST_STEPS.people(names)
}

/** The list filters of `groups` as the Galeria names them ("Drama",
 * "sem Terror"); the ones the page has no name for, counted. */
function filtersIn(
  data: FormData,
  groups: readonly string[],
  context: StepContext,
): string[] {
  const wanted = new Set(groups)
  const on = activeFilters(listStateOf(fieldsOf(data), SESSION_PARAMS)).filter(
    (filter) => wanted.has(filter.group),
  )
  const named: string[] = []
  let unnamed = 0
  for (const filter of on) {
    const name = context.label?.(filter.group, filter.value) ?? null
    if (name === null) unnamed += 1
    else if (filter.group === 'moods')
      // The Clima step's words (#1556): "só leve", "nada de assustador".
      named.push(LIST_FILTERS.sessionMoodOf(name, filter.state))
    else named.push(filter.state === 'exclude' ? ADJUST.excluded(name) : name)
  }
  return unnamed > 0 ? [...named, SESSIONS.form.night.filters(unnamed)] : named
}

/** Clima: the Climas that puxam, or "só leve e pra rir" with "Só esses
 * climas" on (#1580), then each nada de. */
function climaLine(data: FormData): string[] {
  const sides = listStateOf(fieldsOf(data), SESSION_PARAMS).moods ?? {}
  const of = (side: 'include' | 'exclude') =>
    Object.entries(sides)
      .filter(([, said]) => said === side)
      .map(([mood]) => mood)
  const only = of('include')
  const onlySet = new Set(only)
  const pulled = [...new Set(data.getAll('climas').map(String))].filter(
    (mood) => !onlySet.has(mood),
  )
  return [
    ...(only.length > 0 ? [REQUEST_STEPS.clima.onlyLine(only)] : []),
    ...pulled,
    ...of('exclude').map((mood) => LIST_FILTERS.sessionMoodOf(mood, 'exclude')),
  ]
}

function whereOf(data: FormData, context: StepContext): string[] {
  const streaming = filtersIn(data, ['services'], context)
  const { offers } = galleryParts(data)
  const extra = offers === null ? [] : [offers]
  if (data.get('so-o-que-temos') !== 'sim') return [...streaming, ...extra]
  const chosen = data.getAll('servico').map(Number)
  const names =
    context.householdServices ??
    chosen.map(
      (id) => context.services.find((s) => s.id === id)?.name ?? String(id),
    )
  return [REQUEST_STEPS.where(names), ...streaming, ...extra]
}

function limitsLine(data: FormData): string[] {
  const { night } = SESSIONS.form
  const child = text(data, 'crianca') || text(data, PRESENT_CHILD)
  const rating = text(data, 'nota-minima')
  const votes = text(data, 'votos-minimos')
  const triggers = text(data, 'gatilhos')
    .split(',')
    .map((t) => t.trim())
    .filter((t) => t !== '')
  const unseen = data.get('sem-ja-visto') === 'sim'
  return [
    // On by default, and named when on (#1556): the line never says
    // "tanto faz" with a chip on.
    data.has(UNSEEN_SHOWN) ? (unseen ? night.unseen : night.seenToo) : null,
    data.has('sem-tristeza') ? night.noSad : null,
    data.has('sem-lento') ? night.noSlow : null,
    data.has('sem-violencia') ? night.noViolence : null,
    child === '' ? null : night.child(child),
    rating === '' ? null : night.minRating(Number(rating)),
    votes === '' ? null : night.minVotes(Number(votes)),
    triggers.length > 0 ? night.triggers(triggers) : null,
    data.has('so-das-listas') ? night.watchlistOnly : null,
  ].filter((item): item is string => item !== null)
}

/** Gênero e época: the genres, the decades and the years. */
function eraLine(data: FormData, context: StepContext): string[] {
  const year = (name: string) =>
    text(data, name) === '' ? null : Number(text(data, name))
  const [since, until] = [year('desde'), year('ate')]
  const state = listStateOf(fieldsOf(data), SESSION_PARAMS)
  const decades = Object.entries(state.decades ?? {})
    .filter(([, side]) => side === 'include')
    .map(([decade]) => Number(decade))
  const excluded = Object.entries(state.decades ?? {})
    .filter(([, side]) => side === 'exclude')
    .map(([decade]) => ADJUST.excluded(REQUEST_STEPS.decade(Number(decade))))
  return [
    ...filtersIn(data, ['genres'], context),
    decadesLine(decades),
    ...excluded,
    since === null && until === null
      ? null
      : SESSIONS.form.night.years(since, until),
  ].filter((item): item is string => item !== null)
}

export { ORIGIN_GROUPS }

/** Origem e prêmios: country, language, prize, curated list, saga, credits,
 * the top 250 and the Classificação indicativa. */
function originLine(data: FormData, context: StepContext): string[] {
  const { topRated, ageRating } = galleryParts(data)
  return [
    ...filtersIn(data, ORIGIN_GROUPS, context),
    ...[topRated, ageRating].filter((line) => line !== null),
  ]
}

function similarLine(data: FormData, context: StepContext): string[] {
  const people = data.getAll('com').map(String)
  const named = people.map((id) => context.label?.('people', id) ?? null)
  const known = named.filter((name): name is string => name !== null)
  const unknown = named.length - known.length
  return [
    context.similar.length > 0 ? SEED_GRID.summary(context.similar) : null,
    ...known.map((name) => `com ${name}`),
    unknown > 0 ? REQUEST_STEPS.withPeople(unknown) : null,
  ].filter((item): item is string => item !== null)
}

/** Each step's line in the summary, as the form holds it: what was asked,
 * or null when the step was left as "tanto faz". */
export function stepLines(
  data: FormData,
  context: StepContext,
): Record<Step, string | null> {
  const joined = (items: readonly string[]) =>
    items.length === 0 ? null : items.join(' · ')
  return {
    quem: whoOf(data, context),
    tipo: SESSIONS.form.kinds[data.get('tipo') === 'serie' ? 'serie' : 'filme'],
    clima: joined(climaLine(data)),
    parecido: joined(similarLine(data, context)),
    onde: joined(whereOf(data, context)),
    tempo:
      durationOf(
        Number(data.get('duracao')),
        Number(data.get('duracao-min')),
      ) || null,
    limites: joined(limitsLine(data)),
    genero: joined(eraLine(data, context)),
    origem: joined(originLine(data, context)),
    tags: joined([
      ...(context.tags ?? []),
      ...filtersIn(data, ['tags'], context).filter((tag) =>
        tag.startsWith(ADJUST.excluded('')),
      ),
    ]),
    painel: joined(context.panel ?? []),
    grupo: joined(choicesOf(data)),
  }
}

/** The step of the field a refusal is about, so the form comes back on
 * it; the summary for the rest (a Programa, the engine). */
const REFUSAL_STEPS: Readonly<Record<string, Step>> = {
  frase: 'quem',
  'frase-longa': 'quem',
  presentes: 'quem',
  pessoa: 'quem',
  duracao: 'tempo',
  'duracao-min': 'tempo',
  anos: 'genero',
  de: 'grupo',
  quantos: 'grupo',
  crianca: 'limites',
  nota: 'limites',
  votos: 'limites',
  servicos: 'onde',
  parecido: 'parecido',
  com: 'parecido',
}

export const refusalStep = (refusal: string): StepScreenId =>
  REFUSAL_STEPS[refusal] ?? 'resumo'
