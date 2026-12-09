// Meu gosto's part of the guide: the connector's address, and the steps
// she skipped with their "Retomar".
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { MCP_URL, setupOf } from './home.fixture'
import { MyStartSections } from './my-start'
import { MY_START } from './my-start.copy'

const meta = {
  component: MyStartSections,
  args: {
    person: 'bruno',
    start: {
      setup: setupOf({ taste: 'skipped' }, 3),
      mcpUrl: MCP_URL,
    },
  },
} satisfies Meta<typeof MyStartSections>

export default meta

type Story = StoryObj<typeof meta>

export const SkippedTaste: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(MCP_URL)).toBeVisible()
    // The connector's address is always there, with how to add it.
    const connector = within(
      canvas.getByRole('region', { name: MY_START.connector.title }),
    )
    await expect(
      await connector.findByRole('button', { name: /Copiar endereço/ }),
    ).toBeVisible()
    await expect(connector.getByText(MY_START.connector.pending)).toBeVisible()
    // The skipped step resumes here, even once the home has no guide.
    const skipped = within(
      canvas.getByRole('region', { name: MY_START.skipped.title }),
    )
    await expect(skipped.queryByText(/Conector/)).toBeNull()
    await userEvent.click(skipped.getByText(MY_START.resume))
    await expect(
      skipped.getByRole('link', { name: 'Importar' }),
    ).toHaveAttribute('href', '/meu-gosto/importar')
    // 3 Notas, below the ruler's minimum: the rating mode (#571).
    await expect(
      skipped.getByRole('link', { name: 'Avaliar o que já vi' }),
    ).toHaveAttribute('href', '/galeria/avaliar')
  },
}

export const ConnectorDone: Story = {
  args: {
    start: {
      setup: setupOf(
        { taste: 'done', import: 'done', connector: 'done' },
        30,
        false,
      ),
      mcpUrl: MCP_URL,
    },
  },
  play: async ({ canvasElement }) => {
    const connector = within(
      within(canvasElement).getByRole('region', {
        name: MY_START.connector.title,
      }),
    )
    await expect(connector.getByText(MCP_URL)).toBeVisible()
    await expect(connector.getByText(MY_START.connector.done)).toBeVisible()
  },
}

/** A skipped connector stays behind its Retomar, not twice. */
export const SkippedConnector: Story = {
  args: {
    start: {
      setup: setupOf({ taste: 'done', connector: 'skipped' }, 12),
      mcpUrl: MCP_URL,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.queryByRole('region', { name: MY_START.connector.title }),
    ).toBeNull()
    const skipped = within(
      canvas.getByRole('region', { name: MY_START.skipped.title }),
    )
    await userEvent.click(skipped.getByText(MY_START.resume))
    await expect(skipped.getByText(MCP_URL)).toBeVisible()
  },
}
