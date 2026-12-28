export type Cinema = {
  id: 'mooca' | 'guarulhos'
  name: string
  url: string
}

// Rows run from the screen back, columns have a
// common pitch and origin, nulls preserve every aisle and gap.
export type SeatMap = {
  // Some symbols could not be verified. A missing block is inconclusive.
  incomplete?: boolean
  unreadableNumbers?: boolean
  dBoxCheck?: 'number' | 'availability' | 'type'
  checkedAt: string
  screenCenter: number
  screenWidth: number
  rows: ({
    label: string
    status: 'available' | 'restricted' | 'occupied'
    dBox: boolean | null
  } | null)[][]
}

export type Showtime = {
  id: string
  cinema: Cinema
  title: string
  originalTitle: string | null
  day: string
  time: string
  room: string
  // Absent if maps are unsupported, null if a recheck failed.
  canCheckSeats?: boolean
  seatMap?: SeatMap | null
  features: string[]
  price: number | null
  fee?: number | null
  checkout: string | null
  preSale: boolean | null
}

export type CinemaSchedule = {
  cinema: Cinema
  days: string[]
  failedDays: string[]
  unavailable: boolean
  // The cinema has not answered yet, and today has no earlier listing.
  loading?: boolean
  showtimes: Showtime[]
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

export const modes = [
  { label: 'Todos', value: null },
  { label: 'Em cartaz', value: false },
  { label: 'Pré-venda', value: true },
]

export const saleLabel = (sale: boolean | null) =>
  sale === null ? 'Pré-venda não informada' : sale ? 'Pré-venda' : 'Em cartaz'

export const showtimeKey = (item: Showtime) => item.cinema.id + ':' + item.id

export function seatRequirement(partySize: number, minimumRow: number) {
  const group = partySize === 1 ? '1 assento' : partySize + ' assentos juntos'
  return group + ' a partir da ' + minimumRow + 'ª fileira'
}
