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

/** Ajustes (#1044): the Ajustes, Declarados and Relatos, once a fold. */
export const Refine: Story = {
  args: { current: 'afinar' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('link', { name: 'Ajustes' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  },
}
