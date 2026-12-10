// Meu gosto's tabs (#926): Gosto open, and Conta open.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { MyTasteTabs } from './my-taste-tabs'

const meta = {
  component: MyTasteTabs,
  parameters: { layout: 'padded' },
  args: { current: 'gosto' },
} satisfies Meta<typeof MyTasteTabs>

export default meta

type Story = StoryObj<typeof meta>

export const Taste: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('link', { name: 'Gosto' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  },
}

export const Account: Story = {
  args: { current: 'conta' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('link', { name: 'Conta' })).toHaveAttribute(
      'href',
      '/meu-gosto?aba=conta',
    )
  },
}

/** O que você disse (#1300): the Vetos, Declarados and Relatos, where the
 * Ajustes tab was. */
export const Said: Story = {
  args: { current: 'disse' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const said = canvas.getByRole('link', { name: 'O que você disse' })
    await expect(said).toHaveAttribute('aria-current', 'page')
    await expect(said).toHaveAttribute('href', '/meu-gosto?aba=disse')
    await expect(canvas.queryByRole('link', { name: 'Ajustes' })).toBeNull()
  },
}
