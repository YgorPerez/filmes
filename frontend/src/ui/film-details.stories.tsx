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
        originalAuthor: [{ id: 'tmdb-person-2', name: 'Célia Marinho' }],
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

/** The studios only TMDB has open their pages by its ids (#3819). */
export const TmdbStudios: Story = {
  args: {
    details: {
      ...details,
      studios: [{ id: 'tmdb-company-601', name: 'Estúdio Azul' }],
    },
  },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('link', { name: 'Estúdio Azul' }),
    ).toHaveAttribute('href', '/estudio/tmdb-company-601')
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

const credit = {
  id: 'Q9900701',
  name: 'Yuki Mar',
  source: 'Wikidata',
  date: '2026-11-20',
  factId: 'voice',
}
export const Anime: Story = {
  args: {
    anime: {
      animeFacts: {
        sourceWorks: [
          {
            ...credit,
            id: 'Q204',
            name: 'Luz',
            kind: 'manga',
            authors: ['Aya Mori'],
          },
        ],
        demographics: [{ ...credit, id: 'seinen', name: 'Seinen' }],
        studios: [],
        voices: [{ ...credit, characters: ['Lua'], credits: [] }],
      },
      aniList: [
        {
          id: 199,
          fetchedOn: '2026-11-20',
          score: 86,
          tags: [
            {
              tag: 'coming of age',
              label: 'amadurecimento',
              rank: 88,
              spoiler: false,
            },
            {
              tag: 'shapeshifting',
              label: 'metamorfose',
              rank: 78,
              spoiler: true,
            },
          ],
        },
      ],
    },
  },
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByText('Do mangá Luz, de Aya Mori')).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: 'Yuki Mar' }),
    ).toHaveAttribute('href', '/nome/Q9900701')
    await expect(canvas.getByText('metamorfose')).not.toBeVisible()
    await userEvent.click(canvas.getByText('Tags com spoilers'))
    await expect(
      canvas.getByRole('link', { name: 'metamorfose' }),
    ).toHaveAttribute('href', '/explorar?tag-anime=shapeshifting')
  },
}
