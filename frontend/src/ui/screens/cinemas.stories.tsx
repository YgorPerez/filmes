import { listingKey } from '#/content/seat-checks'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import type {
  Cinema,
  CinemaSchedule,
  Showtime,
} from '@filmes/finder/cinema-schedules'
import { Cinemas } from '../cinemas'
import { onScreen } from './screen.fixture'

const mooca: Cinema = {
  id: 'mooca',
  name: 'Cinemark Mooca Plaza',
  url: 'https://example.org/mooca',
}
const guarulhos: Cinema = {
  id: 'guarulhos',
  name: 'Cinemark Internacional Shopping',
  url: 'https://example.org/guarulhos',
}
const today = '2026-11-20'
const film: Showtime = {
  id: '1',
  cinema: mooca,
  title: 'Órbita de Vidro',
  originalTitle: null,
  day: today,
  time: '13:10',
  room: 'Sala 4',
  features: ['Dublado', 'XD'],
  price: 39.9,
  checkout: 'https://example.org/1',
  preSale: false,
}
const schedule: CinemaSchedule = {
  cinema: mooca,
  days: [today],
  failedDays: [],
  unavailable: false,
  showtimes: [film],
}
const other: CinemaSchedule = {
  ...schedule,
  cinema: guarulhos,
  showtimes: [
    {
      ...film,
      id: '2',
      cinema: guarulhos,
      time: '17:20',
      room: 'Sala 2',
      features: ['Legendado'],
      price: null,
      preSale: null,
      checkout: 'https://example.org/2',
    },
  ],
}

export default {
  title: 'Screens/Cinemas',
  component: Cinemas,
  ...onScreen('/cinemas'),
  args: {
    owner: 'bruno',
    location: {
      locate: (_choose, failed) => failed(1),
      search: async () => [],
    },
    schedules: [schedule, other],
  },
} satisfies Meta<typeof Cinemas>

type Story = StoryObj<typeof Cinemas>

export const Web: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      await page.findByRole('link', { name: /13:10/ }),
    ).toHaveAttribute('href', 'https://example.org/1')
    await expect(page.getByRole('link', { name: /17:20/ })).toHaveAttribute(
      'href',
      'https://example.org/2',
    )
  },
}

/** One cinema shows at once while the other has not answered (#4791). */
export const CinemaLoading: Story = {
  args: {
    schedules: [schedule, { ...other, days: [], showtimes: [], loading: true }],
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(await page.findByRole('link', { name: /13:10/ })).toBeVisible()
    await expect(
      page.getByText('Cinemark Internacional Shopping · Carregando horários…'),
    ).toBeVisible()
    await expect(page.queryByText('Programação parcial')).toBeNull()
    await userEvent.type(page.getByRole('searchbox'), 'Contos')
    await expect(page.queryByText(/Nenhum horário encontrado/)).toBeNull()
  },
}

export const FeatureChoices: Story = {
  args: {
    owner: 'cinema-feature-story',
    schedules: [
      {
        ...schedule,
        showtimes: [
          { ...film, fee: 3.5, features: ['Dublado', 'XD', 'D-Box'] },
        ],
      },
      other,
    ],
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const summary = await page.findByText('Idioma, formato, sala e assento')
    await userEvent.click(summary)
    await userEvent.selectOptions(page.getByLabelText('XD'), 'required')
    await userEvent.selectOptions(page.getByLabelText('D-BOX'), 'required')
    await expect(page.getByText(/taxas de R\$\s*3,50 por pessoa/)).toBeVisible()
    await expect(
      page.getByText(/^Conferir: com XD, assento com D-BOX/),
    ).toBeVisible()
    await expect(page.getByText(/^Conferir: assento com D-BOX/)).toBeVisible()
    await userEvent.click(summary)
    await expect(page.getByText('Exijo D-BOX')).toBeVisible()
  },
}

