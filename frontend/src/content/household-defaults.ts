import type { HouseholdDefaultsInput } from '#/content/household-inputs'
// A Casa's Padrões (#489): the Climas and Restrições a Session started from
// the Casa takes, the same fields as a Programa (`config/presets.toml`). The
// Casa page's "Padrões" form posts to `POST /casas/<slug>/padroes`, with the
// field names of Nova Sessão (`climas`, `sem-climas`, `crianca`, `duracao`,
// `desde`, `ate`, `idioma`, `sem-ja-visto`, `sem-lento`, `sem-tristeza`,
// `so-o-que-temos`, #500, and the Painel's `painel-<slider>` next to its
// default, #505), and goes back to the Casa page with `?padroes=salvos` or
// `?padroes-erro=`.
// Shared by the page and the server, so nothing here imports the engine.

import { householdPath } from './household-form'
import {
  parseRestrictions,
  type SessionRequestEditForm,
  type SessionRequestRefusal,
} from './session-request'

/** Where the Padrões form posts. */
export const householdDefaultsPath = (slug: string) =>
  `${householdPath(slug)}/padroes`

/** A Casa's defaults, with the engine's names (`PresetFields`). */
export type HouseholdDefaults = {
  readonly moods?: readonly string[]
  readonly noMoods?: readonly string[]
} & Pick<
  SessionRequestEditForm,
  | 'child'
  | 'maxDuration'
  | 'since'
  | 'until'
  | 'language'
  | 'unseen'
  | 'noSlow'
  | 'noSad'
  | 'panel'
> & {
    /** Só o que temos (#500), with the Casa's services: `{}`. */
    readonly onlyOurs?: { readonly services?: readonly number[] }
    /** A Casa's child has an age: off is a night's, never a default
     * (#1116). */
    readonly child?: number
  }

const DEFAULT_FIELDS = [
  'moods',
  'noMoods',
  'child',
  'maxDuration',
  'since',
  'until',
  'language',
  'unseen',
  'noSlow',
  'noSad',
  'panel',
] as const satisfies ReadonlyArray<keyof HouseholdDefaults>

/** Why the form was refused, in `?padroes-erro=`: a field Nova Sessão
 * refuses the same way, the Clima or Restrição the engine refused
 * (`pedido`), or the engine's failure. */
export type HouseholdDefaultsRefusal = Extract<
  SessionRequestRefusal,
  'duracao' | 'anos' | 'crianca' | 'pedido' | 'indisponivel' | 'falha'
>

const REFUSALS: ReadonlyArray<HouseholdDefaultsRefusal> = [
  'duracao',
  'anos',
  'crianca',
  'pedido',
  'indisponivel',
  'falha',
]

const isRefusal = (value: unknown): value is HouseholdDefaultsRefusal =>
  REFUSALS.includes(value as HouseholdDefaultsRefusal)

/** The defaults the form asks for, or why not. An empty list is no
 * default: `moods: []` is left out. */
export function parseHouseholdDefaults(
  form: HouseholdDefaultsInput,
): { ok: HouseholdDefaults } | { refused: HouseholdDefaultsRefusal } {
  const parsed = parseRestrictions(form.filters)
  if ('refused' in parsed)
    return { refused: isRefusal(parsed.refused) ? parsed.refused : 'pedido' }
  const defaults: HouseholdDefaults = {}
  for (const field of DEFAULT_FIELDS) {
    const value = parsed.ok[field]
    if (value === undefined || (Array.isArray(value) && value.length === 0))
      continue
    Object.assign(defaults, { [field]: value })
  }
  if (parsed.ok.onlyOurs) Object.assign(defaults, { onlyOurs: {} })
  return { ok: defaults }
}

/** The query the Casa page keeps for the Padrões. */
export const householdDefaultsSearch = (search: Record<string, unknown>) => ({
  padroes: search.padroes === 'salvos' ? ('salvos' as const) : undefined,
  'padroes-erro': isRefusal(search['padroes-erro'])
    ? search['padroes-erro']
    : undefined,
})
