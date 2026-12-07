import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Button } from './button'
import { FilmHeader, FilmHeaderSkeleton } from './film-header'
import { dark, light } from './theme-frame'

const meta = {
  title: 'Design system/Film header',
  parameters: { axe: true, tapTargets: true },
  component: FilmHeader,
  args: {
    film: {
      title: 'Ainda Estou Aqui',
      facts: '2024 · 2h 17 · Drama',
      imdb: 8.2,
      imdbVotes: '120 mil votos',
      predicted: 8.9,
      synopsis:
        'Rio de Janeiro, 1971. Eunice Paiva vê a vida da família virar quando o marido, o ex-deputado Rubens Paiva, é levado pelos militares e não volta.',
    },
    actions: (
      <>
        <Button icon="bookmark">Quero ver</Button>
        <Button variant="secondary" icon="eye">
          Já vi
        </Button>
      </>
    ),
  },
  decorators: [light],
} satisfies Meta<typeof FilmHeader>

export default meta

type Story = StoryObj<typeof meta>

export const Header: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Ainda Estou Aqui',
    )
    await expect(page.getByText('pra você')).toBeVisible()
  },
}

export const OriginalTitle: Story = {
  args: {
    film: {
      title: 'O Fabuloso Destino de Amélie Poulain',
      originalTitle: 'Le Fabuleux Destin d’Amélie Poulain',
      facts: '2001 · 2h 02 · Comédia, Romance',
      imdb: 8.3,
      predicted: null,
    },
  },
}

export const HeaderDark: Story = { decorators: [dark] }

export const Loading: Story = {
  decorators: [dark],
  render: () => <FilmHeaderSkeleton />,
}
