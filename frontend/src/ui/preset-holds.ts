// Whether the form still asks what a Programa set (#1103): its chip stays
// marked while it does. The child's age refines the Programa, so any age
// holds a Programa that asks for a child.

import type { PresetSummaryFields } from './preset-summary'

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
