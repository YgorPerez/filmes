import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { DefaultLinkCard } from './default-link-card'
import { CardLine, CardPoster, LinkCard } from './link-card'
import { CONDENSED, fitText } from './card-text'
import { dark, light } from './theme-decorators'
import { SITE } from '../link-preview'

// The link previews (#1994, map #1993): the default card as the server draws it, and the pieces a page's card is
// made of, with a long title and a poster that did not come.

const meta = {
  title: 'Design system/Link card',
  component: DefaultLinkCard,
  parameters: { axe: true },
  args: { name: SITE.name, tagline: SITE.tagline },
  decorators: [dark],
} satisfies Meta<typeof DefaultLinkCard>

export default meta

type Story = StoryObj<typeof meta>

/** The card of every page without its own: the tagline and the brand. */
export const Default: Story = {
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img', {
      name: `Finder: ${SITE.tagline}`,
    })
    await expect(card).toHaveAttribute('viewBox', '0 0 1200 630')
    // Every line of the tagline stays inside the card, left of the F.
    for (const line of card.querySelectorAll('tspan'))
      await expect(line.getBBox().x + line.getBBox().width).toBeLessThan(780)
  },
}

/** The same card on a light page: it stays the dark room. */
export const OnALightPage: Story = { decorators: [light] }

const LONG =
  'Um Título Brasileiro Muito, Muito Longo Para Caber Numa Linha Só do Cartão'

/** A page's card from the pieces: a poster that did not come shows its
 * spine with the initial, and a long title is cut before the edge. */
export const Pieces: Story = {
  render: () => (
    <LinkCard label={`${LONG}: 2016 · Direção de Denis Villeneuve`}>
      <CardPoster
        title={LONG}
        poster={null}
        x={64}
        y={64}
        width={300}
        height={450}
      />
      <CardLine x={420} y={200} role="display" size={72}>
        {fitText(LONG, 716, 72, CONDENSED)}
      </CardLine>
      <CardLine x={420} y={260} role="body" size={32} fill="var(--color-fg-2)">
        2016 · Direção de Denis Villeneuve
      </CardLine>
    </LinkCard>
  ),
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img')
    const title = [...card.querySelectorAll('text')].find((text) =>
      text.textContent?.startsWith('Um Título'),
    )
    await expect(title?.textContent).toMatch(/…$/)
    await expect(title!.getBBox().x + title!.getBBox().width).toBeLessThan(1200)
  },
}
