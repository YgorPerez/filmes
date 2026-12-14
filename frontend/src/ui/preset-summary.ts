import type { PanelSlider } from '@filmes/engine'
import { SESSIONS } from './session-actions'

// What a Programa (#402) or a Casa's Padrões (#489) mark, in one line, as
// the bar says the night: "leve, pra rir · nada assustador · com criança".
// A Casa's Painel steps (#505) lead it, as the Painel's line has them.

import { capitalized } from './group-members'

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
type PresetSummaryFields = {
  readonly moods?: readonly string[]
  readonly noMoods?: readonly string[]
  /** `false` on a form only: off tonight (#1116). */
  readonly child?: number | false
  readonly maxDuration?: number
  readonly since?: number
  readonly until?: number
  readonly language?: string
  readonly unseen?: boolean
  readonly noSlow?: boolean
  readonly noViolence?: boolean
  readonly noSad?: boolean
  readonly onlyOurs?: object
  /** The Painel's steps off the default, by slider (#505). */
  readonly panel?: Readonly<Record<string, number>>
}

/** "2h", "1h50", "90min"; null with no minutes. */
export const timeOf = (minutes: number | undefined) => {
  if (minutes === undefined || !(minutes > 0)) return null
  const hours = Math.floor(minutes / 60)
  return hours > 0
    ? `${hours}h${minutes % 60 ? String(minutes % 60).padStart(2, '0') : ''}`
    : `${minutes}min`
}

/** The minutes a time typed says: "100", "1h40", "1h", "1:40", "45min";
 * null when it says none (#1424). */
export function minutesOf(text: string): number | null {
  const bare = text.toLowerCase().replace(/\s+/gu, '')
  const plain = /^(\d+)(?:min|m)?$/u.exec(bare)
  if (plain) return Number(plain[1])
  const hours = /^(\d+)(?:h|:)(?:(\d{1,2})(?:min|m)?)?$/u.exec(bare)
  return hours ? Number(hours[1]) * 60 + Number(hours[2] ?? 0) : null
}

/** "até 2h", "pelo menos 1h30" (#540), "de 1h30 a 2h"; null with no
 * minutes. */
export const durationOf = (max: number | undefined, min?: number) => {
  const [most, least] = [timeOf(max), timeOf(min)]
  if (most && least) return `de ${least} a ${most}`
  if (least) return `pelo menos ${least}`
  return most && `até ${most}`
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
    typeof fields.child !== 'number' ? null : night.child(String(fields.child)),
    durationOf(fields.maxDuration),
    fields.since === undefined ? null : said.since(fields.since),
    fields.until === undefined ? null : said.until(fields.until),
    fields.language === undefined ? null : said.language(fields.language),
    fields.noSlow ? night.noSlow : null,
    fields.noViolence ? night.noViolence : null,
    fields.noSad ? night.noSad : null,
    fields.unseen ? night.unseen : null,
    fields.unseen === false ? night.seenToo : null,
    fields.onlyOurs ? night.onlyOurs : null,
  ]
    .filter((item): item is string => item !== null)
    .join(' · ')
}

// Whether the form still asks what a Programa set (#1103): its chip stays
// marked while it does. The child's age refines the Programa, so any age
// holds a Programa that asks for a child.

const includes = (
  set: readonly string[] | undefined,
  now: readonly string[] | undefined,
) => {
  const asked = new Set(now)
  return (set ?? []).every((value) => asked.has(value))
}

const same = <T>(set: T | undefined, now: T | undefined) =>
  set === undefined || set === now

const flag = (set: boolean | undefined, now: boolean | undefined) =>
  set === undefined || set === (now === true)

/** Whether `now`, the form as it is, still asks every field `preset`
 * sets. */
export function presetHolds(
  preset: PresetSummaryFields,
  now: PresetSummaryFields,
): boolean {
  return (
    includes(preset.moods, now.moods) &&
    includes(preset.noMoods, now.noMoods) &&
    (preset.child === undefined || typeof now.child === 'number') &&
    same(preset.maxDuration, now.maxDuration) &&
    same(preset.since, now.since) &&
    same(preset.until, now.until) &&
    same(preset.language, now.language) &&
    // "Só filmes que ninguém viu" is on unless turned off (#996).
    (preset.unseen === undefined || preset.unseen === (now.unseen !== false)) &&
    flag(preset.noSlow, now.noSlow) &&
    flag(preset.noViolence, now.noViolence) &&
    flag(preset.noSad, now.noSad) &&
    (preset.onlyOurs === undefined || now.onlyOurs !== undefined) &&
    Object.entries(preset.panel ?? {}).every(
      ([slider, step]) => now.panel?.[slider] === step,
    )
  )
}
