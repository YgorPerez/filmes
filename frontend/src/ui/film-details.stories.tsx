import type { Meta, StoryObj } from '@storybook/react-vite'
import { dark } from './ds/theme-decorators'
import { FilmViewDetails } from './film-details'
import { expect } from 'storybook/test'
import { FILM_PAGE } from './screens/title-samples.fixture'

// The Ficha técnica of the title page (#2974).

const { details } = FILM_PAGE

const meta = {
  title: 'Title page/Ficha',
  component: FilmViewDetails,
  decorators: [dark],
  args: { details },
} satisfies Meta<typeof FilmViewDetails>
export default meta
type Story = StoryObj<typeof meta>

export const Film: Story = {}

export const WithoutTags: Story = {
  args: { details: { ...details, tags: [] } },
}

/** All ten roles (#3813): Wikidata's people link to their pages, the ones
 * only TMDB has are plain names. */
export const WholeCrew: Story = {
  args: {
    details: {
      ...details,
      crew: {
        ...details.crew,
        originalAuthor: [{ id: null, name: 'Célia Marinho' }],
        cinematography: [{ id: 'Q9000301', name: 'Davi Rocha' }],
        editor: [{ id: 'Q9000302', name: 'Noemi Prado' }],
        music: [{ id: null, name: 'Fábio Nunes' }],
        producer: [
          { id: null, name: 'Gil Porto' },
          { id: null, name: 'Marta Reis' },
        ],
        casting: [{ id: null, name: 'Hugo Alencar' }],
        productionDesigner: [{ id: null, name: 'Olga Serra' }],
        costumeDesigner: [{ id: null, name: 'Tito Vidal' }],
      },
    },
  },
  play: async ({ canvas }) => {
    const roles = canvas.getAllByRole('term').map((term) => term.textContent)
    await expect(roles).toEqual([
      'Duração',
      'Classificação',
      'País',
      'Idioma original',
      'Direção',
      'Roteiro',
      'Autoria original',
      'Fotografia',
      'Montagem',
      'Música',
      'Produção',
      'Produção de elenco',
      'Direção de arte',
      'Figurino',
      'Estúdio',
    ])
    await expect(
      canvas.getByRole('link', { name: 'Noemi Prado' }),
    ).toBeVisible()
    await expect(canvas.queryByRole('link', { name: 'Tito Vidal' })).toBeNull()
  },
}

/** The studio Wikidata has opens its page (#3817). */
export const LinkedStudio: Story = {
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('link', { name: 'Maré Filmes' }),
    ).toHaveAttribute('href', '/estudio/Q9000201')
  },
}

/** The studios only TMDB has are plain names: they have no page. */
export const TmdbStudios: Story = {
  args: {
    details: {
      ...details,
      studios: [
        { id: null, name: 'Estúdio Azul' },
        { id: null, name: 'Estúdio Verde' },
      ],
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/Estúdio Azul/)).toBeVisible()
    await expect(canvas.getByText(/Estúdio Verde/)).toBeVisible()
    await expect(canvas.queryByRole('link', { name: /Estúdio/ })).toBeNull()
  },
}

/** A series lists every director of its episodes. */
export const ManyDirectors: Story = {
  args: {
    details: {
      ...details,
      crew: {
        ...details.crew,
        director: Array.from({ length: 20 }, (_, n) => ({
          id: `Q90001${n}`,
          name: `Direção de Episódio ${n + 1}`,
        })),
      },
    },
  },
  play: async ({ canvas, userEvent }) => {
    await expect(
      canvas.getAllByRole('link', { name: /Episódio/ }),
    ).toHaveLength(3)
    await userEvent.click(canvas.getByRole('button', { name: /mais 17/ }))
    await expect(
      canvas.getAllByRole('link', { name: /Episódio/ }),
    ).toHaveLength(20)
  },
}
