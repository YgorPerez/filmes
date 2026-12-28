import type { Meta, StoryObj } from '@storybook/react-vite'
import { dark } from './ds/theme-decorators'
import { FilmViewDetails } from './film-details'
import { expect, waitFor, within } from 'storybook/test'
import { STUDIO_LOGOS } from '../../../packages/finder/story-studios'
import { light } from './ds/theme-decorators'
import farol from './fixture-posters/tt9000101.svg?url'
import { FILM_PAGE } from './screens/title-samples.fixture'

// The Ficha técnica of the title page (#2974): portraits, studio logos and flags (#4524), and the rest in words.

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

const WHOLE: typeof details = {
  ...details,
  countries: [
    { id: 'Q155', name: 'Brasil', code: 'BR' },
    { id: 'Q15180', name: 'União Soviética', code: 'SUHH' },
    { id: 'Q7318', name: 'Alemanha Nazi' },
  ],
  studios: [
    { id: 'Q9000201', name: 'Maré Filmes' },
    { id: 'Q9000202', name: 'Norte' },
    { id: 'Q9000203', name: 'Rubra' },
    { id: 'tmdb-company-601', name: 'Estúdio Quebrado' },
    { id: 'tmdb-company-602', name: 'Estúdio Azul' },
  ],
  pictures: {
    people: { Q9000001: farol, Q9000304: farol },
    studios: {
      Q9000201: STUDIO_LOGOS.dark,
      Q9000202: STUDIO_LOGOS.light,
      Q9000203: STUDIO_LOGOS.color,
      'tmdb-company-601': STUDIO_LOGOS.broken,
    },
  },
  crew: {
    ...details.crew,
    writer: [
      { id: 'Q9000001', name: 'Helena Prado' },
      { id: 'Q9000002', name: 'Rui Valença' },
    ],
    originalAuthor: [{ id: 'tmdb-person-2', name: 'Célia Marinho' }],
    cinematography: [{ id: 'Q9000301', name: 'Davi Rocha' }],
    editor: [{ id: 'Q9000302', name: 'Noemi Prado' }],
    music: [
      { id: 'Q9000304', name: 'Fábio Nunes' },
      { id: null, name: 'Gina Reis' },
    ],
    producer: [
      { id: null, name: 'Gil Porto' },
      { id: null, name: 'Marta Reis' },
    ],
    casting: [{ id: null, name: 'Hugo Alencar' }],
    productionDesigner: [{ id: null, name: 'Olga Serra' }],
    costumeDesigner: [{ id: null, name: 'Tito Vidal' }],
  },
  distributors: [{ id: 'Q9000401', name: 'Vitral' }],
}

/** All ten roles (#3813): three as portraits, a person of two roles once, and
 * the others in the list. Who has no page is a plain name. */
export const WholeCrew: Story = {
  args: { details: WHOLE },
  parameters: { axe: true, tapTargets: true },
  play: async ({ canvas }) => {
    const terms = canvas.getAllByRole('term').map((term) => term.textContent)
    await expect(terms).toEqual([
      'Duração',
      'Classificação',
      'Idioma original',
      'Autoria original',
      'Fotografia',
      'Montagem',
      'Produção',
      'Produção de elenco',
      'Direção de arte',
      'Figurino',
      'Distribuição',
    ])
    const faces = within(canvas.getByRole('list', { name: 'Equipe principal' }))
    await expect(
      faces.getAllByRole('listitem').map((item) => item.textContent),
    ).toEqual([
      'Helena PradoDireção, Roteiro',
      'RVRui ValençaRoteiro',
      'Fábio NunesMúsica',
      'GRGina ReisMúsica',
    ])
    await expect(
      faces.getByRole('link', { name: 'Helena Prado' }),
    ).toHaveAttribute('href', '/nome/Q9000001')
    await expect(faces.queryByRole('link', { name: 'Gina Reis' })).toBeNull()
    await expect(
      canvas.getByRole('link', { name: 'Noemi Prado' }),
    ).toBeVisible()
    await expect(canvas.queryByRole('link', { name: 'Tito Vidal' })).toBeNull()
  },
}

/** Every studio is a way to its page, by its logo or its name, and so is
 * every country. */
export const LogosAndFlags: Story = {
  args: { details: WHOLE },
  play: async ({ canvas }) => {
    const studios = canvas.getByRole('list', { name: 'Estúdios' })
    // The one whose logo does not come is its name.
    await waitFor(() =>
      expect(within(studios).getAllByRole('img')).toHaveLength(3),
    )
    for (const { id, name } of WHOLE.studios)
      await expect(within(studios).getByRole('link', { name })).toHaveAttribute(
        'href',
        `/estudio/${id}`,
      )
    const countries = canvas.getByRole('list', { name: 'Países' })
    for (const { id, name } of WHOLE.countries)
      await expect(
        within(countries).getByRole('link', { name }),
      ).toHaveAttribute('href', `/pais/${id}`)
    await expect(within(countries).getByText('SU')).toBeVisible()
  },
}

/** The same on the light theme: the plate of the logos does not change. */
export const Light: Story = {
  args: { details: WHOLE },
  decorators: [light],
  parameters: { axe: true },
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

export const Anime: Story = {
  args: {
    about: {
      sourceWorks: ['Do mangá Luz, de Aya Mori'],
      ficha: [{ label: 'Público', value: 'Seinen' }],
      voices: [{ id: 'Q9900701', name: 'Yuki Mar', character: 'Lua' }],
      animeTags: [
        { tag: 'coming of age', label: 'amadurecimento', spoiler: false },
        { tag: 'shapeshifting', label: 'metamorfose', spoiler: true },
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
