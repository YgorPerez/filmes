import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { FilmActions } from './film-actions'
import { FILM_PAGE, SHOW_PAGE } from './screens/title-samples.fixture'

// What she does with the title on its first screen (#2948): Minha lista, Já
// vi and her stars, on the page and in the sheet a poster opens.

const viewer = FILM_PAGE.viewer!

const meta = {
  title: 'Title page/Actions',
  component: FilmActions,
  decorators: [dark],
  // Half a star is 28px wide, two side by side the target.
  parameters: { axe: true },
  args: {
    page: FILM_PAGE,
    address: 'https://finder.temestudo.cloud/filme/tt9000101',
  },
} satisfies Meta<typeof FilmActions>
export default meta
type Story = StoryObj<typeof meta>

export const Page: Story = {
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('button', { name: 'Minha lista', pressed: true }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: 'Já vi', pressed: false }),
    ).toBeVisible()
    await expect(canvas.getByRole('group', { name: 'Sua nota' })).toBeVisible()
    // Two rare actions are no menu: they are written out (D37).
    for (const name of ['Compartilhar', 'Nunca mais'])
      await expect(canvas.getByRole('button', { name })).toBeVisible()
  },
}

export const PageOfAShow: Story = { args: { page: SHOW_PAGE } }

/** One rare action is no menu: it is written out (D37). */
export const PageOfAVisitor: Story = {
  args: { page: { ...FILM_PAGE, viewer: null } },
  play: async ({ canvas }) => {
    for (const name of ['Minha lista', 'Já vi'])
      await expect(canvas.getByRole('link', { name })).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: 'Compartilhar' }),
    ).toBeVisible()
  },
}

export const Sheet: Story = { args: { address: undefined } }

/** A sheet has no ⋯ for a série's Pausado and Larguei: they are written out (#4190). */
export const PausedShowInASheet: Story = {
  args: {
    address: undefined,
    page: {
      ...SHOW_PAGE,
      viewer: {
        ...viewer,
        showState: { state: 'paused', date: '2026-11-12' },
      },
    },
  },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('button', { name: 'Pausado', pressed: true }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: 'Larguei', pressed: false }),
    ).toBeVisible()
  },
}

/** An import says she saw it: the mark stays, and a line says why. */
export const SeenElsewhere: Story = {
  args: {
    page: {
      ...FILM_PAGE,
      viewer: {
        ...viewer,
        seen: { date: '2026-11-10', source: 'Letterboxd do Bruno' },
        seenElsewhere: ['Letterboxd do Bruno'],
        rating: {
          id: 'n1',
          value: 9,
          text: '9',
          date: '2026-11-10',
          source: 'Letterboxd do Bruno',
          watch: null,
        },
      },
    },
  },
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('button', { name: 'Já vi', pressed: true }),
    ).toHaveAttribute('aria-disabled', 'true')
    await expect(canvas.getByText(/isso não sai por aqui/)).toBeVisible()
  },
}
