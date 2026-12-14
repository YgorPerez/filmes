import { parseRestrictions } from '#/content/session-request'
import type { HouseholdDefaultsCommand } from '#/content/household-inputs'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
  failureOf,
} from './form-post'
// A Casa's Padrões (#489): the form on the Casa page posts to
// `/casas/<slug>/padroes`, which sets the Casa's defaults as the logged-in
// Dono (`setHouseholdDefaults`) and goes back to the Casa page with
// `?padroes=salvos`, or `?padroes-erro=` with why not. A Casa she can no
// longer see goes to the list (`?erro=casa`), as the other Casa forms.
// Server only.

import {
  panelSliders,
  readMoods,
  type PanelSlider,
  setHouseholdDefaults,
  type Engine,
  type Outcome,
} from '@filmes/engine'
import {
  isHouseholdDefaultsRefusal,
  type HouseholdDefaults,
  type HouseholdDefaultsRefusal,
} from '#/content/household-collection'
import { HOUSEHOLDS_PATH, householdPath } from '#/content/household-form'
import { appEngine, logEngineError } from './engine'
import type { Owner } from './owners'
import { moodChoices } from './session-edit'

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

/** The defaults the form asks for, or why not. An empty list is no
 * default: `moods: []` is left out. */
export function parseHouseholdDefaults(
  form: HouseholdDefaultsCommand['data'],
): { ok: HouseholdDefaults } | { refused: HouseholdDefaultsRefusal } {
  const parsed = parseRestrictions(form.filters)
  if ('refused' in parsed)
    return {
      refused: isHouseholdDefaultsRefusal(parsed.refused)
        ? parsed.refused
        : 'pedido',
    }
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

/** The Climas the form offers: all of them for the Climas, and the ones
 * "Nada de" can turn away (#387); and the Painel's sliders (#505). */
export type DefaultsChoices = {
  moods: string[]
  noMoods: string[]
  sliders: readonly PanelSlider[]
}

/** What the Padrões need from the engine, as the Dono. */
export interface HouseholdDefaultsPort {
  choices(): Promise<Outcome<DefaultsChoices>>
  set(
    household: string,
    defaults: HouseholdDefaults,
    owner: Owner,
  ): Promise<Outcome<unknown>>
}

export const householdDefaultsFromEngine = (
  engine: Engine,
): HouseholdDefaultsPort => ({
  choices: async () => {
    const moods = await engine.run(readMoods)
    if (moods.exitCode !== 0) return moods
    const sliders = await engine.run(panelSliders)
    if (sliders.exitCode !== 0) return sliders
    return {
      exitCode: 0,
      output: { ...moodChoices(moods.output), sliders: sliders.output },
    }
  },
  set: (household, defaults, owner) =>
    engine.run(setHouseholdDefaults({ household, defaults }), {
      owner: owner.person,
    }),
})

/** The Climas for the form; null when the engine cannot run (logged). */
export async function defaultsChoices(
  port: HouseholdDefaultsPort,
): Promise<DefaultsChoices | null> {
  const choices = await port.choices()
  if (choices.exitCode === 0) return choices.output
  logEngineError(choices)
  return null
}

/** `POST /casas/<slug>/padroes`. */
export async function householdDefaultsAction(
  request: HouseholdDefaultsCommand,
  household: string,
  owner: Owner | null,
  port: HouseholdDefaultsPort,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const back = (query: string) =>
    destination(`${householdPath(household)}?${query}#padroes`)
  const refused = (why: HouseholdDefaultsRefusal) => back(`padroes-erro=${why}`)
  const parsed = parseHouseholdDefaults(request.data)
  if ('refused' in parsed) return refused(parsed.refused)
  const done = await port.set(household, parsed.ok, poster)
  if (done.exitCode === 0) return back('padroes=salvos')
  const { code } = done.output.error
  if (code === 'unknown_household')
    return destination(`${HOUSEHOLDS_PATH}?erro=casa`)
  if (code === 'invalid_usage') return refused('pedido')
  logEngineError(done)
  return refused(failureOf(done))
}

// --- the app's ---------------------------------------------------------------

const appPort = () => householdDefaultsFromEngine(appEngine())

export const appDefaultsChoices = () => defaultsChoices(appPort())

export const serveHouseholdDefaults = async (
  request: HouseholdDefaultsCommand,
  household: string,
) => {
  const { owner, origin } = await identity(request.http)
  return householdDefaultsAction(request, household, owner, appPort(), origin)
}
