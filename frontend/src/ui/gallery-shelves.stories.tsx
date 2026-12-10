// The Galeria's editorial shelves (#658): the row of links above the grid,
// plain and with one of them on.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { GalleryShelves } from './gallery-shelves'

const meta = {
  component: GalleryShelves,
  args: { search: {}, topRated: 250 },
} satisfies Meta<typeof GalleryShelves>

export default meta

type Story = StoryObj<typeof meta>

/** Each shelf is a link to the filtered Galeria. */
export const Plain: Story = {
  play: async ({ canvasElement }) => {
    const nav = within(canvasElement).getByRole('navigation', {
      name: 'Destaques',
    })
    await expect(
      within(nav)
        .getAllByRole('link')
        .map((a) => [a.textContent, a.getAttribute('href')]),
    ).toEqual([
      ['Palma de Ouro', '/explorar?premio=Q179808'],
      ['Criterion', '/explorar?curadoria=Q1204187'],
      ['Oscar de melhor filme', '/explorar?premio=Q102427'],
      ['Os 250 de maior nota', '/explorar?maior_nota=sim&ordem=nota'],
    ])
  },
}

/** With the script, a shelf goes to its Galeria without loading the page,
 * leaving the filters it had. */
export const WithTheScript: Story = {
  args: { search: { genero: 'Drama' }, go: fn() },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(
      within(canvasElement).getByRole('link', { name: 'Criterion' }),
    )
    await expect(args.go).toHaveBeenCalledWith({ curadoria: 'Q1204187' })
  },
}

/** The address is on the Palma de Ouro: its link is the current one. */
export const OnAShelf: Story = {
  args: { search: { premio: 'Q179808' } },
  play: async ({ canvasElement }) => {
    const nav = within(canvasElement).getByRole('navigation', {
      name: 'Destaques',
    })
    await expect(
      within(nav).getByRole('link', { name: 'Palma de Ouro' }),
    ).toHaveAttribute('aria-current', 'page')
    await expect(
      within(nav).getByRole('link', { name: 'Criterion' }),
    ).not.toHaveAttribute('aria-current')
  },
}
