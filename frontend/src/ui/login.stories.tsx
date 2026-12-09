// `/entrar`: the sign-in card, and each refusal the server sends back.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Login } from './login'
import { LOGIN } from './login.copy'

const meta = {
  component: Login,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof Login>

export default meta

type Story = StoryObj<typeof meta>

export const SignIn: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const button = canvas.getByRole('link', { name: LOGIN.google })
    await expect(button).toHaveAttribute('href', '/auth/google')
    // What filmes is comes first, above the button (#921).
    const intro = canvas.getByText(LOGIN.intro.lead)
    await expect(intro).toBeVisible()
    await expect(
      canvas.getByRole('img', { name: LOGIN.intro.picture }),
    ).toBeVisible()
    await expect(
      intro.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    // A whole Cartaz to read before signing in (#1178).
    await expect(
      canvas.getByRole('link', { name: LOGIN.intro.example }),
    ).toHaveAttribute('href', '/exemplo')
    // A guest who came for a Sessão has a way in without an account
    // (#1037).
    await expect(
      canvas.getByRole('link', { name: LOGIN.joinCode }),
    ).toHaveAttribute('href', '/participar')
  },
}

export const AlreadySomeonesPessoa: Story = {
  args: { refusal: 'reivindicar' },
}

export const Expired: Story = { args: { refusal: 'expirou' } }

export const GoogleRefused: Story = { args: { refusal: 'google' } }

/** Past the sign-ups of her IP this hour (#527). */
export const TooManySignUps: Story = {
  args: { refusal: 'muitas-contas' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(LOGIN.refusals['muitas-contas']),
    ).toBeVisible()
  },
}

export const Unavailable: Story = {
  args: { refusal: 'indisponivel' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('link', { name: LOGIN.google }),
    ).toBeNull()
    await expect(
      within(canvasElement).getByRole('link', { name: LOGIN.retry }),
    ).toHaveAttribute('href', '/auth/google')
  },
}

/** After "Excluir minha conta" (#606). */
export const AccountDeleted: Story = {
  args: { deleted: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      LOGIN.deleted,
    )
  },
}
