import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import { SegmentedLinks } from './segmented-links'
import { dark, light } from './theme-decorators'

const meta = {
  title: 'Design system/Segmented links',
  component: SegmentedLinks,
  args: {
    label: 'Filmes ou séries',
    options: [
      { href: '#filmes', label: 'Filmes', current: true },
      { href: '#series', label: 'Séries', current: false },
    ],
  },
  parameters: { axe: true, tapTargets: true },
  decorators: [light],
} satisfies Meta<typeof SegmentedLinks>

export default meta

type Story = StoryObj<typeof meta>

/** Each view is a link; the current one says so in words. */
export const FilmsOrShows: Story = {
  play: async ({ canvasElement }) => {
    const nav = within(canvasElement).getByRole('navigation', {
      name: 'Filmes ou séries',
    })
    await expect(
      within(nav).getByRole('link', { name: 'Filmes' }),
    ).toHaveAttribute('aria-current', 'page')
    await expect(
      within(nav).getByRole('link', { name: 'Séries' }),
    ).not.toHaveAttribute('aria-current')
  },
}

export const Dark: Story = { decorators: [dark] }

export const ThreeViews: Story = {
  args: {
    label: 'Ordem',
    options: [
      { href: '#data', label: 'Data', current: false },
      { href: '#nota', label: 'Nota prevista', current: true },
      { href: '#votos', label: 'Mais votados', current: false },
    ],
  },
}

/** More views than a phone's width holds (#1044): one line, the track
 * scrolls sideways. */
export const Scrolling: Story = {
  args: {
    label: 'Partes de Meu gosto',
    scroll: true,
    options: [
      { href: '#gosto', label: 'Gosto', current: true },
      { href: '#disse', label: 'O que você disse', current: false },
      { href: '#dados', label: 'Dados e apps', current: false },
      { href: '#avisos', label: 'Avisos', current: false },
      { href: '#conta', label: 'Conta', current: false },
    ],
  },
}

/** Narrower than its views (#1098): the edge that hides more fades, so
 * "Con…" does not read as the row's end; scrolled to the end, the other
 * edge fades instead. */
export const ScrollingFades: Story = {
  args: Scrolling.args,
  decorators: [
    (Story) => (
      <div style={{ width: 240 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const nav = within(canvasElement).getByRole('navigation', {
      name: 'Partes de Meu gosto',
    })
    await waitFor(() => expect(nav).toHaveAttribute('data-more', 'end'))
    await expect(nav.style.maskImage).toContain('to left')
    nav.scrollLeft = nav.scrollWidth
    await waitFor(() => expect(nav).toHaveAttribute('data-more', 'start'))
  },
}

/** The current view is far along (#1098): the track opens scrolled to it,
 * fading the edge it left behind. */
export const ScrollingToCurrent: Story = {
  args: {
    ...Scrolling.args,
    options: Scrolling.args!.options!.map((option) => ({
      ...option,
      current: option.label === 'Avisos',
    })),
  },
  decorators: ScrollingFades.decorators,
  play: async ({ canvasElement }) => {
    const nav = within(canvasElement).getByRole('navigation', {
      name: 'Partes de Meu gosto',
    })
    await waitFor(() => expect(nav).toHaveAttribute('data-more', 'both'))
    await expect(nav.scrollLeft).toBeGreaterThan(0)
    await expect(nav.style.maskImage).toContain('to right')
    const current = within(nav).getByRole('link', { name: 'Avisos' })
    await expect(current.getBoundingClientRect().right).toBeLessThanOrEqual(
      nav.getBoundingClientRect().right + 1,
    )
  },
}

/** Every view fits: no fade. */
export const ScrollingFits: Story = {
  args: {
    label: 'Ordem',
    scroll: true,
    options: [
      { href: '#data', label: 'Data', current: false },
      { href: '#nota', label: 'Nota', current: true },
    ],
  },
  play: async ({ canvasElement }) => {
    const nav = within(canvasElement).getByRole('navigation', { name: 'Ordem' })
    await expect(nav).not.toHaveAttribute('data-more')
    await expect(nav.style.maskImage).toBe('')
  },
}
