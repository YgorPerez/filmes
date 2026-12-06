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
    await expect(page.getByText(CLAIM_KEEPER.none)).toBeVisible()
    await expect(
      page.getByRole('button', { name: CLAIM_KEEPER.create }),
    ).toBeVisible()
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
    await expect(
      page.getByRole('button', { name: CLAIM_KEEPER.revoke }),
    ).toBeVisible()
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
}

export const Unavailable: Story = { args: { page: null } }

export const Landing: Story = {
  render: () => (
    <ClaimLanding
      chave={KEY}
      link={{ status: 'valid', person: 'teo', name: 'Teo' }}
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: CLAIM_LANDING.google }),
    ).toHaveAttribute('href', `/auth/google?reivindicar=${KEY}`)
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

export const LandingBroken: Story = {
  render: () => <ClaimLanding chave={null} link={null} />,
}

export const RowOnHerPage: Story = {
  render: () => <ClaimLinkRow slug="teo" name="Teo" />,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: 'Entregar Teo' }),
    ).toHaveAttribute('href', '/pessoas/teo/entregar')
  },
}
