// How a Programa's chip and Meu gosto's list say what it marks (#402,
// #635), as the bar by Recomendar says the night.

import type { SessionPreset } from '#/platform/sessions'
import { SESSIONS } from './sessions.copy'

/** "até 2h", "até 1h50", "até 90min"; null with no minutes. */
export const durationOf = (minutes: number | undefined) => {
  if (minutes === undefined || !(minutes > 0)) return null
  const hours = Math.floor(minutes / 60)
  return `até ${hours > 0 ? `${hours}h${minutes % 60 ? String(minutes % 60).padStart(2, '0') : ''}` : `${minutes}min`}`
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
    fields.noSad ? night.noSad : null,
    fields.unseen ? night.unseen : null,
  ]
    .filter((item): item is string => item !== null)
    .join(' · ')
}
