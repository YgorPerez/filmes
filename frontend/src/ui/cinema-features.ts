import type { Showtime } from '#/content/cinemas'

export const features = [
  'Dublado',
  'Legendado',
  '2D',
  '3D',
  'XD',
  'Infinity Vision',
  'VIP',
  'D-BOX',
] as const
export type CinemaFeature = (typeof features)[number]
export const options = [
  { label: 'Tanto faz', value: 'indifferent' },
  { label: 'Exijo', value: 'required' },
  { label: 'Prefiro', value: 'preferred' },
  { label: 'Excluir', value: 'excluded' },
] as const

export type Choices = Partial<
  Record<CinemaFeature, (typeof options)[number]['value']>
>

// Language and projection are alternatives. A missing room attribute is
// unknown. Only a seat map can establish D-BOX for a specific block.
const opposite: Partial<Record<CinemaFeature, CinemaFeature>> = {
  Dublado: 'Legendado',
  Legendado: 'Dublado',
  '2D': '3D',
  '3D': '2D',
}

function check(item: Showtime, choices: Choices) {
  const labels = new Set(item.features.map((label) => label.toUpperCase()))
  const missing: string[] = []
  const violations: string[] = []
  let preferred = 0
  for (const feature of features) {
    const choice = choices[feature]
    if (!choice || choice === 'indifferent') continue
    const other = opposite[feature]
    const present = feature !== 'D-BOX' && labels.has(feature.toUpperCase())
    if (choice === 'preferred') {
      if (present) preferred++
    } else if (present) {
      if (choice === 'excluded') violations.push('Tem ' + feature)
    } else if (other && labels.has(other.toUpperCase())) {
      if (choice === 'required') violations.push('Falta ' + feature)
    } else {
      const prefix = feature === 'D-BOX' ? 'assento ' : ''
      missing.push(prefix + (choice === 'excluded' ? 'sem ' : 'com ') + feature)
    }
  }
  return { item, missing, preferred, violations }
}

export function filterShowtimes(items: Showtime[], choices: Choices) {
  const checked = items.map((item) => check(item, choices))
  const excluded = checked.filter((match) => match.violations.length)
  const results = checked
    .filter((match) => !match.violations.length)
    .sort((a, b) => b.preferred - a.preferred)
    .map(({ item }) => item)
  const missing = new Map(checked.map(({ item, missing }) => [item, missing]))
  return { results, missing, excluded }
}
