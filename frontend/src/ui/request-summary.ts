import { SESSIONS } from './sessions.copy'
import { ADJUST } from './adjust.copy'
import { durationOf } from './preset-summary'
import { limitsOf, type FilterLabel } from './request-limits'
import { SEED_GRID } from './seed-grid.copy'

// What the request's form says in words: the pieces of the night line by
// Recomendar and of the "Ajustar" count, read from the form's data.

/** The count, the Regra and the Série na ordem off their defaults. */
export function choicesOf(data: FormData): string[] {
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

/** The sections the jump row names, in the sheet's order. */
export const JUMPS = [
  'panel',
  'filters',
  'similar',
  'people',
  'constraints',
] as const

/** Where each lands: the section's id (the people's group is a filter
 * group, named by its heading). */
export const ADJUST_IDS = {
  panel: 'ajustar-painel',
  filters: 'ajustar-filtros',
  similar: 'ajustar-parecido',
  people: 'filtro-people',
  constraints: 'ajustar-restricoes',
} as const satisfies Record<(typeof JUMPS)[number], string>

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
 * since #933), the duration, what "Ajustar" holds off its default and the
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
