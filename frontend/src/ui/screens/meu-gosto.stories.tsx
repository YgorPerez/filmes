import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { myTasteSearch } from '#/content/owner'
import { SearchCoversProvider } from '../search-covers'
import { MyTastePage } from '../my-taste-page'
import {
  FULL_TASTE,
  ratingPosters,
  TASTE,
  TASTE_PROGRAMS,
} from './my-taste.fixture'
import { onScreen, STORY_OWNER } from './screen.fixture'

// `/meu-gosto` (#2985): what Bruno likes, his Vetos, what he said and whom he
// agrees with, under the Você tab; and the lists of his Notas and Programas.

export default {
  title: 'Screens/MeuGosto',
  component: MyTastePage,
  ...onScreen('/meu-gosto'),
  args: {
    person: STORY_OWNER.person,
    part: 'gosto',
    search: myTasteSearch({}),
    data: TASTE,
  },
} satisfies Meta<typeof MyTastePage>

export const Web: StoryObj<typeof MyTastePage> = {}

/** Someone with 67 Notas: all of it in three phone screens of 390×844. */
export const Full: StoryObj<typeof MyTastePage> = {
  args: { data: FULL_TASTE },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const parts = page
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent)
    await expect(parts).toEqual([
      'Do que você mais gosta',
      'Vetos',
      'O que você disse',
      'O que contaram de você',
      'Compatibilidade',
    ])
    await expect(
      page.getByRole('link', { name: 'Importar e exportar' }),
    ).toHaveAttribute('href', '/meu-gosto/importar')
    await expect(canvasElement.scrollHeight).toBeLessThanOrEqual(3 * 844)
  },
}

/** Her Notas, one by one, each with its poster. */
export const Notas: StoryObj<typeof MyTastePage> = {
  args: { part: 'notas', data: FULL_TASTE },
  decorators: [
    (Story) => (
      <SearchCoversProvider value={ratingPosters}>
        <Story />
      </SearchCoversProvider>
    ),
  ],
}

/** Her Programas. */
export const Programas: StoryObj<typeof MyTastePage> = {
  args: { part: 'programas', data: TASTE_PROGRAMS },
}
