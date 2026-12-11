import { PRESENT_CHILD, UNSEEN_SHOWN } from '#/content/session-request'
import type { FilterLabel } from './request-limits'
import { decadesLine } from './decade-choice'
import { durationOf } from './preset-summary'
import { REQUEST_STEPS } from './request-steps.copy'
import { presentOf } from './request-summary'
import { SEED_GRID } from './seed-grid.copy'
import { SESSIONS } from './sessions.copy'

// Pedir filme step by step (#1480, map #1209): the request's form as seven
// questions, one per screen, then the summary, a line per step. The steps
// are only where a field shows: every field is still the one form's, under
// the name it always posted, so the summary of Editar o pedido (#1481)
// reads the same lines from its own form.

/** The steps, in order; the summary comes after the last. */
export const STEPS = [
  'quem',
  'tipo',
  'clima',
  'onde',
  'tempo',
  'limites',
  'parecido',
] as const

export type Step = (typeof STEPS)[number]

/** A screen of the flow: a step, or the summary. */
export type StepScreenId = Step | 'resumo'

export const isStepScreen = (value: unknown): value is StepScreenId =>
  value === 'resumo' || STEPS.includes(value as Step)

/** The screen after `screen`, and the one before; null at either end. */
export const nextOf = (screen: StepScreenId): StepScreenId | null =>
  screen === 'resumo' ? null : (STEPS[STEPS.indexOf(screen) + 1] ?? 'resumo')

export const previousOf = (screen: StepScreenId): StepScreenId | null =>
  screen === 'resumo'
    ? STEPS[STEPS.length - 1]
    : (STEPS[STEPS.indexOf(screen) - 1] ?? null)

/** What the summary needs besides the form: the names of the Pessoas,
 * the services, the films of the Parecido and the people's labels. */
export type StepContext = {
  people: readonly { person: string; name: string; owner?: boolean }[]
  services: readonly { id: number; name: string | null }[]
  /** The services of the Casa the form was filled from, by name. */
  householdServices?: readonly string[]
  similar: readonly string[]
  label?: FilterLabel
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

function whereOf(data: FormData, context: StepContext): string | null {
  const lists = data.has('so-das-listas')
    ? SESSIONS.form.night.watchlistOnly
    : null
  if (!data.has('so-o-que-temos')) return lists
  const chosen = data.getAll('servico').map(Number)
  const names =
    context.householdServices ??
    chosen.map(
      (id) => context.services.find((s) => s.id === id)?.name ?? String(id),
    )
  const where = REQUEST_STEPS.where(names)
  return lists ? `${where} · ${lists}` : where
}

function limitsLine(data: FormData): string[] {
  const { night } = SESSIONS.form
  const child = text(data, 'crianca') || text(data, PRESENT_CHILD)
  const year = (name: string) =>
    text(data, name) === '' ? null : Number(text(data, name))
  const [since, until] = [year('desde'), year('ate')]
  const rating = text(data, 'nota-minima')
  const votes = text(data, 'votos-minimos')
  const triggers = text(data, 'gatilhos')
    .split(',')
    .map((t) => t.trim())
    .filter((t) => t !== '')
  return [
    data.has(UNSEEN_SHOWN) && data.get('sem-ja-visto') !== 'sim'
      ? night.seenToo
      : null,
    data.has('sem-tristeza') ? night.noSad : null,
    data.has('sem-lento') ? night.noSlow : null,
    data.has('sem-violencia') ? night.noViolence : null,
    child === '' ? null : night.child(child),
    rating === '' ? null : night.minRating(Number(rating)),
    votes === '' ? null : night.minVotes(Number(votes)),
    since === null && until === null ? null : night.years(since, until),
    decadesLine(data.getAll('decada').map(Number)),
    triggers.length > 0 ? night.triggers(triggers) : null,
  ].filter((item): item is string => item !== null)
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
    clima: joined(data.getAll('climas').map(String)),
    onde: whereOf(data, context),
    tempo:
      durationOf(
        Number(data.get('duracao')),
        Number(data.get('duracao-min')),
      ) || null,
    limites: joined(limitsLine(data)),
    parecido: joined(similarLine(data, context)),
  }
}

/** The step of the field a refusal is about, so the form comes back on
 * it; the summary for the rest (Ajuste fino's fields, a Programa, the
 * engine). */
const REFUSAL_STEPS: Readonly<Record<string, Step>> = {
  frase: 'quem',
  'frase-longa': 'quem',
  presentes: 'quem',
  pessoa: 'quem',
  duracao: 'tempo',
  'duracao-min': 'tempo',
  anos: 'limites',
  crianca: 'limites',
  nota: 'limites',
  votos: 'limites',
  servicos: 'onde',
  parecido: 'parecido',
  com: 'parecido',
}

export const refusalStep = (refusal: string): StepScreenId =>
  REFUSAL_STEPS[refusal] ?? 'resumo'

/** The refusals about a field of the summary's Ajuste fino, which opens
 * "Ajustar" on it. */
export const fineRefused = (refusal: string | undefined) =>
  refusal !== undefined &&
  refusalStep(refusal) === 'resumo' &&
  ['de', 'quantos'].includes(refusal)
