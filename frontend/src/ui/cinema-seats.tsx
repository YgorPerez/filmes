import { TextField } from './ds/field'
import { validSeatCount, type useSeats } from './use-showtime-filters'

export type SeatBlock = {
  labels: string[]
  row: number
  offset: number
  dBox: boolean | null
  checkedAt: string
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