export const PreSale: Story = {
  args: {
    schedules: [
      {
        ...schedule,
        showtimes: [
          film,
          { ...film, id: '3', title: 'Contos de Inverno', preSale: true },
        ],
      },
      other,
    ],
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(
      await page.findByRole('button', { name: 'Pré-venda' }),
    )
    await expect(page.getByText('Contos de Inverno')).toBeVisible()
    await expect(page.queryByText('Órbita de Vidro')).not.toBeInTheDocument()
  },
}

const missing = (source: CinemaSchedule): CinemaSchedule => ({
  ...source,
  days: [],
  showtimes: [],
  unavailable: true,
})
export const Partial: Story = {
  args: { schedules: [schedule, missing(other)] },
}

export const NoShowtimes: Story = {
  args: {
    schedules: [
      { ...schedule, showtimes: [] },
      { ...other, showtimes: [] },
    ],
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(await page.findByText(/Nenhum horário/)).toBeVisible()
  },
}

export const Unavailable: Story = {
  args: { schedules: [missing(schedule), missing(other)] },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      await page.findByText('Programação indisponível'),
    ).toBeVisible()
    await expect(page.queryByText(/Nenhum horário/)).not.toBeInTheDocument()
  },
}

const atMooca = {
  latitude: -23.57975,
  longitude: -46.59441,
  label: 'Mooca',
}

export const RadiusBoundary: Story = {
  args: {
    owner: 'boundary',
    location: { locate: (choose) => choose(atMooca), search: async () => [] },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(
      await page.findByText('Distância e cinemas favoritos'),
    )
    await userEvent.click(
      page.getByRole('button', { name: 'Usar localização atual' }),
    )
    const radius = page.getByLabelText('Raio em km')
    await userEvent.clear(radius)
    await userEvent.type(radius, '0')
    await expect(page.getByText(/Mooca Plaza · 0,0 km/)).toBeVisible()
    await expect(
      page.queryByRole('link', { name: /17:20/ }),
    ).not.toBeInTheDocument()
  },
}

export const AmbiguousAddress: Story = {
  args: {
    owner: 'ambiguous',
    location: {
      locate: (_choose, failed) => failed(1),
      search: async () => [
        atMooca,
        { label: 'Guarulhos', latitude: -23.48816, longitude: -46.54954 },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(
      await page.findByText('Distância e cinemas favoritos'),
    )
    await userEvent.click(
      page.getByRole('button', { name: 'Usar localização atual' }),
    )
    await expect(page.getByText(/Localização negada/)).toBeVisible()
    await userEvent.type(
      page.getByLabelText('Endereço ou ponto de referência'),
      'Shopping',
    )
    await userEvent.click(page.getByRole('button', { name: 'Buscar endereço' }))
    await userEvent.click(
      await page.findByRole('button', { name: 'Guarulhos' }),
    )
    const favorite = page.getByRole('button', { name: 'Cinemark Mooca Plaza' })
    if (favorite.getAttribute('aria-pressed') !== 'true')
      await userEvent.click(favorite)
    await expect(
      page.getByRole('heading', { name: 'Favoritos fora do raio' }),
    ).toBeVisible()
    await expect(page.getByText(/Mooca Plaza · 11,2 km/)).toBeVisible()
  },
}

const normalSeat = (label: string) => ({
  label,
  status: 'available' as const,
  dBox: false,
})
const groupMap = {
  checkedAt: '20/11/2026 às 11:35',
  screenCenter: 8,
  screenWidth: 13,
  rows: Array.from('ABCDEFGH', (row) =>
    Array.from({ length: 17 }, (_, column) => {
      if (column === 3 || column === 13) return null
      const seat = normalSeat(row + (column + 1))
      return row === 'C' || column % 4
        ? seat
        : { ...seat, status: 'occupied' as const }
    }),
  ),
}

export const SevenTogether: Story = {
  args: {
    owner: 'cinema-group-story',
    filmTitles: [film.title],
    today,
    schedules: [
      { ...schedule, showtimes: [{ ...film, seatMap: groupMap, fee: 3.5 }] },
    ],
    refresh: async () => [{ ...groupMap, remainingMs: 30_000 }],
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(await page.findByRole('button', { name: 'Filtros' }))
    for (const [label, value] of [
      ['Pessoas', '7'],
      ['Fileira mínima', '3'],
    ] as const) {
      const field = page.getByLabelText(label)
      await userEvent.clear(field)
      await userEvent.type(field, value)
    }
    await userEvent.click(page.getByRole('button', { name: 'Ver horários' }))
    await expect(
      await page.findByText(/C6, C7, C8, C9, C10, C11, C12.*3ª fileira/),
    ).toBeVisible()
    await expect(
      page.getByRole('img', {
        name: /7 assentos juntos.*3ª fileira.*no centro/,
      }),
    ).toBeVisible()
    await expect(page.getByText(/Estimativa.*R\$\s*303,80/)).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: /Comprar/ }))
    await expect(
      await page.findByRole('link', { name: /Abrir venda oficial/ }),
    ).toHaveAttribute('href', 'https://example.org/1')
  },
}

