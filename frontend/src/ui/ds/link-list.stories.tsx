import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { LinkList } from './link-list'
import { dark, light } from './theme-decorators'

const meta = {
  title: 'Design system/Link list',
  component: LinkList,
  args: {
    title: 'Seu gosto',
    items: [
      {
        href: '#gosto',
        label: 'Meu gosto',
        hint: 'Vetos, Ajustes e o que você declarou',
      },
      {
        href: '#notas',
        label: 'Notas',
        hint: 'Dar notas aos filmes que você viu',
        aside: '12',
      },
      { href: '#diario', label: 'Diário' },
    ],
  },
  parameters: { axe: true, tapTargets: true },
  decorators: [light],
} satisfies Meta<typeof LinkList>

export default meta

type Story = StoryObj<typeof meta>

/** Each row is one link, named by its label and its line. */
export const Rows: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('heading', { name: 'Seu gosto' })).toBeVisible()
    await expect(page.getByRole('link', { name: /^Notas/ })).toHaveAttribute(
      'href',
      '#notas',
    )
    await expect(page.getAllByRole('link')).toHaveLength(3)
  },
}

export const Dark: Story = { decorators: [dark] }

/** With no heading, the rows alone. */
export const Untitled: Story = { args: { title: undefined } }
