import type { Showtime } from '#/content/cinemas'

import { seatBlock, type useSeats } from './cinema-seats'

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

function check(
  item: Showtime,
  choices: Choices,
  seats: ReturnType<typeof useSeats>,
) {
  const labels = new Set(item.features.map((label) => label.toUpperCase()))
  const missing: string[] = []
  const violations: string[] = []
  let preferred = 0
  for (const feature of features) {
    const choice = choices[feature]
    if (feature === 'D-BOX') continue
    if (!choice || choice === 'indifferent') continue
    const other = opposite[feature]
    const present = labels.has(feature.toUpperCase())
    if (choice === 'preferred') {
      if (present) preferred++
    } else if (present) {
      if (choice === 'excluded') violations.push('Tem ' + feature)
    } else if (other && labels.has(other.toUpperCase())) {
      if (choice === 'required') violations.push('Falta ' + feature)
    } else {
      missing.push((choice === 'excluded' ? 'sem ' : 'com ') + feature)
    }
  }
  const choice = choices['D-BOX']
  const block = item.seatMap
    ? seatBlock(item.seatMap, seats.partySize, seats.minimumRow, choice)
    : undefined
  if (block === undefined && (choice === 'required' || choice === 'excluded'))
    missing.push(
      choice === 'required' ? 'assento com D-BOX' : 'assento sem D-BOX',
    )
  if (block?.dBox && choice === 'preferred') preferred++
  if (block === null) violations.push('Sem bloco de assentos para o grupo')
  return { item, missing, preferred, violations, block }
}

export function filterShowtimes(
  items: Showtime[],
  choices: Choices,
  seats: ReturnType<typeof useSeats>,
) {
  const checked = items.map((item) => check(item, choices, seats))
  const excluded = checked.filter((match) => match.violations.length)
  const results = checked
    .filter((match) => !match.violations.length)
    .sort(
      (a, b) =>
        (a.block?.offset ?? Infinity) - (b.block?.offset ?? Infinity) ||
        b.preferred - a.preferred,
    )
    .map(({ item }) => item)
  const missing = new Map(checked.map(({ item, missing }) => [item, missing]))
  const blocks = new Map(checked.map((match) => [match.item, match.block]))
  return { results, missing, excluded, blocks }
}