export const AdjacentSeats: Story = {
  args: {
    owner: 'cinema-adjacent-story',
    schedules: [
      {
        ...schedule,
        showtimes: [
          {
            ...film,
            fee: 3.5,
            seatMap: {
              checkedAt: '20/11/2026 às 11:35',
              screenCenter: 2,
              screenWidth: 5,
              rows: [
                [normalSeat('J1'), null, normalSeat('J2')],
                [
                  normalSeat('K8'),
                  normalSeat('K6'),
                  normalSeat('K4'),
                  null,
                  normalSeat('K2'),
                ],
                [
                  null,
                  ...['B2', 'B3', 'B4'].map((label) => ({
                    ...normalSeat(label),
                    dBox: true,
                  })),
                ],
              ],
            },
          },
        ],
      },
      other,
    ],
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const party = await page.findByLabelText('Pessoas')
    await userEvent.clear(party)
    await userEvent.type(party, '3')
    await expect(await page.findByText(/B2, B3, B4/)).toBeVisible()
    await expect(
      page.getByRole('heading', { name: 'Assentos disponíveis' }),
    ).toBeVisible()
    await userEvent.click(page.getByText('Idioma, formato, sala e assento'))
    await userEvent.selectOptions(page.getByLabelText('D-BOX'), 'excluded')
    await expect(page.getByText(/K8, K6, K4.*sem D-BOX.*11:35/)).toBeVisible()
    await expect(page.getByText(/Estimativa.*R\$\s*130,20/)).toBeVisible()
    await userEvent.selectOptions(page.getByLabelText('D-BOX'), 'required')
    await expect(page.getByText(/B2, B3, B4.*com D-BOX/)).toBeVisible()
    await expect(page.queryByText(/Estimativa para/)).not.toBeInTheDocument()
  },
}

const exampleMap = {
  remainingMs: 30_000,
  checkedAt: '20/11/2026 às 11:35',
  screenCenter: 0,
  screenWidth: 4,
  rows: [[normalSeat('K8')]],
}
const mapped = [{ ...schedule, showtimes: [{ ...film, seatMap: exampleMap }] }]

export const UnnumberedDBox: Story = {
  args: {
    owner: 'cinema-unnumbered-story',
    schedules: [
      {
        ...schedule,
        showtimes: [
          {
            ...film,
            features: ['D-BOX'],
            seatMap: { ...exampleMap, incomplete: true, dBoxCheck: 'number' },
          },
        ],
      },
    ],
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(
      await page.findByText('Idioma, formato, sala e assento'),
    )
    await userEvent.selectOptions(page.getByLabelText('D-BOX'), 'required')
    await expect(page.getByText('A conferir')).toBeVisible()
    await expect(
      page.getByText(/números dos assentos D-BOX não exibidos/),
    ).toBeVisible()
    await userEvent.selectOptions(page.getByLabelText('D-BOX'), 'excluded')
    await expect(page.getByText(/K8.*sem D-BOX/)).toBeVisible()
  },
}

