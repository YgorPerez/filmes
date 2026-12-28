import {
  seatRequirement,
  type Showtime,
  type SeatMap,
} from '@filmes/finder/cinema-schedules'

import type { SeatBlock } from './cinema-seats'
import type { useSeats } from './use-showtime-filters'

type SeatCriteria = Pick<
  ReturnType<typeof useSeats>,
  'partySize' | 'minimumRow'
>

export const features = [
  'Dublado',
  'Legendado',
  'Nacional',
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
const alternatives: CinemaFeature[][] = [
  ['Dublado', 'Legendado', 'Nacional'],
  ['2D', '3D'],
]

function presence(
  labels: Set<string>,
  feature: CinemaFeature,
  block: SeatBlock | undefined,
) {
  if (feature === 'D-BOX') return block?.dBox ?? null
  if (labels.has(feature.toUpperCase())) return true
  const group = alternatives.find((options) => options.includes(feature))
  return group?.some((option) => labels.has(option.toUpperCase()))
    ? false
    : null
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
        start,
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

type SeatMatch =
  | { status: 'available'; block: SeatBlock }
  | { status: 'unverified' | 'unavailable'; block?: never }

function groupDBox(group: { dBox: boolean | null }[]) {
  const first = group[0]!.dBox
  return group.every((place) => place.dBox === first) ? first : null
}

function seatBlock(
  map: Showtime['seatMap'],
  partySize: number,
  minimumRow: number,
  choice: Choices['D-BOX'],
): SeatMatch {
  if (!map) return { status: 'unverified' }
  let best: SeatBlock | undefined
  let unresolved = map.incomplete
  for (const { row, start, offset, group } of availableGroups(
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
    const dBox = groupDBox(group)
    if (!betterBlock(best, offset, dBox, choice)) continue
    best = {
      dBox,
      start,
      seatTypes: group.map((place) => place.dBox),
      labels: group.map((place) => place.label),
      row,
      offset,
      checkedAt: map.checkedAt,
    }
  }
  if (best) return { status: 'available', block: best }
  return { status: unresolved ? 'unverified' : 'unavailable' }
}

function checkFeatures(
  item: Showtime,
  choices: Choices,
  block: SeatBlock | undefined,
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

const dBoxReasons = {
  number: 'números dos assentos D-BOX não exibidos',
  availability: 'disponibilidade dos assentos D-BOX não confirmada',
  type: 'símbolo de D-BOX não confirmado na legenda',
}

function seatReason(map: SeatMap, choice: Choices['D-BOX']) {
  if (choice === 'required') return map.dBoxCheck && dBoxReasons[map.dBoxCheck]
  if (map.unreadableNumbers)
    return 'números dos assentos comuns ilegíveis ou não exibidos'
  return undefined
}

function check(
  item: Showtime,
  choices: Choices,
  seats: SeatCriteria,
  showSeatRequirement: boolean,
) {
  const match = seatBlock(
    item.seatMap,
    seats.partySize,
    seats.minimumRow,
    choices['D-BOX'],
  )
  const { block } = match
  const { missing, violations, preferred } = checkFeatures(item, choices, block)
  if (!block && item.seatMap) {
    const reason = seatReason(item.seatMap, choices['D-BOX'])
    if (reason) missing.push(reason)
  }
  if (match.status === 'unavailable')
    violations.push('Sem bloco de assentos para o grupo')
  if (
    showSeatRequirement &&
    (!item.seatMap || (!block && item.seatMap.incomplete))
  )
    missing.push(seatRequirement(seats.partySize, seats.minimumRow))
  return { item, missing, preferred, violations, block }
}

export function filterShowtimes(
  items: Showtime[],
  choices: Choices,
  seats: SeatCriteria,
  exclusions: (item: Showtime) => string[],
  { showSeatRequirement = true } = {},
) {
  const checked = items.map((item) => {
    const match = check(item, choices, seats, showSeatRequirement)
    match.violations.push(...exclusions(item))
    return match
  })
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
