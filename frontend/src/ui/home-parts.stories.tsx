// The home's parts on their own: the counter, the latest Sessão, the guide
// and its steps, and the connector's address with its copy button.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { COVERS, LATEST, MCP_URL, setupOf } from './home.fixture'
import {
  Ask,
  ConnectorBody,
  CopyAddress,
  Guide,
  Latest,
  NoSession,
  StepList,
  TonightSession,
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
      card.getByRole('link', { name: /Refazer com/ }),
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
      card.getByRole('link', { name: 'Voltar para a Sessão' }),
    ).toHaveAttribute('href', '/sessoes/2026-11-21-1')
    await expect(card.queryByText('Falta contar como foi')).toBeNull()
    await expect(
      card.queryByRole('link', { name: 'Contar como foi' }),
    ).toBeNull()
  },
}

/** Tonight's open Sessão, first on the home (#1417): who, the first 3
 * titles and the way back as the one velvet button. */
export const TonightSessionCard: Story = {
  render: () => (
    <TonightSession
      session={{
        ...LATEST,
        recommendation: [
          ...LATEST.recommendation,
          { position: 3, id: 'tt3', title: 'Cais 2' },
          { position: 4, id: 'tt4', title: 'Quermesse' },
        ],
      }}
      person="bruno"
      today="2026-11-21"
    />
  ),
  play: async ({ canvasElement }) => {
    const card = within(canvasElement)
    await expect(card.getByText(/^Hoje · Você e Teo$/)).toBeVisible()
    await expect(
      card.getAllByRole('listitem').map((li) => li.textContent),
    ).toEqual(['1O Farol de Areia', '2Maré Baixa', '3Cais 2'])
    await expect(
      card.getByRole('link', { name: 'Voltar para a Sessão' }),
    ).toHaveAttribute('href', '/sessoes/2026-11-21-1')
  },
}

export const NoSessionYet: Story = {
  render: () => <NoSession />,
}

/** A counted Sessão (#1459): the card of tonight's, with the film they
 * saw, each Presente's line and the way to the Sessão. */
export const LatestSessionClosed: Story = {
  render: () => (
    <Latest
      session={{
        ...LATEST,
        open: false,
        chosen: { id: 'tt1', title: 'O Farol de Areia' },
      }}
      person="bruno"
      today="2026-11-23"
      covers={COVERS}
      reactions={[
        {
          person: 'bruno',
          predicted: '8,3',
          rating: '6',
          reaction: null,
          comment: null,
        },
        {
          person: 'teo',
          predicted: '7,1',
          rating: null,
          reaction: 'liked',
          comment: null,
        },
      ]}
    />
  ),
  play: async ({ canvasElement }) => {
    const card = within(canvasElement)
    await expect(card.getByText('Viram O Farol de Areia')).toBeVisible()
    await expect(
      card.getByText('Você: previsto 8,3 · deu 6 de 10'),
    ).toBeVisible()
    await expect(
      card.getByRole('link', { name: 'Ver a Sessão' }),
    ).toHaveAttribute('href', '/sessoes/2026-11-21-1')
  },
}

/** A counted Sessão where they saw nothing: the card says so. */
export const LatestSessionNothing: Story = {
  render: () => (
    <Latest
      session={{ ...LATEST, open: false }}
      person="bruno"
      today="2026-11-23"
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Não viram nada'),
    ).toBeVisible()
  },
}

/** The guide, the first visit's whole home (#1109): "Traga o seu gosto",
 * one card per source, then the rating mode (#1512); the connector waits
 * in Meu gosto (#1223). */
export const GuideFromZero: Story = {
  render: () => (
    <Guide setup={setupOf({}, 0)} person="bruno" mcpUrl={MCP_URL} />
  ),
  play: async ({ canvasElement }) => {
    const guide = within(canvasElement)
    await expect(
      guide.getByRole('heading', { name: /Traga o seu gosto/ }),
    ).toBeVisible()
    const sources = within(guide.getByRole('list', { name: 'De onde trazer' }))
    await expect(sources.getAllByRole('link')).toHaveLength(7)
    await expect(
      sources.getByRole('link', { name: /Netflix/ }),
    ).toHaveAttribute('href', '/meu-gosto/importar?fonte=netflix')
    await expect(
      guide.getByRole('link', { name: 'Avaliar o que já vi' }),
    ).toBeVisible()
    await expect(guide.queryByText('Conector no Claude')).toBeNull()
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
