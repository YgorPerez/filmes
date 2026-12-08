// The home's parts on their own: the counter, the latest Sessão, the guide
// and its steps, and the connector's address with its copy button.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { COVERS, LATEST, MCP_URL, setupOf } from './home.fixture'
import {
  Ask,
  ConnectorBody,
  CopyAddress,
  Guide,
  Latest,
  NoSession,
  StepList,
} from './home-parts'

const meta = { component: Ask } satisfies Meta<typeof Ask>

export default meta

type Story = StoryObj<typeof meta>

export const Counter: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: /Pedir filme/i }),
    ).toBeVisible()
  },
}

export const LatestSession: Story = {
  render: () => (
    <Latest
      session={LATEST}
      person="bruno"
      today="2026-11-23"
      covers={COVERS}
    />
  ),
  play: async ({ canvasElement }) => {
    const card = within(canvasElement)
    await expect(card.getByText('Falta contar como foi')).toBeVisible()
    await expect(
      card.getByRole('link', { name: /Pedir de novo/ }),
    ).toHaveAttribute('href', '/sessoes/nova?repetir=2026-11-21-1')
  },
}

export const LatestSessionTonight: Story = {
  render: () => (
    <Latest
      session={LATEST}
      person="bruno"
      today="2026-11-21"
      covers={COVERS}
    />
  ),
  play: async ({ canvasElement }) => {
    const card = within(canvasElement)
    await expect(card.getByText(/^Hoje · Você e Teo$/)).toBeVisible()
    await expect(
      card.getByRole('link', { name: 'Ver o Cartaz' }),
    ).toHaveAttribute('href', '/sessoes/2026-11-21-1')
    await expect(card.queryByText('Falta contar como foi')).toBeNull()
  },
}

export const NoSessionYet: Story = {
  render: () => <NoSession />,
}

export const LatestSessionClosed: Story = {
  render: () => (
    <Latest
      session={{
        ...LATEST,
        open: false,
        chosen: { id: 'tt2', title: 'Maré Baixa' },
      }}
      person="vera"
    />
  ),
}

export const SetupGuide: Story = {
  render: () => (
    <Guide
      setup={setupOf({ taste: 'done' }, 10)}
      person="bruno"
      mcpUrl={MCP_URL}
    />
  ),
}

/** The first visit (#1109): Meu gosto alone, its one call to action;
 * the connector waits for her Notas. */
export const GuideFromZero: Story = {
  render: () => (
    <Guide setup={setupOf({}, 0)} person="bruno" mcpUrl={MCP_URL} first />
  ),
  play: async ({ canvasElement }) => {
    const guide = within(canvasElement)
    await expect(guide.getByText('Leva uns 2 minutos.')).toBeVisible()
    await expect(guide.queryByText('Conector no Claude')).toBeNull()
  },
}

/** With a Nota, the connector says what it is and folds how to add it. */
export const GuideFromOneNota: Story = {
  render: () => (
    <Guide setup={setupOf({}, 1)} person="bruno" mcpUrl={MCP_URL} />
  ),
  play: async ({ canvasElement }) => {
    const guide = within(canvasElement)
    await expect(
      guide.queryByRole('button', { name: 'Copiar endereço' }),
    ).toBeNull()
    await userEvent.click(
      guide.getByRole('button', { name: 'Ver como conectar' }),
    )
    await expect(
      guide.getByRole('button', { name: 'Copiar endereço' }),
    ).toBeVisible()
  },
}

/** Only the connector left: a new account has no Sessão yet, so it opens
 * whole (the home shows no guide once she has one, #972). */
export const ConnectorLeft: Story = {
  render: () => (
    <Guide
      setup={setupOf({ taste: 'done' }, 12)}
      person="bruno"
      mcpUrl={MCP_URL}
    />
  ),
  play: async ({ canvasElement }) => {
    const guide = within(canvasElement)
    await expect(
      guide.getByRole('button', { name: 'Copiar endereço' }),
    ).toBeVisible()
    await expect(guide.queryByText(/palpites/)).toBeNull()
  },
}

export const SkippedSteps: Story = {
  render: () => (
    <StepList
      setup={setupOf({ taste: 'skipped', connector: 'skipped' })}
      person="bruno"
      mcpUrl={MCP_URL}
      skippedOnly
    />
  ),
}

export const Connector: Story = {
  render: () => (
    <div className="flex flex-col gap-md">
      <ConnectorBody url={MCP_URL} />
      <div className="flex flex-wrap items-center gap-xs">
        <CopyAddress url={MCP_URL} label="Copiar endereço" />
      </div>
    </div>
  ),
}
