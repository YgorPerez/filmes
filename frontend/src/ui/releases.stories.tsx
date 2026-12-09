// The Lançamentos page (#641): Nos cinemas and Chegando by date, then by
// Nota prevista; empty; and without TMDB.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Releases } from './releases'
import {
  RELEASES_BOTH,
  RELEASES_EMPTY,
  RELEASES_NO_KEY,
} from './releases.fixture'

const meta = {
  component: Releases,
  // Each link and button a finger can hit (#922).
  parameters: { tapTargets: true },
  args: { page: RELEASES_BOTH, order: 'data' },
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
    ).toHaveTextContent('8,3 previsto para você')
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
    order: 'nota',
    page: {
      ...RELEASES_BOTH,
      items: RELEASES_BOTH.items.toSorted(
        (a, b) => (b.predicted ?? -1) - (a.predicted ?? -1),
      ),
    },
  },
  // The page keeps the order it was given, and says which it is.
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const [first] = within(
      canvas.getByRole('region', { name: 'Chegando' }),
    ).getAllByRole('listitem')
    await expect(first).toHaveTextContent('Deserto Branco')
    await expect(
      canvas.getByRole('link', { name: 'Nota prevista' }),
    ).toHaveAttribute('aria-current', 'page')
    await expect(canvas.getByRole('link', { name: 'Data' })).toHaveAttribute(
      'href',
      '/lancamentos',
    )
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