export const ChangedSeats: Story = {
  args: {
    owner: 'cinema-changed-story',
    schedules: mapped,
    refresh: async () => [
      {
        ...exampleMap,
        checkedAt: '20/11/2026 às 11:43',
        rows: [[normalSeat('K6')]],
      },
    ],
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(await page.findByRole('button', { name: /Comprar/ }))
    await expect(await page.findByText(/K6.*11:43/)).toBeVisible()
    await expect(page.queryByText(/Estimativa para/)).not.toBeInTheDocument()
    await expect(
      page.queryByRole('link', { name: /Abrir venda oficial/ }),
    ).not.toBeInTheDocument()
    await userEvent.click(
      page.getByRole('button', { name: 'Aceitar novos assentos' }),
    )
    await expect(
      await page.findByRole('link', { name: /Abrir venda oficial/ }),
    ).toHaveAttribute('href', 'https://example.org/1')
    await expect(
      page.getByRole('button', { name: 'Copiar assentos' }),
    ).toBeVisible()
  },
}
export const UnavailableSeats: Story = {
  args: {
    owner: 'cinema-failed-story',
    schedules: mapped,
    refresh: async () => [null],
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(await page.findByRole('button', { name: /Comprar/ }))
    await expect(
      await page.findByText(/Não foi possível verificar os assentos/),
    ).toBeVisible()
    await expect(page.queryByText(/K8/)).not.toBeInTheDocument()
  },
}
export const SoldOut: Story = {
  args: {
    owner: 'cinema-sold-story',
    schedules: mapped,
    refresh: async () => [
      {
        ...exampleMap,
        checkedAt: '20/11/2026 às 11:43',
        rows: [[{ ...normalSeat('K8'), status: 'occupied' as const }]],
      },
    ],
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(await page.findByRole('button', { name: /Comprar/ }))
    await expect(await page.findByText(/Sem bloco/)).toBeVisible()
    await expect(page.queryByText(/K8/)).not.toBeInTheDocument()
  },
}

export const ClosestTiedSeats: Story = {
  args: {
    owner: 'cinema-distance-story',
    schedules: [
      ...mapped,
      {
        ...other,
        showtimes: [{ ...other.showtimes[0]!, seatMap: exampleMap }],
      },
    ],
    location: {
      locate: (choose) =>
        choose({
          label: 'Guarulhos',
          latitude: -23.48816,
          longitude: -46.54954,
        }),
      search: async () => [],
    },
    refresh: async () => [{ ...exampleMap, checkedAt: '20/11/2026 às 11:43' }],
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(
      await page.findByText('Distância e cinemas favoritos'),
    )
    const radius = page.getByLabelText('Raio em km')
    await userEvent.clear(radius)
    await userEvent.type(radius, '12')
    await userEvent.click(
      page.getByRole('button', { name: 'Usar localização atual' }),
    )
    const results = within(page.getByRole('article'))
    const choices = await results.findAllByRole('button', { name: /Comprar/ })
    await expect(choices[0]).toHaveTextContent('17:20')
    await expect(choices[1]).toHaveTextContent('13:10')
    await userEvent.click(choices[0]!)
    await expect(
      await results.findByRole('link', { name: /Abrir venda oficial/ }),
    ).toHaveAttribute('href', 'https://example.org/2')
  },
}

