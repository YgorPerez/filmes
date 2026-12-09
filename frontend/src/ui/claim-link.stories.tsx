// The Link de reivindicação (#521): the keeper's page, before and after a
// link, and the page the link opens, valid or not.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ClaimKeeper, ClaimLanding, ClaimLinkRow } from './claim-link'
import { CLAIM_KEEPER, CLAIM_LANDING } from './claim-link.copy'

const KEY = `${'a'.repeat(43)}.${'b'.repeat(43)}`

const meta = {
  component: ClaimKeeper,
  parameters: { layout: 'fullscreen' },
  args: {
    slug: 'teo',
    page: {
      name: 'Teo',
      state: { claimable: true, live: null },
      address: null,
    },
  },
} satisfies Meta<typeof ClaimKeeper>

export default meta

type Story = StoryObj<typeof meta>

export const NoLinkYet: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Entregar Teo',
    )
    await expect(page.getByText(CLAIM_KEEPER.none)).toBeVisible()
    await expect(page.getByRole('button')).toHaveTextContent('Criar link')
    await expect(page.queryByRole('textbox')).toBeNull()
  },
}

export const LinkJustMade: Story = {
  args: {
    notice: 'criado',
    page: {
      name: 'Teo',
      state: { claimable: true, live: { expiresOn: '2026-11-27' } },
      address: `https://cinema.example/reivindicar?chave=${KEY}`,
    },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('textbox')).toHaveValue(
      `https://cinema.example/reivindicar?chave=${KEY}`,
    )
    await expect(page.getByText(/vence em 27 nov 2026/)).toBeVisible()
    await expect(
      page.getAllByRole('button').map((b) => b.textContent),
    ).toEqual(['Criar outro link', CLAIM_KEEPER.revoke])
  },
}

export const AlreadyHerOwn: Story = {
  args: {
    refusal: 'dono',
    page: {
      name: 'Teo',
      state: { claimable: false, live: null },
      address: null,
    },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.queryByRole('button')).toBeNull()
    await expect(
      page.getAllByText(/já entra com a própria conta/).length,
    ).toBeGreaterThan(0)
  },
}

/** The engine failed, and so did the action: both say so. */
export const Unavailable: Story = {
  args: { page: null, refusal: 'falha' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getAllByRole('alert')).toHaveLength(2)
  },
}

export const Landing: Story = {
  render: () => (
    <ClaimLanding
      chave={KEY}
      link={{ status: 'valid', person: 'teo', name: 'Teo' }}
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('heading')).toHaveTextContent(
      'Você é Teo?',
    )
    await expect(
      within(canvasElement).getByRole('link', { name: CLAIM_LANDING.google }),
    ).toHaveAttribute('href', `/auth/google?reivindicar=${KEY}`)
  },
}

/** The login came back without claiming: the page says why. */
export const LandingEmailTaken: Story = {
  render: () => (
    <ClaimLanding
      chave={KEY}
      link={{ status: 'valid', person: 'teo', name: 'Teo' }}
      refusal="email"
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      /outra conta/,
    )
  },
}

export const LandingRefused: Story = {
  render: () => (
    <ClaimLanding
      chave={KEY}
      link={{ status: 'valid', person: 'teo', name: 'Teo' }}
      refusal="notas"
    />
  ),
}

export const LandingUsed: Story = {
  render: () => <ClaimLanding chave={KEY} link={{ status: 'used' }} />,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(CLAIM_LANDING.closed.used),
    ).toBeVisible()
  },
}

/** Each way a link stops being good says its own, and leads to Entrar. */
export const LandingClosed: Story = {
  render: () => (
    <>
      {(['expired', 'revoked', 'used', 'unknown'] as const).map((status) => (
        <ClaimLanding key={status} chave={KEY} link={{ status }} />
      ))}
    </>
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getAllByRole('heading').map((h) => h.textContent),
    ).toEqual(Array.from({ length: 4 }, () => 'Este link não vale mais'))
    for (const text of [/venceu/, /desligado/, /já foi usado/, /não existe/])
      await expect(page.getByText(text)).toBeVisible()
    await expect(page.getAllByRole('link', { name: 'Entrar' })).toHaveLength(4)
  },
}

export const LandingBroken: Story = {
  render: () => <ClaimLanding chave={null} link={null} />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toBeVisible()
  },
}

export const RowOnHerPage: Story = {
  render: () => <ClaimLinkRow slug="teo" name="Teo" />,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: 'Entregar Teo' }),
    ).toHaveAttribute('href', '/pessoas/teo/entregar')
  },
}
