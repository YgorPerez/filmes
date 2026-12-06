// Meu gosto's "Baixar meus dados" (#605): one link to the ZIP.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { MyDataDownload } from './my-data'

const meta = {
  component: MyDataDownload,
} satisfies Meta<typeof MyDataDownload>

export default meta

type Story = StoryObj<typeof meta>

export const Download: Story = {
  play: async ({ canvasElement }) => {
    const section = within(canvasElement).getByRole('region', {
      name: 'Seus dados',
    })
    await expect(
      within(section).getByRole('link', { name: 'Baixar meus dados' }),
    ).toHaveAttribute('href', '/meus-dados.zip')
  },
}
