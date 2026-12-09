// What the film's page has since anyone opens it (#1175): the shortcuts
// to its sections with Compartilhar, and, for a visitor, the way in where
// her own part would be.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { dark, light } from './ds/theme-decorators'
import { FilmShortcuts, FilmSignIn } from './film-view-open'

const meta = {
  component: FilmShortcuts,
  parameters: { tapTargets: true },
  args: {
    sections: ['watch', 'synopsis', 'details', 'why'],
    url: 'https://cinema.example/filme/tt9016502',
    title: 'Cais 2',
  },
  decorators: [dark],
} satisfies Meta<typeof FilmShortcuts>

export default meta

type Story = StoryObj<typeof meta>

export const Shortcuts: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const nav = page.getByRole('navigation', { name: 'Nesta página' })
    await expect(
      within(nav).getByRole('link', { name: 'Onde assistir' }),
    ).toHaveAttribute('href', '#onde-assistir')
    await expect(
      await page.findByRole('button', { name: 'Compartilhar' }),
    ).toBeVisible()
  },
}

/** A page with no synopsis and nobody logged in: only what it has. */
export const FewSections: Story = {
  args: { sections: ['watch', 'details'] },
  decorators: [light],
}

export const SignIn: Story = {
  render: () => <FilmSignIn back="/filme/tt9016502" kind="film" />,
  play: async ({ canvasElement }) => {
    const part = within(canvasElement)
    await expect(part.getByRole('link', { name: 'Entrar' })).toHaveAttribute(
      'href',
      '/entrar?voltar=%2Ffilme%2Ftt9016502',
    )
    await expect(part.getByRole('link', { name: /Dar nota/ })).toBeVisible()
  },
}

export const SignInShow: Story = {
  render: () => <FilmSignIn back="/serie/tt9050701" kind="show" />,
  decorators: [light],
}
