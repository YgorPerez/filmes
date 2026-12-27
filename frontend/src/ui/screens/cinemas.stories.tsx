import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import type { Cinema, CinemaSchedule, Showtime } from '#/content/cinemas'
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
      page.getByText('Conferir: com XD, assento com D-BOX'),
    ).toBeVisible()
    await expect(page.getByText('Conferir: assento com D-BOX')).toBeVisible()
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
export const AdjacentSeats: Story = {
  args: {
    owner: 'cinema-adjacent-story',
    schedules: [
      {
        ...schedule,
        showtimes: [
          {
            ...film,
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
    await expect(page.getByText(/B2, B3, B4/)).toBeVisible()
    await expect(
      page.getByRole('heading', { name: 'Assentos disponíveis' }),
    ).toBeVisible()
    await userEvent.click(page.getByText('Idioma, formato, sala e assento'))
    await userEvent.selectOptions(page.getByLabelText('D-BOX'), 'excluded')
    await expect(page.getByText(/K8, K6, K4.*11:35/)).toBeVisible()
  },
}
