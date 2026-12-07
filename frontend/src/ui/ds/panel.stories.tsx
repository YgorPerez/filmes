import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { buttonClass } from './button-class'
import { Panel } from './panel'
import { dark, light } from './theme-decorators'

const meta = {
  title: 'Design system/Panel',
  component: Panel,
  args: {
    id: 'dados',
    title: 'Seus dados',
    aside: '3 arquivos',
    lead: 'Tudo o que o app guarda sobre você, num arquivo só.',
    children: (
      <a href="#baixar" className={buttonClass({ variant: 'secondary' })}>
        Baixar meus dados
      </a>
    ),
  },
  parameters: { axe: true, tapTargets: true },
  decorators: [light],
} satisfies Meta<typeof Panel>

export default meta

type Story = StoryObj<typeof meta>

/** The panel is a region named by its title. */
export const Titled: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('region', { name: 'Seus dados' })).toBeVisible()
    await expect(page.getByText('3 arquivos')).toBeVisible()
  },
}

export const Dark: Story = { decorators: [dark] }
