// What a Programa (#402) or a Casa's Padrões (#489) mark, in one line, as
// the bar says the night: "leve, pra rir · nada assustador · com criança".
// A Casa's Painel steps (#505) lead it, as the Painel's line has them.

import type { PanelSlider } from '@filmes/engine'
import { SESSIONS } from './sessions.copy'

export const capitalized = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1)

/** The label of each slider's step off its default ("Desconhecido"), in
 * the Painel's order. */
export function movedSteps(
  sliders: readonly PanelSlider[],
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

/** The fields a Programa or a Casa marks. */
export type PresetSummaryFields = {
  readonly moods?: readonly string[]
  readonly noMoods?: readonly string[]
  readonly child?: number
  readonly maxDuration?: number
  readonly since?: number
  readonly until?: number
  readonly language?: string
  readonly unseen?: boolean
  readonly noSlow?: boolean
  readonly noSad?: boolean
  /** The Painel's steps off the default, by slider (#505). */
  readonly panel?: Readonly<Record<string, number>>
}

/** "até 2h", "até 1h50", "até 90min"; null with no minutes. */
export const durationOf = (minutes: number | undefined) => {
  if (minutes === undefined || !(minutes > 0)) return null
  const hours = Math.floor(minutes / 60)
  return `até ${hours > 0 ? `${hours}h${minutes % 60 ? String(minutes % 60).padStart(2, '0') : ''}` : `${minutes}min`}`
}

/** What a Programa marks, as the bar says the night: the Painel's steps
 * of `sliders`, its Climas, then its Restrições ("Desconhecido · leve, pra
 * rir · nada assustador · com criança"). */
export function presetSummary(
  fields: PresetSummaryFields,
  sliders: readonly PanelSlider[] = [],
): string {
  const { night, presetSummary: said } = SESSIONS.form
  return [
    ...movedSteps(sliders, fields.panel),
    fields.moods && fields.moods.length > 0 ? fields.moods.join(', ') : null,
    fields.noMoods && fields.noMoods.length > 0
      ? night.noMoods(fields.noMoods)
      : null,
    fields.child === undefined ? null : night.child(String(fields.child)),
    durationOf(fields.maxDuration),
    fields.since === undefined ? null : said.since(fields.since),
    fields.until === undefined ? null : said.until(fields.until),
    fields.language === undefined ? null : said.language(fields.language),
    fields.noSlow ? night.noSlow : null,
    fields.noSad ? night.noSad : null,
    fields.unseen ? night.unseen : null,
  ]
    .filter((item): item is string => item !== null)
    .join(' · ')
}