export const CheckOneShowtime: Story = {
  args: {
    owner: 'cinema-verify-story',
    schedules: [
      {
        ...other,
        showtimes: other.showtimes.map((item) => ({
          ...item,
          canCheckSeats: true,
        })),
      },
    ],
    refresh: async () => [exampleMap],
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      await page.findByRole('link', { name: /17:20.*Abrir venda oficial/ }),
    ).toBeVisible()
    await userEvent.click(
      await page.findByRole('button', { name: /Verificar assentos.*17:20/ }),
    )
    await expect(
      await page.findByText(/K8.*Verificado em.*11:35/),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: /Comprar.*17:20/ }),
    ).toBeVisible()
  },
}

export const CompareShowtimes: Story = {
  args: {
    owner: 'cinema-comparison-story',
    schedules: [
      {
        ...schedule,
        showtimes: ['13:10', '14:10', '15:10', '16:10', '17:10'].map(
          (time, i) => ({
            ...film,
            time,
            id: String(i + 1),
            canCheckSeats: true,
          }),
        ),
      },
    ],
    refresh: async ({ ids }) =>
      ids.map((key) => {
        const id = listingKey(key)
        if (id === 'mooca:1' || id === 'mooca:3')
          return { temporary: true as const, remainingMs: 5000 }
        if (id === 'mooca:4')
          return { ...exampleMap, incomplete: true, rows: [[null]] }
        return {
          ...exampleMap,
          rows: [[normalSeat(id === 'mooca:2' ? 'K8' : 'A4')]],
        }
      }),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const compare = await page.findByRole('button', {
      name: /Comparar assentos.*4/,
    })
    await expect(page.queryByText(/K8/)).not.toBeInTheDocument()
    await userEvent.click(compare)
    await expect(await page.findByText(/K8.*11:35/)).toBeVisible()
    await expect(
      page.getAllByText(/Não foi possível verificar os assentos/),
    ).toHaveLength(2)
    await expect(page.getByText(/Mapa inconclusivo em.*11:35/)).toBeVisible()
    await expect(page.getByText(/Horários ainda sem consulta: 1/)).toBeVisible()
    await expect(page.queryByText(/A4/)).not.toBeInTheDocument()
    await userEvent.click(
      page.getByRole('button', { name: /Comparar assentos.*1/ }),
    )
    await expect(await page.findByText(/A4.*11:35/)).toBeVisible()
    await expect(
      page.getByRole('button', { name: /Comparar assentos/ }),
    ).toBeDisabled()
  },
}

export const Together: Story = {
  args: {
    owner: 'cinema-together',
    filmTitles: [film.title],
    today,
    schedules: [
      {
        ...schedule,
        showtimes: ['13:10', '14:10', '15:10', '16:10', '17:10', '18:10'].map(
          (time, i) => ({
            ...film,
            id: String(i + 1),
            time,
            canCheckSeats: true,
          }),
        ),
      },
    ],
    refresh: async ({ ids }) =>
      ids.map((id) =>
        listingKey(id) === 'mooca:1'
          ? null
          : {
              ...exampleMap,
              screenWidth: 9,
              screenCenter: 4,
              rows: [
                [],
                [],
                Array.from({ length: 9 }, (_, i) => normalSeat('C' + (i + 1))),
              ],
            },
      ),
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const plus = await page.findByRole('button', { name: 'Adicionar pessoa' })
    for (let i = 0; i < 6; i++) await userEvent.click(plus)
    await userEvent.click(page.getByRole('button', { name: 'Filtros' }))
    const row = page.getByLabelText('Fileira mínima')
    await userEvent.clear(row)
    await userEvent.type(row, '3')
    await userEvent.click(page.getByRole('button', { name: 'Ver horários' }))
    await userEvent.click(
      page.getByRole('button', { name: 'Encontrar lugares juntos' }),
    )
    await expect(await page.findByText(/6 de 6 horários/)).toBeVisible()
    await expect(
      await page.findAllByText(/C2, C3, C4, C5, C6, C7, C8.*3ª fileira/),
    ).toHaveLength(5)
  },
}
