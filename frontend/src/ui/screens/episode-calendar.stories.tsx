import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Calendar, ReleaseViews } from '../episode-calendar'
import { onScreen } from './screen.fixture'

const anime = {
  id: 'simkl:931899:1',
  episode: null,
  title: 'Attack on Titan',
  show: 'tt2560140',
  season: null,
  number: 1,
  date: '2026-11-19',
  time: '13:30',
  airsAt: '2026-11-19T16:30:00Z',
  source: 'simkl' as const,
  anime: true,
  followed: true,
  watched: false,
  url: 'https://simkl.com/anime/931899/attack-on-titan',
}
const week = {
  animeCalendar: true,
  view: 'week' as const,
  from: '2026-11-16',
  to: '2026-11-22',
  timeZone: 'America/Sao_Paulo',
  items: [
    anime,
    {
      ...anime,
      id: 'simkl:931899:2',
      date: '2026-11-21',
      number: 2,
      time: null,
      airsAt: null,
    },
  ],
}

export default {
  title: 'Screens/Lançamentos/Calendário',
  component: Calendar,
  ...onScreen('/explorar'),
  args: {
    page: week,
    search: { vista: 'semana', data: week.from },
    personal: true,
  },
  render: (args) => (
    <>
      <ReleaseViews
        search={args.search}
        animeCalendar={args.page.animeCalendar}
      />
      <Calendar {...args} />
    </>
  ),
} satisfies Meta<typeof Calendar>

type Story = StoryObj<typeof Calendar>

export const Week: Story = {
  beforeEach: () => {
    // Storybook reads the clock to log each call of its spies: a spy on it
    // would call itself.
    const { now } = Date
    Date.now = () => Date.parse('2026-11-19T15:00:00Z')
    return () => {
      Date.now = now
    }
  },
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement)
    await expect(
      screen.getByRole('link', { name: /Attack on Titan.*13:30/ }),
    ).toHaveAttribute('href', '/serie/tt2560140')
    await expect(screen.getByRole('timer')).toHaveTextContent('Em 1 h 30 min')
    await expect(screen.getByText(/Horário a confirmar/)).toBeVisible()
    await expect(screen.getAllByRole('link', { name: /^Simkl/ })).toHaveLength(
      2,
    )
  },
}

export const Season: Story = {
  args: {
    page: { ...week, view: 'season', from: '2026-10-01', to: '2026-12-31' },
    search: { vista: 'temporada', data: '2026-10-01' },
    personal: false,
  },
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement)
    await expect(screen.getByText('Outono de 2026')).toBeVisible()
    await expect(screen.queryByText('Acompanho')).toBeNull()
  },
}

export const EmptyWeek: Story = { args: { page: { ...week, items: [] } } }

export const WithoutSimkl: Story = {
  args: {
    page: {
      ...week,
      animeCalendar: false,
      items: [
        {
          ...anime,
          title: 'Horizonte',
          source: 'tmdb',
          anime: false,
          season: 1,
          time: null,
          airsAt: null,
          url: null,
        },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement)
    await expect(screen.queryByText('Temporada')).toBeNull()
    await expect(screen.queryByText('Anime')).toBeNull()
    await expect(screen.getByText('Horizonte')).toBeVisible()
  },
}
