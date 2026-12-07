// The name page (#474): a director who also acted, with the Dono's marks,
// Ajuste and Declarado; the page with no viewer; the 404; and the engine
// that failed. "Nova Sessão com" the name (#930).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { NameScreen, UnknownName } from './name-page'
import { NAME_PAGE_SAMPLE } from './name-page.fixture'

const meta = {
  component: NameScreen,
  args: { page: NAME_PAGE_SAMPLE },
} satisfies Meta<typeof NameScreen>

export default meta

type Story = StoryObj<typeof meta>

export const WithViewer: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Helena Prado' }),
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'O Farol de Areia' }),
    ).toHaveAttribute('href', '/filme/tt9000101')
    await expect(page.getByText(/sua nota: 10 de 10/)).toBeVisible()
    await expect(page.getByText('Seu Ajuste de direção: muito')).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Nova Sessão com Helena Prado' }),
    ).toHaveAttribute('href', '/sessoes/nova?com=Q9000001')
  },
}

export const ByVotes: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(
      page.getByRole('button', { name: 'Mais votados primeiro' }),
    )
    const directing = page.getByRole('region', { name: 'Direção' })
    await expect(within(directing).getAllByRole('link')[0]).toHaveTextContent(
      'Cidade de Vidro',
    )
  },
}

export const WithoutViewer: Story = {
  args: { page: { ...NAME_PAGE_SAMPLE, viewer: null } },
}

export const Unavailable: Story = { args: { page: null } }

export const Unknown: Story = {
  render: () => <UnknownName />,
}
