import type { Meta, StoryObj } from '@storybook/react-vite'
import { type ComponentProps, useState } from 'react'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import type { NameBiography } from '@filmes/engine'
import { receiveFailures } from '@filmes/finder/failure-report'
import type { NameSearch } from '@filmes/finder/name-search'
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
    // How much of her work he has seen, as in the app (#4518).
    await expect(canvas.getByText('2 filmes, 50% vistos')).toBeVisible()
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

/** Someone only TMDB has (#3819): her photo, and her titles by its credits.
 * A Sessão with her starts from here (#3820). */
export const OnlyOnTmdb: Story = {
  args: {
    page: {
      ...NAME_PAGE,
      id: 'tmdb-person-502',
      name: 'Dana Whitfield',
      roles: [
        ...NAME_PAGE.roles,
        { role: 'editor', films: NAME_PAGE.roles[0]!.films.slice(0, 1) },
        { role: 'crew', films: NAME_PAGE.roles[0]!.films.slice(1) },
      ],
      viewer: { person: 'bruno', links: [], statements: [] },
    },
  },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('heading', { name: 'Dana Whitfield' }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: /^O que assistir com/ }),
    ).toHaveAttribute('href', '/sessoes/nova?com=tmdb-person-502')
    await userEvent.click(canvas.getByRole('link', { name: 'Montagem' }))
    await expect(await canvas.findByText('1 título')).toBeVisible()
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

const PARAGRAPHS = [
  'Diretora e roteirista cearense, conhecida pelos filmes que se passam no litoral do Nordeste.',
  'Começou no teatro, em Fortaleza, e filmou o primeiro longa com a equipe da companhia.',
  'Dá aulas de roteiro desde 2015.',
]

const readBiography = fn(async (): Promise<NameBiography | null> => ({
  paragraphs: PARAGRAPHS,
  language: 'pt',
}))

const withBiography = (
  biography: NonNullable<typeof NAME_PAGE.person>['biography'],
) => ({ ...NAME_PAGE, person: { ...NAME_PAGE.person!, biography } })

/** The page has the first paragraph; the tap reads the others and opens them there (#3837). */
export const LongBiography: Story = {
  args: {
    page: withBiography({ text: PARAGRAPHS[0]!, language: 'pt', more: true }),
    loadBiography: readBiography,
  },
  beforeEach: () => void readBiography.mockClear(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const more = canvas.getByRole('button', { name: 'Ler mais' })
    await expect(more).toHaveAttribute('aria-expanded', 'false')
    await expect(readBiography).not.toHaveBeenCalled()

    await userEvent.click(more)
    await expect(await canvas.findByText(PARAGRAPHS[2]!)).toBeVisible()
    await expect(canvas.getByText(PARAGRAPHS[1]!)).toBeVisible()

    await userEvent.click(canvas.getByRole('button', { name: 'Ler menos' }))
    await expect(canvas.queryByText(PARAGRAPHS[1]!)).toBeNull()
    await userEvent.click(canvas.getByRole('button', { name: 'Ler mais' }))
    await expect(canvas.getByText(PARAGRAPHS[1]!)).toBeVisible()
    await expect(readBiography).toHaveBeenCalledTimes(1)
  },
}

/** The English one is marked as such, open and closed. */
export const EnglishBiography: Story = {
  args: {
    page: withBiography({
      text: 'She began on the stage.',
      language: 'en',
      more: true,
    }),
    loadBiography: async () => ({
      paragraphs: ['She began on the stage.', 'She later moved to film.'],
      language: 'en',
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const languageOf = (text: string) =>
      canvas.getByText(text).closest('[lang]')?.getAttribute('lang')
    await expect(languageOf('She began on the stage.')).toBe('en')
    await userEvent.click(canvas.getByRole('button', { name: 'Ler mais' }))
    await canvas.findByText('She later moved to film.')
    await expect(languageOf('She later moved to film.')).toBe('en')
  },
}

/** One paragraph, all of it on the page: more than five lines are cut, and open with nothing to read. */
export const CutBiography: Story = {
  args: {
    page: withBiography({
      text: 'Filmou no litoral do Ceará. '.repeat(14).trim(),
      language: 'pt',
      more: false,
    }),
    loadBiography: readBiography,
  },
  beforeEach: () => void readBiography.mockClear(),
  render: (args) => (
    <div className="max-w-[390px]">
      <Screen {...args} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Ler mais' }),
    )
    const text = canvas.getByText(/^Filmou no litoral/).parentElement!
    await expect(text.scrollHeight).toBe(text.clientHeight)
    await canvas.findByRole('button', { name: 'Ler menos' })
    await expect(readBiography).not.toHaveBeenCalled()
  },
}

/** It fits: no button. */
export const ShortBiography: Story = {
  args: {
    page: withBiography({
      text: 'Diretora cearense.',
      language: 'pt',
      more: false,
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Diretora cearense.')).toBeVisible()
    await expect(canvas.queryByRole('button', { name: 'Ler mais' })).toBeNull()
  },
}

export const NoBiography: Story = {
  args: { page: withBiography(null) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(/^Nasceu em/)).toBeVisible()
    await expect(canvas.queryByRole('button', { name: 'Ler mais' })).toBeNull()
  },
}

const failed = fn<(failure: unknown) => void>()

/** The read failed: it leaves why, the first lines stay, and the next tap asks again. */
export const BiographyFailed: Story = {
  args: LongBiography.args,
  beforeEach: () => {
    readBiography.mockClear()
    readBiography.mockResolvedValueOnce(null)
    failed.mockClear()
    return receiveFailures({ leaves: async () => true, send: failed })
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Ler mais' }))
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'A biografia não carregou.',
    )
    await expect(failed).toHaveBeenCalledTimes(1)
    await expect(failed.mock.lastCall?.[0]).toMatchObject({ operation: 'page' })
    await expect(canvas.getByText(PARAGRAPHS[0]!)).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: 'Ler mais' }))
    await expect(await canvas.findByText(PARAGRAPHS[1]!)).toBeVisible()
    await expect(canvas.queryByRole('alert')).toBeNull()
  },
}
