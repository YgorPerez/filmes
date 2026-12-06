// How a Programa's chip and Meu gosto's list say what it marks (#402,
// #635), as the bar by Recomendar says the night.

import type { SessionPreset } from '#/platform/sessions'
import { SESSIONS } from './sessions.copy'

/** "2h", "1h50", "90min"; null with no minutes. */
const timeOf = (minutes: number | undefined) => {
  if (minutes === undefined || !(minutes > 0)) return null
  const hours = Math.floor(minutes / 60)
  return hours > 0
    ? `${hours}h${minutes % 60 ? String(minutes % 60).padStart(2, '0') : ''}`
    : `${minutes}min`
}

/** "até 2h", "pelo menos 1h30" (#540), "de 1h30 a 2h"; null with no
 * minutes. */
export const durationOf = (max: number | undefined, min?: number) => {
  const [most, least] = [timeOf(max), timeOf(min)]
  if (most && least) return `de ${least} a ${most}`
  if (least) return `pelo menos ${least}`
  return most && `até ${most}`
}

/** What a Programa marks, as the bar says the night: its Climas, then
 * its Restrições ("leve, pra rir · nada assustador · com criança"). */
export function presetSummary(fields: SessionPreset['fields']): string {
  const { night, presetSummary: said } = SESSIONS.form
  return [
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
    fields.noViolence ? night.noViolence : null,
    fields.noSad ? night.noSad : null,
    fields.unseen ? night.unseen : null,
  ]
    .filter((item): item is string => item !== null)
    .join(' · ')
}
