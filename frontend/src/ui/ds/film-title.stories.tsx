// A film's name on every screen (#471): the Brazilian title, the original
// under it, a long pair that wraps on the phone, and a title alone.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { FilmTitle } from './film-title'

const meta = {
  component: FilmTitle,
  args: {
    as: 'h2',
    title: 'Um Sonho de Liberdade',
    original: 'The Shawshank Redemption',
    titleClassName: 'font-display text-title text-balance',
  },
} satisfies Meta<typeof FilmTitle>

export default meta

type Story = StoryObj<typeof meta>

export const WithOriginal: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { name: 'Um Sonho de Liberdade' }),
    ).toBeVisible()
    const original = canvas.getByText('The Shawshank Redemption')
    await expect(original).toBeVisible()
    // The original is under the heading, not in it, and says no language
    // the engine did not give.
    await expect(original.closest('h2')).toBeNull()
    await expect(original).not.toHaveAttribute('lang')
  },
}

/** The engine gives no original when it is the title itself. */
export const NoOriginal: Story = {
  args: { title: 'Cidade de Deus', original: null },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.textContent).toBe('Cidade de Deus')
  },
}

/** Long titles wrap inside a phone's column, never past it. */
export const LongTitles: Story = {
  args: {
    title:
      'O Senhor dos Anéis: A Sociedade do Anel, Versão Estendida do Diretor',
    original:
      'The Lord of the Rings: The Fellowship of the Ring (Extended Edition)',
  },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: 320 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    await expect(canvasElement.scrollWidth).toBeLessThanOrEqual(
      canvasElement.clientWidth + 1,
    )
  },
}

/** A row of a list: the year after the title, a link to its page. */
export const InAList: Story = {
  args: {
    as: 'span',
    title: 'Solaris',
    original: 'Солярис',
    originalLanguage: 'ru',
    year: 1972,
    href: '/filme/tt0069293',
    titleClassName: 'font-semibold',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('link')).toHaveAttribute(
      'href',
      '/filme/tt0069293',
    )
    await expect(canvas.getByRole('link')).toHaveTextContent('Solaris (1972)')
    await expect(canvas.getByText('Солярис')).toHaveAttribute('lang', 'ru')
  },
}

/** A Portuguese original is the page's language: no `lang`. */
export const PortugueseOriginal: Story = {
  args: {
    title: 'Tropa de Elite',
    original: 'Tropa de Elite 1',
    originalLanguage: 'pt',
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Tropa de Elite 1'),
    ).not.toHaveAttribute('lang')
  },
}
