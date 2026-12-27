import type { Meta, StoryObj } from '@storybook/react-vite'
import { type ComponentProps, useState } from 'react'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import type { NameSearch } from '#/content/name-search'
import { NameScreen } from '../name-screen'
import { onScreen } from './screen.fixture'
import {
  COMPOSER_PAGE,
  LONG_NAME_PAGE,
  NAME_COVERS,
  NAME_PAGE,
} from './title-samples.fixture'

// `/nome/$id`, a director's, actor's or writer's page (#474): who she is,
// from TMDB, and her titles in one grid (#3179), with Bruno's Já vi on each.

/** The screen with the address' search kept here. */
function Screen(props: ComponentProps<typeof NameScreen>) {
  const [search, setSearch] = useState<NameSearch>({})
  return <NameScreen {...props} search={search} onSearch={setSearch} />
}

export default {
  title: 'Screens/Nome',
  component: NameScreen,
  render: (args) => <Screen {...args} />,
  ...onScreen('/nome/Q9000001'),
  args: { page: NAME_PAGE, covers: NAME_COVERS },
} satisfies Meta<typeof NameScreen>

type Story = StoryObj<typeof NameScreen>

/** One role and few titles: the grid alone, with no filter and no order. */
export const Web: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(titles(canvasElement)).toEqual([
      'Milagres de Domingo',
      'O Farol de Areia',
    ])
    await expect(
      canvas.queryByRole('button', { name: /^Ordenar e exibir/ }),
    ).toBeNull()
    await expect(canvas.queryByRole('link', { name: 'Direção' })).toBeNull()
    await expect(
      canvas.getByRole('link', { name: 'O que assistir com Helena Prado?' }),
    ).toBeVisible()
  },
}

/** A composer (#3913): the titles alone. "O que assistir com" finds no one by Música, so it is not offered. */
export const Composer: Story = {
  args: { page: COMPOSER_PAGE },
  play: async ({ canvasElement }) => {
    await expect(titles(canvasElement)).toEqual([
      'Milagres de Domingo',
      'O Farol de Areia',
    ])
    await expect(
      within(canvasElement).queryByRole('link', {
        name: /^O que assistir com/,
      }),
    ).toBeNull()
  },
}

/** The titles the grid draws, in its order. */
const titles = (canvas: HTMLElement) =>
  within(within(canvas).getByRole('list', { name: 'Títulos' }))
    .getAllByRole('link')
    .map((link) => link.getAttribute('aria-label')?.split(' (')[0])

/** A long career in three roles: each title once, the roles filter the grid
 * and add up, and the order is Explorar's button. */
export const Roles: Story = {
  args: { page: LONG_NAME_PAGE, covers: {} },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const tap = async (name: string) =>
      userEvent.click(canvas.getByRole('link', { name }))
    const count = (n: number) => canvas.findByText(`${n} títulos`)
    await count(60)
    await expect(titles(canvasElement).slice(0, 3)).toEqual([
      'Verão de 2024',
      'Verão de 2023',
      'Verão de 2022',
    ])

    await tap('Roteiro')
    await count(15)
    await expect(titles(canvasElement).slice(0, 2)).toEqual([
      'Verão de 2024',
      'Verão de 2020',
    ])
    await tap('Elenco')
    await count(45)
    await tap('Roteiro')
    await count(30)
    await tap('Elenco')
    await count(60)

    await userEvent.click(
      canvas.getByRole('button', { name: 'Ordenar e exibir: Mais novos' }),
    )
    const body = within(canvasElement.ownerDocument.body)
    await userEvent.click(
      await body.findByRole('link', { name: 'Mais votados' }),
    )
    await waitFor(() => expect(titles(canvasElement)[0]).toBe('Verão de 1999'))
  },
}

/** Each title is read and has no poster: one missing from the answer was not read, and is asked again. */
const askCovers = fn(async (films: readonly string[]) =>
  Object.fromEntries(films.map((film) => [film, null])),
)

/** The posters are asked as the grid nears them, each once. */
export const Posters: Story = {
  args: {
    page: LONG_NAME_PAGE,
    covers: { tt9002024: null },
    loadCovers: askCovers,
  },
  beforeEach: () => void askCovers.mockClear(),
  play: async ({ canvasElement }) => {
    const asked = () => askCovers.mock.calls.flatMap(([films]) => films)
    within(canvasElement)
      .getByRole('list', { name: 'Títulos' })
      .scrollIntoView()
    await waitFor(() => expect(asked()).toContain('tt9002023'))
    await expect(asked()).not.toContain('tt9002024')
    await expect(asked()).not.toContain('tt9001965')

    window.scrollTo(0, document.documentElement.scrollHeight)
    await waitFor(() => expect(asked()).toContain('tt9001965'))
    await expect(new Set(asked()).size).toBe(asked().length)
  },
}

/** Filmes, Séries and Anime take Explorar's three taps (#3189). */
export const Kinds: Story = {
  args: { page: LONG_NAME_PAGE, covers: {} },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const tap = async (name: RegExp) =>
      userEvent.click(canvas.getByRole('link', { name }))
    await tap(/^Anime/)
    await canvas.findByText('2 títulos')
    await expect(titles(canvasElement)).toEqual([
      'Verão de 2024',
      'Verão de 2023',
    ])
    await tap(/^Anime/)
    await canvas.findByText('58 títulos')
    await tap(/^Séries/)
    await canvas.findByText('8 títulos')
  },
}
