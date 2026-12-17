import type { ReactNode } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import farol from '../fixture-posters/tt9000101.svg?url'
import { HistoryLinkCard } from './history-link-card'
import { ThemeFrame } from './theme-frame'

// The link preview of a watch of her Histórico, the old Diário entry (#2000, map #1993): with a Nota, without one, a
// Reprise, and a title too long for two lines with a poster that did not come.

/** The story in a frame of `theme` (the shared decorators' module has
 * enough importers already). */
const frame = (theme: 'dark' | 'light') =>
  function Framed(Story: () => ReactNode) {
    return (
      <ThemeFrame theme={theme}>
        <Story />
      </ThemeFrame>
    )
  }

const meta = {
  title: 'Design system/Link card/Histórico',
  component: HistoryLinkCard,
  parameters: { axe: true },
  args: {
    who: 'Ana viu',
    title: 'O Farol de Areia',
    year: 2012,
    rating: '8 de 10',
    poster: farol,
    label:
      'Ana viu O Farol de Areia: Nota 8 de 10 · O Farol de Areia (2012) no Histórico de Ana',
  },
  decorators: [frame('dark')],
} satisfies Meta<typeof HistoryLinkCard>

export default meta

type Story = StoryObj<typeof meta>

const textsOf = (canvasElement: HTMLElement) =>
  [...within(canvasElement).getByRole('img').querySelectorAll('text')].map(
    (t) => t.textContent,
  )

/** The poster, who saw it, the film and her Nota. */
export const WithNota: Story = {
  play: async ({ canvasElement, args }) => {
    const card = within(canvasElement).getByRole('img', { name: args.label })
    await expect(card).toHaveAttribute('viewBox', '0 0 1200 630')
    await expect(card.querySelector('image')).toHaveAttribute('href', farol)
    const texts = textsOf(canvasElement)
    await expect(texts).toContain('Ana viu')
    await expect(texts).toContain('NOTA')
    await expect(texts).toContain('8 de 10')
  },
}

/** No Nota: only "Ana viu" and the film, never an empty rating. */
export const WithoutNota: Story = {
  args: {
    rating: null,
    label:
      'Ana viu O Farol de Areia: O Farol de Areia (2012) no Histórico de Ana',
  },
  play: async ({ canvasElement }) => {
    const texts = textsOf(canvasElement)
    await expect(texts).toContain('Ana viu')
    await expect(texts).not.toContain('NOTA')
  },
}

/** A Reprise: "reviu". */
export const Rewatch: Story = {
  args: { who: 'Ana reviu', rating: '10 de 10' },
  play: async ({ canvasElement }) => {
    await expect(textsOf(canvasElement)).toContain('Ana reviu')
  },
}

/** A long title breaks in two lines and is cut; the poster that did not
 * come is the spine with the initial. */
export const LongTitleWithoutPoster: Story = {
  args: {
    title:
      'O Extraordinário Caso do Farol de Areia que Ninguém Conseguia Enxergar à Noite',
    year: null,
    poster: null,
  },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img')
    await expect(card.querySelector('image')).toBeNull()
    const spans = [...card.querySelectorAll('tspan')]
    await expect(spans).toHaveLength(2)
    await expect(spans[1]?.textContent).toMatch(/…$/)
    await expect(textsOf(canvasElement)).toContain('O')
  },
}

/** The same card on a light page: it stays the dark room. */
export const OnALightPage: Story = { decorators: [frame('light')] }
