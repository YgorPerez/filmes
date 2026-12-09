// "Ver um exemplo" (#1178): the made-up night's Cartaz `/entrar` links to,
// read-only, for a visitor and for a Dono who opened it logged in.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { BillboardExample } from './billboard-example'
import { EXAMPLE } from './billboard-example.copy'

const meta = {
  component: BillboardExample,
  parameters: { layout: 'fullscreen', axe: true, tapTargets: true },
} satisfies Meta<typeof BillboardExample>

export default meta

type Story = StoryObj<typeof meta>

export const Visitor: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: EXAMPLE.title }),
    ).toBeVisible()
    const films = within(
      page.getByRole('region', { name: EXAMPLE.filmsLabel }),
    ).getAllByRole('heading', { level: 3 })
    await expect(films.map((film) => film.textContent)).toEqual([
      '1Sal & Ferrugem',
      '2Jardim Suspenso',
      '3Cais 2',
    ])
    // Nothing to mark or send: the way on is the sign-in.
    await expect(page.queryByRole('button')).toBeNull()
    await expect(
      page.getByRole('link', { name: EXAMPLE.cta.signIn }),
    ).toHaveAttribute('href', '/auth/google')
  },
}

export const SignedIn: Story = {
  args: { signedIn: true },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const home = page.getAllByRole('link', { name: EXAMPLE.cta.home })
    await expect(home.map((link) => link.getAttribute('href'))).toEqual([
      '/',
      '/',
    ])
  },
}
