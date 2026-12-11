// The Lançamentos page (#641): Nos cinemas and Chegando by date, then by
// Nota prevista; with a filter about her on (#1543); empty; and without
// TMDB.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { Releases } from './releases'
import {
  RELEASES_BOTH,
  RELEASES_EMPTY,
  RELEASES_LISTED,
  RELEASES_NO_KEY,
} from './releases.fixture'

const meta = {
  component: Releases,
  // Each link and button a finger can hit (#922).
  parameters: { tapTargets: true },
  args: { page: RELEASES_BOTH, search: {}, onSearch: fn() },
} satisfies Meta<typeof Releases>

export default meta

type Story = StoryObj<typeof meta>

export const BothSections: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('region', { name: 'Nos cinemas' }),
    ).toBeVisible()
    await expect(canvas.getByRole('region', { name: 'Chegando' })).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: /Pequenos Milagres/ }),
    ).toHaveAttribute('href', '/filme/tt9000601')
    const section = (name: string) =>
      within(canvas.getByRole('region', { name }))
    const titles = (name: string) =>
      section(name)
        .getAllByRole('listitem')
        .map((li) => li.textContent)
    // Each section in the order of the dates: 12 nov before 19 nov.
    const now = titles('Nos cinemas')
    await expect(now).toHaveLength(2)
    await expect(now[0]).toContain('Pequenos Milagres')
    await expect(now[1]).toContain('Ventania')
    const coming = titles('Chegando')
    await expect(coming[0]).toContain('Deserto Branco')
    await expect(coming[1]).toContain('Maré Alta')
    // One grid a section, each poster with its date: no weeks.
    await expect(section('Chegando').getAllByRole('list')).toHaveLength(1)
    await expect(section('Chegando').getByText('10 dez')).toBeVisible()
    // A Catálogo film leads to its page, with the Nota prevista; one
    // outside it credits TMDB, with no page.
    await expect(
      canvas.getByRole('link', { name: /Pequenos Milagres/ }),
    ).toHaveTextContent('previsto 8,3 para você')
    await expect(
      canvas
        .getAllByRole('link')
        .map((a) => a.getAttribute('href'))
        .filter((href) => href?.startsWith('/filme/')),
    ).toEqual(['/filme/tt9000601', '/filme/tt9000701'])
    await expect(
      canvas.getByRole('link', { name: 'Ventania no TMDB' }),
    ).toHaveAttribute('href', 'https://www.themoviedb.org/movie/64002')
  },
}

export const ByPredicted: Story = {
  args: {
    search: { ordem: 'nota' },
    page: {
      ...RELEASES_BOTH,
      items: RELEASES_BOTH.items.toSorted(
        (a, b) => (b.predicted ?? -1) - (a.predicted ?? -1),
      ),
    },
  },
  // The page keeps the order it was given, and its Ordenar button says
  // which it is; the menu goes back to Data.
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const [first] = within(
      canvas.getByRole('region', { name: 'Chegando' }),
    ).getAllByRole('listitem')
    await expect(first).toHaveTextContent('Deserto Branco')
    await userEvent.click(canvas.getByText('Ordenar: Nota prevista'))
    const menu = canvas.getByRole('list', { name: 'Ordenar' })
    await expect(
      within(menu).getByRole('link', { name: 'Nota prevista' }),
    ).toHaveAttribute('aria-current', 'true')
    const data = within(menu).getByRole('link', { name: 'Data' })
    await expect(data).toHaveAttribute('href', '/lancamentos')
    await userEvent.click(data)
    await expect(args.onSearch).toHaveBeenCalledWith({})
  },
}

/** Na minha lista on (#1543): the chip on the velvet's tint, and a line
 * says how many films outside the Catálogo it left out. */
export const Listed: Story = {
  args: { page: RELEASES_LISTED, search: { lista: 'sim', visto: 'nao' } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('status')).toHaveTextContent(
      '2 filmes fora do Catálogo ficaram de fora',
    )
    await expect(
      canvas.getByRole('link', { name: 'Na minha lista' }),
    ).toHaveAttribute('aria-current', 'true')
    const seen = within(canvas.getByRole('group', { name: 'Já vi' }))
    await expect(seen.getByRole('link', { name: 'Não vi' })).toHaveAttribute(
      'aria-current',
      'true',
    )
    await userEvent.click(seen.getByRole('link', { name: 'Tanto faz' }))
    await expect(args.onSearch).toHaveBeenCalledWith({ lista: 'sim' })
  },
}

/** A filter that leaves nothing: the way back without it. */
export const FilteredEmpty: Story = {
  args: {
    page: { ...RELEASES_EMPTY, genres: ['Drama'] },
    search: { genero: 'Drama', onde: 'cinema' },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText('Nenhum lançamento com esses filtros'),
    ).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: 'Tirar os filtros' }),
    ).toHaveAttribute('href', '/lancamentos')
  },
}

export const Empty: Story = {
  args: { page: RELEASES_EMPTY },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Nada nos cinemas agora.'),
    ).toBeVisible()
    await expect(
      within(canvasElement).getByText('Nada estreando nos próximos meses.'),
    ).toBeVisible()
  },
}

export const WithoutKey: Story = {
  args: { page: RELEASES_NO_KEY },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      'Os lançamentos vêm do TMDB',
    )
    await expect(
      within(canvasElement).queryByRole('region', { name: 'Nos cinemas' }),
    ).toBeNull()
  },
}

/** The page could not be read. */
export const Unreadable: Story = {
  args: { page: null },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      'Não deu para carregar os lançamentos agora',
    )
  },
}
