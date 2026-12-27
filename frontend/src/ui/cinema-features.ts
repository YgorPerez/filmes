import type { Showtime, SeatMap } from '#/content/cinemas'

import type { SeatBlock } from './cinema-seats'
import type { useSeats } from './use-showtime-filters'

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

export const optionByValue = new Map<unknown, (typeof options)[number]>(
  options.map((option) => [option.value, option]),
)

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

function presence(
  labels: Set<string>,
  feature: CinemaFeature,
  block: SeatBlock | null | undefined,
) {
  if (feature === 'D-BOX') return block?.dBox ?? null
  if (labels.has(feature.toUpperCase())) return true
  const other = opposite[feature]
  return other && labels.has(other.toUpperCase()) ? false : null
}

function missingCheck(feature: CinemaFeature, excluded: boolean) {
  const prefix = feature === 'D-BOX' ? 'assento ' : ''
  return prefix + (excluded ? 'sem ' : 'com ') + feature
}

// Only adjacent physical columns are neighbors, independent of their labels.
function* availableGroups(map: SeatMap, partySize: number, minimumRow: number) {
  for (const [index, row] of map.rows.entries()) {
    if (index + 1 < minimumRow) continue
    let run = 0
    for (const [end, seat] of row.entries()) {
      run = seat?.status === 'available' ? run + 1 : 0
      if (run < partySize) continue
      const start = end - partySize + 1
      yield {
        row: index + 1,
        offset:
          Math.abs((start + end) / 2 - map.screenCenter) / map.screenWidth,
        group: row.slice(start, end + 1).map((place) => place!),
      }
    }
  }
}

function dBoxEligibility(
  group: { dBox: boolean | null }[],
  choice: Choices['D-BOX'],
) {
  if (choice !== 'required' && choice !== 'excluded') return 'eligible'
  const required = choice === 'required'
  if (group.some((place) => place.dBox !== null && place.dBox !== required))
    return 'conflict'
  return group.some((place) => place.dBox === null) ? 'unknown' : 'eligible'
}

function betterBlock(
  best: SeatBlock | undefined,
  offset: number,
  dBox: boolean | null,
  choice: Choices['D-BOX'],
) {
  if (!best || offset < best.offset) return true
  return (
    best.offset === offset &&
    choice === 'preferred' &&
    !best.dBox &&
    dBox === true
  )
}

// null rules out a block, undefined leaves a required check unresolved.
function seatBlock(
  map: SeatMap,
  partySize: number,
  minimumRow: number,
  choice: Choices['D-BOX'],
) {
  let best: SeatBlock | undefined
  let unresolved = false
  for (const { row, offset, group } of availableGroups(
    map,
    partySize,
    minimumRow,
  )) {
    const eligibility = dBoxEligibility(group, choice)
    if (eligibility === 'conflict') continue
    if (eligibility === 'unknown') {
      unresolved = true
      continue
    }
    const dBox = group.every((place) => place.dBox === group[0]!.dBox)
      ? group[0]!.dBox
      : null
    if (!betterBlock(best, offset, dBox, choice)) continue
    best = {
      dBox,
      labels: group.map((place) => place.label),
      row,
      offset,
      checkedAt: map.checkedAt,
    }
  }
  return best ?? (unresolved ? undefined : null)
}

function checkFeatures(
  item: Showtime,
  choices: Choices,
  block: SeatBlock | null | undefined,
) {
  const labels = new Set(item.features.map((label) => label.toUpperCase()))
  const missing: string[] = []
  const violations: string[] = []
  let preferred = 0
  for (const feature of features) {
    const choice = choices[feature]
    if (!choice || choice === 'indifferent') continue
    const present = presence(labels, feature, block)
    if (choice === 'preferred') preferred += Number(present)
    else if (present === null)
      missing.push(missingCheck(feature, choice === 'excluded'))
    else if (present !== (choice === 'required'))
      violations.push((present ? 'Tem ' : 'Falta ') + feature)
  }
  return { missing, violations, preferred }
}

function check(
  item: Showtime,
  choices: Choices,
  seats: ReturnType<typeof useSeats>,
) {
  const block = item.seatMap
    ? seatBlock(
        item.seatMap,
        seats.partySize,
        seats.minimumRow,
        choices['D-BOX'],
      )
    : undefined
  const { missing, violations, preferred } = checkFeatures(item, choices, block)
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
        Number(!!(b.block && !b.missing.length)) -
          Number(!!(a.block && !a.missing.length)) ||
        (a.block?.offset ?? Infinity) - (b.block?.offset ?? Infinity) ||
        b.preferred - a.preferred,
    )
    .map(({ item }) => item)
  const missing = new Map(checked.map(({ item, missing }) => [item, missing]))
  const blocks = new Map(checked.map((match) => [match.item, match.block]))
  return { results, missing, excluded, blocks }
}

export const dateLabel = (day: string) => day.split('-').reverse().join('/')

const reais = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
})
export function ticketPrice({ price, fee }: Showtime) {
  const ticket =
    price === null ? 'Preço não informado' : reais.format(price) + ' por pessoa'
  return (
    ticket +
    ' · ' +
    (fee == null
      ? 'taxas não informadas'
      : 'taxas de ' + reais.format(fee) + ' por pessoa')
  )
}
