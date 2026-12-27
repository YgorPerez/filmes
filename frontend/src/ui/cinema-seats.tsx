import { useState } from 'react'
import type { SeatMap } from '#/content/cinemas'
import { TextField } from './ds/field'

import { openStorage } from './open-storage'
import { useHydrated } from './post-form'
import type { Choices } from './cinema-features'

export type SeatBlock = {
  labels: string[]
  row: number
  offset: number
  dBox: boolean | null
  checkedAt: string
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

// null rules out a block, undefined leaves a required check unresolved.
export function seatBlock(
  map: SeatMap,
  partySize: number,
  minimumRow: number,
  choice: Choices['D-BOX'],
) {
  let best: SeatBlock | undefined
  let unresolved = false
  const required =
    choice === 'required' ? true : choice === 'excluded' ? false : null
  for (const { row, offset, group } of availableGroups(
    map,
    partySize,
    minimumRow,
  )) {
    if (best && best.offset < offset) continue
    if (
      required !== null &&
      group.some((place) => place.dBox !== null && place.dBox !== required)
    )
      continue
    if (required !== null && group.some((place) => place.dBox === null)) {
      unresolved = true
      continue
    }
    const dBox = group.every((place) => place.dBox === group[0]!.dBox)
      ? group[0]!.dBox
      : null
    if (
      best &&
      best.offset === offset &&
      (choice !== 'preferred' || best.dBox || !dBox)
    )
      continue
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

export function BlockDetails({ block }: { block: SeatBlock }) {
  const feature =
    block.dBox === null ? '' : block.dBox ? ' · com D-BOX' : ' · sem D-BOX'
  return (
    <p className="text-body-m font-bold">
      {block.labels.join(', ')} · {block.row}ª fileira{feature} · Verificado em{' '}
      {block.checkedAt}
    </p>
  )
}
function valid(value: string) {
  return Number.isSafeInteger(Number(value)) && Number(value) > 0
}
function savedRow(key: string) {
  try {
    const value = openStorage()?.getItem(key)
    if (value && valid(value)) return value
  } catch {
    // Disabled storage leaves the default in place.
  }
  return '1'
}
export function useSeats(owner: string) {
  const key = 'finder:cinemas:minimum-row:' + owner
  const hydrated = useHydrated()
  const [size, setSize] = useState('1')
  const [saved, setSaved] = useState(() => savedRow(key))
  const row = hydrated ? saved : '1'
  function setRow(value: string) {
    setSaved(value)
    if (!valid(value)) return
    const storage = openStorage()
    if (!storage) return
    try {
      storage.setItem(key, value)
    } catch {
      // A full store still lets this search use the new row.
    }
  }
  return {
    invalid: !valid(row) || !valid(size),
    size,
    setSize,
    row,
    setRow,
    partySize: Number(size),
    minimumRow: Number(row),
  }
}
export function SeatFields({ seats }: { seats: ReturnType<typeof useSeats> }) {
  return (
    <div className="grid max-w-md grid-cols-2 gap-3">
      <TextField
        type="number"
        min={1}
        error={
          valid(seats.size) ? undefined : 'Use um número inteiro a partir de 1.'
        }
        label="Pessoas"
        value={seats.size}
        onChange={(event) => seats.setSize(event.target.value)}
      />
      <TextField
        type="number"
        min={1}
        error={
          valid(seats.row) ? undefined : 'Use um número inteiro a partir de 1.'
        }
        label="Fileira mínima"
        hint="A primeira junto à tela é a 1."
        value={seats.row}
        onChange={(event) => seats.setRow(event.target.value)}
      />
    </div>
  )
}
