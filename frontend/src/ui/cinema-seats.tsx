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
  dBox: boolean
  checkedAt: string
}
export function seatBlock(
  map: SeatMap,
  partySize: number,
  minimumRow: number,
  choice: Choices['D-BOX'],
) {
  let best: SeatBlock | null | undefined = null
  const required =
    choice === 'required' ? true : choice === 'excluded' ? false : null
  for (const [index, row] of map.rows.entries()) {
    if (index + 1 < minimumRow) continue
    let run = 0
    for (const [end, seat] of row.entries()) {
      run = seat?.status === 'available' ? run + 1 : 0
      if (run < partySize) continue
      const start = end - partySize + 1
      const offset =
        Math.abs((start + end) / 2 - map.screenCenter) / map.screenWidth
      if (best && best.offset < offset) continue
      const group = row.slice(start, end + 1)
      if (required !== null) {
        if (
          group.some(
            (place) => place!.dBox !== null && place!.dBox !== required,
          )
        )
          continue
        if (group.some((place) => place!.dBox === null)) {
          if (!best) best = undefined
          continue
        }
      }
      const dBox = group.every((place) => place!.dBox)
      if (
        best?.offset === offset &&
        (choice !== 'preferred' || best.dBox || !dBox)
      )
        continue
      best = {
        dBox,
        labels: group.map((place) => place!.label),
        row: index + 1,
        offset,
        checkedAt: map.checkedAt,
      }
    }
  }
  return best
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
    try {
      openStorage()?.setItem(key, value)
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
