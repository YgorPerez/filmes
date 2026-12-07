import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Notice } from './notice'
import { dark, light } from './theme-decorators'

const meta = {
  title: 'Design system/Notice',
  component: Notice,
  args: { children: 'Você segue Ana.', tone: 'ok' },
  parameters: { axe: true },
  decorators: [light],
} satisfies Meta<typeof Notice>

export default meta

type Story = StoryObj<typeof meta>

/** What went through: the check and a polite status. */
export const Ok: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'Você segue Ana.',
    )
  },
}

/** A refusal: the alert mark, read at once. */
export const Alert: Story = {
  args: {
    tone: 'alert',
    children: 'Não deu para mudar agora. Tente de novo daqui a pouco.',
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toBeVisible()
  },
}

/** A plain fact about the page. */
export const Info: Story = {
  args: { tone: 'info', children: 'Só você vê esta página.' },
}

export const Dark: Story = { decorators: [dark] }
