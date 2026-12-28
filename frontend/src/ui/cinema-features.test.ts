import { expect, test } from 'vite-plus/test'
import type { Showtime } from '@filmes/finder/cinema-schedules'
import { filterShowtimes } from './cinema-features'

test('A conferir explains only uncertainties relevant to the requested seats', () => {
  const item: Showtime = {
    id: '1',
    cinema: { id: 'mooca', name: 'Mooca', url: '' },
    title: 'Lua',
    originalTitle: null,
    day: '2026-11-20',
    time: '17:20',
    room: 'Sala 1',
    features: [],
    price: null,
    checkout: null,
    preSale: false,
    seatMap: {
      incomplete: true,
      unreadableNumbers: true,
      dBoxCheck: 'type',
      checkedAt: '11:00',
      screenCenter: 1,
      screenWidth: 3,
      rows: [[null, null, null]],
    },
  }
  const seats = { partySize: 2, minimumRow: 1 }
  const reasons = (choice: 'required' | 'excluded' | 'indifferent') =>
    filterShowtimes([item], { 'D-BOX': choice }, seats, () => [])
      .missing.get(item)
      ?.join(', ')
  expect(reasons('indifferent')).toContain('números dos assentos comuns')
  expect(reasons('indifferent')).not.toContain('legenda')
  expect(reasons('excluded')).toContain('números dos assentos comuns')
  expect(reasons('required')).not.toContain('assentos comuns')
  expect(reasons('required')).toContain('legenda')
})
