import type { SeatMap } from '@filmes/finder/cinema-schedules'

const available = (label: string, dBox: boolean | null = false) => ({
  label,
  dBox,
  status: 'available' as const,
})

// Columns follow physical positions across the screen. A null is an aisle or gap.
const chart: SeatMap = {
  checkedAt: '20/11/2026 às 11:35',
  screenCenter: 4,
  screenWidth: 8,
  rows: [
    [null, null, null, available('Z1'), available('Z2'), available('Z3')],
    [
      available('K8'),
      available('K6'),
      available('K4'),
      null,
      available('K2'),
      available('K1'),
      null,
      available('K3'),
    ],
    [
      null,
      null,
      available('D1'),
      { ...available('D2'), status: 'restricted' },
      available('D3'),
      available('D4'),
      { ...available('D5'), status: 'occupied' },
    ],
    [available('H1', true), available('H2', true), available('H3', true)],
  ],
}

const uncertain: SeatMap = {
  ...chart,
  rows: [
    [
      null,
      null,
      null,
      available('M1', true),
      available('M2', null),
      available('M3', true),
    ],
  ],
}
process.env.E2E_CINEMA_MAPS = JSON.stringify({
  'mooca:101': chart,
  'mooca:103': uncertain,
  'mooca:106': { ...chart, screenCenter: 0, rows: [[available('A1', true)]] },
  'mooca:109': { ...chart, rows: [[available('C1', true)]] },
})

process.env.E2E_CINEMA_REFRESH = JSON.stringify({
  'mooca:101': {
    ...chart,
    checkedAt: '20/11/2026 às 11:43',
    rows: chart.rows.map((row, i) => (i === 1 ? [null] : row)),
  },
})
