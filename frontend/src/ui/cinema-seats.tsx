import type { SeatMap } from '@filmes/finder/cinema-schedules'
import { TextField } from './ds/field'
import { validSeatCount, type useSeats } from './use-showtime-filters'

export type SeatBlock = {
  start: number
  seatTypes: (boolean | null)[]
  labels: string[]
  row: number
  offset: number
  dBox: boolean | null
  checkedAt: string
}

function seatPaths(rows: SeatMap['rows'], { row, start, labels }: SeatBlock) {
  const count = labels.length
  const seats = { available: '', other: '', selected: '' }
  for (const [r, line] of rows.entries()) {
    for (const [c, seat] of line.entries()) {
      if (!seat) continue
      const selected = r + 1 === row && c >= start && c < start + count
      const key = selected
        ? 'selected'
        : seat.status === 'available'
          ? 'available'
          : 'other'
      seats[key] += `M${c * 16 - 6} ${r * 15 + 13}h12v8q0 3 -3 3h-6q-3 0 -3 -3Z`
    }
  }
  return seats
}

function MiniMap({ map, block }: { map: SeatMap; block: SeatBlock }) {
  const { rows, screenCenter, screenWidth } = map
  const { start, row, labels } = block
  const left = screenCenter - screenWidth / 2
  const origin = Math.min(-0.5, left)
  const edge = Math.max(
    ...rows.map((line) => line.length - 0.5),
    left + screenWidth,
  )
  const count = labels.length
  const group = count === 1 ? '1 assento' : count + ' assentos juntos'
  const center = start + (count - 1) / 2
  const position =
    Math.abs(center - screenCenter) <= 0.5
      ? 'no centro'
      : center < screenCenter
        ? 'à esquerda do centro'
        : 'à direita do centro'
  const seats = seatPaths(rows, block)
  const width = (edge - origin) * 16
  return (
    <div className="w-full rounded-md bg-sunken p-3 text-center text-caption text-fg-2">
      <span aria-hidden="true">Tela</span>
      <svg
        role="img"
        aria-label={`${group} na ${row}ª fileira de ${rows.length}, ${position} da tela. ${labels.join(', ')}.`}
        viewBox={`${origin * 16} 0 ${width} ${rows.length * 15 + 12}`}
        style={{ maxWidth: width }}
        className="mx-auto max-h-44 w-full"
      >
        <path
          d={`M${left * 16} 5Q${screenCenter * 16} -1 ${(left + screenWidth) * 16} 5`}
          stroke="currentColor"
          strokeWidth="3"
          fill="none"
        />
        <path d={seats.other} fill="currentColor" opacity=".25" />
        <path d={seats.available} stroke="currentColor" fill="none" />
        <path d={seats.selected} className="fill-brand-ink" />
        <path
          d={`M${start * 16 - 6} ${(row - 1) * 15 + 26}h${count * 16 - 4}`}
          className="stroke-brand-ink"
          strokeWidth="2"
        />
      </svg>
      <p className="mt-1 font-bold text-brand-ink">
        {group} · {position}
      </p>
    </div>
  )
}

export function BlockDetails({
  block,
  map,
}: {
  block: SeatBlock
  map: SeatMap
}) {
  const feature =
    block.dBox === null
      ? ' · confira o D-BOX em cada assento'
      : block.dBox
        ? ' · com D-BOX'
        : ' · sem D-BOX'
  return (
    <>
      <MiniMap block={block} map={map} />
      <p className="text-body-m font-bold">
        {block.labels.join(', ')}
        <br />
        {block.row}ª fileira{feature}
        <br />
        Verificado em {block.checkedAt}
      </p>
    </>
  )
}

export function SeatFields({ seats }: { seats: ReturnType<typeof useSeats> }) {
  return (
    <div className="grid max-w-md grid-cols-2 gap-3">
      <TextField
        type="number"
        min={1}
        error={
          validSeatCount(seats.size)
            ? undefined
            : 'Use um número inteiro a partir de 1.'
        }
        label="Pessoas"
        value={seats.size}
        onChange={(event) => seats.setSize(event.target.value)}
      />
      <TextField
        type="number"
        min={1}
        error={
          validSeatCount(seats.row)
            ? undefined
            : 'Use um número inteiro a partir de 1.'
        }
        label="Fileira mínima"
        hint="A primeira junto à tela é a 1."
        value={seats.row}
        onChange={(event) => seats.setRow(event.target.value)}
      />
    </div>
  )
}
