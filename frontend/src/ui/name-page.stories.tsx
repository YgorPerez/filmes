// The name page (#474): a director who also acted, with the Dono's marks,
// Ajuste and Declarado; the page with no viewer; the 404; and the engine
// that failed. "Nova Sessão com" the name (#930).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { NameScreen, UnknownName } from './name-page'
import { NAME_PAGE } from './name-page.copy'
import { NAME_PAGE_SAMPLE } from './name-page.fixture'

const meta = {
  component: NameScreen,
  args: { page: NAME_PAGE_SAMPLE },
} satisfies Meta<typeof NameScreen>

export default meta

type Story = StoryObj<typeof meta>

/** Lists each role’s films newest first, each linked to its page. */
const filmsByRole = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const titlesIn = (role: string) =>
    within(screen.getByRole('region', { name: role }))
      .getAllByRole('link')
      .map((link) => link.textContent)
  await expect(
    screen.getByRole('heading', { level: 1, name: 'Helena Prado' }),
  ).toBeTruthy()
  await expect(titlesIn('Direção')).toEqual([
    'Sal e Ferrugem',
    'As Horas Lentas',
    'Cidade de Vidro',
    'O Farol de Areia',
  ])
  await expect(
    screen.getByRole('link', { name: 'Voo Noturno' }),
  ).toHaveProperty('href', expect.stringMatching(/\/filme\/tt9001902$/))
  await expect(screen.getByText('The Slow Hours')).toBeTruthy()
  // #930: the IMDb as the film page and the Cartaz say it.
  await expect(
    screen.getByText('2021 · IMDb · 8 mil votos · 2º no elenco'),
  ).toBeTruthy()
}

/** Sorts by votes with the switch, and back. */
const sortsByVotes = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  const titlesIn = (role: string) =>
    within(screen.getByRole('region', { name: role }))
      .getAllByRole('link')
      .map((link) => link.textContent)
  await userEvent.click(screen.getByRole('radio', { name: NAME_PAGE.byVotes }))
  await expect(titlesIn('Direção')).toEqual([
    'Cidade de Vidro',
    'O Farol de Areia',
    'As Horas Lentas',
    'Sal e Ferrugem',
  ])
  await userEvent.click(screen.getByRole('radio', { name: NAME_PAGE.newest }))
  await expect(titlesIn('Direção')[0]).toBe('Sal e Ferrugem')
}

/** Marks the Dono’s Nota and Já visto, and shows her Ajuste and Declarado. */
const marksAndWhatSheSet = async (canvasElement: HTMLElement) => {
  const screen = within(canvasElement)
  await expect(screen.getByText(/sua nota: 10 de 10$/)).toBeTruthy()
  await expect(screen.getByText(/· você já viu$/)).toBeTruthy()
  const you = within(screen.getByRole('list', { name: NAME_PAGE.you }))
  await expect(
    you.getAllByRole('listitem').map((li) => li.textContent),
  ).toEqual([
    'Seu Ajuste de direção: mais',
    'Você disse: “adoro os filmes dela”',
  ])
}

export const WithViewer: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await filmsByRole(canvasElement)
    await marksAndWhatSheSet(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Helena Prado' }),
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'O Farol de Areia' }),
    ).toHaveAttribute('href', '/filme/tt9000101')
    await expect(page.getByText(/sua nota: 10 de 10/)).toBeVisible()
    await expect(page.getByText('Seu Ajuste de direção: mais')).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Nova Sessão com Helena Prado' }),
    ).toHaveAttribute('href', '/sessoes/nova?com=Q9000001')
  },
}

export const ByVotes: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getByRole('radio', { name: 'Mais votados' }))
    const directing = page.getByRole('region', { name: 'Direção' })
    await expect(within(directing).getAllByRole('link')[0]).toHaveTextContent(
      'Cidade de Vidro',
    )
    await userEvent.click(page.getByRole('radio', { name: NAME_PAGE.newest }))
    await sortsByVotes(canvasElement)
  },
}

const noViewerPart: Story['play'] = async ({ canvasElement }) => {
  await expect(
    within(canvasElement).queryByRole('list', { name: NAME_PAGE.you }),
  ).toBeNull()
}

export const WithoutViewer: Story = {
  args: { page: { ...NAME_PAGE_SAMPLE, viewer: null } },
  play: noViewerPart,
}

/** A viewer who set nothing about the name has no part of her own. */
export const NothingSet: Story = {
  args: {
    page: {
      ...NAME_PAGE_SAMPLE,
      viewer: { person: 'bruno', adjustments: [], statements: [] },
    },
  },
  play: noViewerPart,
}

export const Unavailable: Story = {
  args: { page: null },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      NAME_PAGE.unavailable,
    )
  },
}

/** The 404 in Portuguese, with a way home. */
export const Unknown: Story = {
  render: () => <UnknownName />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: NAME_PAGE.unknown.title }),
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: NAME_PAGE.unknown.home }),
    ).toBeVisible()
  },
}
